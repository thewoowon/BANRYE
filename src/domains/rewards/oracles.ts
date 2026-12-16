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

/**
 * Rows of `a` not matched by an identical row of `b` (multiset difference over whole-row content).
 * Order-insensitive: the contract does not define ledger order, so reordering is not a change.
 */
function ledgerRowsMissingFrom(a: readonly LedgerEntry[], b: readonly LedgerEntry[]): LedgerEntry[] {
  const remaining = new Map<string, number>();
  for (const row of b) remaining.set(canonicalJson(row), (remaining.get(canonicalJson(row)) ?? 0) + 1);
  return a.filter((row) => {
    const key = canonicalJson(row);
    const left = remaining.get(key) ?? 0;
    if (left === 0) return true;
    remaining.set(key, left - 1);
    return false;
  });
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
  operations: z.array(z.enum(['earn', 'redeem', 'cancelEarn'])).min(1),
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



// ---- INV-003 ---------------------------------------------------------------------
export const idempotencyConflict: RewardsOracle<z.infer<typeof idempotencyParams>> = {
  id: 'rewards.idempotency-conflict@1',
  description:
    'Applies to a request whose idempotency scope is already bound (an earlier request with that scope committed) but whose payload differs from the bound payload. It must be rejected and must not change the domain projection.',
  paramsSchema: idempotencyParams,
  evaluate({ params, history, step }) {
    const action = asAction(step);
    if (action.kind === 'query' || !params.operations.includes(action.kind)) return na('operation not covered');
    const scope = idempotencyScope(action);
    const bound = history.find((h) => idempotencyScope(asAction(h)) === scope && committedEffect(h));
    if (!bound) return na('idempotency scope not bound in this trace');
    if (requestPayload(asAction(bound)) === requestPayload(action)) return na('identical payload (replay, see INV-002)');
    const changed = stateChanged(step);
    if (step.result.status === 'rejected' && !changed) return satisfied;
    return {
      kind: 'violated',
      expected: { result: 'rejected', stateDiff: 'none', boundPayload: JSON.parse(requestPayload(asAction(bound))) as unknown, boundAtStep: bound.index },
      actual: { result: step.result, stateDiff: diffState(step.before, step.after) },
      message: `${action.kind} with key ${action.input.requestKey} and a different payload was ${step.result.status === 'rejected' ? 'rejected but mutated state' : 'accepted'} (key bound at step ${bound.index})`,
    };
  },
};

// ---- INV-006 ---------------------------------------------------------------------
export const storeIsolation: RewardsOracle<Record<string, never>> = {
  id: 'rewards.store-isolation@1',
  description:
    'An action addressed to store S must not change accounts, tokens or ledger entries of any other store (ledger rows compared by whole content, order-insensitive). Exercised by cross-store attempts: an account or token of another store presented under S.',
  paramsSchema: noParams as z.ZodType<Record<string, never>>,
  evaluate({ initial, step }) {
    const action = asAction(step);
    const storeId = action.input.storeId;
    const diff = diffState(step.before, step.after);
    // Whole-row comparison of other stores' ledger rows (an edit that keeps the entryId is a change too);
    // order-insensitive, and the evidence holds only the rows that differ.
    const foreignBefore = step.before.ledger.filter((entry) => entry.storeId !== storeId);
    const foreignAfter = step.after.ledger.filter((entry) => entry.storeId !== storeId);
    const ledgerDiff = { before: ledgerRowsMissingFrom(foreignBefore, foreignAfter), after: ledgerRowsMissingFrom(foreignAfter, foreignBefore) };
    const ledgerChanged = ledgerDiff.before.length + ledgerDiff.after.length > 0;
    const foreign = {
      ...(ledgerChanged ? { ledger: ledgerDiff } : {}),
      accounts: diff.accounts.filter((a) => a.storeId !== storeId),
      tokens: diff.tokens.filter((t) => t.storeId !== storeId),
      ledgerAdded: diff.ledgerAdded.filter((e) => e.storeId !== storeId),
      ledgerRemoved: diff.ledgerRemoved.filter((e) => e.storeId !== storeId),
    };
    if (foreign.accounts.length > 0 || foreign.tokens.length > 0 || ledgerChanged) {
      return {
        kind: 'violated',
        expected: { addressedStore: storeId, foreignChanges: 'none' },
        actual: { addressedStore: storeId, foreignChanges: foreign },
        message: `${action.kind} addressed to store ${storeId} changed state of another store`,
      };
    }
    const inStore = (sid: string) => initial.stores.find((s) => s.storeId === sid);
    const elsewhere = (pred: (s: RewardsInitial['stores'][number]) => boolean) =>
      initial.stores.some((s) => s.storeId !== storeId && pred(s));
    const accountId = action.input.accountId;
    const crossAccount =
      !(inStore(storeId)?.accounts.some((a) => a.accountId === accountId) ?? false) &&
      elsewhere((s) => s.accounts.some((a) => a.accountId === accountId));
    const crossToken =
      action.kind === 'redeem' &&
      !(inStore(storeId)?.tokens.some((t) => t.tokenId === action.input.tokenId) ?? false) &&
      elsewhere((s) => s.tokens.some((t) => t.tokenId === action.input.tokenId));
    return crossAccount || crossToken ? satisfied : na('no cross-store reference');
  },
};

// ---- INV-007 ---------------------------------------------------------------------
export const cancellationPolicy: RewardsOracle<Record<string, never>> = {
  id: 'rewards.cancellation@1',
  description:
    'An earn may be cancelled at most once; a cancellation that would overdraw is rejected without effect; a committed cancellation reverses exactly the referenced earn: its amount (from the engine action record) and its ledger entry (the earn row observed at the earn step; inconclusive if not unique). An ok answer without effect is accepted only as a replay of the same committed cancellation request. Ledger-level: every cancel entry reverses an existing earn of the same account by its exact amount, at most once.',
  paramsSchema: noParams as z.ZodType<Record<string, never>>,
  evaluate({ history, step }) {
    // State-level checks over the reported ledger.
    const byId = new Map(step.after.ledger.map((e) => [e.entryId, e]));
    const reversals = new Map<string, LedgerEntry[]>();
    for (const e of step.after.ledger) {
      if (e.kind !== 'cancel') continue;
      const target = e.reverses === null ? undefined : byId.get(e.reverses);
      if (!target || target.kind !== 'earn' || target.storeId !== e.storeId || target.accountId !== e.accountId || e.amount !== -target.amount) {
        return {
          kind: 'violated',
          expected: { cancelEntry: e.entryId, reverses: 'an earn of the same account', amount: target ? -target.amount : 'n/a' },
          actual: { cancelEntry: e, reversedEntry: target ?? null },
          message: `cancel entry ${e.entryId} does not exactly reverse an earn of ${e.storeId}/${e.accountId}`,
        };
      }
      reversals.set(target.entryId, [...(reversals.get(target.entryId) ?? []), e]);
    }
    for (const [earnId, entries] of reversals) {
      if (entries.length > 1) {
        return {
          kind: 'violated',
          expected: { earn: earnId, maxCancellations: 1 },
          actual: { earn: earnId, cancellations: entries },
          message: `earn ${earnId} has ${entries.length} committed cancellations`,
        };
      }
    }

    const action = asAction(step);
    if (action.kind !== 'cancelEarn') return na('not a cancellation');
    const { storeId, accountId, earnRequestKey } = action.input;
    const sameTarget = (a: RewardsAction) =>
      a.kind === 'cancelEarn' && a.input.storeId === storeId && a.input.accountId === accountId && a.input.earnRequestKey === earnRequestKey;
    const earnStep = history.find((h) => {
      const a = asAction(h);
      return a.kind === 'earn' && a.input.storeId === storeId && a.input.accountId === accountId && a.input.requestKey === earnRequestKey && committedEffect(h);
    });
    const committed = committedEffect(step);
    if (!earnStep) {
      if (step.result.status === 'rejected') return na('no committed earn with this key in the trace');
      return {
        kind: 'violated',
        expected: { result: 'rejected', effect: 'none (nothing to cancel)' },
        actual: { result: step.result, stateDiff: diffState(step.before, step.after) },
        message: `cancellation of ${storeId}/${accountId} earn key ${earnRequestKey} returned ok although no such earn was committed`,
      };
    }
    const earnAmount = (asAction(earnStep).input as { amount: number }).amount;
    const priorCancels = history.filter((h) => sameTarget(asAction(h)) && committedEffect(h));
    if (committed && priorCancels.length > 0) {
      return {
        kind: 'violated',
        expected: { cancellations: 1, thisStep: 'rejected or replay without effect' },
        actual: { cancellations: priorCancels.length + 1, earlierCancellationSteps: priorCancels.map((h) => h.index), stateDiff: diffState(step.before, step.after) },
        message: `earn ${storeId}/${accountId} key ${earnRequestKey} cancelled again at step ${step.index} (first at step ${priorCancels[0]?.index})`,
      };
    }
    const before = balanceOf(step.before, storeId, accountId) ?? 0;
    const after = balanceOf(step.after, storeId, accountId) ?? 0;
    // An ok answer without any state change is only legitimate as a replay of this committed request.
    const repeatedCancellation = priorCancels.some((h) => idempotencyScope(asAction(h)) === idempotencyScope(action));
    if (before < earnAmount) {
      if (!stateChanged(step) && (step.result.status === 'rejected' || repeatedCancellation)) return satisfied;
      return {
        kind: 'violated',
        expected: { result: 'rejected (would_overdraw)', balance: before, earnAmount },
        actual: { result: step.result, balance: after, stateDiff: diffState(step.before, step.after) },
        message: `cancellation of ${earnAmount} with balance ${before} was not rejected without effect (balance now ${after})`,
      };
    }
    if (step.result.status === 'ok' && !stateChanged(step) && !repeatedCancellation) {
      return {
        kind: 'violated',
        expected: { reversal: -earnAmount, balance: before - earnAmount, or: 'rejected / replay of a committed cancellation' },
        actual: { result: step.result, stateDiff: 'none' },
        message: `cancellation of earn key ${earnRequestKey} (amount ${earnAmount}) answered ok but reversed nothing and is not a replay of a committed cancellation`,
      };
    }
    if (!committed) return satisfied;
    const added = newLedgerEntries(step.before, step.after).filter((e) => e.storeId === storeId && e.accountId === accountId);
    const sourceEntries = newLedgerEntries(earnStep.before, earnStep.after).filter(
      (entry) => entry.kind === 'earn' && entry.storeId === storeId && entry.accountId === accountId,
    );
    const sourceId = sourceEntries.length === 1 ? sourceEntries[0]?.entryId : undefined;
    const exact = added.length === 1 && added[0]?.kind === 'cancel' && added[0].amount === -earnAmount && after === before - earnAmount;
    if (exact && sourceId === undefined) {
      return { kind: 'inconclusive', reason: `cannot identify a unique ledger entry for earn key ${earnRequestKey} at step ${earnStep.index}` };
    }
    if (exact && added[0]?.reverses === sourceId) return satisfied;
    return {
      kind: 'violated',
      expected: { reverses: sourceId ?? null, reversal: -earnAmount, balance: before - earnAmount, newEntries: 1 },
      actual: { newEntries: added, balance: after },
      message: `cancellation of earn key ${earnRequestKey} (amount ${earnAmount}) expected to reverse ${sourceId ?? 'an unidentified earn'}; observed ${added.map((e) => `${e.reverses}: ${e.amount}`).join(', ') || 'no reversal'} (balance ${before} -> ${after})`,
    };
  },
};

export const rewardsOracles = [
  ledgerConservation,
  idempotentReplay,
  idempotencyConflict,
  tokenSingleConsumption,
  noOverdraft,
  storeIsolation,
  cancellationPolicy,
  rejectionNoMutation,
];
