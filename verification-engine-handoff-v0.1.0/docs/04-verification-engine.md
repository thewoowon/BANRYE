# Search, oracle, execution evidence & CLI

Version: 0.1.0 · Original handoff section numbers retained.

## 8. Counterexample search strategy

First implement a transparent fixed strategy, then improve it with measured evidence.

1. Deterministic targeted boundary scenarios (zero, exact balance, above balance, duplicate keys/rewards, invalid identifiers). Ensure a minimal budget cannot be consumed entirely by random exploration.
2. Seeded stateful action sequences using fast-check. Weight duplicate/retry, interleaved users and boundary actions; include invalid operations so rejection paths are exercised. Record generator/version/config, seed, path, replayPath when available.
3. Evaluate independently approved predicates after every applicable action. Preserve raw result and canonical state projection; stop on a violation or continue according to explicit policy.
4. Shrink the failing sequence while retaining the same rule violation; use fast-check's supported shrinking and/or explicit bounded deletion. Never switch the target finding silently. Store original and minimized traces, trial budget, shrink attempts and outcome.
5. Replay minimized trace in a fresh session. Mark reproducibility separately. A nonreproduced failure is not automatically a false positive.

Later adaptive research: prioritize under-exercised rules, historically failing state transitions, rare operation combinations, and changed requirements. Compare against fixed targeted + seeded baseline with the same budget. Do not call an unmeasured heuristic intelligent or proprietary breakthrough.

Concurrency roadmap: controlled schedule for in-process instrumented async code; real external DB/HTTP races use repeated stress trials and recorded barrier/request timing. fast-check scheduler controls only instrumented scheduling, not arbitrary OS/DB timing. Record reproducibility limitations. For fault injection add explicit failpoints with expected atomic rollback/retry semantics, not real production outages.

## 9. Evidence protocol and CLI UX

Each run writes an immutable-by-convention artifact directory, uniquely identified; artifact integrity hashes are not signatures or tamper-proof audit storage. Minimum:

- `manifest.json`: schemaVersion, run ID, engine version, target revision/content hash, dirty state, spec hash/version, adapter/strategy version, runtime/dependency lock hash where available, budget, seed, execution status, timestamps, environment allowlist (no secrets).
- `report.json`: rule-level verdict, applicability/exercised counts, findings, expected/actual, unmet rules, termination reason, timing and errors.
- `findings/<id>.json`: rule ID/version, initial fixture snapshot, ordered actions, sanitized observations, original/minimized trace, reproduction metadata and replay result.
- optional `summary.md`: human-readable report with scope and limitations; not a certification.

Hash canonical JSON or documented canonical serialization, not arbitrary pretty-print order. Replay should accept exact explicit action sequences, independently of generator-version compatibility. On mismatched target/spec/runtime, reject exact replay or label comparative rerun and create new evidence. Persist errors and timeouts; never convert them into success. No customer PII or raw env vars in logs.

Proposed CLI commands (implement exact help and docs; syntax can change via recorded ADR):

```
pnpm verifier inspect --target fixture:rewards
pnpm verifier verify --target fixture:rewards --spec fixtures/rewards/spec.json --seed 42 --trials 100 --steps 20 --timeout-ms 30000
pnpm verifier verify --target fixture:rewards:duplicate-credit --spec fixtures/rewards/spec.json --seed 42
pnpm verifier replay --finding .verifier/runs/<id>/findings/<finding-id>.json
pnpm verifier benchmark --suite public --seed 42
```

`inspect` reads metadata only. Do not offer arbitrary repository execution in M1. CLI output is concise, Korean or English report rendering later; machine output `--json` must not mix progress logs with JSON. Suggested stable exit codes: 0 completed without observed violations (explicitly scoped); 1 observed approved-rule violation; 2 partial/inconclusive or blocked; 3 config/internal error. Define precedence for mixed results (config/internal error > partial/blocked > violation > clean completion, and always include findings). Benchmark command has its own documented exit semantics; intentionally buggy variants are not infrastructure failures.
