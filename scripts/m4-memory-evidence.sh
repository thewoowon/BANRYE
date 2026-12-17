#!/usr/bin/env bash
# Runs the M4 slice-2 command flow (ADR-0021: verify -> replay -> history, rule-to-evidence map, a changed rule)
# and records every command, its exit status and output. The package root is written as <root>.
# Usage: bash scripts/m4-memory-evidence.sh [transcript-path]   (run `pnpm build` first)
set -u
cd "$(dirname "$0")/.."
ROOT="$(pwd)"
OUT="${1:-docs/evidence/m4-memory-transcript.md}"
WORK=".banrye/m4-memory-$(date -u +%Y%m%dT%H%M%SZ)"
mkdir -p "$WORK"
SPEC=fixtures/points-ledger/spec.json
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
log "# M4 slice 2 evidence transcript (ADR-0021)"; log ""
log "Generated: $(date -u +%Y-%m-%dT%H:%M:%SZ) by scripts/m4-memory-evidence.sh, in a fresh output root \`$WORK\`."; log ""
run 0 "${B[@]}" verify --target fixture:points-ledger --spec $SPEC --trials 60 --out "$WORK"
run 1 "${B[@]}" verify --target fixture:points-ledger:stale-balance --spec $SPEC --trials 60 --out "$WORK"
RUN="$(ls -td "$WORK"/runs/run-* | head -1)"
run 1 "${B[@]}" replay --finding "$RUN/findings/F01-PL-003.json" --out "$WORK"
run 0 "${B[@]}" history --out "$WORK"
run 0 "${B[@]}" history --out "$WORK" --spec $SPEC --target fixture:points-ledger:stale-balance
node -e "const fs=require('fs');const s=JSON.parse(fs.readFileSync('$SPEC','utf8'));s.rules.find(r=>r.id==='PL-008').params.limit=5;fs.writeFileSync('$WORK/spec-pl008-limit5.json',JSON.stringify(s,null,2))"
log "(\`spec-pl008-limit5.json\`: the same spec with PL-008's \`limit\` changed from 10 to 5)"; log ""
run 0 "${B[@]}" history --out "$WORK" --spec "$WORK/spec-pl008-limit5.json" --target fixture:points-ledger:stale-balance
run 3 "${B[@]}" history --out "$WORK" --spec $SPEC
sed -e "s#$ROOT#<root>#g" "$TMP" > "$OUT"
rm -f "$TMP"
echo "transcript: $OUT" >&2
