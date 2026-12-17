#!/usr/bin/env bash
# Runs the M4 slice-4 command flow (ADR-0023: a finding from the example scenario pack -> explain, with a
# well-formed, an unusable and an oversized request, and a tampered finding) and records every command, its
# exit status and output. The package root is written as <root>.
# Usage: bash scripts/m4-explain-evidence.sh [transcript-path]   (run `pnpm build` first)
set -u
cd "$(dirname "$0")/.."
ROOT="$(pwd)"
OUT="${1:-docs/evidence/m4-explain-transcript.md}"
WORK=".banrye/m4-explain-$(date -u +%Y%m%dT%H%M%SZ)"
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
log "# M4 slice 4 evidence transcript (ADR-0023)"; log ""
log "Generated: $(date -u +%Y-%m-%dT%H:%M:%SZ) by scripts/m4-explain-evidence.sh, in a fresh output root \`$WORK\`. Mock provider only: \`$EX/mock-explanation.json\` was written by hand by the engine's author after reading this finding; two claims and one hypothesis are deliberately wrong."; log ""
log "## 1. A finding to explain (scenario pack from ADR-0022)"; log ""
run 0 "${B[@]}" propose --kind scenarios --spec $SPEC --provider mock:$EX/mock-scenarios.json --out "$WORK"
P="$(ls -td "$WORK"/proposals/proposal-* | head -1)"
run 0 "${B[@]}" proposal adopt --proposal "$P" --spec $SPEC --out-scenarios "$WORK/pack.json"
run 1 "${B[@]}" verify --target $HELD --spec $SPEC --seed 1 --scenarios "$WORK/pack.json" --out "$WORK"
RUN="$(ls -td "$WORK"/runs/run-* | head -1)"
F="$RUN/findings/F01-INV-007.json"
log "## 2. Explanations"; log ""
run 0 "${B[@]}" explain --finding "$F" --provider mock:$EX/mock-explanation.json --out "$WORK"
run 1 "${B[@]}" explain --finding "$F" --provider mock:$EX/mock-answer-not-json.json --out "$WORK"
run 3 "${B[@]}" explain --finding "$F" --provider mock:$EX/mock-explanation.json --max-input-chars 1000 --out "$WORK"
cp -R "$RUN" "$WORK/tampered-run"
node -e "const fs=require('fs');const p='$WORK/tampered-run/findings/F01-INV-007.json';const f=JSON.parse(fs.readFileSync(p,'utf8'));f.minimized.verdict.message='edited after the run';fs.writeFileSync(p,JSON.stringify(f,null,2))"
log "(\`tampered-run\`: a copy of the run with the finding's verdict message edited)"; log ""
run 3 "${B[@]}" explain --finding "$WORK/tampered-run/findings/F01-INV-007.json" --provider mock:$EX/mock-explanation.json --out "$WORK"
run 0 "${B[@]}" audit --run "$RUN"
E="$(dirname "$(grep -l '"response": "parsed"' "$WORK"/explanations/*/explanation.json | head -1)")"
log "### explanation record excerpt: \`$E/explanation.json\` (finding, verdict, request, call, usage, cost, summary)"; log '```json'
node -e "const r=JSON.parse(require('fs').readFileSync('$E/explanation.json','utf8'));const {label,finding,verdict,request,call,usage,costUsd,summary}=r;console.log(JSON.stringify({label,finding,verdict,request,call,usage,costUsd,summary},null,2))" >> "$TMP"
log '```'
sed -e "s#$ROOT#<root>#g" -e "s#$(dirname "$ROOT")#<parent>#g" "$TMP" > "$OUT"
rm -f "$TMP"
echo "transcript: $OUT" >&2
