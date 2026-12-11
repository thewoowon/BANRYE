import { describe, expect, it } from 'vitest';
import { join } from 'node:path';
import { recordedPath } from '../../src/application/environment.js';

describe('recordedPath (paths written into evidence)', () => {
  const root = join('/', 'home', 'someone', 'work', 'banrye');
  it('records files inside the package root relative to it, with / separators', () => {
    expect(recordedPath(root, join(root, 'fixtures', 'rewards', 'spec.json'))).toBe('fixtures/rewards/spec.json');
    expect(recordedPath(root, 'benchmarks/suites/public.json')).toBe('benchmarks/suites/public.json');
  });
  it('never records the absolute location of a file outside the root', () => {
    const outside = recordedPath(root, join('/', 'tmp', 'suite.json'));
    expect(outside).toBe('../../../../tmp/suite.json');
    expect(outside).not.toContain('someone');
  });
});
