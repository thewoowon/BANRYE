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

  it('domain packs, oracles, strategies, harness, evidence and the runner never import fixtures, targets, application or cli', async () => {
    for (const dir of ['src/domains', 'src/oracle', 'src/strategies', 'src/harness', 'src/evidence', 'src/specification', 'src/planner', 'src/runner']) {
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
    // ADR-0015: the isolated runner's two boundary files may spawn processes (the docker CLI only);
    // only docker.ts may read the host environment (to pass the docker CLI a minimal allowlist).
    const SPAWN_ALLOWED = new Set(['src/runner/docker.ts', 'src/runner/protocol.ts']);
    // ADR-0026: the local UI server may import node:http (a loopback-only server; see the next test).
    const HTTP_SERVER_ALLOWED = new Set(['src/ui/server.ts']);
    const ENV_ALLOWED = new Set(['src/runner/docker.ts']);
    // ADR-0028: the one network model provider may import the Anthropic SDK (and nothing else here).
    const MODEL_SDK_ALLOWED = new Set(['src/providers/anthropic.ts']);
    const forbiddenImports = /^(node:)?(child_process|net|http|https|http2|dgram|tls|worker_threads|vm|cluster)$|openai|anthropic|langchain|docker/;
    for (const file of [...(await sourceFiles('src')), ...(await sourceFiles('fixtures'))]) {
      const text = await readFile(join(ROOT, file), 'utf8');
      for (const spec of await imports(file)) {
        const allowed =
          (SPAWN_ALLOWED.has(file) && /^node:child_process$/.test(spec)) ||
          (HTTP_SERVER_ALLOWED.has(file) && spec === 'node:http') ||
          (MODEL_SDK_ALLOWED.has(file) && spec === '@anthropic-ai/sdk');
        const bare = !spec.startsWith('.');
        expect(!allowed && bare && forbiddenImports.test(spec), `${file} imports ${spec}`).toBe(false);
      }
      expect(/\beval\s*\(|new\s+Function\s*\(|\bimport\s*\(/.test(text), `${file} uses dynamic evaluation/import`).toBe(false);
      if (!ENV_ALLOWED.has(file)) expect(/process\.env/.test(text), `${file} reads environment variables`).toBe(false);
      expect(/\bfetch\s*\(/.test(text), `${file} performs network fetch`).toBe(false);
    }
  });

  it('the runner spawns only the docker CLI, never a shell, and passes it a minimal environment', async () => {
    for (const file of ['src/runner/docker.ts', 'src/runner/protocol.ts']) {
      const text = await readFile(join(ROOT, file), 'utf8');
      const calls = [...text.matchAll(/\bspawn(?:Sync)?\(\s*([^,]+),/g)].map((m) => (m[1] as string).trim());
      expect(calls.length, file).toBeGreaterThan(0);
      for (const bin of calls) expect(bin, `${file} spawns ${bin}`).toBe("'docker'");
      expect(/shell\s*:\s*true/.test(text), `${file} enables a shell`).toBe(false);
      for (const line of text.split('\n').filter((l) => /\bspawn(?:Sync)?\(/.test(l))) expect(line, `${file}: every spawn must pass env: dockerEnv()`).toMatch(/env:\s*dockerEnv\(\)/);
    }
  });

  it('the local UI (ADR-0026) serves on 127.0.0.1 only and is reached only from the CLI', async () => {
    const server = await readFile(join(ROOT, 'src/ui/server.ts'), 'utf8');
    const listens = [...server.matchAll(/\.listen\(([^)]*)\)/g)].map((m) => m[1]!);
    expect(listens.length).toBeGreaterThan(0);
    for (const args of listens) expect(args, 'every listen() binds 127.0.0.1').toMatch(/'127\.0\.0\.1'/);
    expect(/createConnection|\brequest\(|\.get\(\s*['"]http/.test(server), 'the UI server makes no outbound connections').toBe(false);
    for (const file of await sourceFiles('src')) {
      if (file.startsWith('src/ui/')) continue;
      for (const spec of await imports(file)) {
        if (resolvedModule(file, spec).startsWith('src/ui/')) expect(file, `${file} imports ${spec}`).toBe('src/cli/main.ts');
      }
    }
  });

  it('the network model provider (ADR-0028) is reached only from propose and imports only the SDK and contracts', async () => {
    for (const file of await sourceFiles('src/providers')) {
      for (const spec of await imports(file)) {
        const mod = resolvedModule(file, spec);
        const ok = spec === '@anthropic-ai/sdk' || mod === 'src/core/errors.js' || mod === 'src/assist/provider.js';
        expect(ok, `${file} imports ${spec}`).toBe(true);
      }
      const text = await readFile(join(ROOT, file), 'utf8');
      expect(/maxRetries:\s*0/.test(text), `${file}: SDK retries must be off (they would spend outside the cost gate)`).toBe(true);
      expect(/fallbacks/.test(text.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '')), `${file}: no server-side model fallbacks`).toBe(false);
    }
    for (const file of await sourceFiles('src')) {
      if (file.startsWith('src/providers/')) continue;
      for (const spec of await imports(file)) {
        if (resolvedModule(file, spec).startsWith('src/providers/')) expect(file, `${file} imports ${spec}`).toBe('src/application/propose.ts');
      }
    }
  });

  it('model assistance (ADR-0020, ADR-0023) is pure and reached only from propose, explain, spec review and the CLI', async () => {
    // Pure: no file system, network or process access; its only engine dependencies are contracts and validation.
    for (const file of await sourceFiles('src/assist')) {
      for (const spec of await imports(file)) {
        const mod = resolvedModule(file, spec);
        const ok = mod === 'zod' || mod.startsWith('src/core/') || mod.startsWith('src/assist/') || mod === 'src/domains/domain-pack.js' || mod === 'src/oracle/registry.js' || mod === 'src/specification/schema.js' || mod === 'src/evidence/schemas.js';
        expect(ok, `${file} imports ${spec}`).toBe(true);
      }
    }
    // The deterministic verification path (verify, replay, benchmark, oracles, harness...) never reaches a model.
    const ASSIST_USERS = new Set(['src/application/propose.ts', 'src/application/explain.ts', 'src/application/spec-review.ts', 'src/cli/main.ts', 'src/providers/anthropic.ts']);
    for (const file of await sourceFiles('src')) {
      if (file.startsWith('src/assist/')) continue;
      for (const spec of await imports(file)) {
        const mod = resolvedModule(file, spec);
        const reachesAssist = mod.startsWith('src/assist/') || mod === 'src/application/propose.js' || mod === 'src/application/explain.js' || mod === 'src/application/spec-review.js';
        if (reachesAssist) expect(ASSIST_USERS.has(file), `${file} imports ${spec}`).toBe(true);
      }
    }
  });

  it('no residual "verifier" branding in engine identifiers', async () => {
    for (const file of [...(await sourceFiles('src')), 'package.json']) {
      const text = await readFile(join(ROOT, file), 'utf8');
      expect(/\.verifier\b|verifier\.(spec|manifest|report)|"verifier"/.test(text), file).toBe(false);
    }
  });
});
