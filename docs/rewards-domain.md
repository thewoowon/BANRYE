# Synthetic rewards domain (contract v2)

Synthetic and manually specified. Not Pointo; not real business requirements. Approved only as the test
contract of the repository-owned fixture.

- Initial fixture: s1{a1=300, a2=0; t1=100, t2=250}, s2{a3=99, a4=1000; t3=100, t4=500}.
- Actions: `earn{storeId, accountId, amount, requestKey}`, `redeem{storeId, accountId, tokenId, requestKey}`,
  `cancelEarn{storeId, accountId, earnRequestKey, requestKey}` (v2), `query{storeId, accountId}`.
- Policy: integer points; earn amount in [1, 100000]; accounts and tokens scoped to a store; idempotency
  scope (store, account, operation, key) binds only on commit; same scope + identical payload → replay
  (`replayed: true`, no change); same scope + different payload → `idempotency_conflict`; a token is
  consumed once; insufficient points → `insufficient_points`; rejected operations change nothing.
- Cancellation policy (v2, synthetic): `cancelEarn` reverses the earn committed under the same store and
  account with request key `earnRequestKey` (the first commit in that scope). Evaluation order: unknown
  account → `unknown_account`; cancel scope bound → replay or `idempotency_conflict` (payload =
  `earnRequestKey`); no such earn → `unknown_earn`; already cancelled → `already_cancelled`; balance below
  the earn amount → `would_overdraw`; otherwise a `cancel` ledger entry with amount `-earnAmount` and
  `reverses = <earn entryId>`. Token state is unaffected by cancellation.
- Projection: `accounts[{storeId, accountId, balance}]`,
  `ledger[{entryId, storeId, accountId, kind: earn|redeem|cancel, amount(signed), tokenId, reverses}]`,
  `tokens[{storeId, tokenId, cost, status}]`. Request logs, counters and idempotency caches are excluded.
  Ledger order is not part of the contract: the engine canonicalizes every observation (ledger rows sorted
  by store, entryId, then content; duplicates kept), so oracles never judge by row position and evidence
  shows that order rather than commit order.
- Rules (spec v0.2.0): INV-001 … INV-008 (oracles in `src/domains/rewards/oracles.ts`).
  - INV-003 idempotency conflict: a different payload in a bound scope must be rejected without change.
  - INV-006 store isolation: an action addressed to store S must not change another store's state. Checked
    on every step; counted as *exercised* only for cross-store account/token references. Other stores'
    ledger rows are compared by whole content (an edit that keeps the entryId is a change), ignoring order.
  - INV-007 cancellation: at most once; would-overdraw rejected without effect; a committed cancel reverses
    exactly the referenced earn: its amount (taken from the engine's action record) and its ledger entry
    (`reverses` = the earn row observed at the earn step; inconclusive if that row is not unique). An `ok`
    answer without effect is accepted only as a replay of the same committed cancellation request; an `ok`
    cancellation of an earn that never committed is a violation.
    Ledger-level: every cancel entry exactly reverses an earn of the same account, at most once.
- Targeted scenarios T01–T23. T12–T22 were written from the policy and committed (with hand-calculated
  expectations checked against the reference model) before any contract-v2 defect variant existed.
  T23 (cancellation replayed after other operations) was added on 2026-12-17, after the public and pilot #3
  results were known, because the rule map (ADR-0025) showed INV-002/INV-003 judged on one cancellation per
  run. It contains no declined-then-retried cancellation (pilot #3's missed pattern) and changes no detection
  on either suite (A-targeted: public 11/13, pilot #3 4/9, before and after).
- Seeded defects: 13, declared in `benchmarks/suites/public.json` (defect class, primary rule, expected
  rules, hand-derived witness, provenance). M1: duplicate-credit (INV-002, and INV-003 under the v2 spec),
  repeat-consumption (INV-004), insufficient-debit off-by-one (INV-005), rejected-mutation missing rollback
  (INV-008). M2 (written after the spec-first commit; expected rules declared before execution):
  unrecorded-bonus (INV-001), cross-store-account and cross-store-token (INV-006), conflict-overwrite
  (INV-003, INV-002), replay-after-conflict (INV-002, INV-003; multi-step), double-cancel (INV-007),
  cancel-overdraw (INV-007, INV-005), cancel-releases-tokens (INV-004; deep), cancel-wrong-entry (INV-007).
- Fixture hooks used by variants: `findAccount`, `findToken`, `canReverse`, `findEarn`, plus the M1 hooks.
  Ledger rows are written from the resolved account, so a mis-resolved account is visible in the ledger.
