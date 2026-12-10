# ADR-0010 — Held-out submission kit: freeze, seal, verify, single sealed run

- Status: accepted · Date: 2026-12-10 · Extends ADR-0008 (benchmark protocol, held-out section)

## Context
All M2 results come from a suite written by the engine's author (ADR-0008, ADR-0009). The protocol already
required a held-out evaluation before any generalisation claim, but nothing enforced its mechanics: that
the engine is identical to a recorded state, that the defects are exactly the sealed ones, and that a re-run
is labelled post-hoc. Independent authors also need a way to add defects without editing engine code, since
that would change the engine hash they are compared against.

## Decision
1. **Registration outside the engine.** Held-out defects live in `fixtures/rewards/heldout/variants/<name>.ts`
   and are registered in `fixtures/rewards/heldout/index.ts`. `src/targets/registry.ts` composes them as
   `fixture:rewards:heldout-<name>` (names and paths validated; still the static allowlist of ADR-0001 — no
   path or URL becomes a target). The engine code hash covers `src/` only, so registration does not change it.
   `createServiceAdapter` lets a variant class reuse the rewards adapter unchanged.
2. **Freeze** (`banrye heldout freeze`, `banrye.heldout-freeze/v1`): engine version + code hash, git head,
   spec path + canonical hash, and raw hashes of `service.ts`, `adapter.ts`, `reference-model.ts`.
3. **Seal** (`banrye heldout seal`, `banrye.heldout-seal/v1`): `sealHash = canonicalHash({schema, suiteHash,
   files sorted by path})` over the suite, the held-out index and every variant file. Sealing refuses (exit 1,
   nothing written) on lint findings, non-held-out targets, or `authorship.independent !== true`
   (`--allow-public` turns the last two off for procedure dry runs only).
4. **Lint is a review aid, not a sandbox.** Line-level rules: imports other than `'../../service.js'`
   (including multi-line, re-export and side-effect imports), dynamic code, process/globals, network,
   timers, nondeterminism, shared memory, prototype tampering, obvious unbounded loops. A human safety review
   checklist (`docs/heldout/README.md` §4) is still required before execution.
5. **Verify** (`banrye heldout verify`): recomputes the seal from current bytes, checks the seal covers every
   file the suite resolves to, compares engine/spec/frozen fixtures with the freeze, re-lints, re-checks the
   held-out conditions. All checks are reported; none short-circuits.
6. **Sealed benchmark** (`banrye benchmark --seal --freeze`): runs verify first plus two run-time checks
   (the suite and spec actually loaded equal the sealed/frozen ones) and refuses with exit 1 before any cell
   runs if anything fails. The manifest records `heldout{sealHash, freezeCodeHash, checks, dryRun,
   priorRunsWithSameSeal}`, `authorship`, and an `evaluation.kind`: `held-out, sealed, first run`,
   `held-out, sealed, re-run #N (post-hoc)`, `held-out procedure dry run, not blind`, or the exploratory
   public-suite statement.

## What is deliberately not enforced
- **Blindness / ordering.** The tool cannot prove that the freeze preceded the engine developer seeing the
  submission, or what the author read. A timestamp comparison was considered and rejected: both timestamps are
  self-reported, and requiring `freeze.createdAt < seal.createdAt` would add a false sense of assurance. The
  ordering rests on the procedure (freeze committed before the submission is shared; seal hash published
  out-of-band) and on the author's attestation.
- **Re-run counting** scans the output directory's `benchmarks/*/manifest.json`. Using a fresh `--out`
  resets it; the evaluator must publish all runs (procedure, not mechanism).
- **Containment.** Submitted code runs in-process with the engine (M0/M1 scope). The kit lowers the risk of
  accidental hazards; it does not make running hostile code safe.

## Consequences
- Mutants M35–M42 cover the seal hash, freeze comparison, multi-line import lint, variant sealing, the
  benchmark gate, the re-run counter, the independence requirement and dry-run labelling.
- The registry is empty until an independent author submits; no held-out result exists yet.
