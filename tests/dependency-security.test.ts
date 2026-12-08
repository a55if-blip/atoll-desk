import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

test('locked websocket-driver dependency is at least 0.8.3', () => {
  const lock = JSON.parse(readFileSync(new URL('../package-lock.json', import.meta.url), 'utf8'));
  const version = lock.packages?.['node_modules/websocket-driver']?.version;
  assert.ok(version, 'websocket-driver must be present in the production dependency lock');
  const [major, minor, patch] = String(version).split('.').map(Number);
  const patched = major > 0 || (major === 0 && (minor > 8 || (minor === 8 && patch >= 3)));
  assert.ok(patched, `websocket-driver ${version} is vulnerable; require >= 0.8.3`);
});
