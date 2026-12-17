# ADR-0027 — `banrye cleanup`: containers left by engine processes that no longer exist

- Status: accepted · Date: 2026-12-18 · Extends ADR-0015 (isolated container runner)

## Context
The runner removes its containers at teardown, and on exit/SIGINT/SIGTERM/SIGHUP through an exit hook
(ADR-0015). A process killed with SIGKILL, a host crash or a lost daemon connection can still leave containers
behind. Report §21.6 recorded this as a limitation with no dedicated command.

A check on 2026-12-18 found 6 such containers still running on the development machine, 8–16 hours old. Each was
a target (`sut`) container. They were created during self-mutation campaigns by mutants that disable cleanup on
purpose:
- M72 leaves the target container at teardown;
- M76 disables the interrupt hook in the built CLI.

The tests caught both mutants, but nothing removed what the mutated code had left. A defect of the kind those
mutants simulate would leave the same residue at a user's site.

## Decision
1. **`banrye cleanup [--dry-run] [--include-live] [--json]`** lists every container labelled `banrye.managed`.
   It removes those named `banrye-…` whose owner engine process no longer exists. The owner comes from the label
   value `p<pid>-<random>`, which the runner writes.
   - A container whose owner process is alive is kept, since a run may be using it. So is one whose owner label is
     not in the runner's format, since its use is unknown. `--include-live` removes these too.
   - A container with the label but another name is never touched, so an operator's own container is never
     removed. Unlabelled containers are never listed.
   - Removal is per container. Each result (`removed` / `would_remove` / `kept` / `failed`) is reported with its
     reason. Exit codes: 0 when nothing failed (or on a dry run), 1 when a removal failed, 3 when Docker is
     unreachable.
2. **Pid liveness is local and best-effort.** A pid reused by an unrelated process makes a leftover look alive,
   which errs on the safe side (it is kept). With a remote `DOCKER_HOST`, local pids say nothing about the
   engine processes on the other host, so use `--dry-run` and judge the result.
3. **The tests no longer depend on the code under test for cleanup.** The docker runner tests remove everything
   their worker started (`afterAll`). The CLI-signal test removes the child process's containers in `finally`.
   After the fix, M72 and M76 are still killed and leave 0 containers.

## Consequences
- The §21.6 limitation now has a remedy. Containers can still be left behind by a SIGKILL, but `cleanup`
  finds and removes them.
- Self-mutation M187–M192 covers the owner check, the naming guard, the dry run, failure reporting, liveness and
  the label filter.
