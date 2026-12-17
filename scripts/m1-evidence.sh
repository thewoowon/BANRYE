#!/usr/bin/env bash
# Runs the M1 acceptance command flow and records every command, its exit status and output.
# Usage: bash scripts/m1-evidence.sh [transcript-path]
# Runs the full self-mutation campaign (about 50 minutes) and, by default, rewrites docs/evidence/self-mutation.json.
set -u
cd "$(dirname "$0")/.."
OUT="${1:-docs/evidence/m1-cli-transcript.md}"
SPEC=fixtures/rewards/spec.json
: > "$OUT"
log() { printf '%s\n' "$*" >> "$OUT"; }
run() {
  local expected="$1"; shift
  log "### \`$*\`"; log '```'
  "$@" >> "$OUT" 2>&1
  local code=$?
  log '```'
  log "exit status: **$code** (expected $expected)"; log ''
  printf '%-4s %-4s %s\n' "$code" "$expected" "$*" >&2
  LAST_EXIT=$code
}
log "# M1 CLI evidence transcript"; log ""; log "Generated: $(date -u +%Y-%m-%dT%H:%M:%SZ) by scripts/m1-evidence.sh"; log ""
run 0 node --version
run 0 pnpm --version
run 0 pnpm install --frozen-lockfile
run 0 pnpm typecheck
run 0 pnpm build
run 0 pnpm test
run 0 pnpm -s banrye inspect --target fixture:rewards
run 0 pnpm -s banrye verify --target fixture:rewards --spec $SPEC --seed 42 --trials 100 --steps 20 --timeout-ms 30000
for s in 1 1337; do run 0 pnpm -s banrye verify --target fixture:rewards --spec $SPEC --seed $s --trials 100 --steps 20 --timeout-ms 30000; done
run 1 pnpm -s banrye verify --target fixture:rewards:duplicate-credit --spec $SPEC --seed 42
DUP_RUN=$(ls -td .banrye/runs/run-* | head -1)
for v in repeat-consumption insufficient-debit rejected-mutation; do run 1 pnpm -s banrye verify --target fixture:rewards:$v --spec $SPEC --seed 42; done
for v in duplicate-credit repeat-consumption insufficient-debit rejected-mutation; do run 1 pnpm -s banrye verify --target fixture:rewards:$v --spec $SPEC --seed 42 --strategy seeded; done
run 2 pnpm -s banrye verify --target fixture:rewards --spec $SPEC --seed 42 --trials 1
run 3 pnpm -s banrye verify --target ../some-repo --spec $SPEC
run 3 pnpm -s banrye verify --target fixture:rewards --spec $SPEC --trials -1
run 1 pnpm -s banrye replay --finding "$DUP_RUN/findings/F01-INV-002.json"
run 1 pnpm -s banrye replay --finding "$DUP_RUN/findings/F01-INV-002.json" --trace original
run 0 pnpm -s banrye audit --run "$DUP_RUN"
log "### finding excerpt: $DUP_RUN/findings/F01-INV-002.json"; log '```json'
node -e '
const f = require(process.argv[1]);
console.log(JSON.stringify({ findingId: f.findingId, rule: f.rule.id, origin: f.origin, originalActions: f.original.actions,
  minimizedActions: f.minimized.actions, expected: f.minimized.verdict.expected, actual: { committedEffectsForRequest: f.minimized.verdict.actual.committedEffectsForRequest, balance: f.minimized.verdict.actual.balance, newLedgerEntries: f.minimized.verdict.actual.newLedgerEntries },
  message: f.minimized.verdict.message, shrink: { status: f.shrink.status, attempts: f.shrink.attempts, originalLength: f.shrink.originalLength, minimizedLength: f.shrink.minimizedLength }, replay: f.replay }, null, 2));
' "$PWD/$DUP_RUN/findings/F01-INV-002.json" >> "$OUT"
log '```'
# The campaign result goes to the committed evidence unless BANRYE_SELF_MUTATION_JSON names another file;
# BANRYE_SELF_MUTATION_ONLY limits it to listed mutants (scripts/release-check.sh uses both for a quick check).
MUTATION_JSON="${BANRYE_SELF_MUTATION_JSON:-docs/evidence/self-mutation.json}"
if [ -n "${BANRYE_SELF_MUTATION_ONLY:-}" ]; then
  run 0 node scripts/self-mutation.mjs --json "$MUTATION_JSON" --only "$BANRYE_SELF_MUTATION_ONLY"
else
  run 0 node scripts/self-mutation.mjs --json "$MUTATION_JSON"
fi
