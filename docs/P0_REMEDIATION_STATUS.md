# Atoll Desk P0 Remediation Status

## Changes included in this candidate

- The operational React workspace now displays a sign-in gate before rendering the dashboard.
- The public lead-interception JSON was removed from `public/`; the backend exposes a no-store, role-gated endpoint instead. The original customer export is intentionally not included in this patch archive or Git. The endpoint returns an empty list until records are securely imported into PostgreSQL or the private server-side file is provisioned.
- Finance routes require a Firebase ID token plus `admin` or `finance` authorization. The finance health probe remains available for infrastructure monitoring and returns health metadata only.
- WhatsApp routes, including QR/session status and chat/message reads, require a Firebase ID token plus `admin`, `sales`, or `reservations` authorization.
- AI chat and grounded intelligence endpoints require sign-in.
- Finance audit/approval actor labels are derived from the verified Firebase identity, not from caller-supplied body fields.
- The missing commercial Drizzle table definitions and indexes were added to match the existing baseline SQL migration.
- Missing database-configuration helper exports were added; project and region no longer silently default to a historical GCP project.
- Commercial, finance and WhatsApp runtime dates use the Maldives business timezone.
- Historical GCP project/region literals were removed from deployment instructions and replaced with an explicit verification requirement.
- Python operational helper scripts were moved out of the public static directory; sample enquiry contact data and embedded Gmail identifiers were sanitized.

## Local checks performed

- TypeScript/TSX parser check: 46 files parsed, zero syntax diagnostics.
- Local relative-import check: zero missing named exports.
- Security source checks: lead JSON absent from `public/`; no `optionalAuth` references remain in `server.ts`; finance and WhatsApp role guards present; anonymous workspace gate present.

## Checks not completed

- `npm install --ignore-scripts --no-audit --no-fund` timed out in this environment before dependencies were installed.
- `tsc --noEmit` could not run because `@types/node` and `vite/client` are not installed in the extracted archive environment.
- Vite production build, unit tests, Cloud SQL integration tests, Firebase token tests, Cloud Run staging deployment and browser walkthrough were not run.

## Required before staging deployment

1. Confirm the actual Cloud Run project, region, service, Cloud SQL instance and database. Historical repository notes conflict; do not guess.
2. Set explicit database environment variables and verified-email role allowlists (`ATOLL_ADMIN_EMAILS`, `ATOLL_FINANCE_EMAILS`, `ATOLL_SALES_EMAILS`, `ATOLL_RESERVATIONS_EMAILS`).
3. Securely migrate the lead report into the protected customer-intelligence database. Do not put the JSON back under `public/` or commit it.
4. Run `npm install` (or the repository's approved Bun install process), `npm run lint`, `npm run build`, and the project's test suite in CI.
5. Deploy to a separate staging service, then verify anonymous API calls return 401, authenticated-but-unauthorized calls return 403, and allowed roles can complete their workflows.
6. Purge the old public asset from the live hosting/CDN and review access logs. Source changes alone do not remove an already deployed public file.
7. Complete a separate maker/checker design for finance approvals. This candidate authenticates and role-gates finance users but does not yet enforce independent preparer/approver identities.

This is a remediation candidate for staging review, not an approved production release.
