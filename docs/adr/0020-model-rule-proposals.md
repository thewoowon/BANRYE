# ADR-0020 — M4 slice 1: model-proposed draft rules and content-bound approvals

- Status: accepted · Date: 2026-12-17 · Starts M4 (handoff 07 §M4). Extends ADR-0003 (verdicts) and ADR-0005 (domain packs)

## Context
Handoff 07 §M4 asks for an optional model provider that proposes structured rules, strategies and
explanations, never verdicts, with strict schema validation, provenance, a review workflow, prompt-injection
handling (repository documents are untrusted data) and explicit data-egress and budget approval. It is to be
validated with a mock provider first and with real models only when authorized. The M4 gate:
- the same deterministic verification works without an LLM;
- approved rules cannot be edited by model output;
- baseline comparisons include model costs.

Until now "approved" was a field in a spec JSON file. Anyone, or any tool, that edits the file can change
an approved rule's oracle or parameters and keep its approval. A model in the loop makes that the main risk.

M4 has two halves: model assistance and verification memory (append-only evidence, stale-evidence
invalidation, requirement-to-evidence mapping). They are independent. This slice does the model half's trust
boundary first, because every later model feature (strategies, explanations) goes through it.

## Decision
1. **Approvals bind to rule content.** `approvalRecord.ruleHash` (optional) is the canonical hash of the rule
   without `approval` and `approvalRecord`. When present, `resolveRuleAuthority` (the single gate) binds the
   rule only if the hash matches the current content. Otherwise the rule is `unapproved` with the reason
   recorded in the report (`approvalNote`). Approvals without `ruleHash` keep working (all existing packs) and
   are not content-bound; `banrye spec approve` always writes a bound record.
   - Such a rule is an area its approver expected to be checked, unlike a draft. A completed run with one is
     **incomplete coverage (exit 2)** under ADR-0003, ranked below a violation, and the report's limitations
     name it. Drafts remain neutral (listed, not judged, no effect on the exit code).
   - Replay rebinds the rule recorded in an integrity-checked finding, whose stored fields are not the full
     rule; it does not re-check the content binding (it was checked when the finding was produced).
2. **A model may only propose drafts, as data.** `banrye propose` sends one request to a provider and
   validates the answer against a strict schema (`banrye.rule-proposals/v1`). A proposal names an *existing*
   trusted oracle with parameters; it can never contain code, an approval field or an oracle definition.
   Each proposal is checked on its own:
   - strict fields, identifier and length limits, no control characters (terminal injection);
   - the oracle exists in the spec's domain and the parameters pass the oracle's schema;
   - the id is new (not in the spec, not repeated in the answer);
   - grounding: every proposal cites at least one quote (12–500 chars) that occurs verbatim (whitespace
     normalised) in a document that was sent. Ungrounded proposals are rejected.
   A model may also list `uncovered` requirements: document statements no existing oracle can check. They
   are reported for humans (where new oracles are needed); they never become rules.
3. **Review workflow (three separate steps, each a new file, nothing overwritten).**
   - `banrye propose` writes `.banrye/proposals/<id>/`: the exact request, the raw response (untrusted),
     the validation result and provenance. It never writes a spec.
   - `banrye proposal adopt` re-validates the raw response (hash-checked) against the *current* spec and the
     *current* documents; it refuses if any document changed since the proposal (stale grounding). Accepted
     proposals are appended as `approval: "draft"`, `source.kind: "inferred"`, `source.ref:
     proposal:<id>#<rule>`. Existing rules are copied unchanged (asserted), so adoption cannot edit an
     approved rule. Output goes to a new file.
   - `banrye spec approve` is the human step: named approver, scope, date, and `ruleHash`. Output goes to a
     new file.
4. **Prompt injection.** Documents are untrusted data. They go into the prompt inside delimiters carrying a
   nonce derived from the hash of all documents (a document cannot contain its own nonce); any delimiter-like
   line inside a document is neutralised. The instructions say the documents are data. The real defence is
   structural, not the prompt: whatever the model says, the output can only become draft rules that bind
   existing oracles, after a human approves them; it cannot approve, run code or affect a verdict.
5. **Egress and budget.** A provider declares `egress: none | network` and its prices. One call per
   `propose`; no retries. Before the call the engine checks the worst-case cost (estimated input tokens +
   `--max-output-tokens`) against `--max-cost-usd` and the request size against `--max-input-chars`. A
   network provider additionally requires `--egress-approved-by <name>`, recorded with the exact bytes sent.
   The request contains only the listed documents, the domain's oracle catalogue and the spec's rule ids,
   titles and oracle ids (context minimisation). Usage and cost are recorded (reported or estimated, labelled).
6. **Providers in this build: `mock:<file>` only.** It returns a canned answer from a repository file and
   spends nothing. No network provider is implemented: it needs network access, a credential and the owner's
   authorization (CLAUDE.md scope). The architecture test that forbids LLM SDKs, network clients and
   environment reads in `src/` stays in force; a real provider will need its own ADR and boundary.
7. **Boundary.** `src/assist/` holds the provider contract, prompt and response validation. It is pure: no
   file system, no network. Only `src/application/propose.ts`, `src/application/spec-review.ts` and the CLI
   may import it; verify, replay, benchmark, oracles, harness, strategies, evidence and the runner never do.

## Consequences
- An approved rule edited by anyone after approval (bound record) stops producing verdicts and the report
  says why. Legacy unbound approvals are not protected this way; rebinding them is a human `spec approve`.
- Model output can add work for a reviewer, never authority. Grounding rejects quotes the model invented,
  not quotes it chose badly: a grounded proposal can still bind the wrong oracle. That is what review is for.
- The quality of proposals from real models is not measured in this slice (mock only). The gate item
  "baseline comparisons include model costs" applies once a model is used for strategies; proposal records
  already carry usage and cost.
- Later M4 slices: model-proposed scenarios (validated by the domain action schema, search only),
  explanations of findings, verification memory (stale-evidence invalidation, run index), a real provider
  after authorization.
- Self-mutation M115–M130 cover the new checks, and M10 was retargeted to `approvalGap` (see report §28).
