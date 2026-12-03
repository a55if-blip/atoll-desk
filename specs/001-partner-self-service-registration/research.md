# Research: Partner Self-Service Registration

## Decision 1: Reuse verified Firebase identity
- **Decision:** Registration and pending profile endpoints use the existing `requireAuth` middleware, then explicitly require `req.user.email_verified === true`, a non-empty Firebase UID and the server-resolved DB user ID.
- **Rationale:** `src/middleware/auth.ts` verifies Firebase ID tokens with revocation checks and resolves the local user. The current invitation flow already requires verified email.
- **Alternatives considered:** Public unauthenticated signup was rejected because it permits spoofed email and tenant squatting; a separate auth provider was rejected because it duplicates the existing trust boundary.

## Decision 2: Pending tenant lifecycle
- **Decision:** A self-registered tenant starts in `pending_setup`; its workspace hostname is reserved but not verified; its first admin membership is active only as an identity link. Normal tenant access remains blocked by existing status/domain checks.
- **Rationale:** `resolveTenantAccess` denies non-active tenants and unverified partner domains. This allows safe profile onboarding without opening operational data.
- **Alternatives considered:** Marking the tenant active or the domain verified at registration was rejected because it would expose an unprovisioned workspace.

## Decision 3: Immutable registration owner and duplicate protection
- **Decision:** Add nullable unique `registered_by_uid` to `tenants`; store the Firebase UID of the identity that registered the tenant. Use UUID tenant IDs and DB uniqueness for slug, hostname and registering UID.
- **Rationale:** Existing tenant slugs and hostnames are unique, but the schema has no stable registration-owner anchor. Email alone can change; Firebase UID is stable.
- **Alternatives considered:** Request-body tenant ID or email-only ownership were rejected. A separate registration table is unnecessary for the single first-admin relationship in this feature.

## Decision 4: Hostname derivation
- **Decision:** Derive `<slug>.<ATOLL_PARTNER_BASE_DOMAIN>` server-side; default base domain is `atolldesk.xyz`. The request cannot choose a hostname or custom domain.
- **Rationale:** Existing DNS and tenant access use exact normalized hostnames. A server-derived subdomain avoids partner-controlled host injection.
- **Alternatives considered:** Accepting arbitrary custom domains at signup was rejected; custom-domain onboarding needs a separate ownership challenge and platform Cloud Run mapping.

## Decision 5: Keep commercial approval separate
- **Decision:** Do not create commission terms, contract acceptance, property entitlements, supplier rates, provider sessions or live activation during registration.
- **Rationale:** Existing platform partner creation currently combines tenant creation with a 50/50 margin split and contract reference. Partner-led registration must not fabricate approval or bind the platform to terms.
- **Alternatives considered:** Applying default 50/50 terms was rejected because an operational default is not a signed agreement.

## Decision 6: Testable route boundary
- **Decision:** Implement a focused registration route module with injectable auth and repository operations, following `ministryCatalogAdminRoute.ts` and its Express integration-test pattern.
- **Rationale:** The current large `tenantDashboardRoutes.ts` imports global DB state and is difficult to test at route level. A focused module makes authorization and transaction outcomes independently testable.
- **Alternatives considered:** Adding more route handlers to the existing dashboard module was rejected because it couples unauthenticated tenant context assumptions to first-time onboarding.

## Known deployment prerequisites
- Migration `0018_partner_self_registration` must be reviewed and applied only after a production recovery point and restore rehearsal are available.
- The partner subdomain DNS record and Cloud Run domain mapping must be provisioned separately.
- Platform review of contract, commercial terms, provider connections and inventory entitlements remains required.
