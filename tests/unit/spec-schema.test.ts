import { describe, expect, it } from 'vitest';
import { ConfigError } from '../../src/core/errors.js';
import { DOMAINS } from '../../src/application/domains.js';
import { parseSpecPack } from '../../src/specification/schema.js';
import { loadSpecFile } from '../../src/specification/load.js';
import { cloneSpec, SPEC_PATH, tempOut } from '../helpers/fixtures.js';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';

function expectConfigError(raw: unknown, fragment: RegExp): void {
  try {
    parseSpecPack(raw, DOMAINS);
  } catch (error) {
    expect(error).toBeInstanceOf(ConfigError);
    expect((error as Error).message).toMatch(fragment);
    return;
  }
  throw new Error('expected ConfigError');
}

describe('specification schema (G02)', () => {
  it('accepts the shipped spec pack (contract v2)', async () => {
    const loaded = await loadSpecFile(SPEC_PATH, DOMAINS);
    expect(loaded.pack.rules.map((r) => r.id)).toEqual(['INV-001', 'INV-002', 'INV-003', 'INV-004', 'INV-005', 'INV-006', 'INV-007', 'INV-008']);
    expect(loaded.hash).toMatch(/^sha256:/);
  });

  it('rejects duplicate rule IDs', () => {
    const spec = cloneSpec();
    spec.rules.push({ ...spec.rules[0]! });
    expectConfigError(spec, /duplicate rule id: INV-001/);
  });

  it('rejects an unknown oracle', () => {
    const spec = cloneSpec();
    spec.rules[0]!.oracleId = 'rewards.does-not-exist@1';
    expectConfigError(spec, /unknown oracle rewards\.does-not-exist@1/);
  });

  it('rejects an unknown oracle even on a draft rule', () => {
    const spec = cloneSpec();
    const rule = spec.rules[0]! as Record<string, unknown>;
    rule['approval'] = 'draft';
    delete rule['approvalRecord'];
    rule['oracleId'] = 'eval:anything';
    expectConfigError(spec, /unknown oracle eval:anything/);
  });

  it('rejects invalid oracle params', () => {
    const spec = cloneSpec();
    (spec.rules[1]! as { params: unknown }).params = { operations: ['transfer'] };
    expectConfigError(spec, /INV-002 params/);
    const spec2 = cloneSpec();
    (spec2.rules[0]! as { params: unknown }).params = { unexpected: true };
    expectConfigError(spec2, /INV-001 params/);
  });

  it('rejects an approved rule without approval record', () => {
    const spec = cloneSpec();
    delete (spec.rules[0]! as Record<string, unknown>)['approvalRecord'];
    expectConfigError(spec, /approved rules require an approvalRecord/);
  });

  it('rejects unknown fields, wrong schemaVersion, unknown domain and contract mismatch', () => {
    expectConfigError({ ...cloneSpec(), extra: 1 }, /invalid specification pack/);
    expectConfigError({ ...cloneSpec(), schemaVersion: 'verifier.spec/v0' }, /schemaVersion/);
    expectConfigError({ ...cloneSpec(), domain: 'payments' }, /unknown domain: payments/);
    expectConfigError({ ...cloneSpec(), domainContractVersion: '1' }, /contract version mismatch/);
  });

  it('rejects structurally invalid input', () => {
    expectConfigError(null, /invalid specification pack/);
    expectConfigError({ ...cloneSpec(), rules: [] }, /rules/);
    expectConfigError({ ...cloneSpec(), rules: [{ id: 'X' }] }, /invalid specification pack/);
    const spec = cloneSpec();
    (spec.rules[0]! as Record<string, unknown>)['approval'] = 'auto-approved';
    expectConfigError(spec, /approval/);
  });

  it('rejects non-JSON spec files', async () => {
    const dir = await tempOut();
    const path = join(dir, 'bad.json');
    await writeFile(path, '{ not json');
    await expect(loadSpecFile(path, DOMAINS)).rejects.toThrow(/not valid JSON/);
    await expect(loadSpecFile(join(dir, 'missing.json'), DOMAINS)).rejects.toThrow(ConfigError);
  });
});
