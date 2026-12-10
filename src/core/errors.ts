/**
 * Error taxonomy. The distinction matters for verdicts and exit codes:
 * - ConfigError: user-supplied spec/budget/target is invalid (exit 3, nothing executed).
 * - UnsupportedActionError: adapter cannot perform an action (inconclusive, never success).
 * - InternalError: BANRYE itself misbehaved, e.g. an oracle threw (exit 3).
 * Target exceptions during execution are *not* errors of BANRYE; they are recorded
 * as `target_error` trial outcomes and make the run `partial`.
 */
export class ConfigError extends Error {
  readonly issues: readonly string[];
  constructor(message: string, issues: readonly string[] = []) {
    super(issues.length > 0 ? `${message}\n  - ${issues.join('\n  - ')}` : message);
    this.name = 'ConfigError';
    this.issues = issues;
  }
}

export class UnsupportedActionError extends Error {
  readonly actionKind: string;
  constructor(actionKind: string) {
    super(`unsupported action kind: ${actionKind}`);
    this.name = 'UnsupportedActionError';
    this.actionKind = actionKind;
  }
}

export class InternalError extends Error {
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = 'InternalError';
  }
}

/** Render any thrown value as a bounded, single-line string safe for evidence files. */
export function describeError(error: unknown, maxLength = 500): string {
  let text: string;
  if (error instanceof Error) text = `${error.name}: ${error.message}`;
  else {
    try {
      text = `non-error thrown: ${JSON.stringify(error)}`;
    } catch {
      text = 'non-error thrown (unserializable)';
    }
  }
  text = text.replace(/\s+/g, ' ').trim();
  return text.length > maxLength ? `${text.slice(0, maxLength)}…` : text;
}
