import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';

test('npm package-lock is the sole dependency lockfile used by the Docker build', () => {
  const dockerfile = readFileSync(new URL('../Dockerfile', import.meta.url), 'utf8');
  const workflow = readFileSync(new URL('../.github/workflows/ci.yml', import.meta.url), 'utf8');
  assert.ok(existsSync(new URL('../package-lock.json', import.meta.url)));
  assert.match(dockerfile, /COPY package\.json package-lock\.json \.npmrc/);
  assert.match(dockerfile, /npm ci/);
  assert.match(workflow, /run: npm ci/);
  assert.match(workflow, /npm run (?:lint|build|test)/);
  assert.doesNotMatch(workflow, /setup-bun|bun install|bun run|bunx/);
  assert.equal(existsSync(new URL('../bun.lock', import.meta.url)), false);
});
