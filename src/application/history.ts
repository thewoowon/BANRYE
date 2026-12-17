import { existsSync } from 'node:fs';
import { readFile, readdir } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { canonicalHash } from '../core/canonical-json.js';
import { ConfigError, describeError } from '../core/errors.js';
import { ruleContentHash } from '../core/rule-hash.js';
import type { AnyDomainPack } from '../domains/domain-pack.js';
import { auditRun } from '../evidence/integrity.js';
import { manifestSchema, replayRecordSchema, reportSchema, type Manifest, type Report } from '../evidence/schemas.js';
import { resolveRuleAuthority } from '../oracle/registry.js';
import { loadSpecFile } from '../specification/load.js';
import type { TargetEntry } from '../targets/registry.js';
import { contentHash, fileHash, hashCodeTree, recordedPath } from './environment.js';

/**
 * Verification memory (ADR-0021). Evidence is append-only and is never edited: whether a run still describes
 * the current engine, target, spec and dependencies is decided when it is read, from the identities the run
 * recorded. Read-only: this module writes nothing.
 */
export const HISTORY_SCHEMA = 'banrye.history/v1';

export type DependencyName = 'engine' | 'target' | 'spec' | 'domain-contract' | 'lockfile';
export interface Dependency {
  readonly name: DependencyName;
  readonly recorded: string | null;
  readonly current: string | null;
  /** `unavailable`: the recorded or the current identity cannot be determined (missing file, unknown target...). */
  readonly state: 'same' | 'changed' | 'unavailable';
  readonly note: string | null;
}

/**
 * `current`: integrity verified and every dependency the same. `stale`: some dependency changed.
 * `unverifiable`: integrity problems, or a dependency cannot be compared (and none is known to have changed).
 */
export type Freshness = 'current' | 'stale' | 'unverifiable';

export interface RunEntry {
  readonly runId: string;
  readonly runDir: string;
  readonly startedAt: string;
  readonly target: string;
  readonly spec: { readonly path: string; readonly id: string; readonly version: string };
  readonly executionStatus: string;
  readonly outcome: string | null;
  readonly exitCode: number;
  readonly integrity: { readonly ok: boolean; readonly issues: number };
  readonly dependencies: readonly Dependency[];
  readonly freshness: Freshness;
  readonly reasons: readonly string[];
}

export interface FindingEvidence {
  readonly findingId: string;
  /** Replay state recorded when the finding was produced. */
  readonly replayAtRun: string;
  /** Most recent separate `banrye replay` of this finding, if any. */
  readonly latestReplay: { readonly replayId: string; readonly createdAt: string; readonly state: string } | null;
}

export interface RuleEvidence {
  readonly runId: string;
  readonly startedAt: string;
  readonly status: string;
  readonly exercisedChecks: number;
  readonly violations: number;
  readonly inconclusive: number;
  readonly findings: readonly FindingEvidence[];
  /**
   * Action kinds at the steps where the rule reached a verdict, with the target's operation for that kind
   * when the target declares one (container targets). Null when the report predates ADR-0025.
   */
  readonly exercisedBy: readonly { readonly action: string; readonly checks: number; readonly operation: string | null }[] | null;
  /** Targeted scenarios whose trial exercised the rule. Null when the report predates ADR-0025. */
  readonly scenarios: readonly string[] | null;
  readonly freshness: Freshness;
  readonly reasons: readonly string[];
}

export interface RuleMemory {
  readonly ruleId: string;
  readonly title: string;
  readonly source: { readonly kind: string; readonly ref: string };
  readonly authority: 'approved' | 'unapproved';
  readonly approvalNote: string | null;
  readonly contentHash: string;
  /** Latest evidence that is current for this rule's present content. */
  readonly current: RuleEvidence | null;
  /** Latest evidence of any freshness, when it is not the current one. */
  readonly latest: RuleEvidence | null;
}

export interface History {
  readonly schemaVersion: typeof HISTORY_SCHEMA;
  readonly outputRoot: string;
  readonly runs: readonly RunEntry[];
  readonly unreadable: readonly { readonly runDir: string; readonly problem: string }[];
  readonly summary: { readonly runs: number; readonly current: number; readonly stale: number; readonly unverifiable: number };
  readonly evidence: {
    readonly spec: { readonly path: string; readonly id: string; readonly version: string; readonly hash: string };
    readonly target: string;
    readonly rules: readonly RuleMemory[];
    readonly summary: {
      readonly approvedRules: number;
      readonly withCurrentEvidence: number;
      readonly currentViolations: readonly string[];
      readonly withoutCurrentEvidence: readonly string[];
    };
    readonly note: string;
  } | null;
}

function compare(name: DependencyName, recorded: string | null, current: string | null, note: string | null = null): Dependency {
  const state = recorded === null || current === null ? 'unavailable' : recorded === current ? 'same' : 'changed';
  return { name, recorded, current, state, note };
}

function freshnessOf(integrityOk: boolean, deps: readonly Dependency[]): { freshness: Freshness; reasons: string[] } {
  const reasons: string[] = [];
  if (!integrityOk) reasons.push('integrity problems (see banrye audit)');
  for (const d of deps) {
    if (d.state === 'changed') reasons.push(`${d.name} changed`);
    else if (d.state === 'unavailable') reasons.push(`${d.name} not comparable${d.note ? ` (${d.note})` : ''}`);
  }
  const changed = deps.some((d) => d.state === 'changed');
  const freshness: Freshness = changed ? 'stale' : reasons.length > 0 ? 'unverifiable' : 'current';
  return { freshness, reasons };
}

/** Current identities, computed once per history call. */
class CurrentState {
  readonly #engine = new Map<string, Promise<string | null>>();
  readonly #target = new Map<string, Promise<{ hash: string | null; note: string | null }>>();
  readonly #spec = new Map<string, Promise<string | null>>();
  #lock: Promise<string | null> | undefined;

  constructor(
    private readonly root: string,
    private readonly domains: ReadonlyMap<string, AnyDomainPack>,
    private readonly resolveTarget: (ref: string) => TargetEntry,
  ) {}

  /** Hash of the engine code now at the run's recorded code root (`src` = .ts, `dist/src` = .js). */
  engine(codeRoot: string): Promise<string | null> {
    let p = this.#engine.get(codeRoot);
    if (!p) {
      const ext = codeRoot.startsWith('dist') ? '.js' : '.ts';
      p = hashCodeTree(join(this.root, codeRoot), ext).then((t) => (t.files > 0 ? t.hash : null));
      this.#engine.set(codeRoot, p);
    }
    return p;
  }

  /** The target's declared operation per action kind, or null (in-process fixture, or not resolvable). */
  operations(ref: string): Readonly<Record<string, string>> | null {
    try {
      return this.resolveTarget(ref).operations ?? null;
    } catch {
      return null;
    }
  }

  target(ref: string): Promise<{ hash: string | null; note: string | null }> {
    let p = this.#target.get(ref);
    if (!p) {
      p = (async () => {
        let entry: TargetEntry;
        try {
          entry = this.resolveTarget(ref);
        } catch (error) {
          return { hash: null, note: `target no longer resolvable: ${describeError(error, 200)}` };
        }
        const hashed = await contentHash(this.root, entry.sourceFiles);
        return { hash: hashed.hash, note: hashed.hash === null ? 'a target source file is missing' : null };
      })();
      this.#target.set(ref, p);
    }
    return p;
  }

  spec(path: string): Promise<string | null> {
    let p = this.#spec.get(path);
    if (!p) {
      p = readFile(resolve(this.root, path), 'utf8') // resolve: runs before report §18.6 recorded absolute paths
        .then((text) => canonicalHash(JSON.parse(text) as unknown))
        .catch(() => null);
      this.#spec.set(path, p);
    }
    return p;
  }

  contract(domain: string): string | null {
    return this.domains.get(domain)?.contractVersion ?? null;
  }

  lock(): Promise<string | null> {
    this.#lock ??= fileHash(join(this.root, 'pnpm-lock.yaml'));
    return this.#lock;
  }
}

interface LoadedRun {
  readonly entry: RunEntry;
  readonly manifest: Manifest;
  readonly report: Report | null;
  /** Dependencies other than the spec file (rule evidence checks rule content instead). */
  readonly ruleLevel: { readonly freshness: Freshness; readonly reasons: readonly string[] };
}

async function readJson(path: string): Promise<unknown> {
  return JSON.parse(await readFile(path, 'utf8')) as unknown;
}

async function loadReplays(outputRoot: string): Promise<Map<string, FindingEvidence['latestReplay']>> {
  const latest = new Map<string, NonNullable<FindingEvidence['latestReplay']>>();
  const dir = join(outputRoot, 'replays');
  if (!existsSync(dir)) return latest;
  for (const name of await readdir(dir)) {
    const parsed = replayRecordSchema.safeParse(await readJson(join(dir, name, 'replay.json')).catch(() => null));
    if (!parsed.success) continue;
    const r = parsed.data;
    const key = `${r.source.runId}/${r.source.findingId}`;
    const prev = latest.get(key);
    if (!prev || prev.createdAt < r.createdAt) latest.set(key, { replayId: r.replayId, createdAt: r.createdAt, state: r.result.state });
  }
  return latest;
}

export async function readHistory(args: {
  root: string;
  outputRoot: string;
  domains: ReadonlyMap<string, AnyDomainPack>;
  resolveTarget: (ref: string) => TargetEntry;
  /** Current spec and target: adds the rule-to-evidence map. Both or neither. */
  specPath?: string;
  target?: string;
}): Promise<History> {
  if ((args.specPath === undefined) !== (args.target === undefined)) {
    throw new ConfigError('the rule evidence map needs both --spec <path> and --target <ref>');
  }
  const now = new CurrentState(args.root, args.domains, args.resolveTarget);
  const runsDir = join(args.outputRoot, 'runs');
  const names = existsSync(runsDir) ? (await readdir(runsDir)).filter((n) => n.startsWith('run-')).sort() : [];
  const loaded: LoadedRun[] = [];
  const unreadable: History['unreadable'][number][] = [];
  for (const name of names) {
    const runDir = join(runsDir, name);
    const manifestRaw = await readJson(join(runDir, 'manifest.json')).catch((error: unknown) => ({ __error: describeError(error, 200) }));
    const parsed = manifestSchema.safeParse(manifestRaw);
    if (!parsed.success) {
      unreadable.push({ runDir: recordedPath(args.root, runDir), problem: (manifestRaw as { __error?: string }).__error ?? 'not a banrye.manifest/v2 run (older or foreign format)' });
      continue;
    }
    const m = parsed.data;
    const reportParsed = reportSchema.safeParse(await readJson(join(runDir, 'report.json')).catch(() => null));
    const report = reportParsed.success ? reportParsed.data : null;
    const audit = await auditRun(runDir);
    const target = await now.target(m.target.ref);
    const others = [
      compare('engine', m.engine.codeHash, await now.engine(m.engine.codeRoot), `code root ${m.engine.codeRoot}`),
      compare('target', m.target.contentHash, target.hash, target.note),
      compare('domain-contract', m.domain.contractVersion, now.contract(m.domain.id)),
      compare('lockfile', m.dependencies.lockHash, await now.lock()),
    ].map((d) => (d.state === 'same' ? { ...d, note: null } : d));
    const spec = compare('spec', m.spec.hash, await now.spec(m.spec.path), (await now.spec(m.spec.path)) === null ? `spec file ${m.spec.path} not readable` : null);
    const integrityOk = audit.ok && report !== null;
    const runLevel = freshnessOf(integrityOk, [...others, spec]);
    loaded.push({
      manifest: m,
      report,
      ruleLevel: freshnessOf(integrityOk, others),
      entry: {
        runId: m.runId,
        runDir: recordedPath(args.root, runDir),
        startedAt: m.startedAt,
        target: m.target.ref,
        spec: { path: m.spec.path, id: m.spec.id, version: m.spec.version },
        executionStatus: m.executionStatus,
        outcome: report?.outcome ?? null,
        exitCode: m.exitCode,
        integrity: { ok: integrityOk, issues: audit.issues.length + (report === null ? 1 : 0) },
        dependencies: [others[0]!, others[1]!, spec, others[2]!, others[3]!],
        freshness: runLevel.freshness,
        reasons: runLevel.reasons,
      },
    });
  }
  loaded.sort((a, b) => (a.manifest.startedAt < b.manifest.startedAt ? 1 : a.manifest.startedAt > b.manifest.startedAt ? -1 : 0));
  const runs = loaded.map((l) => l.entry);
  const count = (f: Freshness) => runs.filter((r) => r.freshness === f).length;

  let evidence: History['evidence'] = null;
  if (args.specPath !== undefined && args.target !== undefined) {
    const spec = await loadSpecFile(args.specPath, args.domains);
    const domain = args.domains.get(spec.pack.domain);
    if (!domain) throw new ConfigError(`unknown domain ${spec.pack.domain}`);
    const authority = resolveRuleAuthority(spec.pack.rules, domain.oracles);
    const approvedIds = new Set(authority.authoritative.map((a) => a.rule.id));
    const replays = await loadReplays(args.outputRoot);
    const forTarget = loaded.filter((l) => l.manifest.target.ref === args.target && l.report !== null);
    const operations = now.operations(args.target);
    const rules: RuleMemory[] = spec.pack.rules.map((rule) => {
      const hash = ruleContentHash(rule);
      const items: RuleEvidence[] = [];
      for (const l of forTarget) {
        const r = l.report!.rules.find((x) => x.ruleId === rule.id && x.status !== 'unapproved');
        if (!r) continue;
        const reasons = [...l.ruleLevel.reasons];
        let freshness = l.ruleLevel.freshness;
        if (r.contentHash !== undefined) {
          if (r.contentHash !== hash) {
            reasons.push('rule content changed since the run');
            freshness = 'stale';
          }
        } else if (l.manifest.spec.hash !== spec.hash) {
          reasons.push('rule content at run time not recorded (run predates ADR-0021) and the spec differs');
          if (freshness === 'current') freshness = 'unverifiable';
        }
        items.push({
          runId: l.manifest.runId,
          startedAt: l.manifest.startedAt,
          status: r.status,
          exercisedChecks: r.exercisedChecks,
          violations: r.counts.violated,
          inconclusive: r.counts.inconclusive,
          findings: r.findingIds.map((findingId) => ({
            findingId,
            replayAtRun: l.report!.findings.find((f) => f.findingId === findingId)?.replayState ?? 'not_attempted',
            latestReplay: replays.get(`${l.manifest.runId}/${findingId}`) ?? null,
          })),
          exercisedBy: r.exercisedByAction === undefined ? null : Object.entries(r.exercisedByAction).map(([action, checks]) => ({ action, checks, operation: operations?.[action] ?? null })),
          scenarios: r.exercisingScenarios ?? null,
          freshness,
          reasons,
        });
      }
      const current = items.find((i) => i.freshness === 'current') ?? null;
      const latest = items[0] ?? null;
      return {
        ruleId: rule.id,
        title: rule.title,
        source: { kind: rule.source.kind, ref: rule.source.ref },
        authority: approvedIds.has(rule.id) ? 'approved' : 'unapproved',
        approvalNote: authority.reasons.get(rule.id) ?? null,
        contentHash: hash,
        current,
        latest: latest !== null && latest !== current ? latest : null,
      };
    });
    const approved = rules.filter((r) => r.authority === 'approved');
    evidence = {
      spec: { path: recordedPath(args.root, args.specPath), id: spec.pack.id, version: spec.pack.version, hash: spec.hash },
      target: args.target,
      rules,
      summary: {
        approvedRules: approved.length,
        withCurrentEvidence: approved.filter((r) => r.current !== null).length,
        currentViolations: approved.filter((r) => r.current?.status === 'violation_observed').map((r) => r.ruleId),
        withoutCurrentEvidence: approved.filter((r) => r.current === null).map((r) => r.ruleId),
      },
      note:
        'Current evidence is what the latest current run observed within its recorded bounds. no_violation_observed is not proof of absence of defects. ' +
        'Rule evidence ignores changes to other rules of the spec; it requires the same engine code, target content (including the adapter), domain contract, lockfile and rule content.',
    };
  }
  return {
    schemaVersion: HISTORY_SCHEMA,
    outputRoot: recordedPath(args.root, args.outputRoot),
    runs,
    unreadable,
    summary: { runs: runs.length, current: count('current'), stale: count('stale'), unverifiable: count('unverifiable') },
    evidence,
  };
}
