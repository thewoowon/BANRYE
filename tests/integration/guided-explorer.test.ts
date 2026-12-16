import { describe, expect, it } from 'vitest';
import { canonicalHash } from '../../src/core/canonical-json.js';
import type { Observation } from '../../src/core/types.js';
import { rewardsDomain } from '../../src/domains/rewards/index.js';
import { bucket, rewardsCoverageFeatures, rewardsNeighbourActions } from '../../src/domains/rewards/guidance.js';
import type { RewardsResult, RewardsState } from '../../src/domains/rewards/contract.js';
import { DOMAINS } from '../../src/application/domains.js';
import { runVerification } from '../../src/application/verify.js';
import { replayFinding } from '../../src/application/replay.js';
import { genericFeatures, guidedExplorer, prng } from '../../src/strategies/guided.js';
import { runTrial } from '../../src/harness/trial-runner.js';
import { resolveRuleAuthority } from '../../src/oracle/registry.js';
import { resolveTarget } from '../../src/targets/registry.js';
import { budget, loadedSpec, tempOut } from '../helpers/fixtures.js';

const initial = rewardsDomain.initialState();
const rules = resolveRuleAuthority(loadedSpec().pack.rules, rewardsDomain.oracles).authoritative;
const harness = (ref = 'fixture:rewards') => ({ adapter: resolveTarget(ref).createAdapter(), domain: rewardsDomain, rules, initial, deadline: Date.now() + 60_000 });

async function explore(seed: number, n: number, domain = rewardsDomain, ref = 'fixture:rewards') {
  const explorer = guidedExplorer(domain, initial, seed, n, 20);
  const h = harness(ref);
  const out = [];
  for (let i = 0; i < n; i++) out.push(await explorer.next(h));
  return { trials: out, stats: explorer.stats(), generator: explorer.generator };
}

describe('guided explorer (ADR-0017)', () => {
  it('is deterministic per seed on a deterministic target, and differs across seeds', async () => {
    const a = await explore(11, 60);
    const b = await explore(11, 60);
    expect(a.trials.map((t) => t.actions)).toEqual(b.trials.map((t) => t.actions));
    expect(canonicalHash(a.trials.map((t) => t.record))).toBe(canonicalHash(b.trials.map((t) => t.record)));
    const c = await explore(12, 60);
    expect(c.trials.map((t) => t.actions)).not.toEqual(a.trials.map((t) => t.actions));
  });

  it('mutates its corpus after warm-up: later trials are edits, not only fresh sequences', async () => {
    const { stats, generator } = await explore(3, 100);
    expect(stats.fresh).toBeGreaterThanOrEqual(20);
    expect(stats.mutated).toBeGreaterThan(50);
    expect(stats.fresh + stats.mutated).toBe(100);
    expect(stats.corpus).toBeGreaterThan(5);
    expect(stats.features).toBeGreaterThan(50);
    expect(stats.neighbourEdits).toBeGreaterThan(30);
    expect(generator).toMatchObject({ explorer: 'guided', retryWeight: 'n/a (guided explorer)', numRuns: 100 });
  });

  it('records the executed actions: replaying them gives the same trial', async () => {
    const { trials } = await explore(5, 40, rewardsDomain, 'fixture:rewards:duplicate-credit');
    for (const t of trials.slice(25, 40)) {
      const replay = await runTrial({ ...harness('fixture:rewards:duplicate-credit'), actions: t.actions });
      expect(canonicalHash(replay)).toBe(canonicalHash(t.record));
    }
  });

  it('works without domain guidance (generic features, generic edits only)', async () => {
    const { coverageFeatures: _c, neighbourActions: _n, ...plain } = rewardsDomain;
    const { stats } = await explore(7, 60, plain as typeof rewardsDomain);
    expect(stats.mutated).toBeGreaterThan(0);
    expect(stats.corpus).toBeGreaterThan(1);
    expect(stats.neighbourEdits).toBe(0);
  });

  it('verify --explorer guided: a finding is shrunk on the same rule, replays in a fresh session, and records the explorer', async () => {
    const out = await tempOut();
    const outcome = await runVerification({
      spec: loadedSpec(), domain: rewardsDomain, target: resolveTarget('fixture:rewards:duplicate-credit'), budget: budget({ seed: 2, maxTrials: 100, maxSteps: 20 }),
      strategies: { targeted: false, seeded: true }, explorer: 'guided', stopOnFirstViolation: false, outputRoot: out,
    });
    expect(outcome.exitCode).toBe(1);
    expect(outcome.manifest.strategies.generator).toMatchObject({ explorer: 'guided' });
    expect(outcome.report.scope.statement).toMatch(/via the coverage-guided explorer/);
    const f = outcome.findings[0]!;
    expect(f.origin).toMatchObject({ kind: 'seeded', generator: { explorer: 'guided' } });
    expect(f.replay.state).toBe('reproduced');
    const replay = await replayFinding({ findingPath: outcome.findingPaths[0]!, outputRoot: out, domains: DOMAINS, resolveTarget });
    expect(replay.record.result.state).toBe('reproduced');
  });

  it('on the correct fixture the guided explorer observes no violation', async () => {
    const outcome = await runVerification({
      spec: loadedSpec(), domain: rewardsDomain, target: resolveTarget('fixture:rewards'), budget: budget({ seed: 9, maxTrials: 150, maxSteps: 20 }),
      strategies: { targeted: true, seeded: true }, explorer: 'guided', stopOnFirstViolation: false, outputRoot: '', persist: false,
    });
    expect(outcome.findings).toEqual([]);
    expect(outcome.report.executionStatus).toBe('completed');
  });
});

describe('rewards guidance (spec-derived features and edits; never judges)', () => {
  type Step = Observation<RewardsState, RewardsResult>;
  const S0 = rewardsDomain.canonicalizeState(rewardsDomain.expectedInitialProjection(initial));
  const credit = (state: RewardsState, accountId: string, amount: number, entryId: string): RewardsState =>
    rewardsDomain.canonicalizeState({
      ...state,
      accounts: state.accounts.map((a) => (a.accountId === accountId ? { ...a, balance: a.balance + amount } : a)),
      ledger: [...state.ledger, { entryId, storeId: 's1', accountId, kind: 'earn', amount, tokenId: null, reverses: null }],
    });
  const earnStep = (index: number, before: RewardsState, key: string, amount: number, entryId: string): Step => ({
    index, action: { kind: 'earn', input: { storeId: 's1', accountId: 'a1', amount, requestKey: key } }, before, result: { status: 'ok', entryId, replayed: false }, after: credit(before, 'a1', amount, entryId),
  });

  it('buckets counts like coverage-guided fuzzers', () => {
    expect([0, 1, 2, 3, 4, 7, 8, 15, 16, 99].map(bucket)).toEqual(['0', '1', '2', '3', '4-7', '4-7', '8-15', '8-15', '16+', '16+']);
  });

  it('features: outcome, idempotency state, key-count bucket and replay age', () => {
    const s0 = earnStep(0, S0, 'k1', 10, 'e1');
    const s1 = earnStep(1, s0.after, 'k2', 10, 'e2');
    const replay: Step = { index: 2, action: s0.action, before: s1.after, result: { status: 'ok', entryId: 'e1', replayed: true }, after: s1.after };
    const f = rewardsCoverageFeatures(initial, [s0, s1, replay]);
    expect(f).toEqual(expect.arrayContaining(['r:earn:ok', 'r:earn:replay', 'i:earn:ok:new', 'i:earn:replay:same', 'k:earn:new:1', 'a:earn:replay:2', 't:earn:ok>earn:ok>earn:replay']));
  });

  it('features: balance band relative to the token cost before a redeem', () => {
    const redeem: Step = { index: 0, action: { kind: 'redeem', input: { storeId: 's1', accountId: 'a2', tokenId: 't1', requestKey: 'k1' } }, before: S0, result: { status: 'rejected', reason: 'insufficient_points' }, after: S0 };
    expect(rewardsCoverageFeatures(initial, [redeem])).toEqual(expect.arrayContaining(['b:redeem:rej:insufficient_points:zero', 'tok:redeem:rej:insufficient_points:available']));
  });

  it('edits: fresh key, repeat with fresh key, observation around the step, cancel of a committed earn', () => {
    const s0 = earnStep(0, S0, 'k1', 10, 'e1');
    const edits = rewardsNeighbourActions(initial, [s0], 0);
    expect(edits).toEqual(expect.arrayContaining([
      { kind: 'replace', index: 0, action: { kind: 'earn', input: { storeId: 's1', accountId: 'a1', amount: 10, requestKey: 'k2' } } },
      { kind: 'insert', index: 1, action: { kind: 'earn', input: { storeId: 's1', accountId: 'a1', amount: 10, requestKey: 'k2' } } },
      { kind: 'insert', index: 0, action: { kind: 'query', input: { storeId: 's1', accountId: 'a1' } } },
      { kind: 'insert', index: 1, action: { kind: 'cancelEarn', input: { storeId: 's1', accountId: 'a1', earnRequestKey: 'k1', requestKey: 'k2' } } },
    ]));
    // Amounts at token-cost boundaries of the observed balance (a1 = 300; s1 tokens cost 100 and 250 are below it).
    expect(edits.filter((e) => e.kind === 'replace' && e.action.kind === 'earn').map((e) => (e.action.input as { amount: number }).amount)).toContain(1);
  });

  it('edits: earn amounts at the token-cost guard boundaries of the observed balance', () => {
    // a2 has balance 0 in s1 (tokens cost 100 and 250): amounts that land at cost-1, cost, cost+1.
    const step: Step = { index: 0, action: { kind: 'earn', input: { storeId: 's1', accountId: 'a2', amount: 5, requestKey: 'k1' } }, before: S0, result: { status: 'ok', entryId: 'e1', replayed: false }, after: credit(S0, 'a2', 5, 'e1') };
    const amounts = rewardsNeighbourActions(initial, [step], 0).filter((e) => e.kind === 'replace' && e.action.kind === 'earn' && (e.action.input as { accountId: string }).accountId === 'a2' && (e.action.input as { requestKey: string }).requestKey === 'k1').map((e) => (e.action.input as { amount: number }).amount);
    expect(amounts).toEqual([1, 99, 100, 101, 249, 250, 251]);
  });

  it('generic features abstract numbers and record whether state changed', () => {
    const s0 = earnStep(0, S0, 'k1', 10, 'e1');
    expect(genericFeatures([s0])).toEqual(['earn|{"entryId":"e1","replayed":false,"status":"ok"}|changed']);
  });

  it('prng is deterministic and in [0, 1)', () => {
    const a = prng(42);
    const b = prng(42);
    const xs = Array.from({ length: 100 }, () => a());
    expect(xs).toEqual(Array.from({ length: 100 }, () => b()));
    expect(xs.every((x) => x >= 0 && x < 1)).toBe(true);
  });
});
