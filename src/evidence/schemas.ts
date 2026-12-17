import { z } from 'zod';

/**
 * Versioned evidence artifact schemas. Artifacts are validated when read back
 * (replay, audit) so a malformed or foreign file cannot be treated as evidence.
 */
export const MANIFEST_SCHEMA = 'banrye.manifest/v2';
export const REPORT_SCHEMA = 'banrye.report/v1';
export const FINDING_SCHEMA = 'banrye.finding/v2';
export const REPLAY_SCHEMA = 'banrye.replay/v2';

/** Engine identity recorded in manifests, findings and replays (v2: adds the executing code hash). */
export const engineIdentitySchema = z.strictObject({
  name: z.literal('banrye'),
  version: z.string(),
  codeHash: z.string().regex(/^sha256:[0-9a-f]{64}$/).nullable(),
  codeRoot: z.string(),
});
export type EngineIdentity = z.infer<typeof engineIdentitySchema>;

const hash = z.string().regex(/^sha256:[0-9a-f]{64}$/);
const nullableHash = hash.nullable();

export const executionStatusSchema = z.enum(['completed', 'partial', 'blocked', 'error']);
export const ruleStatusSchema = z.enum(['violation_observed', 'no_violation_observed', 'not_exercised', 'inconclusive', 'unapproved']);
export const replayStateSchema = z.enum(['not_attempted', 'reproduced', 'not_reproduced', 'blocked']);
export const trialStatusSchema = z.enum([
  'completed',
  'stopped_on_violation',
  'session_failed',
  'session_not_fresh',
  'invalid_action',
  'unsupported_action',
  'target_error',
  'step_timeout',
  'invalid_observation',
  'oracle_error',
  'aborted',
]);
export const shrinkStatusSchema = z.enum([
  'locally_minimal',
  'attempt_budget_exhausted',
  'time_budget_exhausted',
  'not_attempted',
  'unstable_original',
]);

const budgetSchema = z.strictObject({
  seed: z.number().int(),
  maxTrials: z.number().int(),
  maxSteps: z.number().int(),
  maxDurationMs: z.number().int(),
  maxShrinkAttempts: z.number().int(),
});

const actionSchema = z.strictObject({ kind: z.string(), input: z.record(z.string(), z.unknown()) });

export const targetDescriptorSchema = z.strictObject({
  ref: z.string(),
  id: z.string(),
  domain: z.string(),
  variant: z.string(),
  description: z.string(),
  execution: z.enum(['in-process-trusted-fixture', 'container-isolated']),
  contentHash: nullableHash,
  sourceFiles: z.array(z.strictObject({ path: z.string(), sha256: nullableHash })),
});

const generatorSchema = z.strictObject({
  name: z.literal('fast-check'),
  version: z.string(),
  method: z.string(),
  seed: z.number().int(),
  numRuns: z.number().int(),
  minLength: z.number().int(),
  maxLength: z.number().int(),
  retryWeight: z.string(),
  /** Absent = sequence explorer (default; all evidence before ADR-0012). 'guided' since ADR-0017. */
  explorer: z.enum(['model', 'guided']).optional(),
  /** Absent = v1 generator (all evidence before ADR-0014). */
  profile: z.literal('v2').optional(),
});

export const originSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('targeted'), scenarioId: z.string(), intent: z.string() }),
  z.strictObject({ kind: z.literal('seeded'), trialIndex: z.number().int(), generator: generatorSchema }),
]);

export const manifestSchema = z.strictObject({
  schemaVersion: z.literal(MANIFEST_SCHEMA),
  runId: z.string(),
  engine: engineIdentitySchema,
  startedAt: z.string(),
  finishedAt: z.string(),
  target: targetDescriptorSchema,
  repository: z.strictObject({ gitHead: z.string().nullable(), dirty: z.literal('unknown'), note: z.string() }),
  spec: z.strictObject({ path: z.string(), id: z.string(), version: z.string(), hash }),
  domain: z.strictObject({ id: z.string(), contractVersion: z.string() }),
  strategies: z.strictObject({
    targeted: z.boolean(),
    seeded: z.boolean(),
    stopOnFirstViolation: z.boolean(),
    perTrialPolicy: z.literal('stop_trial_at_first_violating_step'),
    generator: generatorSchema.nullable(),
    shrinker: z.strictObject({ name: z.string(), version: z.string() }),
  }),
  budget: budgetSchema,
  /** Scenario pack whose scenarios ran after the domain's targeted scenarios (ADR-0022). Absent otherwise. */
  scenarioPack: z.strictObject({ path: z.string(), id: z.string(), hash, scenarios: z.number().int() }).optional(),
  initialState: z.unknown(),
  initialStateHash: hash,
  runtime: z.strictObject({ node: z.string(), platform: z.string(), arch: z.string() }),
  dependencies: z.strictObject({ packageManager: z.string().nullable(), lockfile: z.string(), lockHash: nullableHash }),
  environment: z.strictObject({ allowlist: z.array(z.string()), captured: z.record(z.string(), z.string()) }),
  executionStatus: executionStatusSchema,
  terminationReason: z.string(),
  exitCode: z.number().int(),
  artifacts: z.array(z.strictObject({ path: z.string(), sha256: hash, hashMethod: z.enum(['canonical-json', 'raw-bytes']) })),
});
export type Manifest = z.infer<typeof manifestSchema>;

const strategyCounts = z.strictObject({
  satisfied: z.number().int(),
  violated: z.number().int(),
  inconclusive: z.number().int(),
  notApplicable: z.number().int(),
});

export const ruleReportSchema = z.strictObject({
  ruleId: z.string(),
  version: z.string(),
  title: z.string(),
  approval: z.enum(['draft', 'approved', 'rejected']),
  oracleId: z.string(),
  status: ruleStatusSchema,
  /** Step-level checks where the rule applied and a verdict was reached (satisfied + violated). */
  exercisedChecks: z.number().int(),
  trialsExercising: z.number().int(),
  trialsViolating: z.number().int(),
  /** Exercised checks by action kind at that step (ADR-0025). Absent in reports written before it. */
  exercisedByAction: z.record(z.string(), z.number().int()).optional(),
  /** Targeted scenarios whose trial exercised the rule (ADR-0025). Absent in reports written before it. */
  exercisingScenarios: z.array(z.string()).optional(),
  counts: strategyCounts,
  byStrategy: z.strictObject({ targeted: strategyCounts, seeded: strategyCounts }),
  findingIds: z.array(z.string()),
  /** Why an `unapproved` rule was not judged (ADR-0020). Absent in reports written before it. */
  approvalNote: z.string().optional(),
  /** `ruleContentHash` of the rule as judged in this run (ADR-0021: per-rule evidence freshness). Absent before it. */
  contentHash: z.string().regex(/^sha256:[0-9a-f]{64}$/).optional(),
});
export type RuleReport = z.infer<typeof ruleReportSchema>;

export const trialSummarySchema = z.strictObject({
  trialId: z.string(),
  strategy: z.enum(['targeted', 'seeded']),
  scenarioId: z.string().nullable(),
  seedTrialIndex: z.number().int().nullable(),
  plannedLength: z.number().int(),
  stepsExecuted: z.number().int(),
  status: trialStatusSchema,
  violatedRules: z.array(z.string()),
  detail: z.string().nullable(),
  closeError: z.string().nullable(),
});
export type TrialSummary = z.infer<typeof trialSummarySchema>;

export const reportSchema = z.strictObject({
  schemaVersion: z.literal(REPORT_SCHEMA),
  runId: z.string(),
  executionStatus: executionStatusSchema,
  terminationReason: z.string(),
  exitCode: z.number().int(),
  outcome: z.enum(['violations_observed', 'no_violation_observed_in_scope', 'incomplete', 'blocked', 'error']),
  timing: z.strictObject({ startedAt: z.string(), finishedAt: z.string(), durationMs: z.number() }),
  scope: z.strictObject({ statement: z.string(), limitations: z.array(z.string()) }),
  coverage: z.strictObject({
    approvedRules: z.number().int(),
    approvedRulesExercised: z.number().int(),
    unapprovedRules: z.number().int(),
  }),
  rules: z.array(ruleReportSchema),
  trials: z.strictObject({
    planned: z.strictObject({ targeted: z.number().int(), seeded: z.number().int() }),
    executed: z.strictObject({ targeted: z.number().int(), seeded: z.number().int() }),
    skipped: z.array(z.strictObject({ scenarioId: z.string().nullable(), count: z.number().int(), reason: z.string() })),
    byStatus: z.record(z.string(), z.number().int()),
    list: z.array(trialSummarySchema),
  }),
  findings: z.array(
    z.strictObject({
      findingId: z.string(),
      ruleId: z.string(),
      path: z.string(),
      strategy: z.enum(['targeted', 'seeded']),
      shrinkStatus: shrinkStatusSchema,
      originalLength: z.number().int(),
      minimizedLength: z.number().int(),
      replayState: replayStateSchema,
      occurrences: z.number().int(),
    }),
  ),
  errors: z.array(z.strictObject({ kind: z.string(), trialId: z.string().nullable(), stepIndex: z.number().int().nullable(), detail: z.string() })),
});
export type Report = z.infer<typeof reportSchema>;

const stepSchema = z.strictObject({
  index: z.number().int(),
  action: actionSchema,
  before: z.unknown(),
  result: z.unknown(),
  after: z.unknown(),
  verdicts: z.record(z.string(), z.unknown()),
});

const traceSchema = z.strictObject({
  actions: z.array(actionSchema).min(1),
  violationStepIndex: z.number().int(),
  steps: z.array(stepSchema),
  verdict: z.strictObject({ kind: z.literal('violated'), expected: z.unknown(), actual: z.unknown(), message: z.string() }),
  observationsHash: hash,
});
export type TraceEvidence = z.infer<typeof traceSchema>;

export const replayResultSchema = z.strictObject({
  state: replayStateSchema,
  freshSession: z.boolean().nullable(),
  trialStatus: trialStatusSchema.nullable(),
  sameRuleViolated: z.boolean(),
  sameStepIndex: z.boolean(),
  observationsIdentical: z.boolean(),
  observationsHash: nullableHash,
  detail: z.string(),
});
export type ReplayResult = z.infer<typeof replayResultSchema>;

export const findingSchema = z.strictObject({
  schemaVersion: z.literal(FINDING_SCHEMA),
  findingId: z.string(),
  runId: z.string(),
  rule: z.strictObject({
    id: z.string(),
    version: z.string(),
    title: z.string(),
    statement: z.string(),
    oracleId: z.string(),
    params: z.unknown(),
    approvalRecord: z.unknown(),
  }),
  engine: engineIdentitySchema,
  target: targetDescriptorSchema,
  spec: z.strictObject({ id: z.string(), version: z.string(), hash }),
  domain: z.strictObject({ id: z.string(), contractVersion: z.string() }),
  initialState: z.unknown(),
  initialStateHash: hash,
  origin: originSchema,
  occurrences: z.number().int(),
  original: traceSchema,
  minimized: traceSchema,
  shrink: z.strictObject({
    status: shrinkStatusSchema,
    shrinker: z.strictObject({ name: z.string(), version: z.string() }),
    attempts: z.number().int(),
    maxAttempts: z.number().int(),
    accepted: z.number().int(),
    rejectedNoViolation: z.number().int(),
    rejectedOtherRuleOnly: z.number().int(),
    rejectedAbnormal: z.number().int(),
    originalLength: z.number().int(),
    minimizedLength: z.number().int(),
    log: z.array(z.unknown()),
  }),
  replay: replayResultSchema,
  note: z.string(),
});
export type Finding = z.infer<typeof findingSchema>;

export const replayRecordSchema = z.strictObject({
  schemaVersion: z.literal(REPLAY_SCHEMA),
  replayId: z.string(),
  createdAt: z.string(),
  source: z.strictObject({
    findingPath: z.string(),
    findingHash: hash,
    findingId: z.string(),
    runId: z.string(),
    integrity: z.enum(['verified_against_manifest', 'manifest_unavailable', 'mismatch']),
  }),
  engine: engineIdentitySchema,
  runtime: z.strictObject({ node: z.string(), platform: z.string(), arch: z.string() }),
  compatibility: z.array(z.strictObject({ field: z.string(), recorded: z.string().nullable(), current: z.string().nullable(), match: z.boolean() })),
  mode: z.literal('exact'),
  replayedTrace: z.enum(['minimized', 'original']),
  result: replayResultSchema,
  steps: z.array(z.unknown()),
  exitCode: z.number().int(),
});
export type ReplayRecord = z.infer<typeof replayRecordSchema>;
