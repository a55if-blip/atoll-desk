import { createHash } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { db, isDatabaseConfigured, withTransientDbRetry } from '../db/index.ts';

export const MINISTRY_REGISTER_BASE_URL = 'https://www.tourism.gov.mv/en/registered/facilities';
export const MINISTRY_REGISTER_URL = MINISTRY_REGISTER_BASE_URL + '/filter-t1';
const MINISTRY_ATOLLS = new Set([
  'alifu alifu', 'alifu dhaalu', 'baa', 'dhaalu', 'faafu', 'gaafu alifu',
  'gaafu dhaalu', 'gnaviyani', 'haa alifu', 'haa dhaalu', 'kaafu', 'laamu',
  'lhaviyani', 'meemu', 'noonu', 'raa', 'seenu', 'shaviyani', 'thaa', 'vaavu',
]);

export const MINISTRY_FACILITY_CATEGORIES = [
  { facilityType: 'resort', pageUrl: MINISTRY_REGISTER_URL },
  { facilityType: 'hotel', pageUrl: MINISTRY_REGISTER_BASE_URL + '/filter-t2' },
  { facilityType: 'guesthouse', pageUrl: MINISTRY_REGISTER_BASE_URL + '/filter-t3' },
  { facilityType: 'liveaboard', pageUrl: MINISTRY_REGISTER_BASE_URL + '/filter-t4' },
  { facilityType: 'yacht_marina', pageUrl: MINISTRY_REGISTER_BASE_URL + '/filter-t5' },
  { facilityType: 'bareboat', pageUrl: MINISTRY_REGISTER_BASE_URL + '/filter-t6' },
  { facilityType: 'homestay', pageUrl: MINISTRY_REGISTER_BASE_URL + '/filter-t7' },
] as const;

export interface MinistryFacility {
  name: string;
  location: string;
  beds: number | null;
  rooms: number | null;
  operatingStatus: string;
  operator: string;
  contactPhone: string | null;
  contactEmail: string | null;
  resortPhone: string | null;
  resortEmail: string | null;
  owner: string | null;
  management: string | null;
  state: string | null;
  facilityType: string;
  address: string | null;
  district: string | null;
  website: string | null;
  registrationNumber: string | null;
  berths: number | null;
}

function cleanText(value: string): string {
  return value.replace(/\u00a0/g, ' ').replace(/\r?\n/g, ' ').replace(/\s+/g, ' ').trim();
}

function cleanCell(value: string): string {
  return cleanText(value.replace(/<[^>]*>/g, '').replace(/\[([^\]]+)\]\([^)]*\)/g, '$1').replace(/\\[|]/g, '|'));
}

function parseCount(value: string): number | null {
  const match = value.replace(/,/g, '').match(/\d+/);
  return match ? Number(match[0]) : null;
}

/** Parse the Ministry CSV export, including quoted commas and multiline company addresses. */
function parseCsvRecords(csv: string): string[][] {
  const input = csv.replace(/^\uFEFF/, '');
  // The Ministry export has occasional unescaped quotes in address fields.
  // Its first column is a sequential numeric row id, so split on that trusted boundary.
  const segments = input.split(/\r?\n(?="?\d+"?,)/);
  return segments.flatMap((segment) => {
    const source = segment.replace(/[\r\n]+$/, '');
    if (!source.trim()) return [];
    const record: string[] = [];
    let field = '';
    let quoted = false;

    for (let index = 0; index < source.length; index += 1) {
      const char = source[index];
      if (quoted) {
        if (char === '"' && source[index + 1] === '"' &&
            source[index + 2] !== ',' && source[index + 2] !== undefined) {
          field += '"';
          index += 1;
        } else if (char === '"' && source[index + 1] === '"' && source[index + 2] === ',') {
          field += '"';
          quoted = false;
          index += 1;
        } else if (char === '"') {
          let lookAhead = index + 1;
          while (lookAhead < source.length && source[lookAhead] === ' ') lookAhead += 1;
          const next = source[lookAhead];
          if (next === ',' || lookAhead >= source.length) {
            quoted = false;
          } else {
            field += '"';
          }
        } else {
          field += char;
        }
      } else if (char === '"' && field.length === 0) {
        quoted = true;
      } else if (char === ',') {
        record.push(field);
        field = '';
      } else {
        field += char;
      }
    }

    record.push(field);
    return [record];
  });
}

/** Parse the Ministry directory table; retained for compatibility with existing fixtures. */
export function parseMinistryFacilities(markdown: string): MinistryFacility[] {
  const lines = markdown.split(/\r?\n/);
  const headerIndex = lines.findIndex((line) =>
    /\|\s*Photo\s*\|\s*Name\s*\|\s*Location\s*\|\s*Beds\s*\|\s*Rooms\s*\|\s*Operating\s*\|\s*Operator\s*\|/i.test(line)
  );
  if (headerIndex < 0) return [];
  const rows: MinistryFacility[] = [];
  for (const line of lines.slice(headerIndex + 2)) {
    if (!line.trim().startsWith('|')) break;
    const cells = line.split('|').slice(1, -1).map(cleanCell);
    if (cells.length < 7) continue;
    const name = cells[1].trim();
    if (!name || /^name$/i.test(name)) continue;
    rows.push({
      name,
      location: cells[2],
      beds: parseCount(cells[3]),
      rooms: parseCount(cells[4]),
      operatingStatus: cells[5],
      operator: cells[6],
      contactPhone: null,
      contactEmail: null,
      resortPhone: null,
      resortEmail: null,
      owner: null,
      management: null,
      state: cells[5] || null,
      facilityType: 'resort',
      address: null,
      district: null,
      website: null,
      registrationNumber: null,
      berths: null,
    });
  }
  return rows;
}

/** Parse the official CSV export into complete, normalized facility records. */
export function parseMinistryCsv(csv: string, facilityType = 'resort'): MinistryFacility[] {
  const [header, ...rows] = parseCsvRecords(csv);
  if (!header) return [];
  const indexes = new Map(header.map((name, index) => [cleanText(name).toLowerCase(), index]));
  const get = (row: string[], column: string): string => {
    const index = indexes.get(column.toLowerCase());
    return index === undefined ? '' : cleanText(row[index] || '');
  };
  if (!indexes.has('name')) return [];
  return rows.flatMap((row) => {
    const name = get(row, 'name');
    const recordNumber = get(row, '#');
    if (!name || /^name$/i.test(name) || !/^\d+$/.test(recordNumber)) return [];
    const atoll = get(row, 'atoll');
    const island = get(row, 'island');
    const address = get(row, 'address');
    const district = get(row, 'district');
    const registrationNumber = get(row, 'reg num');
    const state = get(row, 'state') || null;
    const hasAtollIsland = MINISTRY_ATOLLS.has(atoll.toLowerCase()) && Boolean(island);
    const usableAddress = Boolean(address &&
      !/^male['’]?(?:\s*,|\s*$)/i.test(address) &&
      !/^republic of maldives/i.test(address));
    const hasRegisteredLocation = hasAtollIsland || usableAddress;
    const beds = parseCount(get(row, 'beds'));
    const rooms = parseCount(get(row, 'rooms'));
    const berths = parseCount(get(row, 'berths'));
    const operator = get(row, 'operator');
    const contactPhone = get(row, 'phone') || null;
    const contactEmail = get(row, 'email') || null;
    const resortPhone = get(row, 'resort phone') || null;
    const resortEmail = get(row, 'resort email') || null;
    const owner = get(row, 'owner/lesse') || get(row, 'owner/lessor') || null;
    const management = get(row, 'management') || null;
    const website = get(row, 'website') || null;
    if (
      beds === null && rooms === null && berths === null &&
      !operator && !contactPhone && !contactEmail && !resortPhone && !resortEmail &&
      !owner && !management && !website
    ) return [];

    const location = (hasAtollIsland ? [atoll, island].join('. ') : '') ||
      (usableAddress ? address : '') || district ||
      (registrationNumber ? 'Registration ' + registrationNumber : 'Location not listed by source');
    const hasOperationalEvidence = beds !== null || rooms !== null || berths !== null ||
      Boolean(operator || contactPhone || contactEmail || resortPhone || resortEmail || owner || management || website);
    if (!hasOperationalEvidence) return [];
    // Resorts, hotels, guesthouses, marinas and homestays must carry their registered atoll/island.
    // Liveaboards are the exception: the Ministry export identifies them by vessel registration instead.
    if (!hasRegisteredLocation && !registrationNumber && facilityType !== 'liveaboard') return [];
    return [{
      name,
      location,
      beds,
      rooms,
      operatingStatus: state || 'Unknown',
      operator,
      contactPhone,
      contactEmail,
      resortPhone,
      resortEmail,
      owner,
      management,
      state,
      facilityType,
      address: address || null,
      district: district || null,
      website,
      registrationNumber: registrationNumber || null,
      berths,
    }];
  });
}

export function extractMinistryCsvUrl(markdown: string): string {
  const match = markdown.match(/\[CSV\]\((https:\/\/www\.tourism\.gov\.mv\/[^)\s]+\.csv)\)/i);
  if (!match?.[1]) throw new Error('The Ministry directory did not expose its official CSV export.');
  const url = new URL(match[1]);
  if (url.hostname !== 'www.tourism.gov.mv' || !url.pathname.toLowerCase().endsWith('.csv')) {
    throw new Error('The Ministry CSV export URL failed origin validation.');
  }
  return url.toString();
}


export function extractMinistryCsvUrlFromHtml(html: string, pageUrl: string): string | null {
  const match = html.match(/href\s*=\s*["']([^"']+\.csv(?:\?[^"']*)?)["']/i);
  if (!match?.[1]) return null;
  const url = new URL(match[1], pageUrl);
  if (url.hostname !== 'www.tourism.gov.mv' || !url.pathname.toLowerCase().endsWith('.csv')) {
    throw new Error('The Ministry CSV export URL failed origin validation.');
  }
  return url.toString();
}

function stableId(facility: MinistryFacility): string {
  const identity = facility.facilityType + '|' + facility.name + '|' + facility.location;
  return createHash('sha256')
    .update(identity.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, ' ').trim())
    .digest('hex');
}

async function fetchMinistryUrl(
  url: string,
  init: RequestInit = {},
  timeoutMs = 45000,
): Promise<Response> {
  const retryableStatuses = new Set([429, 500, 502, 503, 504]);
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const headers = new Headers({
      Accept: 'text/html,text/csv,text/plain,*/*',
      'User-Agent': 'AtollDeskMinistryCatalogSync/1.0 (+https://atolldesk.xyz)',
    });
    new Headers(init.headers).forEach((value, key) => headers.set(key, value));
    const response = await fetch(url, {
      ...init,
      headers,
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!retryableStatuses.has(response.status) || attempt === 3) return response;

    const retryAfter = response.headers.get('retry-after');
    const retrySeconds = retryAfter ? Number(retryAfter) : NaN;
    const retryDate = retryAfter && !Number.isFinite(retrySeconds) ? Date.parse(retryAfter) : NaN;
    const delayFromHeader = Number.isFinite(retrySeconds)
      ? retrySeconds * 1000
      : Number.isFinite(retryDate) ? retryDate - Date.now() : NaN;
    const delayMs = Number.isFinite(delayFromHeader)
      ? Math.min(Math.max(delayFromHeader, 1000), 60000)
      : 1500 * (2 ** attempt);
    await new Promise((resolve) => setTimeout(resolve, delayMs));
  }
  throw new Error('Ministry fetch retry loop ended unexpectedly.');
}

export interface MinistryCategoryFailure {
  facilityType: string;
  reasonCode: string;
}

export interface MinistryCatalogStagedRecord {
  facility: MinistryFacility;
  pageUrl: string;
  csvUrl: string;
}

export type MinistryFetchUrl = (url: string, init?: RequestInit, timeoutMs?: number) => Promise<Response>;

export interface MinistryCatalogCollectionOptions {
  fetchUrl?: MinistryFetchUrl;
  apiKey?: string | null;
  requestDelayMs?: number;
}

export interface MinistryCatalogCollection {
  records: MinistryCatalogStagedRecord[];
  fetched: number;
  staged: number;
  duplicateCount: number;
  categoryCounts: Record<string, number>;
  skippedCategories: string[];
  failedCategories: MinistryCategoryFailure[];
  partial: boolean;
  sourceUrl: string;
  sourceCsvUrls: string[];
  syncedAt: string;
}

export type MinistryCatalogSyncResult = Omit<MinistryCatalogCollection, 'records'>;

function ministryFailureReasonCode(error: unknown): string {
  const message = error instanceof Error ? error.message : '';
  const httpStatus = message.match(/HTTP\s+(\d{3})/i)?.[1];
  if (httpStatus) return 'http_' + httpStatus;
  if (/10 MB safety limit/i.test(message)) return 'size_limit';
  if (/validated CSV export|no validated CSV/i.test(message)) return 'missing_csv_export';
  if (/No rows parsed/i.test(message)) return 'empty_csv';
  return 'fetch_failed';
}

/**
 * Fetch and normalize the Ministry registry without touching the database.
 * A failed non-resort category is reported and skipped; the resort source is
 * mandatory. Failed categories are deliberately omitted from categoryCounts
 * rather than represented as zero, so a partial sync cannot imply no inventory.
 */
export async function collectMinistryCatalog(
  options: MinistryCatalogCollectionOptions = {},
): Promise<MinistryCatalogCollection> {
  const fetchUrl = options.fetchUrl ?? fetchMinistryUrl;
  const apiKey = options.apiKey === undefined
    ? process.env.FIRECRAWL_API_KEY?.trim() || null
    : options.apiKey?.trim() || null;
  const requestDelayMs = Math.max(0, options.requestDelayMs ?? 1000);

  let resortMarkdown: string | null = null;
  let resortHtml: string | null = null;
  if (apiKey) {
    const response = await fetchUrl('https://api.firecrawl.dev/v2/scrape', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + apiKey, 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({
        url: MINISTRY_REGISTER_URL,
        formats: ['markdown'],
        onlyMainContent: true,
        maxAge: 0,
      }),
    }, 90000);
    if (!response.ok) throw new Error('Firecrawl scrape failed with HTTP ' + response.status + '.');
    const payload = (await response.json()) as { success?: boolean; data?: { markdown?: string } };
    if (!payload.success || !payload.data?.markdown) {
      throw new Error('Firecrawl returned no usable Ministry directory content.');
    }
    resortMarkdown = payload.data.markdown;
  } else {
    const pageResponse = await fetchUrl(MINISTRY_REGISTER_URL, {}, 45000);
    if (!pageResponse.ok) throw new Error('Ministry resort directory failed with HTTP ' + pageResponse.status + '.');
    resortHtml = await pageResponse.text();
  }

  const stagedRecords: MinistryCatalogStagedRecord[] = [];
  const sourceCsvUrls: string[] = [];
  const skippedCategories: string[] = [];
  const failedCategories: MinistryCategoryFailure[] = [];
  const categoryCounts: Record<string, number> = {};

  for (const category of MINISTRY_FACILITY_CATEGORIES) {
    let csvUrl: string | null = null;
    let pageHtml = '';

    try {
      if (category.facilityType === 'resort') {
        csvUrl = resortMarkdown
          ? extractMinistryCsvUrl(resortMarkdown)
          : extractMinistryCsvUrlFromHtml(resortHtml || '', category.pageUrl);
      } else {
        const pageResponse = await fetchUrl(category.pageUrl, {}, 45000);
        if (!pageResponse.ok) {
          throw new Error('Ministry ' + category.facilityType + ' directory failed with HTTP ' + pageResponse.status + '.');
        }
        pageHtml = await pageResponse.text();
        csvUrl = extractMinistryCsvUrlFromHtml(pageHtml, category.pageUrl);
        const hasDirectoryRows = (pageHtml.match(/<tr\b/gi) || []).length > 1;
        if (!csvUrl && (/No records found/i.test(pageHtml) || !hasDirectoryRows)) {
          skippedCategories.push(category.facilityType);
          categoryCounts[category.facilityType] = 0;
          continue;
        }
        if (!csvUrl) {
          throw new Error('Ministry ' + category.facilityType + ' directory has records but no validated CSV export.');
        }
      }

      if (!csvUrl) {
        throw new Error('Ministry ' + category.facilityType + ' directory did not expose a validated CSV export.');
      }
      const csvResponse = await fetchUrl(csvUrl, {}, 45000);
      if (!csvResponse.ok) {
        throw new Error('Ministry ' + category.facilityType + ' CSV export failed with HTTP ' + csvResponse.status + '.');
      }
      const csvContentLength = Number(csvResponse.headers.get('content-length') || 0);
      if (csvContentLength > 10 * 1024 * 1024) {
        throw new Error('Ministry ' + category.facilityType + ' CSV export exceeded the 10 MB safety limit.');
      }
      const csv = await csvResponse.text();
      if (Buffer.byteLength(csv, 'utf8') > 10 * 1024 * 1024) {
        throw new Error('Ministry ' + category.facilityType + ' CSV export exceeded the 10 MB safety limit.');
      }

      const facilities = parseMinistryCsv(csv, category.facilityType);
      if (facilities.length === 0) {
        const hasDirectoryRows = (pageHtml.match(/<tr\b/gi) || []).length > 1;
        if (category.facilityType !== 'resort' &&
            (/No records found/i.test(pageHtml) || !hasDirectoryRows)) {
          skippedCategories.push(category.facilityType);
          categoryCounts[category.facilityType] = 0;
          continue;
        }
        throw new Error('No rows parsed from Ministry ' + category.facilityType + ' CSV; existing catalogue remains unchanged.');
      }

      categoryCounts[category.facilityType] = facilities.length;
      sourceCsvUrls.push(csvUrl);
      for (const facility of facilities) {
        stagedRecords.push({ facility, pageUrl: category.pageUrl, csvUrl });
      }
      if (requestDelayMs > 0) {
        await new Promise((resolve) => setTimeout(resolve, requestDelayMs));
      }
    } catch (error) {
      if (category.facilityType === 'resort') throw error;
      failedCategories.push({
        facilityType: category.facilityType,
        reasonCode: ministryFailureReasonCode(error),
      });
    }
  }

  if (stagedRecords.length === 0) {
    throw new Error('No Ministry facility rows were parsed; existing catalogue remains unchanged.');
  }

  const uniqueRecords = new Map<string, MinistryCatalogStagedRecord>();
  for (const item of stagedRecords) {
    const key = stableId(item.facility);
    const previous = uniqueRecords.get(key);
    if (!previous) {
      uniqueRecords.set(key, item);
      continue;
    }
    const merged = { ...previous.facility } as unknown as Record<string, unknown>;
    for (const [field, value] of Object.entries(item.facility)) {
      if (value !== null && value !== '') merged[field] = value;
    }
    uniqueRecords.set(key, { ...item, facility: merged as unknown as MinistryFacility });
  }

  for (const category of MINISTRY_FACILITY_CATEGORIES) {
    if (!failedCategories.some((failed) => failed.facilityType === category.facilityType)) {
      categoryCounts[category.facilityType] = 0;
    }
  }
  for (const item of uniqueRecords.values()) {
    categoryCounts[item.facility.facilityType] = (categoryCounts[item.facility.facilityType] || 0) + 1;
  }

  const records = [...uniqueRecords.values()];
  return {
    records,
    fetched: stagedRecords.length,
    staged: records.length,
    duplicateCount: stagedRecords.length - records.length,
    categoryCounts,
    skippedCategories,
    failedCategories,
    partial: failedCategories.length > 0,
    sourceUrl: MINISTRY_REGISTER_URL,
    sourceCsvUrls,
    syncedAt: new Date().toISOString(),
  };
}

export async function syncMinistryCatalog(
  options: MinistryCatalogCollectionOptions = {},
): Promise<MinistryCatalogSyncResult> {
  if (!isDatabaseConfigured()) throw new Error('PostgreSQL is not configured; refusing to discard scraped catalogue data.');
  const collection = await collectMinistryCatalog(options);
  const syncedAt = collection.syncedAt;
  await withTransientDbRetry(async () => {
    await db.transaction(async (tx) => {
      await tx.execute(sql`
        CREATE TABLE IF NOT EXISTS ministry_catalog_staging (
          source_id text PRIMARY KEY,
          property_name text NOT NULL,
          facility_type text NOT NULL DEFAULT 'unknown',
          location text NOT NULL,
          address text,
          district text,
          website text,
          registration_number text,
          beds integer,
          rooms integer,
          berths integer,
          operating_status text NOT NULL,
          operator text NOT NULL,
          contact_phone text,
          contact_email text,
          resort_phone text,
          resort_email text,
          owner_name text,
          management_company text,
          state text,
          source_url text NOT NULL,
          source_csv_url text,
          source_name text NOT NULL,
          first_seen_at timestamptz NOT NULL DEFAULT now(),
          last_seen_at timestamptz NOT NULL,
          review_status text NOT NULL DEFAULT 'pending_review',
          raw_record jsonb NOT NULL
        )
      `);
      for (const item of collection.records) {
        const facility = item.facility;
        await tx.execute(sql`
          INSERT INTO ministry_catalog_staging
            (source_id, property_name, facility_type, location, address, district,
             website, registration_number, beds, rooms, berths, operating_status,
             operator, contact_phone, contact_email, resort_phone, resort_email,
             owner_name, management_company, state, source_url, source_csv_url,
             source_name, last_seen_at, raw_record)
          VALUES (
            ${stableId(facility)}, ${facility.name}, ${facility.facilityType},
            ${facility.location}, ${facility.address}, ${facility.district},
            ${facility.website}, ${facility.registrationNumber}, ${facility.beds},
            ${facility.rooms}, ${facility.berths}, ${facility.operatingStatus},
            ${facility.operator}, ${facility.contactPhone}, ${facility.contactEmail},
            ${facility.resortPhone}, ${facility.resortEmail}, ${facility.owner},
            ${facility.management}, ${facility.state}, ${item.pageUrl}, ${item.csvUrl},
            'Maldives Ministry of Tourism', ${syncedAt}::timestamptz,
            ${JSON.stringify(facility)}::jsonb
          )
          ON CONFLICT (source_id) DO UPDATE SET
            property_name = EXCLUDED.property_name,
            facility_type = EXCLUDED.facility_type,
            location = EXCLUDED.location,
            address = EXCLUDED.address,
            district = EXCLUDED.district,
            website = EXCLUDED.website,
            registration_number = EXCLUDED.registration_number,
            beds = EXCLUDED.beds,
            rooms = EXCLUDED.rooms,
            berths = EXCLUDED.berths,
            operating_status = EXCLUDED.operating_status,
            operator = EXCLUDED.operator,
            contact_phone = EXCLUDED.contact_phone,
            contact_email = EXCLUDED.contact_email,
            resort_phone = EXCLUDED.resort_phone,
            resort_email = EXCLUDED.resort_email,
            owner_name = EXCLUDED.owner_name,
            management_company = EXCLUDED.management_company,
            state = EXCLUDED.state,
            source_url = EXCLUDED.source_url,
            source_csv_url = EXCLUDED.source_csv_url,
            source_name = EXCLUDED.source_name,
            last_seen_at = EXCLUDED.last_seen_at,
            raw_record = EXCLUDED.raw_record
        `);
      }
    });
  }, { label: 'Ministry catalogue staging sync' });

  return {
    fetched: collection.fetched,
    staged: collection.staged,
    duplicateCount: collection.duplicateCount,
    categoryCounts: collection.categoryCounts,
    skippedCategories: collection.skippedCategories,
    failedCategories: collection.failedCategories,
    partial: collection.partial,
    sourceUrl: collection.sourceUrl,
    sourceCsvUrls: collection.sourceCsvUrls,
    syncedAt: collection.syncedAt,
  };
}
