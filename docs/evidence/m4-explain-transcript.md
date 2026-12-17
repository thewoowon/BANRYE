# M4 slice 4 evidence transcript (ADR-0023)

Generated: 2026-12-17T09:19:03Z by scripts/m4-explain-evidence.sh, in a fresh output root `.banrye/m4-explain-20261217T091903Z`. Mock provider only: `examples/assist/mock-explanation.json` was written by hand by the engine's author after reading this finding; two claims and one hypothesis are deliberately wrong.

## 1. A finding to explain (scenario pack from ADR-0022)

### `banrye propose --kind scenarios --spec fixtures/rewards/spec.json --provider mock:examples/assist/mock-scenarios.json --out .banrye/m4-explain-20261217T091903Z`
```
BANRYE propose proposal-20261217T091903425Z-34eeacae — spec rewards-synthetic@0.2.0, 0 document(s)
provider: mock:examples/assist/mock-scenarios.json (mock-scenario-proposer, egress none); call completed
usage: 1809 in / 890 out (estimated); cost 0 USD
answer: parsed
model output below is untrusted; accepted means it passed validation, not that it is correct.
  accepted MS-declined-cancel-retry (5 actions, targets INV-007, INV-002) — Retry a cancellation that was declined for insufficient balance, after the balance has been replenished; the retry must be judged on the new state.
  accepted MS-cancel-twice-other-key (3 actions, targets INV-007) — Cancel the same earn twice with different request keys.
  REJECTED MS-bad-action
      actions.0: kind: Invalid discriminator value. Expected 'earn' | 'redeem' | 'query' | 'cancelEarn'
  REJECTED MS-unknown-rule
      targetsRules: INV-999 is not a rule of spec rewards-synthetic
  REJECTED T16-cancel-once
      id T16-cancel-once is already a scenario of the domain or the pack
model notes: Scenarios carry no expected results; oracles judge every step.
artifacts: <root>/.banrye/m4-explain-20261217T091903Z/proposals/proposal-20261217T091903425Z-34eeacae
next (review first): banrye proposal adopt --proposal <root>/.banrye/m4-explain-20261217T091903Z/proposals/proposal-20261217T091903425Z-34eeacae --spec <spec> --out-scenarios <new pack> [--into <pack>]
```
exit status: **0** (expected 0)

### `banrye proposal adopt --proposal .banrye/m4-explain-20261217T091903Z/proposals/proposal-20261217T091903425Z-34eeacae --spec fixtures/rewards/spec.json --out-scenarios .banrye/m4-explain-20261217T091903Z/pack.json`
```
adopted 2 scenario(s) from proposal-20261217T091903425Z-34eeacae into pack scenarios-proposal-20261217T091903425Z-34eeacae (<root>/.banrye/m4-explain-20261217T091903Z/pack.json); 0 existing scenario(s) kept
  scenario MS-declined-cancel-retry
  scenario MS-cancel-twice-other-key
  skipped MS-bad-action: rejected: actions.0: kind: Invalid discriminator value. Expected 'earn' | 'redeem' | 'query' | 'cancelEarn'
  skipped MS-unknown-rule: rejected: targetsRules: INV-999 is not a rule of spec rewards-synthetic
  skipped T16-cancel-once: rejected: id T16-cancel-once is already a scenario of the domain or the pack
scenarios are search input; run them with `banrye verify --scenarios <pack>`. Oracles judge every step.
```
exit status: **0** (expected 0)

### `banrye verify --target fixture:rewards:heldout-p3-cancel-declined-retry --spec fixtures/rewards/spec.json --seed 1 --scenarios .banrye/m4-explain-20261217T091903Z/pack.json --out .banrye/m4-explain-20261217T091903Z`
```
[banrye] run run-20261217T091903617Z-47bb030b: target=fixture:rewards:heldout-p3-cancel-declined-retry spec=rewards-synthetic@0.2.0 seed=1
[banrye] T0023 (MS-declined-cancel-retry): violated INV-007
[banrye] F01-INV-007: shrinking T0023 (5 steps)
[banrye] F01-INV-007: 5 -> 4 actions (locally_minimal), replay reproduced
BANRYE verify fixture:rewards:heldout-p3-cancel-declined-retry — rewards-synthetic@0.2.0 (seed 1)
execution: completed (planned_trials_completed); outcome: violations_observed
trials: 24 targeted + 76 seeded executed
  INV-001  no_violation_observed  checks=536 violations=0 inconclusive=0
  INV-002  no_violation_observed  checks=32 violations=0 inconclusive=0
  INV-003  no_violation_observed  checks=18 violations=0 inconclusive=0
  INV-004  no_violation_observed  checks=20 violations=0 inconclusive=0
  INV-005  no_violation_observed  checks=57 violations=0 inconclusive=0
  INV-006  no_violation_observed  checks=34 violations=0 inconclusive=0
  INV-007  violation_observed     checks=24 violations=1 inconclusive=0
  INV-008  no_violation_observed  checks=264 violations=0 inconclusive=0
finding F01-INV-007: cancellation of 100 with balance 0 was not rejected without effect (balance now 0)
  trace 5 -> 4 actions (locally_minimal); replay: reproduced
artifacts: <root>/.banrye/m4-explain-20261217T091903Z/runs/run-20261217T091903617Z-47bb030b
note: no observed violation is not proof of absence of defects; see summary.md for scope.
```
exit status: **1** (expected 1)

## 2. Explanations

### `banrye explain --finding .banrye/m4-explain-20261217T091903Z/runs/run-20261217T091903617Z-47bb030b/findings/F01-INV-007.json --provider mock:examples/assist/mock-explanation.json --out .banrye/m4-explain-20261217T091903Z`
```
BANRYE explain explanation-20261217T091903807Z-d455209c — finding F01-INV-007 (run run-20261217T091903617Z-47bb030b, fixture:rewards:heldout-p3-cancel-declined-retry)
finding integrity: verified_against_manifest
verdict (authoritative, oracle rewards.cancellation@1): INV-007 violated at step 3: cancellation of 100 with balance 0 was not rejected without effect (balance now 0)
provider: mock:examples/assist/mock-explanation.json (mock-finding-explainer, egress none); call completed
usage: 3516 in / 635 out (estimated); cost 0 USD
answer: parsed
model explanation below is untrusted and changes no verdict. "checked" means every cited value is in the recorded evidence, not that the sentence follows from it; hypotheses are never checked.
  summary (unverified): A cancellation that was rejected for insufficient balance was retried with the same request key and was then reported as a successful replay, although nothing changed.
  claim 0 [checked] Step 2 cancelled earn e1 with request key c1 while the account balance was 0, and was rejected as would_overdraw.
      step 2 /action/input/requestKey = "c1"
      step 2 /before/accounts/1/balance = 0
      step 2 /result/status = "rejected"
      step 2 /result/reason = "would_overdraw"
  claim 1 [checked] Step 3 sent the same cancellation with the same request key c1 and was answered as a successful replay that names entry e1.
      step 3 /action/input/requestKey = "c1"
      step 3 /result/status = "ok"
      step 3 /result/replayed = true
      step 3 /result/entryId = "e1"
  claim 2 [checked] Step 3 changed no balance and added no ledger entry.
      step 3 /after/accounts/1/balance = 0
      step 3 /verdict/actual/stateDiff/ledgerAdded = []
  claim 3 [REJECTED] The retry in step 3 restored the balance to 100.
      evidence.0: step 3 /after/accounts/1/balance is 0, not 100
  claim 4 [REJECTED] A later top-up made the retry succeed.
      evidence.0: step 7 is not in the minimized trace (steps 0..3)
  hypothesis 0 [unverified] The request-key store keeps the key of a rejected cancellation and answers its retry as a replay of a committed one, building the reply from the referenced earn entry instead of from the recorded outcome. (based on claims 0, 1, 2)
  hypothesis 1 [REJECTED] The cancellation reverses the earn twice. (based on claims 3)
      based on claim 3, which was rejected
  suggested check (unverified): How the cancellation handler records a request key when it rejects the request.
  suggested check (unverified): Whether a replayed reply is rebuilt from the stored outcome or from the earn it references (step 3 returns entryId e1, the earn's id).
artifacts: <root>/.banrye/m4-explain-20261217T091903Z/explanations/explanation-20261217T091903807Z-d455209c
```
exit status: **0** (expected 0)

### `banrye explain --finding .banrye/m4-explain-20261217T091903Z/runs/run-20261217T091903617Z-47bb030b/findings/F01-INV-007.json --provider mock:examples/assist/mock-answer-not-json.json --out .banrye/m4-explain-20261217T091903Z`
```
BANRYE explain explanation-20261217T091903907Z-f7059bc8 — finding F01-INV-007 (run run-20261217T091903617Z-47bb030b, fixture:rewards:heldout-p3-cancel-declined-retry)
finding integrity: verified_against_manifest
verdict (authoritative, oracle rewards.cancellation@1): INV-007 violated at step 3: cancellation of 100 with balance 0 was not rejected without effect (balance now 0)
provider: mock:examples/assist/mock-answer-not-json.json (mock-chatty, egress none); call completed
usage: 3516 in / 21 out (estimated); cost 0 USD
answer: not_json (Unexpected token 'S', "Sure! Here"... is not valid JSON)
model explanation below is untrusted and changes no verdict. "checked" means every cited value is in the recorded evidence, not that the sentence follows from it; hypotheses are never checked.
artifacts: <root>/.banrye/m4-explain-20261217T091903Z/explanations/explanation-20261217T091903907Z-f7059bc8
```
exit status: **1** (expected 1)

### `banrye explain --finding .banrye/m4-explain-20261217T091903Z/runs/run-20261217T091903617Z-47bb030b/findings/F01-INV-007.json --provider mock:examples/assist/mock-explanation.json --max-input-chars 1000 --out .banrye/m4-explain-20261217T091903Z`
```
error: request is 14064 characters, over --max-input-chars 1000; nothing was sent
```
exit status: **3** (expected 3)

(`tampered-run`: a copy of the run with the finding's verdict message edited)

### `banrye explain --finding .banrye/m4-explain-20261217T091903Z/tampered-run/findings/F01-INV-007.json --provider mock:examples/assist/mock-explanation.json --out .banrye/m4-explain-20261217T091903Z`
```
error: finding <root>/.banrye/m4-explain-20261217T091903Z/tampered-run/findings/F01-INV-007.json does not match the hash recorded in its run manifest; it will not be explained (run banrye audit)
```
exit status: **3** (expected 3)

### `banrye audit --run .banrye/m4-explain-20261217T091903Z/runs/run-20261217T091903617Z-47bb030b`
```
audit <root>/.banrye/m4-explain-20261217T091903Z/runs/run-20261217T091903617Z-47bb030b: integrity verified (3 artifacts hashed)
```
exit status: **0** (expected 0)

### explanation record excerpt: `.banrye/m4-explain-20261217T091903Z/explanations/explanation-20261217T091903807Z-d455209c/explanation.json` (finding, verdict, request, call, usage, cost, summary)
```json
{
  "label": "model output: untrusted explanation, not a verdict; claims checked against recorded evidence, hypotheses unverified",
  "finding": {
    "path": ".banrye/m4-explain-20261217T091903Z/runs/run-20261217T091903617Z-47bb030b/findings/F01-INV-007.json",
    "hash": "sha256:927bc902221a0065d7c92ffbd20106133a1bc209c6a54c048ed393bf38f8e212",
    "integrity": "verified_against_manifest",
    "findingId": "F01-INV-007",
    "runId": "run-20261217T091903617Z-47bb030b",
    "target": "fixture:rewards:heldout-p3-cancel-declined-retry"
  },
  "verdict": {
    "ruleId": "INV-007",
    "oracleId": "rewards.cancellation@1",
    "violationStepIndex": 3,
    "message": "cancellation of 100 with balance 0 was not rejected without effect (balance now 0)"
  },
  "request": {
    "file": "request.json",
    "sha256": "sha256:8be127d22687c042d5986a98c8cbce756a1ab2814923a0f11976c724a8f8fd61",
    "promptVersion": "banrye.finding-explanation-prompt/1",
    "nonce": "927bc902221a0065",
    "chars": 14064,
    "neutralisedDelimiters": 0,
    "worstCaseCostUsd": 0
  },
  "call": {
    "status": "completed",
    "detail": null,
    "durationMs": 0
  },
  "usage": {
    "inputTokens": 3516,
    "outputTokens": 635,
    "source": "estimated"
  },
  "costUsd": 0,
  "summary": {
    "claimsChecked": 3,
    "claimsRejected": 2,
    "hypothesesUnverified": 1,
    "hypothesesRejected": 1
  }
}
```
