# Safety and limitations (M1–M5)

## Execution policy
- Only repository-owned, reviewed synthetic fixtures run, in process. **This is not a security sandbox.**
- No arbitrary repository/path/URL/package execution, no dynamic code evaluation, no subprocesses, no
  network, no environment variable capture, no credentials, no model calls. Enforced by the static target
  allowlist and by `tests/architecture/boundaries.test.ts` (static inspection).
- Real systems (including Pointo) require the M3 isolated runner and explicit approval.

## Container targets (M3, ADR-0015)
- Executed only as `container:` targets with an owner approval bound to the manifest + build-context hash;
  any change requires re-approval. Builds use no network and never pull.
- Target container: no network (loopback only), uid 65534, read-only root, `/tmp` tmpfs noexec, all
  capabilities dropped, no-new-privileges, pid/memory/cpu limits, no mounts, no environment, no ports.
  The adapter shim shares only its loopback. The docker CLI gets an environment allowlist.
- Refused when the docker daemon is unreachable; no in-process fallback.
- Leftovers (ADR-0027): containers are removed at teardown and on exit/SIGINT/SIGTERM/SIGHUP. After a SIGKILL or a
  crash, `banrye cleanup` removes containers whose engine process no longer exists. It touches only containers
  that carry the `banrye.managed` label and are named `banrye-…`, and keeps those whose owner may still be running.
- Target logs (ADR-0019): the target container's stdout/stderr is kept, bounded (5,000 lines /
  256 KiB per session, most recent kept), under the run's `target-logs/` for trials that did not
  complete cleanly and for replays. It is untrusted target output, stored locally with the other
  evidence, hashed in the manifest and never used for a verdict. It may contain whatever the target
  prints, including its test data: review before sharing evidence.
- Limits: containers are not certified containment for hostile code (shared kernel on Linux; Docker
  Desktop adds a VM). Engine access to the docker daemon is root-equivalent on the host. No service
  networks (a target's database must be inside its image). Only HTTP/JSON adapters. Real Pointo runs
  additionally need its synthetic-data test environment and the owner's spec workshop (not done).

## Model assistance (M4, ADR-0020)
- A model may only propose draft rules that bind existing oracles. It cannot approve, edit existing rules,
  supply code or affect verdicts; `verify`, `replay` and `benchmark` never call a model (architecture test).
- Documents given to a model are untrusted. Delimiting and neutralising them in the prompt mitigates
  prompt injection but does not prevent it; the guarantee is structural (drafts need a named approver).
- Validation accepts proposals that are well-formed and grounded in a quote; it cannot tell whether the
  chosen oracle or parameters capture the requirement. Review stays a human responsibility.
- Approvals written before ADR-0020 are not content-bound: an edit to such a rule keeps its approval.
  Rebind them with `banrye spec approve`.
- Only the `mock:` provider exists. No real model has been called; proposal quality from real models is
  unmeasured. A network provider needs network access, a credential, the owner's authorization and an ADR.
  When one exists, the documents listed and the spec's rule ids, titles and oracle ids leave the machine;
  `request.json` records exactly what was sent.

## Verification memory (M4, ADR-0021)
- Freshness compares recorded identities only. A change the target's content hash does not cover is not
  seen: data seeded outside the image, an external service, or the docker daemon itself.
- Any engine code change makes all evidence stale, including changes that do not affect the oracles.
- Runtime differences (Node version, platform) do not affect freshness.

## Scenario packs (M4, ADR-0022)
- Pack scenarios are search input: they cannot change a verdict, only where the search looks. They share the
  targeted-trial budget with the domain's own scenarios (domain first) and can crowd out seeded trials.
- The example scenario answer was written by hand with knowledge of the held-out pilot #3 results; it shows the
  mechanism, not that a model would find the defect.

## Finding explanations (M4, ADR-0023)
- A `checked` claim cites real recorded values; the sentence around them is not checked and can mislead.
  Hypotheses about causes are never checked. Neither changes a verdict.
- The example explanation was hand-written after reading the finding; it shows the checks, not model skill.

## Rule-to-operation map (M4, ADR-0025)
- "Exercised by" means the rule's oracle reached a verdict at a step with that action kind. It says nothing about
  which code implements the requirement. Global invariants are exercised by every operation by design.
- There is no code-level mapping (functions, lines) and no mapping to the project's own tests.

## Benchmark model cost (M4, ADR-0024)
- Cost counts only the proposals the pack's scenarios name; discarded attempts and human review time are not
  visible to the benchmark. Mock-provider tokens are engine estimates, and the cost is 0 USD by construction.
- Scenario packs are refused in held-out runs, so held-out evidence never includes A-pack/C-pack.

## Local UI (M5, ADR-0026)
- The server listens on 127.0.0.1 only. It requires the session token (from the printed address) on every API
  call, refuses foreign `Host` headers, cross-origin POSTs and non-JSON POSTs, and caps bodies at 64 KiB. Paths
  must stay inside the package root.
- Anyone who has the printed address, or who controls the local user account, can start runs and read evidence.
  There are no accounts and no remote access. Do not expose the port (for example through port forwarding or a
  reverse proxy).
- The page renders evidence as text, never as HTML, under a strict content security policy. A malicious target
  string is shown, not executed.
- The UI computes no verdicts or scores. It shows `report.json`, findings and the audit as recorded.
- Progress is polled, not streamed. Only one verification runs at a time.

## Known limitations
- Timeouts are cooperative for in-process fixtures: a synchronous infinite loop in a fixture would block the
  process. Container targets are bounded by per-request timeouts and pod teardown.
- Trials run one at a time. Concurrency is covered only by concurrent batch actions where a domain contract defines them (points-ledger contract v2, ADR-0018: at most 4 simultaneous operations, judged by `points-ledger.serializable@1`). Other domains have no concurrency coverage; no double-spend-under-concurrency claims beyond those batches.
- Finite, bounded exploration: `no_violation_observed` is not a proof. Stateless per-action generation.
- Oracles see only the declared domain projection (accounts, ledger, tokens); incidental state is excluded.
- INV-001 checks conservation, not ledger immutability (an entry deleted together with a balance adjustment
  would pass INV-001; candidate rule for M2).
- Shrinking is locally minimal (single deletions + listed simplifications), not globally minimal.
- The four defects are hand-seeded by the same author as the oracles: the suite is exploratory and
  public, not blind. Detection results do not establish superiority or real-world effectiveness.
- Repository dirty state is not computed (no git subprocess); target identity is the fixture content hash.
