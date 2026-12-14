# Held-out defect submission kit

Written for: an **independent defect author** (someone who did not write BANRYE's scenarios, generator or
oracles) and the **evaluator** (the repository owner) who runs the sealed evaluation once.

Why: every BANRYE result so far is on a public suite written by the engine's own author
(`docs/benchmark-protocol.md`). Only defects written without access to the engine's search material, sealed
before the engine sees them, can support any claim about defects BANRYE was not tuned on.

---

## 1. Roles and order of events

| # | who | step | command / artifact |
|---|---|---|---|
| 1 | evaluator | Freeze the engine **before** the submission is shared with anyone who works on the engine | `banrye heldout freeze --spec fixtures/rewards/spec.json --out heldout/freeze.json` — commit it |
| 2 | author | Write defects + suite file from the allowed materials only (§2) | files under `fixtures/rewards/heldout/` and `heldout/<suite>.json` |
| 3 | author | Lint and seal | `banrye heldout seal --suite heldout/<suite>.json --out heldout/<suite>.seal.json` |
| 4 | author | **Publish `sealHash`** to the evaluator through a channel the engine developer cannot edit (e-mail, signed message, issue comment) — before step 6 | — |
| 5 | evaluator | Human safety review of the variant code (§4) | — |
| 6 | evaluator | Verify and run **once** | `banrye heldout verify ...` then `banrye benchmark --suite heldout/<suite>.json --seal ... --freeze ... --seeds 20` |
| 7 | evaluator | Publish manifest, results and report unedited, including misses and invalid witnesses | `.banrye/benchmarks/<id>/` |

After step 7 the engine may change; any further run on the same seal is labelled
`held-out, sealed, re-run #N (post-hoc)` automatically. The count comes from earlier manifests with the same
seal hash in the output directory, so always use the same `--out` and publish every run.

Paths given on the command line are relative to the current directory; paths inside the suite (`spec`) and
the registry (`file`) are relative to the repository root. Rehearse the whole procedure on public targets
with `--allow-public` (labelled `held-out procedure dry run, not blind`). A suite whose author is not
independent of the engine author (for example an LLM of the same family, ADR-0013) sets
`authorship.independent: false` and is sealed, verified and run with `--allow-non-independent`; results are
labelled `held-out, sealed, non-independent author, …` and cannot support a superiority claim.

What the tooling checks: the seal (every byte of the suite, the held-out index and each variant), that the
engine code, spec and frozen fixture files equal the freeze, the safety lint, and that all defects are
held-out targets with an author attesting independence. What it **cannot** check: that the freeze happened
before the engine developer saw the submission, and that the author only read the allowed materials. Those
rest on the order of events above and on the author's attestation.

## 2. For the author: what you may and may not read

Allowed (the specification side):
- `docs/rewards-domain.md` — the synthetic policy and the state projection
- `fixtures/rewards/spec.json` — the approved rules INV-001 … INV-008
- `fixtures/rewards/service.ts` — the correct implementation your variants extend, and its protected hooks
- this kit (`docs/heldout/`)

Not allowed before your seal is published (the engine's search material and past results):
- `src/` (in particular `src/domains/rewards/scenarios.ts`, `generators.ts`, `model-commands.ts`, `oracles.ts`)
- `fixtures/rewards/variants/` and `benchmarks/suites/public.json` (the public defects)
- `docs/evidence/`, `IMPLEMENTATION_REPORT.md`, `docs/benchmark-protocol.md` results sections

List exactly what you read in `authorship.materialsRead`.

## 3. Writing a defect

One file per defect: `fixtures/rewards/heldout/variants/<name>.ts` (`<name>`: lowercase, digits, dashes).
Start from `docs/heldout/variant-template.ts.txt`. Rules (enforced by the lint, then by human review):
- import only from `'../../service.js'`; extend `RewardsService`; override methods or hooks
- deterministic: no `Math.random`, `Date`, timers, I/O, network, `process`, globals, dynamic code
- no unbounded loops (in-process code cannot be pre-empted by a timeout)
- one semantic defect per file, reachable through the public actions (earn, redeem, cancelEarn, query)
- avoid trivial always-crash defects; a thrown exception is recorded as a target error, not a detection

Register every defect in `fixtures/rewards/heldout/index.ts`:

```ts
import { MyDefectService } from './variants/my-defect.js';
export const HELDOUT_VARIANTS: Readonly<Record<string, HeldoutVariant>> = {
  'my-defect': { service: MyDefectService, file: 'fixtures/rewards/heldout/variants/my-defect.ts', description: 'short neutral description' },
};
```

The target becomes `fixture:rewards:heldout-my-defect`. Keep descriptions neutral — they appear in reports;
do not reveal the expected rule there.

Describe each defect in the suite file (`docs/heldout/suite-template.json`): `defectClass`, `primaryRule`,
`expectedRules` (every rule the defect may violate), and a `witness` — a concrete action sequence that
violates the primary rule on your variant and nothing on the correct service. The benchmark re-judges every
witness with the engine's oracles; an invalid witness is reported as a validity problem, not silently dropped.

Check locally before sealing (this does not reveal engine results):

```bash
pnpm build
pnpm banrye inspect --target fixture:rewards:heldout-my-defect
pnpm banrye heldout seal --suite heldout/<suite>.json --out heldout/<suite>.seal.json
```

`seal` refuses (exit 1, nothing written) when the lint finds anything or a defect is not a held-out target.
Do **not** run `verify` or `benchmark` yourself — running the engine on your own defects before sealing is
exactly what the held-out protocol forbids for the engine side, and doing it on your side would let you
tune defects to the engine.

## 4. For the evaluator: human safety review checklist

The lint is not a sandbox. Before step 6, read every submitted file and confirm:
- [ ] only `'../../service.js'` is imported; no code outside `fixtures/rewards/heldout/` changed (`git diff --stat`)
- [ ] no filesystem, network, process, environment, timer, randomness or global access, also not obfuscated
- [ ] no unbounded or very long loops / recursion; no large allocations
- [ ] `HELDOUT_VARIANTS` names and files match the suite targets
- [ ] the seal hash you received out-of-band equals the one in the seal file

## 5. Interpreting a held-out run

A sealed first run supports statements like "on this independently written sealed suite, comparator X
detected k of n cells". It still does not establish behaviour on real systems, concurrency, or other domains.
