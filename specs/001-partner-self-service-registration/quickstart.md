# Quickstart: Partner Self-Service Registration

## Prerequisites

- Node.js version declared by the repository and dependencies installed with `npm ci`.
- Local test environment only. Do not point `DATABASE_URL` at production.
- Use a synthetic Firebase identity or injected auth test fixture; its verified UID/email must be isolated from production.

## Configuration

- `ATOLL_PARTNER_BASE_DOMAIN` optionally overrides the generated partner subdomain base; default: `atolldesk.xyz`.
- `ATOLL_PARTNER_REGISTRATION_HOSTS` optionally lists comma-separated platform hostnames allowed to register partners; defaults to `ATOLL_PLATFORM_HOSTS`, then `atolldesk.xyz`.
- These settings do not create DNS records or Cloud Run domain mappings.

## Local validation

```bash
export FIREBASE_PROJECT_ID=dddd-ace72
export VITE_GOOGLE_MAPS_API_KEY=spec-kit-local-build-placeholder
export RETIRED_MAPS_KEY=spec-kit-retired-placeholder
npm test
npm run lint
npm run build
```

## Expected behavior

1. Verified synthetic identity registers an unused slug and valid E.164 WhatsApp number.
2. API returns `201` with `status=pending_setup` and derived hostname `<slug>.atolldesk.xyz`.
3. A repeat registration does not create a second tenant.
4. Unverified identity, invalid slug, conflicting contact or another tenant's UID is denied.
5. `GET /api/partners/onboarding` returns only the authenticated registrant's pending workspace.
6. `PATCH /api/partners/onboarding` updates only display name/contact and records an audit event.
7. `/api/tenant/context` and partner operational APIs continue to deny the pending tenant until separate activation and domain verification.

No production migration, DNS record, Cloud Run mapping, provider credential or external message is part of this quickstart.
