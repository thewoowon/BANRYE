# M4 slice 5 evidence transcript (ADR-0024)

Generated: 2026-12-17T09:25:53Z by scripts/m4-cost-evidence.sh, in a fresh output root `.banrye/m4-cost-20261217T092553Z`.

Read with care: the pilot #3 suite is run here **unsealed** (no `--seal/--freeze`, so labelled exploratory, not blind), long after its sealed run (report §21). The scenario answer `examples/assist/mock-scenarios.json` was written by hand by an author who knew the pilot #3 results, and the mock provider costs 0 USD with engine-estimated tokens. This transcript shows the cost accounting, not the value of model-proposed scenarios.

### `banrye propose --kind scenarios --spec fixtures/rewards/spec.json --provider mock:examples/assist/mock-scenarios.json --out .banrye/m4-cost-20261217T092553Z`
```
BANRYE propose proposal-20261217T092553426Z-007b38ae — spec rewards-synthetic@0.2.0, 0 document(s)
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
artifacts: <root>/.banrye/m4-cost-20261217T092553Z/proposals/proposal-20261217T092553426Z-007b38ae
next (review first): banrye proposal adopt --proposal <root>/.banrye/m4-cost-20261217T092553Z/proposals/proposal-20261217T092553426Z-007b38ae --spec <spec> --out-scenarios <new pack> [--into <pack>]
```
exit status: **0** (expected 0)

### `banrye proposal adopt --proposal .banrye/m4-cost-20261217T092553Z/proposals/proposal-20261217T092553426Z-007b38ae --spec fixtures/rewards/spec.json --out-scenarios .banrye/m4-cost-20261217T092553Z/pack.json`
```
adopted 2 scenario(s) from proposal-20261217T092553426Z-007b38ae into pack scenarios-proposal-20261217T092553426Z-007b38ae (<root>/.banrye/m4-cost-20261217T092553Z/pack.json); 0 existing scenario(s) kept
  scenario MS-declined-cancel-retry
  scenario MS-cancel-twice-other-key
  skipped MS-bad-action: rejected: actions.0: kind: Invalid discriminator value. Expected 'earn' | 'redeem' | 'query' | 'cancelEarn'
  skipped MS-unknown-rule: rejected: targetsRules: INV-999 is not a rule of spec rewards-synthetic
  skipped T16-cancel-once: rejected: id T16-cancel-once is already a scenario of the domain or the pack
scenarios are search input; run them with `banrye verify --scenarios <pack>`. Oracles judge every step.
```
exit status: **0** (expected 0)

### `banrye benchmark --suite heldout/rewards-heldout-llm-pilot3.json --seeds 5 --comparators A-targeted,A-pack,C-banrye,C-pack --scenarios .banrye/m4-cost-20261217T092553Z/pack.json --out .banrye/m4-cost-20261217T092553Z`
```
[banrye] benchmark bench-20261217T092553628Z-2ad025ca: 10 targets x 4 comparators x 5 seeds
[banrye] fixture:rewards A-targeted: detected 0/5 (10 ms)
[banrye] fixture:rewards A-pack: detected 0/5 (10 ms)
[banrye] fixture:rewards C-banrye: detected 0/5 (262 ms)
[banrye] fixture:rewards C-pack: detected 0/5 (208 ms)
[banrye] fixture:rewards:heldout-p3-earn-amount-cap A-targeted: detected 0/5 (6 ms)
[banrye] fixture:rewards:heldout-p3-earn-amount-cap A-pack: detected 0/5 (7 ms)
[banrye] fixture:rewards:heldout-p3-earn-amount-cap C-banrye: detected 0/5 (199 ms)
[banrye] fixture:rewards:heldout-p3-earn-amount-cap C-pack: detected 0/5 (205 ms)
[banrye] fixture:rewards:heldout-p3-cancel-global-earn-index A-targeted: detected 5/5 (10 ms)
[banrye] fixture:rewards:heldout-p3-cancel-global-earn-index A-pack: detected 5/5 (11 ms)
[banrye] fixture:rewards:heldout-p3-cancel-global-earn-index C-banrye: detected 5/5 (227 ms)
[banrye] fixture:rewards:heldout-p3-cancel-global-earn-index C-pack: detected 5/5 (251 ms)
[banrye] fixture:rewards:heldout-p3-cancel-request-lookup A-targeted: detected 0/5 (7 ms)
[banrye] fixture:rewards:heldout-p3-cancel-request-lookup A-pack: detected 0/5 (7 ms)
[banrye] fixture:rewards:heldout-p3-cancel-request-lookup C-banrye: detected 5/5 (224 ms)
[banrye] fixture:rewards:heldout-p3-cancel-request-lookup C-pack: detected 4/5 (223 ms)
[banrye] fixture:rewards:heldout-p3-cancel-declined-retry A-targeted: detected 0/5 (6 ms)
[banrye] fixture:rewards:heldout-p3-cancel-declined-retry A-pack: detected 5/5 (21 ms)
[banrye] fixture:rewards:heldout-p3-cancel-declined-retry C-banrye: detected 0/5 (198 ms)
[banrye] fixture:rewards:heldout-p3-cancel-declined-retry C-pack: detected 5/5 (261 ms)
[banrye] fixture:rewards:heldout-p3-redeem-conflict-release A-targeted: detected 5/5 (8 ms)
[banrye] fixture:rewards:heldout-p3-redeem-conflict-release A-pack: detected 5/5 (8 ms)
[banrye] fixture:rewards:heldout-p3-redeem-conflict-release C-banrye: detected 5/5 (199 ms)
[banrye] fixture:rewards:heldout-p3-redeem-conflict-release C-pack: detected 5/5 (206 ms)
[banrye] fixture:rewards:heldout-p3-redeem-pending-reversals A-targeted: detected 0/5 (7 ms)
[banrye] fixture:rewards:heldout-p3-redeem-pending-reversals A-pack: detected 0/5 (6 ms)
[banrye] fixture:rewards:heldout-p3-redeem-pending-reversals C-banrye: detected 2/5 (209 ms)
[banrye] fixture:rewards:heldout-p3-redeem-pending-reversals C-pack: detected 2/5 (226 ms)
[banrye] fixture:rewards:heldout-p3-cancel-balance-rebuild A-targeted: detected 5/5 (17 ms)
[banrye] fixture:rewards:heldout-p3-cancel-balance-rebuild A-pack: detected 5/5 (17 ms)
[banrye] fixture:rewards:heldout-p3-cancel-balance-rebuild C-banrye: detected 5/5 (240 ms)
[banrye] fixture:rewards:heldout-p3-cancel-balance-rebuild C-pack: detected 5/5 (239 ms)
[banrye] fixture:rewards:heldout-p3-cancel-entry-amount A-targeted: detected 5/5 (7 ms)
[banrye] fixture:rewards:heldout-p3-cancel-entry-amount A-pack: detected 5/5 (8 ms)
[banrye] fixture:rewards:heldout-p3-cancel-entry-amount C-banrye: detected 5/5 (189 ms)
[banrye] fixture:rewards:heldout-p3-cancel-entry-amount C-pack: detected 5/5 (189 ms)
[banrye] fixture:rewards:heldout-p3-token-pool-recycle A-targeted: detected 0/5 (5 ms)
[banrye] fixture:rewards:heldout-p3-token-pool-recycle A-pack: detected 0/5 (7 ms)
[banrye] fixture:rewards:heldout-p3-token-pool-recycle C-banrye: detected 1/5 (196 ms)
[banrye] fixture:rewards:heldout-p3-token-pool-recycle C-pack: detected 1/5 (193 ms)
BANRYE benchmark bench-20261217T092553628Z-2ad025ca (exploratory, public suite, not blind)
  A-targeted     detected   20/45 cells, 4 defects (any seed), control FP 0; no model calls
  A-pack         detected   25/45 cells, 5 defects (any seed), control FP 0; model 1 call(s), 1809 in / 890 out (estimated), 0.0000 USD one-time
  C-banrye       detected   28/45 cells, 7 defects (any seed), control FP 0; no model calls
  C-pack         detected   32/45 cells, 8 defects (any seed), control FP 0; model 1 call(s), 1809 in / 890 out (estimated), 0.0000 USD one-time
  C-banrye vs A-targeted: reference-only 8, other-only 0, p=0.00781
  C-banrye vs A-pack: reference-only 8, other-only 5, p=0.581
  C-banrye vs C-pack: reference-only 1, other-only 5, p=0.219
  A-pack vs A-targeted: reference-only 5, other-only 0, p=0.0625
report: <root>/.banrye/m4-cost-20261217T092553Z/benchmarks/bench-20261217T092553628Z-2ad025ca/report.md
```
exit status: **0** (expected 0)

### `banrye benchmark --suite heldout/rewards-heldout-llm-pilot3.json --seeds 1 --comparators A-pack --scenarios .banrye/m4-cost-20261217T092553Z/pack.json --proposals .banrye/m4-cost-20261217T092553Z/nowhere --out .banrye/m4-cost-20261217T092553Z`
```
error: scenario pack scenarios-proposal-20261217T092553426Z-007b38ae comes from proposal proposal-20261217T092553426Z-007b38ae, but <root>/.banrye/m4-cost-20261217T092553Z/nowhere/proposal-20261217T092553426Z-007b38ae/proposal.json cannot be read: its model cost is unknown (pass --proposals <dir>)
```
exit status: **3** (expected 3)

### report excerpt: `.banrye/m4-cost-20261217T092553Z/benchmarks/bench-20261217T092553628Z-2ad025ca/report.md`, Model cost
```markdown
## Model cost

| comparator | model calls | input tokens | output tokens | token source | cost (USD) | one-time model wall time (ms) | basis |
|---|---|---|---|---|---|---|---|
| A-targeted | 0 | 0 | 0 | none | 0.0000 | 0 | deterministic: no model calls (zero model tokens; compute cost is the wall time reported per cell) |
| A-pack | 1 | 1809 | 890 | estimated | 0.0000 | 0 | one-time: 1 model call(s) produced the scenario pack, reused by every cell of this comparator |
| C-banrye | 0 | 0 | 0 | none | 0.0000 | 0 | deterministic: no model calls (zero model tokens; compute cost is the wall time reported per cell) |
| C-pack | 1 | 1809 | 890 | estimated | 0.0000 | 0 | one-time: 1 model call(s) produced the scenario pack, reused by every cell of this comparator |
- proposal proposal-20261217T092553426Z-007b38ae: mock:examples/assist/mock-scenarios.json (mock-scenario-proposer, egress none), 1809 in / 890 out (estimated), 0.0000 USD, 0 ms; record sha256:d0cedf9b1fb58828a47a5cf3c38bfeb87b1816f4f64a011a4b8013af2ec0d262

Token budgets are not equated across comparators (handoff 06): deterministic comparators use zero model tokens but not zero compute, whose cost is the per-cell wall time above. A pack's model calls are spent once, before the benchmark, and are not included in any cell's wall time. "estimated" tokens are the engine's 4-characters-per-token estimate, not provider-reported usage. A mock provider costs 0 USD by construction.

```
