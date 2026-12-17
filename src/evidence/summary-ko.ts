import type { AuditResult } from './integrity.js';
import type { Finding, Manifest, Report } from './schemas.js';

/**
 * Korean report (ADR-0026). A translation of the run's evidence for people, not a new judgement: every status
 * keeps its exact meaning ("no violation observed" is never "pass"), `report.json` stays authoritative, and the
 * evidence integrity check is stated first. Not a certification and no score.
 */
export const RULE_STATUS_KO: Readonly<Record<string, string>> = {
  violation_observed: '위반 관찰됨',
  no_violation_observed: '범위 내 위반 미관찰',
  not_exercised: '검사되지 않음',
  inconclusive: '판정 불가',
  unapproved: '미승인 (판정하지 않음)',
};

export const EXECUTION_STATUS_KO: Readonly<Record<string, string>> = {
  completed: '완료',
  partial: '부분 실행',
  blocked: '차단됨',
  error: '오류',
};

export const OUTCOME_KO: Readonly<Record<string, string>> = {
  violations_observed: '위반 관찰됨',
  no_violation_observed_in_scope: '범위 내 위반 미관찰',
  incomplete: '불완전 (검사되지 않았거나 판정 불가인 규칙 있음)',
  blocked: '차단됨',
  error: '오류',
};

export const REPLAY_KO: Readonly<Record<string, string>> = {
  reproduced: '재현됨',
  not_reproduced: '재현 안 됨',
  blocked: '차단됨',
  not_attempted: '시도 안 함',
  inconclusive: '판정 불가',
};

export const NOT_PROOF_KO = '위반이 관찰되지 않았다는 것은 결함이 없다는 증명이 아닙니다. 모든 결과는 기록된 대상·명세·예산 범위 안에서만 의미가 있습니다.';

const ko = (table: Readonly<Record<string, string>>, value: string) => (table[value] ? `${table[value]} (\`${value}\`)` : `\`${value}\``);

function actionLine(a: { kind: string; input: Record<string, unknown> }): string {
  return `${a.kind}(${Object.entries(a.input)
    .map(([k, v]) => `${k}=${JSON.stringify(v)}`)
    .join(', ')})`;
}

export function renderKoreanReport(manifest: Manifest, report: Report, findings: readonly Finding[], audit: AuditResult): string {
  const L: string[] = [];
  L.push(`# BANRYE 검증 보고서 — ${report.runId}`, '');
  L.push(`> ${NOT_PROOF_KO} 이 보고서는 인증서가 아니며 점수를 매기지 않습니다. 기준 기록은 \`report.json\`입니다.`, '');
  L.push('## 증거 무결성', '');
  if (audit.ok) L.push(`실행 폴더의 증거 ${audit.checkedArtifacts}개가 매니페스트에 기록된 해시와 일치합니다.`);
  else {
    L.push(`**증거 무결성 확인 실패** — 아래 내용은 기록된 증거와 다를 수 있습니다.`);
    for (const i of audit.issues) L.push(`- \`${i.path}\`: ${i.problem}`);
  }
  L.push('', '## 대상과 조건', '');
  L.push(`- 대상: \`${manifest.target.ref}\` — ${manifest.target.description} (내용 해시 ${manifest.target.contentHash ?? '없음'})`);
  L.push(`- 명세: \`${manifest.spec.id}@${manifest.spec.version}\` (${manifest.spec.hash})`);
  L.push(`- 엔진: banrye ${manifest.engine.version} (코드 ${manifest.engine.codeHash ?? '없음'}), Node ${manifest.runtime.node}`);
  L.push(`- 예산: seed ${manifest.budget.seed}, 시행 최대 ${manifest.budget.maxTrials}, 시행당 행동 최대 ${manifest.budget.maxSteps}, 시간 ${manifest.budget.maxDurationMs} ms, 축소 시도 최대 ${manifest.budget.maxShrinkAttempts}`);
  L.push(`- 시작 ${report.timing.startedAt}, 걸린 시간 ${report.timing.durationMs} ms`);
  L.push('', '## 결과', '');
  L.push(`- 실행 상태: ${ko(EXECUTION_STATUS_KO, report.executionStatus)} — 종료 사유 \`${report.terminationReason}\``);
  L.push(`- 결과: **${ko(OUTCOME_KO, report.outcome)}**, 종료 코드 ${report.exitCode}`);
  L.push(`- 승인된 규칙 ${report.coverage.approvedRules}개 중 ${report.coverage.approvedRulesExercised}개가 검사됨. 미승인 규칙 ${report.coverage.unapprovedRules}개는 판정하지 않음.`);
  L.push(`- 시행: 표적 ${report.trials.executed.targeted} + 탐색 ${report.trials.executed.seeded} 실행 (계획 ${report.trials.planned.targeted} + ${report.trials.planned.seeded})`);
  L.push('', '## 규칙별 결과', '', '| 규칙 | 상태 | 판정된 검사 | 위반 (표적 / 탐색) | 판정 불가 |', '|---|---|---|---|---|');
  for (const r of report.rules) {
    L.push(`| ${r.ruleId} ${r.title} | ${ko(RULE_STATUS_KO, r.status)}${r.approvalNote !== undefined ? ` — ${r.approvalNote}` : ''} | ${r.exercisedChecks} | ${r.byStrategy.targeted.violated} / ${r.byStrategy.seeded.violated} | ${r.counts.inconclusive} |`);
  }
  if (findings.length > 0) L.push('', '## 발견 (반례)');
  for (const f of findings) {
    L.push('', `### ${f.findingId} — ${f.rule.id} ${f.rule.title}`, '');
    L.push(`- 판정 (오라클 \`${f.rule.oracleId}\`): ${f.minimized.verdict.message}`);
    L.push(`- 출처: ${f.origin.kind === 'targeted' ? `표적 시나리오 ${f.origin.scenarioId}` : `탐색 시행 #${f.origin.trialIndex}`}`);
    L.push(`- 축소: ${f.shrink.originalLength} → ${f.shrink.minimizedLength} 행동 (\`${f.shrink.status}\`)`);
    L.push(`- 새 세션 재실행: **${ko(REPLAY_KO, f.replay.state)}**`);
    L.push('- 축소된 반례:');
    f.minimized.actions.forEach((a, i) => L.push(`  ${i}. \`${actionLine(a)}\``));
    L.push('- 기대:', '```json', JSON.stringify(f.minimized.verdict.expected, null, 2), '```');
    L.push('- 실제:', '```json', JSON.stringify(f.minimized.verdict.actual, null, 2), '```');
  }
  if (report.errors.length > 0) {
    L.push('', '## 실행 오류 (검증 결과가 아님)', '');
    for (const e of report.errors.slice(0, 20)) L.push(`- ${e.kind} ${e.trialId ?? ''} 단계 ${e.stepIndex ?? '-'}: ${e.detail}`);
    if (report.errors.length > 20) L.push(`- … ${report.errors.length - 20}개 더 (report.json)`);
  }
  L.push('', '## 범위 (원문)', '', report.scope.statement, '');
  L.push('## 한계 (원문)', '');
  for (const l of report.scope.limitations) L.push(`- ${l}`);
  return `${L.join('\n')}\n`;
}
