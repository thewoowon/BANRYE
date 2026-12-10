# ADR-0009 — Step-wise harness (TrialStepper) and the model-based fast-check baseline (B2)

- Status: accepted · Date: 2026-12-10 · Extends ADR-0008

## Context
M2 showed that, without targeted scenarios, BANRYE's seeded search and plain fast-check (B) were not clearly
different (25 vs 15 discordant pairs, p = 0.15), and B was a deliberately simple baseline. The handoff asks
for "fast-check alone, equivalent spec/model and budget". A model-based `fc.commands` baseline needs to choose
each command from what has been observed, which the fixed-sequence `runTrial` could not support.

## Decision
1. **TrialStepper.** The trial runner is split into a step-wise object (`open` → `step(action)` → `close`)
   with identical semantics: fresh session, fresh-state guard, drift check, per-step validation, oracle
   evaluation, stop at the first violation or abnormal condition, inconclusive verdicts for abnormal steps.
   `runTrial` keeps up-front validation of the whole sequence and drives the stepper. Behaviour preservation
   was checked by re-running the 20-seed benchmark: all 1,680 cells (including minimized traces) are
   identical to the committed M2 evidence; the three harness mutants (M06, M15, M17) still target the same
   code lines and are killed.
2. **ModelView / ModelCommand** (optional `DomainPack.modelCommands`). The model is an *observation* model:
   last validated state + requests that changed state. It sets command preconditions and parameters only; it
   never judges and does not re-implement business rules. Baseline material only — BANRYE's strategies do not
   use it.
3. **B2-fc-model** runs `fc.check(fc.asyncProperty(fc.commands(...), ...))` with `fc.asyncModelRun`, the same
   oracles via TrialStepper, the same budget/seed/length/time. The last failing run's executed actions are the
   counterexample (fast-check reports the last failing shrink); it is replayed once with `runTrial` in a fresh
   session. Abnormal endings are never counted as detections.

## Consequences
- B2's commands were written after the suite existed (bias disclosed in reports and the protocol).
- Mutants M33 (stepper continues after the end) and M34 (abnormal ending counted as a violation) added.
