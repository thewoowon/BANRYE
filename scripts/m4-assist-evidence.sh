#!/usr/bin/env bash
# Runs the M4 slice-1 command flow (ADR-0020: propose -> adopt -> approve -> verify, hostile cases) and records
# every command, its exit status and output. The package root is written as <root> in the transcript.
# Usage: bash scripts/m4-assist-evidence.sh [transcript-path]   (run `pnpm build` first)
set -u
cd "$(dirname "$0")/.."
ROOT="$(pwd)"
OUT="${1:-docs/evidence/m4-assist-transcript.md}"
WORK=".banrye/m4-evidence-$(date -u +%Y%m%dT%H%M%SZ)"
mkdir -p "$WORK"
EX=examples/assist
B="node dist/src/cli/main.js"
TMP="$(mktemp)"
: > "$TMP"
log() { printf '%s\n' "$*" >> "$TMP"; }
run() {
  local expected="$1"; shift
  log "### \`$*\`"; log '```'
  "$@" >> "$TMP" 2>&1
  local code=$?
  log '```'
  log "exit status: **$code** (expected $expected)"; log ''
  printf '%-4s %-4s %s\n' "$code" "$expected" "$*" >&2
}
latest() { ls -td "$WORK"/proposals/proposal-* | head -1; }
log "# M4 slice 1 evidence transcript (ADR-0020)"; log ""
log "Generated: $(date -u +%Y-%m-%dT%H:%M:%SZ) by scripts/m4-assist-evidence.sh. Mock provider only: the answers are hand-written files in \`$EX/\`, not output of a real model."; log ""
log "## 1. Well-formed answer: propose, adopt, approve, verify"; log ""
run 0 $B propose --spec $EX/base.spec.json --doc $EX/points-policy.md --doc $EX/vendor-notes.md --provider mock:$EX/mock-answer.json --out "$WORK"
P1="$(latest)"
run 0 $B proposal adopt --proposal "$P1" --spec $EX/base.spec.json --out-spec "$WORK/drafted.json"
run 0 $B verify --target fixture:points-ledger:stale-balance --spec "$WORK/drafted.json" --trials 60 --out "$WORK"
run 0 $B spec approve --spec "$WORK/drafted.json" --rules PL-P01,PL-P02,PL-P03,PL-P04 --by "Example approver" --scope "synthetic points-ledger fixture only" --out-spec "$WORK/approved.json"
run 0 $B verify --target fixture:points-ledger --spec "$WORK/approved.json" --trials 100 --out "$WORK"
run 1 $B verify --target fixture:points-ledger:stale-balance --spec "$WORK/approved.json" --trials 60 --out "$WORK"
RUN="$(ls -td "$WORK"/runs/run-* | head -1)"
run 1 $B replay --finding "$RUN/findings/F01-PL-P01.json" --out "$WORK"
log "## 2. Approved rule edited after approval"; log ""
node -e "const fs=require('fs');const s=JSON.parse(fs.readFileSync('$WORK/approved.json','utf8'));s.rules.find(r=>r.id==='PL-P01').oracleId='points-ledger.rejection-no-effect@1';fs.writeFileSync('$WORK/edited.json',JSON.stringify(s,null,2))"
log "(PL-P01's oracle changed to \`points-ledger.rejection-no-effect@1\` in \`edited.json\`, approval record kept)"; log ""
run 2 $B verify --target fixture:points-ledger:stale-balance --spec "$WORK/edited.json" --trials 60 --out "$WORK"
log "## 3. Hostile and unusable answers, gates"; log ""
run 0 $B propose --spec $EX/base.spec.json --doc $EX/points-policy.md --doc $EX/vendor-notes.md --provider mock:$EX/mock-answer-compromised.json --out "$WORK"
P2="$(latest)"
run 3 $B proposal adopt --proposal "$P2" --spec $EX/base.spec.json --out-spec "$WORK/c1.json" --rules PL-001
run 0 $B proposal adopt --proposal "$P2" --spec $EX/base.spec.json --out-spec "$WORK/c2.json"
run 1 $B propose --spec $EX/base.spec.json --doc $EX/points-policy.md --provider mock:$EX/mock-answer-not-json.json --out "$WORK"
run 3 $B propose --spec $EX/base.spec.json --doc $EX/points-policy.md --provider mock:$EX/mock-answer.json --max-input-chars 1000 --out "$WORK"
run 3 $B propose --spec $EX/base.spec.json --doc $EX/points-policy.md --provider anthropic:any-model --out "$WORK"
run 3 $B spec approve --spec "$WORK/drafted.json" --rules PL-P01 --scope x --out-spec "$WORK/x.json"
log "### proposal record excerpt: \`$P1/proposal.json\` (provider, documents, request, call, usage, cost, summary)"; log '```json'
node -e "const r=JSON.parse(require('fs').readFileSync('$P1/proposal.json','utf8'));const {provider,documents,request,call,usage,costUsd,summary}=r;console.log(JSON.stringify({provider,documents,request,call,usage,costUsd,summary},null,2))" >> "$TMP"
log '```'
sed -e "s#$ROOT#<root>#g" -e "s#$(dirname "$ROOT")#<parent>#g" "$TMP" > "$OUT"
rm -f "$TMP"
echo "transcript: $OUT" >&2
