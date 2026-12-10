# Safety and limitations (M1)

## Execution policy
- Only repository-owned, reviewed synthetic fixtures run, in process. **This is not a security sandbox.**
- No arbitrary repository/path/URL/package execution, no dynamic code evaluation, no subprocesses, no
  network, no environment variable capture, no credentials, no model calls. Enforced by the static target
  allowlist and by `tests/architecture/boundaries.test.ts` (static inspection).
- Real systems (including Pointo) require the M3 isolated runner and explicit approval.

## Known limitations
- Timeouts are cooperative: a synchronous infinite loop in a fixture would block the process.
- Sequential execution only; no concurrency/race coverage (no double-spend-under-concurrency claims).
- Finite, bounded exploration: `no_violation_observed` is not a proof. Stateless per-action generation.
- Oracles see only the declared domain projection (accounts, ledger, tokens); incidental state is excluded.
- INV-001 checks conservation, not ledger immutability (an entry deleted together with a balance adjustment
  would pass INV-001; candidate rule for M2).
- Shrinking is locally minimal (single deletions + listed simplifications), not globally minimal.
- The four defects are hand-seeded by the same author as the oracles: the suite is exploratory and
  public, not blind. Detection results do not establish superiority or real-world effectiveness.
- Repository dirty state is not computed (no git subprocess); target identity is the fixture content hash.
