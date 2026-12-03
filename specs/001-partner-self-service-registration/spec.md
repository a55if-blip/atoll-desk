# Feature Specification: Partner Self-Service Registration

**Feature Branch**: `feat/partner-self-service-registration`

**Created**: 2026-12-03

**Status**: Implemented locally — pending draft pull request review

**Input**: User requested autonomous completion of the partner onboarding process, with the partner registering and configuring their own workspace rather than being preloaded by Atoll Desk.

## User Scenarios & Testing

### User Story 1 - Register a Partner Workspace (Priority: P1)

A partner representative signs in with an email address they have verified, submits the business name, a preferred Atoll Desk workspace slug, and a WhatsApp contact number, and creates their own partner workspace. The registering identity becomes the first partner administrator. The workspace remains pending setup until platform-controlled activation checks are complete.

**Why this priority**: Partner self-registration is the entry point for the partner operating model and removes the current dependency on a platform owner manually creating every tenant and inviting its first administrator.

**Independent Test**: An authenticated, verified synthetic identity can register a workspace in an isolated test database and receives a pending workspace plus an active first-admin membership. No live DNS, Cloud Run, contract, inventory or finance action is required.

**Acceptance Scenarios**:

1. **Given** a verified signed-in user with no existing self-registration, **When** they submit a valid business name, unused slug and valid E.164 WhatsApp number, **Then** exactly one pending partner workspace, primary workspace hostname, first-admin membership and audit record are created atomically.
2. **Given** an unverified or missing identity, **When** registration is attempted, **Then** the request is denied and no tenant or membership is created.
3. **Given** a slug or hostname already belongs to another tenant, **When** registration is attempted, **Then** the request returns a conflict and no partial records remain.
4. **Given** the same identity retries after a successful registration, **When** registration is submitted again, **Then** no second tenant is created and the existing registration is safely identified or a clear conflict is returned.

### User Story 2 - Complete Workspace Setup (Priority: P2)

The first partner administrator can review the registration details and see which setup steps remain, while the workspace is pending. They can update their own business contact details without gaining access to leads, bookings, inventory or another tenant's data.

**Why this priority**: A pending partner needs a safe way to finish their own profile before activation, but must not bypass platform review or tenant access controls.

**Independent Test**: The registering identity can read and update only its own pending workspace profile; a different verified identity cannot read or change it.

**Acceptance Scenarios**:

1. **Given** a pending workspace and its verified first administrator, **When** the administrator opens onboarding, **Then** the current status and outstanding platform-controlled steps are displayed.
2. **Given** an administrator belonging to another tenant, **When** they try to access or update the pending workspace, **Then** the request is denied without disclosing workspace details.
3. **Given** a pending workspace, **When** the partner updates its contact information, **Then** the update is tenant-scoped and audited but does not activate the workspace.

### User Story 3 - Platform Approval and Activation Boundary (Priority: P3)

Atoll Desk platform operators review business registration, domain readiness, contractual terms, provider setup and inventory entitlements separately. Only authorized platform approval can move the tenant to active and enable access after all mandatory conditions are met.

**Why this priority**: Self-registration must not silently grant commercial, operational or platform privileges.

**Independent Test**: Automated tests prove that pending tenants and unverified domains cannot enter partner routes, and that self-registration never creates commission terms or property entitlements.

**Acceptance Scenarios**:

1. **Given** a pending tenant, **When** its first administrator signs in on the requested workspace hostname, **Then** tenant access is denied until activation and domain readiness are completed.
2. **Given** a pending tenant with a verified email, **When** the partner submits registration, **Then** no commission agreement, supplier rate, property entitlement, campaign, external credential or booking record is created.
3. **Given** an authorized platform operator and a fully reviewed tenant, **When** the existing controlled activation workflow approves it, **Then** activation is separately audited and does not alter historical partner data.

### Edge Cases

- Concurrent registrations using the same slug or email must not create partial or duplicate tenants.
- Invalid, malformed, internationalized or reserved slugs must be rejected consistently.
- Host headers and client-supplied tenant IDs must never determine the tenant being created.
- A duplicate WhatsApp identifier must produce a conflict without disclosing the existing tenant's identity.
- Database unavailability must fail closed and return no success response.
- An administrator's email changing after registration must not transfer ownership; verified identity UID is the ownership anchor.
- A pending tenant, unverified domain or suspended membership must remain inaccessible through normal partner APIs.
- Retried requests must not create duplicate audit, membership, domain or contact rows.

## Requirements

### Functional Requirements

- **FR-001**: System MUST require a valid authenticated identity with `email_verified = true` before partner self-registration.
- **FR-002**: System MUST derive the administrator email and immutable identity UID from the verified identity token, never from request-body claims.
- **FR-003**: System MUST accept a business display name, preferred workspace slug and WhatsApp number in E.164 format.
- **FR-004**: System MUST derive the partner hostname from the validated slug and the configured Atoll Desk partner base domain; clients MUST NOT supply an arbitrary tenant hostname during initial registration.
- **FR-005**: System MUST atomically create a partner tenant in `pending_setup`, its reserved primary hostname, the first active `partner_admin` membership linked to the authenticated user, the primary WhatsApp contact, and an audit event.
- **FR-006**: System MUST prevent the same verified identity from creating duplicate self-registration records and MUST handle slug/hostname conflicts without partial writes.
- **FR-007**: System MUST keep pending tenants and unverified partner domains denied by normal tenant authorization middleware.
- **FR-008**: System MUST expose a narrowly scoped onboarding status/profile workflow that authorizes the first administrator by verified identity UID and tenant membership, without trusting a client-supplied tenant ID.
- **FR-009**: System MUST audit partner profile changes and registration attempts without storing credentials, access tokens or plaintext secrets.
- **FR-010**: Self-registration MUST NOT create commission terms, contractual acceptance, inventory entitlements, rates, bookings, advertising spend, WhatsApp provider sessions or live DNS/domain mappings.
- **FR-011**: System MUST provide a partner-facing registration and pending-setup experience using the existing authenticated application.
- **FR-012**: System MUST preserve platform-owner-controlled review and activation as a separate workflow.
- **FR-013**: System MUST provide automated tests for verified identity, duplicate registration, slug conflicts, transaction rollback, tenant isolation, pending-state denial and audit integrity.

### Key Entities

- **Partner Tenant**: A partner workspace with a unique slug, business display name, lifecycle status and immutable registering identity.
- **Primary Workspace Domain**: The requested Atoll Desk hostname reserved for the partner and not usable until platform activation and domain readiness.
- **Partner Membership**: The verified first administrator's relationship to the tenant, including identity UID, email, role and status.
- **Partner Contact**: The partner's WhatsApp contact identifier and verification status.
- **Tenant Audit Event**: An immutable record of registration and profile changes with actor, target and event details.

## Success Criteria

### Measurable Outcomes

- **SC-001**: A verified partner can submit a complete registration and receive a durable pending-workspace result in one request.
- **SC-002**: 100% of unverified-identity and duplicate-registration tests are rejected without partial tenant creation.
- **SC-003**: 100% of cross-tenant onboarding access tests are denied.
- **SC-004**: 100% of self-registration tests confirm no commercial terms, property entitlements or live activation are created.
- **SC-005**: All existing automated tests, type checks and production builds pass after implementation.

## Assumptions

- Existing Firebase authentication remains the identity provider; email verification and token revocation checks are already enforced by the server middleware.
- The default partner workspace base domain is `atolldesk.xyz`, with an environment override for non-production environments.
- A requested subdomain is only a reservation; actual DNS records and Cloud Run domain mappings remain platform-operated prerequisites.
- The first registered administrator may complete the partner profile while the tenant is pending, but may not access the normal partner dashboard or operational data until activation.
- Platform approval of contracts, the profit-margin split (maximum 60% Atoll Desk share), supplier agreements, resort entitlements and provider connections remains separate.
- This feature is implemented and tested in an isolated Git worktree; production database changes, DNS, Cloud Run, provider credentials, external messages and advertising spend are out of scope.
