# ADR-0004 — Evidence format, hashing and provenance

- Status: accepted · Date: 2026-12-10

## Decision
- Run directory `.banrye/runs/<run-id>/` created exclusively (`mkdir` non-recursive). Files are written to a
  temp name and hard-linked into place (`EEXIST` if present) → atomic, never overwritten.
- Write order: findings → report → summary → manifest (manifest lists artifact hashes).
- Hash = `sha256:` + SHA-256 of canonical JSON (sorted keys, no whitespace, finite numbers, -0→0,
  non-plain values rejected). `summary.md` is hashed over raw bytes.
- Replays write `.banrye/replays/<replay-id>/replay.json`; the source finding is verified against its run
  manifest; mismatched engine version, domain contract, target content hash, oracle or initial-state hash
  blocks exact replay.
- Provenance without subprocesses: target content hash over fixture source files, spec hash, lockfile hash,
  runtime, `.git/HEAD` read directly; repository dirty state recorded as `unknown`. No environment variables
  are captured (`environment.allowlist = []`).

## Consequences
Hashes detect accidental change; they are not signatures or tamper-proof audit storage. Engine source
changes are covered by the engine version only (no engine source hash yet; see technical debt).
