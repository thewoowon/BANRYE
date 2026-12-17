import { canonicalHash } from './canonical-json.js';
import type { Rule } from './types.js';

/**
 * Hash of what an approver approves (ADR-0020): every field of the rule except the approval state and the
 * approval record itself. Canonical JSON, so key order and whitespace do not matter.
 */
export function ruleContentHash(rule: Rule): string {
  const { approval: _approval, approvalRecord: _record, ...content } = rule;
  return canonicalHash(content);
}
