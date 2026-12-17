# ADR-0025 — M4 slice 6: rule-to-operation and rule-to-scenario evidence

- Status: accepted · Date: 2026-12-17 · Extends ADR-0021 (verification memory)

## Context
Handoff 07 §M4 asks for "requirement-to-code/API/test/evidence mapping", introduced incrementally. ADR-0021
linked requirement → rule (the rule's `source`) → evidence (`history --spec --target`). The links to the API and
to tests were missing (report §29.5). A mapping guessed from names or source text would be an unverified claim.
The engine already observes, at every step, which action ran and whether each rule's oracle reached a verdict
there.

## Decision
1. **The report records it per rule.**
   - `exercisedByAction`: exercised checks (satisfied + violated) keyed by the action kind at that step. The values
     sum to `exercisedChecks`.
   - `exercisingScenarios`: the targeted scenario ids of trials in which the rule was exercised.
   Both are empty for unapproved rules and absent in older reports.
2. **Targets may declare their operations.** `TargetEntry.operations` maps an action kind to the target's own
   operation. Container targets take it from the approved manifest (`adapter.actions` → `METHOD path`).
   In-process fixtures declare none: their adapter is a method call, not an API.
3. **`history --spec --target`** joins the two for each rule's current evidence: `via cancelEarn 14
   (POST /cancel-earn)` and `scenarios: T16-…`. When the report predates this ADR, the fields are `null`
   (unknown) rather than empty.
4. **Code-level mapping is not attempted.** "Exercised by an operation" means the rule's oracle judged a step of
   that kind. It does not say which code implements the requirement. Global invariants (conservation) are exercised
   by every operation, as intended. There is no mapping to the project's own tests either: "scenarios" are
   BANRYE's targeted scenarios.

## Consequences
- Requirement → rule → operation / scenario → evidence can now be read from recorded checks alone.
- The map exposes thin spots: for example, a rule exercised by only one check of some operation.
- Self-mutation M163–M168.
