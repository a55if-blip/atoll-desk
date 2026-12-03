# Atoll Desk test skip classification

The current local suite reports 251 tests: 240 passed, 0 failed, and 11 skipped. None of the 11 skips is a passing result. Each is explicitly gated on an integration environment or real staging credentials that are intentionally absent from a local run.

| Skipped test | Exact gate | Classification |
|---|---|---|
| PostgreSQL promotion and supplier-rate workflow persists evidence, rates and stay availability atomically | `ATOLL_RUN_POSTGRES_INTEGRATION_TEST=true`; the test then requires the configured PostgreSQL pool and migrations | Database integration; not run locally |
| Staging rejects unauthenticated requests after Cloud Run IAM succeeds | HTTPS staging origin in `STAGING_ALLOWED_HOSTS`, plus `STAGING_IAM_PROXY=true` or `STAGING_IAM_TOKEN` | Staging/IAM integration |
| C1 valid tokens grant only role-appropriate access | Safe allowlisted staging origin and all six role tokens: admin, finance, sales, reservations, auditor, unprivileged | Real Firebase identity matrix |
| C2 expired and revoked identities are rejected | Safe allowlisted staging origin, expired token and revoked token | Revocation/expiry integration |
| C3 WhatsApp shared inbox requires an authorized sales or reservations identity | Safe staging origin, user A/B tokens and both synthetic chat keys | Cross-identity WhatsApp isolation |
| C4 unauthorized roles cannot write finance records | Safe staging origin and sales, reservations, auditor and unprivileged tokens | Finance RBAC integration |
| C4b authorized finance write with controlled fixture | Safe staging origin, finance token and `STAGING_FINANCE_FIXTURE_JSON` | Controlled staging write/reversal; deliberately not run without an approved fixture |
| C5 WhatsApp boundaries | Safe staging origin and sales, reservations, finance, auditor and unprivileged tokens | WhatsApp RBAC integration |
| C6 client-supplied role values cannot escalate | Safe staging origin and unprivileged token | Live identity/role-escalation integration |
| C7 sensitive asset remains blocked on staging | Safe staging origin plus Cloud Run IAM proxy or IAM token | Sensitive-asset staging check |
| C8 platform and partner administrators are confined to their mapped workspaces | Safe staging origin, admin token, partner-admin token and `STAGING_PARTNER_HOST` | Cross-tenant real-identity acceptance |

## How to close the skips

- Run the PostgreSQL integration only against a disposable, isolated integration database after migrations are applied.
- Run staging tests only against a dedicated HTTPS staging service explicitly listed in `STAGING_ALLOWED_HOSTS`; the test rejects known production hosts.
- Mint short-lived test identities in the dedicated staging Firebase project. Do not reuse production user tokens or production customer data.
- Supply synthetic chat keys and a controlled, reversible finance fixture only for the corresponding tests.
- Keep all staging evidence separate from unit-test evidence. A local pass does not substitute for partner/admin acceptance on the real staging deployment.
