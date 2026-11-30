# Atoll Desk P0 Security Remediation

## Required Cloud Run environment configuration

Set explicit `CLOUD_SQL_PROJECT_ID`, `CLOUD_SQL_REGION`, and `CLOUD_SQL_INSTANCE` (or a reviewed `DATABASE_URL`). Production refuses to start if no explicit PostgreSQL target is configured. Do not rely on code defaults.

Configure role allowlists with verified Google account emails:

- `ATOLL_ADMIN_EMAILS`: full operational administrator
- `ATOLL_FINANCE_EMAILS`: finance state and finance write operations
- `ATOLL_SALES_EMAILS`: lead and WhatsApp customer intelligence
- `ATOLL_RESERVATIONS_EMAILS`: lead and WhatsApp customer intelligence
- `ATOLL_AUDITOR_EMAILS`: reserve for future read-only audit endpoints

Values are comma-separated email addresses. The account must have a verified email. Firebase custom claims `role` or `roles` can also supply roles, but should be assigned only by a trusted Admin SDK process. Admin has all permissions. No role is inferred from a display name or request body.

## P0 changes in this patch

- Anonymous visitors now see a sign-in gate instead of the operational dashboard.
- Lead interception JSON moved out of `public/` and served only by a role-gated, `Cache-Control: no-store` endpoint.
- Finance routes require a valid Firebase ID token and `admin` or `finance` role.
- WhatsApp routes require a valid Firebase ID token and `admin`, `sales`, or `reservations` role. This includes QR status and chat/message reads.
- Grounded AI and Gemini chat generation require sign-in to prevent anonymous API quota use.
- Finance approver identity is derived from the verified account, not a caller-supplied `approvedBy` field.
- Production requires an explicit PostgreSQL target; implicit project/region fallback removed.
- Business dates and finance/WhatsApp timestamps use the Maldives business timezone (`Indian/Maldives` by default).

## Deployment follow-up required

1. Deploy this patch to a non-production staging service first.
2. Set the role allowlists in Secret Manager / Cloud Run environment configuration; never commit actual addresses or credentials into source control.
3. Securely import the lead report into the protected database (preferred), or provision the file outside Git under `private-data/` on the server. Until imported, the protected endpoint returns an empty list.
4. Purge CDN/static hosting caches and verify `/assets/aistudio/lead_interception_report_0546ca1d.json` no longer returns customer data.
5. Verify anonymous requests to `/api/finance/state`, `/api/whatsapp/intel`, `/api/whatsapp/web/status`, and `/api/chat` return HTTP 401.
6. Verify signed-in but unauthorized users receive HTTP 403. Verify allowed role accounts can complete expected workflows.
7. Review access logs for prior public downloads of the exposed JSON and follow the organization's privacy incident process.
8. This patch does not implement dual-control approval (maker/checker), granular per-account access, or an independent audit export. Those remain release gates.
