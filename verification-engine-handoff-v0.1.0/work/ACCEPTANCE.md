# M0 / M1 acceptance matrix

Status values: `not_started`, `met`, `unmet`, `blocked`. All statuses below are initially `not_started`. Do not edit the criteria to match results; document any agreed deviation in an ADR. Record actual output paths or test names in the implementation report.

| ID | Acceptance criterion | Required evidence |
|---|---|---|
| G00 | Repository inspected; versions and lockfile recorded | ADR, runtime and package manager output |
| G01 | Build, typecheck, unit tests executed successfully | actual commands, exit statuses |
| G02 | Schema rejects invalid spec/duplicate IDs/unknown oracle and invalid budgets | named negative tests |
| G03 | Draft/rejected rules cannot become authoritative | oracle registry and approval test |
| G04 | Correct fixture yields no observed violation for fixed smoke seeds; required M1 rules exercised across suite | report, exercise counts, seeds |
| G05 | Duplicate-credit, repeat-consumption, insufficient-balance-debit, rejected-mutation variants each detected by targeted trace | per-variant finding and rule ID |
| G06 | Seeded exploration is bounded; record attempts and termination reason | actual run manifest; budget tests |
| G07 | Shrinking preserves original violated rule and records original/reduced traces | finding artifact; same-rule test |
| G08 | Fresh replay reproduces duplicate-credit violation | actual replay output and separate evidence |
| G09 | Fresh session per trial/replay; invalid observations and oracle errors cannot become success | lifecycle/error tests |
| G10 | Not exercised/inconclusive/partial/unapproved distinguishable | negative tests and structured report |
| G11 | Evidence has schema, provenance and documented canonical hashing; no silent overwrite | artifacts, integrity checks |
| G12 | CLI supports required verify/replay path, documented exit codes and clean JSON output | actual CLI invocations and tests |
| G13 | Fixture-only execution; arbitrary project run rejected; no secret or live data use | code inspection and negative tests |
| G14 | Completion report identifies unmet/blocked gates and limitations | actual report |

All gates are mandatory for claiming M0/M1 completion. The small synthetic suite proves only that this vertical slice behaves as specified. It does not establish superiority, production readiness or security certification. If a criterion cannot be tested, mark it blocked and state the reason.
