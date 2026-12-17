# ADR-0022 — M4 slice 3: model-proposed scenarios and scenario packs

- Status: accepted · Date: 2026-12-17 · Extends ADR-0020 (model proposals) and ADR-0002 (targeted search)

## Context
Handoff 07 §M4 lets a model propose strategies as well as rules. In BANRYE, targeted scenarios are hand-written
in each domain pack (code). The held-out pilots showed defects that need a specific multi-step sequence: in
pilot #3, `p3-cancel-declined-retry` needs a declined cancellation, a top-up, then a retry with the same key.
Hand-written targeted scenarios caught it in 0/20 seeds. Nothing outside the domain code could supply such a
sequence.

## Decision
1. **Scenario packs** (`banrye.scenarios/v1`): a data file of extra targeted scenarios:
   - each scenario has `id`, `intent`, `targetsRules`, explicit `actions` and `source`;
   - `verify --scenarios <pack>` runs them after the domain's own targeted scenarios, within the same trial
     and step budgets;
   - the manifest records the pack (`scenarioPack: {path, id, hash, scenarios}`) and the report's scope
     statement says so.
   A scenario is search input. It has no expected outcome, so it cannot make a verdict wrong: the approved
   rules' oracles judge every step, as for any trial. Findings, shrinking and replay are unchanged (findings
   store explicit actions).
2. **Validation before anything runs.** A pack is refused unless:
   - it targets the spec's domain and contract version;
   - every action passes the domain's action schema;
   - its ids are unique and distinct from the domain's built-in scenarios;
   - every `targetsRules` entry names a rule of the spec.
   Unknown fields are refused, including any attempt to state an expected outcome.
3. **`banrye propose --kind scenarios`** asks a model for scenarios. The request carries:
   - the domain's action JSON schema;
   - the engine-owned synthetic initial state;
   - the spec's rules (id, title, approval state, oracle description);
   - the existing scenario ids;
   - optional documents, delimited and neutralised as in ADR-0020.
   Each proposed scenario is checked on its own: strict fields, text checks, new id, rules in the spec,
   1–50 contract-valid actions, and grounded citations if any are given.
4. **`banrye proposal adopt --out-scenarios <new pack> [--into <pack>]`** re-validates the hash-checked raw
   answer against the current spec, domain and pack, refuses stale documents, and writes a new pack file. An
   existing pack's scenarios are copied unchanged. A rule proposal cannot be adopted as scenarios, nor the
   reverse (`kind` in the proposal record; absent = rules).
5. **No approval record for scenarios.** Approval exists to make a statement authoritative, and a scenario
   states nothing. The human step is adoption: a person chooses which pack to pass to `verify`.

## Consequences
- Defects that need a specific sequence can be reached without changing domain code. The repository example
  (`examples/assist/mock-scenarios.json`) reaches `p3-cancel-declined-retry` with targeted trials only.
  It was written by hand by an author who knew the pilot #3 results, so it demonstrates the mechanism, not a
  model's ability to find the defect.
- A bad scenario costs budget, not correctness. Pack scenarios share `maxTrials` with the domain scenarios
  (domain first), so a large pack can crowd out seeded trials; the report shows the counts.
- The M4 gate item "baseline comparisons include model costs" is still open. The benchmark does not use
  scenario packs yet; proposal records carry usage and cost for when it does.
- Self-mutation M138–M145 cover the new checks.
