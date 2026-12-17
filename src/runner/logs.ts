/**
 * Target container log capture helpers (ADR-0019). `docker logs --timestamps` prefixes every line
 * with an RFC 3339 timestamp assigned by the daemon; stdout and stderr arrive on separate pipes
 * and are merged here in timestamp order. The text is untrusted target output: it is bounded,
 * stored as evidence and never interpreted.
 */

/** Per-session bounds. The kept part is always the most recent output. */
export const LOG_MAX_LINES = 5_000;
export const LOG_MAX_BYTES = 256 * 1024;
/** Captures start this long before the session start to absorb host/daemon clock skew. */
export const LOG_SKEW_MARGIN_MS = 1_000;

const TIMESTAMPED = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z) ?(.*)$/;

interface Line {
  readonly ts: string;
  readonly stream: 'out' | 'err';
  readonly text: string;
  readonly order: number;
}

function parse(raw: string, stream: 'out' | 'err', offset: number): Line[] {
  const lines: Line[] = [];
  const parts = raw.split('\n');
  if (parts.length > 0 && parts[parts.length - 1] === '') parts.pop();
  for (const [i, part] of parts.entries()) {
    const m = TIMESTAMPED.exec(part);
    // A line without a timestamp (should not happen with --timestamps) keeps its position after the previous one.
    const previous = lines[lines.length - 1];
    lines.push({ ts: m ? m[1]! : (previous?.ts ?? ''), stream, text: m ? m[2]! : part, order: offset + i });
  }
  return lines;
}

/** Fixed-width comparable key: RFC 3339 fractions have variable length. */
function sortKey(ts: string): string {
  const m = /^(.*T\d{2}:\d{2}:\d{2})(?:\.(\d+))?Z$/.exec(ts);
  return m ? `${m[1]}.${(m[2] ?? '').padEnd(9, '0')}` : ts;
}

export interface MergedLog {
  readonly text: string;
  readonly truncated: boolean;
  readonly lines: number;
}

/**
 * Merges timestamped stdout/stderr into one text, oldest first, each line as
 * `<timestamp> <out|err> <text>`. Keeps at most `maxLines` lines and `maxBytes` UTF-8 bytes
 * (the most recent ones). `truncatedUpstream` marks input that was already cut (line tail, CLI cap).
 */
export function mergeTimestampedLogs(stdout: string, stderr: string, opts: { maxLines?: number; maxBytes?: number; truncatedUpstream?: boolean } = {}): MergedLog {
  const maxLines = opts.maxLines ?? LOG_MAX_LINES;
  const maxBytes = opts.maxBytes ?? LOG_MAX_BYTES;
  const out = parse(stdout, 'out', 0);
  const all = [...out, ...parse(stderr, 'err', out.length)].sort((a, b) => {
    const ka = sortKey(a.ts);
    const kb = sortKey(b.ts);
    return ka < kb ? -1 : ka > kb ? 1 : a.order - b.order;
  });
  let truncated = opts.truncatedUpstream ?? false;
  let kept = all;
  if (kept.length > maxLines) {
    kept = kept.slice(kept.length - maxLines);
    truncated = true;
  }
  const rendered = kept.map((l) => `${l.ts} ${l.stream} ${l.text}`);
  let bytes = 0;
  let start = rendered.length;
  while (start > 0) {
    const size = Buffer.byteLength(rendered[start - 1]!, 'utf8') + 1;
    if (bytes + size > maxBytes) {
      truncated = true;
      break;
    }
    bytes += size;
    start--;
  }
  const lines = rendered.slice(start);
  return { text: lines.length > 0 ? `${lines.join('\n')}\n` : '', truncated, lines: lines.length };
}

/** `docker logs` arguments for one session window (the daemon filters by its own clock). */
export function logsArgs(container: string, sinceIso: string, maxLines = LOG_MAX_LINES): string[] {
  // One extra line lets the caller detect that the line cap was reached.
  return ['logs', '--timestamps', '--since', sinceIso, '--tail', String(maxLines + 1), container];
}
