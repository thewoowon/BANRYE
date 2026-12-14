import type { RewardsServiceClass } from '../adapter.js';
import { CancelAService } from './variants/cancel-a.js';
import { CancelBService } from './variants/cancel-b.js';
import { CancelCService } from './variants/cancel-c.js';
import { EarnAService } from './variants/earn-a.js';
import { IdemAService } from './variants/idem-a.js';
import { LedgerAService } from './variants/ledger-a.js';
import { RedeemAService } from './variants/redeem-a.js';
import { RedeemBService } from './variants/redeem-b.js';
import { RedeemCService } from './variants/redeem-c.js';

/**
 * HELD-OUT VARIANT REGISTRATION POINT.
 *
 * Empty in the engine repository. Only an independent author's sealed submission
 * adds entries here (see docs/heldout/README.md). Registering a variant changes
 * files under fixtures/ only, so the engine code hash recorded at freeze time is
 * unaffected and remains verifiable.
 *
 * Entry name: lowercase letters, digits and dashes; exposed as fixture:rewards:heldout-<name>.
 * `file` is the repository-relative source path, hashed into the target content hash and the seal.
 */
export interface HeldoutVariant {
  readonly service: RewardsServiceClass;
  readonly file: string;
  readonly description: string;
}

export const HELDOUT_VARIANTS: Readonly<Record<string, HeldoutVariant>> = {
  'cancel-a': { service: CancelAService, file: 'fixtures/rewards/heldout/variants/cancel-a.ts', description: 'variant touching earn lookup during cancellation' },
  'cancel-b': { service: CancelBService, file: 'fixtures/rewards/heldout/variants/cancel-b.ts', description: 'variant touching cancellation request keys' },
  'cancel-c': { service: CancelCService, file: 'fixtures/rewards/heldout/variants/cancel-c.ts', description: 'variant touching cancellation bookkeeping' },
  'earn-a': { service: EarnAService, file: 'fixtures/rewards/heldout/variants/earn-a.ts', description: 'variant touching earn request handling' },
  'idem-a': { service: IdemAService, file: 'fixtures/rewards/heldout/variants/idem-a.ts', description: 'variant touching request bookkeeping across operations' },
  'ledger-a': { service: LedgerAService, file: 'fixtures/rewards/heldout/variants/ledger-a.ts', description: 'variant touching ledger writes' },
  'redeem-a': { service: RedeemAService, file: 'fixtures/rewards/heldout/variants/redeem-a.ts', description: 'variant touching redemption checks' },
  'redeem-b': { service: RedeemBService, file: 'fixtures/rewards/heldout/variants/redeem-b.ts', description: 'variant touching balance lookup for redemption' },
  'redeem-c': { service: RedeemCService, file: 'fixtures/rewards/heldout/variants/redeem-c.ts', description: 'variant touching token lookup' },
};
