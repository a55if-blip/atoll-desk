# Atoll Desk — Property Portfolio Reconciliation (Candidate)

Date: 2026-11-30. Status: partial reconciliation. No production data or configuration was altered.

## Observed

- Live dashboard reports `0 properties / 0 resorts / 0 hotels / 0 guesthouses`.
- The candidate source includes CSV assets served successfully by the live host:
  - `/assets/aistudio/resorts_bcee1d0d.csv` — HTTP 200, 78,368 bytes
  - `/assets/aistudio/hotels_36926d9b.csv` — HTTP 200, 6,427 bytes
  - `/assets/aistudio/guesthouses_ed8d8882.csv` — HTTP 200, 295,708 bytes
- `src/utils/dataLoaders.ts` `loadMaldivesCatalog()` fetches those paths and calls `parseCsv()` +
  `mapCsvToCatalog()`. `src/App.tsx` hydrates `catalogProperties` / `catalogCounts` in a `useEffect`
  that returns early while `authLoading` is true.

## Independently executed parser check

Command (candidate workspace, tsx, node_modules linked for verification only):
```
npx tsx /tmp/csv_probe.mts
```
Result:
```
resorts_bcee1d0d.csv | rows: 178 | headers: #|Name|Atoll|Island|Rooms|Beds
hotels_36926d9b.csv | rows: 17 | headers: #|Name|Address|Atoll|Island|Rooms
guesthouses_ed8d8882.csv | rows: 849 | headers: #|Name|Address|Atoll|Island|District
```
The RFC-4180 parser in `src/utils/dataLoaders.ts` correctly handles the embedded multi-line quoted
fields in the official CSVs (raw line counts are 1,439 / 119 / 6,527; parsed records are 178 / 17 / 849).

## Reconciliation of disputed counts

| Figure | Source | Value | Status |
|---|---|---|---|
| Resorts | shipped `resorts_*.csv`, parsed | 178 | Matches portfolio note (178) |
| Hotels | shipped `hotels_*.csv`, parsed | 17 | Portfolio note says 16 — **differs by 1** |
| Guesthouses | shipped `guesthouses_*.csv`, parsed | 849 | Portfolio note says 886 — **differs by 37**; a shared-chat figure says 849 |
| Total | parsed CSVs | 1,044 | Portfolio note total 1,080 — **differs by 36** |
| "1,080 deduped / 1,813 registry" | `JevWorkforceModule.tsx` text | displayed | Not supported by the shipped CSVs; provenance unknown |

**Do not declare 849 or 886 correct.** The parsed CSV values are counts of records in the shipped
asset files; they are not verified against an authoritative Ministry of Tourism registry. The
1,080 / 1,813 claims in UI text remain unresolved.

## Why the live dashboard shows 0 — what is known and unknown

Known:
- Assets are reachable (HTTP 200) and the parser produces 1,044 records from those exact files.
- The production-base commit `bc179e5` already contains `loadMaldivesCatalog()` and the CSVs.
- The candidate gates the workspace behind sign-in; hydration returns early while `authLoading`.

Unknown (requires live browser instrumentation, not performed):
- Whether the deployed `00014-7wk` runtime reaches `setCatalogCounts` at all.
- Whether a fetch/parse exception occurs in the deployed browser environment.
- Whether the displayed `0` is a stale state, an empty-state fallback, or a different data path.

## Required before accepting the property register

1. Instrument the deployed runtime (read-only browser session) to capture the catalog fetch result,
   `catalogCounts` state after hydration, and any console error.
2. Reconcile 17 vs 16 hotels and 849 vs 886 guesthouses against the source registry; produce an
   evidence table with active/archived/duplicate/invalid records.
3. Define metric metadata per spec §13: calculation, source, freshness, error/empty state, permission.
4. Add a test asserting that shipped CSVs parse to non-zero counts (provenance-labelled, not
   "verified live").
5. Do not treat the UI text claims (1,080 / 1,813) as verified until reconciled.

This report does not claim the property register is fixed. Production remains unchanged.
