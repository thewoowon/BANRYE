import type { Arbitrary } from 'fast-check';
import type { z } from 'zod';
import type { Action } from '../core/types.js';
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
 * Specification-side knowledge for one business domain: the observation contract,
 * the trusted oracles, an engine-owned initial fixture, and search material.
 * A domain pack never imports a system under test.
 */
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
  /** Action generator for seeded exploration (fast-check). */
  actionArbitrary(initial: I): Arbitrary<Action>;
  /** Candidate simpler replacements for one action, in deterministic preference order. */
  simplifyAction(action: Action, initial: I): readonly Action[];
}

export type AnyDomainPack = DomainPack<any, any, any>;
