// BANRYE local UI (ADR-0026). Renders evidence as text nodes only (textContent): evidence contains
// output of the system under test. Every status shown comes from the engine unchanged.
'use strict';

// The token arrives in the address fragment once; it is kept for this tab only (sessionStorage) so a reload works,
// and removed from the address bar. A new `banrye ui` start issues a new token: open the newly printed address.
const TOKEN = new URLSearchParams(location.hash.slice(1)).get('token') || sessionStorage.getItem('banrye-token') || '';
if (TOKEN) sessionStorage.setItem('banrye-token', TOKEN);
history.replaceState(null, '', location.pathname); // keep the token out of the address bar
// Pasting a newly printed address into an open tab changes only the fragment, which does not reload the page:
// take the new token and reload, or every request would still carry the old one.
window.addEventListener('hashchange', () => {
  const fresh = new URLSearchParams(location.hash.slice(1)).get('token');
  if (fresh) {
    sessionStorage.setItem('banrye-token', fresh);
    location.reload();
  }
});

const RULE_STATUS = { violation_observed: '위반 관찰됨', no_violation_observed: '범위 내 위반 미관찰', not_exercised: '검사되지 않음', inconclusive: '판정 불가', unapproved: '미승인 (판정하지 않음)' };
const EXEC_STATUS = { completed: '완료', partial: '부분 실행', blocked: '차단됨', error: '오류' };
const OUTCOME = { violations_observed: '위반 관찰됨', no_violation_observed_in_scope: '범위 내 위반 미관찰', incomplete: '불완전 (검사되지 않았거나 판정 불가인 규칙 있음)', blocked: '차단됨', error: '오류' };
const REPLAY = { reproduced: '재현됨', not_reproduced: '재현 안 됨', blocked: '차단됨', not_attempted: '시도 안 함', inconclusive: '판정 불가' };
const FRESH = { current: '현재 유효', stale: '낡음', unverifiable: '확인 불가' };
const TERMINATION = { planned_trials_completed: '계획한 시행을 모두 실행', aborted: '중단됨', time_budget_exhausted: '시간 예산 소진', stopped_on_first_violation: '첫 위반에서 멈춤', internal_error: '내부 오류로 멈춤', no_authoritative_rules: '승인된 규칙 없음' };
const localTime = (iso) => new Date(iso).toLocaleString('ko-KR', { hour12: false });
const label = (table, v) => (table[v] ? `${table[v]} (${v})` : String(v));
const cls = (v) => (v === 'violation_observed' || v === 'violations_observed' ? 'bad' : v === 'not_exercised' || v === 'inconclusive' || v === 'incomplete' || v === 'stale' || v === 'partial' ? 'warn' : '');

function el(tag, attrs, ...children) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (k === 'class') n.className = v;
    else if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
    else n.setAttribute(k, v);
  }
  for (const c of children.flat()) if (c !== null && c !== undefined && c !== false) n.append(c instanceof Node ? c : document.createTextNode(String(c)));
  return n;
}
const $ = (id) => document.getElementById(id);
const clear = (n, ...children) => { n.replaceChildren(...children.flat().filter(Boolean)); };
function table(head, rows) {
  // Wrapped so a wide table scrolls by itself instead of widening the whole page on narrow screens.
  return el('div', { class: 'table-wrap' }, el('table', {}, el('thead', {}, el('tr', {}, head.map((h) => el('th', {}, h)))), el('tbody', {}, rows)));
}
const td = (text, c) => el('td', c ? { class: c } : {}, text);

async function api(method, path, body) {
  // Every POST carries a JSON body (an empty object if there is nothing to send): the server refuses state-changing
  // requests that are not application/json (ADR-0026), and replay/cancel have no payload of their own.
  const payload = method === 'POST' ? JSON.stringify(body ?? {}) : undefined;
  const res = await fetch(path, {
    method,
    headers: Object.assign({ 'X-Banrye-Token': TOKEN }, payload !== undefined ? { 'Content-Type': 'application/json' } : {}),
    body: payload,
  });
  if (res.status === 401) throw new Error('세션 토큰이 맞지 않습니다. banrye ui를 다시 시작했다면 터미널에 새로 출력된 주소(#token=… 포함)로 여세요.');
  if (res.headers.get('content-type')?.startsWith('application/json')) {
    const json = await res.json();
    if (!res.ok) throw new Error(json.error || `HTTP ${res.status}`);
    return json;
  }
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res;
}
// Engine messages are English. Common ones get a Korean explanation; the original is always shown under it,
// unchanged, because it is what identifies the problem precisely.
const ERRORS_KO = [
  [/^invalid budget|^budget\.\w+ must be an integer/, '예산 값이 허용 범위를 벗어났습니다. 아래 원문에서 어느 값인지 확인하세요.'],
  [/belongs to domain .*spec is for|spec domain .* does not match/, '대상과 명세의 도메인이 다릅니다. 같은 도메인의 명세를 고르세요.'],
  [/^unknown fixture target/, '알 수 없는 대상입니다.'],
  [/is not approved/, '이 컨테이너 대상은 아직 소유자 승인을 받지 않았습니다(banrye target approve). 승인 없이는 실행하지 않습니다.'],
  [/changed since approval/, '승인한 뒤 대상 내용이 바뀌었습니다. 다시 승인해야 실행할 수 있습니다.'],
  [/inside the package root|relative to the package root/, '경로는 패키지 폴더 안의 상대 경로여야 합니다.'],
  [/^cannot read (specification file|target manifest)|not found/, '파일을 찾거나 읽을 수 없습니다. 경로를 확인하세요.'],
  [/not valid JSON/, 'JSON 형식이 아닙니다.'],
  [/already running/, '이미 검증 하나가 실행 중입니다. 한 번에 하나만 실행합니다.'],
  [/no verification is running/, '실행 중인 검증이 없습니다.'],
  [/docker daemon unreachable|isolation prerequisites not met/, 'Docker에 연결할 수 없어 컨테이너 대상을 실행하지 않았습니다. 격리 없이 대신 실행하지 않습니다.'],
  [/is required$/, '필수 입력이 비어 있습니다.'],
];
function errorKo(message) {
  if (/[가-힣]/.test(message)) return { ko: message, original: null };
  const hit = ERRORS_KO.find(([re]) => re.test(message));
  return { ko: hit ? hit[1] : '요청을 처리하지 못했습니다.', original: message };
}
// Key events for screen readers, through one polite live region; the progress log itself is not announced
// (it is redrawn every poll and would be read out continuously).
const announce = (text) => {
  $('announce').textContent = '';
  setTimeout(() => ($('announce').textContent = text), 50);
};
const showError = (node, e) => {
  const { ko, original } = errorKo(String(e.message));
  announce(`오류: ${ko}`);
  clear(node, el('p', { class: 'error' }, `오류: ${ko}`), original ? el('p', { class: 'hint original' }, `원문: ${original}`) : null);
};

// [subject form, object form] so the particles are right (가/이, 를/을).
const REASONS_KO = { engine: ['엔진 코드가', '엔진 코드를'], target: ['대상 내용이', '대상 내용을'], spec: ['명세가', '명세를'], 'domain-contract': ['도메인 계약이', '도메인 계약을'], lockfile: ['의존성 잠금 파일이', '의존성 잠금 파일을'] };
function reasonKo(reason) {
  let m = /^([\w-]+) changed$/.exec(reason);
  if (m && REASONS_KO[m[1]]) return `${REASONS_KO[m[1]][0]} 실행 이후 바뀜`;
  m = /^([\w-]+) not comparable(.*)$/.exec(reason);
  if (m && REASONS_KO[m[1]]) return `${REASONS_KO[m[1]][1]} 비교할 수 없음${m[2]}`;
  if (reason.startsWith('integrity problems')) return '증거 무결성 문제 (banrye audit로 확인)';
  if (reason === 'rule content changed since the run') return '실행 이후 규칙 내용이 바뀜';
  if (reason.startsWith('rule content at run time not recorded')) return '실행 당시 규칙 내용이 기록되지 않았고(ADR-0021 이전 실행) 명세가 다름';
  return reason;
}
const reasonsKo = (reasons) => reasons.map(reasonKo).join(', ');

// ---- tabs ------------------------------------------------------------------------------------------------
for (const b of document.querySelectorAll('nav button')) {
  b.addEventListener('click', () => {
    for (const x of document.querySelectorAll('nav button')) {
      x.classList.toggle('active', x === b);
      if (x === b) x.setAttribute('aria-current', 'page');
      else x.removeAttribute('aria-current');
    }
    for (const s of document.querySelectorAll('main section')) s.hidden = s.id !== `tab-${b.dataset.tab}`;
    if (b.dataset.tab === 'runs' || b.dataset.tab === 'compare') loadRuns();
  });
}

// ---- run tab ---------------------------------------------------------------------------------------------
function request() {
  const num = (id) => ($(id).value === '' ? undefined : Number($(id).value));
  return {
    target: $('targetCustom').value.trim() || $('target').value,
    spec: $('specCustom').value.trim() || $('spec').value,
    strategy: $('strategy').value,
    scenarios: $('scenarios').value.trim(),
    budget: { seed: num('seed'), maxTrials: num('maxTrials'), maxSteps: num('maxSteps'), maxDurationMs: num('maxDurationMs') },
  };
}

// Targets and specs belong to a domain; a spec of another domain can never run against a target, so choosing a
// target selects a spec of its domain (the first one) unless the chosen spec already matches.
let TARGETS = [];
let SPECS = [];
function matchSpec(targetId, specId) {
  const target = TARGETS.find((t) => t.ref === $(targetId).value);
  const spec = SPECS.find((s) => s.path === $(specId).value);
  if (!target || (spec && spec.domain === target.domain)) return;
  const first = SPECS.find((s) => s.domain === target.domain);
  if (first) $(specId).value = first.path;
}
$('target').addEventListener('change', () => matchSpec('target', 'spec'));
$('mapTarget').addEventListener('change', () => matchSpec('mapTarget', 'mapSpec'));

async function init() {
  if (!TOKEN) {
    clear($('status'), el('span', { class: 'error' }, '세션 토큰이 없습니다. banrye ui가 출력한 주소로 다시 여세요.'));
    return;
  }
  try {
    const [status, targets, specs] = await Promise.all([api('GET', '/api/status'), api('GET', '/api/targets'), api('GET', '/api/specs')]);
    clear($('status'), `엔진 banrye ${status.engine} · 증거 폴더 ${status.outputRoot}`);
    TARGETS = targets.fixtures;
    SPECS = specs.specs;
    for (const id of ['target', 'mapTarget']) clear($(id), TARGETS.map((t) => el('option', { value: t.ref }, `${t.ref} — ${t.description}`)));
    for (const id of ['spec', 'mapSpec']) clear($(id), SPECS.map((s) => el('option', { value: s.path }, `${s.path} (${s.id}@${s.version}, 승인 ${s.approved}/${s.rules})`)));
    matchSpec('target', 'spec');
    matchSpec('mapTarget', 'mapSpec');
    if (status.job) renderJob(status.job);
    if (status.job && status.job.status === 'running') pollJob();
  } catch (e) {
    showError($('status'), e);
  }
}

$('planBtn').addEventListener('click', async () => {
  try {
    const p = await api('POST', '/api/plan', request());
    clear(
      $('plan'),
      el('h3', {}, '계획 (아직 아무것도 실행하지 않았습니다)'),
      el('p', {}, `대상 ${p.target.ref} — ${p.target.execution === 'container-isolated' ? '격리 컨테이너에서 실행' : '저장소 합성 fixture, 프로세스 안에서 실행'} · 명세 ${p.spec.id}@${p.spec.version}`),
      table(['규칙', '제목', '오라클', '판정 여부'], p.rules.map((r) => el('tr', {}, td(r.ruleId), td(r.title), td(r.oracleId), td(r.judged ? '판정함' : `판정하지 않음 — ${r.reason}`, r.judged ? '' : 'warn')))),
      el('p', {}, `표적 시나리오 ${p.targeted.length}개, 이어서 탐색 시행 ${p.seededTrials}개 (seed ${p.budget.seed}, 시행당 최대 ${p.budget.maxSteps} 행동)`),
      p.targeted.length > 0 ? table(['시행', '시나리오', '행동 수', '의도'], p.targeted.map((t) => el('tr', {}, td(t.trialId), td(t.scenarioId + (t.fromPack ? ' (묶음)' : '')), td(t.actions), td(t.intent)))) : null,
      p.skipped.length > 0 ? el('ul', {}, p.skipped.map((s) => el('li', { class: 'warn' }, `건너뜀 ${s.count}: ${s.scenarioId ?? ''} — ${s.reason}`))) : null,
      el('ul', { class: 'hint' }, p.notes.map((n) => el('li', {}, n))),
    );
    announce(`계획: 판정할 규칙 ${p.rules.filter((r) => r.judged).length}개, 표적 시나리오 ${p.targeted.length}개, 탐색 시행 ${p.seededTrials}개. 아직 실행하지 않았습니다.`);
  } catch (e) {
    showError($('plan'), e);
  }
});

$('runBtn').addEventListener('click', async () => {
  try {
    renderJob(await api('POST', '/api/jobs', request()));
    pollJob();
  } catch (e) {
    showError($('job'), e);
  }
});
$('cancelBtn').addEventListener('click', async () => {
  try {
    renderJob(await api('POST', '/api/jobs/current/cancel'));
  } catch (e) {
    showError($('job'), e);
  }
});

let polling = false;
async function pollJob() {
  if (polling) return;
  polling = true;
  try {
    for (;;) {
      const { job } = await api('GET', '/api/jobs/current');
      renderJob(job);
      if (!job || job.status !== 'running') break;
      await new Promise((r) => setTimeout(r, 700));
    }
  } catch (e) {
    showError($('job'), e);
  } finally {
    polling = false;
  }
}

let announcedJob = '';
function renderJob(job) {
  if (!job) return clear($('job'));
  const state = `${job.jobId}:${job.status}:${job.cancelRequested}`;
  if (state !== announcedJob) {
    announcedJob = state;
    if (job.status === 'running') announce(job.cancelRequested ? '취소를 요청했습니다.' : '검증을 시작했습니다.');
    else if (job.result) announce(`검증이 ${job.cancelRequested ? '취소되었습니다' : '끝났습니다'}. 결과: ${label(OUTCOME, job.result.outcome)}, 종료 코드 ${job.result.exitCode}.`);
    else if (job.error) announce('검증이 실패했습니다.');
  }
  const running = job.status === 'running';
  const elapsed = Math.max(0, Math.round((Date.now() - new Date(job.startedAt).getTime()) / 1000));
  const head = running
    ? `실행 중${job.cancelRequested ? ' (취소 요청됨)' : ''}… ${elapsed}초 경과`
    : job.status === 'failed' ? '실패' : job.cancelRequested ? '사용자 요청으로 취소됨' : '끝남';
  const r = job.result;
  clear(
    $('job'),
    el('h3', {}, `${head} — ${job.target} · ${job.spec}`),
    job.error ? el('p', { class: 'error' }, job.error) : null,
    r ? el('p', {}, '실행 상태 ', el('b', { class: cls(r.executionStatus) }, label(EXEC_STATUS, r.executionStatus)), ` — ${label(TERMINATION, r.terminationReason)} · 결과 `, el('b', { class: cls(r.outcome) }, label(OUTCOME, r.outcome)), ` · 종료 코드 ${r.exitCode} · `, el('button', { onclick: () => { document.querySelector('nav button[data-tab="runs"]').click(); showRun(r.runId); } }, '자세히 보기')) : null,
    r && job.cancelRequested ? el('p', { class: 'hint' }, '취소 전까지 실행한 시행의 결과와 증거는 그대로 기록되었습니다. 나머지 시행은 실행하지 않았으므로 결과는 "부분 실행"입니다.') : null,
    el('p', { class: 'hint' }, running ? '엔진 진행 기록 (영문). 탐색 시행은 위반이 관찰될 때만 한 줄씩 남습니다.' : '엔진 진행 기록 (영문)'),
    el('pre', {}, job.progress.join('\n') || '(진행 기록 없음)'),
  );
  $('runBtn').disabled = job.status === 'running';
  $('cancelBtn').disabled = job.status !== 'running';
}

// ---- runs tab --------------------------------------------------------------------------------------------
let runsCache = [];
async function loadRuns() {
  try {
    const h = await api('GET', '/api/runs');
    runsCache = h.runs;
    clear(
      $('runs'),
      el('p', { class: 'hint' }, `실행 ${h.summary.runs}개 — 현재 유효 ${h.summary.current}, 낡음 ${h.summary.stale}, 확인 불가 ${h.summary.unverifiable}`),
      table(['시작 (이 컴퓨터 시각)', '실행', '대상', '명세', '종료 코드', '신선도'], h.runs.map((r) => el('tr', { class: 'clickable', onclick: (ev) => { if (!ev.target.closest('button')) showRun(r.runId); } }, td(localTime(r.startedAt)), td(el('button', { class: 'link', onclick: () => showRun(r.runId) }, r.runId)), td(r.target), td(`${r.spec.id}@${r.spec.version}`), td(r.exitCode), td(`${label(FRESH, r.freshness)}${r.reasons.length ? ` — ${reasonsKo(r.reasons)}` : ''}`, cls(r.freshness))))),
      h.unreadable.length ? el('p', { class: 'warn' }, `읽을 수 없는 실행 ${h.unreadable.length}개`) : null,
    );
    for (const id of ['cmpA', 'cmpB']) clear($(id), h.runs.map((r) => el('option', { value: r.runId }, `${localTime(r.startedAt)} · ${r.target} · ${r.runId}`)));
    if (h.runs[1]) $('cmpB').value = h.runs[1].runId;
  } catch (e) {
    showError($('runs'), e);
  }
}
$('refreshRuns').addEventListener('click', loadRuns);

async function download(runId, lang) {
  const res = await api('GET', `/api/runs/${encodeURIComponent(runId)}/report?lang=${lang}`);
  const blob = await res.blob();
  const a = el('a', { href: URL.createObjectURL(blob), download: lang === 'ko' ? `${runId}.ko.md` : `${runId}.summary.md` });
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

const actionText = (a) => `${a.kind}(${Object.entries(a.input).map(([k, v]) => `${k}=${JSON.stringify(v)}`).join(', ')})`;

async function showRun(runId) {
  try {
    const d = await api('GET', `/api/runs/${encodeURIComponent(runId)}`);
    const rep = d.report;
    clear(
      $('detail'),
      el('h3', {}, `실행 ${rep.runId}`),
      d.audit.ok ? el('p', { class: 'ok' }, `증거 무결성 확인됨 (${d.audit.checkedArtifacts}개 파일 해시 일치)`) : el('p', { class: 'bad' }, `증거 무결성 확인 실패: ${d.audit.issues.map((i) => `${i.path} ${i.problem}`).join('; ')}`),
      el('p', {}, `대상 ${d.manifest.target.ref} · 명세 ${d.manifest.spec.id}@${d.manifest.spec.version} · seed ${d.manifest.budget.seed}, 시행 ${d.manifest.budget.maxTrials}`),
      el('p', {}, '실행 상태 ', el('b', { class: cls(rep.executionStatus) }, label(EXEC_STATUS, rep.executionStatus)), ` — ${label(TERMINATION, rep.terminationReason)} · 결과 `, el('b', { class: cls(rep.outcome) }, label(OUTCOME, rep.outcome)), ` · 종료 코드 ${rep.exitCode}`),
      el('p', {}, `승인 규칙 ${rep.coverage.approvedRules}개 중 ${rep.coverage.approvedRulesExercised}개 검사 · 표적 ${rep.trials.executed.targeted} + 탐색 ${rep.trials.executed.seeded} 시행`),
      el('div', { class: 'buttons' }, el('button', { onclick: () => download(runId, 'ko').catch((e) => alert(e.message)) }, '한국어 보고서 내려받기'), el('button', { onclick: () => download(runId, 'en').catch((e) => alert(e.message)) }, '영문 요약 내려받기')),
      table(['규칙', '상태', '판정된 검사', '위반', '판정 불가'], rep.rules.map((r) => el('tr', {}, td(`${r.ruleId} ${r.title}`), td(label(RULE_STATUS, r.status) + (r.approvalNote ? ` — ${r.approvalNote}` : ''), cls(r.status)), td(r.exercisedChecks), td(r.counts.violated), td(r.counts.inconclusive)))),
      d.findings.map((f) => findingCard(runId, f)),
      el('h3', {}, '범위'),
      el('p', { class: 'hint' }, rep.scope.statement),
    );
    $('detail').scrollIntoView({ behavior: 'smooth' });
  } catch (e) {
    showError($('detail'), e);
  }
}

function findingCard(runId, f) {
  const out = el('div');
  return el(
    'div',
    { class: 'card' },
    el('h3', {}, `${f.findingId} — ${f.rule.id} ${f.rule.title}`),
    el('p', {}, `판정 (오라클 ${f.rule.oracleId}): `, el('span', { class: 'bad' }, f.verdict.message)),
    el('p', {}, `출처 ${f.origin.kind === 'targeted' ? `표적 시나리오 ${f.origin.scenarioId}` : `탐색 시행 #${f.origin.trialIndex}`} · 축소 ${f.originalLength} → ${f.minimized.length} 행동 (${f.shrinkStatus}) · 새 세션 재실행 ${label(REPLAY, f.replay.state)}`),
    el('ol', { start: '0' }, f.minimized.map((a) => el('li', {}, el('code', {}, actionText(a))))),
    el('p', {}, '기대'), el('pre', {}, JSON.stringify(f.verdict.expected, null, 2)),
    el('p', {}, '실제'), el('pre', {}, JSON.stringify(f.verdict.actual, null, 2)),
    el('button', {
      onclick: async () => {
        clear(out, el('p', { class: 'hint' }, '새 세션에서 다시 실행하는 중…'));
        try {
          const r = await api('POST', `/api/runs/${encodeURIComponent(runId)}/findings/${encodeURIComponent(f.findingId)}/replay`);
          clear(out, el('p', {}, '다시 재현: ', el('b', { class: r.result.state === 'reproduced' ? 'bad' : 'warn' }, label(REPLAY, r.result.state)), ` — ${r.result.detail}`), el('p', { class: 'hint' }, `기록: ${r.replayDir}`));
        } catch (e) {
          showError(out, e);
        }
      },
    }, '새 세션에서 다시 재현'),
    out,
  );
}

// ---- map tab ---------------------------------------------------------------------------------------------
$('mapBtn').addEventListener('click', async () => {
  try {
    const e = await api('GET', `/api/history?spec=${encodeURIComponent($('mapSpecCustom').value.trim() || $('mapSpec').value)}&target=${encodeURIComponent($('mapTargetCustom').value.trim() || $('mapTarget').value)}`);
    const evidence = (ev) => [
      `${label(RULE_STATUS, ev.status)} · 검사 ${ev.exercisedChecks} · ${ev.runId}`,
      ...ev.findings.map((f) => ` · ${f.findingId} 재현 ${label(REPLAY, f.latestReplay ? f.latestReplay.state : f.replayAtRun)}`),
    ].join('');
    clear(
      $('map'),
      el('p', {}, `대상 ${e.target} · 명세 ${e.spec.id}@${e.spec.version} — 현재 증거가 있는 승인 규칙 ${e.summary.withCurrentEvidence} / ${e.summary.approvedRules}`),
      table(['규칙', '권한', '현재 증거', '검사한 연산', '검사한 표적 시나리오'], e.rules.map((r) => el('tr', {},
        td(`${r.ruleId} ${r.title}`),
        td(r.authority === 'approved' ? '승인' : `미승인${r.approvalNote ? ` — ${r.approvalNote}` : ''}`, r.authority === 'approved' ? '' : 'warn'),
        r.current ? td(evidence(r.current), cls(r.current.status)) : td(`현재 증거 없음${r.latest ? ` — 최근: ${evidence(r.latest)} (${label(FRESH, r.latest.freshness)}: ${reasonsKo(r.latest.reasons)})` : ''}`, 'warn'),
        td(r.current && r.current.exercisedBy ? r.current.exercisedBy.map((v) => `${v.action} ${v.checks}${v.operation ? ` (${v.operation})` : ''}`).join(', ') : '—'),
        td(r.current && r.current.scenarios ? r.current.scenarios.join(', ') || '—' : '—'),
      ))),
      el('p', { class: 'hint' }, e.note),
      el('p', { class: 'hint' }, '"검사한 연산"은 그 규칙의 오라클이 판정을 낸 단계의 행동 종류입니다. 어떤 코드가 요구사항을 구현하는지는 알려 주지 않습니다.'),
    );
  } catch (err) {
    showError($('map'), err);
  }
});

// ---- compare tab -----------------------------------------------------------------------------------------
$('cmpBtn').addEventListener('click', async () => {
  try {
    const c = await api('GET', `/api/compare?a=${encodeURIComponent($('cmpA').value)}&b=${encodeURIComponent($('cmpB').value)}`);
    const side = (s) => `${s.runId} · ${s.target} · ${s.spec} · seed ${s.budget.seed}, 시행 ${s.budget.maxTrials} · ${label(OUTCOME, s.outcome)}${s.integrity ? '' : ' · 무결성 확인 실패'}`;
    const warnings = [];
    if (c.a.target !== c.b.target) warnings.push('대상이 다릅니다.');
    if (c.a.specHash !== c.b.specHash) warnings.push('명세가 다릅니다.');
    if (JSON.stringify(c.a.budget) !== JSON.stringify(c.b.budget)) warnings.push('예산이 다릅니다.');
    clear(
      $('compare'),
      el('p', {}, `A: ${side(c.a)}`),
      el('p', {}, `B: ${side(c.b)}`),
      warnings.length ? el('p', { class: 'warn' }, `${warnings.join(' ')} 상태 차이를 그대로 비교할 수 없습니다.`) : null,
      table(['규칙', 'A', 'B', ''], c.rules.map((r) => el('tr', {},
        td(r.ruleId),
        td(r.a ? `${label(RULE_STATUS, r.a.status)} · 검사 ${r.a.checks}` : '없음', r.a ? cls(r.a.status) : ''),
        td(r.b ? `${label(RULE_STATUS, r.b.status)} · 검사 ${r.b.checks}` : '없음', r.b ? cls(r.b.status) : ''),
        td(r.changed ? '달라짐' : '', r.changed ? 'warn' : ''),
      ))),
    );
  } catch (e) {
    showError($('compare'), e);
  }
});

init();
