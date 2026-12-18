# BANRYE CLI

```
banrye inspect [--target <ref>] [--json]
banrye verify  --target <ref> --spec <path> [--seed N] [--trials N] [--steps N] [--timeout-ms N]
               [--shrink-attempts N] [--strategy all|targeted|seeded] [--explorer sequence|model|guided]
               [--stop-on-first-violation] [--scenarios <pack>]
               [--out DIR] [--json]
banrye replay  --finding <path> [--trace minimized|original] [--timeout-ms N] [--out DIR] [--json]
banrye audit   --run <run-dir> [--json]
banrye benchmark [--suite <path>] [--seeds N|a,b,c|a-b] [--comparators id,...]
                 [--trials N] [--steps N] [--timeout-ms N] [--shrink-attempts N] [--out DIR] [--json]
                 [--seal <seal.json> --freeze <freeze.json> [--allow-public | --allow-non-independent]]
banrye heldout freeze --spec <path> --out <freeze.json> [--json]
banrye heldout seal   --suite <path> --out <seal.json> [--allow-public | --allow-non-independent] [--json]
banrye heldout verify --suite <path> --seal <seal.json> --freeze <freeze.json> [--allow-public | --allow-non-independent] [--json]
banrye target approve --manifest <path> --by <name> [--statement <text>] [--supersede] [--json]
banrye propose  --spec <path> [--kind rules|scenarios] --doc <path> [--doc <path> ...] --provider <provider>
                [--max-input-chars N] [--max-output-tokens N] [--max-cost-usd X] [--timeout-ms N]
                [--egress-approved-by <name>] [--out DIR] [--json]
banrye proposal adopt --proposal <dir> --spec <path> --out-spec <new path> [--rules id,...] [--json]
banrye benchmark ... --scenarios <pack> [--proposals DIR]   (adds A-pack, C-pack with their model cost; ADR-0024)
banrye explain  --finding <path> --provider <provider> [assist options] [--out DIR] [--json]
banrye proposal adopt --proposal <dir> --spec <path> --out-scenarios <new path> [--into <pack>] [--scenario-ids id,...] [--json]
banrye spec approve   --spec <path> --rules id,... --by <name> --scope <text> --out-spec <new path> [--json]
banrye history [--out DIR] [--spec <path> --target <ref>] [--limit N] [--json]
banrye report  --run <run-dir> [--lang ko|en]
banrye ui      [--port N] [--out DIR]
banrye cleanup [--dry-run] [--include-live] [--json]
```

Run via `pnpm banrye …` (after `pnpm build`) or `node dist/src/cli/main.js …`.

| Option | Default | Limits (rejected, never clamped) |
|---|---|---|
| `--seed` | 42 | 0 … 2^31−1 |
| `--trials` | 100 | 1 … 10000 (targeted scenarios count first) |
| `--steps` | 20 | 1 … 200 |
| `--timeout-ms` | 30000 | 1 … 600000 (cooperative; in-process code cannot be preempted) |
| `--shrink-attempts` | 200 | 0 … 10000 per finding |

`--json` prints exactly one JSON document on stdout; progress lines go to stderr.

## Exit codes
| Command | 0 | 1 | 2 | 3 |
|---|---|---|---|---|
| verify | completed, all approved rules exercised, no violation observed (bounded) | approved-rule violation | partial/blocked, or incomplete coverage (incl. a rule marked approved whose content changed after approval) | config/internal error |
| replay | executed, not reproduced | reproduced | blocked (integrity/compatibility/inconclusive) | invalid finding |
| audit | integrity verified | problems found | — | invalid input |
| report | report printed, evidence integrity verified | report printed, integrity problems (stated first) | — | invalid input (e.g. `--lang` not ko/en) |
| ui | stopped by Ctrl+C / SIGTERM | — | — | config error (e.g. `--port` out of range, port in use) |
| cleanup | nothing failed (or dry run) | a container could not be removed | — | docker unreachable |
| heldout freeze / seal | written | seal: lint findings or held-out problems, nothing written | — | config/internal error (also: output file exists — never overwritten) |
| heldout verify | every check passed | at least one check failed (all checks are printed) | — | config/internal error |
| propose | answer parsed (accepted and rejected proposals are results) | provider error or unusable answer (not JSON, wrong shape, too large) | — | config error, or a size/cost/egress gate refused (nothing sent) |
| proposal adopt / spec approve | new spec file written | — | — | refused (rejected/unknown proposal, stale documents, hash mismatch, output exists, missing approver/scope) |
| history | listed (read-only) | — | — | config error (e.g. `--spec` without `--target`) |
| benchmark | all cells completed, suite valid | suite validity problem (invalid witness, control false positive, undeclared rule) | some cell not completed | config/internal error |

benchmark: missed detections are results, not failures, and never change the exit code. Budget options
apply per cell; `--seeds` defaults to 20 (seeds 1..20); comparators default to all of `A-targeted`,
`B-fastcheck`, `B2-fc-model`, `C-banrye`, `C-no-retry`, `C-seeded-only`, `C-no-shrink`, `C-gen-v2`,
`C-seeded-v2`, `C-model`, `C-model-only`, `C-guided`, `C-guided-only`. Output:
`<out>/benchmarks/<bench-id>/{manifest.json, results.json, report.md}`. Cell runs are executed with
`persist: false` (no per-cell run directory); every detected cell records its minimized trace in
`results.json`, so it can be re-run with `verify`-equivalent inputs. See `docs/benchmark-protocol.md`.

benchmark with `--seal`/`--freeze` (both required together): `heldout verify` runs first, plus checks that the
suite and spec this run loaded equal the sealed/frozen ones; any failure exits 1 before a single cell runs.
The manifest then records `heldout` and an `evaluation.kind` (first run / re-run #N (post-hoc) / dry run).
`--allow-public` permits non-held-out targets and suites without independent authorship, for procedure dry
runs only; such runs are labelled `held-out procedure dry run, not blind`. `--allow-non-independent` (ADR-0013)
still requires held-out targets but accepts `authorship.independent: false` (and refuses `true`); such runs
are labelled `held-out, sealed, non-independent author, first run` (or `re-run #N (post-hoc)`). Path options are relative to the
current directory; fixture paths and a suite's `spec` field are relative to the package root. Procedure:
`docs/heldout/README.md`.

verify `--explorer` chooses how seeded (non-targeted) trials are produced: `sequence` (default; pre-generated
sequences with verbatim-retry weighting) or `model` (the domain's model commands, each choosing its action
from the observed state). Either way every trial is recorded as the executed action sequence, so shrinking,
replay and evidence are the same (ADR-0012); the manifest's `strategies.generator.explorer` is `"model"` for
the model explorer, `"guided"` for the guided explorer and absent otherwise. `guided` (ADR-0017) is
coverage-guided: it keeps trials that reach unseen spec-derived behaviour and mutates them (domain edits
from the observed state plus generic edits); the default stays `sequence` until the held-out decision
pre-registered in ADR-0017.

verify precedence: 3 > 2 (partial/blocked) > 1 > 2 (incomplete coverage) > 0. A partial run with a
violation exits 2 and still writes its findings. A violation exit code on a deliberately defective fixture
is the expected outcome, not a build failure.

Model assistance (M4, ADR-0020; `docs/model-assistance.md`): `propose` sends one bounded request to a model
provider and records the request, the raw answer and its validation under `<out>/proposals/<id>/`; it never
writes a spec. `proposal adopt` re-validates the answer and appends accepted proposals as `draft` rules to a
new spec file; `spec approve` is the human step that approves rules with a content-bound record
(`approvalRecord.ruleHash`). `verify` reports an approved rule whose content changed after approval as
`unapproved` with `approvalNote`. Defaults: `--max-input-chars 400000`, `--max-output-tokens 8000`,
`--max-cost-usd 0`, `--timeout-ms 120000`. Providers: `mock:<file>` (no egress, no cost) and
`anthropic:<model>[@<effort>]` (ADR-0028: network, billed, needs `--max-cost-usd` and `--egress-approved-by`).

Scenarios (M4, ADR-0022): `propose --kind scenarios` asks for action sequences instead of draft rules
(`--doc` optional). `proposal adopt --out-scenarios` writes accepted ones to a new `banrye.scenarios/v1` pack,
optionally appending to `--into <pack>`. `verify --scenarios <pack>` runs a pack's scenarios after the domain's
targeted scenarios; the manifest records the pack. Scenarios carry no expectations; oracles judge every step.

Rule-to-operation map (M4, ADR-0025): `history --spec --target` lists under each rule's current evidence the
action kinds that exercised it (`via cancelEarn 14 (POST /cancel-earn)`; the route is shown for container targets)
and the targeted scenarios whose trials exercised it.

Explanations (M4, ADR-0023): `explain` asks a model to explain a stored finding and writes
`<out>/explanations/<id>/{request.json,response.txt,explanation.json}`. Claims must cite recorded step values and
are checked; hypotheses stay unverified; the oracle's verdict is printed as the authority. A finding that does not
match its run manifest is refused. Exit codes as for `propose`: 0 answer parsed, 1 provider error or unusable
answer, 3 configuration error (including the gates).

Verification memory (M4, ADR-0021): `history` lists the runs under `<out>/runs` newest first. Each run is
`current`, `stale` or `unverifiable`, compared with the engine code, target content (adapter included), spec,
domain contract and lockfile as they are now. With `--spec <path> --target <ref>` it maps every rule of that
spec to its latest current evidence on that target, with findings and their latest replay. A rule's evidence
stays current when other rules of the spec change. Nothing is written; old evidence is never edited.

## Targets
`fixture:rewards` (correct) and 13 seeded defects `fixture:rewards:<variant>` listed in
`benchmarks/suites/public.json` (4 from M1, 9 from M2); `banrye inspect` lists them. Held-out submissions
registered in `fixtures/rewards/heldout/index.ts` appear as `fixture:rewards:heldout-<name>` (none yet).
Paths, URLs, packages and repositories are rejected before anything is created or executed.

Container targets (M3, ADR-0015): `container:<path to a banrye.target/v1 manifest>` (relative to the current
directory; recorded relative to the package root). They run only in the isolated runner (docker; target
container without network, non-root, read-only root filesystem, no capabilities, resource limits) and only
after `banrye target approve` recorded an approval bound to the manifest + build-context hash. `inspect`
shows their metadata without building or running anything. If the docker daemon is unreachable, `verify`
exits 3 before creating a run directory; there is no in-process fallback. Writing manifests and the
adapter protocol: `docs/target-protocol.md`.

target approve: exit 0 when the approval record was written; 3 when the manifest is invalid, `--by` is
missing, or an approval already exists without `--supersede` (the old record is never overwritten).

## Korean report and local UI (M5, ADR-0026)
`report --run <dir>` prints the run's report for people, in Korean by default (`--lang en` for the English
summary). The evidence integrity check comes first. Every status keeps its machine name next to the Korean label,
and the "not a proof" statement is always present. `report.json` stays authoritative.

`ui` serves a local page on `127.0.0.1` (a random port unless `--port`). It prints an address of the form
`http://127.0.0.1:<port>/#token=<session token>`. Open it in a browser on the same machine. The token is the
session key: do not share the address. From the page you can select a target and spec, read the plan (which rules
would be judged, the targeted scenarios, the seeded trial count), run one verification at a time and cancel it,
and inspect findings and replay them. You can also download the Korean or English report, and see rule evidence
and compare two runs. Runs are written to `--out` (default `.banrye`) exactly as `verify` writes them.

## Leftover containers (ADR-0027)
`cleanup` removes containers that BANRYE started and that no engine process will remove any more, for example
after a `kill -9`. Only containers labelled `banrye.managed` and named `banrye-…` are considered. A container
whose owner process is still alive (or whose owner label is not recognised) is kept unless `--include-live` is
given. `--dry-run` lists what would be removed. With a remote `DOCKER_HOST`, local process checks say nothing
about the remote engine: use `--dry-run` first.

