import {
  CatalogCounts,
  CatalogProperty,
  ExtractedPlaybookJson,
  InterceptedLead,
  Property,
  PropertyKind,
  TransferType,
} from '../types/atoll';

const ASSET_PATHS = {
  resorts: '/assets/aistudio/resorts_bcee1d0d.csv',
  hotels: '/assets/aistudio/hotels_36926d9b.csv',
  guesthouses: '/assets/aistudio/guesthouses_ed8d8882.csv',
} as const;

/**
 * Resort microsite candidate domain only. It is not a tenant identity authority.
 * Partner/admin workspace routing is resolved from verified tenant_domains records
 * and is intended to use the platform-owned atolldesk.xyz tenant namespace.
 */
export const RESERVATIONS_DOMAIN = 'reservationsandsales.com';

function slugifySubdomainPart(value: string): string {
  return value
    .toLowerCase()
    .replace(/&/g, 'and')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
}

/** Assign unique candidate subdomain URLs across the whole catalog. */
export function assignCatalogSubdomains(properties: CatalogProperty[]): CatalogProperty[] {
  const used = new Set<string>();
  return properties.map((p) => {
    const base = slugifySubdomainPart(p.name) || p.id.toLowerCase();
    const atoll = slugifySubdomainPart(p.atoll);
    let slug = base;
    if (used.has(slug)) slug = `${base}-${atoll || p.id.toLowerCase()}`;
    if (used.has(slug)) slug = `${base}-${p.id.toLowerCase()}`;
    used.add(slug);
    return { ...p, subdomainUrl: `https://${slug}.${RESERVATIONS_DOMAIN}` };
  });
}

/**
 * Resilient RFC-4180 CSV parser supporting embedded CRLF/LF newlines inside
 * quoted cells and tolerating occasional malformed quotes found in official
 * Maldives Ministry of Tourism CSV exports.
 */
export function parseCsv(text: string): Record<string, string>[] {
  const cleanText = text.replace(/^\uFEFF/, '');
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  const len = cleanText.length;
  for (let i = 0; i < len; i++) {
    const ch = cleanText[i];
    const next = i + 1 < len ? cleanText[i + 1] : '';

    if (inQuotes) {
      if (ch === '"') {
        if (next === '"') {
          // Escaped quote inside quoted field, OR stray double-quote right before comma/newline
          const afterNext = i + 2 < len ? cleanText[i + 2] : '';
          if (afterNext === ',' || afterNext === '\r' || afterNext === '\n' || i + 2 >= len) {
            // Treat as closing quote with trailing stray quote stripped
            inQuotes = false;
            i++;
          } else {
            field += '"';
            i++;
          }
        } else if (next === ',' || next === '\r' || next === '\n' || next === '') {
          inQuotes = false;
        } else {
          // Stray unescaped quote inside field text
          field += ch;
        }
      } else {
        field += ch;
      }
    } else {
      if (ch === '"' && field.length === 0) {
        inQuotes = true;
      } else if (ch === ',') {
        row.push(field);
        field = '';
      } else if (ch === '\r') {
        if (next === '\n') i++;
        row.push(field);
        field = '';
        if (row.some((c) => c.trim() !== '')) {
          rows.push(row);
        }
        row = [];
      } else if (ch === '\n') {
        row.push(field);
        field = '';
        if (row.some((c) => c.trim() !== '')) {
          rows.push(row);
        }
        row = [];
      } else {
        field += ch;
      }
    }
  }

  if (field.length > 0 || row.length > 0) {
    row.push(field);
    if (row.some((c) => c.trim() !== '')) {
      rows.push(row);
    }
  }

  if (rows.length < 2) return [];
  const headers = rows[0].map((h) => h.trim());
  const records: Record<string, string>[] = [];

  for (let r = 1; r < rows.length; r++) {
    const vals = rows[r];
    const obj: Record<string, string> = {};
    for (let c = 0; c < headers.length; c++) {
      obj[headers[c]] = (vals[c] ?? '').trim();
    }
    records.push(obj);
  }
  return records;
}

function cleanCell(raw: string | undefined): string {
  if (!raw) return '';
  const trimmed = raw
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .join(', ');
  if (trimmed === '-' || trimmed === '—' || trimmed === 'N/A' || trimmed === 'n/a') {
    return '';
  }
  return trimmed;
}

function firstLine(raw: string | undefined): string {
  if (!raw) return '';
  const line = raw
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((l) => l.trim())
    .find((l) => l.length > 0 && l !== '-');
  return line || '';
}

function parseIntSafe(raw: string | undefined): number {
  if (!raw) return 0;
  const digits = raw.replace(/[^0-9]/g, '');
  const n = parseInt(digits, 10);
  return Number.isNaN(n) ? 0 : n;
}

function extractEmailAndWebsite(rawEmail: string | undefined, rawWebsite?: string): {
  email: string;
  website: string;
} {
  let website = cleanCell(rawWebsite);
  const combined = rawEmail || '';
  const urlMatch = combined.match(/https?:\/\/[^\s,]+/i);
  if (!website && urlMatch) {
    website = urlMatch[0];
  }
  const emailMatch = combined.match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/);
  const email = emailMatch
    ? emailMatch[0]
    : cleanCell(combined.replace(/Website:\s*https?:\/\/[^\s,]+/gi, ''));
  return { email, website };
}

function normalizeAtoll(raw: string | undefined): string {
  const cleaned = cleanCell(raw);
  if (!cleaned) return 'Unspecified';
  return cleaned;
}

function mapCsvToCatalog(
  rows: Record<string, string>[],
  kind: PropertyKind
): CatalogProperty[] {
  const prefix = kind === 'resort' ? 'cat-res' : kind === 'hotel' ? 'cat-hot' : 'cat-gh';
  const result: CatalogProperty[] = [];

  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    const name = cleanCell(r['Name']);
    if (!name) continue;

    const index = parseIntSafe(r['#']) || i + 1;
    const { email, website } = extractEmailAndWebsite(r['Email'], r['Website']);
    const resortEmail = cleanCell(r['Resort Email']);
    const rawState = cleanCell(r['State']).toLowerCase();
    const state: 'Operating' | 'Not Operating' =
      rawState.includes('not operating') ? 'Not Operating' : 'Operating';

    result.push({
      id: `${prefix}-${index}`,
      index,
      name,
      kind,
      atoll: normalizeAtoll(r['Atoll']),
      island: cleanCell(r['Island']) || '—',
      district: cleanCell(r['District']) || undefined,
      address: cleanCell(r['Address']) || undefined,
      rooms: parseIntSafe(r['Rooms']),
      beds: parseIntSafe(r['Beds']),
      phone: cleanCell(r['Phone']),
      resortPhone: cleanCell(r['Resort Phone']) || undefined,
      email,
      resortEmail: resortEmail || undefined,
      website: website || undefined,
      operator: firstLine(r['Operator']) || cleanCell(r['Operator']) || 'Direct Operator',
      ownerLessee: firstLine(r['Owner/Lesse']) || cleanCell(r['Owner/Lesse']) || '—',
      management: firstLine(r['Management']) || undefined,
      subdomainUrl: '', // assigned after the full catalog is loaded and de-duplicated
      state,
    });
  }

  return result;
}

export async function loadMaldivesCatalog(): Promise<{
  properties: CatalogProperty[];
  counts: CatalogCounts;
}> {
  const [resText, hotText, ghText] = await Promise.all([
    fetch(ASSET_PATHS.resorts).then((r) => {
      if (!r.ok) throw new Error(`Failed to fetch resorts CSV (${r.status})`);
      return r.text();
    }),
    fetch(ASSET_PATHS.hotels).then((r) => {
      if (!r.ok) throw new Error(`Failed to fetch hotels CSV (${r.status})`);
      return r.text();
    }),
    fetch(ASSET_PATHS.guesthouses).then((r) => {
      if (!r.ok) throw new Error(`Failed to fetch guesthouses CSV (${r.status})`);
      return r.text();
    }),
  ]);

  const resorts = mapCsvToCatalog(parseCsv(resText), 'resort');
  const hotels = mapCsvToCatalog(parseCsv(hotText), 'hotel');
  const guesthouses = mapCsvToCatalog(parseCsv(ghText), 'guesthouse');
  const mapped = [...resorts, ...hotels, ...guesthouses];
  const properties = assignCatalogSubdomains(mapped);

  let totalRooms = 0;
  let totalBeds = 0;
  let operatingCount = 0;
  for (const p of properties) {
    totalRooms += p.rooms;
    totalBeds += p.beds;
    if (p.state === 'Operating') operatingCount++;
  }

  return {
    properties,
    counts: {
      resorts: resorts.length,
      hotels: hotels.length,
      guesthouses: guesthouses.length,
      totalProperties: properties.length,
      operatingCount,
      totalRooms,
      totalBeds,
    },
  };
}

export async function loadLeadInterceptionReport(idToken: string): Promise<InterceptedLead[]> {
  if (!idToken) throw new Error('Sign in with an authorized sales account to view lead intelligence.');
  const res = await fetch('/api/leads/interception-report', {
    headers: { Authorization: `Bearer ${idToken}`, Accept: 'application/json' },
    cache: 'no-store',
  });
  if (!res.ok) throw new Error(`Failed to fetch lead interception report (${res.status})`);
  const data = await res.json();
  return Array.isArray(data) ? (data as InterceptedLead[]) : [];
}

export async function loadExtractedPlaybook(idToken: string): Promise<ExtractedPlaybookJson> {
  if (!idToken) throw new Error('Sign in with an authorized sales account to view the WhatsApp playbook.');
  const res = await fetch('/api/sales/playbook', {
    headers: { Authorization: `Bearer ${idToken}`, Accept: 'application/json' },
    cache: 'no-store',
  });
  if (!res.ok) throw new Error(`Failed to fetch protected WhatsApp sales playbook (${res.status})`);
  return (await res.json()) as ExtractedPlaybookJson;
}

function inferTransferFromAtoll(
  atoll: string,
  kind: PropertyKind
): { type: TransferType; adultUsd: number; childUsd: number } {
  const lower = atoll.toLowerCase();
  if (lower.includes('kaafu') || lower.includes('male') || lower.includes('vaavu')) {
    return kind === 'guesthouse'
      ? { type: 'Speedboat', adultUsd: 95, childUsd: 55 }
      : { type: 'Speedboat', adultUsd: 295, childUsd: 150 };
  }
  if (
    lower.includes('baa') ||
    lower.includes('alifu') ||
    lower.includes('ari') ||
    lower.includes('lhaviyani') ||
    lower.includes('noonu') ||
    lower.includes('raa') ||
    lower.includes('meemu') ||
    lower.includes('dhaalu') ||
    lower.includes('faafu')
  ) {
    return kind === 'guesthouse'
      ? { type: 'Domestic + Speedboat', adultUsd: 265, childUsd: 150 }
      : { type: 'Seaplane', adultUsd: 560, childUsd: 295 };
  }
  return kind === 'guesthouse'
    ? { type: 'Domestic + Speedboat', adultUsd: 310, childUsd: 185 }
    : { type: 'Domestic + Speedboat', adultUsd: 480, childUsd: 260 };
}

/**
 * Interfaces any official Maldives Ministry of Tourism CSV property into an
 * operational Atoll Desk commercial Property ready for Rate Triplets,
 * MV-TAX-2025-V1 quoting, Google Ads generation, and Enquiry tracking.
 */
export function catalogPropertyToCommercialProperty(cp: CatalogProperty): Property {
  const slug = cp.name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 28);

  const transfer = inferTransferFromAtoll(cp.atoll, cp.kind);
  const greenTax = cp.kind === 'guesthouse' ? 6 : 12;
  const commissionPct = cp.kind === 'guesthouse' ? 18 : cp.kind === 'hotel' ? 15 : 14;

  const imageUrl =
    cp.kind === 'guesthouse'
      ? '/src/assets/images/maldives_guesthouse_island_1795951475949.jpg'
      : cp.kind === 'hotel'
      ? '/src/assets/images/maldives_beach_pavilion_1795951475442.jpg'
      : cp.index % 2 === 0
      ? '/src/assets/images/maldives_overwater_villa_1795951474950.jpg'
      : '/src/assets/images/maldives_beach_pavilion_1795951475442.jpg';

  const rooms =
    cp.kind === 'guesthouse'
      ? [
          {
            id: `room-${slug}-std`,
            name: 'Deluxe Island Sea View Room',
            maxAdults: 2,
            maxChildren: 1,
            sqm: 36,
            mealPlanRatesUsd: { BB: 0, HB: 40, FB: 68, AI: 105 },
          },
          {
            id: `room-${slug}-fam`,
            name: 'Family Reef Terrace Suite',
            maxAdults: 3,
            maxChildren: 2,
            sqm: 52,
            mealPlanRatesUsd: { BB: 0, HB: 40, FB: 68, AI: 105 },
          },
        ]
      : cp.kind === 'hotel'
      ? [
          {
            id: `room-${slug}-dlx`,
            name: 'Oceanfront Deluxe Room',
            maxAdults: 2,
            maxChildren: 1,
            sqm: 48,
            mealPlanRatesUsd: { BB: 0, HB: 85, FB: 135, AI: 210 },
          },
          {
            id: `room-${slug}-ste`,
            name: 'Executive Lagoon Suite',
            maxAdults: 2,
            maxChildren: 2,
            sqm: 88,
            mealPlanRatesUsd: { BB: 0, HB: 85, FB: 135, AI: 210 },
          },
        ]
      : [
          {
            id: `room-${slug}-bv`,
            name: 'Beach Villa with Pool',
            maxAdults: 2,
            maxChildren: 2,
            sqm: 145,
            mealPlanRatesUsd: { BB: 0, HB: 165, FB: 240, AI: 345 },
          },
          {
            id: `room-${slug}-wv`,
            name: 'Overwater Pool Villa',
            maxAdults: 2,
            maxChildren: 1,
            sqm: 132,
            mealPlanRatesUsd: { BB: 0, HB: 165, FB: 240, AI: 345 },
          },
        ];

  return {
    id: `prop-${cp.id}`,
    name: cp.name,
    atoll: `${cp.atoll} Atoll (${cp.island})`,
    kind: cp.kind,
    starRating: cp.kind === 'guesthouse' ? 4 : 5,
    transferType: transfer.type,
    transferReturnAdultUsd: transfer.adultUsd,
    transferReturnChildUsd: transfer.childUsd,
    greenTaxPerPaxNightUsd: greenTax,
    defaultCommissionPct: commissionPct,
    imageUrl,
    imageAlt: `${cp.name} in ${cp.atoll} Atoll, Maldives`,
    supplierName: cp.management || cp.operator || 'Direct Maldives Contracting',
    rooms,
  };
}
