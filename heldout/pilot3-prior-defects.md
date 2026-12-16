# Defects already used (pilot #3 author: do not re-create these)

Given to the pilot #3 held-out author (ADR-0017 pre-registration) so that the new suite does not repeat
behaviour that earlier suites already contain. Each line is one behaviour; small variations of the same
behaviour (a different constant, cache size, threshold or field) count as the same defect.

## Idempotency and request keys
1. A replayed earn (same key, same payload) is credited again instead of being answered from the first result.
2. A replay with a different payload overwrites the stored request instead of being rejected as a conflict.
3. After a conflict rejection, the stored request is forgotten, so a later replay is executed again.
4. The request cache has a fixed capacity and evicts the oldest entries, so an old key is executed again.
5. After an earn is cancelled, its earn request key is released, so replaying that earn credits it again.
6. A cancel request key reused for a different earn is treated as new instead of as a conflict.

## Earn and ledger
7. Large earns receive an unrecorded bonus (balance grows by more than the ledger records).
8. Ledger amounts are capped at a maximum while the balance receives the full amount.
9. Two consecutive identical ledger rows are merged into one (the second operation is not recorded).
10. A small leftover balance after a redemption is cleared without a ledger row.
11. Entry identifiers are numbered per store, so two stores produce the same identifier and a cancel can resolve the wrong row.

## Redemption and tokens
12. The sufficiency check is off by one (balance one below the cost is accepted).
13. Token availability is ignored, so a consumed token can be redeemed again.
14. Token reuse is checked per account instead of globally (another account can consume a consumed token).
15. Redemption uses a stale cached balance (cached at the last query, or at the last earn/redeem) instead of the current balance.
16. A rejected redemption leaves the token reserved or consumed (no rollback).
17. A consumed token is silently swapped for another available token of the same cost.

## Store isolation
18. An account lookup falls back to the same account id in another store.
19. A token lookup falls back to the same token id in another store, or a token catalog cache keyed by token id only serves another store's token.

## Cancellation
20. A second cancellation of the same earn is accepted again (cancelled state cleared or not checked).
21. A cancellation that would overdraw is allowed whenever the balance is positive.
22. When the balance is below the earn amount, only the remaining balance is reversed (partial reversal).
23. Cancelling an earn also releases tokens the account redeemed earlier.
24. A cancel reverses the account's most recent earn instead of the earn named by the request.
25. A rejected cancellation (already cancelled, or would overdraw) still appends an audit row to the ledger.
