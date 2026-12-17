# ADR-0023 — M4 slice 4: model explanations of findings, with claims checked against evidence

- Status: accepted · Date: 2026-12-17 · Extends ADR-0020 (model proposals)

## Context
Handoff 07 §M4 lets a model propose "explanations, never final verdicts". A finding already holds the
authoritative account:
- the rule;
- the oracle's verdict (expected, actual, message);
- the minimized trace, with the projected state before and after every step.
A reader still has to work out from that trace what went wrong and where to look. A model can help with this,
but its prose can also state things the trace does not show, or argue the verdict away.

## Decision
1. **`banrye explain --finding <path> --provider mock:<file>`** sends one bounded request and records it under
   `<out>/explanations/<id>/`: `request.json`, `response.txt`, `explanation.json` (`banrye.explanation/v1`).
   - It reads the finding and writes nothing else. The run, the finding and their hashes are unchanged.
   - A finding that no longer matches its run manifest is refused. A copy outside its run is explained, and its
     integrity is recorded as `manifest_unavailable`.
   - Every gate from ADR-0020 applies, unchanged and shared with `propose`: request size, worst-case cost, and
     egress approval for a provider that sends data off the machine. `mock:<file>` is still the only provider.
2. **The answer has three parts, and none of them is a verdict.**
   - **Claims** are facts about the trace. Each claim cites evidence as `{step, pointer, value}`: `pointer` is an
     RFC 6901 JSON pointer into one step of the minimized trace (`index, action, before, result, after, verdict`).
     The engine resolves every pointer and compares the value canonically. A claim is `checked` only if every
     cited value is exactly what was recorded; otherwise it is `rejected`, with the recorded value in the reason.
     `checked` means the cited values are real. It does not mean the sentence follows from them, and the CLI
     prints the cited values under each claim so the reader can judge that.
   - **Hypotheses** are possible causes. Each one names the claims it rests on. A hypothesis that rests on a
     rejected or missing claim is rejected; the others are `unverified`. There is no `verified` state, because
     the engine cannot check a cause.
   - **Summary and suggested checks** are free text and are labelled unverified.
   The answer schema is strict: it has no field for a verdict, a severity or a fix, and an unknown key makes the
   whole answer invalid.
3. **The verdict shown is the oracle's.** The record and the CLI copy it from the finding (rule, oracle, step,
   message) and label it authoritative; the model's text comes after it, labelled untrusted.
4. **Context minimisation and injection.** The request contains:
   - the violated rule;
   - the oracle verdict;
   - the oracle description, only if the domain contract version matches the finding;
   - the domain description;
   - the minimized trace, with only the violated rule's verdicts.
   It contains no other rules and no source code. The trace is data recorded from the system under test. It is
   enclosed in a delimited block whose nonce is derived from the finding's hash, and delimiter-like text inside
   it is neutralised and counted.
5. The finding loader (schema check and manifest integrity) moves to `application/finding-file.ts`, shared with
   `replay`. Replay's behaviour is unchanged.

## Consequences
- An explanation can only add *checked observations* and *labelled guesses* to a finding, never a verdict.
- The claim check is mechanical and narrow: a correct value cited for a misleading sentence passes. The cited
  values are always shown next to the sentence.
- The repository example (`examples/assist/mock-explanation.json`) was hand-written by the engine's author after
  reading the finding. Two claims and one hypothesis in it are deliberately wrong. It demonstrates the checks,
  not a model's ability to explain.
- Self-mutation M146–M155 cover the new checks and the shared integrity check.
