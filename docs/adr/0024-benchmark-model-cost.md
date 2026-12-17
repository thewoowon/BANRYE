# ADR-0024 — M4 slice 5: model cost in baseline comparisons

- Status: accepted · Date: 2026-12-17 · Extends ADR-0022 (scenario packs) and the benchmark protocol

## Context
The M4 gate in handoff 07 includes "baseline comparisons include model costs". Handoff 06 sets the rules:
- record actual cost and time;
- the deterministic core reports zero model tokens, which is not zero compute cost;
- do not equate token budgets between LLM and non-LLM comparators; compare at matched wall time and report cost
  separately.
Until ADR-0022 no benchmark comparator used a model, so there was nothing to report. Scenario packs are the
first strategy that a model can feed.

## Decision
1. **`benchmark --scenarios <pack> [--proposals DIR]`** adds two comparators: **A-pack** (A-targeted + the pack;
   seed-independent) and **C-pack** (C-banrye + the pack). The pack's scenarios run after the domain's targeted
   scenarios, within the same trial budget. The paired comparisons C-banrye/C-pack and A-pack/A-targeted show
   what the pack adds.
2. **Every comparator reports `modelCost`:** calls, input/output tokens, token source (`reported` / `estimated` /
   `mixed` / `none`), USD, one-time wall time, and the basis of the figures.
   - Deterministic comparators (A, B, B2, C and ablations): zero tokens, with the basis "compute cost is the
     wall time reported per cell".
   - A-pack and C-pack: the proposal records named by the pack's inferred scenarios (`proposal:<id>#…`), read
     from `--proposals` (default `<out>/proposals`). Each record is listed with its canonical hash. The cost is
     one-time: the pack is made before the benchmark and reused by every cell, so it is not added to any cell's
     wall time. Human-written scenarios cost no model call.
3. **Unknown cost is refused, never reported as zero.** The run is refused if:
   - an inferred scenario names no proposal;
   - a record is missing or names another id;
   - a record is a rule proposal;
   - a record has no usage.
4. **Packs are refused in held-out runs.** A pack is not part of the freeze, so it could have been made after
   the sealed defects were seen. Adding packs to the freeze is future work.
5. The report has a "Model cost" section. When a pack is used, it adds a reading note: a pack made with knowledge
   of the suite's defects is not evidence of detection ability.
6. `benchmark/model-cost.ts` is pure (core and zod only). `application/benchmark.ts` reads the records with a
   subset schema and does not import the model-assistance path, so the deterministic path still never reaches
   a provider.

## Consequences
- The M4 gate item is met *mechanically*: comparisons now carry model cost. The only provider is still the
  mock, whose cost is 0 USD and whose tokens are engine estimates. Real cost figures need a real provider and
  the owner's authorization.
- The cost covers only the proposals the pack names. Discarded attempts and review time are not visible.
- Self-mutation M156–M162 cover the new checks.
