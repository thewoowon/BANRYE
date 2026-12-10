# ADR-0005 — Domain packs vs systems under test

- Status: accepted · Date: 2026-12-10

## Decision
Specification-side knowledge (observation contract, oracles, initial fixture, scenarios, generators,
simplifiers) lives in `src/domains/<domain>/`. The system under test lives in `fixtures/<domain>/` and is
reachable only through a `TargetAdapter` registered in `src/targets/registry.ts`. Oracles judge validated
canonical projections plus the engine's own action record and the engine-owned initial fixture; they never
import or mirror the SUT. The reference model (`fixtures/rewards/reference-model.ts`, as in the handoff layout)
imports nothing and is used only by tests to show the *correct* fixture conforms to the written policy.

## Deviation from handoff layout
Handoff §5 lists only `fixtures/rewards/{spec.json, reference-model.ts, adapter.ts, variants/}`. The domain
pack directory is added so the engine core stays free of rewards knowledge and new domains plug in without
touching core. Spec pack includes only the M1 rules (INV-001/002/004/005/008); INV-003/006/007 and
`cancelEarn` are deferred to M2 and are not present as placeholder drafts.

## Consequences
Every target in a domain must emit the domain projection exactly (strict schemas); extra fields are
`invalid_observation`. State outside the projection is unobserved by design (documented limitation).
