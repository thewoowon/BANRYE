/**
 * Regression tests added after the engine self-mutation campaign
 * (scripts/self-mutation.mjs) showed mutants M12, M13 and M14 surviving.
 */
import { describe, expect, it } from 'vitest';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { createExclusiveDir } from '../../src/evidence/store.js';
import { replayTrace, traceEvidence } from '../../src/application/reproduce.js';
import { runTrial } from '../../src/harness/trial-runner.js';
import { resolveRuleAuthority } from '../../src/oracle/registry.js';
import { rewardsDomain } from '../../src/domains/rewards/index.js';
import { createRewardsAdapter } from '../../fixtures/rewards/adapter.js';
import { resolveTarget } from '../../src/targets/registry.js';
import { ConfigError } from '../../src/core/errors.js';
import { earn, loadedSpec, tempOut } from '../helpers/fixtures.js';

describe('M12: run directories are exclusive', () => {
  it('creating an existing run directory fails instead of reusing it', async () => {
    const root = await tempOut();
    const dir = join(root, 'runs', 'run-x');
    await createExclusiveDir(dir);
    await expect(createExclusiveDir(dir)).rejects.toThrow(/EEXIST/);
    await mkdir(join(root, 'runs', 'run-y'), { recursive: true });
    await expect(createExclusiveDir(join(root, 'runs', 'run-y'))).rejects.toThrow(/EEXIST/);
  });
});

describe('M13: reproduction requires the same step index', () => {
  it('a violation at a different step is not_reproduced', async () => {
    const initial = rewardsDomain.initialState();
    const rules = resolveRuleAuthority(loadedSpec().pack.rules, rewardsDomain.oracles).authoritative;
    const adapter = createRewardsAdapter('duplicate-credit');
    const ctx = { adapter, domain: rewardsDomain, rules, initial, deadline: Date.now() + 10_000 };
    const actions = [earn('s1', 'a1', 100, 'k1'), earn('s1', 'a1', 100, 'k1')];
    const trial = await runTrial({ ...ctx, actions });
    const trace = traceEvidence(actions, trial, 'INV-002');
    expect((await replayTrace(ctx, trace, 'INV-002')).result.state).toBe('reproduced');
    // Recorded evidence claims the violation happened at step 0; replay observes it at step 1.
    const shifted = { ...trace, violationStepIndex: 0 };
    const replay = await replayTrace(ctx, shifted, 'INV-002');
    expect(replay.result).toMatchObject({ state: 'not_reproduced', sameRuleViolated: true, sameStepIndex: false });
    // And a target where the defect is absent does not reproduce.
    const clean = await replayTrace({ ...ctx, adapter: createRewardsAdapter('correct') }, trace, 'INV-002');
    expect(clean.result).toMatchObject({ state: 'not_reproduced', sameRuleViolated: false });
  });
});

describe('M14: non-fixture references are rejected by policy, not only by lookup', () => {
  it.each(['../repo', 'https://example.com', 'file:/etc/passwd', 'npm:pkg', 'FIXTURE:rewards'])('%s', (ref) => {
    expect(() => resolveTarget(ref)).toThrow(ConfigError);
    expect(() => resolveTarget(ref)).toThrow(/only repository-owned synthetic fixtures .* run in process/);
  });
  it('well-formed but unregistered fixture refs are rejected by lookup', () => {
    expect(() => resolveTarget('fixture:payments')).toThrow(/unknown fixture target/);
  });
});
