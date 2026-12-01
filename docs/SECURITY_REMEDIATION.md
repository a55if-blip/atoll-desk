# Atoll Desk P0 Security Remediation

## Required Cloud Run environment configuration

Firebase authentication must use the actual deployed Firebase project, not the repository placeholder:

- Set server-side `FIREBASE_PROJECT_ID` to the verified Firebase project ID. The Admin SDK uses this value for token verification.
- `FIREBASE_AUDIENCE` is optional and defaults to `FIREBASE_PROJECT_ID`; set it only when the accepted token audience is intentionally different.
- At frontend build time, provide `VITE_FIREBASE_API_KEY`, `VITE_FIREBASE_AUTH_DOMAIN`, `VITE_FIREBASE_PROJECT_ID`, `VITE_FIREBASE_APP_ID`, and `VITE_FIREBASE_MESSAGING_SENDER_ID`. `VITE_FIREBASE_STORAGE_BUCKET` and `VITE_FIREBASE_MEASUREMENT_ID` are optional.
- The `VITE_FIREBASE_*` values are browser configuration, not server credentials. Do not put service-account private keys or other secrets in `VITE_` variables.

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

## Additional encryption gate

The previous Baileys multi-file plaintext credential store has been removed from
the live manager. WhatsApp credentials and Signal keys now use a single
OpenPGP-encrypted payload in the PostgreSQL whatsapp_session_store table.
Encryption, tamper rejection, key rotation, missing-key failure, and session
clear behavior are covered by automated tests.

The connection gate requires a configured PostgreSQL target plus the active
OpenPGP public key, private-keyring JSON array, and private-key passphrase. The
private keyring retains previous keys during rotation; the application
re-encrypts the stored payload with the active public key on load. If encrypted
persistence fails, the socket is closed and reconnect is suppressed. There is
no plaintext fallback or environment-variable bypass.

The UI continues to label pairing as security-locked and disables QR pairing
until migration 0004 and the three key settings are provisioned in Secret
Manager. The production WhatsApp manager must run as a single instance to
prevent duplicate sessions. Live QR pairing, sync, and messages are not
claimed as available.

## Deployment follow-up required

1. Deploy this patch to a non-production staging service first.
2. Set the role allowlists in Secret Manager / Cloud Run environment configuration; never commit actual addresses or credentials into source control.
3. Securely import the lead report into the protected database (preferred), or provision the file outside Git under `private-data/` on the server. Until imported, the protected endpoint returns an empty list.
4. Purge CDN/static hosting caches and verify `/assets/aistudio/lead_interception_report_0546ca1d.json` no longer returns customer data.
5. Verify anonymous requests to `/api/finance/state`, `/api/whatsapp/intel`, `/api/whatsapp/web/status`, and `/api/chat` return HTTP 401.
6. Verify signed-in but unauthorized users receive HTTP 403. Verify allowed role accounts can complete expected workflows.
7. Review access logs for prior public downloads of the exposed JSON and follow the organization's privacy incident process.
8. This patch does not implement dual-control approval (maker/checker), granular per-account access, or an independent audit export. Those remain release gates.
