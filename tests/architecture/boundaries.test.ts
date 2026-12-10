import { describe, expect, it } from 'vitest';
import { readFile, readdir } from 'node:fs/promises';
import { join, relative, dirname, resolve } from 'node:path';

const ROOT = resolve(import.meta.dirname, '../..');

async function sourceFiles(dir: string): Promise<string[]> {
  const out: string[] = [];
  for (const entry of await readdir(join(ROOT, dir), { withFileTypes: true })) {
    const rel = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...(await sourceFiles(rel)));
    else if (entry.name.endsWith('.ts')) out.push(rel);
  }
  return out;
}

async function imports(file: string): Promise<string[]> {
  const text = await readFile(join(ROOT, file), 'utf8');
  return [...text.matchAll(/(?:import|export)[^'";]*?from\s+['"]([^'"]+)['"]/g)].map((m) => m[1]!);
}

function resolvedModule(file: string, spec: string): string {
  return spec.startsWith('.') ? relative(ROOT, resolve(ROOT, dirname(file), spec)) : spec;
}

describe('architecture boundaries (G13 code inspection)', () => {
  it('core imports only node built-ins and core', async () => {
    for (const file of await sourceFiles('src/core')) {
      for (const spec of await imports(file)) {
        const mod = resolvedModule(file, spec);
        expect(mod.startsWith('src/core/') || mod.startsWith('node:'), `${file} imports ${spec}`).toBe(true);
      }
    }
  });

  it('domain packs, oracles, strategies, harness and evidence never import fixtures, targets, application or cli', async () => {
    for (const dir of ['src/domains', 'src/oracle', 'src/strategies', 'src/harness', 'src/evidence', 'src/specification', 'src/planner']) {
      for (const file of await sourceFiles(dir)) {
        for (const spec of await imports(file)) {
          const mod = resolvedModule(file, spec);
          expect(/^(fixtures|src\/targets|src\/application|src\/cli)\//.test(mod), `${file} imports ${spec}`).toBe(false);
        }
      }
    }
  });

  it('benchmark statistics and suite schema import only core, node built-ins and zod', async () => {
    for (const file of await sourceFiles('src/benchmark')) {
      for (const spec of await imports(file)) {
        const mod = resolvedModule(file, spec);
        expect(mod.startsWith('src/core/') || mod.startsWith('node:') || mod === 'zod', `${file} imports ${spec}`).toBe(true);
      }
    }
  });

  it('fixtures (SUT) import only core contracts, never oracles or domain packs', async () => {
    for (const file of await sourceFiles('fixtures')) {
      for (const spec of await imports(file)) {
        const mod = resolvedModule(file, spec);
        expect(mod.startsWith('fixtures/') || mod.startsWith('src/core/'), `${file} imports ${spec}`).toBe(true);
      }
    }
  });

  it('the reference model is independent of the service under test', async () => {
    expect(await imports('fixtures/rewards/reference-model.ts')).toEqual([]);
  });

  it('only the target registry composes fixtures into the engine', async () => {
    for (const file of await sourceFiles('src')) {
      for (const spec of await imports(file)) {
        if (resolvedModule(file, spec).startsWith('fixtures/')) expect(file).toBe('src/targets/registry.ts');
      }
    }
  });

  it('no process spawning, network clients, dynamic code evaluation or LLM SDKs in engine or fixtures', async () => {
    const forbiddenImports = /^(node:)?(child_process|net|http|https|http2|dgram|tls|worker_threads|vm|cluster)$|openai|anthropic|langchain|docker/;
    for (const file of [...(await sourceFiles('src')), ...(await sourceFiles('fixtures'))]) {
      const text = await readFile(join(ROOT, file), 'utf8');
      for (const spec of await imports(file)) expect(forbiddenImports.test(spec), `${file} imports ${spec}`).toBe(false);
      expect(/\beval\s*\(|new\s+Function\s*\(|\bimport\s*\(/.test(text), `${file} uses dynamic evaluation/import`).toBe(false);
      expect(/process\.env/.test(text), `${file} reads environment variables`).toBe(false);
      expect(/\bfetch\s*\(/.test(text), `${file} performs network fetch`).toBe(false);
    }
  });

  it('no residual "verifier" branding in engine identifiers', async () => {
    for (const file of [...(await sourceFiles('src')), 'package.json']) {
      const text = await readFile(join(ROOT, file), 'utf8');
      expect(/\.verifier\b|verifier\.(spec|manifest|report)|"verifier"/.test(text), file).toBe(false);
    }
  });
});
