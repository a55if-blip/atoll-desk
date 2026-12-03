# Atoll Desk UX Contract

## Product context
- Audience: platform administrators, Reservations & Sales partner administrators, sales and reservations operators, finance users and auditors.
- Primary jobs: capture and qualify resort enquiries; confirm verified property/rate/availability facts; prepare human-approved quotations; operate partner workspaces; review channel attribution; reconcile booking finance.
- Target market: Maldives resort sales and reservations, with international guests.
- Active locale: English UI; Maldives local timezone for operational timestamps.
- Accessibility: WCAG 2.2 AA baseline.

## Business-context sources
| Domain | Authoritative source | Source type |
|---|---|---|
| Permission model | src/middleware/auth.ts, src/middleware/tenantAccess.ts, src/server/tenantPolicy.ts | Server authorization |
| Partner isolation | docs/COMPLETION_GOAL_AND_RELEASE_GATE.md and tenant migrations | Product policy / API |
| Lead and outbound policy | docs/TIMELINESAI_WEBHOOK_SETUP.md, docs/WHATSAPP_SESSION_SECURITY.md | Integration/security |
| Booking finance | docs/FINANCIAL_PROVENANCE_REPORT.md and finance repository | Finance invariant |
| Advertising automation | docs/ADS_PROVIDER_SETUP.md and src/server/adsPolicy.ts | Advertising policy |
| Data freshness | docs/ACCEPTANCE_INVARIANT_REGISTRY.md | Acceptance invariants |
| Visual system | DESIGN.md | Design contract |

## Visual contract
- DESIGN.md is the visual identity source; src/index.css remains the runtime token owner.
- Existing fonts: Plus Jakarta Sans, DM Sans, IBM Plex Mono.
- Existing theme: slate surfaces with deep teal primary actions and semantic amber/red/green statuses.
- Shared page layout: desktop sidebar, sticky top bar, natural document scroll; internal table scroll only where required.

## Canonical UI Map

| Capability | Canonical owner | Source of truth | Allowed variants | Verification |
|---|---|---|---|---|
| Table Selection | workflow-owned semantic tables | module query/state and API response | page selection only unless explicitly documented | component + E2E |
| Select/Listbox | native select | browser native control and form semantics | native | keyboard + popup |
| Date | native date/time inputs | browser native control and Maldives business-time utilities | native | locale + keyboard |
| Form | src/components/ValidatedForm.tsx | HTML constraint attributes plus server validation | create / edit | validation tests |
| Scrollbar | src/index.css global baseline | CSS semantic scrollbar tokens | global / geometry exception | computed style + visual inspection |
| Toast | inline role=alert / role=status notices | owning workflow component | inline only until shared toast primitive exists | live-region test |
| CRUD | owning module and authenticated API route | server response and audit record | return / stay by workflow | full-flow and failure-path tests |
| Main navigation | src/components/Sidebar.tsx | ModuleId and partnerOnly policy | platform / partner-only | nav and role tests |
| Authentication | src/context/AuthContext.tsx and src/middleware/auth.ts | Firebase ID token and server role | Google sign-in | auth tests |
| Tenant boundary | src/middleware/tenantAccess.ts | verified Host + verified email + tenant membership | exact verified host only | tenant policy tests |

## Component behavior
- Controls use native button/link semantics.
- Product forms use ValidatedForm: HTML constraint rules are checked without browser popups, invalid fields receive aria-invalid and a shared error-summary description, and focus moves to the first invalid field. Server validation remains authoritative.
- Focus is visible; disabled actions include a reason.
- Busy buttons retain width and announce pending state.
- Native select and date/time popups are retained as platform-owned controls for the current product; custom popup geometry is not a product requirement.
- API data is private/no-store; stale or failed data must not be shown as fresh.
- Empty state distinguishes no data, no results, no permission and service failure.
- Secrets are masked and never echoed into toasts, logs or URLs.

## Dataset navigation
- Dense operational tables use internal scrolling only when the parent layout remains naturally scrollable.
- Preserve user input after server errors.
- Never infer a resort, villa, phone country code, rate, availability or booking state.

## Flow ledger
| Operation | Trigger | Pending | Success | Failure recovery |
|---|---|---|---|---|
| Sign in | Sign in with Google | stable loading | authenticated workspace after server authorization | inline auth error; retry |
| Load readiness | open readiness / refresh | inline loading | server-derived results with timestamp | stale warning and retry |
| Record first response | mark first response | button busy | server timestamp and actor | preserve lead state; inline error |
| Approve outbound | explicit human approval | approval pending | provider-confirmed result only | keep draft; show provider error |
| Allocate domain | platform owner approval | pending decision | audited allocation | no optimistic assignment; explain gate |

## Navigation and responsive behavior
- Current module title appears in the sticky header.
- Partner workspaces see only partner navigation and server-side tenant-scoped APIs.
- Mobile navigation is a dismissible overlay.
- Tables overflow within their own region; long forms remain document-scrollable.

## Async and resilience
- API requests use auth tokens and cache no-store.
- Distinguish initial load from refresh; cancel or ignore stale responses.
- Retry transient failures only; never blindly repeat non-idempotent writes.
- A 401 prompts re-authentication; 403 explains permission; 503 explains service/schema unavailability.
- Never turn an unknown status into success.

## Permission and clipboard
- Server authorization is authoritative; client navigation is not a security boundary.
- Partner routes remain blocked until tenant schema, verified host and membership checks are available.
- Disabled controls explain missing prerequisites.

## Verification
- Required: bun run lint, bun run test, bun run build, npm audit --audit-level=moderate, git diff --check.
- UI review: narrow viewport, keyboard focus, reduced motion, loading/error/empty states.
- No production migration, credential provisioning, provider write, commit, push or deployment without explicit approval.
