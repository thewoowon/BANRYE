# ADR-0013 — Non-independent held-out suites (LLM-authored pilot)

- Status: accepted · Date: 2026-12-14 · Extends ADR-0010

## Context
The M2 gate (handoff 07 §12) requires a public comparison report, a documented held-out protocol and no
unsupported superiority claims. All three are met. Running a held-out suite is not part of the gate; it is
what a superiority claim (handoff 06, product gate hypothesis) would need, and it needs an independent human
author, who is not yet available. The owner asked for an interim signal with an LLM acting as the author.

An LLM of the same family as the engine author is not independent: shared priors can make its defects
resemble what the engine's scenarios and generator already target, so detection may be inflated. ADR-0010's
tooling only knew "independent" or "dry run on public targets", and neither label fits.

## Decision
1. `--allow-non-independent` on `heldout seal|verify` and `benchmark --seal --freeze`: held-out targets are
   still required, `authorship` must be present with `independent: false`, and a suite claiming
   `independent: true` is refused under this flag (one declaration, not both).
2. Such runs are labelled `held-out, sealed, non-independent author, first run` / `re-run #N (post-hoc)`,
   and the report caveat states the defects were not written by an independent party. The label is derived
   from the verified authorship, so a suite cannot obtain the independent label through this path.
3. Pilot procedure: freeze and commit the engine first; a fresh subagent with no conversation context
   receives a workspace containing only the allowed materials (docs/heldout/README.md §2) and writes the
   variants and suite; its delivered files are hashed on receipt; the owner reviews the variant code before
   anything imports it; then seal, verify and run once with 20 seeds.

## Consequences
- The pilot measures behaviour on defects the engine was not developed against (the freeze precedes them),
  but it is neither blind nor independent and cannot support a superiority claim.
- Isolation of the subagent rests on its instructions and a separate workspace, not on enforcement; the
  orchestrator (the engine author) relays the files. Both are recorded in the suite's authorship.
- The human independent held-out remains open and is unaffected: it uses its own seal.
- Mutants M56–M58 guard the label and the flag's limits.
