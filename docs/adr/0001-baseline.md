# ADR-0001 — Baseline: identity, repository, toolchain

- Status: accepted (provisional per handoff DECISIONS.md) · Date: 2026-12-10

## Context
The handoff (`verification-engine-handoff-v0.1.0`, preserved unmodified) used the temporary name `verifier`
and a provisional stack. The working directory contained only the handoff folder and its zip; no existing
code, no git repository.

## Decision
- Project identity **BANRYE (바녜)**: package `banrye`, CLI `banrye`, artifact root `.banrye/`, schema
  namespaces `banrye.spec/v1`, `banrye.manifest/v1`, `banrye.report/v1`, `banrye.finding/v1`, `banrye.replay/v1`.
- Implementation repository = workspace root; the handoff stays in its own folder; a root `CLAUDE.md` merges
  its rules (the handoff `CLAUDE.md` is not overwritten). `git init` performed; nothing committed.
- Toolchain (observed locally, pinned exactly in `package.json`, lockfile `pnpm-lock.yaml`):
  Node v22.17.1 (`.node-version`), pnpm 11.8.0 (`packageManager`), TypeScript 7.0.2, Vitest 5.1.2,
  fast-check 4.11.0, Zod 4.6.7, @types/node 22.20.7. ESM, `module: NodeNext`, strict plus
  `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`.
- Modular monolith, single package. CLI parsing with `node:util` `parseArgs`. Zod is the single schema library.

## Alternatives
TypeScript 5.x/6.x (TS 7.0.2 is the current stable `latest` tag and compiled this code base without
issues); commander/yargs (unnecessary for four commands); JSON Schema + Ajv (Zod already covers runtime
validation with inferred types).

## Consequences
TS 7 is the native compiler line; if an incompatibility appears, pinning TS 5.x is a one-line change.
Node 22 is in maintenance LTS; Node 24 can be adopted after a full `pnpm check`.

## Reversibility
High. Names are centralized in schema constants and package metadata.
