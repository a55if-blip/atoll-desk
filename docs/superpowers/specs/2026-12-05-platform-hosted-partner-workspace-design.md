# DNS-free partner workspace access — design

## Intent
Enable Reservations & Sales to use its isolated Atoll Desk workspace through the existing Atoll Desk platform hostname, without requiring the partner to change DNS. The partner may later elect to connect a custom domain or subdomain; that remains optional and separate.

## Goals
- Provide a stable platform-hosted partner entry point, proposed as `/partner/reservationsandsales`.
- Resolve the partner workspace only after Firebase authentication verifies the user's email and the database confirms an active membership in the named partner tenant.
- Keep tenant identity server-derived. Never authorize from a client-supplied tenant ID, body field, or unverified hostname.
- Preserve platform-admin access on the platform host and prevent partner memberships from receiving platform-superuser override.
- Keep custom-domain DNS, Cloud Run domain mappings and TLS unchanged.
- Add tests for active membership, unknown/suspended tenant, missing/invited/suspended membership, cross-tenant denial, role separation, host allowlist and platform-admin isolation.

## Non-goals
- Do not create or modify DNS records or Cloud Run domain mappings.
- Do not activate partner access in production before tenant migrations and authenticated acceptance pass.
- Do not elevate the runtime database role or change Cloud SQL edition.
- Do not enable messaging, booking, payment, finance execution or advertising spend.

## Approaches considered
1. Wait for partner-owned DNS. This avoids code changes but leaves partner login blocked until the partner chooses and completes DNS/TLS. Rejected as the default because the user explicitly deferred DNS.
2. Add a platform-hosted partner workspace route. The platform host remains the entry point; the authenticated email plus a server-side tenant slug lookup and active membership determine access. This avoids DNS changes while preserving tenant isolation. **Selected.**
3. Trust a query/body tenant ID or allow partner roles on the platform host. Rejected because it would create a tenant-confusion or privilege-escalation path.

## Proposed behavior
- Browser entry: `https://atolldesk.xyz/app/partner/reservationsandsales`. `/app` is already the explicit workspace path on the platform apex; `/partner/...` alone remains the public marketing surface.
- Frontend derives the workspace slug from `/app/partner/:slug` and sends it as `X-Atoll-Workspace-Slug` on tenant-scoped API requests. The selector is only a lookup hint, never authorization.
- Backend accepts the selector only when the request host is an exact configured Atoll Desk platform host, the Firebase token is valid and email-verified, the tenant is active and of type `partner`, and the same email has an active membership in that tenant.
- The backend attaches the resolved tenant and role to the request. Existing partner APIs consume this server-derived context; callers cannot choose tenant IDs.
- The default-deny API boundary must distinguish platform and partner identities on the shared platform host: a partner selector may reach only an explicit allowlist of tenant-scoped partner endpoints; every legacy shared-workspace endpoint remains denied in partner context. Requests without a partner selector on the platform host must prove active membership in the canonical platform tenant before using legacy platform APIs. Do not rely on the browser hiding legacy modules.
- Missing or invalid workspace selection fails closed. Partner roles cannot access platform-only routes; platform-superuser access remains tied to a platform-tenant membership.
- Domain-based partner access remains supported for a future partner-elected DNS configuration, but is not required for this route.

## Constraints and dependencies
- Production currently lacks the tenant schema; the route cannot be activated until the 19-migration production schema and data reconciliation are complete.
- The app database role has connection access but lacks DDL privileges. No role elevation is permitted. A supported migration-admin credential or an explicitly approved database edition change is still required.
- The platform-hosted route must be tested against an isolated PostgreSQL 18 restore or staging database with real synthetic identities before deployment.

## Verification contract
- Unit tests prove selector parsing, exact platform-host enforcement and role/tenant policy.
- Repository tests prove slug-to-tenant membership lookup is server-side and active-only.
- Route tests prove same-tenant access succeeds and unknown, suspended, invited, cross-tenant and partner-to-platform access are denied.
- Staging acceptance uses dedicated synthetic Firebase identities and must have zero skipped authorization checks.
- Production deployment and partner activation remain blocked until database migration, verified production recovery, real admin acceptance and release checks pass.

## Decision
Use the platform-hosted route as the DNS-free partner access path. This is a design choice made under the user's explicit instruction to proceed autonomously without clarification. It does not authorize production deployment or any external side effect.
