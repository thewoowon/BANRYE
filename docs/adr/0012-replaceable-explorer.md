# ADR-0012 — Replaceable explorer behind the verdict and evidence layer

- Status: accepted · Date: 2026-12-10 · Extends ADR-0002, ADR-0009 (supersedes its "BANRYE's strategies do not use model commands")

## Context
ADR-0011 showed that determinism, reproduction and control cleanliness come from the shared harness,
oracles and evidence layer, not from the search; detection differences between search policies were not
significant on the public suite. The engine still had one hard-wired explorer (pre-generated sequences),
and the model-based generation that was strongest on some defects existed only inside the B2 baseline,
with fast-check's own runner and shrinker.

## Decision
1. **Explorer interface** (`src/strategies/explorer.ts`): produces and executes the seeded trials in
   order through the engine's harness and returns the actions actually executed with the trial record.
   Verdicts, same-rule shrinking, fresh replay and evidence are unchanged and explorer-independent.
2. **Explorers.** `sequence` (default; the existing generator, behaviour identical: 1,960 benchmark cells
   identical to the ADR-0011 evidence) and `model` (`src/strategies/model.ts`): the domain's
   `modelCommands` are sampled with `fc.sample(fc.commands(...), {seed, path: batchStart})` lazily in
   batches of 64 and run step-wise with `fc.asyncModelRun` over a `TrialStepper`; fast-check's runner and
   shrinker are not used. B2 now shares the same command adapter (`StepCommand`, `runCommands`).
3. **Selection.** `verify --explorer sequence|model`; benchmark comparators `C-model` and `C-model-only`.
   The manifest/finding generator descriptor gains an optional `explorer: "model"` (absent = sequence), so
   earlier evidence stays valid.
4. **The default does not change.** The model commands were written after the public suite existed; a
   default chosen on that suite would be tuned to it. The decision is deferred to a held-out run.

## Consequences
- Public-suite result (20 seeds; exploratory): C-model 247/260 vs C-banrye 239/260, discordant 12 vs 4
  (p = 0.077); C-model-only and B2 detect identically (same command stream observed run for run), with
  BANRYE shrinking showing 0 rule switches and 0 non-minimal counterexamples vs B2's 1 and 1.
- Mutants M49 (batch position ignored), M50 (explorer choice ignored), M51 (executed actions not recorded).
- Benchmark wall time grows (9 comparators); `results.json` 3.5 MB for 20 seeds (open debt).
