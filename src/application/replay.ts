import { readFile } from 'node:fs/promises';
import { basename, dirname, join, resolve } from 'node:path';
import type { Rule } from '../core/types.js';
import { ConfigError, describeError } from '../core/errors.js';
import { canonicalHash } from '../core/canonical-json.js';
import type { AnyDomainPack } from '../domains/domain-pack.js';
import { resolveRuleAuthority } from '../oracle/registry.js';
import { FINDING_SCHEMA, findingSchema, manifestSchema, REPLAY_SCHEMA, type ReplayRecord, type ReplayResult } from '../evidence/schemas.js';
import { createExclusiveDir, newArtifactId, replayDirectory, writeJsonExclusive } from '../evidence/store.js';
import type { TargetEntry } from '../targets/registry.js';
import { contentHash, engineCodeIdentity, engineVersion, findPackageRoot, runtimeInfo } from './environment.js';
import { replayTrace } from './reproduce.js';
import { EXIT } from './outcome.js';
import { entryFor, writeTargetLogs, type LogEntry } from './target-logs.js';

export interface ReplayRequest {
  readonly findingPath: string;
  readonly outputRoot: string;
  readonly domains: ReadonlyMap<string, AnyDomainPack>;
  readonly resolveTarget: (ref: string) => TargetEntry;
  readonly trace?: 'minimized' | 'original';
  readonly timeoutMs?: number;
}

export interface ReplayOutcome {
  readonly replayDir: string;
  readonly record: ReplayRecord;
  readonly exitCode: number;
}

/**
 * Exact replay of a stored finding in a fresh session. The original run is never
 * modified; a new replay artifact is written under <out>/replays/<id>/.
 *
 * Exit codes: 1 = violation reproduced; 0 = replay executed, not reproduced;
 * 2 = blocked (integrity mismatch, incompatible engine/target/domain/oracle, or
 * replay could not conclude); 3 = unreadable/invalid finding.
 */
export async function replayFinding(request: ReplayRequest): Promise<ReplayOutcome> {
  const findingPath = resolve(request.findingPath);
  let raw: unknown;
  try {
    raw = JSON.parse(await readFile(findingPath, 'utf8'));
  } catch (error) {
    throw new ConfigError(`cannot read finding ${findingPath}: ${describeError(error)}`);
  }
  const declared = (raw as { schemaVersion?: unknown } | null)?.schemaVersion;
  if (typeof declared === 'string' && declared.startsWith('banrye.finding/') && declared !== FINDING_SCHEMA) {
    throw new ConfigError(
      `${findingPath} uses ${declared}; this engine replays ${FINDING_SCHEMA} only. Evidence from another engine generation cannot be replayed exactly; run verify again to create new evidence.`,
    );
  }
  const parsed = findingSchema.safeParse(raw);
  if (!parsed.success) throw new ConfigError(`${findingPath} is not a valid ${FINDING_SCHEMA} artifact`);
  const finding = parsed.data;
  const findingHash = canonicalHash(raw);

  // Integrity: compare against the run manifest when the finding sits in its run directory.
  let integrity: ReplayRecord['source']['integrity'] = 'manifest_unavailable';
  const runDir = dirname(dirname(findingPath));
  try {
    const manifest = manifestSchema.parse(JSON.parse(await readFile(join(runDir, 'manifest.json'), 'utf8')));
    const listed = manifest.artifacts.find((a) => a.path === `findings/${basename(findingPath)}`);
    if (manifest.runId === finding.runId && listed) integrity = listed.sha256 === findingHash ? 'verified_against_manifest' : 'mismatch';
  } catch {
    integrity = 'manifest_unavailable';
  }

  const root = findPackageRoot();
  const compatibility: ReplayRecord['compatibility'] = [];
  const check = (field: string, recorded: string | null, current: string | null) =>
    compatibility.push({ field, recorded, current, match: recorded === current });

  const version = engineVersion(root);
  const code = await engineCodeIdentity(root);
  check('engine.version', finding.engine.version, version);
  check('engine.codeHash', finding.engine.codeHash, code.codeHash);
  const domain = request.domains.get(finding.domain.id);
  check('domain.contractVersion', `${finding.domain.id}@${finding.domain.contractVersion}`, domain ? `${domain.id}@${domain.contractVersion}` : null);
  let target: TargetEntry | null = null;
  try {
    target = request.resolveTarget(finding.target.ref);
  } catch {
    target = null;
  }
  const currentHash = target ? (await contentHash(root, target.sourceFiles)).hash : null;
  check('target.contentHash', finding.target.contentHash, currentHash);
  const oracle = domain?.oracles.get(finding.rule.oracleId);
  check('rule.oracleId', finding.rule.oracleId, oracle ? oracle.id : null);
  check('initialStateHash', finding.initialStateHash, canonicalHash(finding.initialState));

  const blockers: string[] = [];
  if (integrity === 'mismatch') blockers.push('finding content does not match the hash recorded in its run manifest');
  for (const c of compatibility) if (!c.match) blockers.push(`incompatible ${c.field}: recorded ${c.recorded}, current ${c.current}`);
  if (finding.target.contentHash === null) blockers.push('recorded target content hash unavailable; exact replay cannot be established');
  if (finding.engine.codeHash === null) blockers.push('recorded engine code hash unavailable; exact replay cannot be established');

  const traceKind = request.trace ?? 'minimized';
  const trace = traceKind === 'minimized' ? finding.minimized : finding.original;
  let result: ReplayResult;
  let steps: unknown[] = [];
  let logEntry: LogEntry | null = null;
  if (blockers.length > 0 || !domain || !target || !oracle) {
    result = {
      state: 'blocked',
      freshSession: null,
      trialStatus: null,
      sameRuleViolated: false,
      sameStepIndex: false,
      observationsIdentical: false,
      observationsHash: null,
      detail: `exact replay refused: ${blockers.join('; ') || 'missing domain/target/oracle'}`,
    };
  } else {
    // Re-bind the rule exactly as recorded (oracle + params), approved by the recorded approval record.
    // The finding stores only part of the rule, so a content binding (ADR-0020 ruleHash) cannot be
    // re-derived here; it was checked when the finding was produced, and the finding is integrity-checked.
    const { ruleHash: _bound, ...recordedApproval } = finding.rule.approvalRecord as NonNullable<Rule['approvalRecord']>;
    const rule: Rule = {
      id: finding.rule.id,
      version: finding.rule.version,
      title: finding.rule.title,
      statement: finding.rule.statement,
      approval: 'approved',
      approvalRecord: recordedApproval,
      source: { kind: 'document', ref: `finding ${finding.findingId}` },
      oracleId: finding.rule.oracleId,
      params: (finding.rule.params ?? {}) as Record<string, unknown>,
      assumptions: [],
      requiredEvidence: [],
    };
    const authority = resolveRuleAuthority([rule], domain.oracles);
    const adapter = target.createAdapter();
    let replay: Awaited<ReturnType<typeof replayTrace>>;
    try {
      replay = await replayTrace(
      {
        adapter,
        domain,
        rules: authority.authoritative,
        initial: finding.initialState,
        deadline: Date.now() + (request.timeoutMs ?? 30_000),
      },
      trace,
      rule.id,
    );
    } finally {
      await adapter.dispose?.();
    }
    result = replay.result;
    steps = replay.trial.steps.map((s) => ({ ...s }));
    logEntry = entryFor(`${finding.findingId}.replay`, replay.trial);
  }

  const exitCode = result.state === 'reproduced' ? EXIT.VIOLATION : result.state === 'not_reproduced' ? EXIT.CLEAN : EXIT.INCOMPLETE;
  const replayId = newArtifactId('replay');
  const replayDir = replayDirectory(request.outputRoot, replayId);
  await createExclusiveDir(replayDir);
  const record: ReplayRecord = {
    schemaVersion: REPLAY_SCHEMA,
    replayId,
    createdAt: new Date().toISOString(),
    source: { findingPath, findingHash, findingId: finding.findingId, runId: finding.runId, integrity },
    engine: { name: 'banrye', version, codeHash: code.codeHash, codeRoot: code.codeRoot },
    runtime: runtimeInfo(),
    compatibility,
    mode: 'exact',
    replayedTrace: traceKind,
    result,
    steps,
    exitCode,
  };
  await writeJsonExclusive(join(replayDir, 'replay.json'), record);
  // Target log (container targets): separate files next to replay.json, listed in target-logs/index.json.
  if (logEntry) await writeTargetLogs(replayDir, [logEntry], 0);
  return { replayDir, record, exitCode };
}
