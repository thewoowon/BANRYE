import type { Action, Observation } from '../../core/types.js';
import { canonicalEquals, canonicalJson } from '../../core/canonical-json.js';
import type { NeighbourEdit } from '../domain-pack.js';
import type { RewardsAction, RewardsInitial, RewardsResult, RewardsState } from './contract.js';

/**
 * Search guidance for the guided explorer (ADR-0017). Never used to judge.
 *
 * Every feature and edit is derived from the written policy (docs/rewards-domain.md), not from a
 * target implementation or a known defect:
 * - outcome of each operation (ok / replay / rejection reason);
 * - the observed balance relative to the operation's amount (the guards: insufficient points,
 *   would-overdraw), in bands zero / below / equal / above / far;
 * - idempotency scope state (new / same payload / different payload), the number of keys bound in
 *   the scope family and the age of a replayed binding, in hit-count buckets (as in coverage-guided
 *   fuzzing: 0, 1, 2, 3, 4-7, 8-15, 16+);
 * - transitions between operations on the same account (3-step paths);
 * - cross-store / unknown references and token status;
 * - the shape of the observed effect (counts of changed accounts, ledger rows, tokens);
 * - whether a query's reported balance matches the observed state.
 */

type Step = Observation<RewardsState, RewardsResult>;

const act = (step: Step): RewardsAction => step.action as RewardsAction;

export function bucket(n: number): string {
  if (n <= 3) return String(n);
  if (n <= 7) return '4-7';
  if (n <= 15) return '8-15';
  return '16+';
}

function band(balance: number | null, amount: number | null): string {
  if (balance === null || amount === null || amount <= 0) return 'na';
  if (balance < 0) return 'neg';
  if (balance === 0) return 'zero';
  if (balance < amount) return 'below';
  if (balance === amount) return 'equal';
  if (balance < 2 * amount) return 'above';
  return 'far';
}

function balanceOf(state: RewardsState, storeId: string, accountId: string): number | null {
  return state.accounts.find((a) => a.storeId === storeId && a.accountId === accountId)?.balance ?? null;
}

function outcome(result: RewardsResult): string {
  if (result.status === 'rejected') return `rej:${result.reason}`;
  return 'replayed' in result && result.replayed ? 'replay' : 'ok';
}

const changed = (step: Step) => !canonicalEquals(step.before, step.after);
const committed = (step: Step) => step.result.status === 'ok' && changed(step);

function scopeOf(a: RewardsAction): string | null {
  if (a.kind === 'query') return null;
  return canonicalJson([a.input.storeId, a.input.accountId, a.kind, a.input.requestKey]);
}
function familyOf(a: RewardsAction): string | null {
  if (a.kind === 'query') return null;
  return canonicalJson([a.input.storeId, a.input.accountId, a.kind]);
}
function payloadOf(a: RewardsAction): string {
  const { requestKey: _k, ...rest } = a.input as Record<string, unknown>;
  return canonicalJson(rest);
}

function tokenCost(initial: RewardsInitial, storeId: string, tokenId: string): number | null {
  return initial.stores.find((s) => s.storeId === storeId)?.tokens.find((t) => t.tokenId === tokenId)?.cost ?? null;
}

/** Amount of the earn committed earlier in this trial under (store, account, earnRequestKey). */
function earnAmountFor(steps: readonly Step[], upTo: number, storeId: string, accountId: string, key: string): number | null {
  for (let j = 0; j < upTo; j++) {
    const s = steps[j] as Step;
    const a = act(s);
    if (a.kind === 'earn' && a.input.storeId === storeId && a.input.accountId === accountId && a.input.requestKey === key && committed(s)) return a.input.amount;
  }
  return null;
}

function referenceKind(initial: RewardsInitial, a: RewardsAction): string {
  const store = initial.stores.find((s) => s.storeId === a.input.storeId);
  const ownAccount = store?.accounts.some((x) => x.accountId === a.input.accountId) ?? false;
  if (!ownAccount) {
    return initial.stores.some((s) => s.accounts.some((x) => x.accountId === a.input.accountId)) ? 'xacct' : 'unk';
  }
  if (a.kind === 'redeem' && !(store?.tokens.some((t) => t.tokenId === a.input.tokenId) ?? false)) {
    return initial.stores.some((s) => s.tokens.some((t) => t.tokenId === a.input.tokenId)) ? 'xtok' : 'unktok';
  }
  return 'own';
}

export function rewardsCoverageFeatures(initial: RewardsInitial, steps: readonly Step[]): string[] {
  const features = new Set<string>();
  const bound = new Map<string, { payload: string; commitIndex: number }>();
  const familyKeys = new Map<string, number>();
  const familyCommits = new Map<string, number>();
  const recent = new Map<string, string[]>();
  const stores = new Set<string>();
  const accounts = new Set<string>();

  steps.forEach((step, i) => {
    const a = act(step);
    const { storeId, accountId } = a.input;
    stores.add(storeId);
    accounts.add(`${storeId}/${accountId}`);
    const out = outcome(step.result);
    const tag = `${a.kind}:${out}`;
    features.add(`r:${tag}`);

    const balance = balanceOf(step.before, storeId, accountId);
    const amount =
      a.kind === 'redeem' ? tokenCost(initial, storeId, a.input.tokenId) : a.kind === 'cancelEarn' ? earnAmountFor(steps, i, storeId, accountId, a.input.earnRequestKey) : null;
    if (a.kind === 'redeem' || a.kind === 'cancelEarn') features.add(`b:${tag}:${band(balance, amount)}`);

    const scope = scopeOf(a);
    const family = familyOf(a);
    if (scope !== null && family !== null) {
      const prior = bound.get(scope);
      const idem = prior === undefined ? 'new' : prior.payload === payloadOf(a) ? 'same' : 'diff';
      features.add(`i:${tag}:${idem}`);
      features.add(`k:${a.kind}:${idem}:${bucket(familyKeys.get(family) ?? 0)}`);
      if (prior !== undefined) features.add(`a:${tag}:${bucket((familyCommits.get(family) ?? 0) - prior.commitIndex)}`);
      if (committed(step) && prior === undefined) {
        bound.set(scope, { payload: payloadOf(a), commitIndex: familyCommits.get(family) ?? 0 });
        familyKeys.set(family, (familyKeys.get(family) ?? 0) + 1);
      }
      if (committed(step)) familyCommits.set(family, (familyCommits.get(family) ?? 0) + 1);
    }

    const path = recent.get(`${storeId}/${accountId}`) ?? [];
    features.add(`t:${[...path.slice(-2), tag].join('>')}`);
    recent.set(`${storeId}/${accountId}`, [...path, `${a.kind}:${step.result.status}`]);

    const ref = referenceKind(initial, a);
    if (ref !== 'own') features.add(`x:${tag}:${ref}`);
    if (a.kind === 'redeem') {
      const token = step.before.tokens.find((t) => t.storeId === storeId && t.tokenId === a.input.tokenId);
      features.add(`tok:${tag}:${token?.status ?? 'none'}`);
    }

    const accountChanges = step.after.accounts.filter((x) => balanceOf(step.before, x.storeId, x.accountId) !== x.balance).length;
    const beforeRows = new Set(step.before.ledger.map((e) => canonicalJson(e)));
    const afterRows = new Set(step.after.ledger.map((e) => canonicalJson(e)));
    const added = [...afterRows].filter((r) => !beforeRows.has(r)).length;
    const removed = [...beforeRows].filter((r) => !afterRows.has(r)).length;
    const tokenChanges = step.after.tokens.filter((t) => step.before.tokens.find((u) => u.storeId === t.storeId && u.tokenId === t.tokenId)?.status !== t.status).length;
    const cap = (n: number) => String(Math.min(n, 3));
    features.add(`d:${a.kind}:${step.result.status}:${cap(accountChanges)}/${cap(added)}/${cap(removed)}/${cap(tokenChanges)}`);

    if (a.kind === 'query' && 'balance' in step.result) features.add(`q:${step.result.balance === balance ? 'consistent' : 'inconsistent'}`);
  });
  features.add(`e:${bucket(stores.size)}:${bucket(accounts.size)}`);
  return [...features].sort();
}

const KEY_POOL = Array.from({ length: 16 }, (_, i) => `k${i + 1}`);

function withInput(a: RewardsAction, patch: Record<string, unknown>): Action {
  return { kind: a.kind, input: { ...a.input, ...patch } } as Action;
}

/**
 * Structured edits around step `index`, from the state observed before that step. Edits are
 * proposals; the explorer chooses among them. Positions refer to the executed action list.
 */
export function rewardsNeighbourActions(initial: RewardsInitial, steps: readonly Step[], index: number): NeighbourEdit[] {
  const step = steps[index];
  if (!step) return [];
  const a = act(step);
  const { storeId, accountId } = a.input;
  const edits: NeighbourEdit[] = [];
  const balance = balanceOf(step.before, storeId, accountId);
  const store = initial.stores.find((s) => s.storeId === storeId);

  // Fresh request key (the scope binds a new key; longer request histories), in place or as a repeat
  // of the same operation right after it.
  if (a.kind !== 'query') {
    const used = new Set(steps.map((s) => act(s)).flatMap((x) => (x.kind === 'query' ? [] : [x.input.requestKey])));
    const fresh = KEY_POOL.find((k) => !used.has(k));
    if (fresh) {
      edits.push({ kind: 'replace', index, action: withInput(a, { requestKey: fresh }) });
      edits.push({ kind: 'insert', index: index + 1, action: withInput(a, { requestKey: fresh }) });
    }
  }

  // Locality: the same operation on an account used elsewhere in the trial.
  const others = new Map<string, { storeId: string; accountId: string }>();
  for (const s of steps) others.set(`${act(s).input.storeId}/${act(s).input.accountId}`, { storeId: act(s).input.storeId, accountId: act(s).input.accountId });
  for (const [key, ref] of [...others].sort(([x], [y]) => (x < y ? -1 : 1))) {
    if (key !== `${storeId}/${accountId}`) edits.push({ kind: 'replace', index, action: withInput(a, ref) });
  }

  // Guard boundaries relative to the observed balance.
  if (a.kind === 'earn' && balance !== null && store) {
    const amounts = new Set<number>([1]);
    for (const t of store.tokens) for (const d of [-1, 0, 1]) if (t.cost - balance + d >= 1) amounts.add(t.cost - balance + d);
    for (const amount of [...amounts].sort((x, y) => x - y)) if (amount !== a.input.amount) edits.push({ kind: 'replace', index, action: withInput(a, { amount }) });
  }
  if (a.kind === 'redeem' && store) {
    for (const t of store.tokens) if (t.tokenId !== a.input.tokenId) edits.push({ kind: 'replace', index, action: withInput(a, { tokenId: t.tokenId }) });
  }
  if (a.kind === 'cancelEarn') {
    for (let j = 0; j < index; j++) {
      const x = act(steps[j] as Step);
      if (x.kind === 'earn' && x.input.storeId === storeId && x.input.accountId === accountId && x.input.requestKey !== a.input.earnRequestKey && committed(steps[j] as Step)) {
        edits.push({ kind: 'replace', index, action: withInput(a, { earnRequestKey: x.input.requestKey }) });
      }
    }
  }

  // A committed earn can be cancelled later in the trial (after whatever follows it).
  if (a.kind === 'earn' && committed(step)) {
    const used = new Set(steps.map((s) => act(s)).flatMap((x) => (x.kind === 'query' ? [] : [x.input.requestKey])));
    const key = KEY_POOL.find((k) => !used.has(k)) ?? 'k1';
    const cancel: Action = { kind: 'cancelEarn', input: { storeId, accountId, earnRequestKey: a.input.requestKey, requestKey: key } };
    edits.push({ kind: 'insert', index: steps.length, action: cancel });
    if (index + 2 <= steps.length) edits.push({ kind: 'insert', index: index + 2, action: cancel });
  }

  // Observe the same account just before and just after the operation.
  if (a.kind !== 'query') {
    const query: Action = { kind: 'query', input: { storeId, accountId } };
    edits.push({ kind: 'insert', index, action: query });
    edits.push({ kind: 'insert', index: index + 1, action: query });
  }
  return edits;
}
