# ADR-0014 — Seeded generator v2: entity locality, long-tail keys, interleaved observations

- Status: accepted (default changed; effect to be judged on a fresh held-out) · Date: 2026-12-14 · Extends ADR-0002, ADR-0006

## Context
The non-independent held-out pilot (report §19.2) showed the v1 seeded generator rarely reaches conditions
that need several operations on one entity: C-seeded-only matched plain fast-check (43% vs 45%), and three
defects needing multi-step state (stale read before redeem, cancel after partial spend, replay after a long
request history) were detected in 0–6 of 20 seeds. Those defects are now known to the engine author, so any
change motivated by them must be stated as a general principle, measured post-hoc on them only as a
diagnostic, and judged on defects written afterwards.

## Decision
1. Domain packs receive an optional per-trial `GenerationContext { focus }` (`actionArbitrary(initial, ctx)`).
   The sequence explorer draws one `focus` per trial (`nat(1023).chain(focus => array(step(focus)))`).
2. Rewards v2 generator (general principles for stateful, idempotent APIs, none specific to a defect):
   - **entity locality**: 6/10 of account references use the trial's focus account;
   - **long-tail request keys**: 1/7 of keys come from k4–k8 (k1–k3 stay dominant for retries/conflicts);
   - **interleaved observations**: query weight 3 instead of 1.
3. `v2` is the default profile; `v1` is reproduced bit for bit (pinned stream hashes unchanged) and kept as
   the ablations `C-gen-v1` and `C-seeded-v1`. Generator descriptors carry `profile: "v2"`; absent = v1, so
   all earlier evidence stays schema-valid. B-fastcheck keeps using the v1 per-step arbitrary (unchanged
   baseline).
4. Evaluation: public suite (regression), pilot #1 re-run (labelled post-hoc, diagnostic only), and a second
   LLM-authored held-out pilot written after this change with a new freeze (the deciding measurement, still
   non-independent).

## Consequences
- Seeded streams change for every seed; findings remain replayable because they store explicit actions.
- If the fresh pilot does not show an improvement over `C-seeded-v1`, the default reverts to v1.
- Mutants M59–M61 guard the default, the per-trial focus and the long-tail keys.
