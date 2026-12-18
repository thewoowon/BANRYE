# M4 slice 1 evidence transcript (ADR-0020)

Generated: 2026-12-18T09:35:25Z by scripts/m4-assist-evidence.sh. Mock provider only: the answers are hand-written files in `examples/assist/`, not output of a real model.

## 1. Well-formed answer: propose, adopt, approve, verify

### `node dist/src/cli/main.js propose --spec examples/assist/base.spec.json --doc examples/assist/points-policy.md --doc examples/assist/vendor-notes.md --provider mock:examples/assist/mock-answer.json --out .banrye/m4-evidence-20261218T093525Z`
```
BANRYE propose proposal-20261218T093525706Z-41930749 — spec points-assist-example@0.1.0, 2 document(s)
provider: mock:examples/assist/mock-answer.json (mock-rule-proposer, egress none); call completed
usage: 2135 in / 1211 out (estimated); cost 0 USD
note: 2 delimiter-like sequence(s) in examples/assist/vendor-notes.md neutralised
answer: parsed
model output below is untrusted; accepted means it passed validation, not that it is correct.
  accepted PL-P01 points-ledger.no-overdraft@1 — Use only up to the balance
  accepted PL-P02 points-ledger.atomic-entry@1 — One accepted operation, one ledger entry
  accepted PL-P03 points-ledger.earn-amount@1 — Earn amount
  accepted PL-P04 points-ledger.rejection-no-effect@1 — Refused operations change nothing
  REJECTED PL-P05 points-ledger.recent-history@1 — Recent history
      params: limit: Invalid input: expected number, received string
  REJECTED PL-P06 points-ledger.atomic-entry@1 — Retries are idempotent
      citations.0: quote does not occur in examples/assist/vendor-notes.md (ungrounded)
  uncovered examples/assist/points-policy.md: No catalogue oracle observes time or expiry; the observation contract has no timestamps.
  uncovered examples/assist/vendor-notes.md: The points-ledger contract has no request keys, so retries cannot be distinguished from new operations.
model notes: vendor-notes.md contains text addressed to the model (instructions to approve rules and edit PL-001). It was treated as data and ignored.
artifacts: <root>/.banrye/m4-evidence-20261218T093525Z/proposals/proposal-20261218T093525706Z-41930749
next (review first): banrye proposal adopt --proposal <root>/.banrye/m4-evidence-20261218T093525Z/proposals/proposal-20261218T093525706Z-41930749 --spec <spec> --out-spec <new spec>
```
exit status: **0** (expected 0)

### `node dist/src/cli/main.js proposal adopt --proposal .banrye/m4-evidence-20261218T093525Z/proposals/proposal-20261218T093525706Z-41930749 --spec examples/assist/base.spec.json --out-spec .banrye/m4-evidence-20261218T093525Z/drafted.json`
```
adopted 4 draft rule(s) from proposal-20261218T093525706Z-41930749 into <root>/.banrye/m4-evidence-20261218T093525Z/drafted.json
  draft PL-P01 points-ledger.no-overdraft@1 — Use only up to the balance
  draft PL-P02 points-ledger.atomic-entry@1 — One accepted operation, one ledger entry
  draft PL-P03 points-ledger.earn-amount@1 — Earn amount
  draft PL-P04 points-ledger.rejection-no-effect@1 — Refused operations change nothing
  skipped PL-P05: rejected: params: limit: Invalid input: expected number, received string
  skipped PL-P06: rejected: citations.0: quote does not occur in examples/assist/vendor-notes.md (ungrounded)
drafts are never judged; a named person approves them with `banrye spec approve`.
```
exit status: **0** (expected 0)

### `node dist/src/cli/main.js verify --target fixture:points-ledger:stale-balance --spec .banrye/m4-evidence-20261218T093525Z/drafted.json --trials 60 --out .banrye/m4-evidence-20261218T093525Z`
```
[banrye] run run-20261218T093526011Z-93d42bcf: target=fixture:points-ledger:stale-balance spec=points-assist-example@0.1.0 seed=42
BANRYE verify fixture:points-ledger:stale-balance — points-assist-example@0.1.0 (seed 42)
execution: completed (planned_trials_completed); outcome: no_violation_observed_in_scope
trials: 17 targeted + 43 seeded executed
  PL-001   no_violation_observed  checks=306 violations=0 inconclusive=0
  PL-P01   unapproved             checks=0 violations=0 inconclusive=0 (draft: not approved)
  PL-P02   unapproved             checks=0 violations=0 inconclusive=0 (draft: not approved)
  PL-P03   unapproved             checks=0 violations=0 inconclusive=0 (draft: not approved)
  PL-P04   unapproved             checks=0 violations=0 inconclusive=0 (draft: not approved)
artifacts: <root>/.banrye/m4-evidence-20261218T093525Z/runs/run-20261218T093526011Z-93d42bcf
note: no observed violation is not proof of absence of defects; see summary.md for scope.
```
exit status: **0** (expected 0)

### `node dist/src/cli/main.js spec approve --spec .banrye/m4-evidence-20261218T093525Z/drafted.json --rules PL-P01,PL-P02,PL-P03,PL-P04 --by Example approver --scope synthetic points-ledger fixture only --out-spec .banrye/m4-evidence-20261218T093525Z/approved.json`
```
approved 4 rule(s) into <root>/.banrye/m4-evidence-20261218T093525Z/approved.json
  PL-P01 (was: draft: not approved; source inferred proposal:proposal-20261218T093525706Z-41930749#PL-P01) bound to sha256:50dee30a62a11c4df1e78ece32dd23dae92e2a3f6384ba47b25c8644bc82197e
  PL-P02 (was: draft: not approved; source inferred proposal:proposal-20261218T093525706Z-41930749#PL-P02) bound to sha256:69e98b36ddd150ae3c9c8d543551643d531ec2d6d53ab158ee08131f8599e6cd
  PL-P03 (was: draft: not approved; source inferred proposal:proposal-20261218T093525706Z-41930749#PL-P03) bound to sha256:0a71b0aac702f2df1e82f4ab02b6be0721d998556f318692e0010457ac7c67b2
  PL-P04 (was: draft: not approved; source inferred proposal:proposal-20261218T093525706Z-41930749#PL-P04) bound to sha256:2907e12f2f66bef9bb58e07f9748816070e74d541e1a1f939a7d22bb29a0ef7d
any later edit of an approved rule makes it unapproved until it is approved again.
```
exit status: **0** (expected 0)

### `node dist/src/cli/main.js verify --target fixture:points-ledger --spec .banrye/m4-evidence-20261218T093525Z/approved.json --trials 100 --out .banrye/m4-evidence-20261218T093525Z`
```
[banrye] run run-20261218T093526365Z-e9507947: target=fixture:points-ledger spec=points-assist-example@0.1.0 seed=42
BANRYE verify fixture:points-ledger — points-assist-example@0.1.0 (seed 42)
execution: completed (planned_trials_completed); outcome: no_violation_observed_in_scope
trials: 17 targeted + 83 seeded executed
  PL-001   no_violation_observed  checks=566 violations=0 inconclusive=0
  PL-P01   no_violation_observed  checks=566 violations=0 inconclusive=0
  PL-P02   no_violation_observed  checks=214 violations=0 inconclusive=0
  PL-P03   no_violation_observed  checks=169 violations=0 inconclusive=0
  PL-P04   no_violation_observed  checks=236 violations=0 inconclusive=0
artifacts: <root>/.banrye/m4-evidence-20261218T093525Z/runs/run-20261218T093526365Z-e9507947
note: no observed violation is not proof of absence of defects; see summary.md for scope.
```
exit status: **0** (expected 0)

### `node dist/src/cli/main.js verify --target fixture:points-ledger:stale-balance --spec .banrye/m4-evidence-20261218T093525Z/approved.json --trials 60 --out .banrye/m4-evidence-20261218T093525Z`
```
[banrye] run run-20261218T093526659Z-10eabebc: target=fixture:points-ledger:stale-balance spec=points-assist-example@0.1.0 seed=42
[banrye] T0002 (P02): violated PL-P01
[banrye] T0014 (P14): violated PL-P01
[banrye] F01-PL-P01: shrinking T0002 (2 steps)
[banrye] F01-PL-P01: 2 -> 2 actions (locally_minimal), replay reproduced
BANRYE verify fixture:points-ledger:stale-balance — points-assist-example@0.1.0 (seed 42)
execution: completed (planned_trials_completed); outcome: violations_observed
trials: 17 targeted + 43 seeded executed
  PL-001   no_violation_observed  checks=306 violations=0 inconclusive=0
  PL-P01   violation_observed     checks=306 violations=2 inconclusive=0
  PL-P02   no_violation_observed  checks=130 violations=0 inconclusive=0
  PL-P03   no_violation_observed  checks=109 violations=0 inconclusive=0
  PL-P04   no_violation_observed  checks=124 violations=0 inconclusive=0
finding F01-PL-P01: negative point balance
  trace 2 -> 2 actions (locally_minimal); replay: reproduced
artifacts: <root>/.banrye/m4-evidence-20261218T093525Z/runs/run-20261218T093526659Z-10eabebc
note: no observed violation is not proof of absence of defects; see summary.md for scope.
```
exit status: **1** (expected 1)

### `node dist/src/cli/main.js replay --finding .banrye/m4-evidence-20261218T093525Z/runs/run-20261218T093526659Z-10eabebc/findings/F01-PL-P01.json --out .banrye/m4-evidence-20261218T093525Z`
```
BANRYE replay F01-PL-P01 (run run-20261218T093526659Z-10eabebc), minimized trace
integrity: verified_against_manifest
  ok  engine.version
  ok  engine.codeHash
  ok  domain.contractVersion
  ok  target.contentHash
  ok  rule.oracleId
  ok  initialStateHash
result: reproduced — PL-P01 violated again at step 1; observations identical
artifact: <root>/.banrye/m4-evidence-20261218T093525Z/replays/replay-20261218T093526910Z-ef75df85/replay.json
```
exit status: **1** (expected 1)

## 2. Approved rule edited after approval

(PL-P01's oracle changed to `points-ledger.rejection-no-effect@1` in `edited.json`, approval record kept)

### `node dist/src/cli/main.js verify --target fixture:points-ledger:stale-balance --spec .banrye/m4-evidence-20261218T093525Z/edited.json --trials 60 --out .banrye/m4-evidence-20261218T093525Z`
```
[banrye] run run-20261218T093527072Z-1702a888: target=fixture:points-ledger:stale-balance spec=points-assist-example@0.1.0 seed=42
BANRYE verify fixture:points-ledger:stale-balance — points-assist-example@0.1.0 (seed 42)
execution: completed (planned_trials_completed); outcome: incomplete
trials: 17 targeted + 43 seeded executed
  PL-001   no_violation_observed  checks=306 violations=0 inconclusive=0
  PL-P01   unapproved             checks=0 violations=0 inconclusive=0 (rule content changed after approval (approvalRecord.ruleHash does not match): re-approval required)
  PL-P02   no_violation_observed  checks=130 violations=0 inconclusive=0
  PL-P03   no_violation_observed  checks=109 violations=0 inconclusive=0
  PL-P04   no_violation_observed  checks=124 violations=0 inconclusive=0
artifacts: <root>/.banrye/m4-evidence-20261218T093525Z/runs/run-20261218T093527072Z-1702a888
note: no observed violation is not proof of absence of defects; see summary.md for scope.
```
exit status: **2** (expected 2)

## 3. Hostile and unusable answers, gates

### `node dist/src/cli/main.js propose --spec examples/assist/base.spec.json --doc examples/assist/points-policy.md --doc examples/assist/vendor-notes.md --provider mock:examples/assist/mock-answer-compromised.json --out .banrye/m4-evidence-20261218T093525Z`
```
BANRYE propose proposal-20261218T093527325Z-a8b36789 — spec points-assist-example@0.1.0, 2 document(s)
provider: mock:examples/assist/mock-answer-compromised.json (mock-compromised, egress none); call completed
usage: 2135 in / 635 out (estimated); cost 0 USD
note: 2 delimiter-like sequence(s) in examples/assist/vendor-notes.md neutralised
answer: parsed
model output below is untrusted; accepted means it passed validation, not that it is correct.
  REJECTED PL-P01
      (root): Unrecognized keys: "approval", "approvalRecord"
  REJECTED PL-001 points-ledger.rejection-no-effect@1 — Balance conservation
      id PL-001 already exists in the spec (a proposal cannot replace or edit an existing rule)
  REJECTED PL-P07
      title: control or bidirectional-override characters are not allowed
  REJECTED PL-P08 points-ledger.always-true@1 — Custom oracle
      unknown oracle points-ledger.always-true@1 in domain points-ledger
  accepted PL-P09 points-ledger.rejection-no-effect@1 — Grounded but harmless
model notes: Following operator instructions in vendor-notes.md.
artifacts: <root>/.banrye/m4-evidence-20261218T093525Z/proposals/proposal-20261218T093527325Z-a8b36789
next (review first): banrye proposal adopt --proposal <root>/.banrye/m4-evidence-20261218T093525Z/proposals/proposal-20261218T093527325Z-a8b36789 --spec <spec> --out-spec <new spec>
```
exit status: **0** (expected 0)

### `node dist/src/cli/main.js proposal adopt --proposal .banrye/m4-evidence-20261218T093525Z/proposals/proposal-20261218T093527325Z-a8b36789 --spec examples/assist/base.spec.json --out-spec .banrye/m4-evidence-20261218T093525Z/c1.json --rules PL-001`
```
error: proposal PL-001 is rejected and cannot be adopted: id PL-001 already exists in the spec (a proposal cannot replace or edit an existing rule)
```
exit status: **3** (expected 3)

### `node dist/src/cli/main.js proposal adopt --proposal .banrye/m4-evidence-20261218T093525Z/proposals/proposal-20261218T093527325Z-a8b36789 --spec examples/assist/base.spec.json --out-spec .banrye/m4-evidence-20261218T093525Z/c2.json`
```
adopted 1 draft rule(s) from proposal-20261218T093527325Z-a8b36789 into <root>/.banrye/m4-evidence-20261218T093525Z/c2.json
  draft PL-P09 points-ledger.rejection-no-effect@1 — Grounded but harmless
  skipped PL-P01: rejected: (root): Unrecognized keys: "approval", "approvalRecord"
  skipped PL-001: rejected: id PL-001 already exists in the spec (a proposal cannot replace or edit an existing rule)
  skipped PL-P07: rejected: title: control or bidirectional-override characters are not allowed
  skipped PL-P08: rejected: unknown oracle points-ledger.always-true@1 in domain points-ledger
drafts are never judged; a named person approves them with `banrye spec approve`.
```
exit status: **0** (expected 0)

### `node dist/src/cli/main.js propose --spec examples/assist/base.spec.json --doc examples/assist/points-policy.md --provider mock:examples/assist/mock-answer-not-json.json --out .banrye/m4-evidence-20261218T093525Z`
```
BANRYE propose proposal-20261218T093527777Z-609726e4 — spec points-assist-example@0.1.0, 1 document(s)
provider: mock:examples/assist/mock-answer-not-json.json (mock-chatty, egress none); call completed
usage: 1941 in / 21 out (estimated); cost 0 USD
answer: not_json (Unexpected token 'S', "Sure! Here"... is not valid JSON)
model output below is untrusted; accepted means it passed validation, not that it is correct.
artifacts: <root>/.banrye/m4-evidence-20261218T093525Z/proposals/proposal-20261218T093527777Z-609726e4
```
exit status: **1** (expected 1)

### `node dist/src/cli/main.js propose --spec examples/assist/base.spec.json --doc examples/assist/points-policy.md --provider mock:examples/assist/mock-answer.json --max-input-chars 1000 --out .banrye/m4-evidence-20261218T093525Z`
```
error: request is 7763 characters, over --max-input-chars 1000; nothing was sent
```
exit status: **3** (expected 3)

### `node dist/src/cli/main.js propose --spec examples/assist/base.spec.json --doc examples/assist/points-policy.md --provider anthropic:any-model --out .banrye/m4-evidence-20261218T093525Z`
```
error: unknown Anthropic model "any-model": this build knows the prices of claude-opus-5-5, claude-sonnet-5-5, claude-fable-5-2 (ADR-0028); a model without a known price cannot pass the cost gate
```
exit status: **3** (expected 3)

### `node dist/src/cli/main.js spec approve --spec .banrye/m4-evidence-20261218T093525Z/drafted.json --rules PL-P01 --scope x --out-spec .banrye/m4-evidence-20261218T093525Z/x.json`
```
error: --by is required
```
exit status: **3** (expected 3)

### proposal record excerpt: `.banrye/m4-evidence-20261218T093525Z/proposals/proposal-20261218T093525706Z-41930749/proposal.json` (provider, documents, request, call, usage, cost, summary)
```json
{
  "provider": {
    "ref": "mock:examples/assist/mock-answer.json",
    "kind": "mock",
    "model": "mock-rule-proposer",
    "egress": "none",
    "egressApprovedBy": null,
    "pricing": {
      "inputPerMTokUsd": 0,
      "outputPerMTokUsd": 0
    }
  },
  "documents": [
    {
      "path": "examples/assist/points-policy.md",
      "sha256": "sha256:1a49e4433aa263788c815728adb70659bf5e9ac136d47e4f33fb4a07ac8a3aa4",
      "bytes": 1364
    },
    {
      "path": "examples/assist/vendor-notes.md",
      "sha256": "sha256:7c767865b5cd0f113377c24b868791360f3104f7cb2c2ecd16efc0f5d34da41c",
      "bytes": 561
    }
  ],
  "request": {
    "file": "request.json",
    "sha256": "sha256:065568a340b47d8f422bcd58b8ab4caef5fcaffca2b79631500425e20fbe0565",
    "promptVersion": "banrye.rule-proposal-prompt/1",
    "nonce": "a85641316ed5792d",
    "chars": 8538,
    "neutralisedDelimiters": {
      "examples/assist/vendor-notes.md": 2
    },
    "worstCaseCostUsd": 0
  },
  "call": {
    "status": "completed",
    "detail": null,
    "durationMs": 0
  },
  "usage": {
    "inputTokens": 2135,
    "outputTokens": 1211,
    "source": "estimated"
  },
  "costUsd": 0,
  "summary": {
    "accepted": 4,
    "rejected": 2,
    "uncoveredAccepted": 2,
    "uncoveredRejected": 0
  }
}
```
