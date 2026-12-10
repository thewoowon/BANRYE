import { z } from 'zod';
import type { Observation, OracleVerdict } from '../../core/types.js';
import { canonicalEquals, canonicalJson } from '../../core/canonical-json.js';
import type { OracleDefinition } from '../../oracle/registry.js';
import type { LedgerEntry, RewardsAction, RewardsInitial, RewardsResult, RewardsState } from './contract.js';

/**
 * Independent oracles for the synthetic rewards domain.
 *
 * Each oracle judges one step from: the engine's own action record, the
 * engine-owned initial fixture, and validated state projections. None of them
 * imports or mirrors the target implementation. They encode the rule statement,
 * not a second copy of the business logic.
 */

type Step = Observation<RewardsState, RewardsResult>;
type Ctx<P> = {
  readonly params: P;
  readonly initial: RewardsInitial;
  readonly history: readonly Step[];
  readonly step: Step;
};
type RewardsOracle<P> = OracleDefinition<RewardsState, RewardsResult, RewardsInitial, P> & {
  evaluate(context: Ctx<P>): OracleVerdict;
};

const noParams = z.strictObject({});
const satisfied: OracleVerdict = { kind: 'satisfied_on_trace' };
const na = (reason: string): OracleVerdict => ({ kind: 'not_applicable', reason });

// ---- helpers (pure, over the contract only) --------------------------------------
function asAction(step: Step): RewardsAction {
  return step.action as RewardsAction;
}

export function stateChanged(step: Step): boolean {
  return !canonicalEquals(step.before, step.after);
}

export function newLedgerEntries(before: RewardsState, after: RewardsState): LedgerEntry[] {
  const known = new Set(before.ledger.map((e) => e.entryId));
  return after.ledger.filter((e) => !known.has(e.entryId));
}

function removedLedgerEntries(before: RewardsState, after: RewardsState): LedgerEntry[] {
  const present = new Set(after.ledger.map((e) => e.entryId));
  return before.ledger.filter((e) => !present.has(e.entryId));
}

function balanceOf(state: RewardsState, storeId: string, accountId: string): number | undefined {
  return state.accounts.find((a) => a.storeId === storeId && a.accountId === accountId)?.balance;
}

/** A step "committed an effect" when the target reported success and the domain projection changed. */
function committedEffect(step: Step): boolean {
  return step.result.status === 'ok' && stateChanged(step);
}

function idempotencyScope(action: RewardsAction): string | undefined {
  if (action.kind === 'query') return undefined;
  const { storeId, accountId, requestKey } = action.input;
  return canonicalJson([storeId, accountId, action.kind, requestKey]);
}

function requestPayload(action: RewardsAction): string {
  const { requestKey: _ignored, ...payload } = action.input as Record<string, unknown>;
  return canonicalJson(payload);
}

export interface StateDiff {
  readonly accounts: { storeId: string; accountId: string; before: number | null; after: number | null }[];
  readonly ledgerAdded: LedgerEntry[];
  readonly ledgerRemoved: LedgerEntry[];
  readonly tokens: { storeId: string; tokenId: string; before: string | null; after: string | null }[];
}

export function diffState(before: RewardsState, after: RewardsState): StateDiff {
  const accounts: StateDiff['accounts'] = [];
  const keys = new Set([...before.accounts, ...after.accounts].map((a) => `${a.storeId}/${a.accountId}`));
  for (const key of [...keys].sort()) {
    const [storeId, accountId] = key.split('/') as [string, string];
    const b = balanceOf(before, storeId, accountId) ?? null;
    const a = balanceOf(after, storeId, accountId) ?? null;
    if (b !== a) accounts.push({ storeId, accountId, before: b, after: a });
  }
  const tokens: StateDiff['tokens'] = [];
  const tokenKeys = new Set([...before.tokens, ...after.tokens].map((t) => `${t.storeId}/${t.tokenId}`));
  for (const key of [...tokenKeys].sort()) {
    const [storeId, tokenId] = key.split('/') as [string, string];
    const b = before.tokens.find((t) => t.storeId === storeId && t.tokenId === tokenId);
    const a = after.tokens.find((t) => t.storeId === storeId && t.tokenId === tokenId);
    if (!canonicalEquals(b ?? null, a ?? null)) {
      tokens.push({ storeId, tokenId, before: b ? `${b.status}:${b.cost}` : null, after: a ? `${a.status}:${a.cost}` : null });
    }
  }
  return { accounts, ledgerAdded: newLedgerEntries(before, after), ledgerRemoved: removedLedgerEntries(before, after), tokens };
}

// ---- INV-001 ---------------------------------------------------------------------
export const ledgerConservation: RewardsOracle<Record<string, never>> = {
  id: 'rewards.ledger-conservation@1',
  description:
    'For every account of the initial fixture: balance after each step = engine-owned opening balance + sum of signed committed ledger amounts for that account.',
  paramsSchema: noParams as z.ZodType<Record<string, never>>,
  evaluate({ initial, step }) {
    const mismatches: { storeId: string; accountId: string; expected: number; openingBalance: number; ledgerSum: number }[] = [];
    const actual: { storeId: string; accountId: string; balance: number | null }[] = [];
    for (const store of initial.stores) {
      for (const account of store.accounts) {
        const ledgerSum = step.after.ledger
          .filter((e) => e.storeId === store.storeId && e.accountId === account.accountId)
          .reduce((sum, e) => sum + e.amount, 0);
        const expected = account.openingBalance + ledgerSum;
        const balance = balanceOf(step.after, store.storeId, account.accountId);
        if (balance !== expected) {
          mismatches.push({ storeId: store.storeId, accountId: account.accountId, expected, openingBalance: account.openingBalance, ledgerSum });
          actual.push({ storeId: store.storeId, accountId: account.accountId, balance: balance ?? null });
        }
      }
    }
    if (mismatches.length === 0) return satisfied;
    return {
      kind: 'violated',
      expected: mismatches,
      actual,
      message: `balance does not equal opening balance + committed ledger for ${mismatches.map((m) => `${m.storeId}/${m.accountId}`).join(', ')}`,
    };
  },
};

// ---- INV-002 ---------------------------------------------------------------------
const idempotencyParams = z.strictObject({
  operations: z.array(z.enum(['earn', 'redeem'])).min(1),
});
export const idempotentReplay: RewardsOracle<z.infer<typeof idempotencyParams>> = {
  id: 'rewards.idempotent-replay@1',
  description:
    'Applies to a request whose idempotency scope (store, account, operation, key) and payload equal a request that already committed an effect earlier in the trace. Such a replay must not change the domain projection.',
  paramsSchema: idempotencyParams,
  evaluate({ params, history, step }) {
    const action = asAction(step);
    if (action.kind === 'query' || !params.operations.includes(action.kind)) return na('operation not covered');
    const scope = idempotencyScope(action);
    const payload = requestPayload(action);
    const firstCommit = history.find((h) => {
      const a = asAction(h);
      return idempotencyScope(a) === scope && requestPayload(a) === payload && committedEffect(h);
    });
    if (!firstCommit) return na('no earlier committed request with identical scope and payload');
    if (!stateChanged(step)) return satisfied;
    const diff = diffState(step.before, step.after);
    const { storeId, accountId } = action.input;
    return {
      kind: 'violated',
      expected: {
        effect: 'none (idempotent replay)',
        committedEffectsForRequest: 1,
        newLedgerEntries: [],
        balance: balanceOf(step.before, storeId, accountId) ?? null,
      },
      actual: {
        committedEffectsForRequest: 2,
        newLedgerEntries: diff.ledgerAdded,
        balance: balanceOf(step.after, storeId, accountId) ?? null,
        stateDiff: diff,
      },
      message: `replay of ${action.kind} (store=${storeId}, account=${accountId}, key=${action.input.requestKey}) created an additional committed effect; first committed at step ${firstCommit.index}`,
    };
  },
};

// ---- INV-004 ---------------------------------------------------------------------
export const tokenSingleConsumption: RewardsOracle<Record<string, never>> = {
  id: 'rewards.token-single-consumption@1',
  description:
    'A reward token may be consumed at most once. Applies to every redemption of a token that an earlier step already consumed, and to any state whose ledger holds more than one redemption of the same token.',
  paramsSchema: noParams as z.ZodType<Record<string, never>>,
  evaluate({ history, step }) {
    // State-level check, independent of which action produced it.
    const perToken = new Map<string, LedgerEntry[]>();
    for (const e of step.after.ledger) {
      if (e.kind !== 'redeem' || e.tokenId === null) continue;
      const key = `${e.storeId}/${e.tokenId}`;
      perToken.set(key, [...(perToken.get(key) ?? []), e]);
    }
    for (const [key, entries] of perToken) {
      if (entries.length > 1) {
        return {
          kind: 'violated',
          expected: { token: key, maxRedemptions: 1 },
          actual: { token: key, redemptions: entries },
          message: `token ${key} has ${entries.length} committed redemptions in the ledger`,
        };
      }
    }
    const action = asAction(step);
    if (action.kind !== 'redeem') return na('not a redemption');
    const { storeId, tokenId } = action.input;
    const consumedBefore = history.filter((h) => {
      const a = asAction(h);
      return a.kind === 'redeem' && a.input.storeId === storeId && a.input.tokenId === tokenId && committedEffect(h);
    });
    if (consumedBefore.length === 0) return na('token not previously consumed in this trace');
    if (!committedEffect(step)) return satisfied;
    return {
      kind: 'violated',
      expected: { token: `${storeId}/${tokenId}`, consumptions: 1, thisStep: 'rejected or replay without effect' },
      actual: {
        token: `${storeId}/${tokenId}`,
        consumptions: consumedBefore.length + 1,
        earlierConsumptionSteps: consumedBefore.map((h) => h.index),
        stateDiff: diffState(step.before, step.after),
      },
      message: `token ${storeId}/${tokenId} consumed again at step ${step.index} (first consumed at step ${consumedBefore[0]?.index})`,
    };
  },
};

// ---- INV-005 ---------------------------------------------------------------------
export const noOverdraft: RewardsOracle<Record<string, never>> = {
  id: 'rewards.no-overdraft@1',
  description:
    'No account balance may become negative. A redemption attempted while the account balance (before the step) is below the token cost (from the engine-owned catalog) must not create a debit or reduce the balance.',
  paramsSchema: noParams as z.ZodType<Record<string, never>>,
  evaluate({ initial, step }) {
    const negative = step.after.accounts.filter((a) => a.balance < 0);
    if (negative.length > 0) {
      return {
        kind: 'violated',
        expected: { minimumBalance: 0 },
        actual: { negativeAccounts: negative, stateDiff: diffState(step.before, step.after) },
        message: `negative balance observed: ${negative.map((a) => `${a.storeId}/${a.accountId}=${a.balance}`).join(', ')}`,
      };
    }
    const action = asAction(step);
    if (action.kind !== 'redeem') return na('not a redemption');
    const { storeId, accountId, tokenId } = action.input;
    const cost = initial.stores.find((s) => s.storeId === storeId)?.tokens.find((t) => t.tokenId === tokenId)?.cost;
    if (cost === undefined) return na('token not in the catalog of this store');
    const before = balanceOf(step.before, storeId, accountId);
    if (before === undefined) return na('account not in this store');
    if (before >= cost) return na('sufficient points');
    const after = balanceOf(step.after, storeId, accountId);
    const debits = newLedgerEntries(step.before, step.after).filter(
      (e) => e.storeId === storeId && e.accountId === accountId && e.amount < 0,
    );
    if (debits.length === 0 && after === before) return satisfied;
    return {
      kind: 'violated',
      expected: { debit: 'none', balance: before, cost },
      actual: { debits, balance: after ?? null, result: step.result },
      message: `redemption of ${storeId}/${tokenId} (cost ${cost}) with insufficient balance ${before} changed ${storeId}/${accountId} to ${after}`,
    };
  },
};

// ---- INV-008 ---------------------------------------------------------------------
export const rejectionNoMutation: RewardsOracle<Record<string, never>> = {
  id: 'rewards.rejection-no-mutation@1',
  description:
    'When the target rejects an operation, the canonical domain projection (accounts, ledger, tokens; excluding incidental logs/counters by contract) must be identical before and after.',
  paramsSchema: noParams as z.ZodType<Record<string, never>>,
  evaluate({ step }) {
    if (step.result.status !== 'rejected') return na('operation not rejected');
    if (!stateChanged(step)) return satisfied;
    return {
      kind: 'violated',
      expected: { stateDiff: 'none' },
      actual: { rejection: step.result, stateDiff: diffState(step.before, step.after) },
      message: `rejected ${step.action.kind} (${step.result.reason}) mutated the domain state`,
    };
  },
};

export const rewardsOracles = [ledgerConservation, idempotentReplay, tokenSingleConsumption, noOverdraft, rejectionNoMutation];
