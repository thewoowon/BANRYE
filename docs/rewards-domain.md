# Synthetic rewards domain (contract v1)

Synthetic and manually specified. Not Pointo; not real business requirements. Approved only as the test
contract of the repository-owned fixture.

- Initial fixture: s1{a1=300, a2=0; t1=100, t2=250}, s2{a3=99, a4=1000; t3=100, t4=500}.
- Actions: `earn{storeId, accountId, amount, requestKey}`, `redeem{storeId, accountId, tokenId, requestKey}`,
  `query{storeId, accountId}`. `cancelEarn` is not supported in M1.
- Policy: integer points; earn amount in [1, 100000]; accounts and tokens scoped to a store; idempotency
  scope (store, account, operation, key) binds only on commit; same scope + identical payload → replay
  (`replayed: true`, no change); same scope + different payload → `idempotency_conflict`; a token is
  consumed once; insufficient points → `insufficient_points`; rejected operations change nothing.
- Projection: `accounts[{storeId, accountId, balance}]`, `ledger[{entryId, storeId, accountId, kind, amount(signed), tokenId}]`,
  `tokens[{storeId, tokenId, cost, status}]`. Request logs, counters and idempotency caches are excluded.
- Rules in the M1 pack: INV-001, INV-002, INV-004, INV-005, INV-008 (oracles in `src/domains/rewards/oracles.ts`).
- Seeded defects: duplicate-credit (INV-002), repeat-consumption (INV-004), insufficient-debit off-by-one
  (INV-005), rejected-mutation missing rollback (INV-008).
