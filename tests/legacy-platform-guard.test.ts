import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

test('legacy platform guard resolves canonical tenant membership before allowing an unscoped request', () => {
  const source = readFileSync(new URL('../server.ts', import.meta.url), 'utf8');
  const start = source.indexOf('const blockPartnerLegacyWorkspace = async');
  assert.notEqual(start, -1, 'legacy workspace guard must exist');
  const end = source.indexOf('\n  };', start);
  assert.notEqual(end, -1, 'legacy workspace guard must have a closing boundary');
  const guard = source.slice(start, end);
  assert.match(guard, /requireTenantAccess\(req,\s*res/, 'requests without tenant context must pass canonical tenant authorization');
  assert.match(guard, /req\.tenant\?\.type\s*!==\s*'platform'/, 'only platform tenant context may proceed');
});
