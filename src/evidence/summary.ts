import type { Finding, Manifest, Report } from './schemas.js';

const STATUS_LABEL: Record<string, string> = {
  violation_observed: 'VIOLATION OBSERVED',
  no_violation_observed: 'no violation observed (bounded)',
  not_exercised: 'NOT EXERCISED',
  inconclusive: 'INCONCLUSIVE',
  unapproved: 'unapproved (not evaluated)',
};

function actionLine(a: { kind: string; input: Record<string, unknown> }): string {
  return `${a.kind}(${Object.entries(a.input)
    .map(([k, v]) => `${k}=${JSON.stringify(v)}`)
    .join(', ')})`;
}

/** Human-readable summary. Informational only; report.json is authoritative. Not a certification. */
export function renderSummary(manifest: Manifest, report: Report, findings: readonly Finding[]): string {
  const lines: string[] = [];
  lines.push(`# BANRYE verification summary — ${report.runId}`, '');
  lines.push(`> Trust is earned, not assumed. This summary is not a certification; \`report.json\` is authoritative.`, '');
  lines.push(`- Target: \`${manifest.target.ref}\` (${manifest.target.description}) content ${manifest.target.contentHash ?? 'unavailable'}`);
  lines.push(`- Spec: \`${manifest.spec.id}@${manifest.spec.version}\` ${manifest.spec.hash}`);
  lines.push(`- Engine: banrye ${manifest.engine.version} (code ${manifest.engine.codeHash ?? 'unavailable'} from ${manifest.engine.codeRoot}), Node ${manifest.runtime.node} (${manifest.runtime.platform}/${manifest.runtime.arch})`);
  lines.push(
    `- Budget: seed ${manifest.budget.seed}, maxTrials ${manifest.budget.maxTrials}, maxSteps ${manifest.budget.maxSteps}, maxDurationMs ${manifest.budget.maxDurationMs}, maxShrinkAttempts ${manifest.budget.maxShrinkAttempts}`,
  );
  lines.push(`- Execution status: **${report.executionStatus}** (${report.terminationReason}); outcome **${report.outcome}**; exit code ${report.exitCode}`);
  lines.push('', `## Scope`, '', report.scope.statement, '');
  lines.push('## Rules', '', '| Rule | Status | Exercised checks | Violations (targeted / seeded) | Inconclusive | Trials exercising |', '|---|---|---|---|---|---|');
  for (const r of report.rules) {
    lines.push(
      `| ${r.ruleId} ${r.title} | ${STATUS_LABEL[r.status] ?? r.status}${r.approvalNote !== undefined ? ` — ${r.approvalNote}` : ''} | ${r.exercisedChecks} | ${r.byStrategy.targeted.violated} / ${r.byStrategy.seeded.violated} | ${r.counts.inconclusive} | ${r.trialsExercising} |`,
    );
  }
  lines.push('', `Approved rules exercised: ${report.coverage.approvedRulesExercised} / ${report.coverage.approvedRules}. Unapproved rules: ${report.coverage.unapprovedRules}.`);
  lines.push('', '## Trials', '');
  lines.push(`Planned: ${report.trials.planned.targeted} targeted + ${report.trials.planned.seeded} seeded. Executed: ${report.trials.executed.targeted} + ${report.trials.executed.seeded}.`);
  lines.push(`By status: ${Object.entries(report.trials.byStatus).map(([k, v]) => `${k}=${v}`).join(', ') || 'none'}.`);
  for (const s of report.trials.skipped) lines.push(`- skipped ${s.count}${s.scenarioId ? ` (${s.scenarioId})` : ''}: ${s.reason}`);
  if (findings.length > 0) lines.push('', '## Findings');
  for (const f of findings) {
    lines.push('', `### ${f.findingId} — ${f.rule.id} ${f.rule.title}`, '');
    lines.push(`- Origin: ${f.origin.kind === 'targeted' ? `targeted scenario ${f.origin.scenarioId}` : `seeded trial #${f.origin.trialIndex} (fast-check ${f.origin.generator.version}, seed ${f.origin.generator.seed})`}; trials violating this rule: ${f.occurrences}`);
    lines.push(`- Message: ${f.minimized.verdict.message}`);
    lines.push(`- Shrink: ${f.shrink.status}, ${f.shrink.originalLength} → ${f.shrink.minimizedLength} actions, ${f.shrink.attempts} attempts (${f.shrink.rejectedOtherRuleOnly} rejected for violating only other rules)`);
    lines.push(`- Replay (fresh session): **${f.replay.state}** — ${f.replay.detail}`);
    lines.push('- Minimized trace:');
    f.minimized.actions.forEach((a, i) => lines.push(`  ${i}. \`${actionLine(a)}\``));
    lines.push('- Expected:', '```json', JSON.stringify(f.minimized.verdict.expected, null, 2), '```');
    lines.push('- Actual:', '```json', JSON.stringify(f.minimized.verdict.actual, null, 2), '```');
  }
  if (report.errors.length > 0) {
    lines.push('', '## Execution errors (not verification results)', '');
    for (const e of report.errors.slice(0, 50)) lines.push(`- ${e.kind} ${e.trialId ?? ''} step ${e.stepIndex ?? '-'}: ${e.detail}`);
    if (report.errors.length > 50) lines.push(`- … ${report.errors.length - 50} more in report.json`);
  }
  const logs = manifest.artifacts.filter((a) => a.path.startsWith('target-logs/') && a.path.endsWith('.log'));
  if (logs.length > 0) {
    lines.push('', '## Target logs (untrusted target output, not verification results)', '');
    lines.push(`${logs.length} log file(s) under \`target-logs/\`; \`target-logs/index.json\` lists every capture, including failed ones.`);
    for (const a of logs.slice(0, 20)) lines.push(`- \`${a.path}\``);
    if (logs.length > 20) lines.push(`- … ${logs.length - 20} more`);
  }
  lines.push('', '## Limitations', '');
  for (const l of report.scope.limitations) lines.push(`- ${l}`);
  return `${lines.join('\n')}\n`;
}
