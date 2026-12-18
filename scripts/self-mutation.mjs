#!/usr/bin/env node
/**
 * BANRYE self-verification: hand-seeded mutants of the ENGINE (not of the SUT).
 * Each mutant is applied to a source file, the full test suite runs, and the file
 * is restored byte-for-byte. A mutant is "killed" when the suite fails.
 *
 * This is a manually curated list, not a generated mutation score; survivors are
 * reported, not hidden. Usage: node scripts/self-mutation.mjs [--json out.json] [--only M01,M02]
 */
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';

const MUTANTS = [
  ['M01', 'INV-002 oracle ignores state change on replay', 'src/domains/rewards/oracles.ts', 'if (!stateChanged(step)) return satisfied;\n    const diff = diffState', 'return satisfied;\n    const diff = diffState'],
  ['M02', 'INV-005 boundary off-by-one in oracle', 'src/domains/rewards/oracles.ts', "if (before >= cost) return na('sufficient points');", "if (before >= cost - 1) return na('sufficient points');"],
  ['M03', 'INV-008 oracle accepts any rejected step', 'src/domains/rewards/oracles.ts', "if (step.result.status !== 'rejected') return na('operation not rejected');\n    if (!stateChanged(step)) return satisfied;", "if (step.result.status !== 'rejected') return na('operation not rejected');\n    return satisfied;"],
  ['M04', 'INV-004 tolerates two ledger redemptions and trace re-consumption', 'src/domains/rewards/oracles.ts', 'if (!committedEffect(step)) return satisfied;\n    return {\n      kind: \'violated\',\n      expected: { token:', 'return satisfied;\n    return {\n      kind: \'violated\',\n      expected: { token:'],
  ['M05', 'INV-001 compares against reported pre-state instead of engine-owned opening', 'src/domains/rewards/oracles.ts', 'const expected = account.openingBalance + ledgerSum;', 'const expected = (balanceOf(step.after, store.storeId, account.accountId) ?? 0);'],
  ['M06', 'fresh-state guard disabled', 'src/harness/trial-runner.ts', 'if (!canonicalEquals(first.state, expected)) {', 'if (false && !canonicalEquals(first.state, expected)) {'],
  ['M07', 'oracle exception treated as success', 'src/oracle/evaluate.ts', "verdicts[rule.id] = { kind: 'inconclusive', reason: `oracle_error: ${text}` };", "verdicts[rule.id] = { kind: 'satisfied_on_trace' }; continue;"],
  ['M08', 'exit policy forgets incomplete coverage', 'src/application/outcome.ts', "if (approvedRuleStatuses.length === 0 || staleApprovals > 0 || approvedRuleStatuses.some((s) => s !== 'no_violation_observed')) {", 'if (false) {'],
  ['M09', 'shrinker accepts candidates violating another rule', 'src/strategies/shrink.ts', "const accepted = outcome.kind === 'same_rule';", "const accepted = outcome.kind === 'same_rule' || outcome.kind === 'other_rule_only';"],
  ["M10", "draft rules become authoritative (retargeted to approvalGap, ADR-0020)", "src/oracle/registry.ts", "  if (rule.approval === 'draft') return 'draft: not approved';\n  if (rule.approval === 'rejected') return 'rejected';\n  if (rule.approval !== 'approved' || rule.approvalRecord === undefined) return 'approved without an approval record';\n  const bound = rule.approvalRecord.ruleHash;", "  if (rule.approval === 'rejected') return 'rejected';\n  const bound = rule.approvalRecord?.ruleHash;"],
  ['M11', 'canonical JSON stops sorting keys', 'src/core/canonical-json.ts', 'const keys = Object.keys(record).sort();', 'const keys = Object.keys(record);'],
  ['M12', 'run directories may be reused', 'src/evidence/store.ts', 'await mkdir(path, { recursive: false });', 'await mkdir(path, { recursive: true });'],
  ['M13', 'replay counts a different step index as reproduced', 'src/application/reproduce.ts', '} else if (sameRule && sameIndex) {', '} else if (sameRule) {'],
  ['M14', 'target allowlist accepts arbitrary references', 'src/targets/registry.ts', "const FIXTURE_REF = /^fixture:[a-z0-9-]+(:[a-z0-9-]+)?$/;", 'const FIXTURE_REF = /./;'],
  ['M15', 'state-drift check removed', 'src/harness/trial-runner.ts', 'if (!canonicalEquals(before.state, previousAfter)) {', 'if (false) {'],
  ['M16', 'seeded retries disabled', 'src/strategies/seeded.ts', 'const RETRY_WEIGHT = 1;', 'const RETRY_WEIGHT = 0;'],
  ['M17', 'target exception step recorded as satisfied', 'src/harness/trial-runner.ts', "Object.fromEntries(rules.map((r) => [r.rule.id, { kind: 'inconclusive', reason } satisfies OracleVerdict]));", "Object.fromEntries(rules.map((r) => [r.rule.id, { kind: 'satisfied_on_trace' } as OracleVerdict]));"],
  ['M18', 'INV-002 counts rejected earlier requests as committed', 'src/domains/rewards/oracles.ts', "return step.result.status === 'ok' && stateChanged(step);", 'return stateChanged(step) || true;'],
  ['M19', 'partial runs reported as completed', 'src/application/verify-report.ts', "else if (anyAbnormal || budgetLimited) executionStatus = 'partial';", "else if (false) executionStatus = 'partial';"],
  ['M20', 'replay ignores target content hash mismatch', 'src/application/replay.ts', 'for (const c of compatibility) if (!c.match) blockers.push', 'for (const c of compatibility) if (!c.match && c.field !== "target.contentHash") blockers.push'],
  ['M21', 'replay ignores engine code hash mismatch', 'src/application/replay.ts', "check('engine.codeHash', finding.engine.codeHash, code.codeHash);", "check('engine.codeHash', finding.engine.codeHash, finding.engine.codeHash);"],
  ['M22', 'budget exhausted before first trial labelled blocked', 'src/application/verify-report.ts', "else if (executed.length === 0 && !budgetLimited) executionStatus = 'blocked';", "else if (executed.length === 0) executionStatus = 'blocked';"],
  ['M23', 'lazy batches start at the wrong run index', 'src/strategies/seeded.ts', 'path: String(start), numRuns: size', 'path: String(start + 1), numRuns: size'],
  ['M24', 'engine code hash ignores file contents', 'src/application/environment.ts', 'sha256: await fileHash(f) }))', "sha256: 'sha256:' + '0'.repeat(64) }))"],
  ['M25', 'INV-003 accepts a conflicting request that changes nothing', 'src/domains/rewards/oracles.ts', "if (step.result.status === 'rejected' && !changed) return satisfied;", 'if (!changed) return satisfied;'],
  ['M26', 'INV-006 ignores foreign account changes', 'src/domains/rewards/oracles.ts', 'accounts: diff.accounts.filter((a) => a.storeId !== storeId),', 'accounts: [] as typeof diff.accounts,'],
  ['M27', 'INV-007 tolerates a second cancellation', 'src/domains/rewards/oracles.ts', 'if (entries.length > 1) {\n        return {\n          kind: \'violated\',\n          expected: { earn: earnId, maxCancellations: 1 },', 'if (entries.length > 99) {\n        return {\n          kind: \'violated\',\n          expected: { earn: earnId, maxCancellations: 1 },'],
  ['M29', 'benchmark ignores false positives on controls', 'src/application/benchmark.ts', "cells.filter((c) => c.role === 'control' && c.violatedRules.length > 0 && c.reusedFromSeed === null)", "cells.filter((c) => c.role === 'control' && c.violatedRules.length > 99 && c.reusedFromSeed === null)"],
  ['M30', 'sign test uses the larger discordant count', 'src/benchmark/stats.ts', 'const k = Math.min(b, c);', 'const k = Math.max(b, c);'],
  ['M31', 'benchmark counts undeclared rules as detections', 'src/application/benchmark.ts', 'detectedRules: violated.filter((r) => expected.includes(r)),', 'detectedRules: [...violated],'],
  ['M32', 'seed-independent reuse records the wrong seed', 'src/application/benchmark.ts', 'cells.push({ ...reference, seed, reusedFromSeed: reference.seed });', 'cells.push({ ...reference, reusedFromSeed: reference.seed });'],
  ['M33', 'trial stepper keeps executing after the trial ended', 'src/harness/trial-runner.ts', 'if (this.ended || this.closed) return null;', 'if (this.closed) return null;'],
  ['M34', 'model command runner counts abnormal endings as violations', 'src/strategies/model.ts', "if (terminal.status === 'stopped_on_violation') throw new ViolationObserved(terminal.violatedRules);", 'throw new ViolationObserved(terminal.violatedRules);'],
  ['M35', 'seal hash ignores file contents', 'src/benchmark/heldout.ts', 'return canonicalHash({ schema: SEAL_SCHEMA, suiteHash, files: sorted });', 'return canonicalHash({ schema: SEAL_SCHEMA, suiteHash, files: sorted.map((f) => f.path) });'],
  ['M36', 'held-out verify skips the engine freeze comparison', 'src/application/heldout.ts', "add('freeze.engine', code.codeHash === freeze.engine.codeHash,", "add('freeze.engine', true,"],
  ['M37', 'lint only sees single-line imports', 'src/benchmark/heldout.ts', String.raw`line.matchAll(/\bfrom\s*['"]([^'"]+)['"]/g)`, String.raw`line.matchAll(/^(?:import|export)\b[^'"]*?from\s*['"]([^'"]+)['"]/g)`],
  ['M38', 'seal omits the held-out variant source', 'src/application/heldout.ts', '    files.push(file);\n', ''],
  ['M39', 'sealed benchmark runs despite failed checks', 'src/cli/main.ts', 'if (!verification.checks.every((c) => c.ok)) {', 'if (false) {'],
  ['M40', 're-run counter ignores which seal ran', 'src/application/benchmark.ts', 'if (m.heldout?.sealHash === sealHash) count++;', 'if (m.heldout) count++;'],
  ['M41', 'seal accepts a suite without authorship', 'src/application/heldout.ts', "if (!suite.authorship) problems.push('suite.authorship is missing", "if (false) problems.push('suite.authorship is missing"],
  ['M42', 'dry run labelled as a sealed held-out run', 'src/application/benchmark.ts', 'if (heldout.dryRun || !suite.authorship) {', 'if (!suite.authorship) {'],
  ['M43', 'audit never compares the two replays', 'src/application/counterexample-audit.ts', 'deterministic: fingerprint(first) === fingerprint(second),', 'deterministic: true,'],
  ['M44', 'audit ignores control violations', 'src/application/counterexample-audit.ts', 'cleanOnControls: controlRules.size === 0,', 'cleanOnControls: true,'],
  ['M45', 'audit minimality skips the first action', 'src/application/counterexample-audit.ts', 'for (let i = 0; i < actions.length; i++) {', 'for (let i = 1; i < actions.length; i++) {'],
  ['M46', 'audit accepts any rule as the original rule', 'src/application/counterexample-audit.ts', 'keepsOriginalRule: replayRules.some((r) => originalRules.includes(r)),', 'keepsOriginalRule: replayRules.length > 0,'],
  ['M47', 'benchmark drops control-violating counterexamples from validity', 'src/application/benchmark.ts', '...cells.filter((c) => c.audit && !c.audit.cleanOnControls && c.reusedFromSeed === null)', '...cells.filter((c) => false && c.audit && !c.audit.cleanOnControls && c.reusedFromSeed === null)'],
  ['M48', 'executed-prefix minimality counts the unexecuted tail', 'src/application/counterexample-audit.ts', 'removableSteps.every((i) => i >= executed)', 'removableSteps.length === 0'],
  ['M49', 'model explorer ignores the batch position', 'src/strategies/model.ts', 'fc.sample(commands, { seed, path: String(start), numRuns: size })', 'fc.sample(commands, { seed, numRuns: size })'],
  ['M50', 'verify ignores the requested explorer', 'src/application/verify.ts', "const explorerKind: ExplorerKind = request.explorer ?? 'sequence';", "const explorerKind: ExplorerKind = 'sequence';"],
  ['M51', 'model explorer records only the first executed action', 'src/strategies/model.ts', 'return { actions: real.executed, record: await stepper.close(), violation };', 'return { actions: real.executed.slice(0, 1), record: await stepper.close(), violation };'],
  ['M52', 'row-per-line JSON drops the last row', 'src/evidence/store.ts', '${field.map((row) => `    ${JSON.stringify(row)}`)', '${field.slice(0, -1).map((row) => `    ${JSON.stringify(row)}`)'],
  ['M53', 'report omits skips recorded during execution', 'src/application/verify.ts', 'skipped: [...plan.skipped, ...execution.skipped],', 'skipped: [...plan.skipped],'],
  ['M54', 'report omits skips recorded during planning', 'src/application/verify.ts', 'skipped: [...plan.skipped, ...execution.skipped],', 'skipped: [...execution.skipped],'],
  ['M55', 'evidence records absolute input paths', 'src/application/environment.ts', "return relative(root, resolve(root, path)).split(sep).join('/');", "return resolve(root, path);"],
  ['M56', 'non-independent held-out run labelled as independent', 'src/application/benchmark.ts', 'if (!heldout.authorIndependent || !suite.authorship.independent) {', 'if (!suite.authorship.independent) {'],
  ['M57', 'seal accepts a non-independent author without the explicit flag', 'src/application/heldout.ts', 'else if (!suite.authorship.independent && !policy.allowNonIndependent) {', 'else if (false) {'],
  ['M58', '--allow-non-independent relaxes the held-out-target rule', 'src/application/heldout.ts', 'if (!allowPublic) problems.push(`${d.target} is not a held-out target', 'if (!allowPublic && !policy.allowNonIndependent) problems.push(`${d.target} is not a held-out target'],
  ['M59', 'default generator silently switches to v2', 'src/strategies/seeded.ts', "export const DEFAULT_PROFILE: GeneratorProfile = 'v1';", "export const DEFAULT_PROFILE: GeneratorProfile = 'v2';"],
  ['M60', 'v2 trials lose their focus', 'src/strategies/seeded.ts', '.chain((focus) => fc.array(stepWith(domain.actionArbitrary(initial, { focus })), { minLength: 1, maxLength: maxSteps }))', '.chain(() => fc.array(stepWith(domain.actionArbitrary(initial)), { minLength: 1, maxLength: maxSteps }))'],
  ['M61', 'v2 drops long-tail request keys', 'src/domains/rewards/generators.ts', "{ weight: 1, arbitrary: fc.constantFrom('k4', 'k5', 'k6', 'k7', 'k8') }", "{ weight: 1, arbitrary: fc.constantFrom('k1') }"],
  ['M62', 'runner: target container gets the default bridge network', 'src/runner/docker.ts', "'--network', network === 'none' ? 'none' : `container:${network.container}`,", "'--network', network === 'none' ? 'bridge' : `container:${network.container}`,"],
  ['M63', 'runner: writable root filesystem', 'src/runner/docker.ts', "    '--read-only',\n", ''],
  ['M64', 'runner: containers run as root', 'src/runner/docker.ts', "'--user', '65534:65534',", "'--user', '0:0',"],
  ['M65', 'runner: capabilities kept', 'src/runner/docker.ts', "'--cap-drop', 'ALL',", "'--cap-drop', 'NET_RAW',"],
  ['M66', 'runner: docker CLI inherits the whole host environment', 'src/runner/docker.ts', 'const env: NodeJS.ProcessEnv = {};', 'const env: NodeJS.ProcessEnv = { ...source };'],
  ['M67', 'runner: image build may use the network', 'src/runner/docker.ts', "return ['build', '--network', 'none', '--pull=false',", "return ['build', '--pull=false',"],
  ['M68', 'runner: approval hash not compared', 'src/runner/manifest.ts', 'if (approval.data.sourceHash !== target.sourceHash) {', 'if (false) {'],
  ['M69', 'runner: approval not re-checked at execution time', 'src/targets/registry.ts', '      checkApproval(current);\n', ''],
  ['M70', 'runner: manifest accepts unknown fields', 'src/runner/manifest.ts', 'export const targetManifestSchema = z.strictObject({', 'export const targetManifestSchema = z.looseObject({'],
  ['M71', 'runner: adapter output unbounded', 'src/runner/container-target.ts', '      limits.maxLineBytes,\n', '      1 << 30,\n'],
  ['M72', 'runner: teardown leaves the target container', 'src/runner/container-target.ts', 'await Promise.all([removeContainer(this.shimName), removeContainer(this.sutName)]);', 'await removeContainer(this.shimName);'],
  ['M73', 'runner: pod with a step still running is reused', 'src/runner/container-target.ts', 'if (pod.channel.busy || !pod.channel.usable) await discard();', 'if (!pod.channel.usable) await discard();'],
  ['M74', 'runner: no isolation preflight before a run', 'src/application/verify.ts', '  await target.preflight?.();\n', ''],
  ['M75', 'runner: channel timeout never fires', 'src/runner/protocol.ts', 'const timer = setTimeout(() => this.fail(new ProtocolError(`no response to ${op} within ${timeoutMs} ms`)), timeoutMs);', 'const timer = setTimeout(() => undefined, timeoutMs);'],
  // Needs dist/: the CLI signal test runs the built CLI as a child process.
  ['M76', 'runner: no container cleanup when the CLI is interrupted', 'src/runner/docker.ts', 'for (const signal of TERMINATING_SIGNALS) {', 'for (const signal of [] as typeof TERMINATING_SIGNALS[number][]) {', { build: true }],
  ['M77', 'INV-007 accepts a reversal of the wrong earn entry', 'src/domains/rewards/oracles.ts', 'if (exact && added[0]?.reverses === sourceId) return satisfied;', 'if (exact) return satisfied;'],
  ['M78', 'INV-006 ignores in-place edits of foreign ledger rows', 'src/domains/rewards/oracles.ts', 'if (foreign.accounts.length > 0 || foreign.tokens.length > 0 || ledgerChanged) {', 'if (foreign.accounts.length > 0 || foreign.tokens.length > 0 || foreign.ledgerAdded.length > 0 || foreign.ledgerRemoved.length > 0) {'],
  ['M79', 'INV-007 overdraw: ok without effect accepted for any request', 'src/domains/rewards/oracles.ts', "(step.result.status === 'rejected' || repeatedCancellation)", "(step.result.status === 'rejected' || true)"],
  ['M80', 'INV-006 compares foreign ledger rows by position (order-sensitive)', 'src/domains/rewards/oracles.ts', 'const ledgerChanged = ledgerDiff.before.length + ledgerDiff.after.length > 0;', 'const ledgerChanged = !canonicalEquals(foreignBefore, foreignAfter);'],
  ['M81', 'INV-007 accepts a first cancellation answered ok without effect', 'src/domains/rewards/oracles.ts', "if (step.result.status === 'ok' && !stateChanged(step) && !repeatedCancellation) {", 'if (false) {'],
  ['M82', 'observations keep the reported ledger order', 'src/domains/rewards/contract.ts', '      .sort(byKey((row) => row.key))\n', ''],
  ['M83', 'INV-007 ignores ok without effect when the earn never committed', 'src/domains/rewards/oracles.ts', "if (step.result.status === 'rejected') return na('no committed earn with this key in the trace');", "if (!committedEffect(step)) return na('no committed earn with this key in the trace');"],
  ['M84', 'guided: corpus never mutated (fresh sequences only)', 'src/strategies/guided.ts', 'const useFresh = produced < warmup || corpus.length === 0 || random() < GUIDED_FRESH_PROBABILITY;', 'const useFresh = true;'],
  ['M85', 'guided: coverage feedback ignored (corpus never grows)', 'src/strategies/guided.ts', 'if (steps.length > 0 && (novel.length > 0 || shorter.length > 0)) {', 'if (false) {'],
  ['M86', 'guided: domain neighbour edits never applied', 'src/strategies/guided.ts', 'if (domain.neighbourActions && parent.steps.length > 0 && random() < GUIDED_NEIGHBOUR_PROBABILITY) {', 'if (false) {'],
  ['M87', 'rewards guidance: no repeat with a fresh request key', 'src/domains/rewards/guidance.ts', "      edits.push({ kind: 'insert', index: index + 1, action: withInput(a, { requestKey: fresh }) });\n", ''],
  ['M88', 'rewards guidance: key-count feature dropped', 'src/domains/rewards/guidance.ts', "      features.add(`k:${a.kind}:${idem}:${bucket(familyKeys.get(family) ?? 0)}`);\n", ''],
  ['M89', 'rewards guidance: no guard-boundary amounts', 'src/domains/rewards/guidance.ts', 'for (const d of [-1, 0, 1]) if (t.cost - balance + d >= 1) amounts.add(t.cost - balance + d);', 'for (const d of [] as number[]) if (t.cost - balance + d >= 1) amounts.add(t.cost - balance + d);'],
  ["M90", "PL-001 conservation check disabled", "src/domains/points-ledger/oracles.ts", "if (balanceOf(c) !== opening + sum) mismatches.push(", "if (false) mismatches.push("],
  ["M91", "PL-002 extra ledger entries accepted", "src/domains/points-ledger/oracles.ts", "if (added.length !== 1 || matching.length !== 1) return violated(", "if (matching.length < 1) return violated("],
  ["M92", "PL-003 lower bound dropped (use of 0 or less accepted)", "src/domains/points-ledger/oracles.ts", "if (a.input.entered < 1 || a.input.entered > balance) return violated(", "if (a.input.entered > balance) return violated("],
  ["M93", "PL-004 rate earn rounds up", "src/domains/points-ledger/oracles.ts", "const points = Number((BigInt(entered) * BigInt(store.rateBps)) / 10_000n);", "const points = Math.ceil((entered * store.rateBps) / 10_000);"],
  ["M94", "PL-004 zero-point earn treated as valid", "src/domains/points-ledger/oracles.ts", "return points >= 1 ? points : undefined;", "return points;"],
  ["M95", "PL-005 rejected mutation ignored", "src/domains/points-ledger/oracles.ts", "if (canonicalEquals(step.before, step.after)) return satisfied;", "return satisfied;"],
  ["M96", "PL-006 stamp-mode store acceptance ignored", "src/domains/points-ledger/oracles.ts", "storeOf(initial, op.storeId)?.mode === 'stamp' && result.status === 'ok'", "false && result.status === 'ok'"],
  ["M97", "PL-007 foreign ledger entries ignored", "src/domains/points-ledger/oracles.ts", "const foreign = addedRows(step).filter((r) => !targets.has(keyOf(r.storeId, r.customerId)));", "const foreign: LedgerEntry[] = [];"],
  ["M98", "PL-008 summary cap ignored", "src/domains/points-ledger/oracles.ts", "...before.recent].slice(0, params.limit);", "...before.recent];"],
  ["M99", "PL-009 only the submitted order is tried", "src/domains/points-ledger/oracles.ts", "for (const order of permutations(ops.length))", "for (const order of [ops.map((_, i) => i)])"],
  ["M100", "PL-009 reported balances not compared", "src/domains/points-ledger/oracles.ts", "got.status !== 'ok' || got.amount !== want.amount || got.balance !== want.balance", "got.status !== 'ok' || got.amount !== want.amount"],
  ["M101", "PL-009 final balances not compared", "src/domains/points-ledger/oracles.ts", "if (!after || balanceOf(after) !== want.balance || !canonicalEquals(after.recent, want.recent)) return false;", "if (!after || !canonicalEquals(after.recent, want.recent)) return false;"],
  ["M102", "PL-009 appended ledger entries not compared", "src/domains/points-ledger/oracles.ts", "return removedRows(step).length === 0 && canonicalEquals(added, replay.rows);", "return added.length >= 0;"],
  ["M103", "PL-009 failures accepted when not allowed", "src/domains/points-ledger/oracles.ts", "if (failed.length > 0 && !params.allowFailed) return violated(", "if (false) return violated("],
  ["M104", "PL-009 failed operations replayed as if submitted", "src/domains/points-ledger/oracles.ts", "    if (results[i]?.status === 'failed') continue;\n", "\n"],
  ["M105", "PL-009 recent summaries not compared", "src/domains/points-ledger/oracles.ts", "if (!after || balanceOf(after) !== want.balance || !canonicalEquals(after.recent, want.recent)) return false;", "if (!after || balanceOf(after) !== want.balance) return false;"],
  ["M106", "PL-009 replay lets a use exceed the balance", "src/domains/points-ledger/oracles.ts", "else if (op.entered >= 1 && op.entered <= record.balance) amount = op.entered;", "else if (op.entered >= 1) amount = op.entered;"],
  ["M107", "batch results dropped by opsOf (PL-006/PL-007 ignore concurrent operations)", "src/domains/points-ledger/oracles.ts", "if (result.status !== 'batch' || result.results.length !== a.input.ops.length) return [];\n  return a.input.ops.map", "return [];\n  return a.input.ops.map"],
  ["M108", "target log never captured for a violating trial", "src/harness/trial-runner.ts", "const wantLog = result.status !== 'completed' || this.input.logCapture === 'always';", "const wantLog = this.input.logCapture === 'always';"],
  ["M109", "target log captured after close (container pod may be gone)", "src/harness/trial-runner.ts", "    // Diagnostics before close: a container target may discard its pod on close.\n", "    await this.session.close().catch(() => undefined);\n"],
  ["M110", "container pod torn down without a last log read", "src/runner/container-target.ts", "      await captureNow(LOG_CAPTURE_ON_DISCARD_MS).catch(() => undefined);\n", "\n"],
  ["M111", "container log streams concatenated instead of merged by timestamp", "src/runner/logs.ts", "return ka < kb ? -1 : ka > kb ? 1 : a.order - b.order;", "return a.order - b.order;"],
  ["M112", "container log cut keeps the oldest output", "src/runner/logs.ts", "kept = kept.slice(kept.length - maxLines);", "kept = kept.slice(0, maxLines);"],
  ["M113", "failed log capture silently dropped from the index", "src/application/target-logs.ts", "      index.push({ label: e.label, trialStatus: e.trialStatus, file: null, truncated: null, error: e.error ?? 'no log' });\n", "\n"],
  ["M114", "finding replay log not kept", "src/application/finding.ts", "  args.onTrial?.('replay', replayTrial);\n", "\n"],
  ["M115", "approval content binding not checked (edited approved rule stays authoritative)", "src/oracle/registry.ts", "if (bound !== undefined && bound !== ruleContentHash(rule)) {", "if (false && bound !== ruleContentHash(rule)) {"],
  ["M116", "rule content hash omits params (parameter edits keep the approval)", "src/core/rule-hash.ts", "const { approval: _approval, approvalRecord: _record, ...content } = rule;", "const { approval: _approval, approvalRecord: _record, params: _params, ...content } = rule;"],
  ["M117", "replay re-checks the content binding against a partial rule (bound findings cannot replay)", "src/application/replay.ts", "      approvalRecord: recordedApproval,", "      approvalRecord: finding.rule.approvalRecord as NonNullable<Rule['approvalRecord']>,"],
  ["M118", "spec approve writes an unbound approval record", "src/application/spec-review.ts", "approvalRecord: { by, date, scope, ruleHash } }", "approvalRecord: { by, date, scope } }"],
  ["M119", "proposal schema accepts unknown keys (approval fields from the model)", "src/assist/proposals.ts", "export const proposalSchema = z.strictObject({", "export const proposalSchema = z.looseObject({"],
  ["M120", "proposal grounding not checked (invented quotes accepted)", "src/assist/proposals.ts", "else if (!doc.includes(normalise(c.quote))) issues.push", "else if (false) issues.push"],
  ["M121", "proposal may reuse an existing rule id", "src/assist/proposals.ts", "if (args.existingRuleIds.has(p.id)) reasons.push", "if (false) reasons.push"],
  ["M122", "control characters accepted in model text", "src/assist/proposals.ts", ".refine((s) => !CONTROL.test(s),", ".refine((s) => true || !CONTROL.test(s),"],
  ["M123", "document delimiters not neutralised in the prompt", "src/assist/prompt.ts", "return m.replace('<<<', '‹‹‹');", "return m;"],
  ["M124", "adoption accepts stale documents", "src/application/spec-review.ts", "if (stale.length > 0) throw new ConfigError", "if (false) throw new ConfigError"],
  ["M125", "adoption does not check the answer hash", "src/application/spec-review.ts", "if (`sha256:${sha256Hex(text)}` !== record.response.sha256) throw", "if (false) throw"],
  ["M126", "adopted proposal not marked draft", "src/assist/proposals.ts", "    approval: 'draft',\n    source: { kind: 'inferred'", "    approval: 'approved',\n    source: { kind: 'inferred'"],
  ["M127", "egress approval not required for a network provider", "src/application/propose.ts", "if (descriptor.egress !== 'none' && egressApprovedBy.length === 0) {", "if (false) {"],
  ["M128", "worst-case cost not checked before the call", "src/application/propose.ts", "if (worstCaseCostUsd > budget.maxCostUsd) {", "if (false) {"],
  ["M129", "request size not checked before the call", "src/application/propose.ts", "if (chars > budget.maxInputChars) throw", "if (false) throw"],
  ["M130", "rule edited after approval does not affect the exit code (run looks clean)", "src/application/verify-report.ts", "decideExit(executionStatus, approvedStatuses, staleApprovals.length)", "decideExit(executionStatus, approvedStatuses)"],
  ["M131", "history: a changed dependency still counts as current", "src/application/history.ts", "const freshness: Freshness = changed ? 'stale' :", "const freshness: Freshness = false ? 'stale' :"],
  ["M132", "history: rule content change not checked for rule evidence", "src/application/history.ts", "if (r.contentHash !== hash) {", "if (false) {"],
  ["M133", "history: integrity audit ignored", "src/application/history.ts", "const integrityOk = audit.ok && report !== null;", "const integrityOk = report !== null;"],
  ["M134", "history: target content not compared", "src/application/history.ts", "compare('target', m.target.contentHash, target.hash, target.note)", "compare('target', m.target.contentHash, m.target.contentHash, target.note)"],
  ["M135", "history: engine compared at the wrong code root", "src/application/history.ts", "p = hashCodeTree(join(this.root, codeRoot), ext)", "p = hashCodeTree(join(this.root, 'src'), '.ts')"],
  ["M136", "history: an older replay shown as the latest", "src/application/history.ts", "if (!prev || prev.createdAt < r.createdAt)", "if (!prev)"],
  ["M137", "report does not record rule content hashes (per-rule freshness lost)", "src/application/verify-report.ts", "      contentHash: ruleContentHash(rule),\n", "\n"],
  ["M138", "scenario pack: invalid actions dropped silently instead of refused", "src/specification/scenario-pack.ts", "if (!action.success) for (const issue of formatZodIssues(action.error)) issues.push", "if (false) for (const issue of formatZodIssues(action.error)) issues.push"],
  ["M139", "scenario proposal: non-contract actions accepted", "src/assist/scenarios.ts", "else for (const issue of formatZodIssues(action.error)) reasons.push(`actions.${i}: ${issue}`);", "else if (false) reasons.push('');"],
  ["M140", "scenario proposal schema accepts unknown keys (expected outcomes)", "src/assist/scenarios.ts", "export const scenarioProposalSchema = z.strictObject({", "export const scenarioProposalSchema = z.looseObject({"],
  ["M141", "scenario proposal may target rules not in the spec", "src/assist/scenarios.ts", "for (const r of p.targetsRules) if (!ruleIds.has(r)) reasons.push", "for (const r of p.targetsRules) if (false) reasons.push"],
  ["M142", "scenario proposal may reuse a built-in or pack scenario id", "src/assist/scenarios.ts", "if (args.reservedIds.has(p.id)) reasons.push", "if (false) reasons.push"],
  ["M143", "scenario pack not planned", "src/application/trial-plan.ts", "[...domain.targetedScenarios(initial), ...(args.extraScenarios ?? [])]", "[...domain.targetedScenarios(initial)]"],
  ["M144", "proposal kind not checked on adoption", "src/application/spec-review.ts", "if (recordKind !== kind) throw", "if (false) throw"],
  ["M145", "adoption into a pack drops the existing scenarios", "src/application/spec-review.ts", "scenarios: [...(base?.scenarios ?? []), ...chosen", "scenarios: [...chosen"],
  ["M146", "explanation: a cited value that differs from the evidence is accepted", "src/assist/explanations.ts", "else if (!canonicalEquals(recorded, e.value)) reasons.push", "else if (false) reasons.push"],
  ["M147", "explanation: a pointer to nothing is accepted", "src/assist/explanations.ts", "if (recorded === undefined) reasons.push(", "if (false) reasons.push("],
  ["M148", "explanation: a hypothesis may rest on a rejected claim", "src/assist/explanations.ts", "else if (claim.status !== 'checked') reasons.push", "else if (false) reasons.push"],
  ["M149", "explanation answer schema accepts unknown keys (a verdict or severity)", "src/assist/explanations.ts", "const answerSchema = z.strictObject({", "const answerSchema = z.object({"],
  ["M150", "explanation: every rule's verdicts exposed and citable, not only the violated rule's", "src/assist/explanations.ts", "verdict: s.verdicts[finding.rule.id] ?? null,", "verdict: s.verdicts,"],
  ["M151", "explanation: delimiter-like text in recorded evidence not neutralised", "src/assist/explanations.ts", "return m.replace('<<<', '‹‹‹');", "return m;"],
  ["M152", "explain: a finding that no longer matches its manifest is explained", "src/application/explain.ts", "if (artifact.integrity === 'mismatch') {", "if (false) {"],
  ["M153", "finding integrity always reported as verified (replay and explain)", "src/application/finding-file.ts", "integrity = listed.sha256 === hash ? 'verified_against_manifest' : 'mismatch';", "integrity = 'verified_against_manifest';"],
  ["M154", "JSON pointer: array index with leading zeros accepted", "src/assist/explanations.ts", "if (!/^(0|[1-9]\\d*)$/.test(key) || Number(key) >= current.length) return undefined;", "if (Number(key) >= current.length) return undefined;"],
  ["M155", "JSON pointer: inherited properties resolvable", "src/assist/explanations.ts", "Object.prototype.hasOwnProperty.call(current, key)", "key in current"],
  ["M156", "benchmark: pack comparators reported without their model cost", "src/application/benchmark.ts", "c.scenarioPack && request.scenarioPack ? request.scenarioPack.modelCost : NO_MODEL_COST", "NO_MODEL_COST"],
  ["M157", "benchmark: scenario pack not passed to pack comparators' cells", "src/application/benchmark.ts", "...(comparator.scenarioPack && args.pack ? { scenarioPack: args.pack } : {}),", "...({}),"],
  ["M158", "benchmark: scenario pack accepted in a held-out run", "src/application/benchmark.ts", "if (request.scenarioPack && request.heldout) {", "if (false) {"],
  ["M159", "benchmark: a missing proposal record is skipped (cost reported as lower)", "src/application/benchmark.ts", "      throw new ConfigError(`scenario pack ${pack.id} comes from proposal", "      continue;\n      throw new ConfigError(`scenario pack ${pack.id} comes from proposal"],
  ["M160", "model cost: an inferred scenario without a proposal reference is not refused", "src/benchmark/model-cost.ts", "if (!m) throw new ConfigError(", "if (!m) continue;\n    if (false) throw new ConfigError("],
  ["M161", "model cost: a rule proposal counted as the source of a pack", "src/benchmark/model-cost.ts", "if (record.kind !== 'scenarios') throw", "if (false) throw"],
  ["M162", "benchmark: a proposal record with another id accepted", "src/application/benchmark.ts", "if (!parsed.success || parsed.data.proposalId !== id) throw", "if (!parsed.success) throw"],
  ["M163", "report: per-rule checks by action kind not recorded", "src/application/verify-report.ts", "s.byAction.set(step.action.kind, (s.byAction.get(step.action.kind) ?? 0) + 1);", ";"],
  ["M164", "report: a targeted scenario listed for a rule its trial did not exercise", "src/application/verify-report.ts", "if (exercised && plan.scenarioId !== null) s.scenarios.add", "if (plan.scenarioId !== null) s.scenarios.add"],
  ["M165", "report: exercising scenarios dropped", "src/application/verify-report.ts", "exercisingScenarios: stats ? [...stats.scenarios].sort() : [],", "exercisingScenarios: [],"],
  ["M166", "container target: operations per action kind not declared", "src/targets/registry.ts", "    operations: Object.fromEntries(Object.entries(target.manifest.adapter.actions)", "    _operations: Object.fromEntries(Object.entries(target.manifest.adapter.actions)"],
  ["M167", "history: the target's operations not attached to the rule evidence", "src/application/history.ts", "operation: operations?.[action] ?? null", "operation: null"],
  ["M168", "history: a report without action counts shown as exercised by nothing instead of unknown", "src/application/history.ts", "exercisedBy: r.exercisedByAction === undefined ? null :", "exercisedBy: r.exercisedByAction === undefined ? [] :"],
  ["M169", "ui: Host header not checked (DNS rebinding)", "src/ui/server.ts", "if (host !== `127.0.0.1:${port}` &&", "if (false && host !== `127.0.0.1:${port}` &&"],
  ["M170", "ui: wrong session token accepted", "src/ui/server.ts", "throw new HttpError(401, 'missing or wrong session token');", "void 0;"],
  ["M171", "ui: cross-origin POST accepted", "src/ui/server.ts", "throw new HttpError(403, 'cross-origin request refused');", "void 0;"],
  ["M172", "ui: POST without JSON content type accepted", "src/ui/server.ts", "throw new HttpError(415, 'Content-Type must be application/json');", "void 0;"],
  ["M173", "ui: a path escaping the package root accepted", "src/ui/server.ts", "if (rel.startsWith('..') || isAbsolute(rel)) throw", "if (isAbsolute(rel)) throw"],
  ["M174", "ui: run id pattern not anchored", "src/ui/server.ts", "const RUN_ID = /^run-[0-9A-Za-z]+-[0-9a-f]{8}$/;", "const RUN_ID = /run-[0-9A-Za-z]+-[0-9a-f]{8}/;"],
  ["M175", "ui: a second verification started while one runs", "src/ui/server.ts", "if (job?.status === 'running') throw new HttpError(409", "if (false) throw new HttpError(409"],
  ["M176", "ui: listens on every interface", "src/ui/server.ts", "server.listen(options.port ?? 0, '127.0.0.1',", "server.listen(options.port ?? 0, '0.0.0.0',"],
  ["M177", "ui: content security policy not sent", "src/ui/server.ts", "'Content-Security-Policy': CSP,", "'X-Unused-Policy': CSP,"],
  ["M178", "ui: oversized request body accepted", "src/ui/server.ts", "if (size > MAX_BODY) {", "if (size > MAX_BODY * 1024) {"],
  ["M179", "ui: cancel does not abort the run", "src/ui/server.ts", "      job.controller.abort();", "      void job.controller;"],
  ["M180", "engine: no event-loop turn between trials (cancel undeliverable)", "src/application/trial-plan.ts", "    await yieldToEventLoop();", "    ;"],
  ["M181", "plan preview: an unapproved rule shown as judged", "src/application/plan-preview.ts", "judged: judged.has(r.id), reason:", "judged: true, reason:"],
  ["M182", "korean report: no observed violation worded as no defect", "src/evidence/summary-ko.ts", "  no_violation_observed: '범위 내 위반 미관찰',", "  no_violation_observed: '결함 없음',"],
  ["M183", "korean report: integrity claimed for a tampered run", "src/evidence/summary-ko.ts", "if (audit.ok) L.push(`실행 폴더의 증거", "if (true) L.push(`실행 폴더의 증거"],
  ["M184", "ui page: a POST without a payload sent without a JSON body (refused by the server)", "ui/app.js", "const payload = method === 'POST' ? JSON.stringify(body ?? {}) : undefined;", "const payload = body ? JSON.stringify(body) : undefined;"],
  ["M185", "ui page: the spec is not kept in step with the target's domain", "ui/app.js", "if (!target || (spec && spec.domain === target.domain)) return;", "if (!target || spec) return;"],
  ["M186", "ui page: a stale session token shown as the raw 401 error", "ui/app.js", "if (res.status === 401) throw new Error(", "if (false) throw new Error("],
  ["M187", "cleanup: containers of live (or unknown) owner processes removed without --include-live", "src/application/cleanup.ts", "if (ownerProcess !== 'gone' && !options.includeLive) {", "if (false) {"],
  ["M188", "cleanup: a labelled container outside the runner naming removed", "src/application/cleanup.ts", "if (!c.name.startsWith('banrye-')) {", "if (false) {"],
  ["M189", "cleanup: --dry-run removes", "src/application/cleanup.ts", "    if (options.dryRun) {", "    if (false) {"],
  ["M190", "cleanup: a failed removal counted as removed", "src/application/cleanup.ts", "action: r.ok ? 'removed' : 'failed'", "action: 'removed'"],
  ["M191", "cleanup: owner liveness inverted", "src/runner/docker.ts", "return exists(Number(m[1])) ? 'alive' : 'gone';", "return exists(Number(m[1])) ? 'gone' : 'alive';"],
  ["M192", "cleanup: listing ignores the BANRYE label (every container considered)", "src/runner/docker.ts", "'--filter', `label=${MANAGED_LABEL}`, '--format'", "'--format'"],
  ["M193", "ui page: an engine error shown without its original text", "ui/app.js", "return { ko: hit ? hit[1] : '요청을 처리하지 못했습니다.', original: message };", "return { ko: hit ? hit[1] : '요청을 처리하지 못했습니다.', original: null };"],
  ["M194", "ui page: staleness reason particle wrong (object form used as subject)", "ui/app.js", "return `${REASONS_KO[m[1]][0]} 실행 이후 바뀜`;", "return `${REASONS_KO[m[1]][1]} 실행 이후 바뀜`;"],
  ["M195", "ui page: a run opens only by mouse click on its row (no button)", "ui/app.js", "td(el('button', { class: 'link', onclick: () => showRun(r.runId) }, r.runId)),", "td(r.runId),"],
  ["M196", "anthropic provider: SDK retries on (spend outside the cost gate)", "src/providers/anthropic.ts", "new Anthropic({ maxRetries: 0,", "new Anthropic({ maxRetries: 2,"],
  ["M197", "anthropic provider: a refusal or truncated answer recorded as a normal end", "src/providers/anthropic.ts", "if (message.stop_reason !== 'end_turn') {", "if (message.stop_reason === 'stop_sequence') {"],
  ["M198", "anthropic provider: cost gate skipped for network providers", "src/application/propose.ts", "if (worstCaseCostUsd > budget.maxCostUsd) {", "if (worstCaseCostUsd > budget.maxCostUsd && descriptor.egress === 'none') {"],
  ['M28', 'INV-007 overdraw boundary off-by-one', 'src/domains/rewards/oracles.ts', 'if (before < earnAmount) {', 'if (before < earnAmount - 1) {'],
];

const onlyIdx = process.argv.indexOf('--only');
const only = onlyIdx > 0 ? new Set(process.argv[onlyIdx + 1].split(',')) : null;
const results = [];
for (const [id, description, file, from, to, options = {}] of MUTANTS) {
  if (only && !only.has(id)) continue;
  const original = readFileSync(file, 'utf8');
  const occurrences = original.split(from).length - 1;
  if (occurrences !== 1) {
    results.push({ id, description, file, status: 'invalid', detail: `pattern found ${occurrences} times` });
    continue;
  }
  writeFileSync(file, original.replace(from, to));
  let status;
  let detail = '';
  try {
    if (options.build) execFileSync('pnpm', ['-s', 'build'], { stdio: 'pipe', timeout: 300_000 });
    execFileSync('pnpm', ['-s', 'vitest', 'run', '--reporter=dot'], { stdio: 'pipe', timeout: 300_000 });
    status = 'survived';
  } catch (error) {
    status = 'killed';
    const out = String(error.stdout ?? '') + String(error.stderr ?? '');
    const failed = out.match(/Tests\s+(\d+) failed/);
    detail = failed ? `${failed[1]} tests failed` : 'suite failed (compile/runtime)';
  } finally {
    writeFileSync(file, original);
    if (options.build) execFileSync('pnpm', ['-s', 'build'], { stdio: 'pipe', timeout: 300_000 });
  }
  results.push({ id, description, file, status, detail });
  console.log(`${id} ${status.padEnd(8)} ${description}${detail ? ` (${detail})` : ''}`);
}
const killed = results.filter((r) => r.status === 'killed').length;
const valid = results.filter((r) => r.status !== 'invalid').length;
console.log(`\nkilled ${killed} / ${valid} valid engine mutants; invalid ${results.length - valid}`);
const jsonIdx = process.argv.indexOf('--json');
if (jsonIdx > 0) writeFileSync(process.argv[jsonIdx + 1], JSON.stringify({ date: new Date().toISOString(), results }, null, 2));
process.exitCode = killed === valid ? 0 : 1;
