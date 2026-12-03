import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';

const root = process.cwd();
const journalPath = join(root, 'drizzle/meta/_journal.json');
const journal = JSON.parse(readFileSync(journalPath, 'utf8')) as {
  entries: Array<{ idx: number; tag: string }>;
};

test('release migration journal is contiguous and every entry has one matching SQL file', () => {
  const seen = new Set<string>();

  for (const [index, entry] of journal.entries.entries()) {
    assert.equal(entry.idx, index, `journal index ${entry.idx} must equal position ${index}`);
    assert.ok(!seen.has(entry.tag), `duplicate migration tag: ${entry.tag}`);
    seen.add(entry.tag);

    const migrationPath = join(root, 'drizzle', `${entry.tag}.sql`);
    assert.ok(existsSync(migrationPath), `missing migration SQL file: ${migrationPath}`);
    assert.match(entry.tag, new RegExp(`^${String(index).padStart(4, '0')}_`));
  }
});

test('partner self-registration follows commercial promotion and supplier-rate evidence', () => {
  const tags = journal.entries.map((entry) => entry.tag);

  assert.deepEqual(tags.slice(-3), [
    '0016_ministry_catalog_commercial_promotion',
    '0017_supplier_rate_evidence',
    '0018_partner_self_registration',
  ]);
});
