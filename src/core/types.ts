/**
 * BANRYE core contracts.
 *
 * The core module defines the vocabulary shared by every other module. It must
 * not import concrete systems under test (SUT), UI, LLM SDKs, process runners or
 * domain packs. Enforced by tests/architecture/dependency-boundaries.test.ts.
 */

/** Approval state of a rule. Only `approved` rules may produce authoritative verdicts. */
export type Approval = 'draft' | 'approved' | 'rejected';

export type RuleSourceKind = 'human' | 'document' | 'inferred';

export interface ApprovalRecord {
  /** Who approved (person or body). Never an automated component. */
  readonly by: string;
  /** ISO-8601 date of approval. */
  readonly date: string;
  /** What the approval covers, e.g. "synthetic fixture test contract only". */
  readonly scope: string;
  /**
   * Canonical hash of the approved rule content (ADR-0020, `ruleContentHash`). When present the approval
   * covers exactly that content: any later edit makes the rule unapproved. Absent in legacy records.
   */
  readonly ruleHash?: string;
}

export interface Rule {
  readonly id: string;
  readonly version: string;
  readonly title: string;
  readonly statement: string;
  readonly approval: Approval;
  readonly approvalRecord?: ApprovalRecord;
  readonly source: { readonly kind: RuleSourceKind; readonly ref: string };
  /** Key into the trusted oracle registry. Never evaluated as code. */
  readonly oracleId: string;
  readonly params: Readonly<Record<string, unknown>>;
  readonly assumptions: readonly string[];
  readonly requiredEvidence: readonly string[];
}

export interface SpecPack {
  readonly schemaVersion: string;
  readonly id: string;
  readonly version: string;
  readonly title: string;
  /** Domain pack that supplies the observation contract and oracles. */
  readonly domain: string;
  readonly domainContractVersion: string;
  /** Statement of what the approvals in this pack cover. */
  readonly approvalScope: string;
  readonly rules: readonly Rule[];
}

/** A single operation requested of the target. `input` is validated by the domain pack. */
export interface Action {
  readonly kind: string;
  readonly input: Readonly<Record<string, unknown>>;
}

/** What the harness observed around one action. State values are canonical projections. */
export interface Observation<S = unknown, R = unknown> {
  readonly index: number;
  readonly action: Action;
  readonly before: S;
  readonly result: R;
  readonly after: S;
}

export type OracleVerdict =
  | { readonly kind: 'satisfied_on_trace' }
  | { readonly kind: 'violated'; readonly expected: unknown; readonly actual: unknown; readonly message: string }
  | { readonly kind: 'not_applicable'; readonly reason: string }
  | { readonly kind: 'inconclusive'; readonly reason: string };

/**
 * Diagnostic output a target wrote while a session was open (e.g. a container's stdout/stderr).
 * Untrusted target data: kept as evidence for humans, never parsed and never used for a verdict.
 */
export interface CapturedLog {
  /** What produced the text, e.g. "container stdout+stderr". */
  readonly source: string;
  /** Capture window (ISO times). `from` may be earlier than the session start; see `note`. */
  readonly from: string;
  readonly to: string;
  /** True when lines or bytes were dropped (the kept part is the most recent). */
  readonly truncated: boolean;
  readonly note: string;
  readonly text: string;
}

export interface TargetSession {
  observe(): Promise<unknown>;
  execute(action: Action): Promise<unknown>;
  close(): Promise<void>;
  /**
   * Optional: the target's diagnostic output for this session. The harness asks for it only
   * when a trial ends other than `completed`, before `close()`. Must be bounded and must not throw
   * for ordinary unavailability (return null instead).
   */
  captureLog?(timeoutMs: number): Promise<CapturedLog | null>;
}

export interface TargetAdapter {
  createSession(initial: unknown, signal: AbortSignal): Promise<TargetSession>;
  /** Releases external resources (e.g. containers). Optional; in-process fixtures need none. */
  dispose?(): Promise<void>;
}

export interface Budget {
  readonly seed: number;
  readonly maxTrials: number;
  readonly maxSteps: number;
  readonly maxDurationMs: number;
  readonly maxShrinkAttempts: number;
}

/** Execution status of a run, independent of rule status. */
export type ExecutionStatus = 'completed' | 'partial' | 'blocked' | 'error';

/** Rule-level status. `no_violation_observed` is never "verified safe". */
export type RuleStatus =
  | 'violation_observed'
  | 'no_violation_observed'
  | 'not_exercised'
  | 'inconclusive'
  | 'unapproved';

export type ReplayState = 'not_attempted' | 'reproduced' | 'not_reproduced' | 'blocked';

/** Why a trial ended. */
export type TrialStatus =
  | 'completed'
  | 'stopped_on_violation'
  | 'session_failed'
  | 'session_not_fresh'
  | 'invalid_action'
  | 'unsupported_action'
  | 'target_error'
  | 'step_timeout'
  | 'invalid_observation'
  | 'oracle_error'
  | 'aborted';
