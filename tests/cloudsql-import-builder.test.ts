import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import test from 'node:test';

const root = process.cwd();
const builderPath = resolve(root, 'scripts/build-cloudsql-import.cjs');

test('Cloud SQL import builder rejects a migration journal that is not already in index order', () => {
  const workspace = mkdtempSync(join(tmpdir(), 'atoll-import-order-'));
  const migrationDir = join(workspace, 'drizzle');
  const metaDir = join(migrationDir, 'meta');
  const outputPath = join(workspace, 'migration.sql');
  mkdirSync(metaDir, { recursive: true });
  writeFileSync(join(metaDir, '_journal.json'), JSON.stringify({ entries: [
    { idx: 1, tag: '0001_second', when: 2 },
    { idx: 0, tag: '0000_first', when: 1 },
  ] }));
  writeFileSync(join(migrationDir, '0000_first.sql'), 'SELECT 1;\n');
  writeFileSync(join(migrationDir, '0001_second.sql'), 'SELECT 2;\n');

  try {
    const result = spawnSync(process.execPath, [builderPath, outputPath], {
      cwd: workspace,
      encoding: 'utf8',
      env: {
        ...process.env,
        MIGRATION_ENVIRONMENT: 'verification',
        MIGRATION_EXPECTED_DB: 'verification_db',
        MIGRATION_TABLE: 'atoll_verification_migrations',
        APP_DB_USER: 'ai_studio_app_user',
        MIGRATION_GIT_COMMIT: 'abcdef1234567',
      },
    });
    assert.notEqual(result.status, 0, 'an out-of-order journal must be rejected, not silently reordered');
    assert.match(`${result.stdout}\n${result.stderr}`, /journal.*order|order.*journal/i);
  } finally {
    rmSync(workspace, { recursive: true, force: true });
  }
});
