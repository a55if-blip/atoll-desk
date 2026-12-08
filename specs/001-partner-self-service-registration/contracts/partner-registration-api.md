# Partner Registration API Contract

All endpoints are available only on the configured Atoll Desk platform hostname(s) and require `Authorization: Bearer <Firebase ID token>`; the token must be valid, not revoked and have `email_verified: true`. Identity UID and email are derived from the token. All responses use `Cache-Control: private, no-store`.

## GET `/api/partners/onboarding`

Returns the registration state for the authenticated identity.

- Not registered: `200 { "registered": false }`
- Registered: `200 { "registered": true, "tenant": { "id", "slug", "displayName", "status" }, "workspace": { "hostname", "verifiedAt" }, "contact": { "whatsappE164" }, "nextSteps": [...] }`
- Unverified identity: `403`

The endpoint never accepts a tenant ID and never returns other tenant data.

## POST `/api/partners/register`

Request:

```json
{
  "displayName": "Island Travel Partners",
  "slug": "island-travel",
  "whatsappE164": "+9607000000"
}
```

The server derives `adminEmail`, Firebase UID, local user ID and hostname. Success: `201` with the pending tenant summary. A retry by the same verified UID returns that identity’s existing registration; a conflicting slug, hostname or contact owned by another registration returns `409` with a generic conflict message. Invalid fields: `400`. Missing/invalid auth: `401`; unverified identity: `403`; unavailable DB: `503`.

## PATCH `/api/partners/onboarding`

Request fields: `displayName` and/or `whatsappE164`. The server locates the tenant only by the authenticated registering UID, confirms the first-admin membership, and permits updates only while `status=pending_setup`. Success: `200` with the updated pending summary. Cross-tenant or non-owner access: `404`/`403` without tenant disclosure. No field can set tenant status, hostname, identity, commission terms, entitlements or provider credentials.

## Security invariants

- No request-body `tenantId`, `adminEmail`, `userId`, `role`, `status`, `hostname`, `verifiedAt`, `contractReference` or commission values are accepted.
- No endpoint calls DNS, Cloud Run, provider APIs, email or WhatsApp.
- Registration transaction creates tenant, domain, first-admin membership, WhatsApp contact and audit record together or not at all.
