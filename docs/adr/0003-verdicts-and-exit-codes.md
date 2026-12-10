# ADR-0003 — Verdict semantics, run status and exit codes

- Status: accepted · Date: 2026-12-10

## Decision
- Step verdicts: `satisfied_on_trace | violated | not_applicable | inconclusive` (handoff §6).
- Rule status: violated > inconclusive > exercised (`no_violation_observed`) > `not_exercised`;
  non-approved rules are `unapproved` and are never evaluated (draft/rejected or missing approval record).
- Abnormal trial endings (target exception, timeout, unsupported action, invalid observation or result,
  state drift) record an `inconclusive` verdict for every rule at that step. Oracle exceptions or malformed
  verdicts are BANRYE internal errors → run `error`.
- Execution status: `error` (oracle/internal) > `blocked` (no authoritative rules, no executable plan, or
  sessions attempted and none fresh) > `partial` (any abnormal trial, close failure, time budget exhausted
  or aborted — including before the first trial; see ADR-0006) > `completed`.
- Exit codes: 0 clean, 1 violation, 2 partial/blocked or **incomplete coverage**, 3 config/internal error.
  Precedence: 3 > 2 (partial/blocked) > 1 > 2 (incomplete coverage) > 0.

## Deviation from handoff
The handoff precedence list has four classes. "Incomplete coverage" (an approved rule `not_exercised` or
`inconclusive` in a completed run, or no approved rules) is added as exit 2 so that a run that did not
exercise a rule can never exit 0 ("no misleading all-passed"). It ranks below a violation so that a
completed run with a real finding still exits 1.

## Replay and audit exit codes
replay: 1 reproduced, 0 executed but not reproduced, 2 blocked (integrity or compatibility), 3 invalid input.
audit: 0 integrity verified, 1 problems found, 3 invalid input.
