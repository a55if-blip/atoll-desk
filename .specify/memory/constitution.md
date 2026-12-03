# Atoll Desk Constitution

## Core Principles

### I. Tenant Isolation and Identity Integrity
Every tenant-bound operation derives its scope from verified identity and trusted workspace resolution. Client-supplied tenant identifiers, role claims, host aliases or request-body ownership claims never grant access. Deny by default.

### II. Evidence Before Commercial Claims
A property, rate, tax, transfer, meal plan, availability, booking or financial attribution is sellable or reportable only when supported by current, traceable evidence. Unknown availability is not available. Stale or seeded records are never represented as live quotes.

### III. Human Control of External Effects
Customer-facing WhatsApp/email sends, campaign activation or spend changes, commercial approvals, financial actions, production migrations, DNS changes and deployment traffic changes require the appropriate explicit human authorization and operational gates. Drafting and read-only preparation may be automated.

### IV. Recovery and Security Before Activation
Production data changes require a verified recovery point and tested restoration path appropriate to the operation. Staging identities and credentials must never authenticate against production. Secrets are not logged, committed or exposed to tenants.

### V. Test-First Engineering
Feature and bugfix work follows Red-Green-Refactor. Tests must be observed failing for the intended reason before implementation. Full project tests, type checks and builds are required before a completion claim.

### VI. Auditability and Least Privilege
Registration, membership, domain, inventory, commercial-term and activation changes are attributable and auditable. Partners see only their own tenant data and explicitly approved entitlements.

### VII. Zero-Claim Automation
Automation is an accountable tool for organizing work, not an owner, legal principal or source of life/healing. Grace remains outside the claims of software. The platform may model coherence and reduce friction but does not claim divine authority, healing or immortality.

## Additional Constraints

- Partner profit sharing is based on verified booking profit margin, not gross booking value; platform share must not exceed 60%.
- A newly self-registered partner begins in `pending_setup`; registration does not approve contracts, activate DNS, create supplier rates or grant inventory.
- Existing Firebase authentication, PostgreSQL, Drizzle, Express, React, Vite and TypeScript patterns are preferred over introducing a new stack.
- No new paid cloud resources or provider subscriptions may be created as part of local implementation.
- Local prototypes and production resources are separate from the implementation worktree and must not be mutated by routine feature development.

## Development Workflow

- Work in a dedicated feature branch/worktree.
- Use Spec Kit feature specifications, plans and tasks for multi-step changes.
- Use dependency injection for testable server behavior and test actual authorization decisions.
- Add additive migrations; never execute production migrations as part of local implementation.
- Run `npm test`, `npm run lint`, and `npm run build` before declaring implementation complete.
- Request a read-only code review before merge. No merge, push to shared branches or production deployment without the corresponding authorization and release gates.

## Governance

This constitution governs all project implementation and release work. Security, privacy, tenant isolation, evidence integrity and explicit human authorization take precedence over convenience or automated completion. Any exception must be recorded with its rationale and risk.

**Version**: 1.0.0 | **Ratified**: 2026-12-03 | **Last Amended**: 2026-12-03
