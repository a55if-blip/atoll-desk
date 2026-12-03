# Atoll Desk Platform Admin and Reservations & Sales Partner Launch Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox syntax for tracking.

**Goal:** Deliver a working platform super-admin account and dashboard plus an isolated Reservations & Sales partner workspace with a verified login, partner administration and operational dashboard.

**Architecture:** Preserve the existing React/Express/Drizzle/Firebase application and the tenant-aware implementation already in the worktree. First recover and back up the existing production PostgreSQL instance, apply the reviewed additive migration chain, then deploy a verified immutable Cloud Run image and configure the existing domain's partner subdomain with HTTPS. Provision Firebase identities and tenant memberships using least privilege; verify both roles end-to-end.

**Tech Stack:** React, TypeScript, Express, Drizzle ORM, PostgreSQL, Firebase Authentication/Admin SDK, Google Cloud Run, Cloud SQL, Cloud DNS.

**Spec:** `docs/COMPLETION_GOAL_AND_RELEASE_GATE.md`; `drizzle/0005_partner_tenancy_foundation.sql` through `drizzle/0015_treasury_bank_ledger_mapping.sql`; tenant routes and access middleware in `src/server/tenantDashboardRoutes.ts` and `src/middleware/tenantAccess.ts`.

## Global Constraints
- Preserve the existing repository and all uncommitted user work.
- No new billable resources; use only the existing Cloud SQL, Cloud Run, registry and DNS resources.
- Take and verify a recoverable production backup before migrations.
- Keep platform and partner tenant data isolated; deny unknown/unverified domains and unapproved memberships.
- Platform admin: `abc@atolldesk.xyz`, role `platform_superuser`.
- Partner admin: `asif@reservationsandsales.com`, role `partner_admin`.
- Initial partner split: 50/50 of booking profit margin; Atoll Desk share maximum 60% of profit margin, never gross booking value; preserve contract and audit history.
- No plaintext email fallback, no outbound WhatsApp without human approval, no autonomous finance actions.
- Do not print passwords, tokens, API keys or secret values.
- Use secure one-time password setup/reset links; never generate or disclose static passwords.
- No Git push, PR merge or unrelated provider mutations.

## Review Focus
- Database backup/restore integrity and migration rollback safety.
- Firebase verified-email identity matching, account enumeration resistance and duplicate account handling.
- Host-header/domain spoofing and unverified partner-domain fail-closed behavior.
- Cross-tenant API/data access attempts by partner_admin and platform_superuser.
- Deployment image provenance, no-traffic health checks, and rollback to the recorded prior revision.

---

### Task 1: Production access and recoverable backup
- [ ] Verify active gcloud identity, project IAM, Cloud SQL instance state, database configuration and Cloud Run revision.
- [ ] Start only the existing approved Cloud SQL instance if stopped; record cost-relevant instance tier/state.
- [ ] Create an on-demand backup before any migration.
- [ ] Verify backup operation reaches SUCCESS and record immutable backup identifier.
- [ ] Export current migration ledger and schema metadata read-only.

### Task 2: Migration readiness and staging validation
- [ ] Reconcile migrations 0000–0015 and Drizzle journal; verify ordered, additive migrations.
- [ ] Restore the backup to an existing staging target only if one is available and authorized; otherwise validate all migrations on disposable local PostgreSQL.
- [ ] Run the full migration chain on disposable PostgreSQL and test tenant seed rows, platform/partner memberships, 50/50 terms, audit trail and indexes.
- [ ] Confirm production migration runner uses exact reviewed source and has a tested rollback/recovery procedure.

### Task 3: Firebase admin identities
- [ ] Create or safely reconcile Firebase identities for both exact admin emails; never overwrite existing credentials.
- [ ] Require email verification and deliver Firebase one-time password setup/reset links.
- [ ] Verify identity records without exposing tokens or reset links in logs.
- [ ] Verify backend Firebase ID-token audience and revoked-token checks.

### Task 4: Tenant database and authorization
- [ ] Apply reviewed migrations to production only after successful backup and staging validation.
- [ ] Verify platform tenant/domain/membership and Reservations & Sales tenant/domain/membership rows.
- [ ] Verify commission terms and audit record.
- [ ] Test platform and partner authorization, role restrictions, and cross-tenant denial.

### Task 5: Build, deploy and route
- [ ] Build the current worktree into a new immutable image tag/digest; preserve the current serving revision.
- [ ] Deploy the new revision with no traffic and verified runtime configuration/secrets.
- [ ] Run authenticated platform and partner smoke tests against the no-traffic revision.
- [ ] Route traffic only after all smoke tests pass; retain and verify rollback target.
- [ ] Configure the existing DNS zone for `reservationsandsales.atolldesk.xyz`, then verify DNS and TLS.

### Task 6: End-to-end acceptance
- [ ] Verify platform super-admin login, dashboard, partner creation/management, member management, commission terms, entitlements, audit log and readiness screen.
- [ ] Verify partner admin login, isolated dashboard, leads, resort entitlements and role-appropriate modules.
- [ ] Verify both reset flows, logout, session expiry and unauthorized access.
- [ ] Run full lint, build, unit/integration tests and production HTTP/auth smoke tests.
- [ ] Confirm no live WhatsApp send, ad spend, finance movement, or unapproved provider mutation occurred.
