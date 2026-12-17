import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { request } from 'node:http';
import { DOMAINS } from '../../src/application/domains.js';
import { findPackageRoot } from '../../src/application/environment.js';
import { resolveTarget } from '../../src/targets/registry.js';
import { startUi, type UiServer } from '../../src/ui/server.js';
import { NOT_PROOF_KO } from '../../src/evidence/summary-ko.js';
import { main } from '../../src/cli/main.js';
import { budget, cloneSpec, loadedSpec, tempOut } from '../helpers/fixtures.js';
import { previewPlan } from '../../src/application/plan-preview.js';
import { readFile, writeFile } from 'node:fs/promises';
import { join, relative } from 'node:path';
import { runInNewContext } from 'node:vm';

const ROOT = findPackageRoot();
let ui: UiServer;
let out = '';

interface Reply {
  status: number;
  headers: Record<string, string | string[] | undefined>;
  text: string;
  json: () => any; // eslint-disable-line @typescript-eslint/no-explicit-any
}

function call(path: string, opts: { method?: string; body?: unknown; headers?: Record<string, string>; token?: string | null } = {}): Promise<Reply> {
  const body = opts.body === undefined ? undefined : JSON.stringify(opts.body);
  const headers: Record<string, string> = { Host: `127.0.0.1:${ui.port}`, ...(opts.token === null ? {} : { 'X-Banrye-Token': opts.token ?? ui.token }), ...(body ? { 'Content-Type': 'application/json' } : {}), ...opts.headers };
  return new Promise((ok, fail) => {
    const req = request({ host: '127.0.0.1', port: ui.port, path, method: opts.method ?? (body ? 'POST' : 'GET'), headers }, (res) => {
      const chunks: Buffer[] = [];
      res.on('data', (c: Buffer) => chunks.push(c));
      res.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8');
        ok({ status: res.statusCode ?? 0, headers: res.headers, text, json: () => JSON.parse(text) as unknown });
      });
    });
    req.on('error', fail);
    if (body) req.write(body);
    req.end();
  });
}

async function waitForJob(): Promise<any> { // eslint-disable-line @typescript-eslint/no-explicit-any
  for (let i = 0; i < 300; i++) {
    const { job } = (await call('/api/jobs/current')).json();
    if (job && job.status !== 'running') return job;
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error('job did not finish');
}

beforeAll(async () => {
  out = await tempOut();
  ui = await startUi({ root: ROOT, outputRoot: out, domains: DOMAINS, resolveTarget });
});
afterAll(async () => {
  await ui.close();
});

const run = { target: 'fixture:rewards:duplicate-credit', spec: 'fixtures/rewards/spec.json', strategy: 'all', budget: { seed: 1, maxTrials: 40 } };

describe('local UI (ADR-0026)', () => {
  it('listens on 127.0.0.1 and serves the page with a strict content security policy', async () => {
    expect(ui.url).toMatch(new RegExp(`^http://127\\.0\\.0\\.1:${ui.port}/#token=[0-9a-f]{48}$`));
    const page = await call('/', { token: null });
    expect(page.status).toBe(200);
    expect(page.text).toContain('위반이 관찰되지 않았다는 것은 결함이 없다는 증명이 아닙니다');
    expect(page.headers['content-security-policy']).toMatch(/default-src 'none'; script-src 'self'/);
    expect(page.headers['referrer-policy']).toBe('no-referrer');
    expect((await call('/app.js', { token: null })).text).not.toMatch(/innerHTML|insertAdjacentHTML|document\.write|eval\(/);
  });

  it('is usable without a mouse and announces key events to screen readers', async () => {
    const page = (await call('/', { token: null })).text;
    expect(page).toMatch(/<html lang="ko">/);
    expect(page).toMatch(/id="announce" role="status" aria-live="polite"/);
    expect(page).toMatch(/data-tab="run" class="active" aria-current="page"/);
    const app = (await call('/app.js', { token: null })).text;
    expect(app).toMatch(/x\.setAttribute\('aria-current', 'page'\)/); // the active tab moves with the selection
    // runs open from a real button (Tab + Enter), not only from a mouse click on the row
    expect(app).toMatch(/td\(el\('button', \{ class: 'link', onclick: \(\) => showRun\(r\.runId\) \}, r\.runId\)\)/);
    expect(app).toMatch(/announce\(`검증이 /);
  });

  it('refuses requests without the session token, with a foreign Host, cross-origin or without JSON', async () => {
    expect((await call('/api/status', { token: null })).status).toBe(401);
    expect((await call('/api/status', { token: 'x'.repeat(48) })).status).toBe(401);
    expect((await call('/api/status', { headers: { Host: `evil.example:${ui.port}` } })).status).toBe(403); // DNS rebinding
    expect((await call('/api/plan', { body: run, headers: { Origin: 'https://evil.example' } })).status).toBe(403);
    expect((await call('/api/plan', { method: 'POST', headers: { 'Content-Type': 'text/plain' } })).status).toBe(415);
    expect((await call('/api/plan', { body: ['not', 'an', 'object'] })).status).toBe(400);
    expect((await call('/api/status', { method: 'DELETE' })).status).toBe(405);
    expect((await call('/api/status')).status).toBe(200);
  });

  it('keeps paths inside the package and ids well-formed', async () => {
    for (const spec of ['../../etc/passwd', '/etc/passwd', 'fixtures/rewards/../../../x.json']) {
      const r = await call('/api/plan', { body: { ...run, spec } });
      expect(r.status, spec).toBe(400);
    }
    // a valid spec that really exists outside the package: refused for where it is, not for what it is
    const outside = join(out, 'outside-spec.json');
    await writeFile(outside, await readFile(join(ROOT, 'fixtures/rewards/spec.json'), 'utf8'));
    const escaped = await call('/api/plan', { body: { ...run, spec: relative(ROOT, outside) } });
    expect(escaped.status).toBe(400);
    expect(escaped.json().error).toMatch(/inside the package root/);
    expect((await call('/api/plan', { body: { ...run, target: 'container:../outside/banrye-target.json' } })).status).toBe(400);
    expect((await call('/api/plan', { body: { ...run, target: 'https://example.com' } })).status).toBe(400); // only fixtures and container manifests
    expect((await call('/api/runs/..%2F..%2Fetc')).status).toBe(400);
    expect((await call('/api/runs/run-20990101T000000000Z-00000000')).status).toBe(404);
    expect((await call('/api/runs/run-20990101T000000000Z-00000000%2F..%2F..')).status).toBe(400);
    expect((await call('/api/runs/x-run-20990101T000000000Z-00000000')).status).toBe(400);
    expect((await call('/api/plan', { body: { ...run, padding: 'x'.repeat(70 * 1024) } })).status).toBe(413);
    expect((await call('/api/history?spec=../../x.json&target=fixture:rewards')).status).toBe(400);
  });

  it('shows the plan before anything runs', async () => {
    const plan = (await call('/api/plan', { body: { ...run, budget: { seed: 1, maxTrials: 30 } } })).json();
    expect(plan.rules.every((r: { judged: boolean }) => r.judged)).toBe(true);
    expect(plan.targeted).toHaveLength(23);
    expect(plan.seededTrials).toBe(7);
    expect(plan.target.execution).toBe('in-process-trusted-fixture');
    expect(plan.notes[0]).toMatch(/not proof of absence/);
    expect((await call('/api/runs')).json().runs).toEqual([]); // nothing was run or written
  });

  it('the plan shows which rules would not be judged, and why', () => {
    const raw = cloneSpec();
    (raw.rules[1] as { approval: string }).approval = 'draft';
    const plan = previewPlan({ spec: loadedSpec(raw), domain: DOMAINS.get('rewards')!, target: resolveTarget('fixture:rewards', { root: ROOT }), budget: budget({ maxTrials: 30 }), strategies: { targeted: true, seeded: false } });
    const ruleId = raw.rules[1]!.id;
    expect(plan.rules.find((r) => r.ruleId === ruleId)).toMatchObject({ judged: false, reason: expect.stringMatching(/draft/) as unknown });
    expect(plan.rules.filter((r) => r.judged)).toHaveLength(raw.rules.length - 1);
    expect(plan.seededTrials).toBe(0);
  });

  it('runs a verification, shows its evidence, replays a finding and exports the Korean report', async () => {
    const started = await call('/api/jobs', { body: run });
    expect(started.status).toBe(202);
    const job = await waitForJob();
    expect(job).toMatchObject({ status: 'finished', result: { exitCode: 1, outcome: 'violations_observed', executionStatus: 'completed' } });
    const runId = job.result.runId as string;

    const detail = (await call(`/api/runs/${runId}`)).json();
    expect(detail.audit.ok).toBe(true);
    expect(detail.findings.map((f: { rule: { id: string } }) => f.rule.id)).toContain('INV-002');
    const finding = detail.findings.find((f: { rule: { id: string } }) => f.rule.id === 'INV-002');
    expect(finding.replay.state).toBe('reproduced');

    const replay = (await call(`/api/runs/${runId}/findings/${finding.findingId}/replay`, { body: {} })).json();
    expect(replay).toMatchObject({ exitCode: 1, result: { state: 'reproduced' } });

    const ko = await call(`/api/runs/${runId}/report?lang=ko`);
    expect(ko.headers['content-disposition']).toBe(`attachment; filename="${runId}.ko.md"`);
    expect(ko.text).toContain(NOT_PROOF_KO);
    expect(ko.text).toContain('위반 관찰됨 (`violation_observed`)');
    expect(ko.text).toContain('범위 내 위반 미관찰 (`no_violation_observed`)');
    expect(ko.text).toMatch(/실행 폴더의 증거 \d+개가 매니페스트에 기록된 해시와 일치합니다/);
    expect((await call(`/api/runs/${runId}/report?lang=en`)).text).toMatch(/^# BANRYE verification summary/);
    expect((await call(`/api/runs/${runId}/report?lang=fr`)).status).toBe(400);

    const map = (await call('/api/history?spec=fixtures/rewards/spec.json&target=fixture:rewards:duplicate-credit')).json();
    expect(map.summary.currentViolations).toEqual(expect.arrayContaining(['INV-002']));
  });

  it('runs one verification at a time and cancels it', async () => {
    const big = { ...run, target: 'fixture:rewards', strategy: 'seeded', budget: { seed: 3, maxTrials: 10000, maxDurationMs: 600000 } };
    expect((await call('/api/jobs', { body: big })).status).toBe(202);
    expect((await call('/api/jobs', { body: big })).status).toBe(409);
    // Cancel only once execution has begun (the run line is logged right before the first trial), so this
    // shows a cancel delivered between trials rather than one that lands during setup I/O.
    for (let i = 0; ; i++) {
      const { job } = (await call('/api/jobs/current')).json();
      if (job.progress.some((l: string) => l.startsWith('run '))) break;
      if (i > 200) throw new Error('run never started');
      await new Promise((r) => setTimeout(r, 5));
    }
    expect((await call('/api/jobs/current/cancel', { body: {} })).json().cancelRequested).toBe(true);
    const job = await waitForJob();
    expect(job).toMatchObject({ status: 'finished', cancelRequested: true, result: { executionStatus: 'partial', terminationReason: 'aborted' } });
    const detail = (await call(`/api/runs/${job.result.runId}`)).json();
    expect(detail.report).toMatchObject({ executionStatus: 'partial', terminationReason: 'aborted' });
    expect(detail.report.trials.executed.seeded).toBeLessThan(detail.report.trials.planned.seeded);
    expect(detail.report.trials.skipped).toEqual(expect.arrayContaining([expect.objectContaining({ reason: 'run aborted' })]));
    expect((await call('/api/jobs/current/cancel', { body: {} })).status).toBe(409);
  });

  it("the page's own request helper is accepted by the server for every POST, including those without a payload", async () => {
    // Regression: replay and cancel buttons sent a POST without a body, so without Content-Type, and were refused (415).
    const source = await readFile(join(ROOT, 'ui/app.js'), 'utf8');
    const start = source.indexOf('async function api(');
    const helper = source.slice(start, source.indexOf('\n}\n', start) + 2);
    const base = `http://127.0.0.1:${ui.port}`;
    const api = runInNewContext(`${helper}; api`, { TOKEN: ui.token, fetch: (path: string, init: RequestInit) => fetch(base + path, init), JSON, Object, Error }) as (method: string, path: string, body?: unknown) => Promise<any>; // eslint-disable-line @typescript-eslint/no-explicit-any

    const runs = (await call('/api/runs')).json().runs as { runId: string; target: string }[];
    const runId = runs.find((r) => r.target === 'fixture:rewards:duplicate-credit')!.runId;
    const finding = (await api('GET', `/api/runs/${runId}`)).findings[0];
    expect((await api('POST', `/api/runs/${runId}/findings/${finding.findingId}/replay`)).result.state).toBe('reproduced');
    await expect(api('POST', '/api/jobs/current/cancel')).rejects.toThrow('no verification is running'); // reached the handler, not refused as 415
    expect((await api('POST', '/api/plan', run)).targeted).toHaveLength(23);

    // a stale token (the UI was restarted) gets an actionable Korean message, not the raw 401 text
    const stale = runInNewContext(`${helper}; api`, { TOKEN: 'f'.repeat(48), fetch: (path: string, init: RequestInit) => fetch(base + path, init), JSON, Object, Error }) as typeof api;
    await expect(stale('GET', '/api/status')).rejects.toThrow(/새로 출력된 주소/);
  });

  it("the page selects a spec of the target's domain, so a first plan never fails on a domain mismatch", async () => {
    const source = await readFile(join(ROOT, 'ui/app.js'), 'utf8');
    const start = source.indexOf('function matchSpec(');
    const fn = source.slice(start, source.indexOf('\n}\n', start) + 2);
    const targets = (await call('/api/targets')).json().fixtures;
    const specs = (await call('/api/specs')).json().specs;
    const fields: Record<string, { value: string }> = { target: { value: 'fixture:rewards' }, spec: { value: 'fixtures/points-ledger/spec.json' } };
    const matchSpec = runInNewContext(`${fn}; matchSpec`, { TARGETS: targets, SPECS: specs, $: (id: string) => fields[id] }) as (t: string, s: string) => void;
    matchSpec('target', 'spec');
    expect(fields['spec']!.value).toBe('fixtures/rewards/spec.json');
    fields['target']!.value = 'fixture:points-ledger:lost-update';
    matchSpec('target', 'spec');
    expect(fields['spec']!.value).toBe('fixtures/points-ledger/spec.json');
    matchSpec('target', 'spec'); // an already matching spec is kept
    expect(fields['spec']!.value).toBe('fixtures/points-ledger/spec.json');
  });

  it('the page explains common engine errors and staleness reasons in Korean, keeping the original text', async () => {
    const source = await readFile(join(ROOT, 'ui/app.js'), 'utf8');
    const block = source.slice(source.indexOf('const ERRORS_KO'), source.indexOf('const reasonsKo'));
    const { errorKo, reasonKo } = runInNewContext(`${block}; ({ errorKo, reasonKo })`, {}) as { errorKo: (m: string) => { ko: string; original: string | null }; reasonKo: (r: string) => string };
    expect(errorKo('invalid budget\n  - maxTrials: Too small: expected number to be >=1')).toEqual({ ko: expect.stringContaining('예산') as unknown, original: 'invalid budget\n  - maxTrials: Too small: expected number to be >=1' });
    expect(errorKo('target rewards-http is not approved: no approval record at x (run `banrye target approve`)').ko).toContain('소유자 승인');
    expect(errorKo('something nobody anticipated')).toEqual({ ko: '요청을 처리하지 못했습니다.', original: 'something nobody anticipated' });
    expect(errorKo('세션 토큰이 맞지 않습니다.')).toEqual({ ko: '세션 토큰이 맞지 않습니다.', original: null });
    // every reason the history module can produce has a Korean form with the right particle
    expect(['engine', 'target', 'spec', 'domain-contract', 'lockfile'].map((n) => reasonKo(`${n} changed`))).toEqual([
      '엔진 코드가 실행 이후 바뀜', '대상 내용이 실행 이후 바뀜', '명세가 실행 이후 바뀜', '도메인 계약이 실행 이후 바뀜', '의존성 잠금 파일이 실행 이후 바뀜',
    ]);
    expect(reasonKo('lockfile not comparable (not recorded)')).toBe('의존성 잠금 파일을 비교할 수 없음 (not recorded)');
    expect(reasonKo('integrity problems (see banrye audit)')).toContain('무결성');
    expect(reasonKo('rule content changed since the run')).toBe('실행 이후 규칙 내용이 바뀜');
    expect(reasonKo('an unknown reason')).toBe('an unknown reason');
  });

  it('compares two runs rule by rule', async () => {
    const runs = (await call('/api/runs')).json().runs as { runId: string }[];
    expect(runs.length).toBeGreaterThanOrEqual(2);
    const c = (await call(`/api/compare?a=${runs[0]!.runId}&b=${runs[1]!.runId}`)).json();
    expect(c.rules.find((r: { ruleId: string }) => r.ruleId === 'INV-002')).toMatchObject({ changed: true });
    expect(c.a.target).not.toBe(c.b.target);
  });

  it('CLI: report --lang ko prints the Korean report of a run', async () => {
    const runs = (await call('/api/runs')).json().runs as { runId: string }[];
    let stdout = '';
    const code = await main(['report', '--run', `${out}/runs/${runs[0]!.runId}`], { stdout: (t) => (stdout += t), stderr: () => undefined, cwd: ROOT });
    expect(code).toBe(0);
    expect(stdout).toMatch(/^# BANRYE 검증 보고서 — run-/);
    expect((await main(['report', '--run', `${out}/runs/${runs[0]!.runId}`, '--lang', 'de'], { stdout: () => undefined, stderr: () => undefined, cwd: ROOT }))).toBe(3);
  });

  it('a port already in use is a configuration error, not an internal one', async () => {
    await expect(startUi({ root: ROOT, outputRoot: out, domains: DOMAINS, resolveTarget, port: ui.port })).rejects.toThrow(/already in use/);
  });

  it('a tampered run says so first, in the UI report and from the CLI', async () => {
    const runs = (await call('/api/runs')).json().runs as { runId: string }[];
    const runId = runs[runs.length - 1]!.runId;
    const reportPath = join(out, 'runs', runId, 'report.json');
    const original = await readFile(reportPath, 'utf8');
    const tampered = JSON.parse(original) as { rules: { exercisedChecks: number }[] };
    tampered.rules[0]!.exercisedChecks += 1; // a value change; whitespace alone would not alter the canonical hash
    await writeFile(reportPath, JSON.stringify(tampered, null, 2));
    try {
      expect((await call(`/api/runs/${runId}`)).json().audit.ok).toBe(false);
      const ko = (await call(`/api/runs/${runId}/report?lang=ko`)).text;
      expect(ko).toContain('증거 무결성 확인 실패');
      expect(ko).not.toMatch(/매니페스트에 기록된 해시와 일치합니다/);
      expect(await main(['report', '--run', join(out, 'runs', runId)], { stdout: () => undefined, stderr: () => undefined, cwd: ROOT })).toBe(1);
    } finally {
      await writeFile(reportPath, original);
    }
  });
});
