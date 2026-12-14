import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { dockerEnv } from './docker.js';

export const TARGET_PROTOCOL = 'banrye.target-protocol/v1';

export class ProtocolError extends Error {
  override readonly name = 'ProtocolError';
}

/**
 * JSON Lines client for banrye.target-protocol/v1 over the stdio of a `docker run -i` process.
 * One request in flight at a time. Responses are bounded (maxLineBytes); a violation, a timeout,
 * malformed output or process exit makes the channel unusable and the caller tears the pod down.
 */
export class ProtocolChannel {
  private readonly child: ChildProcessWithoutNullStreams;
  private buffer = '';
  private stderrTail = '';
  private nextId = 1;
  private pending: { id: number; resolve: (v: unknown) => void; reject: (e: Error) => void; timer: NodeJS.Timeout } | null = null;
  private broken: Error | null = null;

  constructor(dockerArgs: readonly string[], private readonly maxLineBytes: number) {
    this.child = spawn('docker', dockerArgs, { env: dockerEnv(), stdio: ['pipe', 'pipe', 'pipe'] });
    this.child.stdout.on('data', (chunk: Buffer) => this.onData(chunk.toString('utf8')));
    this.child.stderr.on('data', (chunk: Buffer) => {
      this.stderrTail = (this.stderrTail + chunk.toString('utf8')).slice(-4096);
    });
    this.child.on('error', (e) => this.fail(new ProtocolError(`adapter process error: ${String(e)}`)));
    this.child.on('close', (code) => this.fail(new ProtocolError(`adapter process exited (${String(code)})${this.stderrTail ? `: ${this.stderrTail.trim().slice(-300)}` : ''}`)));
    this.child.stdin.on('error', () => undefined);
  }

  get usable(): boolean {
    return this.broken === null;
  }

  /** A request is still waiting for its response (e.g. the harness gave up on a step). */
  get busy(): boolean {
    return this.pending !== null;
  }

  request(op: string, payload: Record<string, unknown>, timeoutMs: number): Promise<unknown> {
    if (this.broken) return Promise.reject(this.broken);
    if (this.pending) return Promise.reject(new ProtocolError('protocol request already in flight'));
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => this.fail(new ProtocolError(`no response to ${op} within ${timeoutMs} ms`)), timeoutMs);
      this.pending = { id, resolve, reject, timer };
      this.child.stdin.write(`${JSON.stringify({ id, op, ...payload })}\n`);
    });
  }

  close(): void {
    this.fail(new ProtocolError('channel closed'));
  }

  private onData(text: string): void {
    this.buffer += text;
    if (this.buffer.length > this.maxLineBytes && !this.buffer.includes('\n')) {
      this.fail(new ProtocolError(`adapter output line exceeds ${this.maxLineBytes} bytes`));
      return;
    }
    let newline = this.buffer.indexOf('\n');
    while (newline >= 0) {
      const line = this.buffer.slice(0, newline);
      this.buffer = this.buffer.slice(newline + 1);
      if (line.length > this.maxLineBytes) {
        this.fail(new ProtocolError(`adapter output line exceeds ${this.maxLineBytes} bytes`));
        return;
      }
      if (line.trim().length > 0) this.onLine(line);
      newline = this.buffer.indexOf('\n');
    }
  }

  private onLine(line: string): void {
    const pending = this.pending;
    let message: unknown;
    try {
      message = JSON.parse(line);
    } catch {
      this.fail(new ProtocolError('adapter wrote a line that is not JSON'));
      return;
    }
    const m = message as { id?: unknown; ok?: unknown; value?: unknown; error?: unknown };
    if (!pending || m.id !== pending.id) {
      this.fail(new ProtocolError(`unexpected protocol response id ${String(m.id)}`));
      return;
    }
    clearTimeout(pending.timer);
    this.pending = null;
    if (m.ok === true) pending.resolve(m.value);
    else pending.reject(new ProtocolError(`target error: ${typeof m.error === 'string' ? m.error.slice(0, 500) : 'unspecified'}`));
  }

  private fail(error: Error): void {
    if (!this.broken) this.broken = error;
    const pending = this.pending;
    this.pending = null;
    if (pending) {
      clearTimeout(pending.timer);
      pending.reject(error);
    }
    if (this.child.exitCode === null && !this.child.killed) this.child.kill('SIGKILL');
  }
}
