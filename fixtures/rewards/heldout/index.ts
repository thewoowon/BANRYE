import type { RewardsServiceClass } from '../adapter.js';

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

export const HELDOUT_VARIANTS: Readonly<Record<string, HeldoutVariant>> = {};
