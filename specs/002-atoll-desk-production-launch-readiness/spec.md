# Feature Specification: Atoll Desk First-Partner Production Launch Readiness

**Feature Branch**: `release/partner-self-registration-stack`
**Created**: 2026-12-04
**Status**: Draft — consolidated launch requirements; not deployment authorization
**Input**: User requested a complete specification of every remaining issue that must be fixed before Atoll Desk can safely launch its first partner, Reservations & Sales.

## Intent and scope

Prepare Atoll Desk as a secure reservations and sales platform for the platform owner and the first partner, Reservations & Sales, whose intended workspace is `reservationsandsales.atolldesk.xyz`. The release must support trustworthy resort enquiries, tenant-safe lead management, approved inventory and rates, human-approved WhatsApp/email communication, and attributable Google Ads/Yandex acquisition.

This specification consolidates the remaining release work across recovery, migrations, identity, tenant isolation, domain routing, deployment, commercial inventory, rates, leads, messaging, email, advertising, observability and operational governance. Passing source tests or CI is necessary but does not by itself establish production readiness.

## Observed release baseline (2026-12-04)

These are the latest verified conditions available while this specification was prepared. They are starting facts to re-check at planning and execution time, not permanent assertions:

- **Code/CI**: PR #7 is open and draft, based on PR #5. Its latest GitHub verification job passed. It has not been merged or deployed. The PostgreSQL 18 clean-schema rehearsal passed, but that is not a restore rehearsal against current production data.
- **Production database/recovery**: Production uses PostgreSQL 18 on Cloud SQL. A historical snapshot reported STOPPED/NEVER; the fresh 2026-12-04 readback reports RUNNABLE/ALWAYS, and this session did not start, stop or change the activation policy. A fresh logical export, isolated PostgreSQL 18.7 restore, schema-fingerprint match, typed attestation, detached service-identity signature and human-readable report are now verified. The Developer-edition managed backup/PITR limitation remains open.
- **Deployed route/schema drift**: The deployed production candidate and staging service were previously observed returning 404 for `/api/platform/catalog/ministry-review`, while the local candidate contains the route. Production logs previously showed PostgreSQL SQLSTATE `42P01` for the tenant-domain boundary query, consistent with the required tenant-domain table being absent from the deployed database. Reconcile deployed revision, schema and source before promotion.
- **Traffic**: Production traffic remains on the known-good prior revision; the newer recovery candidate is Ready but receives no production traffic. Do not promote it until database, route, secret, auth and staging checks pass.
- **Partner domain**: `reservationsandsales.atolldesk.xyz` has no verified DNS answer and no Cloud Run domain mapping in the latest inventory.
- **Commercial inventory**: The Ministry registry contains review-only records, not sellable inventory. The latest operational dashboard showed no approved commercial properties or partner entitlements; no current supplier rate/availability evidence was approved for quoting.
- **WhatsApp**: TimelinesAI is connected at account level, but the webhook subscription list was empty in the latest check. Provider-side inbound acceptance, media ingestion and secure session recovery remain outstanding.
- **Email**: OpenPGP helper functions exist, but Gmail mailbox ingestion, thread correlation, recipient-key registry and protected PGP/MIME delivery are not integrated and accepted in the runtime.
- **Advertising**: Google Ads and Yandex clients are read-only. Production provider credentials/acceptance, click-to-booking attribution and provider-side USD 15 per-property spend-stop proof are absent. Campaign mutation and spend remain disabled.
- **Public routing**: Firebase Hosting previously returned SPA HTML for `/api/*`; backend API routing and cross-project access have not been validated end-to-end.
- **Real administrator acceptance**: Synthetic identity-isolation checks have passed in staging, but actual platform-owner and partner-admin acceptance remains a separate gate.

Software is an accountable tool for organizing work; it does not claim to create life, healing, divine authority or immortality. Grace remains outside the claims of software.

## Goals

- Complete a controlled first-partner launch with authenticated platform and partner administrators.
- Protect customer, partner, supplier and financial data through verified identity and tenant isolation.
- Ensure every customer-facing property, rate, availability and quote is supported by current evidence.
- Make WhatsApp lead intake and sales operations useful while retaining human approval for outbound communication.
- Connect email and advertising data only after provider-specific acceptance and security controls pass.
- Provide reliable deployment, recovery, monitoring, audit and rollback.

## Non-goals

- Unrestricted public multi-partner onboarding or automatic partner activation.
- Automatic promotion of Ministry registry records into sellable inventory or rates.
- Guessing supplier prices, taxes, transfers, stop-sales or availability.
- Autonomous customer messaging, campaign publishing, financial authorization or funds movement.
- Creating new paid cloud resources, subscriptions or billing commitments.
- Production migration, DNS publication, deployment or traffic changes without their separate explicit approvals.

## Constraints and release principles

- Fail closed on missing, stale, conflicting or unverifiable identity, domain, inventory, rate, availability, provider or recovery evidence.
- Every tenant-bound read, write, search, export, attachment and background job must be scoped from trusted server-side identity and workspace resolution.
- Customer-facing sends, campaign changes/spend, commercial approvals, production data changes, DNS changes, deployment and traffic changes require the designated human authorization and operational gates.
- Existing cloud resources may incur charges. Starting or scaling a resource requires explicit cost approval.
- No plaintext fallback is permitted for protected email or WhatsApp session material.
- Partner profit sharing is based on realized, verified booking profit margin, not gross booking value. Current Reservations & Sales terms are 50% partner / 50% platform; any different effective-dated agreement must be auditable and the platform share must never exceed 60% of booking profit margin.
- Self-registration creates a pending workspace only; it does not approve contracts, assign resorts, activate DNS, connect providers or enable bookings.
- Preserve existing production data. No destructive migration or silent repair.
- Every irreversible or externally visible action has a named approver, evidence and rollback/recovery path.

## User Scenarios & Testing

### User Story 1 — Recover and safely upgrade production data (Priority: P1)

The platform owner establishes a current, independently verifiable production recovery point, restores it into an isolated environment, rehearses the exact release migrations and proves a rollback path before any production schema or data change.

**Why this priority**: Production data is the foundation for tenants, identities, leads, inventory and financial audit. A migration without a fresh recoverable state risks customer and commercial data.

**Independent Test**: Verify a newly captured export checksum and manifest, restore that exact export into an isolated compatible database, validate required tables and constraints, apply the exact candidate migrations and demonstrate recovery without touching production.

**Acceptance Scenarios**:
1. **Given** recovery evidence is missing, stale or invalid, **When** a production change is requested, **Then** the change is blocked until a fresh checksum-verified export and isolated restore pass.
2. **Given** a verified isolated restore, **When** the exact ordered release migrations are rehearsed, **Then** all migrations complete and legacy records, tenant/domain structures and constraints remain valid.
3. **Given** a rehearsal or restore failure, **When** readiness is evaluated, **Then** production remains unchanged and the failure is recorded.
4. **Given** an explicitly authorized production migration, **When** it is applied, **Then** before/after invariants, operator, duration, recovery decision and rollback/forward-recovery evidence are recorded.

### User Story 2 — Activate real platform and partner administrators safely (Priority: P1)

The designated platform owner and Reservations & Sales administrator authenticate with verified identities, access only their permitted workspace, and prove that staging identities and client-supplied tenant claims cannot access production or another tenant.

**Why this priority**: A partner workspace is not usable until actual administrators can sign in and tenant boundaries are proven in the intended environment.

**Independent Test**: Both real administrators complete authenticated acceptance; negative tests deny cross-tenant, role-escalation, suspended-membership, unverified-domain and staging-to-production access.

**Acceptance Scenarios**:
1. **Given** an unverified, disabled, expired or revoked identity, **When** access is attempted, **Then** access is denied without data disclosure.
2. **Given** verified platform and partner administrators, **When** each signs in, **Then** each sees only permitted functions and the result is auditable.
3. **Given** a request contains a forged tenant, host, role or owner claim, **When** it is processed, **Then** trusted identity and server-resolved tenant context determine authorization.
4. **Given** a staging identity/token is presented to production, **When** authentication runs, **Then** production rejects it.
5. **Given** a pending or suspended partner, **When** normal operational routes are requested, **Then** access remains denied until platform-controlled activation gates pass.

### User Story 3 — Publish and verify the partner domain (Priority: P1)

The platform owner allocates the Reservations & Sales hostname, proves ownership, routes it to the correct service and tenant, and verifies TLS and host-based isolation before activation.

**Independent Test**: The partner hostname resolves over valid TLS; requests resolve only to the partner tenant; unknown, unverified, spoofed and conflicting hosts fail closed.

**Acceptance Scenarios**:
1. **Given** no verified domain record exists, **When** mapping or DNS publication is requested, **Then** it is blocked until ownership verification passes.
2. **Given** a valid ownership challenge, **When** it is completed, **Then** only provider-returned DNS records are published and recorded.
3. **Given** routing is configured, **When** HTTPS and host-to-tenant checks run, **Then** TLS, correct tenant resolution and isolation all pass.
4. **Given** an unknown or unverified Host header, **When** a request arrives, **Then** it cannot select or impersonate a tenant.

### User Story 4 — Approve resort inventory and current supplier rates (Priority: P1)

A platform reviewer turns official property registry records into a reviewed catalogue and attaches only authorized, current, supplier-confirmed rates and availability to the partner's approved portfolio.

**Independent Test**: Every approved property and rate traces to source evidence; incomplete, stale, unentitled or unavailable inventory cannot produce a quote.

**Acceptance Scenarios**:
1. **Given** a Ministry registry record, **When** it enters the review queue, **Then** it is not automatically sellable or entitled to a partner.
2. **Given** a candidate property, **When** identity, operating status, official source and duplicates are reviewed, **Then** approval/rejection is recorded with reviewer and provenance.
3. **Given** a supplier rate, **When** approval is attempted, **Then** supplier authority, source, checked time, validity, currency, room category, meal plan, occupancy, taxes/fees, transfer, cancellation/payment terms, stop-sale and availability must be complete and current.
4. **Given** unknown, expired, conflicting or stale evidence, **When** a quote is requested, **Then** no live quote is produced and the missing evidence is explained.
5. **Given** an approved property and rate, **When** partner access is granted, **Then** only explicitly entitled properties and current approved offers are visible.

### User Story 5 — Operate tenant-safe lead intake and sales workflow (Priority: P1)

Sales staff capture, deduplicate, qualify, assign and track enquiries across approved channels while retaining source evidence and ensuring each partner sees only its own leads.

**Independent Test**: Synthetic enquiries are ingested, normalized, deduplicated and progressed through a sales lifecycle; cross-tenant search/export attempts are denied.

**Acceptance Scenarios**:
1. **Given** a new enquiry, **When** it is received, **Then** its source, contact and country-code evidence are retained; country/phone details are never guessed.
2. **Given** a duplicate or retried event, **When** it arrives, **Then** processing is idempotent and creates no duplicate lead/message.
3. **Given** missing travel dates, party composition, children's ages or requested villa, **When** the lead is qualified, **Then** missing facts are explicit and no unsupported quote is generated.
4. **Given** children are mentioned, **When** automated follow-up prompts are prepared, **Then** relevant children's ages may be requested and meal-plan questioning is not inserted automatically.
5. **Given** no approved property/rate or verified availability, **When** a quote is requested, **Then** it is blocked in favor of human follow-up.
6. **Given** a record belongs to another tenant, **When** a partner searches or exports it, **Then** access is denied without revealing its existence.

### User Story 6 — Connect WhatsApp safely (Priority: P1)

Sales staff receive and correlate WhatsApp enquiries and media reliably, while outbound messages remain drafts until a human approves them.

**Independent Test**: A signed synthetic inbound event and media are accepted, replays are deduplicated, tenant ownership is preserved, session data is encrypted/recoverable, and outbound sends require recorded approval.

**Acceptance Scenarios**:
1. **Given** a configured webhook, **When** a valid signed event arrives, **Then** it is verified, stored once and correlated to the correct tenant/lead.
2. **Given** an invalid signature, replay or malformed event, **When** it arrives, **Then** it is rejected or idempotently ignored.
3. **Given** an attachment, **When** it is ingested, **Then** ownership, type, size, malicious content, retention and access are checked before display.
4. **Given** an encrypted session backup, **When** recovery is tested, **Then** only authorized keys restore it and plaintext fallback is impossible.
5. **Given** an outbound draft without human approval, **When** a send is attempted, **Then** it is not sent.
6. **Given** an approved send, **When** the provider responds, **Then** approver, recipient, content version, result and retry state are auditable without secrets.

### User Story 7 — Connect secure email and correspondence (Priority: P2)

Authorized staff ingest enquiry email, correlate threads with leads/bookings, manage attachments and send protected correspondence to verified recipients without plaintext fallback.

**Independent Test**: Synthetic email threads and attachments correlate correctly; untrusted recipient keys or failed encryption block protected delivery.

**Acceptance Scenarios**:
1. **Given** an authorized mailbox, **When** an enquiry arrives, **Then** message/thread identity, sender, timestamp, body and attachment metadata are retained with tenant ownership.
2. **Given** protected outbound email and no trusted recipient key, **When** delivery is attempted, **Then** it is blocked and plaintext fallback is not attempted.
3. **Given** encrypted inbound email with unavailable/invalid decryption keys, **When** processed, **Then** protected content remains secured and is marked unavailable for authorized recovery.
4. **Given** ambiguous thread-to-lead correlation, **When** matching runs, **Then** the thread remains unlinked for human review.
5. **Given** logs or diagnostics, **When** produced, **Then** tokens, keys and protected content are not exposed.

### User Story 8 — Attribute Google Ads/Yandex safely (Priority: P2)

The platform owner connects read-only reporting, attributes enquiries and verified booking revenue to campaigns/workspaces, and enforces spend limits before campaign mutation is enabled.

**Independent Test**: Synthetic click/UTM data is traced to leads and verified bookings; provider reports reconcile; spend controls pause/block campaigns at the approved cap.

**Acceptance Scenarios**:
1. **Given** a provider account, **When** a read-only report is requested, **Then** account identity, period, currency and freshness are visible.
2. **Given** click ID, UTM or subdomain attribution, **When** linked to a verified booking, **Then** source, campaign, cost and realized margin reconcile without double counting.
3. **Given** missing credentials, stale reports or unverified revenue, **When** ROAS is requested, **Then** it is withheld or marked incomplete.
4. **Given** campaign write access is unapproved, **When** activation or spend changes are attempted, **Then** they are denied.
5. **Given** the approved USD 15 per-property cap, **When** the cap is reached or stop-control confirmation is unavailable, **Then** campaigns are paused/blocked, alerts are raised and the emergency stop is auditable.
6. **Given** commercial terms, **When** margin sharing is calculated, **Then** platform share never exceeds 60% and the contractual basis/effective dates are retained.

### User Story 9 — Serve correct frontend and API on every hostname (Priority: P1)

Customers, partners and administrators reach the intended application and backend from approved domains, with correct authentication, routing, security headers and error handling.

**Independent Test**: Public pages load and protected API routes return expected authenticated responses; unknown API paths return structured errors, not HTML fallback; deployed revision identity and immutable artifact provenance are verified.

**Acceptance Scenarios**:
1. **Given** a public frontend hostname, **When** a protected API route is requested, **Then** it reaches the intended backend and never silently returns SPA HTML.
2. **Given** a release candidate, **When** built and smoke-tested, **Then** exact immutable artifact, source commit, configuration and health/auth evidence are recorded.
3. **Given** a candidate missing a required route or tenant schema, **When** readiness is evaluated, **Then** it is not promoted.
4. **Given** a failed deployment smoke test, **When** rollout is evaluated, **Then** traffic remains on the known-good revision.
5. **Given** a protected route request without valid identity, **When** processed, **Then** it returns a safe authorization response and private data is not cached or disclosed.

### User Story 10 — Monitor security and operational health (Priority: P2)

Operators see actionable evidence for service health, integrations, recovery age, data freshness, spend limits and failed jobs, and can stop unsafe operations before customer impact.

**Independent Test**: Synthetic faults and stale evidence trigger blocked/degraded states and alerts; operators can identify the owner and safe recovery action without seeing secrets or customer content.

**Acceptance Scenarios**:
1. **Given** recovery evidence is stale, **When** readiness is recalculated, **Then** production changes and release promotion are blocked.
2. **Given** credentials exist but no provider acceptance event, **When** status is displayed, **Then** the provider is unaccepted, not connected.
3. **Given** a webhook, message or background job fails, **When** recorded, **Then** bounded retries, manual recovery and operator alerts are available.
4. **Given** a partner dashboard, **When** opened, **Then** it contains only that partner's operational and commercial data.
5. **Given** an emergency stop is activated, **When** sends, quotes or campaign mutations are attempted, **Then** they remain disabled until an authorized operator clears the stop.

### User Story 11 — Complete controlled launch and rollback (Priority: P1)

The platform owner reviews one evidence-backed launch decision, authorizes production changes separately, rolls out in a controlled manner and returns to the known-good state if acceptance fails.

**Independent Test**: A release rehearsal checks every mandatory gate, records approver/evidence, proves rollback and prevents cutover if any gate is blocked, stale or unknown.

**Acceptance Scenarios**:
1. **Given** any mandatory gate is blocked, stale or unknown, **When** readiness is evaluated, **Then** release promotion is prohibited.
2. **Given** all prerequisites pass, **When** a release is approved, **Then** scope, change window, artifact, migrations, DNS/provider actions and rollback plan are fixed and attributable.
3. **Given** a production action without explicit authorization, **When** requested, **Then** it is not executed.
4. **Given** post-deployment acceptance fails, **When** rollback is invoked, **Then** service returns to the last known-good revision and the incident is recorded.
5. **Given** first-partner acceptance passes, **When** release is closed, **Then** evidence for login, isolation, domain, approved inventory/rates, inbound leads and human-approved communications is retained.

## Edge Cases

- Recovery export is incomplete, checksum-mismatched, inaccessible, stale or cannot be restored.
- Database is stopped or activation policy prevents use; starting it would incur unapproved cost.
- Migration history differs from source, migrations collide/partially apply, or legacy data violates constraints.
- A clean-schema rehearsal passes but real production-shaped rows fail uniqueness/backfill checks.
- Admin identity is unverified, disabled, revoked or configured against the wrong environment.
- Staging and production identities, audiences, service accounts or secrets are crossed.
- Partner DNS/TXT proof, TLS, service mapping or Host routing is incomplete or conflicting.
- Ministry catalogue has duplicates, partial feed failure, closed facilities or uncontracted properties.
- Supplier rates are expired, incomplete, unauthorized, contradictory or missing taxes/transfers/stop-sale evidence.
- Webhooks are replayed, delayed, reordered, duplicated, malformed or signed by an unknown key.
- Attachments are oversized, malicious, unsupported or owned by another tenant.
- Recipient keys are unverified, expired, revoked or mismatched.
- Ads reports differ by currency, attribution window, timezone or account; click IDs are missing; conversions are duplicated.
- Provider spend-pause APIs are unavailable, delayed or ambiguous.
- Candidate image is missing, mutable, built from a different commit or has wrong configuration/database/secrets/audience.
- Frontend SPA fallback masks a missing backend API route.
- Release is interrupted after partial migration or a non-backward-compatible change.
- An operator or integration attempts to bypass a human approval gate.
- A partner attempts to access another tenant's customer, attachment, property, rate, booking or analytics data.

## Requirements

### Functional Requirements

#### Recovery, migrations and data integrity

- **FR-001**: Maintain a recovery attestation containing capture time, environment, object identity/generation, size, checksum, schema metadata and restore-validation result.
- **FR-002**: Block production data changes when recovery evidence is missing, older than the configured freshness limit, checksum-invalid or not independently restorable.
- **FR-003**: Rehearse the exact ordered migration set against a fresh isolated restore of production data, not only an empty database.
- **FR-004**: Detect migration collisions, missing journal entries, partial application, incompatible legacy rows and failed constraints before production execution.
- **FR-005**: Require an approved change window, named operator, before/after invariants, recovery decision and rollback/forward-recovery procedure for each production migration.
- **FR-006**: Protect recovery exports and temporary restores with access controls, encryption where stored, short retention and no public access/logging.

### Identity, tenancy and partner administration

- **FR-007**: Derive tenant scope for every request, background task, search, export, attachment and provider event from verified identity and trusted server-side workspace resolution.
- **FR-008**: Never grant authorization from client-supplied tenant IDs, host aliases, role claims, owner UIDs or request-body email fields.
- **FR-009**: Provide distinct least-privilege platform-owner and partner-administrator capabilities with auditable changes.
- **FR-010**: Isolate production and staging identities, audiences, credentials and secrets; reject cross-environment authentication.
- **FR-011**: Make self-registration create only a pending workspace and first-admin relationship; it must not activate domains, contracts, inventory, rates, providers or bookings.
- **FR-012**: Require verified identity, approved terms, approved entitlements, verified domain, provider readiness and platform-owner approval for partner activation.
- **FR-013**: Maintain attributable audit history for registrations, memberships, invitations, domains, entitlements, commercial terms and activation.

### Domain, deployment and routing

- **FR-014**: Register and verify every public hostname, ownership proof, TLS state, intended service and tenant before partner activation.
- **FR-015**: Fail closed for unknown, conflicting or unverified hosts.
- **FR-016**: Separate frontend page routing from backend API routing; API requests must never silently fall through to HTML application content.
- **FR-017**: Trace every release candidate to an immutable artifact, source commit, configuration and test evidence.
- **FR-018**: Verify health, authentication, authorization, required routes, database compatibility, secret presence (without exposing values), cache policy and tenant isolation before traffic promotion.
- **FR-019**: Require separate authorization for production traffic changes and preserve a reversible rollout to the known-good revision.

### Property catalogue, rates and commercial integrity

- **FR-020**: Keep official property-registry data review-only until a human approves identity, operating status and provenance.
- **FR-021**: Distinguish registered properties from contracted suppliers, sellable properties, partner entitlements and bookable inventory.
- **FR-022**: Require supplier authority, source, checked time, validity, currency, room category, meal plan, occupancy, taxes/fees, transfer, cancellation/payment terms, stop-sale and availability evidence for each sellable rate.
- **FR-023**: Block quotes and booking commitments when rate/availability evidence is stale, expired, missing, conflicting or unknown.
- **FR-024**: Limit partner visibility to explicitly approved properties and current approved rates.
- **FR-025**: Calculate commercial sharing from realized booking profit margin; retain effective-dated terms and audit history; cap platform share at 60% of that margin.
- **FR-026**: Represent current Reservations & Sales terms as 50% partner / 50% platform of booking profit margin unless an independently approved, auditable agreement supersedes them.

### Leads, messaging and customer data

- **FR-027**: Ingest, normalize, deduplicate, assign and track enquiries with source provenance, event identity and tenant ownership.
- **FR-028**: Normalize phone numbers only when country-code evidence exists; never invent country codes or contact details.
- **FR-029**: Distinguish verified customer facts, suggestions and missing information; require approved property/rate/availability evidence before quotes.
- **FR-030**: Scope customer records, conversations, attachments, quotes and bookings for every view, mutation, search and export.
- **FR-031**: Authenticate inbound WhatsApp events; make processing replay-safe, idempotent and correctly tenant-correlated.
- **FR-032**: Encrypt WhatsApp session credentials and Signal keys at rest, back them up securely and restore only with authorized key material; prohibit plaintext fallback.
- **FR-033**: Validate attachment ownership, type, size, malicious content, retention and access before display/forwarding.
- **FR-034**: Keep outbound WhatsApp/email draft-only until a human approves recipient and content; audit sends and provider results.
- **FR-035**: Preserve email message/thread identity and attachment relationships; protected email must use trusted recipient keys and fail closed rather than send plaintext.
- **FR-036**: Leave ambiguous lead/thread/booking correlations unlinked for human review.

### Advertising, attribution and cost controls

- **FR-037**: Identify provider account, reporting period, currency, freshness and completeness for Google Ads and Yandex reporting.
- **FR-038**: Correlate campaign/click/partner-subdomain attribution to leads and verified bookings without double counting.
- **FR-039**: Withhold or mark ROAS/revenue incomplete when spend, attribution, currency or verified booking revenue is missing.
- **FR-040**: Disable campaign activation, targeting and spend changes until provider write access, approval workflow, audit and emergency stop pass acceptance.
- **FR-041**: Enforce the approved USD 15 per-property cap with provider-side Google Ads and Yandex controls; failure to confirm a pause/stop must fail closed and alert an operator.
- **FR-042**: Prohibit campaign auto-publish or spend increases without recorded human approval.

### Provider operations, privacy and observability

- **FR-043**: Do not mark a provider connected from credential presence alone; require provider-specific successful acceptance evidence.
- **FR-044**: Require TimelinesAI signed inbound webhook, duplicate/retry, media and tenant-correlation acceptance before WhatsApp intake is live.
- **FR-045**: Require Gmail mailbox authorization, thread/attachment ingestion and protected send/receive acceptance before email is live.
- **FR-046**: Require authenticated read-only Google Ads and Yandex reports before their data is used for business reporting.
- **FR-047**: Provide operational visibility for recovery age, migration state, domain/TLS, tenant acceptance, catalogue/rate freshness, webhook health, email encryption, ad attribution, spend stop, failed jobs and service health.
- **FR-048**: Keep secrets, tokens, private keys, message bodies and unnecessary customer personal data out of logs and alerts.
- **FR-049**: Provide bounded retries, idempotent replay and visible manual recovery for failed jobs.
- **FR-050**: Provide a platform emergency stop for unsafe outbound messaging, quote creation, campaign mutations and release promotion.

### Launch governance

- **FR-051**: Aggregate mandatory launch evidence in one checklist with explicit pass, blocked, stale, not configured or not applicable states; unknown must never become pass.
- **FR-052**: Identify evidence source, freshness, owner, approval requirement and recovery action for every gate.
- **FR-053**: Require separate explicit authorization for production migrations, DNS, provider credential changes, outbound messages, advertising spend and production traffic changes.
- **FR-054**: Do not describe the platform as production-ready or live until every mandatory first-partner gate passes in the actual target environment.
- **FR-055**: Retain final approvers, artifact identity, migration set, domain changes, provider acceptance and post-release verification.

## Key Entities

- **Recovery Attestation**: Production recovery artifact, checksum, age, restore result and schema identity.
- **Release Candidate**: Source revision, immutable build artifact, configuration and verification evidence.
- **Tenant and Membership**: Partner/platform workspace and verified identities/roles.
- **Domain Binding**: Hostname, ownership proof, TLS, service destination and tenant.
- **Property Record**: Registered/reviewed property with provenance and operating-status evidence.
- **Supplier Agreement and Rate**: Supplier authority and current room/meal-plan/occupancy offer with validity and commercial terms.
- **Partner Entitlement**: Approved relationship between tenant and sellable property/rate.
- **Lead and Conversation**: Enquiry, source events, contact, messages, attachments, assignment and lifecycle.
- **Provider Connection**: Provider account, credential state, accepted capabilities, webhook/report evidence and health.
- **Campaign Attribution**: Click/source/campaign relationship to a lead and verified booking revenue.
- **Commercial Agreement**: Effective-dated profit-margin split, contractual basis and audit trail.
- **Approval and Audit Event**: Attributable authorization or sensitive state change.
- **Launch Gate**: Evidence-backed condition with status, owner, freshness and remediation path.

## Success Criteria

- **SC-001**: 100% of production data changes follow a fresh checksum-verified export and successful isolated restore of that exact export.
- **SC-002**: 100% of release migrations pass against a fresh isolated restore containing production-shaped legacy data.
- **SC-003**: 100% of cross-tenant and cross-environment authorization tests deny unauthorized access with zero private-record disclosure.
- **SC-004**: Both designated real administrators complete authenticated acceptance and mandatory role tests in the intended environment.
- **SC-005**: 100% of partner-host requests resolve to the intended tenant over valid TLS; unknown/unverified hosts fail closed.
- **SC-006**: 100% of customer-facing quotes use current approved supplier rates, taxes, transfers, stop-sale and availability evidence; zero stale/seeded records are quoted.
- **SC-007**: 100% of partner-visible properties are explicitly entitled; zero cross-partner disclosure.
- **SC-008**: 100% of inbound WhatsApp events are authenticated/idempotent; zero outbound messages are sent without human approval.
- **SC-009**: 100% of protected email sends fail closed when recipient-key trust or encryption is unavailable; zero plaintext fallback.
- **SC-010**: Google Ads/Yandex reporting reconciles account, currency, period and attribution; campaign writes remain blocked until approval and stop-control acceptance.
- **SC-011**: The USD 15 per-property cap is proven to pause/block spend on both providers, including when stop confirmation fails.
- **SC-012**: Every mandatory release gate displays current evidence; no blocked, stale, unknown or unconfigured gate is shown as passed.
- **SC-013**: Controlled rollout and rollback rehearsal completes without customer-data loss or cross-tenant exposure.
- **SC-014**: No unapproved paid resource, subscription, campaign spend, production mutation or customer-facing send occurs during preparation.
- **SC-015**: The first partner completes enquiry-to-human-follow-up using only approved properties/rates, with every event auditable.

## Assumptions

- The first partner is Reservations & Sales; intended workspace hostname is `reservationsandsales.atolldesk.xyz`.
- Existing platform and partner administrator accounts remain intended identities; owners complete any required identity/email verification.
- Existing application, identity provider, database, GitHub repository and cloud projects remain the system of record; no replacement platform is proposed.
- The last verified production recovery attestation was dated 2026-12-02 and was stale at the latest 2026-12-03 check; refresh it before production data changes.
- Production Cloud SQL was observed stopped with activation policy `NEVER`; starting it or performing another billable operation requires explicit cost approval.
- A clean-schema PostgreSQL 18 rehearsal and passing GitHub CI do not replace a fresh restore rehearsal against current production data.
- Ministry catalogue records are review evidence, not sellable inventory. Historical supplier offers are not current rates.
- TimelinesAI, Gmail/OpenPGP, Google Ads and Yandex are unaccepted until provider-specific tests pass in the intended environment.
- First release means controlled first-partner launch, not unrestricted public multi-partner activation.
- Outbound messages, live ad spend, production migration, DNS publication and production deployment remain separately authorized operations.
- When a gate depends on an external owner, provider credential, contract, recovery artifact or billable action, readiness remains blocked rather than assuming success.
