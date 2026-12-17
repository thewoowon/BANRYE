#!/usr/bin/env bash
# Runs the M4 slice-6 command flow (ADR-0025: verify -> history rule map with the operations and targeted
# scenarios that exercised each rule) and records every command, its exit status and output. Root is <root>.
# Usage: bash scripts/m4-rule-map-evidence.sh [transcript-path]   (run `pnpm build` first)
set -u
cd "$(dirname "$0")/.."
ROOT="$(pwd)"
OUT="${1:-docs/evidence/m4-rule-map-transcript.md}"
WORK=".banrye/m4-rule-map-$(date -u +%Y%m%dT%H%M%SZ)"
mkdir -p "$WORK"
SPEC=fixtures/rewards/spec.json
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
log "# M4 slice 6 evidence transcript (ADR-0025)"; log ""
log "Generated: $(date -u +%Y-%m-%dT%H:%M:%SZ) by scripts/m4-rule-map-evidence.sh, in a fresh output root \`$WORK\`. In-process fixtures declare no operations, so no routes appear; container targets add \`(METHOD path)\` after each action kind."; log ""
run 0 "${B[@]}" verify --target fixture:rewards --spec $SPEC --out "$WORK"
run 1 "${B[@]}" verify --target fixture:rewards:duplicate-credit --spec $SPEC --out "$WORK"
run 0 "${B[@]}" history --out "$WORK" --spec $SPEC --target fixture:rewards
run 0 "${B[@]}" history --out "$WORK" --spec $SPEC --target fixture:rewards:duplicate-credit
sed -e "s#$ROOT#<root>#g" -e "s#$(dirname "$ROOT")#<parent>#g" "$TMP" > "$OUT"
rm -f "$TMP"
echo "transcript: $OUT" >&2
