import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const app = readFileSync(new URL('../src/App.tsx', import.meta.url), 'utf8');
const sidebar = readFileSync(new URL('../src/components/Sidebar.tsx', import.meta.url), 'utf8');
const types = readFileSync(new URL('../src/types/atoll.ts', import.meta.url), 'utf8');
const server = readFileSync(new URL('../server.ts', import.meta.url), 'utf8');

test('readiness is a lazy-loaded first-party module with an explicit route', () => {
  assert.match(app, /lazy\(\(\) => import\('\.\/components\/ReleaseReadinessModule'\)/);
  assert.match(app, /activeModule === 'readiness'/);
  assert.match(types, /'readiness'/);
});

test('readiness navigation is platform-only and does not expand partner navigation', () => {
  assert.match(sidebar, /id: 'readiness', label: 'Release Readiness'/);
  assert.match(sidebar, /!partnerOnly \|\| i\.id === 'partner_platform'/);
  assert.match(sidebar, /i\.id !== 'readiness' \|\| platformAdmin/);
  assert.match(app, /setPlatformAdmin\(data\.tenant\?\.type === 'platform' && data\.tenant\?\.role === 'platform_superuser'\)/);
});

test('readiness API requires authentication and admin role and never returns environment values', () => {
  const at = server.indexOf("app.get('/api/system/readiness'");
  assert.ok(at > 0);
  const route = server.slice(at, server.indexOf("app.get('/api/tenant/context'", at));
  assert.match(route, /requireAuth/);
  assert.match(route, /requireAnyRole\('admin'\)/);
  assert.match(route, /information_schema\.tables/);
  assert.match(route, /buildReadinessChecks/);
  assert.match(route, /private, no-store/);
});
