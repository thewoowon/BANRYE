#!/usr/bin/env bash
# Release check: re-runs everything the release evidence rests on and fails if any of it no longer holds.
#   1. toolchain and repository state (recorded, not judged — except a dirty tree, which is reported);
#   2. `pnpm check` (typecheck + build + tests);
#   3. every evidence script into a temporary transcript: each recorded status must equal its expectation, and the
#      sequence of (actual, expected) statuses must equal the committed transcript's;
#   4. self-mutation (run inside m1-evidence.sh, written to the temporary directory): a fixed sample of mutants by
#      default (minutes), the full campaign with --full-mutation (about 50 minutes); every mutant must be killed;
#   5. no BANRYE container (label banrye.managed) created during the check is left behind (ADR-0027).
# Committed transcripts and docs/evidence/self-mutation.json are never written.
# Usage: bash scripts/release-check.sh [--full-mutation]
set -u
cd "$(dirname "$0")/.."
FULL=0
[ "${1:-}" = "--full-mutation" ] && FULL=1
WORK="$(mktemp -d)"
FAILED=()
ok() { printf '  ok    %s\n' "$*"; }
bad() { printf '  FAIL  %s\n' "$*"; FAILED+=("$*"); }

echo "== repository and toolchain"
echo "  head    $(git rev-parse --short HEAD) ($(git rev-parse --abbrev-ref HEAD))"
echo "  node    $(node --version)   pnpm $(pnpm --version)"
DIRTY="$(git status --porcelain --untracked-files=no)"
if [ -n "$DIRTY" ]; then echo "  note    tracked files have uncommitted changes; this check describes the working tree, not HEAD"; fi

managed() { docker ps --all --quiet --no-trunc --filter label=banrye.managed 2>/dev/null | sort; }
DOCKER_UP=0
docker version >/dev/null 2>&1 && DOCKER_UP=1
[ "$DOCKER_UP" -eq 1 ] && managed > "$WORK/containers-before.txt"

echo "== pnpm check"
if pnpm -s check > "$WORK/check.log" 2>&1; then
  ok "$(grep -E 'Tests +[0-9]+ passed' "$WORK/check.log" | tr -s ' ' | sed 's/^ //')"
else
  bad "pnpm check (log: $WORK/check.log)"; tail -20 "$WORK/check.log"
fi

# statuses <file>: one "actual expected" pair per recorded command or request
statuses() {
  grep -oE '^(exit status|HTTP): \*\*[0-9]+\*\* \(expected [0-9]+\)|^HTTP \*\*[0-9]+\*\* \(expected [0-9]+\)' "$1" \
    | sed -E 's/.*\*\*([0-9]+)\*\* \(expected ([0-9]+)\)/\1 \2/'
}

# Sample: oracles (M01, M04), shrinker (M09), evidence store (M12), replay (M20), benchmark (M40), proposals (M120),
# explanations (M150), model cost (M160), verification memory (M167), UI security (M169), cancel delivery (M180).
SAMPLE_MUTANTS="M01,M04,M09,M12,M20,M40,M120,M150,M160,M167,M169,M180"
export BANRYE_SELF_MUTATION_JSON="$WORK/self-mutation.json"
[ "$FULL" -eq 1 ] || export BANRYE_SELF_MUTATION_ONLY="$SAMPLE_MUTANTS"

echo "== evidence scripts (fresh transcripts in $WORK)"
for script in scripts/m1-evidence.sh scripts/m4-*-evidence.sh scripts/m5-*-evidence.sh; do
  committed="$(sed -n 's/^OUT="\${1:-\(.*\)}"$/\1/p' "$script")"
  fresh="$WORK/$(basename "$committed")"
  if ! bash "$script" "$fresh" > "$WORK/$(basename "$script").log" 2>&1; then
    bad "$script exited non-zero (log: $WORK/$(basename "$script").log)"; continue
  fi
  pairs="$(statuses "$fresh")"
  total="$(printf '%s\n' "$pairs" | grep -c .)"
  mismatched="$(printf '%s\n' "$pairs" | awk '$1 != $2' | grep -c .)"
  if [ "$total" -eq 0 ]; then bad "$script: no recorded statuses"; continue; fi
  if [ "$mismatched" -ne 0 ]; then bad "$script: $mismatched of $total statuses differ from their expectation"; continue; fi
  if [ "$pairs" != "$(statuses "$committed")" ]; then bad "$script: statuses differ from committed $committed"; continue; fi
  ok "$script: $total statuses as expected and as committed"
done

if [ "$FULL" -eq 1 ]; then echo "== self-mutation: full campaign"; else echo "== self-mutation: sample $SAMPLE_MUTANTS (full campaign: --full-mutation)"; fi
if [ -f "$WORK/self-mutation.json" ]; then
  summary="$(node -e 'const r = require(process.argv[1]).results; const k = r.filter((x) => x.status === "killed").length;
    console.log(`${k} / ${r.length} killed`, r.filter((x) => x.status !== "killed").map((x) => `${x.id}:${x.status}`).join(" "))' "$WORK/self-mutation.json")"
  if [[ "$summary" =~ ^([0-9]+)\ /\ ([0-9]+)\ killed\ *$ ]] && [ "${BASH_REMATCH[1]}" = "${BASH_REMATCH[2]}" ] && [ "${BASH_REMATCH[2]}" -gt 0 ]; then ok "$summary"; else bad "self-mutation: $summary"; fi
else
  bad "self-mutation: no result file (m1-evidence.sh did not run it)"
fi

echo "== containers left behind"
if [ "$DOCKER_UP" -eq 1 ]; then
  managed > "$WORK/containers-after.txt"
  left="$(comm -13 "$WORK/containers-before.txt" "$WORK/containers-after.txt" | grep -c .)"
  if [ "$left" -eq 0 ]; then ok "no BANRYE container created during this check remains"; else bad "$left BANRYE container(s) created during this check remain (see banrye cleanup --dry-run)"; fi
else
  echo "  note    docker unavailable: container tests were skipped and leftovers not checked"
fi

echo
if [ "${#FAILED[@]}" -eq 0 ]; then
  echo "release check: all checks passed. This shows the recorded evidence still reproduces; it is not a proof of correctness."
  exit 0
fi
echo "release check: ${#FAILED[@]} check(s) failed:"
printf '  - %s\n' "${FAILED[@]}"
exit 1
