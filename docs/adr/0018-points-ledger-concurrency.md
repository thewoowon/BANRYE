# ADR-0018 — Concurrency in the points-ledger domain: batch action and serializability oracle

- Status: accepted · Date: 2026-12-16 · Extends ADR-0005 (domain pack boundary) and ADR-0015 (container runner)

## Context
Ledgers are often used from several devices at once. Two devices touching the same record can lose an update
(both read 300, both write their own result) or spend twice (both check the old balance). Contract v1 ran one
operation at a time, so neither failure could be observed. The domain doc listed this as a known limit.

## Decision
1. **Action, not engine stepper.** Contract v2 adds a domain action, `concurrent {ops: 2–4 earn/use}`.
   - The target starts every operation before any completes and returns one result per operation.
   - Results are `ok`, `rejected` or the new `failed`. `failed` means the target could not complete the
     operation, for example a transaction that gave up under contention. It is never a policy rejection.
   - The engine's trial model (one action, one before/after pair) is unchanged. An engine-level
     interleaving stepper would need every target to expose suspension points, which external targets do
     not have.
2. **`points-ledger.serializable@1`** judges a batch by enumerating every one-at-a-time order (at most 4! = 24).
   - Each order is replayed from the step's before-projection under the same rule statements as the
     single-operation oracles.
   - The batch passes if one order explains every result: accept/reject, points, and the reported balance.
     That order must also explain each touched record's balance and recent summary, and the multiset of
     appended entries (store, customer, action, points).
   - `failed` operations are skipped in the replay, so they must have had no effect.
   - Whether a failure is itself a violation is the approver's parameter, `allowFailed`.
3. **Single-operation oracles are not applicable on batches.** These are atomic-entry, earn-amount,
   rejection-no-effect, recent-history and the per-use part of no-overdraft: a before/after pair cannot be
   attributed to one operation. Their statements are judged inside `serializable`.
   - State-wide checks still run on every step: conservation, no negative balance, stamp fields, isolation
     and stamp-store acceptance.
   - Oracle ids stay `@1` because their verdicts on single operations are unchanged. This is the convention
     until ADR-0016 (oracle versioning) is written.
4. **Synthetic fixture.** The reference service applies a batch in *reverse* submission order, so the oracle
   is tested against an order other than the submitted one. Two seeded defects come with it: `lost-update`
   (writes from a stale read) and `batch-overdraft` (uses checked against the batch-start balance).
   Mutants M99–M107 cover the oracle.

## Consequences
- Targets of contract v1 must add the `concurrent` route and declare contract 2. Spec packs must declare
  `domainContractVersion: "2"`.
- **Limit: interleaving is not controlled.** A batch is submitted at once and the target's timing decides
  the interleaving. "No violation" covers only the interleavings that occurred. Evidence that operations
  really overlapped has to come from the target, for example its transaction-conflict logs; the verdict
  alone does not show it.
- Any order is accepted. The contract does not demand that the order follow submission or completion time
  (no linearizability).
