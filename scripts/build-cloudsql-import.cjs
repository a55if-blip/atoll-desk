const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const migrationDirectory = path.resolve('drizzle');
const output = process.argv[2] || '/tmp/atoll-production-migration.sql';
const environment = process.env.MIGRATION_ENVIRONMENT || 'production';
const database = process.env.MIGRATION_EXPECTED_DB || 'cloud_sql_production_database';
const migrationTable = process.env.MIGRATION_TABLE || (environment === 'production' ? 'atoll_production_migrations' : 'atoll_verification_migrations');
const appUser = process.env.APP_DB_USER || 'ai_studio_app_user';
const gitCommit = process.env.MIGRATION_GIT_COMMIT || 'unknown';
const entries = JSON.parse(fs.readFileSync(path.join(migrationDirectory, 'meta', '_journal.json'), 'utf8')).entries;
for (let index = 0; index < entries.length; index += 1) {
  if (entries[index].idx !== index) throw new Error('Migration journal must be in contiguous index order.');
}

if (!['production','verification'].includes(environment)) throw new Error('MIGRATION_ENVIRONMENT must be production or verification.');
if (environment === 'production' && (database !== 'cloud_sql_production_database' || migrationTable !== 'atoll_production_migrations')) throw new Error('Production target/table guard rejected this import.');
if (!/^[a-z_][a-z0-9_]{0,62}$/.test(migrationTable)) throw new Error('Invalid MIGRATION_TABLE.');
if (!/^[a-z_][a-z0-9_]{0,62}$/.test(appUser)) throw new Error('Invalid APP_DB_USER.');
if (!/^[a-f0-9]{7,40}$/.test(gitCommit)) throw new Error('MIGRATION_GIT_COMMIT must be a git commit SHA.');

const q = (value) => `'${String(value).replace(/'/g, "''")}'`;
const parts = [
  '\\set ON_ERROR_STOP on',
  `-- Generated ${environment} migration import. Commit: ${gitCommit}`,
  '-- All DDL, migration history, runtime grants and postconditions run in one transaction.',
  'BEGIN;',
  'CREATE SCHEMA IF NOT EXISTS drizzle;',
  'CREATE TABLE IF NOT EXISTS drizzle.__drizzle_migrations (id SERIAL PRIMARY KEY, hash text NOT NULL, created_at bigint NOT NULL);',
  `CREATE TABLE IF NOT EXISTS public.${migrationTable} (name text PRIMARY KEY, sha256 text NOT NULL, applied_at timestamptz NOT NULL DEFAULT now(), git_commit text NOT NULL, environment text NOT NULL);`,
  `DO $$ BEGIN IF EXISTS (SELECT 1 FROM drizzle.__drizzle_migrations) THEN RAISE EXCEPTION 'Drizzle migration history is not empty; refusing full import'; END IF; IF EXISTS (SELECT 1 FROM public.${migrationTable}) THEN RAISE EXCEPTION 'Migration audit history is not empty; refusing full import'; END IF; END $$;`,
  `CREATE TEMP TABLE atoll_migration_pre_counts AS SELECT (SELECT count(*)::bigint FROM public.users) AS users, (SELECT count(*)::bigint FROM public.journal_entries) AS journal_entries, (SELECT count(*)::bigint FROM public.ci_customers) AS ci_customers, (SELECT count(*)::bigint FROM public.ci_whatsapp_chats) AS ci_whatsapp_chats;`,
];

for (const entry of entries) {
  const name = `${entry.tag}.sql`;
  const sql = fs.readFileSync(path.join(migrationDirectory, name), 'utf8');
  const hash = crypto.createHash('sha256').update(sql).digest('hex');
  parts.push(`\n-- Migration ${name}; sha256=${hash}; journal_when=${entry.when}`);
  parts.push(sql);
  parts.push(`INSERT INTO drizzle.__drizzle_migrations(hash,created_at) VALUES (${q(hash)},${Number(entry.when)});`);
  parts.push(`INSERT INTO public.${migrationTable}(name,sha256,git_commit,environment) VALUES (${q(name)},${q(hash)},${q(gitCommit)},${q(environment)});`);
}

parts.push(`
GRANT CONNECT ON DATABASE ${database} TO ${appUser};
GRANT USAGE ON SCHEMA public TO ${appUser};
DO $$
DECLARE r record;
BEGIN
  FOR r IN SELECT tablename FROM pg_tables WHERE schemaname='public' ORDER BY tablename LOOP
    IF r.tablename = ${q(migrationTable)} THEN
      CONTINUE;
    ELSIF r.tablename = 'journal_entries' OR EXISTS (
      SELECT 1 FROM unnest(ARRAY['bank_','treasury_','journal_','ledger_','payment_','payout_','finance_','accounting_','reconciliation_']) AS p(prefix)
      WHERE left(r.tablename,length(p.prefix))=p.prefix
    ) THEN
      EXECUTE format('GRANT SELECT ON TABLE public.%I TO %I',r.tablename,${q(appUser)});
    ELSIF r.tablename IN ('tenant_audit_log','tenant_commission_terms') THEN
      EXECUTE format('GRANT SELECT, INSERT ON TABLE public.%I TO %I',r.tablename,${q(appUser)});
      EXECUTE format('REVOKE UPDATE, DELETE ON TABLE public.%I FROM %I',r.tablename,${q(appUser)});
    ELSE
      EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.%I TO %I',r.tablename,${q(appUser)});
    END IF;
  END LOOP;
  FOR r IN SELECT sequence_name FROM information_schema.sequences WHERE sequence_schema='public' ORDER BY sequence_name LOOP
    IF EXISTS (
      SELECT 1 FROM unnest(ARRAY['bank_','treasury_','journal_','ledger_','payment_','payout_','finance_','accounting_','reconciliation_']) AS p(prefix)
      WHERE left(r.sequence_name,length(p.prefix))=p.prefix
    ) THEN CONTINUE; END IF;
    EXECUTE format('GRANT USAGE, SELECT ON SEQUENCE public.%I TO %I',r.sequence_name,${q(appUser)});
  END LOOP;
END $$;

DO $$
DECLARE pre record; post record; terms record; audit jsonb;
BEGIN
  SELECT * INTO pre FROM atoll_migration_pre_counts;
  SELECT (SELECT count(*)::bigint FROM public.users) AS users,
         (SELECT count(*)::bigint FROM public.journal_entries) AS journal_entries,
         (SELECT count(*)::bigint FROM public.ci_customers) AS ci_customers,
         (SELECT count(*)::bigint FROM public.ci_whatsapp_chats) AS ci_whatsapp_chats INTO post;
  IF ROW(pre.users,pre.journal_entries,pre.ci_customers,pre.ci_whatsapp_chats) IS DISTINCT FROM ROW(post.users,post.journal_entries,post.ci_customers,post.ci_whatsapp_chats) THEN
    RAISE EXCEPTION 'Existing customer row counts changed during migration';
  END IF;
  IF (SELECT count(*) FROM public.tenants) < 2 OR (SELECT count(*) FROM public.tenant_domains) < 3 OR (SELECT count(*) FROM public.tenant_memberships) < 2 THEN
    RAISE EXCEPTION 'Initial platform/partner tenant records are incomplete';
  END IF;
  SELECT partner_share_pct,platform_share_pct,contract_reference INTO terms FROM public.tenant_commission_terms WHERE id='terms-reservationsandsales-2026-12-01' AND tenant_id='tenant-reservationsandsales';
  SELECT details_json::jsonb INTO audit FROM public.tenant_audit_log WHERE id='audit-initial-reservationsandsales-terms' AND target_id='terms-reservationsandsales-2026-12-01';
  IF terms.partner_share_pct IS DISTINCT FROM 50 OR terms.platform_share_pct IS DISTINCT FROM 50 OR position('50/50 booking profit margin split' in terms.contract_reference)=0 THEN
    RAISE EXCEPTION 'Reservations & Sales 50/50 booking-profit-margin terms did not verify';
  END IF;
  IF audit->>'basis' IS DISTINCT FROM 'booking_profit_margin' OR audit->>'platformMaximumPct' IS DISTINCT FROM '60' OR audit->>'partnerSharePct' IS DISTINCT FROM '50' OR audit->>'platformSharePct' IS DISTINCT FROM '50' THEN
    RAISE EXCEPTION 'Reservations & Sales commission contract audit evidence did not verify';
  END IF;
  IF NOT has_database_privilege(${q(appUser)},current_database(),'CONNECT') OR NOT has_schema_privilege(${q(appUser)},'public','USAGE') OR NOT has_table_privilege(${q(appUser)},'public.tenant_domains','SELECT') OR NOT has_table_privilege(${q(appUser)},'public.ci_customers','INSERT') OR NOT has_table_privilege(${q(appUser)},'public.tenant_audit_log','INSERT') OR has_table_privilege(${q(appUser)},'public.tenant_audit_log','UPDATE') OR has_table_privilege(${q(appUser)},'public.journal_entries','INSERT') THEN
    RAISE EXCEPTION 'Runtime database privilege policy did not verify';
  END IF;
  IF (SELECT count(*) FROM drizzle.__drizzle_migrations) <> ${entries.length} OR (SELECT count(*) FROM public.${migrationTable}) <> ${entries.length} THEN
    RAISE EXCEPTION 'Migration history count does not match journal';
  END IF;
END $$;

SELECT 'MIGRATION_COMPLETE' AS status,
       (SELECT count(*) FROM drizzle.__drizzle_migrations) AS drizzle_migrations,
       (SELECT count(*) FROM public.${migrationTable}) AS audit_migrations,
       (SELECT count(*) FROM public.tenants) AS tenants,
       (SELECT count(*) FROM public.tenant_domains) AS domains,
       (SELECT count(*) FROM public.tenant_memberships) AS memberships,
       (SELECT count(*) FROM information_schema.tables WHERE table_schema='public' AND table_type='BASE TABLE') AS public_tables;
COMMIT;
`);

const content = parts.join('\n');
fs.writeFileSync(output, content, { mode: 0o600 });
console.log(JSON.stringify({ output, bytes: Buffer.byteLength(content), sha256: crypto.createHash('sha256').update(content).digest('hex'), migrations: entries.length, gitCommit }));
