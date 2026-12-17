import { describe, expect, it } from 'vitest';
import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import type { CapturedLog } from '../../src/core/types.js';
import { logsArgs, mergeTimestampedLogs } from '../../src/runner/logs.js';
import { MAX_TRIAL_LOGS, entryFor, renderLogFile, selectEntries, writeTargetLogs, type LogEntry } from '../../src/application/target-logs.js';
import type { TrialRecord } from '../../src/harness/trial-runner.js';
import { hashRawArtifact } from '../../src/evidence/integrity.js';
import { tempOut } from '../helpers/fixtures.js';

const log = (text: string, truncated = false): CapturedLog => ({
  source: 'test',
  from: '2026-12-17T00:00:00.000Z',
  to: '2026-12-17T00:00:05.000Z',
  truncated,
  note: 'n',
  text,
});

describe('mergeTimestampedLogs', () => {
  it('merges stdout and stderr in daemon timestamp order, tagging the stream', () => {
    const stdout = '2026-12-17T01:00:00.5Z a\n2026-12-17T01:00:02.000000001Z c\n';
    const stderr = '2026-12-17T01:00:01.25Z b\n';
    const m = mergeTimestampedLogs(stdout, stderr);
    expect(m.text).toBe('2026-12-17T01:00:00.5Z out a\n2026-12-17T01:00:01.25Z err b\n2026-12-17T01:00:02.000000001Z out c\n');
    expect(m).toMatchObject({ truncated: false, lines: 3 });
  });

  it('orders variable-length fractions numerically, not lexically', () => {
    // Lexically "01.5Z" > "01.25Z" would hold as well, but "01.5Z" vs "01.50001Z" and "01Z" need padding.
    const m = mergeTimestampedLogs('2026-12-17T01:00:01.5Z late\n', '2026-12-17T01:00:01Z early\n2026-12-17T01:00:01.49999Z mid\n');
    expect(m.text.split('\n').filter(Boolean).map((l) => l.split(' ').pop())).toEqual(['early', 'mid', 'late']);
  });

  it('keeps stream order for equal timestamps and attaches untimestamped lines to the previous one', () => {
    const m = mergeTimestampedLogs('2026-12-17T01:00:01Z one\ncontinuation\n2026-12-17T01:00:01Z two\n', '');
    expect(m.text).toBe('2026-12-17T01:00:01Z out one\n2026-12-17T01:00:01Z out continuation\n2026-12-17T01:00:01Z out two\n');
  });

  it('caps lines and bytes, keeping the most recent output and reporting truncation', () => {
    const many = Array.from({ length: 30 }, (_, i) => `2026-12-17T01:00:${String(i).padStart(2, '0')}Z line${i}`).join('\n');
    const byLines = mergeTimestampedLogs(many, '', { maxLines: 10 });
    expect(byLines).toMatchObject({ truncated: true, lines: 10 });
    expect(byLines.text.trim().split('\n').at(-1)).toContain('line29');
    expect(byLines.text).not.toContain('line19 ');
    const byBytes = mergeTimestampedLogs(many, '', { maxBytes: 100 });
    expect(byBytes.truncated).toBe(true);
    expect(Buffer.byteLength(byBytes.text)).toBeLessThanOrEqual(100);
    expect(byBytes.text).toContain('line29');
    expect(mergeTimestampedLogs('2026-12-17T01:00:01Z x\n', '', { truncatedUpstream: true }).truncated).toBe(true);
    expect(mergeTimestampedLogs('', '')).toEqual({ text: '', truncated: false, lines: 0 });
  });

  it('asks docker for one line beyond the cap so a reached cap is visible', () => {
    expect(logsArgs('c1', '2026-12-17T00:00:00.000Z', 10)).toEqual(['logs', '--timestamps', '--since', '2026-12-17T00:00:00.000Z', '--tail', '11', 'c1']);
  });
});

describe('target log evidence', () => {
  const record = (extra: Partial<TrialRecord>): TrialRecord => ({
    status: 'stopped_on_violation',
    steps: [],
    failedStepIndex: null,
    detail: null,
    violatedRules: [],
    oracleErrors: [],
    closeError: null,
    sessionFresh: true,
    ...extra,
  });

  it('entryFor: no entry when no capture was attempted; failed captures are kept with their reason', () => {
    expect(entryFor('T0001', record({}))).toBeNull();
    expect(entryFor('T0001', record({ targetLog: log('x\n'), targetLogError: null }))).toMatchObject({ label: 'T0001', error: null });
    expect(entryFor('T0002', record({ targetLog: null, targetLogError: 'docker logs failed' }))).toMatchObject({ log: null, error: 'docker logs failed' });
  });

  it('selectEntries keeps finding entries and named trials, and bounds the rest', () => {
    const trial = (i: number): LogEntry => ({ label: `T${i}`, trialStatus: 'target_error', log: log(''), error: null });
    const trials = Array.from({ length: MAX_TRIAL_LOGS + 10 }, (_, i) => trial(i));
    const finding: LogEntry = { label: 'F01-R.replay', trialStatus: 'completed', log: log(''), error: null };
    const { kept, dropped } = selectEntries([finding], trials, new Set([`T${MAX_TRIAL_LOGS + 5}`]));
    expect(kept[0]).toBe(finding);
    expect(kept.map((e) => e.label)).toContain(`T${MAX_TRIAL_LOGS + 5}`);
    expect(kept).toHaveLength(1 + MAX_TRIAL_LOGS + 1);
    expect(dropped).toBe(9);
  });

  it('writes header + verbatim text, an index with failed captures, and hashed manifest artifacts', async () => {
    const dir = await tempOut();
    const entries: LogEntry[] = [
      { label: 'T0003', trialStatus: 'target_error', log: log('2026-12-17T01:00:01Z err boom\n', true), error: null },
      { label: 'T0004', trialStatus: 'step_timeout', log: null, error: 'docker logs failed (1): no such container' },
      { label: 'F01-a/b', trialStatus: 'completed', log: log(''), error: null },
    ];
    const artifacts = await writeTargetLogs(dir, entries, 2);
    expect((await readdir(join(dir, 'target-logs'))).sort()).toEqual(['F01-a_b.log', 'T0003.log', 'index.json']);
    const text = await readFile(join(dir, 'target-logs/T0003.log'), 'utf8');
    expect(text).toBe(renderLogFile('T0003', 'target_error', entries[0]!.log!));
    expect(text).toContain('# truncated: yes');
    expect(text.endsWith('2026-12-17T01:00:01Z err boom\n')).toBe(true);
    const index = JSON.parse(await readFile(join(dir, 'target-logs/index.json'), 'utf8')) as { droppedTrialLogs: number; entries: { label: string; file: string | null; error: string | null }[] };
    expect(index.droppedTrialLogs).toBe(2);
    expect(index.entries.find((e) => e.label === 'T0004')).toMatchObject({ file: null, error: expect.stringContaining('no such container') });
    expect(artifacts.map((a) => a.path)).toEqual(['target-logs/T0003.log', 'target-logs/F01-a_b.log', 'target-logs/index.json']);
    expect(artifacts[0]!.sha256).toBe(await hashRawArtifact(join(dir, 'target-logs/T0003.log')));
    expect(await writeTargetLogs(await tempOut(), [], 0)).toEqual([]);
  });

  it('labels that collide after sanitizing get distinct files', async () => {
    const dir = await tempOut();
    const e = (label: string): LogEntry => ({ label, trialStatus: 'target_error', log: log('x\n'), error: null });
    const artifacts = await writeTargetLogs(dir, [e('F01-a/b'), e('F01-a:b')], 0);
    expect(artifacts.map((a) => a.path)).toEqual(['target-logs/F01-a_b.log', 'target-logs/F01-a_b~2.log', 'target-logs/index.json']);
  });
});
