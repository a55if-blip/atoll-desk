# Atoll Desk — no-card hosting decision

Date: 2026-12-01
Status: research and local readiness only; no provider account or resource created.

## Non-negotiable constraints
- No payment card, paid plan, billing account, or billable resource.
- No public tunnel, DNS mutation, deployment, or production exposure without explicit approval.
- Preserve PostgreSQL and the existing Drizzle schema/migrations.
- Production must fail closed if database, identity, encryption, or webhook secrets are missing.
- Do not represent a free hobby tier as a production SLA or backup guarantee.

## Current application facts
- Frontend is built to dist and configured for Firebase Hosting static deployment.
- firebase.json currently rewrites all paths to index.html; there is no deployed API rewrite/backend service.
- Backend is an Express/Node server.
- Database layer uses pg (node-postgres) and Drizzle's node-postgres adapter.
- Runtime supports DATABASE_URL and remote TLS validation in src/lib/db.ts.
- Drizzle CLI config currently requires SQL_HOST, SQL_DB_NAME, SQL_ADMIN_USER, and SQL_ADMIN_PASSWORD; DATABASE_URL-only hosted provisioning is not yet supported by that CLI config.
- The app uses Node filesystem/TLS configuration and other Node-specific packages. A Workers migration therefore requires a compatibility spike, not an assumption that Express support means every dependency works.

## Options assessed

### A. Neon PostgreSQL + existing Firebase Hosting + Cloudflare Workers backend
Recommended target to investigate, not yet approved or implemented.

Advantages:
- Retains PostgreSQL and existing migrations.
- Neon official pricing confirms $0 Free, no time limit and no credit card required; it currently lists 1 GB per project and 100 CU-hours/month. Singapore (aws-ap-southeast-1) is available for Postgres and is the closest published region to Maldives.
- Firebase Hosting Spark can serve the static frontend without a billing account.
- Cloudflare Workers Free advertises 100,000 requests/day and 10 ms CPU per invocation.

Risks and work:
- Backend must be ported/validated for Workers. Cloudflare documents Express support, but Atoll Desk's complete dependency set, database transport, filesystem access, session crypto and streaming/webhook behavior still need compatibility tests.
- Prefer Neon's serverless driver/Drizzle adapter or a proven Cloudflare-to-Postgres connection path; do not assume ordinary node-postgres sockets work unchanged.
- Free-tier limits, project suspension/scale-to-zero, egress, retention and lack of production SLA make this a constrained pilot, not a resilient production guarantee.
- Official pricing currently says Free requires no credit card; still stop if the signup flow unexpectedly requests a card or paid upgrade.

### B. Neon PostgreSQL + an always-on Node host
Not selected under current constraints.
- Minimal backend runtime changes; uses the current Express server and pg pool.
- Most hosted always-on Node services require a paid plan or payment method; no verified free/no-card always-on host has been established.
- Running the Mac as a host would require it to remain powered and connected.
- Remote iPhone access would require a secure tunnel or equivalent private ingress, which is not authorized.

### C. Cloudflare D1
Rejected for this project. D1 is SQLite-compatible, not PostgreSQL. Atoll Desk already relies on PostgreSQL-specific schema, constraints, finance and migration behavior. A full database rewrite would add risk and is not a sensible shortcut.

### D. Firebase App Hosting / Cloud Run
Rejected under current no-card constraint. Firebase App Hosting requires Blaze and a Cloud Billing account. Google Cloud Billing accounts require a payment method. Free quotas do not remove that requirement.

## Recommended staged path
1. Keep Firebase Hosting Spark for the static frontend; do not deploy yet.
2. Create a Neon Free PostgreSQL project only after the user completes/approves account signup, choosing Singapore (aws-ap-southeast-1) if offered.
3. Store the Neon connection string only in a secret manager/runtime environment; never in Git or chat. Use pooled connection string for app runtime and direct connection string for migrations if Neon instructs this.
4. Update Drizzle CLI config to accept DATABASE_URL with mandatory TLS and test the exact provider connection in staging.
5. Run migrations 0000–0014 on a disposable Neon branch/database first; verify constraints, indexes, transaction behavior, backup/export and restore procedure.
6. Run a Cloudflare Workers compatibility spike in an isolated branch/worktree. Test Express boot, pg/Neon transport, Drizzle transactions, filesystem/TLS key handling, OpenPGP, WhatsApp webhook body limits and streaming. No production deployment.
7. If compatibility passes, prepare a separate Workers deployment design with secrets, domain routing, rate limits, observability, rollback and free-tier exhaustion behavior.
8. If compatibility fails, stop and present the smallest viable alternative; do not silently switch to paid hosting or expose the Mac.

## Evidence and decision gates
- Neon official pricing states Free has no monthly cost. Neon lists Singapore as an AWS Postgres region. The official Neon pricing page explicitly says no credit card is required for Free. Re-check the signup flow before creation in case its terms change.
- Cloudflare Workers Free published limits include 100,000 requests/day and 10 ms CPU per invocation. Express has an official Workers tutorial, but that is not proof the complete Atoll Desk runtime is compatible.
- Cloudflare D1 Free is capped at 500 MB per database and is a different database model; not used.
- Firebase App Hosting requires Blaze; Cloud Billing requires a payment method; not used.
- No account, database, Worker, DNS record, tunnel, deployment, billing setup or public route was created during this assessment.

## Current decision
Proceed with Neon Free + Firebase Hosting Spark + a Cloudflare Workers compatibility spike as the preferred no-card candidate. The first irreversible/external step is Neon account/project creation; it remains pending user-side signup/approval. The Workers spike is local-only and can proceed without publishing or creating Cloudflare resources.
