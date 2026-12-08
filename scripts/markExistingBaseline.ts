import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { pool } from '../src/db/index.ts';

export interface BaselineTable {
  name: string;
  columns: string[];
}

export function extractBaselineSchema(sql: string): BaselineTable[] {
  const tables: BaselineTable[] = [];
  const pattern = /CREATE TABLE(?: IF NOT EXISTS)? "([^"]+)" \(([\s\S]*?)\);/g;
  for (const match of sql.matchAll(pattern)) {
    const columns = [...match[2].split('\n')]
      .map((line) => line.match(/^\s*"([^"]+)"\s+/)?.[1])
      .filter((column): column is string => Boolean(column));
    tables.push({ name: match[1], columns });
  }
  return tables;
}

export async function markExistingBaseline(): Promise<{ database: string; tableCount: number; hash: string; alreadyMarked: boolean }> {
  if (process.env.ATOLL_MARK_EXISTING_BASELINE !== 'true') {
    throw new Error('Set ATOLL_MARK_EXISTING_BASELINE=true only after restoring the verified snapshot and applying the baseline repair SQL.');
  }
  const expectedDatabase = String(process.env.ATOLL_EXPECTED_DATABASE_NAME || '').trim();
  if (!expectedDatabase) throw new Error('ATOLL_EXPECTED_DATABASE_NAME must match the intended restored database.');

  const baselinePath = fileURLToPath(new URL('../drizzle/0000_atoll_desk_commercial_baseline.sql', import.meta.url));
  const journalPath = fileURLToPath(new URL('../drizzle/meta/_journal.json', import.meta.url));
  const baselineSql = readFileSync(baselinePath, 'utf8');
  const journal = JSON.parse(readFileSync(journalPath, 'utf8')) as { entries: Array<{ idx: number; tag: string; when: number }> };
  const baselineEntry = journal.entries.find((entry) => entry.idx === 0);
  if (!baselineEntry || baselineEntry.tag !== '0000_atoll_desk_commercial_baseline') {
    throw new Error('The first Drizzle migration journal entry is not the expected commercial baseline.');
  }
  const expectedSchema = extractBaselineSchema(baselineSql);
  if (expectedSchema.length < 20) throw new Error('Baseline SQL did not contain the expected commercial schema.');
  const hash = createHash('sha256').update(baselineSql).digest('hex');
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const databaseResult = await client.query<{ database: string }>('SELECT current_database() AS database');
    const database = databaseResult.rows[0]?.database || '';
    if (database !== expectedDatabase) throw new Error(`Connected database ${database} does not match ATOLL_EXPECTED_DATABASE_NAME.`);

    const actualResult = await client.query<{ table_name: string; column_name: string }>(
      `SELECT table_name, column_name FROM information_schema.columns WHERE table_schema = 'public'`,
    );
    const actual = new Map<string, Set<string>>();
    for (const row of actualResult.rows) {
      const columns = actual.get(row.table_name) || new Set<string>();
      columns.add(row.column_name);
      actual.set(row.table_name, columns);
    }
    const missing = expectedSchema.flatMap((table) => {
      const actualColumns = actual.get(table.name);
      if (!actualColumns) return [`table ${table.name}`];
      return table.columns.filter((column) => !actualColumns.has(column)).map((column) => `${table.name}.${column}`);
    });
    if (missing.length) throw new Error(`Restored schema does not match the baseline; missing: ${missing.slice(0, 20).join(', ')}`);

    await client.query('CREATE SCHEMA IF NOT EXISTS drizzle');
    await client.query(`CREATE TABLE IF NOT EXISTS drizzle.__drizzle_migrations (
      id serial PRIMARY KEY, hash text NOT NULL, created_at bigint
    )`);
    const migrationRows = await client.query<{ hash: string; created_at: string }>(
      'SELECT hash, created_at FROM drizzle.__drizzle_migrations ORDER BY created_at ASC',
    );
    const existing = migrationRows.rows.find((row) => row.hash === hash && Number(row.created_at) === baselineEntry.when);
    if (existing) {
      await client.query('COMMIT');
      return { database, tableCount: expectedSchema.length, hash, alreadyMarked: true };
    }
    if (migrationRows.rows.length) throw new Error('Drizzle migration history already contains entries but not the verified baseline marker; refusing to rewrite history.');
    await client.query('INSERT INTO drizzle.__drizzle_migrations (hash, created_at) VALUES ($1, $2)', [hash, baselineEntry.when]);
    await client.query('COMMIT');
    return { database, tableCount: expectedSchema.length, hash, alreadyMarked: false };
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw error;
  } finally {
    client.release();
    await pool.end();
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  markExistingBaseline()
    .then((result) => {
      process.stdout.write(JSON.stringify({ ok: true, ...result }) + '\n');
    })
    .catch((error) => {
      process.stderr.write((error instanceof Error ? error.message : 'Baseline marker failed') + '\n');
      process.exitCode = 1;
    });
}
