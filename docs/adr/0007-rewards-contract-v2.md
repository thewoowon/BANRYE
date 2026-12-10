# ADR-0007 — Rewards contract v2: cancellation, INV-003/006/007, spec-first ordering

- Status: accepted · Date: 2026-12-10 · Extends ADR-0005

## Context
M2 (handoff §12) asks for more rules and variants (INV-003/006/007, `cancelEarn`, ≥12 defects) before a
comparative benchmark. A benchmark is only meaningful if the specification, oracles and targeted
scenarios were not tuned to the defects they will be scored on.

## Decision
1. **Spec-first ordering.** Contract v2, the three new oracles, scenarios T12–T22 with hand-calculated
   expectations, and the reference-model extension are committed *before* any new defect variant exists.
   New variants are added in a later commit; scenarios are not edited to fit them (any later scenario
   change must be recorded as such in the benchmark report).
2. **Contract v2.** `cancelEarn{storeId, accountId, earnRequestKey, requestKey}`; ledger `kind` gains
   `cancel`, entries gain `reverses` (entryId of the reversed earn, else null). `CONTRACT_VERSION = '2'`;
   spec `0.2.0` declares `domainContractVersion: "2"`, so v1 specs are refused with a contract mismatch.
3. **Oracle scope.** INV-003 binds a scope only on a committed effect (rejected requests never bind).
   INV-006 inspects every step for foreign-store changes but counts as exercised only on cross-store
   references, so "no violation" is not claimed from traces that never attempted isolation. INV-007 takes
   the earn amount from the engine's action record, never from the target, and does not over-specify
   side effects outside the rule statement (e.g. a cancel that alters token state is left to INV-004 when
   it leads to a second consumption).
4. **Fixture isolation of the earn lookup.** The correct service resolves `earnRequestKey` through a
   private index, not through the overridable `idempotencyKey` hook, so M1 variants keep exactly the
   semantics of the hook they override (found while testing: routing through the hook made every cancel
   on `duplicate-credit` return `unknown_earn`).
5. **Generator.** `cancelEarn` weight 3 (earn 5 / redeem 5 / cancel 3 / query 1); keys from the same
   k1..k3 pool so cancels usually reference an existing earn. This changes the seeded stream for every
   seed; the M1 golden hashes are retired. Lazy-vs-eager equivalence is now asserted against an in-test
   eager reference (one `fc.sample`), and new v2 drift pins are recorded.

## Consequences
- M1 evidence (contract "1") is not replay-compatible with v2 targets (domain.contractVersion check).
- `duplicate-credit` is now expected to violate INV-002 *and* INV-003 (it ignores the earn key entirely);
  approval tests reflect that an unapproved INV-002 does not hide the approved INV-003 finding.
