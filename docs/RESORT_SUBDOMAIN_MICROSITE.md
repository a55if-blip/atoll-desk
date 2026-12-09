# Resort Subdomain Microsite — Candidate Structure

Date: 2026-11-30. Status: candidate template only. No DNS, hosting, Cloud Run, or production changes.

## Reference structure observed (read-only)

`https://oneandonlyreethirah.reservationsandsales.com/` is a static resort microsite:

- Home (`index.html`) — property overview, independent-agent disclosure, key facts.
- `villa.html` — villas and residences with sizes, beds, occupancy, pool details.
- `dine.html` — restaurants and bars.
- `experiences.html` — diving, spa, activities.
- `book-now.html` — labelled "Check Rates & Availability", but the actual content is an
  **enquiry form**: "Tell us your dates and we will send a tailored quote". No live rates,
  no live availability grid, no online confirmation.
- `about/contact/faq/gallery/privacy/terms/cookies` — supporting static pages.
- Hosted on conventional web hosting (`business175.web-hosting.com`, 162.0.229.195), not on
  Atoll Desk's GCP infrastructure.

## Important correction

The reference site does **not** expose live rates or live availability. It collects enquiries for a
human-prepared quote. Treating it as a live-booking example would be inaccurate.

## Candidate implementation

`src/components/ResortMicrositeModule.tsx` provides the structural pattern:

- Tab set: Overview / Villas & Residences / Dining / Experiences / **Rates & Offers** / Contact.
- "Rates & Offers" reads `rates`, `availability`, `enquiries` from workspace state and shows a
  candidate rate table with status, plus a draft-only enquiry note.
- Prominent banner: candidate template, not a live booking site; data not verified live inventory.
- Independent-reservations-agent disclosure, matching the reference's compliance framing.
- No outbound send, no booking confirmation, no client-side balance or rate mutation.

Existing subdomain helpers retained: `slugifyResortSubdomain()` / `buildResortSubdomainUrl()` in
`src/engine/atollEngine.ts`, and `subdomainUrl` on ad campaigns in `src/data/seedData.ts`.

## What is NOT done

- No DNS records, hosting, TLS, or new subdomains were created.
- No production navigation or module registration was changed.
- No "live rates" claim is made: current rate data is seeded (see FINANCIAL_PROVENANCE_REPORT.md)
  and property counts are unresolved (see PROPERTY_PORTFOLIO_RECONCILIATION.md).

## Required before a guest-facing subdomain release

1. Authoritative rate + availability source with provenance and freshness (spec §6, §13).
2. Read-only staging integration test of the Rates & Offers tab against synthetic records.
3. Human approval gate for any quote generated from the tab (draft-only).
4. Gate A–D evidence and separate production authorization (spec §15).
5. Confirm the resort's approved content and independent-agent disclosure wording.

This template is a candidate artifact. Production remains unchanged.
