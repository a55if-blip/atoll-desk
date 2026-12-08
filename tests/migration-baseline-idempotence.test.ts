import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const baseline = readFileSync(new URL('../drizzle/0000_atoll_desk_commercial_baseline.sql', import.meta.url), 'utf8');

test('legacy production schema baseline can be replayed without duplicate table or index errors', () => {
  const createTables = baseline.match(/CREATE TABLE(?! IF NOT EXISTS)/g) || [];
  const createIndexes = baseline.match(/CREATE (?:UNIQUE )?INDEX(?! IF NOT EXISTS)/g) || [];
  assert.equal(createTables.length, 0, `non-idempotent CREATE TABLE statements: ${createTables.length}`);
  assert.equal(createIndexes.length, 0, `non-idempotent CREATE INDEX statements: ${createIndexes.length}`);
});

test('legacy production schema baseline guards existing foreign-key constraints', () => {
  const outsideGuards = baseline.replace(/DO \$\$ BEGIN IF NOT EXISTS[\s\S]*?END IF; END \$\$;/g, '');
  const unguardedConstraints = outsideGuards.match(/ALTER TABLE\s+"[^"]+"\s+ADD CONSTRAINT/g) || [];
  const guardedConstraints = baseline.match(/pg_constraint/g) || [];
  assert.equal(unguardedConstraints.length, 0, `unguarded ADD CONSTRAINT statements: ${unguardedConstraints.length}`);
  assert.equal(guardedConstraints.length, 20, `guarded constraint count: ${guardedConstraints.length}`);
});
