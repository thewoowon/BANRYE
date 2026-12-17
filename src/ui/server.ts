import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { isAbsolute, join, relative, resolve } from 'node:path';
import { ConfigError, describeError } from '../core/errors.js';
import type { AnyDomainPack } from '../domains/domain-pack.js';
import { readHistory } from '../application/history.js';
import { previewPlan } from '../application/plan-preview.js';
import { replayFinding } from '../application/replay.js';
import { runVerification } from '../application/verify.js';
import { engineVersion } from '../application/environment.js';
import { auditRun } from '../evidence/integrity.js';
import { findingSchema, manifestSchema, reportSchema } from '../evidence/schemas.js';
import { renderKoreanReport } from '../evidence/summary-ko.js';
import { DEFAULT_BUDGET, validateBudget } from '../planner/budget.js';
import { loadSpecFile } from '../specification/load.js';
import { loadScenarioPack } from '../specification/scenario-pack.js';
import { listTargets, type ResolveOptions, type TargetEntry } from '../targets/registry.js';

/**
 * `banrye ui` (ADR-0026): a thin local UI over the core commands. It decides nothing itself: every verdict,
 * status and file comes from verify / replay / history / audit, unchanged.
 *
 * Exposure is limited to this machine and this session:
 *   - listens on 127.0.0.1 only, and refuses requests whose Host is not this address (DNS rebinding);
 *   - every API call needs the session token printed at start (header X-Banrye-Token);
 *   - state-changing calls need Content-Type application/json and, if sent, a same-origin Origin;
 *   - ids and paths are validated; spec and target paths must stay inside the package root;
 *   - static files carry a strict Content-Security-Policy; the page renders evidence as text, never HTML.
 */
export interface UiOptions {
  readonly root: string;
  readonly outputRoot: string;
  readonly domains: ReadonlyMap<string, AnyDomainPack>;
  readonly resolveTarget: (ref: string, options?: ResolveOptions) => TargetEntry;
  readonly port?: number;
  readonly token?: string;
}

export interface UiServer {
  readonly url: string;
  readonly port: number;
  readonly token: string;
  close(): Promise<void>;
}

interface Job {
  readonly jobId: string;
  status: 'running' | 'finished' | 'failed';
  readonly startedAt: string;
  readonly target: string;
  readonly spec: string;
  readonly progress: string[];
  readonly controller: AbortController;
  cancelRequested: boolean;
  result: { runId: string; runDir: string; exitCode: number; outcome: string; executionStatus: string; terminationReason: string } | null;
  error: string | null;
}

const RUN_ID = /^run-[0-9A-Za-z]+-[0-9a-f]{8}$/;
const FINDING_ID = /^F\d{2,}-[A-Za-z0-9._-]{1,64}$/;
const MAX_BODY = 64 * 1024;
const MAX_PROGRESS = 300;
const STATIC: Readonly<Record<string, { file: string; type: string }>> = {
  '/': { file: 'index.html', type: 'text/html; charset=utf-8' },
  '/app.js': { file: 'app.js', type: 'text/javascript; charset=utf-8' },
  '/style.css': { file: 'style.css', type: 'text/css; charset=utf-8' },
};
const CSP = "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";

class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

export async function startUi(options: UiOptions): Promise<UiServer> {
  const token = options.token ?? randomBytes(24).toString('hex');
  const tokenBytes = Buffer.from(token);
  let port = 0;
  let job: Job | null = null;
  const { root } = options;

  const insideRoot = (input: unknown, what: string): string => {
    if (typeof input !== 'string' || input.length === 0 || input.length > 500) throw new HttpError(400, `${what} is required`);
    if (isAbsolute(input)) throw new HttpError(400, `${what} must be relative to the package root`);
    const abs = resolve(root, input);
    const rel = relative(root, abs);
    if (rel.startsWith('..') || isAbsolute(rel)) throw new HttpError(400, `${what} must stay inside the package root`);
    return abs;
  };
  const targetOf = (input: unknown): TargetEntry => {
    if (typeof input !== 'string' || input.length === 0 || input.length > 500) throw new HttpError(400, 'target is required');
    if (input.startsWith('container:')) insideRoot(input.slice('container:'.length), 'container manifest');
    return options.resolveTarget(input, { root });
  };
  const runRequest = async (body: Record<string, unknown>) => {
    const target = targetOf(body['target']);
    const specPath = insideRoot(body['spec'], 'spec');
    if (!specPath.endsWith('.json')) throw new HttpError(400, 'spec must be a .json file');
    const spec = await loadSpecFile(specPath, options.domains);
    const domain = options.domains.get(spec.pack.domain);
    if (!domain) throw new ConfigError(`unknown domain ${spec.pack.domain}`);
    const b = (body['budget'] ?? {}) as Record<string, unknown>;
    const int = (name: string, fallback: number) => {
      const v = b[name];
      if (v === undefined || v === null || v === '') return fallback;
      if (typeof v !== 'number' || !Number.isSafeInteger(v)) throw new HttpError(400, `budget.${name} must be an integer`);
      return v;
    };
    const budget = validateBudget({
      seed: int('seed', DEFAULT_BUDGET.seed),
      maxTrials: int('maxTrials', DEFAULT_BUDGET.maxTrials),
      maxSteps: int('maxSteps', DEFAULT_BUDGET.maxSteps),
      maxDurationMs: int('maxDurationMs', DEFAULT_BUDGET.maxDurationMs),
      maxShrinkAttempts: int('maxShrinkAttempts', DEFAULT_BUDGET.maxShrinkAttempts),
    });
    const strategy = body['strategy'] ?? 'all';
    if (strategy !== 'all' && strategy !== 'targeted' && strategy !== 'seeded') throw new HttpError(400, 'strategy must be all, targeted or seeded');
    const packPath = body['scenarios'] === undefined || body['scenarios'] === '' ? null : insideRoot(body['scenarios'], 'scenarios');
    const scenarioPack = packPath ? await loadScenarioPack(packPath, domain, spec.pack) : undefined;
    return { target, spec, domain, budget, strategies: { targeted: strategy !== 'seeded', seeded: strategy !== 'targeted' }, ...(scenarioPack ? { scenarioPack } : {}) };
  };
  const runDirOf = (runId: string): string => {
    if (!RUN_ID.test(runId)) throw new HttpError(400, 'invalid run id');
    const dir = join(options.outputRoot, 'runs', runId);
    if (!existsSync(join(dir, 'manifest.json'))) throw new HttpError(404, `run ${runId} not found`);
    return dir;
  };
  const findingPathOf = (runId: string, findingId: string): string => {
    if (!FINDING_ID.test(findingId)) throw new HttpError(400, 'invalid finding id');
    const path = join(runDirOf(runId), 'findings', `${findingId}.json`);
    if (!existsSync(path)) throw new HttpError(404, `finding ${findingId} not found`);
    return path;
  };
  const readRun = async (runId: string) => {
    const dir = runDirOf(runId);
    const audit = await auditRun(dir);
    const manifest = manifestSchema.parse(JSON.parse(await readFile(join(dir, 'manifest.json'), 'utf8')));
    const report = reportSchema.parse(JSON.parse(await readFile(join(dir, 'report.json'), 'utf8')));
    const findings = [];
    for (const f of report.findings) findings.push(findingSchema.parse(JSON.parse(await readFile(join(dir, f.path), 'utf8'))));
    return { dir, audit, manifest, report, findings };
  };
  const jobView = (j: Job | null) =>
    j && { jobId: j.jobId, status: j.status, startedAt: j.startedAt, target: j.target, spec: j.spec, progress: j.progress, cancelRequested: j.cancelRequested, result: j.result, error: j.error };

  const api = async (method: string, path: string, query: URLSearchParams, body: Record<string, unknown>): Promise<{ status?: number; json?: unknown; text?: { body: string; type: string; filename: string } }> => {
    if (method === 'GET' && path === '/api/status') {
      return { json: { engine: engineVersion(root), outputRoot: options.outputRoot, job: jobView(job) } };
    }
    if (method === 'GET' && path === '/api/targets') {
      return { json: { fixtures: listTargets().map((t) => ({ ref: t.ref, domain: t.domain, description: t.description })), note: 'Container targets: enter container:<manifest path>; only approved manifests run (banrye target approve).' } };
    }
    if (method === 'GET' && path === '/api/specs') {
      const specs: { path: string; id: string; version: string; domain: string; rules: number; approved: number }[] = [];
      const fixturesDir = join(root, 'fixtures');
      for (const name of existsSync(fixturesDir) ? (await readdir(fixturesDir)).sort() : []) {
        const p = join(fixturesDir, name, 'spec.json');
        if (!existsSync(p)) continue;
        try {
          const s = await loadSpecFile(p, options.domains);
          specs.push({ path: relative(root, p).split('\\').join('/'), id: s.pack.id, version: s.pack.version, domain: s.pack.domain, rules: s.pack.rules.length, approved: s.pack.rules.filter((r) => r.approval === 'approved').length });
        } catch {
          // an unreadable spec is simply not offered
        }
      }
      return { json: { specs } };
    }
    if (method === 'POST' && path === '/api/plan') {
      return { json: previewPlan(await runRequest(body)) };
    }
    if (method === 'POST' && path === '/api/jobs') {
      if (job?.status === 'running') throw new HttpError(409, 'a verification is already running (one at a time)');
      const req = await runRequest(body);
      const current: Job = {
        jobId: randomBytes(4).toString('hex'),
        status: 'running',
        startedAt: new Date().toISOString(),
        target: req.target.ref,
        spec: `${req.spec.pack.id}@${req.spec.pack.version}`,
        progress: [],
        controller: new AbortController(),
        cancelRequested: false,
        result: null,
        error: null,
      };
      job = current;
      void runVerification({
        ...req,
        stopOnFirstViolation: false,
        outputRoot: options.outputRoot,
        signal: current.controller.signal,
        progress: (line) => {
          current.progress.push(line);
          if (current.progress.length > MAX_PROGRESS) current.progress.splice(0, current.progress.length - MAX_PROGRESS);
        },
      }).then(
        (o) => {
          current.status = 'finished';
          current.result = { runId: o.runId, runDir: o.runDir, exitCode: o.exitCode, outcome: o.report.outcome, executionStatus: o.report.executionStatus, terminationReason: o.report.terminationReason };
        },
        (error: unknown) => {
          current.status = 'failed';
          current.error = describeError(error);
        },
      );
      return { status: 202, json: jobView(current) };
    }
    if (method === 'GET' && path === '/api/jobs/current') return { json: { job: jobView(job) } };
    if (method === 'POST' && path === '/api/jobs/current/cancel') {
      if (job?.status !== 'running') throw new HttpError(409, 'no verification is running');
      job.cancelRequested = true;
      job.controller.abort();
      return { json: jobView(job) };
    }
    if (method === 'GET' && path === '/api/runs') {
      const h = await readHistory({ root, outputRoot: options.outputRoot, domains: options.domains, resolveTarget: (ref) => options.resolveTarget(ref, { root, requireApproval: false }) });
      return { json: { runs: h.runs, unreadable: h.unreadable, summary: h.summary } };
    }
    if (method === 'GET' && path === '/api/history') {
      const specPath = insideRoot(query.get('spec'), 'spec');
      const target = query.get('target') ?? '';
      targetOf(target);
      const h = await readHistory({ root, outputRoot: options.outputRoot, domains: options.domains, resolveTarget: (ref) => options.resolveTarget(ref, { root, requireApproval: false }), specPath, target });
      return { json: h.evidence };
    }
    if (method === 'GET' && path === '/api/compare') {
      const a = await readRun(query.get('a') ?? '');
      const b = await readRun(query.get('b') ?? '');
      const ids = [...new Set([...a.report.rules.map((r) => r.ruleId), ...b.report.rules.map((r) => r.ruleId)])];
      const side = (run: typeof a) => ({ runId: run.report.runId, target: run.manifest.target.ref, spec: `${run.manifest.spec.id}@${run.manifest.spec.version}`, specHash: run.manifest.spec.hash, outcome: run.report.outcome, integrity: run.audit.ok, budget: run.manifest.budget });
      return {
        json: {
          a: side(a),
          b: side(b),
          rules: ids.map((id) => {
            const ra = a.report.rules.find((r) => r.ruleId === id);
            const rb = b.report.rules.find((r) => r.ruleId === id);
            return { ruleId: id, a: ra ? { status: ra.status, checks: ra.exercisedChecks } : null, b: rb ? { status: rb.status, checks: rb.exercisedChecks } : null, changed: ra?.status !== rb?.status };
          }),
        },
      };
    }
    const runMatch = /^\/api\/runs\/([^/]+)(?:\/(report|findings\/([^/]+)(\/replay)?))?$/.exec(path);
    if (runMatch) {
      const runId = decodeURIComponent(runMatch[1] as string);
      if (method === 'GET' && runMatch[2] === undefined) {
        const r = await readRun(runId);
        return { json: { audit: r.audit, manifest: r.manifest, report: r.report, findings: r.findings.map((f) => ({ findingId: f.findingId, rule: f.rule, verdict: f.minimized.verdict, minimized: f.minimized.actions, originalLength: f.shrink.originalLength, shrinkStatus: f.shrink.status, replay: f.replay, origin: f.origin })) } };
      }
      if (method === 'GET' && runMatch[2] === 'report') {
        const r = await readRun(runId);
        const lang = query.get('lang') ?? 'ko';
        if (lang === 'ko') return { text: { body: renderKoreanReport(r.manifest, r.report, r.findings, r.audit), type: 'text/markdown; charset=utf-8', filename: `${runId}.ko.md` } };
        if (lang === 'en') return { text: { body: await readFile(join(r.dir, 'summary.md'), 'utf8'), type: 'text/markdown; charset=utf-8', filename: `${runId}.summary.md` } };
        throw new HttpError(400, 'lang must be ko or en');
      }
      const findingId = decodeURIComponent(runMatch[3] ?? '');
      if (method === 'GET' && runMatch[3] !== undefined && runMatch[4] === undefined) {
        return { json: JSON.parse(await readFile(findingPathOf(runId, findingId), 'utf8')) as unknown };
      }
      if (method === 'POST' && runMatch[4] !== undefined) {
        const outcome = await replayFinding({ findingPath: findingPathOf(runId, findingId), outputRoot: options.outputRoot, domains: options.domains, resolveTarget: (ref) => options.resolveTarget(ref, { root }) });
        return { json: { replayDir: outcome.replayDir, exitCode: outcome.exitCode, result: outcome.record.result, compatibility: outcome.record.compatibility } };
      }
    }
    throw new HttpError(404, 'not found');
  };

  const send = (res: ServerResponse, status: number, body: string, type: string, extra: Record<string, string> = {}) => {
    res.writeHead(status, {
      'Content-Type': type,
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
      'Content-Security-Policy': CSP,
      'X-Frame-Options': 'DENY',
      ...extra,
    });
    res.end(body);
  };
  const sendJson = (res: ServerResponse, status: number, value: unknown) => send(res, status, JSON.stringify(value), 'application/json; charset=utf-8');

  const readBody = (req: IncomingMessage): Promise<string> =>
    new Promise((ok, fail) => {
      let size = 0;
      const chunks: Buffer[] = [];
      req.on('data', (c: Buffer) => {
        size += c.length;
        if (size > MAX_BODY) {
          // Answer 413 and discard the rest; destroying the socket would leave the client without a reply.
          req.removeAllListeners('data');
          req.resume();
          fail(new HttpError(413, 'request body too large'));
        } else chunks.push(c);
      });
      req.on('end', () => ok(Buffer.concat(chunks).toString('utf8')));
      req.on('error', fail);
    });

  const handle = async (req: IncomingMessage, res: ServerResponse) => {
    const host = req.headers.host ?? '';
    if (host !== `127.0.0.1:${port}` && host !== `localhost:${port}`) throw new HttpError(403, 'unexpected Host header');
    const url = new URL(req.url ?? '/', `http://127.0.0.1:${port}`);
    const method = req.method ?? 'GET';
    const asset = STATIC[url.pathname];
    if (method === 'GET' && asset) {
      send(res, 200, await readFile(join(root, 'ui', asset.file), 'utf8'), asset.type);
      return;
    }
    if (!url.pathname.startsWith('/api/')) throw new HttpError(404, 'not found');
    const given = Buffer.from(String(req.headers['x-banrye-token'] ?? ''));
    if (given.length !== tokenBytes.length || !timingSafeEqual(given, tokenBytes)) throw new HttpError(401, 'missing or wrong session token');
    let body: Record<string, unknown> = {};
    if (method === 'POST') {
      const origin = req.headers.origin;
      if (origin !== undefined && origin !== `http://127.0.0.1:${port}` && origin !== `http://localhost:${port}`) throw new HttpError(403, 'cross-origin request refused');
      if (!(req.headers['content-type'] ?? '').startsWith('application/json')) throw new HttpError(415, 'Content-Type must be application/json');
      const raw = await readBody(req);
      try {
        const parsed = raw.length === 0 ? {} : (JSON.parse(raw) as unknown);
        if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) throw new Error('not an object');
        body = parsed as Record<string, unknown>;
      } catch {
        throw new HttpError(400, 'body must be a JSON object');
      }
    } else if (method !== 'GET') throw new HttpError(405, 'method not allowed');
    const out = await api(method, url.pathname, url.searchParams, body);
    if (out.text) send(res, 200, out.text.body, out.text.type, { 'Content-Disposition': `attachment; filename="${out.text.filename}"` });
    else sendJson(res, out.status ?? 200, out.json);
  };

  const server: Server = createServer((req, res) => {
    handle(req, res).catch((error: unknown) => {
      const status = error instanceof HttpError ? error.status : error instanceof ConfigError ? 400 : 500;
      const message = error instanceof HttpError || error instanceof ConfigError ? error.message : `internal error: ${describeError(error)}`;
      if (!res.headersSent) sendJson(res, status, { error: message });
      else res.end();
    });
  });
  await new Promise<void>((ok, fail) => {
    server.once('error', (error: NodeJS.ErrnoException) =>
      fail(error.code === 'EADDRINUSE' ? new ConfigError(`port ${options.port ?? 0} on 127.0.0.1 is already in use`) : error),
    );
    server.listen(options.port ?? 0, '127.0.0.1', () => ok());
  });
  const address = server.address();
  port = typeof address === 'object' && address !== null ? address.port : 0;
  return {
    url: `http://127.0.0.1:${port}/#token=${token}`,
    port,
    token,
    close: () =>
      new Promise<void>((ok) => {
        job?.controller.abort();
        server.closeAllConnections();
        server.close(() => ok());
      }),
  };
}
