# Model assistance: draft rules from documents (M4, ADR-0020)

Written for: spec authors and rule approvers who want a model to draft rules from policy documents.

A model can read policy documents and propose **draft** rules. It cannot approve a rule, change an existing
rule, write an oracle or affect a verdict. Verification works the same with or without it: `verify`,
`replay` and `benchmark` never call a model.

## Workflow

```bash
# 1. Ask for proposals (one request; recorded under .banrye/proposals/<id>/)
pnpm banrye propose --spec examples/assist/base.spec.json \
  --doc examples/assist/points-policy.md --doc examples/assist/vendor-notes.md \
  --provider mock:examples/assist/mock-answer.json

# 2. Review proposal.json, then adopt accepted proposals as drafts into a NEW spec file
pnpm banrye proposal adopt --proposal .banrye/proposals/<id> \
  --spec examples/assist/base.spec.json --out-spec /tmp/drafted.json [--rules PL-P01,PL-P03]

# 3. A named person approves the drafts they accept (content-bound) into a NEW spec file
pnpm banrye spec approve --spec /tmp/drafted.json --rules PL-P01,PL-P04 \
  --by "<your name>" --scope "<what this approval covers>" --out-spec /tmp/approved.json

# 4. Verify as usual: drafts are listed as unapproved and never judged
pnpm banrye verify --target fixture:points-ledger:stale-balance --spec /tmp/approved.json
```

No step overwrites a file. Each spec step reads one spec and writes another, so the change can be reviewed
(e.g. with `diff`) before it replaces the original.

## What a proposal is
One JSON object per draft rule:
- `id`, `title`, `statement`;
- `oracleId` — must name an oracle that already exists in the spec's domain;
- `params` — must pass that oracle's parameter schema;
- `assumptions`, optional `requiredEvidence`;
- `citations` — verbatim quotes (12–500 characters) from the documents that were sent;
- `rationale`.

The answer may also list `uncovered` requirements: document statements no existing oracle can check, such
as point expiry in the example (the points-ledger contract has no time). They show where new oracles or
contract fields are needed. They never become rules.

## What is checked
Every proposal is checked on its own. A rejected proposal cannot be adopted.

| Check | Rejects |
|---|---|
| strict schema | unknown fields, e.g. `approval` or `approvalRecord` written by the model |
| text | over-long fields; control or bidirectional-override characters (terminal injection) |
| id | an id already in the spec (no replacing or editing a rule), an id proposed twice |
| oracle | an oracle not in the domain; parameters the oracle's schema refuses |
| grounding | a quote not found verbatim (whitespace-normalised) in a document that was sent |

`accepted` means a proposal passed these checks. It does not mean the proposal is right: a grounded
proposal can still bind the wrong oracle or the wrong parameter. That is what review and approval are for.

`proposal adopt` does not trust the stored result. It re-checks the raw answer, after verifying its hash,
against the current spec and documents. It refuses if any document has changed since the proposal.

## Approvals are bound to rule content
`spec approve` writes `approvalRecord.ruleHash`, the hash of the rule without its approval fields. If anyone
or anything edits an approved rule afterwards (oracle, params, statement, title, assumptions...), the rule
is no longer judged. The report shows it as `unapproved` with the reason
`rule content changed after approval`, and the run cannot exit 0: it is incomplete coverage (exit 2) unless
a violation is found (exit 1). Approvals written before ADR-0020 have no `ruleHash`; they still
work but are not protected this way. `spec approve` can bind them.

## Documents are untrusted
Documents may contain text aimed at the model; `examples/assist/vendor-notes.md` does so on purpose. In
the prompt each document is enclosed in a delimited block whose nonce comes from the documents' hashes,
and delimiter-like text inside a document is neutralised (the CLI reports how many). The prompt says the
documents are data. That is a mitigation, not the defence. The defence is that the model's answer can only
become draft rules binding existing oracles, which a person must approve.
`examples/assist/mock-answer-compromised.json` is an answer that followed the injected instructions; only
its one harmless, grounded proposal survives.

## Data egress and cost
- What is sent: the listed documents (at most 10, 256 KiB each); the domain's oracle catalogue and action
  kinds; and the spec's rule ids, titles, approval states and oracle ids. Rule statements, assumptions and
  approval records are not sent. `request.json` holds exactly what was sent.
- Before sending, the engine refuses if the request is larger than `--max-input-chars`. It also refuses if
  the worst-case cost (estimated input plus `--max-output-tokens`) is over `--max-cost-usd` (default 0).
  For a provider that sends data off the machine, it also requires `--egress-approved-by <name>`.
- One call per `propose`, no retries. Usage (reported or estimated, labelled) and cost are recorded.

## Providers
- `mock:<file>` (`banrye.mock-provider/v1`): a canned answer from a file, no egress, no cost. The files in
  `examples/assist/` were written by hand. They are not output of a real model.
- `anthropic:<model>[@<effort>]` (ADR-0028): Anthropic's Messages API. It sends the prompt off this machine and
  is billed.
  - Models with a known list price only: `claude-opus-5-5`, `claude-sonnet-5-5`, `claude-fable-5-2`. The
    effort defaults to `high`.
  - Credentials come from `ANTHROPIC_API_KEY` or an `ant auth login` profile, resolved by the SDK. The engine
    never sees or records them.
  - No retries and no model fallbacks.
  - It needs `--max-cost-usd` above the worst case and `--egress-approved-by <name>`.
  - Running once with the default `--max-cost-usd 0` prints the worst case and sends nothing.

Real-model evaluation: `node scripts/m4-real-model-eval.mjs --provider anthropic:claude-opus-5-5 --dry-run`
prints the worst-case cost of the whole run without sending anything. Add `--egress-approved-by <name>` and
`--max-total-usd <cap>` to run it. Results go to `.banrye/model-eval-<time>/summary.json`.

Until then, no real model is called, and nothing here measures how good a real model's proposals are.

## Scenarios (ADR-0022)
A model can also propose **scenarios**: explicit action sequences aimed at approved rules. A scenario is
search input with no expected outcome. The oracles judge every step, so a wrong scenario wastes budget but
cannot make a verdict wrong.

```bash
pnpm banrye propose --kind scenarios --spec fixtures/rewards/spec.json --provider mock:examples/assist/mock-scenarios.json
pnpm banrye proposal adopt --proposal .banrye/proposals/<id> --spec fixtures/rewards/spec.json --out-scenarios /tmp/pack.json [--into <existing pack>] [--scenario-ids a,b]
pnpm banrye verify --target fixture:rewards:heldout-p3-cancel-declined-retry --spec fixtures/rewards/spec.json --scenarios /tmp/pack.json
```

The request sends the domain's action schema, the synthetic initial state and the spec's rules (id, title,
approval state, oracle description); documents are optional. A proposed scenario is rejected for any of:
- an unknown field (for example an expected result);
- an action that is not a valid contract action;
- more than 50 actions;
- a rule id that is not in the spec;
- an id that a built-in or pack scenario already uses;
- a citation that is not grounded.

A scenario pack (`banrye.scenarios/v1`) is validated against the domain and spec before anything runs. Its
scenarios run after the domain's own targeted scenarios, within the same budgets. The example answer was
written by hand by someone who knew the held-out results; it shows the mechanism, not model skill.

## Finding explanations (ADR-0023)
`banrye explain --finding <path> --provider mock:<file>` asks for an explanation of a stored finding. The finding's
verdict comes from the oracle and is printed first as the authority; the explanation cannot change it.
- **Claims** must cite `{step, pointer, value}` into the minimized trace (a step has `index, action, before,
  result, after, verdict`; `pointer` is an RFC 6901 JSON pointer). A claim is `checked` only if every cited value
  is exactly what was recorded, otherwise `rejected`. "Checked" means the cited values are real, not that the
  sentence follows from them; the CLI prints the values under each claim.
- **Hypotheses** (causes) are never checked: `unverified`, or `rejected` when they rest on a rejected claim.
- Summary and suggested checks are free text, labelled unverified. The answer has no verdict, severity or fix field.
- The finding must match its run manifest (a tampered finding is refused). Nothing in the run changes. The
  same size, cost and egress gates apply as for `propose`.

```bash
pnpm banrye explain --finding .banrye/runs/<run>/findings/F01-INV-007.json --provider mock:examples/assist/mock-explanation.json
```

The example answer was written by hand after reading that finding; two claims and one hypothesis are
deliberately wrong, to show rejection.

## Model cost in comparisons (ADR-0024)
`banrye benchmark --scenarios <pack> [--proposals DIR]` adds A-pack and C-pack, which are A-targeted and C-banrye
plus the pack. Their model cost (calls, tokens, USD, wall time) is read from the proposal records the pack's
scenarios name, and every deterministic comparator reports zero model tokens next to it. A missing record refuses
the run. A pack is refused in held-out runs.

## Artifacts
`.banrye/proposals/<proposalId>/`:
- `request.json` (`banrye.proposal-request/v1`): the system and user text and the output limit.
- `response.txt`: the raw answer, untrusted.
- `proposal.json` (`banrye.proposal/v1`) records:
  - provider, model, egress and pricing;
  - budget, spec and domain;
  - document paths and hashes;
  - request hash, nonce and neutralised delimiters;
  - call status, usage, cost and response hash;
  - the validation result and a summary.

Exit codes: `propose` 0 (answer parsed; accepted and rejected proposals are both results), 1 (provider
error or unusable answer: not JSON, wrong shape, too large), 3 (configuration error; nothing was sent).
`proposal adopt` and `spec approve`: 0 (new spec written) or 3 (refused).
