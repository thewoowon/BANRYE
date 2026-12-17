# Evidence format (v1)

```
.banrye/runs/<run-id>/
  manifest.json        banrye.manifest/v2 — provenance (engine version + executing code hash), budget, seed, generator, status, artifact hashes
  report.json          banrye.report/v1   — rule verdicts, counts by strategy, trials, findings index, errors
  findings/<id>.json   banrye.finding/v2  — rule, initial state, original + minimized traces, shrink log, replay
  summary.md           human-readable, informational only (not a certification)
.banrye/replays/<replay-id>/replay.json  banrye.replay/v2 — compatibility checks, integrity, result, steps
```

- Trace = explicit actions + per-step `{before, result, after, verdicts}` + violated verdict
  (`expected`, `actual`, `message`) + `observationsHash` (canonical hash of index/action/before/result/after).
- Rule counts: `satisfied`, `violated`, `inconclusive`, `notApplicable`; `exercisedChecks = satisfied + violated`.
- Hashing: see ADR-0004 and `src/core/canonical-json.ts`. Verify with `banrye audit --run <dir>`.
- Engine identity: `engine = { name, version, codeHash, codeRoot }` (ADR-0006). v1 evidence is refused.
- Stale evidence: a replay with a different engine version or engine code hash, domain contract, target content hash, oracle or
  initial-state hash is refused (`blocked`); a new run must be created instead.
- Report rule entries carry `contentHash` (ADR-0021; the rule's ADR-0020 content hash as judged) and, for
  unapproved rules, `approvalNote` (ADR-0020). Reports written before these ADRs simply lack the fields.

## Scenario packs (ADR-0022)
`banrye.scenarios/v1`: `{schemaVersion, id, domain, domainContractVersion, scenarios[{id, intent, targetsRules,
actions, source {kind: human|inferred, ref}}]}`. A run that used one records `manifest.scenarioPack {path, id,
hash (canonical), scenarios}`; the field is absent otherwise and in earlier manifests. Proposal records carry
`kind: rules|scenarios` (absent = rules, records before ADR-0022).

## Rule-to-operation evidence (ADR-0025)
Each report rule has `exercisedByAction` (exercised checks, satisfied + violated, keyed by the kind of the action
at that step; the values sum to `exercisedChecks`) and `exercisingScenarios` (the targeted scenario ids of trials
that exercised the rule). Both are absent in earlier reports, and empty for unapproved rules. In `history --json`,
each rule's evidence carries `exercisedBy[{action, checks, operation}]` and `scenarios`. `operation` comes from the
target's declaration (container manifests: `METHOD path`) and is null for in-process fixtures. Both fields are
`null` when the report predates ADR-0025.

## Benchmark model cost (ADR-0024)
`results.json` `aggregates[].modelCost {calls, inputTokens, outputTokens, usageSource none|reported|estimated|mixed,
costUsd, oneTimeMs, basis, proposals[{proposalId, recordHash, provider, model, egress, inputTokens, outputTokens,
usageSource, costUsd, durationMs}]}`. The benchmark `manifest.json` has `scenarioPack {path, id, hash, scenarios,
proposals[{proposalId, recordHash}]}`, or `null` when no pack was used. `report.md` has a "Model cost" section.

## Explanations (ADR-0023)
`<out>/explanations/<id>/explanation.json` (`banrye.explanation/v1`):
- `label`, `engine`, `provider`, `budget`;
- `finding {path, hash, integrity, findingId, runId, target}`;
- `verdict {ruleId, oracleId, violationStepIndex, message}`: copied from the finding; the authority;
- `request {file, sha256, promptVersion, nonce, chars, neutralisedDelimiters, worstCaseCostUsd}`;
- `call`, `usage`, `costUsd`, `response {file, sha256, chars}`;
- `validation {response, detail, summary, claims[{index, status checked|rejected, reasons, claim}],
  hypotheses[{index, status unverified|rejected, reasons, hypothesis}], suggestedChecks}`;
- `summary {claimsChecked, claimsRejected, hypothesesUnverified, hypothesesRejected}`.
Next to it are `request.json` (`banrye.explanation-request/v1`, hash in `request.sha256`) and `response.txt`
(the raw answer). Explanations are outside runs and are not listed in any manifest.

## Verification memory (ADR-0021)
`banrye history` writes nothing. It reads `<out>/runs/*/manifest.json` and `report.json`, runs the integrity
audit, and compares each run's recorded identities with the current ones: engine code at the recorded code
root, target content (adapter included), spec file, domain contract, lockfile. Result (`banrye.history/v1`,
`--json`): per run `dependencies[] {name, recorded, current, state: same|changed|unavailable, note}` and
`freshness: current|stale|unverifiable` with reasons. With `--spec` and `--target` it adds `evidence.rules[]`:
`{ruleId, title, source, authority, approvalNote, contentHash, current, latest}`. Here `current` and
`latest` are `{runId, status, exercisedChecks, violations, inconclusive, findings[{findingId, replayAtRun,
latestReplay}], freshness, reasons}`. Runs older than `banrye.manifest/v2` are listed as unreadable.

## Benchmark artifacts (M2)
`<out>/benchmarks/<bench-id>/`:
- `manifest.json` — `banrye.benchmark/v1`: engine identity (version, codeHash, codeRoot), suite (path, id,
  version, canonical hash), spec (id, version, hash), domain contract, seeds, per-cell budget, comparator
  definitions, runtime, `evaluation {kind, note}`, `notRun` (D/E), `authorship` (suite field or null),
  `heldout` (null, or `{sealHash, freezeCodeHash, checks[], dryRun, priorRunsWithSameSeal}` for a sealed
  run), exit code, and artifact hashes for `results.json` (canonical-json) and `report.md` (raw-bytes).
- `results.json` — `banrye.benchmark-results/v1` (fields added in ADR-0011: cell `audit`, aggregate
  `reliability`; earlier files simply lack them): witness checks, one cell per (target, comparator, seed)
  with detected/unexpected rules, trials and ms to detection, minimized trace and replay state, B's rule
  switch; aggregates (Wilson 95%) and paired comparisons (exact sign test); validity problems.
  Layout: since the debt cleanup (report §18) `cells` is written one compact row per line and every other
  field is indented as before. Only whitespace differs, so the canonical-json hash and any JSON reader are
  unaffected; earlier evidence files keep their fully indented layout and are not rewritten.
- Recorded input paths (`spec.path` in run and benchmark manifests, `suite.path`) are relative to the package
  root with `/` separators (report §18.6); inputs are identified by content hash, the path is only a label.
  Evidence produced before that change records absolute paths.
- `report.md` — human-readable report with the mandatory non-blind/exploratory caveat.
Cells are not persisted as run directories; `banrye audit` does not apply to them.

## Generator profile (ADR-0014)
A seeded generator descriptor (`manifest.strategies.generator`, a seeded finding's `origin.generator`) carries
`profile: "v2"` when the per-trial focus generator produced the trials (the default from ADR-0014 until the
pilot #2 decision, report §20; now only the `C-gen-v2`/`C-seeded-v2` ablations); the field is absent for v1,
the default, and in all evidence before ADR-0014.

## Explorer (ADR-0012)
`manifest.strategies.generator` and a seeded finding's `origin.generator` carry `explorer: "model"` when the
model explorer produced the trials (`explorer: "guided"` for the coverage-guided explorer, ADR-0017); the field is absent for the default sequence explorer (and in all
earlier evidence). Model-explorer trials have `plannedLength` = actions actually executed. Replay never uses
the generator: findings store explicit action sequences.

## Held-out freeze and seal (ADR-0010)
- `banrye.heldout-freeze/v1`: `createdAt`, `engine {name, version, codeHash, codeRoot}`, `gitHead`,
  `spec {path, hash}` (canonical JSON hash), `fixtureFiles[] {path, sha256}` (raw bytes of `service.ts`,
  `adapter.ts`, `reference-model.ts`), `note`.
- `banrye.heldout-seal/v1`: `createdAt`, `suite {path, id, version, hash}`, `files[] {path, sha256}` (suite,
  held-out index, each variant; raw bytes), `sealHash = canonicalHash({schema, suiteHash, files sorted by
  path})`, `note`. `createdAt` values are self-reported and carry no ordering guarantee.
Both files are written exclusively (never overwritten).
