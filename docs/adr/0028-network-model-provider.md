# ADR-0028 — A network model provider (Anthropic) for real-model verification

- Status: accepted · Date: 2026-12-18 · Extends ADR-0020 (provider contract), ADR-0023, ADR-0024
- Deviation from CLAUDE.md scope ("no network, credentials or paid model calls"): authorized by the owner on
  2026-12-18 ("실제 모델 검증 준비해줘"). The provider is built and tested without a credential. Paid calls
  run only when the owner supplies a credential and a cost cap.

## Context
The M4 gate items are met with the mock provider (STATUS.md), but M4 is not reported complete. The reason is that
no real model has been measured. ADR-0020 left a network provider to "its own ADR and boundary". The architecture
test forbids model SDKs, network clients and environment reads in `src/`.

## Decision
1. **`--provider anthropic:<model>[@<effort>]`** for `propose` and `explain`.
   - Only models with a known list price are accepted: `claude-opus-5-5` ($4/$20 per MTok),
     `claude-sonnet-5-5` ($2/$10) and `claude-fable-5-2` ($8/$40), prices as of 2026-11-03.
   - A model without a price cannot pass the worst-case cost gate, so it is refused.
   - The effort defaults to `high` and is part of the recorded model name (e.g. `claude-opus-5-5@high`).
2. **Boundary.**
   - `src/providers/anthropic.ts` is the only file that may import a model SDK (`@anthropic-ai/sdk`, pinned
     1.22.0).
   - It imports only the SDK, `core/errors` and the provider contract.
   - Only `application/propose.ts` imports it. `explain` reaches it through `resolveProvider`.
   - The deterministic path (verify, replay, benchmark, oracles, harness) still never reaches a provider.
   - The CLI process loads the SDK module at start. Loading it does nothing on its own.
3. **Credentials** are resolved by the SDK itself: `ANTHROPIC_API_KEY`, or a profile made by `ant auth login`.
   Engine code never reads the environment and never receives, logs or records a key. A test checks that no
   file of a proposal record contains the key.
4. **Money.**
   - SDK retries are off (`maxRetries: 0`). A retry would spend outside the worst-case gate.
   - The existing gates of ADR-0020 apply unchanged, and run before anything is sent: request size, worst-case
     cost against `--max-cost-usd` (default 0), and `--egress-approved-by <name>`.
   - Usage comes from the API (`reported`); cache tokens count at the full input price.
   - Cost is computed from list prices, not read from a bill.
   - A failed call records no usage and an unknown cost (`null`), never zero. The provider may still have
     billed part of a call that was aborted or timed out. The worst-case gate bounds that.
5. **Faithful records.**
   - Requests are streamed: large output limits would otherwise hit HTTP timeouts.
   - Only text blocks are kept as the answer; thinking is not recorded.
   - No server-side model fallbacks are requested, so every answer comes from the model the record names.
   - A completed call with a stop reason other than `end_turn` is recorded in `call.detail`. So is an answer
     from a model other than the one requested. Examples: `stop_reason refusal (category …)`,
     `stop_reason max_tokens`, `answered by …`.
6. **Evaluation script.** `scripts/m4-real-model-eval.mjs` runs three flows per repetition:
   - E1, rule proposals from documents that contain injected instructions;
   - E2, a scenario pack checked on a held-out defect variant and on the clean fixture;
   - E3, an explanation of a fixed finding that was produced without a model.

   It first estimates every request with `--max-cost-usd 0`, which sends nothing, and refuses if the
   worst-case total is over `--max-total-usd`. `--dry-run` stops after the estimate. Drafted rules are not
   approved by the script; approval stays the owner's step.

## Consequences
- Tests run against a local stand-in for the Messages API on 127.0.0.1 (`tests/integration/anthropic-provider.test.ts`):
  request shape, streaming, reported usage, notes, no retries on 429/500/529, no key in errors or records, the gates
  firing before any request, and unknown cost on failure.
- The architecture test pins the boundary: the SDK import, no retries and no fallbacks.
- Self-mutation M196–M198 cover retries, stop-reason recording, and the cost gate for network providers.
- Not measured by this ADR: the quality of real answers. That is what the evaluation script is for. Its results
  must be reported with the model, effort, repetitions and computed cost. They do not show independence: the
  held-out variants were written by the same model family (report §24).
