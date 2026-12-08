# DNS-Free Partner Workspace Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox syntax for tracking.

**Goal:** Give an authenticated Reservations & Sales member access to a tenant-isolated workspace at `/app/partner/reservationsandsales` without changing DNS.

**Architecture:** The route slug is an untrusted lookup hint. The backend resolves it against the active partner tenant and requires the authenticated, email-verified identity to have an active membership. A platform-host request without a partner selector requires platform-tenant membership; partner requests are limited to explicitly tenant-scoped endpoints.

**Tech Stack:** TypeScript, Express, React, Drizzle ORM, PostgreSQL, Firebase Authentication, node:test.

**Spec:** `docs/superpowers/specs/2026-12-05-platform-hosted-partner-workspace-design.md`

## Global Constraints

- No partner DNS, Cloud Run domain mapping, TLS or production traffic changes.
- Never authorize from client-supplied tenant IDs or role claims in request bodies.
- Partner data access must be derived from active tenant membership on every request.
- Legacy shared-workspace APIs remain unavailable to partner sessions.
- No runtime database role elevation, paid Cloud SQL edition change, customer messaging, booking/payment execution or ad spend.
- Keep the existing domain-hosted workspace behavior compatible for future partner-elected DNS.

## Review Focus

- A valid partner slug paired with an unrelated verified account must be denied.
- An invited or suspended membership must not gain workspace access.
- A partner member must not reach platform dashboards, finance APIs or legacy shared endpoints.
- A platform admin must retain platform access only through an active canonical platform membership.
- Unknown, malformed, duplicate, case-variant or spoofed workspace selectors must fail closed.

---

### Task 1: Pure workspace selector and membership policy

**Files:**
- Modify: `src/server/tenantPolicy.ts`
- Test: `tests/tenant-policy.test.ts`

**Interfaces:**
- Produces `resolveTenantSlugAccess(input): TenantAccessResult`, accepting exact configured platform host, workspace slug, verified email, tenant record and membership records.
- Consumes the existing `TenantAccessResult` and `TenantRole` types.

- [ ] Write tests for active same-tenant membership success; unknown slug; non-partner tenant; suspended tenant; invited/suspended/missing membership; unverified email; non-platform host; and platform-admin role isolation.
- [ ] Run `npx tsx --test tests/tenant-policy.test.ts` and observe the expected missing-export failures.
- [ ] Implement the minimal pure policy function; normalize email and slug, require exact platform-host allowlist membership, active partner tenant and active membership.
- [ ] Re-run the focused test and then `npm test`.
- [ ] Commit the policy and tests.

### Task 2: Server-side tenant resolution and API boundary

**Files:**
- Modify: `src/db/tenantRepository.ts`
- Modify: `src/middleware/tenantAccess.ts`
- Modify: `server.ts`
- Test: `tests/tenant-dashboard-architecture.test.ts` and `tests/tenant-policy.test.ts`

**Interfaces:**
- Produces repository lookup `findTenantBySlug(slug)` returning tenant id, slug, display name, type and status.
- Reads `X-Atoll-Workspace-Slug` only as a selector hint on an exact configured platform host.
- Sets `req.tenant` only after a fresh database membership lookup; existing partner routes continue consuming `req.tenant.id`.

- [ ] Add failing architecture tests requiring platform-host selector resolution and explicit partner-route isolation.
- [ ] Run the focused tests and observe failure before implementation.
- [ ] Implement tenant-by-slug lookup and middleware resolution. Keep domain-host lookup unchanged.
- [ ] Ensure the default-deny API guard rejects partner-context requests to every endpoint outside an explicit tenant-scoped partner route allowlist; requests without a selector on the platform host must have canonical platform membership before legacy workspace access.
- [ ] Run focused policy, tenant-dashboard architecture, auth middleware and route inventory tests.
- [ ] Run `npm run lint` and `npm test`.
- [ ] Commit server and tests.

### Task 3: Browser route and partner workspace context

**Files:**
- Modify: `src/utils/publicRouting.ts`
- Modify: `src/App.tsx`
- Modify: `src/components/PartnerPlatformModule.tsx`
- Test: `tests/public-landing-route.test.ts` and a focused partner workspace routing test.

**Interfaces:**
- Browser route: `/app/partner/:slug`.
- API selector: `X-Atoll-Workspace-Slug: :slug`, added to every authenticated partner API request.
- Public landing routes remain public; `/app` remains the platform workspace entry.

- [ ] Add failing tests for public apex routes, `/app`, partner slug route, malformed slug and no accidental public-route collision.
- [ ] Run focused tests and observe the expected failures.
- [ ] Implement route parsing, workspace selector propagation, and partner navigation to `/app/partner/reservationsandsales`.
- [ ] Ensure the frontend never renders legacy platform modules for a partner identity; server-side checks remain authoritative.
- [ ] Run focused tests, `npm run lint`, `npm test` and `npm run build`.
- [ ] Commit frontend and tests.

## Release verification

- Test the candidate using its tagged Cloud Run URL and the platform host header; do not modify DNS.
- Verify anonymous requests are denied, wrong-account requests receive 403, and only the authorized partner membership can load its own dashboard.
- Verify partner requests cannot access platform or finance routes.
- Keep the candidate at 0% production traffic until production migration, recovery and named-admin acceptance are separately verified.
