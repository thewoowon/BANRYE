import type { Arbitrary } from 'fast-check';
import type { z } from 'zod';
import type { Action, Observation } from '../core/types.js';
import type { OracleRegistry } from '../oracle/registry.js';

/**
 * A deterministic, hand-specified scenario. Scenarios are written from the
 * specification (with hand-calculated expectations documented alongside), never
 * derived from an implementation.
 */
export interface Scenario {
  readonly id: string;
  readonly intent: string;
  /** Rules this scenario was designed to exercise. Informational; all rules are evaluated. */
  readonly targetsRules: readonly string[];
  readonly actions: readonly Action[];
}

/**
 * What a model-based baseline may see: the last observed (validated, canonical)
 * state and the requests that changed state so far, in order. It is not a second
 * implementation of the business rules and is never used to judge.
 */
export interface ModelView<S = unknown> {
  readonly state: S;
  readonly committed: readonly Action[];
}

/** One model-based command: applicable when `check` holds; produces the concrete action from the model. */
export interface ModelCommand<S = unknown> {
  readonly label: string;
  check(model: ModelView<S>): boolean;
  toAction(model: ModelView<S>): Action;
}

/**
 * Specification-side knowledge for one business domain: the observation contract,
 * the trusted oracles, an engine-owned initial fixture, and search material.
 * A domain pack never imports a system under test.
 */
/** Per-trial generation context (ADR-0014). `focus` is an opaque non-negative integer chosen once per trial. */
export interface GenerationContext {
  readonly focus: number;
}

export interface DomainPack<S = unknown, R = unknown, I = unknown> {
  readonly id: string;
  readonly contractVersion: string;
  readonly description: string;
  /** Action kinds defined by the observation contract (metadata). */
  readonly actionKinds: readonly string[];
  /** Validates an action (kind + input) before it is sent to a target. */
  readonly actionSchema: z.ZodType<Action>;
  /** Validates the canonical state projection returned by `TargetSession.observe()`. */
  readonly stateSchema: z.ZodType<S>;
  /** Validates the result returned by `TargetSession.execute()`. */
  readonly resultSchema: z.ZodType<R>;
  readonly initialSchema: z.ZodType<I>;
  /** Engine-owned initial fixture snapshot. Oracles use it (not SUT reports) for opening values. */
  initialState(): I;
  /** Projection a fresh session must report before any action (fresh-state guard). */
  expectedInitialProjection(initial: I): S;
  /** Deterministic ordering of collections so canonical comparison is meaningful. */
  canonicalizeState(state: S): S;
  readonly oracles: OracleRegistry;
  targetedScenarios(initial: I): readonly Scenario[];
  /**
   * Action generator for seeded exploration (fast-check). Without a context: the v1
   * generator (independent steps). With a context: the generator for one trial whose
   * steps share `focus` (ADR-0014; the domain maps it to an entity it concentrates on).
   */
  actionArbitrary(initial: I, context?: GenerationContext): Arbitrary<Action>;
  /** Candidate simpler replacements for one action, in deterministic preference order. */
  simplifyAction(action: Action, initial: I): readonly Action[];
  /**
   * Optional command arbitraries for a fast-check model-based baseline (`fc.commands`).
   * Baseline material only: BANRYE's own strategies do not use it.
   */
  modelCommands?(initial: I): readonly Arbitrary<ModelCommand<S>>[];
  /**
   * Optional search guidance for the guided explorer (ADR-0017). Never used to judge.
   * `coverageFeatures`: abstract, specification-derived features of an executed trial (validated
   * observations in order). The explorer keeps trials that produce features it has not seen.
   */
  coverageFeatures?(initial: I, steps: readonly Observation<S, R>[]): readonly string[];
  /**
   * `neighbourActions`: structured edits around step `index` of an executed trial, computed from the
   * observed state at that step (e.g. an amount at a guard boundary of the observed balance, a fresh
   * request key, an observation of the same entity). Positions refer to the executed action list.
   */
  neighbourActions?(initial: I, steps: readonly Observation<S, R>[], index: number): readonly NeighbourEdit[];
}

/** A structured edit proposed by a domain for the guided explorer. */
export type NeighbourEdit =
  | { readonly kind: 'replace'; readonly index: number; readonly action: Action }
  | { readonly kind: 'insert'; readonly index: number; readonly action: Action };

export type AnyDomainPack = DomainPack<any, any, any>;
