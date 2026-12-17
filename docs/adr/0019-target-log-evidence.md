# ADR-0019 — Target log evidence for container targets

- Status: accepted · Date: 2026-12-17 · Extends ADR-0004 (evidence) and ADR-0015 (container runner)

## Context
A container target runs in a pod that is reused across sessions and removed at the end of a run. Its
stdout/stderr disappears with it. Findings recorded the domain projection and verdicts, but not what the
target itself printed. When a violation is observed once and not reproduced on replay, the target's own
output is often the only way to tell a target defect from an environment or client-library effect. Without
it such an event stays "cause unconfirmed".

## Decision
1. **Optional session capability.** `TargetSession.captureLog?(timeoutMs)` returns a `CapturedLog`
   (source, window, truncated flag, note, text) or null. In-process fixtures do not implement it.
2. **When.** The trial stepper asks for the log only when a trial ends other than `completed`
   (violation, timeout, target error, invalid observation...), before `close()`. Replays (`replayTrace`)
   ask always, so a reproduced and a non-reproduced replay can be compared. A failing capture is recorded
   as `targetLogError`; it never changes the trial status or verdicts.
3. **Container implementation.** `docker logs --timestamps --since <session reset − 1 s>` on the target
   container, stdout and stderr merged in daemon-timestamp order and tagged `out`/`err`.
   - Bounded per session: 5,000 lines and 256 KiB; the most recent output is kept and truncation is marked.
   - Before a pod is torn down for any reason (failed channel, abort, busy at close), the log is read once
     more, so a session whose pod died still has its log.
   - The 1 s margin absorbs host/daemon clock skew. Because the pod is reused, the first lines may belong to
     the previous session; the note in every log file says so.
4. **Evidence.** In a run directory, `target-logs/` holds:
   - `<trialId>.log` for non-clean trials: a finding's original trial always, others up to 50 per run;
   - `<findingId>.minimized.log` and `<findingId>.replay.log` from the shrink and the fresh replay;
   - `index.json` (`banrye.target-logs/v1`) listing every attempted capture, including failed ones and how
     many trial logs were dropped by the cap.
   Each file is listed in the manifest with its hash (`raw-bytes`), so `auditRun` covers it. A `replay`
   command writes the same layout next to `replay.json`. Finding, report, manifest and replay schemas are
   unchanged.
5. **Trust.** Logs are untrusted target output. They are stored verbatim (bounded), never parsed and never
   used for a verdict. They may contain the target's test data; evidence stays local, and the limitations
   say to review it before sharing.

## Consequences
- The engine can now preserve the context of rare, non-reproduced events instead of only their projection.
- Clean trials leave no log (cost and disk). An event that does not end a trial abnormally is not logged.
- The log shows what the target printed. A target that prints nothing useful gives nothing useful; adding
  diagnostics stays the target owner's choice.
- Only the target container is captured. The adapter shim's output is protocol traffic and is not kept.
- Self-mutation M108–M114 cover: capture skipped, capture after close, no last read before teardown,
  stream merge order, truncation keeping the oldest output, failed captures dropped from the index, and the
  replay log not kept.
