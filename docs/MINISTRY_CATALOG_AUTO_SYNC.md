# Ministry of Tourism catalogue auto-sync

Atoll Desk stages a daily snapshot from the Maldives Ministry of Tourism's
Registered Facilities directory. The scraper is intentionally separate from
commercial rates and availability.

## Coverage and data handling

- Official source: https://www.tourism.gov.mv/en/registered/facilities
- Facility filters: resorts (t1), hotels (t2), guesthouses (t3), liveaboards
  (t4), yacht marinas (t5), bareboats (t6), and homestays (t7).
- The current directory export has no bareboat rows; an empty category is
  recorded as skipped rather than treated as a failed sync.
- The importer discovers each official CSV export link from its directory page,
  downloads the complete export, and validates the CSV origin before parsing.
- Firecrawl is used for the primary resort page when `FIRECRAWL_API_KEY` is
  configured. The importer can also run directly against the official Ministry
  pages when that separate API credential is unavailable.
- CSV parsing handles quoted multiline addresses and known malformed quote
  patterns in the Ministry export. Rows without a credible registered atoll/
  island (or a liveaboard registration) and usable facility data are rejected.
- Schedule: GitHub Actions daily at 02:17 UTC, with a manual workflow dispatch.
- Destination: PostgreSQL table `ministry_catalog_staging`.
- Deduplication: SHA-256 of facility type, normalized property name, and
  normalized location. Duplicate source rows are merged before staging.
- New and refreshed records remain `pending_review`; the scraper never
  promotes them into live commercial property, rate, or availability tables.
- Public source contact fields are retained for human review, with the original
  parsed record and source CSV URL for auditability.

A live directory sample on 2026-12-01 parsed 1,314 named facility rows across
six populated categories, with two duplicate identities merged (1,312 unique
records). The local PostgreSQL end-to-end staging check confirmed:

| Facility type | Unique records staged |
| --- | ---: |
| Resorts | 178 |
| Hotels | 17 |
| Guesthouses | 848 |
| Liveaboards | 163 |
| Yacht marinas | 3 |
| Homestays | 103 |
| Bareboats | 0 |
| **Total** | **1,312** |

All 1,312 records remained `pending_review`; 1,202 carried an email address
and 1,309 carried a phone number in the source export. This is a
source-catalogue snapshot, not a verified supplier list: the Ministry register
does not establish contracted rates, sellable inventory, or real-time
availability.

## Required deployment configuration

Set these server-side values in the application runtime:

- `CATALOG_SYNC_SECRET`: long random secret shared only with the scheduler.
- PostgreSQL connection configuration required by Atoll Desk.

Optional server-side value:

- `FIRECRAWL_API_KEY`: when present, Firecrawl is used to extract the primary
  directory page; direct Ministry HTML/CSV retrieval remains available without
  it.

Set these GitHub Actions repository secrets:

- `ATOLL_DESK_API_URL`: base URL of the deployed Atoll Desk API (no trailing slash).
- `CATALOG_SYNC_SECRET`: same value as the server secret.

Apply migrations in order:

1. `drizzle/0001_ministry_catalog_staging.sql`
2. `drizzle/0002_ministry_catalog_contacts.sql`
3. `drizzle/0003_ministry_facility_categories.sql`

The endpoint also creates the staging table on first use, but production schema
changes must be applied through the migration process. HTTP 429 and transient
5xx responses are retried with bounded backoff; the importer does not delete
previously staged rows if a source page or CSV export fails.

## Manual verification

Run the `Daily Ministry of Tourism catalogue refresh` workflow with
`workflow_dispatch`, then inspect `ministry_catalog_staging` by
`facility_type`, `last_seen_at`, and `review_status`. A successful response
means source records were staged for review, not that any rates, supplier
contracts, or availability were verified.
