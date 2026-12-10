/**
 * Reference model of the SYNTHETIC rewards policy, written as a pure transition
 * function independent from ./service.ts (it imports nothing from the SUT and is
 * not imported by the engine or by oracles).
 *
 * Purpose: conformance evidence that the *correct* fixture actually implements the
 * written policy (tests/contract/fixture-conformance.test.ts), and a cross-check of
 * the hand-calculated scenario expectations (tests/unit/reference-model.test.ts).
 * Without it, "the correct fixture shows no violations" could hide a fixture bug
 * that the invariant oracles are not designed to see.
 */
export const MODEL_MAX_EARN = 100_000;

export interface ModelState {
  readonly balances: Readonly<Record<string, number>>; // "store/account" -> points
  readonly tokens: Readonly<Record<string, { readonly cost: number; readonly consumed: boolean }>>; // "store/token"
  readonly keys: Readonly<Record<string, { readonly payload: string; readonly entry: number }>>; // committed scopes
  readonly ledger: readonly ModelEntry[];
}

/** Ledger entry; `reverses` is the 1-based entry number of the cancelled earn. */
export interface ModelEntry {
  readonly account: string;
  readonly kind: 'earn' | 'redeem' | 'cancel';
  readonly amount: number;
  readonly token: string | null;
  readonly reverses: number | null;
}

export type ModelAction =
  | { kind: 'earn'; input: { storeId: string; accountId: string; amount: number; requestKey: string } }
  | { kind: 'redeem'; input: { storeId: string; accountId: string; tokenId: string; requestKey: string } }
  | { kind: 'cancelEarn'; input: { storeId: string; accountId: string; earnRequestKey: string; requestKey: string } }
  | { kind: 'query'; input: { storeId: string; accountId: string } };

export type ModelOutcome =
  | { status: 'ok'; entry: number; replayed: boolean }
  | { status: 'ok'; balance: number }
  | { status: 'rejected'; reason: string };

export function initialModel(seed: {
  stores: readonly { storeId: string; accounts: readonly { accountId: string; openingBalance: number }[]; tokens: readonly { tokenId: string; cost: number }[] }[];
}): ModelState {
  const balances: Record<string, number> = {};
  const tokens: Record<string, { cost: number; consumed: boolean }> = {};
  for (const s of seed.stores) {
    for (const a of s.accounts) balances[`${s.storeId}/${a.accountId}`] = a.openingBalance;
    for (const t of s.tokens) tokens[`${s.storeId}/${t.tokenId}`] = { cost: t.cost, consumed: false };
  }
  return { balances, tokens, keys: {}, ledger: [] };
}

export function step(state: ModelState, action: ModelAction): { state: ModelState; outcome: ModelOutcome } {
  const account = `${action.input.storeId}/${action.input.accountId}`;
  const balance = state.balances[account];
  const rejected = (reason: string) => ({ state, outcome: { status: 'rejected' as const, reason } });
  if (balance === undefined) return rejected('unknown_account');
  if (action.kind === 'query') return { state, outcome: { status: 'ok', balance } };

  const scope = `${action.kind}|${account}|${action.input.requestKey}`;
  const payload =
    action.kind === 'earn' ? `amount=${action.input.amount}` : action.kind === 'redeem' ? `token=${action.input.tokenId}` : `earn=${action.input.earnRequestKey}`;
  const bound = state.keys[scope];
  if (bound !== undefined) {
    return bound.payload === payload
      ? { state, outcome: { status: 'ok', entry: bound.entry, replayed: true } }
      : rejected('idempotency_conflict');
  }

  const entry = state.ledger.length + 1;
  if (action.kind === 'earn') {
    const { amount } = action.input;
    if (!Number.isInteger(amount) || amount < 1 || amount > MODEL_MAX_EARN) return rejected('invalid_amount');
    return {
      state: {
        balances: { ...state.balances, [account]: balance + amount },
        tokens: state.tokens,
        keys: { ...state.keys, [scope]: { payload, entry } },
        ledger: [...state.ledger, { account, kind: 'earn', amount, token: null, reverses: null }],
      },
      outcome: { status: 'ok', entry, replayed: false },
    };
  }
  if (action.kind === 'cancelEarn') {
    // The earn is the one committed under the same account's earn scope with that key.
    const earnEntry = state.keys[`earn|${account}|${action.input.earnRequestKey}`]?.entry;
    const target = earnEntry === undefined ? undefined : state.ledger[earnEntry - 1];
    if (earnEntry === undefined || target === undefined || target.kind !== 'earn') return rejected('unknown_earn');
    if (state.ledger.some((e) => e.kind === 'cancel' && e.reverses === earnEntry)) return rejected('already_cancelled');
    if (balance < target.amount) return rejected('would_overdraw');
    return {
      state: {
        balances: { ...state.balances, [account]: balance - target.amount },
        tokens: state.tokens,
        keys: { ...state.keys, [scope]: { payload, entry } },
        ledger: [...state.ledger, { account, kind: 'cancel', amount: -target.amount, token: null, reverses: earnEntry }],
      },
      outcome: { status: 'ok', entry, replayed: false },
    };
  }
  const tokenKey = `${action.input.storeId}/${action.input.tokenId}`;
  const token = state.tokens[tokenKey];
  if (token === undefined) return rejected('unknown_token');
  if (token.consumed) return rejected('token_consumed');
  if (balance < token.cost) return rejected('insufficient_points');
  return {
    state: {
      balances: { ...state.balances, [account]: balance - token.cost },
      tokens: { ...state.tokens, [tokenKey]: { cost: token.cost, consumed: true } },
      keys: { ...state.keys, [scope]: { payload, entry } },
      ledger: [...state.ledger, { account, kind: 'redeem', amount: -token.cost, token: tokenKey, reverses: null }],
    },
    outcome: { status: 'ok', entry, replayed: false },
  };
}
