# Store points policy (synthetic example)

This is a synthetic policy written for the BANRYE model-assistance example (ADR-0020). It describes no real
company or system.

## Balances and the ledger
Every customer's point balance at a store must always equal the opening balance plus all earned points minus
all used points recorded in the ledger.

Each accepted earn or use is recorded in the ledger exactly once, and the balance shown to staff after the
operation is the balance that was saved.

## Using points
A customer can use points only up to their current balance. A use of zero points, or more points than the
customer has, is refused. Balances never go negative.

## Earning points
At manual stores staff enter the points to earn directly. At rate stores the points earned are the purchase
amount multiplied by the store's rate in basis points, divided by 10,000, rounded down. Purchases above
10,000,000 are refused. A purchase that would earn no points is refused. The ledger entry of a manual earn is
labelled "manual", and of a rate earn "rate", with the purchase amount and rate kept on the entry.

## Refused operations
A refused operation must not change any balance or add anything to the ledger.

## Recent history
The customer screen shows the 10 most recent operations, newest first.

## Expiry
Points expire 12 months after they were earned.
