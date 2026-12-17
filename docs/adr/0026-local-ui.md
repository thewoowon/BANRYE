# ADR-0026 — M5 slice 1: thin local UI and Korean reports

- Status: accepted · Date: 2026-12-17 · Deviates from handoff 07 §M5 ("local desktop UI") as recorded below

## Context
Handoff 07 §M5 asks for a "thin local desktop UI over core commands: select approved target/spec, see
plan/scope, run/cancel, view reproducible evidence, export report, compare history. Korean UX and reports. No fake
health score or certifications." Every capability already exists as a CLI command with recorded evidence. What
is missing is a surface for people who do not read JSON or use a terminal, and reports in Korean.

## Decision
1. **A local web page served by the CLI, not a desktop shell.** `banrye ui` starts an HTTP server on
   `127.0.0.1` and prints an address to open in the user's browser. An Electron/Tauri shell would add a large
   dependency and a native build. It would also add an update channel. None of that is needed to reach the
   capabilities above (CLAUDE.md principle 8). This is the deviation from "desktop". A desktop wrapper can load the
   same page later if customers ask for one.
2. **The UI only calls application functions the CLI already uses.** These are `runVerification`,
   `replayFinding`, `auditRun`, `readHistory`/`ruleEvidence`/`compareRuns` and the new pure `previewPlan`. No
   verdict, count or status is computed in the page or the server. The page shows what `report.json`,
   `findings/*.json` and the audit say.
3. **Local-only security model.** The server holds evidence and starts runs, so it is treated as a privileged
   local endpoint:
   - it listens on `127.0.0.1` only. An architecture test enforces this, and `node:http` is allowed only in
     `src/ui/server.ts`, which only the CLI may import;
   - a random 24-byte session token travels in the URL fragment, so it is never sent in a request line or a
     Referer header. Every `/api/` request must carry it as `X-Banrye-Token`, compared in constant time;
   - requests whose `Host` is not `127.0.0.1:<port>`/`localhost:<port>` are refused (DNS rebinding);
   - a POST needs `Content-Type: application/json` and, if an `Origin` is sent, a same-origin one. This blocks
     cross-site form posts, which cannot set the token anyway. Bodies are capped at 64 KiB;
   - paths (spec, scenario pack, container manifest) must resolve inside the package root. Run and finding ids
     must match anchored patterns. Targets go through the same static allowlist and approved-manifest resolution
     as `verify`;
   - static files carry a strict CSP (`default-src 'none'; script-src 'self'; …; frame-ancestors 'none'`),
     `X-Content-Type-Options: nosniff` and `Referrer-Policy: no-referrer`. The page builds the DOM from text
     nodes only, because evidence holds target-produced strings. A test refuses `innerHTML`, `insertAdjacentHTML`,
     `document.write` and `eval` in `ui/app.js`.
4. **One verification at a time, cancellable.** A second start is refused with 409. Cancel aborts the run's
   `AbortSignal`, and the run ends `partial` / `aborted`. Its evidence is written like any other run. Running this
   needed one engine change: `executePlan` now yields one event-loop turn before each trial. In-process fixtures
   settle through microtasks only. Without that turn, a cancel request (or progress poll) could not be delivered
   until every planned trial had run. The change has no effect on results.
5. **See the plan before running.** `previewPlan` lists which rules would be judged and why the others would not
   (approval state, content changed after approval). It also lists the targeted scenarios (and which come from a
   scenario pack), the seeded trial count and skipped scenarios. Nothing is executed or written.
6. **Korean reports.** `renderKoreanReport` (and `banrye report --run <dir> [--lang ko|en]`) puts the evidence
   integrity check first, then the target, conditions, outcome, rules and findings. Every status keeps its
   machine name next to the Korean label, e.g. `범위 내 위반 미관찰 (`no_violation_observed`)`. The "not a
   proof" statement is always present. There is no score, grade, badge or certification wording. `report.json`
   stays authoritative, and the Korean text is a rendering of it. A run that fails the audit says so first, and
   `report` exits 1.
7. **Compare** shows rule-by-rule status and check counts for two runs. When target, spec or budget differ, it
   puts a warning above the table so a difference in conditions is not read as a change in the target.

## Consequences
- An owner can select an approved target and spec, read the plan, run, cancel, inspect findings and replay them,
  export a Korean or English report, and compare runs and rule evidence, all without a terminal.
- The UI has no accounts, no remote access and no persistence of its own. Closing the CLI ends the session, and a
  new start issues a new token.
- Self-mutation M169–M183 covers the security checks, cancel delivery, plan judged flags and Korean wording.
- Not done here: a desktop shell, multi-user use, live progress streaming (the page polls), accessibility audit,
  and business validation with external projects (handoff 07 §M5, second bullet). That validation needs owner
  decisions and external participants.
