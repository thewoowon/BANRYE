# ADR-0021 — Verification memory: stale evidence and the rule-to-evidence map

- Status: accepted · Date: 2026-12-17 · M4 slice 2 (handoff 07 §M4). Extends ADR-0004 (evidence) and ADR-0006 (engine identity)

## Context
Handoff 07 §M4 asks for append-only evidence, version dependencies, stale-evidence invalidation when the
target, spec or adapter changes, and an incremental requirement-to-evidence mapping; a graph only when useful.
Handoff 03 already says evidence with changed inputs must be considered stale, never overwritten.

Runs were already append-only (exclusive directories, write-once files) and recorded their identities:
- engine code hash and code root;
- target content hash, which covers the adapter (fixture `adapter.ts`, container manifest, sources and shim);
- spec canonical hash;
- domain contract version;
- lockfile hash.

Only `replay` used these identities: it refuses an incompatible finding. Nothing answered "which of my
evidence still describes the system as it is now?" or "what is the current evidence for each rule?".

## Decision
1. **Freshness is computed when evidence is read, never written into it.** Old evidence is not edited, moved
   or marked. `banrye history` (read-only) compares each run's recorded identities with the current ones:
   - `engine`: the code now at the run's recorded code root (`src` as .ts, `dist/src` as .js) is
     hashed the same way as at run time;
   - `target`: the target is resolved again (approval not required for reading) and its source files
     hashed, so a target or adapter change shows;
   - `spec`: the file at the recorded path is hashed again;
   - `domain-contract`, `lockfile`.
   Each dependency is `same`, `changed` or `unavailable`. A run is:
   - `current` when the integrity audit passes and every dependency is `same`;
   - `stale` when any dependency `changed`;
   - `unverifiable` otherwise (integrity problems, or a dependency that cannot be compared).
2. **Per-rule freshness.** The report records each rule's content hash (`rules[].contentHash`, the ADR-0020
   `ruleContentHash`). Evidence for a rule is current when its run is current apart from the spec file, and
   the rule's content then equals its content now. A change to another rule (a new draft, say) does not
   invalidate the others' evidence.
   - Observations of rule X stay true observations when another rule changes. In principle another approved
     rule changes where trials stop, but not what was observed for X up to that point.
   - Reports without `contentHash` (before this ADR) count only while the spec hash is unchanged; otherwise
     they are `unverifiable`.
3. **Rule-to-evidence map.** `banrye history --spec <path> --target <ref>` lists every rule of the current spec:
   - its current authority and approval note;
   - its source (the requirement reference, e.g. a document section or a proposal);
   - the latest current evidence on that target: status, checks, findings, the replay state at run time
     and the latest separate replay;
   - otherwise the latest evidence with the reasons it is not current.
   The summary counts approved rules with current evidence and names those without it. It states that
   `no_violation_observed` is not proof of absence of defects.
4. **No database, no graph.** The map is computed from run directories each time. A persistent index or graph
   would be a second copy of the truth that can go stale itself; it is added only when scanning becomes a
   measured problem.

## Consequences
- After a target, adapter, engine, contract or dependency change, the earlier "no violation observed" no
  longer counts. The map shows which rules need a new run.
- An engine change makes all evidence stale, even when no oracle changed: the engine identity is one hash.
  This is coarse but safe. Finer identities (per oracle) would need the oracles' code identified separately.
- Runtime (Node version, platform) is recorded but does not affect freshness.
- Evidence made from `src` (tests) and `dist/src` (CLI) have different code roots and are compared separately.
- Mapping requirements to code, APIs or tests is not attempted. Requirements are reached through `rule.source`.
- Self-mutation M131–M137 cover: changed dependency counted current, rule content not checked, integrity
  ignored, target not compared, wrong code root, older replay shown as latest, and rule hashes not recorded.
