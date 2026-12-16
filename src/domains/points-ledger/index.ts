import type { Action } from '../../core/types.js';
import { OracleRegistry } from '../../oracle/registry.js';
import type { DomainPack } from '../domain-pack.js';
import {
  CONTRACT_VERSION,
  DOMAIN_ID,
  actionSchema,
  canonicalizeState,
  expectedInitialProjection,
  initialSchema,
  resultSchema,
  standardInitialState,
  stateSchema,
  type LedgerInitial,
  type LedgerResult,
  type LedgerState,
} from './contract.js';
import { pointsLedgerActionArbitrary, simplifyPointsLedgerAction } from './generators.js';
import { pointsLedgerOracles } from './oracles.js';
import { pointsLedgerScenarios } from './scenarios.js';

export const pointsLedgerDomain: DomainPack<LedgerState, LedgerResult, LedgerInitial> = {
  id: DOMAIN_ID,
  contractVersion: CONTRACT_VERSION,
  description: 'Store-scoped customer point balances changed by earn / use (alone or concurrently), one ledger entry per operation (external systems via approved container targets).',
  actionKinds: ['earn', 'use', 'concurrent'],
  actionSchema: actionSchema as unknown as DomainPack['actionSchema'],
  stateSchema,
  resultSchema,
  initialSchema: initialSchema as unknown as DomainPack<LedgerState, LedgerResult, LedgerInitial>['initialSchema'],
  initialState: standardInitialState,
  expectedInitialProjection,
  canonicalizeState,
  oracles: new OracleRegistry(pointsLedgerOracles),
  targetedScenarios: pointsLedgerScenarios,
  actionArbitrary: pointsLedgerActionArbitrary,
  simplifyAction: (action: Action, initial: LedgerInitial) => simplifyPointsLedgerAction(action, initial),
};
