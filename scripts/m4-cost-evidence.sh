#!/usr/bin/env bash
# Runs the M4 slice-5 command flow (ADR-0024: a model-proposed scenario pack -> benchmark with and without it,
# model cost per comparator) and records every command, its exit status and output. The package root is <root>.
# Usage: bash scripts/m4-cost-evidence.sh [transcript-path]   (run `pnpm build` first)
set -u
cd "$(dirname "$0")/.."
ROOT="$(pwd)"
OUT="${1:-docs/evidence/m4-cost-transcript.md}"
WORK=".banrye/m4-cost-$(date -u +%Y%m%dT%H%M%SZ)"
mkdir -p "$WORK"
SPEC=fixtures/rewards/spec.json
EX=examples/assist
SUITE=heldout/rewards-heldout-llm-pilot3.json
TMP="$(mktemp)"
: > "$TMP"
log() { printf '%s\n' "$*" >> "$TMP"; }
run() {
  local expected="$1"; shift
  log "### \`banrye ${*:3}\`"; log '```'
  "$@" >> "$TMP" 2>&1
  local code=$?
  log '```'
  log "exit status: **$code** (expected $expected)"; log ''
  printf '%-4s %-4s %s\n' "$code" "$expected" "$*" >&2
}
B=(node dist/src/cli/main.js)
log "# M4 slice 5 evidence transcript (ADR-0024)"; log ""
log "Generated: $(date -u +%Y-%m-%dT%H:%M:%SZ) by scripts/m4-cost-evidence.sh, in a fresh output root \`$WORK\`."; log ""
log "Read with care: the pilot #3 suite is run here **unsealed** (no \`--seal/--freeze\`, so labelled exploratory, not blind), long after its sealed run (report §21). The scenario answer \`$EX/mock-scenarios.json\` was written by hand by an author who knew the pilot #3 results, and the mock provider costs 0 USD with engine-estimated tokens. This transcript shows the cost accounting, not the value of model-proposed scenarios."; log ""
run 0 "${B[@]}" propose --kind scenarios --spec $SPEC --provider mock:$EX/mock-scenarios.json --out "$WORK"
P="$(ls -td "$WORK"/proposals/proposal-* | head -1)"
run 0 "${B[@]}" proposal adopt --proposal "$P" --spec $SPEC --out-scenarios "$WORK/pack.json"
run 0 "${B[@]}" benchmark --suite $SUITE --seeds 5 --comparators A-targeted,A-pack,C-banrye,C-pack --scenarios "$WORK/pack.json" --out "$WORK"
run 3 "${B[@]}" benchmark --suite $SUITE --seeds 1 --comparators A-pack --scenarios "$WORK/pack.json" --proposals "$WORK/nowhere" --out "$WORK"
BENCH="$(ls -td "$WORK"/benchmarks/bench-* | head -1)"
log "### report excerpt: \`$BENCH/report.md\`, Model cost"; log '```markdown'
sed -n '/^## Model cost/,/^## Verdict reliability/p' "$BENCH/report.md" | sed '$d' >> "$TMP"
log '```'
sed -e "s#$ROOT#<root>#g" -e "s#$(dirname "$ROOT")#<parent>#g" "$TMP" > "$OUT"
rm -f "$TMP"
echo "transcript: $OUT" >&2
