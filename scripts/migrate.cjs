const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { Client } = require('pg');

const environment = process.env.MIGRATION_ENVIRONMENT;
const expectedDatabase = process.env.MIGRATION_EXPECTED_DB;
const database = process.env.SQL_DB_NAME;
const migrationTable = process.env.MIGRATION_TABLE || 'atoll_production_migrations';
const gitCommit = process.env.MIGRATION_GIT_COMMIT || 'unknown';
const appDbUser = process.env.APP_DB_USER || 'ai_studio_app_user';

if (!['production', 'staging', 'verification'].includes(environment)) {
  throw new Error('MIGRATION_ENVIRONMENT must be production, staging, or verification.');
}
if (!expectedDatabase || database !== expectedDatabase) {
  throw new Error(`Database guard rejected SQL_DB_NAME=${database || 'unset'}; expected ${expectedDatabase || 'unset'}.`);
}
if (!/^[a-z_][a-z0-9_]{0,62}$/.test(migrationTable)) {
  throw new Error('MIGRATION_TABLE must be a simple lowercase PostgreSQL identifier.');
}
if (!/^[a-z_][a-z0-9_]{0,62}$/.test(appDbUser)) {
  throw new Error('APP_DB_USER must be a simple lowercase PostgreSQL role name.');
}
if (environment === 'production' && (database !== 'cloud_sql_production_database' || migrationTable !== 'atoll_production_migrations')) {
  throw new Error('Production migration target/table guard rejected this execution.');
}
if (environment === 'staging' && (database !== 'atoll_desk_staging' || migrationTable !== 'atoll_staging_migrations')) {
  throw new Error('Staging migration target/table guard rejected this execution.');
}

const migrationDirectory = '/app/drizzle';
const journal = JSON.parse(fs.readFileSync(path.join(migrationDirectory, 'meta', '_journal.json'), 'utf8'));
const entries = [...journal.entries];
for (let index = 0; index < entries.length; index += 1) {
  if (entries[index].idx !== index) throw new Error('Migration journal must be in contiguous index order.');
}
const client = new Client({
  host: process.env.SQL_HOST,
  port: Number(process.env.SQL_PORT || 5432),
  user: process.env.SQL_USER,
  password: process.env.SQL_PASSWORD,
  database,
  connectionTimeoutMillis: 20000,
  statement_timeout: 120000,
});

const sampleCounts = async () => {
  const counts = {};
  const tablesToSample = ['users', 'journal_entries', 'ci_customers', 'ci_whatsapp_chats'];
  for (let index = 0; index < tablesToSample.length; index += 1) {
    const table = tablesToSample[index];
    const exists = await client.query('SELECT to_regclass($1) IS NOT NULL AS present', [`public.${table}`]);
    if (exists.rows[0].present) {
      const result = await client.query(`SELECT count(*)::int AS n FROM public.${table}`);
      counts[table] = result.rows[0].n;
    }
  }
  return counts;
};

(async () => {
  await client.connect();
  try {
    const identity = await client.query('SELECT current_database() AS database, current_user AS db_user');
    if (identity.rows[0].database !== expectedDatabase) throw new Error('Connected database does not match the approved target.');

    const before = await sampleCounts();
    await client.query('CREATE SCHEMA IF NOT EXISTS drizzle');
    await client.query(`CREATE TABLE IF NOT EXISTS drizzle.__drizzle_migrations (
      id SERIAL PRIMARY KEY, hash text NOT NULL, created_at bigint NOT NULL
    )`);
    await client.query(`CREATE TABLE IF NOT EXISTS public.${migrationTable} (
      name text PRIMARY KEY, sha256 text NOT NULL, applied_at timestamptz NOT NULL DEFAULT now(),
      git_commit text NOT NULL, environment text NOT NULL
    )`);

    for (const entry of entries) {
      const name = `${entry.tag}.sql`;
      const file = path.join(migrationDirectory, name);
      if (!fs.existsSync(file)) throw new Error(`Migration file is missing: ${name}`);
      const sql = fs.readFileSync(file, 'utf8');
      const hash = crypto.createHash('sha256').update(sql).digest('hex');
      const createdAt = Number(entry.when);
      const custom = await client.query(`SELECT sha256 FROM public.${migrationTable} WHERE name=$1`, [name]);
      const drizzleAtTime = await client.query('SELECT hash FROM drizzle.__drizzle_migrations WHERE created_at=$1', [createdAt]);
      let hasDrizzleHashMismatch = false;
      for (const row of drizzleAtTime.rows) {
        if (row.hash !== hash) hasDrizzleHashMismatch = true;
      }
      if (hasDrizzleHashMismatch) {
        throw new Error(`Drizzle migration history hash mismatch for ${name}.`);
      }
      if (custom.rowCount && custom.rows[0].sha256 !== hash) {
        throw new Error(`Immutable migration checksum mismatch for ${name}.`);
      }

      if (custom.rowCount || drizzleAtTime.rowCount) {
        if (!custom.rowCount) {
          await client.query(`INSERT INTO public.${migrationTable}(name,sha256,git_commit,environment) VALUES($1,$2,$3,$4)`, [name, hash, gitCommit, environment]);
        }
        if (!drizzleAtTime.rowCount) {
          await client.query('INSERT INTO drizzle.__drizzle_migrations(hash,created_at) VALUES($1,$2)', [hash, createdAt]);
        }
        console.log(`SKIP ${name}`);
        continue;
      }

      await client.query('BEGIN');
      try {
        await client.query(sql);
        await client.query('INSERT INTO drizzle.__drizzle_migrations(hash,created_at) VALUES($1,$2)', [hash, createdAt]);
        await client.query(`INSERT INTO public.${migrationTable}(name,sha256,git_commit,environment) VALUES($1,$2,$3,$4)`, [name, hash, gitCommit, environment]);
        await client.query('COMMIT');
        console.log(`APPLIED ${name}`);
      } catch (error) {
        await client.query('ROLLBACK');
        throw new Error(`${name}: ${error.message}`);
      }
    }

    // Runtime role must be able to connect and operate the lead/tenant domain, but
    // finance ledgers and append-only audit/contract records remain write-restricted.
    const role = await client.query('SELECT rolname FROM pg_roles WHERE rolname=$1', [appDbUser]);
    if (role.rowCount !== 1) throw new Error(`Runtime database role ${appDbUser} does not exist.`);
    await client.query(`GRANT CONNECT ON DATABASE ${database} TO ${appDbUser}`);
    await client.query(`GRANT USAGE ON SCHEMA public TO ${appDbUser}`);
    const tables = await client.query("SELECT tablename FROM pg_tables WHERE schemaname='public' ORDER BY tablename");
    const financePrefixes = ['bank_', 'treasury_', 'journal_', 'ledger_', 'payment_', 'payout_', 'finance_', 'accounting_', 'reconciliation_'];
    const quoteIdent = (value) => `\"${String(value).replace(/\"/g, '\\"')}\"`;
    for (const { tablename } of tables.rows) {
      if (tablename === migrationTable) continue;
      const tableRef = `public.${quoteIdent(tablename)}`;
      await client.query(`GRANT SELECT ON TABLE ${tableRef} TO ${appDbUser}`);
      if (financePrefixes.some((prefix) => tablename.startsWith(prefix)) || tablename === 'journal_entries') continue;
      if (tablename === 'tenant_audit_log' || tablename === 'tenant_commission_terms') {
        await client.query(`GRANT INSERT ON TABLE ${tableRef} TO ${appDbUser}`);
        await client.query(`REVOKE UPDATE, DELETE ON TABLE ${tableRef} FROM ${appDbUser}`);
        continue;
      }
      await client.query(`GRANT INSERT, UPDATE, DELETE ON TABLE ${tableRef} TO ${appDbUser}`);
    }
    const sequences = await client.query("SELECT sequence_name FROM information_schema.sequences WHERE sequence_schema='public' ORDER BY sequence_name");
    for (const { sequence_name } of sequences.rows) {
      if (financePrefixes.some((prefix) => sequence_name.startsWith(prefix))) continue;
      await client.query(`GRANT USAGE, SELECT, UPDATE ON SEQUENCE public.${quoteIdent(sequence_name)} TO ${appDbUser}`);
    }
    const after = await sampleCounts();
    for (const [table, count] of Object.entries(before)) {
      if (after[table] !== count) throw new Error(`Existing customer data count changed for ${table}: ${count} -> ${after[table]}.`);
    }
    const runtimePrivileges = await client.query(`SELECT has_database_privilege($1,current_database(),'CONNECT') AS can_connect, has_schema_privilege($1,'public','USAGE') AS public_usage, has_table_privilege($1,'public.tenant_domains','SELECT') AS can_read_tenants, has_table_privilege($1,'public.ci_customers','INSERT') AS can_insert_leads, has_table_privilege($1,'public.tenant_audit_log','INSERT') AS can_append_audit, has_table_privilege($1,'public.tenant_audit_log','UPDATE') AS can_edit_audit, has_table_privilege($1,'public.journal_entries','INSERT') AS can_write_finance`, [appDbUser]);
    const grants = runtimePrivileges.rows[0];
    if (!grants.can_connect || !grants.public_usage || !grants.can_read_tenants || !grants.can_insert_leads || !grants.can_append_audit || grants.can_edit_audit || grants.can_write_finance) {
      throw new Error(`Runtime role privilege policy failed: ${JSON.stringify(grants)}`);
    }
    const publicTables = await client.query("SELECT count(*)::int AS n FROM information_schema.tables WHERE table_schema='public' AND table_type='BASE TABLE'");
    const drizzles = await client.query('SELECT count(*)::int AS n FROM drizzle.__drizzle_migrations');
    const custom = await client.query(`SELECT count(*)::int AS n FROM public.${migrationTable}`);
    const tenants = await client.query('SELECT count(*)::int AS n FROM public.tenants');
    const domains = await client.query('SELECT count(*)::int AS n FROM public.tenant_domains');
    const memberships = await client.query('SELECT count(*)::int AS n FROM public.tenant_memberships');
    const terms = await client.query("SELECT partner_share_pct::numeric AS partner_share_pct, platform_share_pct::numeric AS platform_share_pct, contract_reference, approved_by_email FROM public.tenant_commission_terms WHERE id='terms-reservationsandsales-2026-12-01' AND tenant_id='tenant-reservationsandsales'");
    const audit = await client.query("SELECT details_json FROM public.tenant_audit_log WHERE id='audit-initial-reservationsandsales-terms' AND target_id='terms-reservationsandsales-2026-12-01'");
    const auditDetails = audit.rowCount === 1 ? JSON.parse(audit.rows[0].details_json) : null;

    if (drizzles.rows[0].n !== entries.length || custom.rows[0].n !== entries.length) throw new Error('Migration history count does not match the journal.');
    if (tenants.rows[0].n < 2 || domains.rows[0].n < 3 || memberships.rows[0].n < 2) throw new Error('Initial platform/partner tenant records are incomplete.');
    if (terms.rowCount !== 1 || Number(terms.rows[0].partner_share_pct) !== 50 || Number(terms.rows[0].platform_share_pct) !== 50 || !terms.rows[0].contract_reference.includes('50/50 booking profit margin split')) {
      throw new Error('Reservations & Sales 50/50 booking-profit-margin terms did not verify.');
    }
    if (!auditDetails || auditDetails.partnerSharePct !== 50 || auditDetails.platformSharePct !== 50 || auditDetails.basis !== 'booking_profit_margin' || auditDetails.platformMaximumPct !== 60) {
      throw new Error('Reservations & Sales commission contract audit evidence did not verify.');
    }

    console.log('MIGRATION_COMPLETE', JSON.stringify({
      environment, database, dbUser: identity.rows[0].db_user, appDbUser, migrationCount: entries.length,
      publicTables: publicTables.rows[0].n, drizzleHistory: drizzles.rows[0].n,
      auditHistory: custom.rows[0].n, tenantCount: tenants.rows[0].n,
      domainCount: domains.rows[0].n, membershipCount: memberships.rows[0].n,
      commissionTerms: { partnerSharePct: Number(terms.rows[0].partner_share_pct), platformSharePct: Number(terms.rows[0].platform_share_pct), contractReference: terms.rows[0].contract_reference, basis: auditDetails.basis, platformMaximumPct: auditDetails.platformMaximumPct },
      runtimePrivileges: grants, sampleRowsBefore: before, sampleRowsAfter: after, gitCommit,
    }));
  } finally {
    await client.end();
  }
})().catch(() => {
  console.error('MIGRATION_FAILED');
  process.exit(1);
});
