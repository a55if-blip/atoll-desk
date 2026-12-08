# Data and Evidence Model — Atoll Desk First-Partner Launch

This document describes the logical entities and invariants required by the feature. It does not authorize schema changes. Actual table names and migration deltas must be derived from `src/db/schema.ts`, the deployed schema and the reconciled Drizzle journal.

## Core entities

| Entity | Required information | Invariants |
|---|---|---|
| Recovery Attestation | Environment, capture time, object URI/generation, size, checksum, schema identity, restore result, operator | Private; checksum verified; fresh; exact artifact independently restored |
| Migration Rehearsal | Restore checksum, ordered migration IDs, source commit, start/end, applied ledger, invariants, recovery outcome | Runs only against isolated restore; no unreviewed destructive migration |
| Release Candidate | Source commit, immutable image digest, build config identity, runtime config identity, tests, smoke evidence | Digest and source are immutable and traceable |
| Tenant | Workspace ID, status, partner identifier, created/approved timestamps | Pending registration is non-operational |
| Membership | User identity, tenant, role, verification/active/revoked state, audit actor | Verified identity and active membership required; least privilege |
| Domain Binding | Normalized hostname, tenant, ownership proof, verification, TLS, service target | Unknown/conflicting/unverified host cannot resolve tenant |
| Property | Registry identity, official source, operating status, review decision, reviewer | Registry presence is not commercial approval |
| Supplier Agreement | Supplier authority, contract/source, effective dates, status | Supplier must be authorized for sellable rates |
| Supplier Rate | Property, room, meal plan, occupancy, currency, base price, taxes/fees, transfers, cancellation/payment, validity, stop-sale, availability evidence | Quoteable only while complete, current and supplier-authorized |
| Partner Entitlement | Tenant, property/rate scope, effective dates, approver, status | Explicit allowlist; no inherited global catalogue access |
| Lead | Tenant, source event, contact identity, country-code evidence, lifecycle, assignment | Idempotent ingestion; no guessed phone/country data |
| Conversation / Message | Provider event ID, channel, tenant, lead, sender/recipient, timestamps, content reference, approval state | Tenant-scoped; provider retries idempotent |
| Attachment | Tenant, parent message, type, size, scan state, storage key, retention | Ownership and safety checked before display or forwarding |
| Outbound Approval | Approver, recipient, immutable content hash/version, channel, timestamp, expiry | Any recipient/content change invalidates approval |
| Provider Connection | Provider account, environment, scopes, credential reference, accepted capabilities, last success | Credentials alone do not mean connected |
| Campaign Attribution | Click/UTM/subdomain/campaign, lead, booking, cost, currency, timezone/window | No duplicate conversions; revenue only from verified bookings |
| Commercial Agreement | Partner, effective dates, split basis, partner/platform percentages, contract evidence | Realized booking profit margin basis; platform <=60%; default R&S 50/50 |
| Launch Gate | Gate ID, status, evidence, owner, observed time, freshness, approval and remediation | Unknown/stale/blocked/unconfigured never pass |
| Audit Event | Actor, action, target, environment, before/after references, approval and timestamp | Append-only, attributable, secret-free |

## Critical state transitions

- Partner: `pending_setup -> reviewed -> approved -> active`; suspension/revocation blocks operational routes. No direct pending-to-active transition.
- Domain: `unverified -> ownership_verified -> mapped -> TLS_verified -> active`; any conflict returns to blocked.
- Property: `registry_review_only -> reviewed -> commercially_approved -> partner_entitled`; no automatic promotion.
- Rate: `draft -> supplier_verified -> reviewed -> active -> expired/withdrawn`; stale/unknown availability blocks quote.
- Outbound message: `draft -> approved_for_exact_recipient_and_content -> submitted -> provider_result`; any content/recipient mutation returns to draft.
- Provider: `configured -> authenticated -> acceptance_passed -> connected`; failed/expired acceptance is disconnected/degraded.
- Launch gate: `not_configured | unknown | blocked | stale | pass | not_applicable`; only evidence-backed current pass satisfies release.

## Cross-cutting invariants

1. Tenant scope is computed from verified identity and trusted membership/domain resolution; never from client-supplied IDs.
2. Environment identity is part of every auth/provider/release attestation.
3. Customer PII and message bodies are not emitted to logs or alert payloads.
4. Attachments inherit tenant ownership and cannot be served by guessing storage keys.
5. Recovery artifacts and temporary restores are private and short-lived.
6. Every sensitive state transition has actor, timestamp, reason, approval and evidence.
7. Rate and campaign financial calculations use integer minor units/decimal-safe arithmetic; margin split applies to realized booking profit margin, not gross booking value.
