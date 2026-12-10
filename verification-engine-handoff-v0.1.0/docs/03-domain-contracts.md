# Domain contracts & synthetic specification

Version: 0.1.0 · Original handoff section numbers retained.

## 6. Contracts and data semantics

Use validated types and schemaVersion. The following are conceptual TypeScript shapes, not complete code or a commitment to a specific serialization library. Implement, test and document exact interfaces.

```ts
type Approval = 'draft' | 'approved' | 'rejected';
type Rule = {
  id: string;
  version: string;
  title: string;
  approval: Approval;
  source: { kind: 'human' | 'document' | 'inferred'; ref: string };
  oracleId: string;              // trusted registry key, never arbitrary eval
  params: Record<string, unknown>;
  assumptions: string[];
};
type Action = { kind: string; input: Record<string, unknown> };
type Observation = {
  action: Action;
  before: unknown;
  result: unknown;
  after: unknown;
};
type OracleVerdict =
  | { kind: 'satisfied_on_trace' }
  | { kind: 'violated'; expected: unknown; actual: unknown; message: string }
  | { kind: 'not_applicable'; reason: string }
  | { kind: 'inconclusive'; reason: string };
interface TargetSession {
  observe(): Promise<unknown>;
  execute(action: Action): Promise<unknown>;
  close(): Promise<void>;
}
interface TargetAdapter {
  createSession(initial: unknown, signal: AbortSignal): Promise<TargetSession>;
}
type Budget = {
  seed: number; maxTrials: number; maxSteps: number;
  maxDurationMs: number; maxShrinkAttempts: number;
};
```

Do not trust arbitrary unknown payloads. Validate per action, observation and spec parameter schema at the relevant boundary. Use AbortSignal throughout where supported; in-process cooperative cancellation is not hard isolation. Planner must stop launching new trials after limit, and the isolated runner later must enforce hard deadlines.

A run has `completed` / `partial` / `blocked` / `error` execution status, independently of rule status:

- `violation_observed`: approved oracle reported violation with recorded evidence.
- `no_violation_observed`: applicable checks executed, no violation observed under recorded bounds; never synonymous with verified-safe.
- `not_exercised`: no applicable check actually executed.
- `inconclusive`: invalid observation, unsupported action, incomplete required evidence, or failed environment prevents a conclusion.
- `unapproved`: rule not authorized for acceptance decisions.

A finding includes replay state `not_attempted` / `reproduced` / `not_reproduced` / `blocked`. Preserve the original violation evidence even if later replay fails; clearly distinguish observation from confirmed reproducible defect. Rule coverage reports denominator and number actually exercised; do not merge into a fabricated health score. Evidence with changed inputs/spec/target/runtime must be considered stale or a new run; do not overwrite history.

## 7. First specification pack: synthetic loyalty rewards

This is a synthetic, manually specified system. It is NOT the Pointo source or its actual requirements. The pack is approved for the fixture by its explicit test contract only; real business approval is separate. Use integer points, safe bounded values, and deterministic ID generation. A minimal fixture uses two stores and two accounts per store; keep operations bounded for shrinkability.

Operations: `earn`, `redeem`, `cancelEarn` (if supported), `query`; model rejected actions explicitly. A request key has store/account/operation scope; define same-key same-payload replay and same-key different-payload conflict. Define reward lifecycle independently of balance and transaction journal. Do not invent a cancellation policy for real Pointo.

| ID | Approved synthetic rule | Required evidence |
|---|---|---|
| INV-001 | balance = opening balance + signed committed ledger entries | before/after balance, committed ledger |
| INV-002 | same scoped idempotency key + identical payload creates at most one committed effect | 2+ executions, ledger IDs and state |
| INV-003 | same scoped key + different payload must reject without state mutation | inputs, rejection, state diff |
| INV-004 | a reward token can be consumed at most once | token state and committed redemption history |
| INV-005 | insufficient points cannot create a debit or negative balance | rejected request and observed state |
| INV-006 | cross-store access cannot mutate another store's account | both stores' observations |
| INV-007 | an earning transaction may be cancelled at most once; reject if reversal would overdraw (synthetic policy) | source transaction, reversals, balance |
| INV-008 | rejected operation leaves domain state unchanged (exclude incidental logs/counters explicitly) | canonical before/after projection |

Implement a small reference state machine separately from the SUT; do not import SUT transition logic into oracle/model. Avoid duplicating production control flow. Use explicit state projections, ledger conservation checks, and hand-calculated example traces as independent oracles. Use a fresh state for each trial and each shrinking attempt. Any skipped precondition is not an exercised rule.

M1 only needs INV-001, INV-002, INV-004, INV-005, INV-008 plus four semantic defects and a correct fixture. M2 expands the remaining rules. Concurrency is NOT part of M1; do not report parallel double-spend coverage from sequential tests.
