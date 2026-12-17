#!/usr/bin/env bash
# Runs the M4 slice-3 command flow (ADR-0022: propose --kind scenarios -> adopt into a pack -> verify with and
# without the pack -> replay) and records every command, its exit status and output. The package root is <root>.
# Usage: bash scripts/m4-scenario-evidence.sh [transcript-path]   (run `pnpm build` first)
set -u
cd "$(dirname "$0")/.."
ROOT="$(pwd)"
OUT="${1:-docs/evidence/m4-scenario-transcript.md}"
WORK=".banrye/m4-scenario-$(date -u +%Y%m%dT%H%M%SZ)"
mkdir -p "$WORK"
SPEC=fixtures/rewards/spec.json
EX=examples/assist
HELD=fixture:rewards:heldout-p3-cancel-declined-retry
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
log "# M4 slice 3 evidence transcript (ADR-0022)"; log ""
log "Generated: $(date -u +%Y-%m-%dT%H:%M:%SZ) by scripts/m4-scenario-evidence.sh, in a fresh output root \`$WORK\`. Mock provider only: \`$EX/mock-scenarios.json\` was written by hand by an author who knew the held-out pilot #3 results; it shows the mechanism, not model skill."; log ""
run 0 "${B[@]}" propose --kind scenarios --spec $SPEC --provider mock:$EX/mock-scenarios.json --out "$WORK"
P="$(ls -td "$WORK"/proposals/proposal-* | head -1)"
run 3 "${B[@]}" proposal adopt --proposal "$P" --spec $SPEC --out-spec "$WORK/wrong-kind.json"
run 0 "${B[@]}" proposal adopt --proposal "$P" --spec $SPEC --out-scenarios "$WORK/pack.json"
run 0 "${B[@]}" verify --target $HELD --spec $SPEC --seed 1 --out "$WORK"
run 1 "${B[@]}" verify --target $HELD --spec $SPEC --seed 1 --scenarios "$WORK/pack.json" --out "$WORK"
RUN="$(ls -td "$WORK"/runs/run-* | head -1)"
F="$(ls "$RUN"/findings/*.json | head -1)"
run 1 "${B[@]}" replay --finding "$F" --out "$WORK"
run 0 "${B[@]}" verify --target fixture:rewards --spec $SPEC --seed 1 --scenarios "$WORK/pack.json" --out "$WORK"
log "### manifest excerpt: \`scenarioPack\` of the run with the pack"; log '```json'
node -e "const m=JSON.parse(require('fs').readFileSync('$RUN/manifest.json','utf8'));console.log(JSON.stringify(m.scenarioPack,null,2))" >> "$TMP"
log '```'
sed -e "s#$ROOT#<root>#g" -e "s#$(dirname "$ROOT")#<parent>#g" "$TMP" > "$OUT"
rm -f "$TMP"
echo "transcript: $OUT" >&2
