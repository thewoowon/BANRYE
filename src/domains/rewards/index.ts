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
  type RewardsInitial,
  type RewardsResult,
  type RewardsState,
} from './contract.js';
import { rewardsActionArbitrary, simplifyRewardsAction } from './generators.js';
import { rewardsModelCommands } from './model-commands.js';
import { rewardsCoverageFeatures, rewardsNeighbourActions } from './guidance.js';
import { rewardsOracles } from './oracles.js';
import { rewardsScenarios } from './scenarios.js';

export const rewardsDomain: DomainPack<RewardsState, RewardsResult, RewardsInitial> = {
  id: DOMAIN_ID,
  contractVersion: CONTRACT_VERSION,
  description: 'Synthetic loyalty rewards (earn / redeem / cancelEarn / query). Not Pointo; not real business requirements.',
  actionKinds: ['earn', 'redeem', 'cancelEarn', 'query'],
  actionSchema: actionSchema as unknown as DomainPack['actionSchema'],
  stateSchema,
  resultSchema,
  initialSchema,
  initialState: standardInitialState,
  expectedInitialProjection,
  canonicalizeState,
  oracles: new OracleRegistry(rewardsOracles),
  targetedScenarios: rewardsScenarios,
  actionArbitrary: rewardsActionArbitrary,
  simplifyAction: (action: Action, initial: RewardsInitial) => simplifyRewardsAction(action, initial),
  modelCommands: rewardsModelCommands,
  coverageFeatures: rewardsCoverageFeatures,
  neighbourActions: rewardsNeighbourActions,
};
