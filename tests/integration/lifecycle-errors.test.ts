import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import type { TargetAdapter, TargetSession } from '../../src/core/types.js';
import { UnsupportedActionError } from '../../src/core/errors.js';
import { createRewardsAdapter } from '../../fixtures/rewards/adapter.js';
import { RewardsService } from '../../fixtures/rewards/service.js';
import { rewardsDomain } from '../../src/domains/rewards/index.js';
import { rewardsOracles } from '../../src/domains/rewards/oracles.js';
import { OracleRegistry, type AnyOracle } from '../../src/oracle/registry.js';
import { runVerification } from '../../src/application/verify.js';
import type { AnyDomainPack } from '../../src/domains/domain-pack.js';
import { budget, cloneSpec, loadedSpec, tempOut, testTarget, wrapSession } from '../helpers/fixtures.js';

const correct = createRewardsAdapter('correct');

function adapterWith(transform: (session: TargetSession, n: number) => TargetSession): TargetAdapter {
  let n = 0;
  return { createSession: async (initial, signal) => transform(await correct.createSession(initial, signal), n++) };
}

async function run(adapter: () => TargetAdapter, opts: { domain?: AnyDomainPack; spec?: unknown; maxDurationMs?: number; maxTrials?: number; targetedOnly?: boolean } = {}) {
  const domain = opts.domain ?? rewardsDomain;
  return runVerification({
    spec: loadedSpec(opts.spec ?? cloneSpec(), new Map([[domain.id, domain]])),
    domain,
    target: testTarget(adapter),
    budget: budget({ maxTrials: opts.maxTrials ?? 20, maxDurationMs: opts.maxDurationMs ?? 20_000 }),
    strategies: { targeted: true, seeded: !opts.targetedOnly },
    stopOnFirstViolation: false,
    outputRoot: await tempOut(),
  });
}

describe('fresh session per trial (G09)', () => {
  it('a target that shares state across sessions is detected (session_not_fresh), never judged clean', async () => {
    const shared = new RewardsService(rewardsDomain.initialState());
    const leaky: TargetAdapter = {
      createSession: async () => ({
        observe: async () => shared.snapshot(),
        execute: async (a) => {
          const i = a.input as Record<string, string>;
          const s = (k: string) => String(i[k]);
          if (a.kind === 'earn') return shared.earn(s('storeId'), s('accountId'), Number(i['amount']), s('requestKey'));
          if (a.kind === 'redeem') return shared.redeem(s('storeId'), s('accountId'), s('tokenId'), s('requestKey'));
          return shared.query(s('storeId'), s('accountId'));
        },
        close: async () => undefined,
      }),
    };
    const outcome = await run(() => leaky);
    expect(outcome.report.trials.byStatus['session_not_fresh']).toBeGreaterThan(0);
    expect(outcome.report.executionStatus).toBe('partial');
    expect(outcome.exitCode).toBe(2);
  });

  it('every trial, shrink attempt and replay opens its own session', async () => {
    let sessions = 0;
    const counting = () => ({ createSession: async (i: unknown, s: AbortSignal) => (sessions++, createRewardsAdapter('duplicate-credit').createSession(i, s)) });
    const outcome = await run(counting, { targetedOnly: true });
    const trials = outcome.report.trials.list.length;
    const shrinkAttempts = outcome.findings.reduce((n, f) => n + f.shrink.attempts, 0);
    const replays = outcome.findings.length;
    expect(sessions).toBe(trials + shrinkAttempts + replays);
  });
});

describe('environment errors are not verification results (G09, G10)', () => {
  it('session creation failure for every trial -> blocked, exit 2', async () => {
    const outcome = await run(() => ({ createSession: async () => { throw new Error('database unavailable'); } }));
    expect(outcome.report.executionStatus).toBe('blocked');
    expect(outcome.report.trials.byStatus['session_failed']).toBe(20);
    expect(outcome.report.rules.every((r) => r.status === 'not_exercised')).toBe(true);
    expect(outcome.exitCode).toBe(2);
  });

  it('target exception mid-trial -> partial, affected rules inconclusive, exit 2', async () => {
    const outcome = await run(() => adapterWith((s, n) => (n === 3 ? wrapSession(s, { execute: async () => { throw new Error('boom'); } }) : s)));
    expect(outcome.report.executionStatus).toBe('partial');
    expect(outcome.report.errors).toContainEqual(expect.objectContaining({ kind: 'target_error', trialId: 'T0004', stepIndex: 0 }));
    expect(outcome.report.rules.every((r) => r.status === 'inconclusive')).toBe(true);
    expect(outcome.exitCode).toBe(2);
  });

  it('malformed observation (extra field) -> invalid_observation, never success', async () => {
    const outcome = await run(() =>
      adapterWith((s) => wrapSession(s, { observe: async () => ({ ...((await s.observe()) as object), debug: true }) })),
    );
    expect(outcome.report.trials.byStatus['invalid_observation']).toBe(20);
    expect(outcome.report.rules.some((r) => r.status === 'no_violation_observed')).toBe(false);
    expect(outcome.exitCode).toBe(2);
  });

  it('malformed result -> invalid_observation', async () => {
    const outcome = await run(() => adapterWith((s) => wrapSession(s, { execute: async () => ({ status: 'maybe' }) })));
    expect(outcome.report.trials.byStatus['invalid_observation']).toBe(20);
    expect(outcome.exitCode).toBe(2);
  });

  it('state drift between steps (nondeterministic target) -> invalid_observation', async () => {
    const outcome = await run(() =>
      adapterWith((s) => {
        let reads = 0;
        return wrapSession(s, {
          observe: async () => {
            const state = (await s.observe()) as { accounts: { balance: number }[] };
            if (++reads === 2) state.accounts[0]!.balance += 1; // drift before the first action
            return state;
          },
        });
      }),
    );
    expect(outcome.report.trials.byStatus['invalid_observation']).toBe(20);
    expect(outcome.report.errors[0]!.detail).toMatch(/state changed between steps/);
  });

  it('hanging target -> step_timeout and partial within the time budget', async () => {
    const started = Date.now();
    const outcome = await run(() => adapterWith((s) => wrapSession(s, { execute: () => new Promise(() => undefined) })), { maxDurationMs: 300 });
    expect(Date.now() - started).toBeLessThan(5_000);
    expect(outcome.report.trials.byStatus['step_timeout']).toBe(1);
    expect(outcome.report.executionStatus).toBe('partial');
    expect(outcome.report.terminationReason).toBe('time_budget_exhausted');
    expect(outcome.exitCode).toBe(2);
  });

  it('unsupported action -> unsupported_action, inconclusive', async () => {
    const outcome = await run(() =>
      adapterWith((s) => wrapSession(s, { execute: async (a) => { if (a.kind === 'query') throw new UnsupportedActionError('query'); return s.execute(a); } })),
    );
    expect(outcome.report.trials.byStatus['unsupported_action']).toBeGreaterThan(0);
    expect(outcome.exitCode).toBe(2);
  });

  it('session close failure is recorded and makes the run partial', async () => {
    const outcome = await run(() => adapterWith((s) => wrapSession(s, { close: async () => { throw new Error('leak'); } })), { maxTrials: 3 });
    expect(outcome.report.errors.filter((e) => e.kind === 'session_close_error')).toHaveLength(3);
    expect(outcome.report.executionStatus).toBe('partial');
  });
});

describe('oracle failures are internal errors (G09)', () => {
  const throwing = { id: 'test.throws@1', description: 'throws', paramsSchema: z.strictObject({}), evaluate: () => { throw new Error('oracle bug'); } };
  // Deliberately violates the verdict contract; the cast simulates a buggy oracle that escaped typing.
  const malformed = { id: 'test.malformed@1', description: 'bad verdict', paramsSchema: z.strictObject({}), evaluate: () => ({ kind: 'passed' }) } as unknown as AnyOracle;
  const domain: AnyDomainPack = { ...rewardsDomain, oracles: new OracleRegistry([...rewardsOracles, throwing, malformed]) };

  for (const oracleId of ['test.throws@1', 'test.malformed@1']) {
    it(`${oracleId} -> execution error, exit 3, rule inconclusive`, async () => {
      const spec = cloneSpec();
      spec.rules.push({ ...spec.rules[0]!, id: 'INV-X', oracleId });
      const outcome = await run(() => correct, { domain, spec });
      expect(outcome.report.executionStatus).toBe('error');
      expect(outcome.report.terminationReason).toBe('internal_error');
      expect(outcome.report.rules.find((r) => r.ruleId === 'INV-X')!.status).toBe('inconclusive');
      expect(outcome.report.errors[0]!.kind).toBe('oracle_error');
      expect(outcome.exitCode).toBe(3);
    });
  }
});

describe('budget exhaustion and coverage honesty (G06, G10)', () => {
  it('a tiny trial budget runs only what fits and reports unexercised rules as incomplete (exit 2)', async () => {
    const outcome = await run(() => correct, { maxTrials: 1 });
    expect(outcome.report.trials.executed).toEqual({ targeted: 1, seeded: 0 });
    expect(outcome.report.trials.skipped.filter((s) => /trial budget/.test(s.reason))).toHaveLength(21); // 22 targeted scenarios, 1 runs
    const notExercised = outcome.report.rules.filter((r) => r.status === 'not_exercised').map((r) => r.ruleId);
    expect(notExercised.length).toBeGreaterThan(0);
    expect(outcome.report.outcome).toBe('incomplete');
    expect(outcome.exitCode).toBe(2);
  });

  it('time budget exhaustion stops launching trials and marks the run partial', async () => {
    const slow = () => adapterWith((s) => wrapSession(s, { execute: async (a) => { await new Promise((r) => setTimeout(r, 15)); return s.execute(a); } }));
    const outcome = await run(slow, { maxTrials: 500, maxDurationMs: 250 });
    expect(outcome.report.terminationReason).toBe('time_budget_exhausted');
    expect(outcome.report.executionStatus).toBe('partial');
    expect(outcome.report.trials.list.length).toBeLessThan(500);
    expect(outcome.report.trials.skipped.some((s) => /time budget/.test(s.reason))).toBe(true);
    expect(outcome.exitCode).toBe(2);
  });

  it('time budget exhausted before the first trial is partial, not blocked (regression: found under load)', async () => {
    // Planning deterministically outlasts a 1 ms budget, so no trial can start.
    const slowPlanning: AnyDomainPack = {
      ...rewardsDomain,
      targetedScenarios: (initial: Parameters<typeof rewardsDomain.targetedScenarios>[0]) => {
        const until = Date.now() + 10;
        while (Date.now() < until) {
          /* busy-wait: simulate slow planning */
        }
        return rewardsDomain.targetedScenarios(initial);
      },
    };
    const outcome = await run(() => correct, { domain: slowPlanning, maxDurationMs: 1 });
    expect(outcome.report.trials.list).toHaveLength(0);
    expect(outcome.report.terminationReason).toBe('time_budget_exhausted');
    expect(outcome.report.executionStatus).toBe('partial');
    expect(outcome.report.rules.every((r) => r.status === 'not_exercised')).toBe(true);
    expect(outcome.exitCode).toBe(2);
  });

  it('a plan with nothing executable is blocked', async () => {
    const none = await runVerification({
      spec: loadedSpec(),
      domain: { ...rewardsDomain, targetedScenarios: () => [] },
      target: testTarget(() => correct),
      budget: budget({ maxTrials: 5 }),
      strategies: { targeted: true, seeded: false },
      stopOnFirstViolation: false,
      outputRoot: await tempOut(),
    });
    expect(none.report.trials.list).toHaveLength(0);
    expect(none.report.executionStatus).toBe('blocked');
    expect(none.exitCode).toBe(2);
  });

  it('stop-on-first-violation stops launching trials after the first violating trial', async () => {
    const outcome = await runVerification({
      spec: loadedSpec(),
      domain: rewardsDomain,
      target: testTarget(() => createRewardsAdapter('duplicate-credit')),
      budget: budget({ maxTrials: 50 }),
      strategies: { targeted: true, seeded: true },
      stopOnFirstViolation: true,
      outputRoot: await tempOut(),
    });
    expect(outcome.report.trials.list).toHaveLength(1);
    expect(outcome.report.terminationReason).toBe('stopped_on_first_violation');
    expect(outcome.exitCode).toBe(1);
  });

  it('scenarios longer than maxSteps are skipped and reported, not truncated', async () => {
    const outcome = await runVerification({
      spec: loadedSpec(),
      domain: rewardsDomain,
      target: testTarget(() => correct),
      budget: budget({ maxTrials: 20, maxSteps: 2 }),
      strategies: { targeted: true, seeded: false },
      stopOnFirstViolation: false,
      outputRoot: await tempOut(),
    });
    expect(outcome.report.trials.skipped.map((s) => s.scenarioId)).toEqual(expect.arrayContaining(['T04-token-reuse-other-account', 'T09-invalid-inputs']));
    expect(outcome.report.trials.list.every((t) => t.plannedLength <= 2)).toBe(true);
  });
});
