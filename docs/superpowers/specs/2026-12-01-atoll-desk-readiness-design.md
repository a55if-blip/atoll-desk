# Atoll Desk readiness and platform-access design

## Intent
Make the authenticated Atoll Desk platform workspace usable when tenant schema is absent, without allowing partner hosts through the temporary compatibility path. Add a server-derived readiness view that distinguishes verified checks from missing production dependencies.

## Goals
- Permit only a verified, explicitly configured platform administrator to use the platform host during the tenant schema bootstrap gap.
- Keep partner/custom domains denied until tenant tables, verified DNS and membership records exist.
- Expose a read-only, authenticated platform readiness report with no secret values.
- Report schema, database, encryption, WhatsApp, email, Ads, domain and Maps readiness honestly.
- Provide a responsive, accessible readiness UI consistent with the existing design.
- Preserve platform/partner role boundaries and human approval gates.

## Non-goals
- No production database migration or data backfill.
- No new cloud resources, OAuth grants, provider mutations, DNS changes or live customer messages.
- No automatic partner activation, resort allocation, campaign changes or spending.
- No fabricated passed states for integrations not tested against the provider.

## Approaches
1. Migrate production schema immediately: rejected because the PostgreSQL Developer instance has no verified backup/restore evidence; migration could affect financial records.
2. Keep the platform workspace completely blocked: safe but prevents the platform administrator from operating or inspecting the application during recovery.
3. Exact-host platform-only bootstrap fallback plus truthful readiness surface: selected. It restores only the platform admin path and leaves partner tenancy fail-closed; it does not pretend the database migration is complete.

## Implementation calls
- Add a pure policy helper and tests for exact platform-host + verified-admin eligibility.
- Use it only in requireTenantAccess when tenant_domains is specifically missing.
- Add GET /api/system/readiness, protected by Firebase auth and admin role, querying information_schema and checking environment-variable presence only.
- Add a dedicated readiness module and navigation item for platform administrators.
- Use semantic statuses: passed, blocked, needs_owner, not_configured, warning.
- Record visual and interaction contracts in DESIGN.md and UX-CONTRACT.md.

## Remaining external decisions
- Production DB backup/export and restore proof before migrations.
- Verified Firebase admin identity and live authenticated sign-in.
- Real Maps browser key, TimelinesAI registration, Gmail/OpenPGP provisioning, Ads/Yandex authorization and hard budget enforcement.
- DNS/domain ownership and initial resort entitlements.
