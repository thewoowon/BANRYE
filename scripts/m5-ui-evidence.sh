#!/usr/bin/env bash
# Runs the M5 slice-1 flow (ADR-0026) against the built CLI: `banrye ui` on 127.0.0.1, the refusals of its
# security checks, plan -> run -> evidence -> Korean report over HTTP, `banrye report`, and Ctrl+C.
# Every request, its HTTP status and (abridged) body are recorded. The session token is redacted.
# Usage: bash scripts/m5-ui-evidence.sh [transcript-path]   (run `pnpm build` first; needs curl)
set -u
cd "$(dirname "$0")/.."
ROOT="$(pwd)"
OUT="${1:-docs/evidence/m5-ui-transcript.md}"
WORK=".banrye/m5-ui-$(date -u +%Y%m%dT%H%M%SZ)"
mkdir -p "$WORK"
TMP="$(mktemp)"; UILOG="$(mktemp)"
: > "$TMP"
log() { printf '%s\n' "$*" >> "$TMP"; }

node dist/src/cli/main.js ui --out "$WORK" > "$UILOG" 2>&1 &
UI_PID=$!
for _ in $(seq 1 100); do grep -q '#token=' "$UILOG" && break; sleep 0.1; done
URL="$(grep -o 'http://127.0.0.1:[0-9]*/#token=[0-9a-f]*' "$UILOG")"
BASE="${URL%%/#token=*}"
TOKEN="${URL##*#token=}"
PORT="${BASE##*:}"

# req <expected-status> <label> <curl args...>; prints the status and the first lines of the body
req() {
  local expected="$1" label="$2"; shift 2
  local body; body="$(mktemp)"
  local status; status="$(curl -s -o "$body" -w '%{http_code}' "$@")"
  log "### $label"; log '```'; head -c 1500 "$body" >> "$TMP"; log ''; log '```'
  log "HTTP **$status** (expected $expected)"; log ''
  printf '%-4s %-4s %s\n' "$status" "$expected" "$label" >&2
  cat "$body" > "$WORK/last.json"; rm -f "$body"
}
H=(-H "X-Banrye-Token: $TOKEN")
J=(-H 'Content-Type: application/json')

log "# M5 slice 1 evidence transcript (ADR-0026)"; log ""
log "Generated: $(date -u +%Y-%m-%dT%H:%M:%SZ) by scripts/m5-ui-evidence.sh. \`banrye ui --out $WORK\` printed:"; log ''
log '```'; sed "s/#token=[0-9a-f]*/#token=<redacted>/" "$UILOG" >> "$TMP"; log '```'; log ''

log "## Security checks"; log ''
req 401 "GET /api/status without the session token" "$BASE/api/status"
req 403 "GET /api/status with a foreign Host header (DNS rebinding)" "${H[@]}" -H "Host: evil.example:$PORT" "$BASE/api/status"
req 403 "POST /api/plan from a foreign Origin" "${H[@]}" "${J[@]}" -H 'Origin: https://evil.example' -d '{}' "$BASE/api/plan"
req 415 "POST /api/plan as text/plain" "${H[@]}" -H 'Content-Type: text/plain' -d '{}' "$BASE/api/plan"
req 400 "POST /api/plan with a spec outside the package" "${H[@]}" "${J[@]}" -d '{"target":"fixture:rewards","spec":"../../etc/passwd"}' "$BASE/api/plan"
log "### Response headers of the page"; log '```'
curl -s -D - -o /dev/null "$BASE/" | grep -iE '^(content-security-policy|x-content-type-options|referrer-policy|x-frame-options):' | tr -d '\r' >> "$TMP"
log '```'; log ''

log "## Plan, run, evidence"; log ''
RUN='{"target":"fixture:rewards:duplicate-credit","spec":"fixtures/rewards/spec.json","strategy":"all","budget":{"seed":42,"maxTrials":100}}'
req 200 "POST /api/plan (nothing runs)" "${H[@]}" "${J[@]}" -d "$RUN" "$BASE/api/plan"
req 202 "POST /api/jobs (start)" "${H[@]}" "${J[@]}" -d "$RUN" "$BASE/api/jobs"
for _ in $(seq 1 300); do
  curl -s "${H[@]}" "$BASE/api/jobs/current" > "$WORK/job.json"
  grep -q '"status":"running"' "$WORK/job.json" || break
  sleep 0.1
done
log "### GET /api/jobs/current (after it finished)"; log '```'; head -c 1500 "$WORK/job.json" >> "$TMP"; log ''; log '```'; log ''
RUN_ID="$(grep -o '"runId":"run-[^"]*"' "$WORK/job.json" | head -1 | cut -d'"' -f4)"
req 200 "GET /api/runs/$RUN_ID (audit, report, findings)" "${H[@]}" "$BASE/api/runs/$RUN_ID"
FID="$(grep -o '"findingId":"F[^"]*"' "$WORK/last.json" | head -1 | cut -d'"' -f4)"
req 200 "POST /api/runs/$RUN_ID/findings/$FID/replay" "${H[@]}" "${J[@]}" -d '{}' "$BASE/api/runs/$RUN_ID/findings/$FID/replay"
req 200 "GET /api/runs/$RUN_ID/report?lang=ko (download)" "${H[@]}" "$BASE/api/runs/$RUN_ID/report?lang=ko"

log "## CLI"; log ''
log "### \`banrye report --run $WORK/runs/$RUN_ID\`"; log '```'
node dist/src/cli/main.js report --run "$WORK/runs/$RUN_ID" >> "$TMP" 2>&1
CODE=$?
log '```'; log "exit status: **$CODE** (expected 0)"; log ''
printf '%-4s %-4s %s\n' "$CODE" 0 "report --run" >&2

kill -INT "$UI_PID"; wait "$UI_PID"; CODE=$?
log "### Ctrl+C (SIGINT) to \`banrye ui\`"; log ''; log "exit status: **$CODE** (expected 0)"; log ''
printf '%-4s %-4s %s\n' "$CODE" 0 "ui stopped by SIGINT" >&2

sed -e "s#$TOKEN#<redacted>#g" -e "s#$ROOT#<root>#g" -e "s#$(dirname "$ROOT")#<parent>#g" -e "s#127.0.0.1:$PORT#127.0.0.1:<port>#g" "$TMP" > "$OUT"
rm -f "$TMP" "$UILOG"
echo "transcript: $OUT" >&2
