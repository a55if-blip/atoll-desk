import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { extractBaselineSchema } from '../scripts/markExistingBaseline.ts';

const baselineSql = readFileSync(new URL('../drizzle/0000_atoll_desk_commercial_baseline.sql', import.meta.url), 'utf8');

test('existing-baseline marker derives every table and column from the immutable baseline SQL', () => {
  const schema = extractBaselineSchema(baselineSql);
  assert.ok(schema.length >= 20);
  const property = schema.find((table) => table.name === 'commercial_properties');
  const rates = schema.find((table) => table.name === 'rate_records');
  const availability = schema.find((table) => table.name === 'availability_records');
  assert.ok(property?.columns.includes('rooms_json'));
  assert.ok(rates?.columns.includes('tax_rule_version'));
  assert.ok(availability?.columns.includes('verified_at'));
});

test('existing-baseline marker requires explicit opt-in and an exact database name', () => {
  const source = readFileSync(new URL('../scripts/markExistingBaseline.ts', import.meta.url), 'utf8');
  assert.match(source, /ATOLL_MARK_EXISTING_BASELINE !== 'true'/);
  assert.match(source, /ATOLL_EXPECTED_DATABASE_NAME/);
  assert.match(source, /refusing to rewrite history/);
});
