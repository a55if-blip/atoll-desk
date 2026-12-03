# Partner Self-Service Registration — Design

**Date:** 2026-12-03
**Project:** Atoll Desk
**Scope:** Partner self-registration and pending workspace setup

## Intent

Allow a real partner representative to register their own business workspace using a verified Atoll Desk identity, instead of requiring the platform operator to pre-create a tenant and invite an administrator. This is the first safe step toward partner-led onboarding.

## Existing behavior

- `POST /api/platform/partners` in `src/server/tenantDashboardRoutes.ts` is platform-owner-only. It creates an active tenant, an unverified primary domain, an invited administrator, a WhatsApp contact and approved commission terms in one transaction.
- Firebase `requireAuth` verifies ID tokens with revocation checks; `requireTenantAccess` requires a verified email, a recognized hostname, an active tenant, a verified domain and an active membership.
- Invitation acceptance is scoped to the exact invited verified email on a verified partner domain.
- The tenant schema currently has unique tenant slugs and hostnames, but no immutable self-registration identity field.
- The partner UI is coupled to `/api/tenant/context`, which requires a tenant membership and therefore has no first-time registration state.

## Approaches considered

1. **Public unauthenticated registration** — rejected. It enables tenant squatting, email spoofing and automated spam.
2. **Verified Firebase registration with atomic pending tenant creation** — selected. It reuses the existing identity system, creates the first admin from the verified token, and keeps the tenant inactive until platform-controlled activation. It minimizes new infrastructure and supports reliable tests.
3. **Continue platform-preloaded tenant + invite** — rejected as the primary path. It does not satisfy partner-led registration and creates a platform operations bottleneck; it remains available as a controlled exception for support/recovery.

## Proposed behavior

- The partner signs in with the existing Firebase authentication flow and verifies their email.
- They submit business display name, a preferred slug and WhatsApp number in E.164 format.
- The server derives the administrator email and immutable UID from the verified token. It derives `<slug>.atolldesk.xyz` from the configured base domain; the client cannot select an arbitrary hostname or tenant ID.
- One database transaction creates a `pending_setup` partner tenant, reserves its primary hostname, links the verified first administrator as an active `partner_admin`, stores the WhatsApp contact and writes an audit event.
- The tenant records the registering Firebase UID with a uniqueness safeguard, preventing a second self-registration by the same identity.
- A narrow onboarding endpoint lets that administrator read/update their own registration profile while pending. It does not grant normal tenant dashboard access.
- Platform approval, custom-domain DNS verification, Cloud Run mapping, contract/commission terms, supplier agreements, property entitlements, WhatsApp/ads credentials and activation remain separate workflows.

## Goals

- Partner-led registration with verified identity.
- Atomic, idempotent and auditable tenant creation.
- First administrator identity anchored to Firebase UID.
- No tenant access until platform activation and domain readiness.
- A mobile-friendly registration and pending-setup experience.

## Non-goals

- Becoming the legal owner or administrator of a partner business.
- Signing or accepting partner contracts or commission terms.
- Automatically activating tenants, DNS, Cloud Run mappings or custom domains.
- Granting resort/property entitlements, supplier rates or live availability.
- Connecting provider credentials, sending WhatsApp/email messages, enabling ads or spending money.
- Migrating production data or applying production migrations.

## Constraints and security

- Existing Express/TypeScript/Drizzle/Firebase/React architecture is retained.
- Identity UID and email come only from `requireAuth`; `email_verified` must be true.
- Registration endpoint must not use `requireTenantAccess` because the user has no tenant yet; it must enforce verified identity directly.
- Pending profile endpoints must query by both the requested workspace ID and authenticated Firebase UID/email membership; no request-body tenant ID can select an arbitrary tenant.
- Unique slug/domain/registration UID constraints handle races; all creation rows and audit record commit or roll back together.
- The existing `requireTenantAccess` remains deny-by-default for pending tenant status and unverified domain.
- WhatsApp contact is data supplied by the partner, not a connected provider session.
- No new paid services or production mutations.

## Open implementation decisions (builder-owned)

- Use a UUID-based tenant primary key so slug renames and conflicts do not affect tenant identity.
- Add a nullable unique `registered_by_uid` column to `tenants` for self-registration idempotency; legacy and platform tenants remain null.
- Use `ATOLL_PARTNER_BASE_DOMAIN` with `atolldesk.xyz` as the safe default, and reject platform-reserved slugs.
- Provide a new first-time registration/pending-setup UI state rather than trying to route pending tenants through the normal partner dashboard.

## Success

A verified synthetic user can register once, receive a pending workspace and first-admin membership, see/update their own onboarding details, and remain blocked from operational partner APIs until separate platform activation. Duplicate and cross-tenant attempts are denied; all tests pass.
