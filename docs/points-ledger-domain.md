# `points-ledger` domain (contract v2)

Written for: target authors (who map a real system onto this contract) and rule approvers.

A store-scoped customer point balance, changed by staff through two operations and recorded in a ledger.
The domain pack (`src/domains/points-ledger/`) holds only the observation contract, oracles and search
material. It contains no implementation. Real systems are reached only as approved container targets
(ADR-0015). The repository's own reference implementation and seeded defects are in
`fixtures/points-ledger/`, with an approved-for-the-fixture-only rule pack in `fixtures/points-ledger/spec.json`.

## Initial state (engine-owned)
Stores, each with:
- `mode`: `point` or `stamp`;
- `earnMode`: `manual` or `rate`;
- `rateBps`: the earn rate in basis points (rate stores);
- customer records.

Each customer record has:
- `customerId`;
- `record`: `composite` (current layout) or `legacy`;
- `points`: the balance, or `null` when the record keeps its balance in `stamps` (records created before
  balances had their own field);
- `stamps`, `level`, `coupons`: stamp-card fields.

The standard initial state (`standardInitialState()`) has four stores:

| Store | Mode | Purpose |
|---|---|---|
| S1 | point, manual | funded record, zero record, legacy record (balance 120 in stamps) |
| S2 | point, rate 333 bps | the same customer id as S1; a record one point short of 40 |
| S3 | stamp | earn/use must not apply |
| S4 | point, rate 10000 bps | the rate upper bound |

## Actions
- `earn {storeId, customerId, entered}`
- `use {storeId, customerId, entered}`
- `concurrent {ops: [{kind: earn|use, storeId, customerId, entered}, …]}` (contract v2): 2–4 operations
  submitted at the same moment, as from several devices. The target starts them all before any completes.

`entered` is points for manual earns and uses, and the purchase amount for rate earns.

Results are `{status: "ok", balance, amount}`, where `amount` is the points applied, or
`{status: "rejected", reason}`. A concurrent batch returns `{status: "batch", results: [...]}`, one result
per operation in submission order; besides `ok` and `rejected`, an operation the target could not complete
(for example a transaction that gave up under contention) is `{status: "failed", reason}`. A failure is not a
policy rejection, and the target adapter must not turn one into the other.

## State projection
- `customers`: one entry per record: `storeId`, `customerId`, `record`, `points`, `stamps`, `level`,
  `coupons` (total), and `recent` (newest-first `{action, amount}` summary).
- `ledger`: one entry per recorded operation: `storeId`, `customerId`, `action`, `amount`, `source`,
  `purchaseAmount`, `rateBps`.

Entry order and identifiers are not part of the contract. Timestamps and display text are excluded.
A record's point balance is `points ?? stamps`.

## Rules (oracles)

| Oracle | Statement |
|---|---|
| `balance-conservation@1` | every point-store balance = opening balance + Σ earn − Σ use of its ledger entries |
| `atomic-entry@1` | an accepted operation changes its record and appends exactly one matching entry; entries never disappear; the reported balance is the recorded one |
| `no-overdraft@1` | balances never go negative; a use is accepted only for 1 ≤ points ≤ current balance and deducts exactly that |
| `earn-amount@1` | manual: the entered points (≥ 1); rate: ⌊purchase × rate / 10000⌋ for purchases 1..`maxPurchase`, with purchase and rate recorded; an earn yielding no points is rejected; a valid earn for an existing record is accepted |
| `rejection-no-effect@1` | a rejected operation changes nothing |
| `mode-separation@1` | operations never change stamps, level or coupons, and never apply on a stamp-mode store |
| `isolation@1` | an operation on (store, customer) changes no other record, appends entries only for them, creates or deletes no records, and is rejected when the store has no record for the customer |
| `recent-history@1` | after an accepted operation the summary starts with it, followed by the previous summary, capped at `limit` |
| `serializable@1` | operations submitted concurrently behave as if applied one at a time in some order: every result (accept/reject, points, reported balance), each record's balance and recent summary, and the appended entries (store, customer, action, points) match that order under the rules above; a `failed` operation has no effect, and failures are violations unless `allowFailed` |

On a concurrent step the single-operation oracles (`atomic-entry`, `earn-amount`, `rejection-no-effect`,
`recent-history` and the per-use part of `no-overdraft`) are not applicable, because a before/after pair
cannot be attributed to one operation. Their statements are judged inside `serializable`. The state-wide
checks still apply to every step: conservation, no negative balance, stamp fields, other records untouched,
no foreign entries, no acceptance on stamp stores or without a record. Oracle ids stay `@1` because their
verdicts on single operations are unchanged.

Parameters such as the `source` labels for manual and rate earns, the purchase cap and the summary limit
come from the approved rule pack, so each real system's approver states its own values.

## Known limits
- Concurrency is exercised by submitting a batch at once, not by controlling the interleaving. Whether
  two operations actually overlap depends on the target's timing. A batch with no violation shows only
  that this run's interleavings were serializable, and batches cover at most 4 operations.
- Any one-at-a-time order is accepted. The contract does not require the order to follow submission or
  completion time.
- Log deletion by an administrator is outside the action set.
