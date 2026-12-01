export interface ParsedMsraEnquiry {
  sourceGroup: 'MSRA Enquiries';
  resortName: string;
  resortCode: string;
  fullName: string;
  firstName: string;
  rawEmail: string;
  maskedEmail: string;
  rawPhone: string;
  maskedPhone: string;
  contactHash: string;
  country: string;
  villaType: string;
  checkIn: string;
  checkOut: string;
  nights: number;
  dateRangeShort: string;
  adults: number;
  children: number;
  infants: number;
  occupancyLabel: string;
  notes: string;
  contactSaveName: string;
  dedupeKey: string;
  missingFields: string[];
}

const MONTH_SHORT = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

const RESORT_CODE_PATTERNS: Array<{ match: RegExp; code: string }> = [
  { match: /one\s*&\s*only|reethi\s*rah/i, code: 'OOR' },
  { match: /anantara\s*veli|\bveli\b/i, code: 'VELI' },
  { match: /anantara\s*dhigu/i, code: 'DHIGU' },
  { match: /anantara\s*kihavah/i, code: 'KIHA' },
  { match: /velaa\s*private/i, code: 'VELAA' },
  { match: /velassaru/i, code: 'VELAS' },
  { match: /milaidhoo/i, code: 'MILA' },
  { match: /soneva\s*fushi/i, code: 'SOFU' },
  { match: /soneva\s*jani/i, code: 'SOJA' },
  { match: /soneva\s*secret/i, code: 'SOSE' },
  { match: /patina/i, code: 'PATI' },
  { match: /joali\s*being/i, code: 'JBEI' },
  { match: /joali/i, code: 'JOAL' },
  { match: /waldorf\s*astoria|ithaafushi/i, code: 'WALD' },
  { match: /cheval\s*blanc|randheli/i, code: 'CBR' },
  { match: /four\s*seasons.*landaa/i, code: 'FSLG' },
  { match: /four\s*seasons.*kuda/i, code: 'FSKH' },
  { match: /st\.?\s*regis|vommuli/i, code: 'STRG' },
  { match: /ritz[-\s]*carlton/i, code: 'RITZ' },
  { match: /gili\s*lankanfushi/i, code: 'GILI' },
  { match: /baros/i, code: 'BARO' },
  { match: /nautilus/i, code: 'NAUT' },
  { match: /kudadoo/i, code: 'KUDA' },
  { match: /niyama/i, code: 'NIYA' },
  { match: /six\s*senses/i, code: 'SIXS' },
  { match: /conrad|rangali/i, code: 'CONR' },
  { match: /vakkaru/i, code: 'VAKK' },
  { match: /huvafen/i, code: 'HUVA' },
  { match: /emerald/i, code: 'EMER' },
  { match: /ayada/i, code: 'AYAD' },
  { match: /ozen/i, code: 'OZEN' },
  { match: /como\s*(cocoa|maalifushi)/i, code: 'COMO' },
  { match: /raffles/i, code: 'RAFF' },
  { match: /banyan\s*tree/i, code: 'BANY' },
  { match: /w\s*maldives/i, code: 'WMAL' },
];

export function resolveResortCode(resortName: string, overrideCode?: string): string {
  const custom = (overrideCode || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (custom) return custom.slice(0, 8);

  const cleaned = resortName.trim();
  for (const entry of RESORT_CODE_PATTERNS) {
    if (entry.match.test(cleaned)) return entry.code;
  }

  const words = cleaned
    .replace(/^the\s+/i, '')
    .replace(/[^a-zA-Z0-9\s]/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean);

  if (words.length === 0) return 'MVR';
  if (words.length === 1) return words[0].slice(0, 4).toUpperCase();
  const acronym = words.map((w) => w[0]).join('').toUpperCase();
  return acronym.length >= 3 ? acronym.slice(0, 4) : words[0].slice(0, 4).toUpperCase();
}

export function formatShortDateRange(checkIn: string, checkOut: string): {
  label: string;
  nights: number;
} {
  const inMatch = checkIn.trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  const outMatch = checkOut.trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!inMatch || !outMatch) {
    return { label: checkIn && checkOut ? `${checkIn}-${checkOut}` : 'DatesTBD', nights: 5 };
  }

  const inY = Number(inMatch[1]);
  const inM = Number(inMatch[2]) - 1;
  const inD = Number(inMatch[3]);
  const outY = Number(outMatch[1]);
  const outM = Number(outMatch[2]) - 1;
  const outD = Number(outMatch[3]);

  const startMs = Date.UTC(inY, inM, inD);
  const endMs = Date.UTC(outY, outM, outD);
  const nights = Math.max(1, Math.round((endMs - startMs) / 86400000));

  const d1 = String(inD).padStart(2, '0');
  const d2 = String(outD).padStart(2, '0');
  const m1 = MONTH_SHORT[inM] || 'TBD';
  const m2 = MONTH_SHORT[outM] || 'TBD';

  const label = inM === outM && inY === outY ? `${d1}-${d2}${m1}` : `${d1}${m1}-${d2}${m2}`;
  return { label, nights };
}

export function formatOccupancyLabel(adults: number, children: number, infants: number): string {
  const parts: string[] = [];
  if (adults > 0) parts.push(`${adults} ${adults === 1 ? 'Adult' : 'Adults'}`);
  if (children > 0) parts.push(`${children} ${children === 1 ? 'Child' : 'Children'}`);
  if (infants > 0) parts.push(`${infants} ${infants === 1 ? 'Infant' : 'Infants'}`);
  return parts.length > 0 ? parts.join(' ') : '2 Adults';
}

export function buildContactSaveName(params: {
  resortCode: string;
  firstName: string;
  dateRangeShort: string;
  villaType: string;
  occupancyLabel: string;
}): string {
  const code = params.resortCode.trim().toUpperCase() || 'MVR';
  const guest = params.firstName.trim() || 'Guest';
  const dates = params.dateRangeShort.trim() || 'DatesTBD';
  const villa = params.villaType.trim() || 'Villa TBD';
  const occ = params.occupancyLabel.trim();
  return occ ? `${code}_${guest}_${dates}_${villa}_${occ}` : `${code}_${guest}_${dates}_${villa}`;
}

export function maskPhoneRef(rawPhone: string): string {
  const digits = rawPhone.replace(/\D/g, '');
  if (digits.length < 4) return 'Unverified / Pending';
  const tail = digits.slice(-4);
  return `******${tail}`;
}

export function maskEmailRef(rawEmail: string): string {
  const cleaned = rawEmail.trim();
  const atIdx = cleaned.indexOf('@');
  if (atIdx <= 0) return 'Unverified / Pending';
  const domain = cleaned.slice(atIdx + 1);
  return `${cleaned[0]}***@${domain}`;
}

export function computeDeterministicHash(seed: string, prefix = 'wa_'): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < seed.length; i++) {
    const ch = seed.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= ch;
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  const hex = `${(h1 >>> 0).toString(16).padStart(8, '0')}${(h2 >>> 0)
    .toString(16)
    .padStart(6, '0')
    .slice(0, 4)}`;
  return `${prefix}${hex}`;
}

function parseSingleBlock(block: string, overrideCode?: string): ParsedMsraEnquiry | null {
  const trimmed = block.trim();
  if (!trimmed) return null;

  const lines = trimmed.split(/\r?\n/);

  // 1. Extract resort name from header ("New rate enquiry from the <Resort> website") or Resort: line
  let resortName = '';
  for (const line of lines) {
    const webMatch = line.match(
      /new\s+(?:rate\s+)?enquiry\s+from\s+(?:the\s+)?(.+?)(?:\s+website)?\s*$/i
    );
    if (webMatch?.[1]) {
      resortName = webMatch[1].trim();
      break;
    }
    const resortLine = line.match(/^resort\s*:\s*(.+)$/i);
    if (resortLine?.[1]) {
      resortName = resortLine[1].trim();
      break;
    }
  }

  const getField = (pattern: RegExp): string => {
    for (const line of lines) {
      const m = line.match(pattern);
      if (m?.[1] !== undefined) return m[1].trim();
    }
    return '';
  };

  const fullName = getField(/^name\s*:\s*(.*)$/i);
  const rawEmail = getField(/^email\s*:\s*(.*)$/i);
  const rawPhone = getField(/^(?:phone|mobile|whatsapp|tel)\s*:\s*(.*)$/i);
  const country = getField(/^country\s*:\s*(.*)$/i) || 'Unknown';
  const villaType =
    getField(/^(?:accommodation|villa|room(?:\s*type|\s*category)?)\s*:\s*(.*)$/i) ||
    'Villa Category Pending';
  const checkIn = getField(/^check[-\s]*in\s*:\s*(.*)$/i);
  const checkOut = getField(/^check[-\s]*out\s*:\s*(.*)$/i);

  // Extract Adults / Children / Infants from either a single line or separate lines
  const paxBlob = trimmed;
  const adultsMatch = paxBlob.match(/adults?\s*:\s*(\d+)/i);
  const childrenMatch = paxBlob.match(/children\s*:\s*(\d+)/i);
  const infantsMatch = paxBlob.match(/infants?\s*:\s*(\d+)/i);
  const adults = adultsMatch ? Number(adultsMatch[1]) : 2;
  const children = childrenMatch ? Number(childrenMatch[1]) : 0;
  const infants = infantsMatch ? Number(infantsMatch[1]) : 0;

  // Capture multi-line Notes: section
  const notesMatch = trimmed.match(/notes\s*:\s*([\s\S]*)$/i);
  const notes = notesMatch?.[1] ? notesMatch[1].trim() : '';

  // Require at least a guest name, resort, or check-in date to count as a valid enquiry block
  if (!fullName && !resortName && !checkIn) return null;

  const finalResort = resortName || 'Maldives Resort';
  const resortCode = resolveResortCode(finalResort, overrideCode);
  const firstName = (fullName.split(/\s+/)[0] || 'Guest').replace(/[^a-zA-Z0-9'-]/g, '') || 'Guest';
  const { label: dateRangeShort, nights } = formatShortDateRange(checkIn, checkOut);
  const occupancyLabel = formatOccupancyLabel(adults, children, infants);
  const contactSaveName = buildContactSaveName({
    resortCode,
    firstName,
    dateRangeShort,
    villaType,
    occupancyLabel,
  });

  const maskedPhone = maskPhoneRef(rawPhone);
  const maskedEmail = maskEmailRef(rawEmail);
  const hashSeed = rawPhone.replace(/\D/g, '') || rawEmail.toLowerCase() || `${firstName}:${checkIn}`;
  const contactHash = computeDeterministicHash(hashSeed, 'wa_');
  const dedupeKey = computeDeterministicHash(
    `msra_enquiries|${resortCode}|${firstName.toLowerCase()}|${checkIn}|${checkOut}|${maskedPhone}|${villaType.toLowerCase()}`,
    'wamid.msra.'
  );

  const missingFields: string[] = [
    ...(children > 0 ? [] : ['Preferred meal plan (BB/HB/FB/AI)']),
    'Transfer preference & MLE flight timing',
    'Positive resort availability confirmation (Available)',
    'Verified supplier contract rate within RATE_TTL_DAYS = 14',
  ];
  if (!rawEmail) missingFields.unshift('Guest email address');
  if (!checkIn || !checkOut) missingFields.unshift('Exact check-in & check-out dates');

  return {
    sourceGroup: 'MSRA Enquiries',
    resortName: finalResort,
    resortCode,
    fullName: fullName || firstName,
    firstName,
    rawEmail,
    maskedEmail,
    rawPhone,
    maskedPhone,
    contactHash,
    country,
    villaType,
    checkIn: checkIn || '2027-02-05',
    checkOut: checkOut || '2027-02-12',
    nights,
    dateRangeShort,
    adults,
    children,
    infants,
    occupancyLabel,
    notes,
    contactSaveName,
    dedupeKey,
    missingFields,
  };
}

const MONTH_INDEX: Record<string, number> = {
  jan: 1, january: 1, feb: 2, february: 2, mar: 3, march: 3,
  apr: 4, april: 4, may: 5, jun: 6, june: 6, jul: 7, july: 7,
  aug: 8, august: 8, sep: 9, sept: 9, september: 9, oct: 10,
  october: 10, nov: 11, november: 11, dec: 12, december: 12,
};

function isoDate(year: number, month: number, day: number): string | null {
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
  return date.toISOString().slice(0, 10);
}

function parseCompactDateRange(value: string): { checkIn: string; checkOut: string } | null {
  const normalized = value.replace(/[–—]/g, '-').replace(/\s+/g, ' ').trim();
  let match = normalized.match(/^(\d{1,2})\s+([A-Za-z]+)\s+(\d{4})\s*-\s*(\d{1,2})\s+([A-Za-z]+)\s+(\d{4})$/);
  if (match) {
    const checkIn = isoDate(Number(match[3]), MONTH_INDEX[match[2].toLowerCase()] || 0, Number(match[1]));
    const checkOut = isoDate(Number(match[6]), MONTH_INDEX[match[5].toLowerCase()] || 0, Number(match[4]));
    return checkIn && checkOut && checkOut > checkIn ? { checkIn, checkOut } : null;
  }

  match = normalized.match(/^(\d{1,2})\s+([A-Za-z]+)\s*-\s*(\d{1,2})\s+([A-Za-z]+)\s+(\d{4})$/);
  if (match) {
    const year = Number(match[5]);
    const checkIn = isoDate(year, MONTH_INDEX[match[2].toLowerCase()] || 0, Number(match[1]));
    const checkOut = isoDate(year, MONTH_INDEX[match[4].toLowerCase()] || 0, Number(match[3]));
    return checkIn && checkOut && checkOut > checkIn ? { checkIn, checkOut } : null;
  }

  match = normalized.match(/^(\d{1,2})\s*-\s*(\d{1,2})\s+([A-Za-z]+)\s+(\d{4})$/);
  if (match) {
    const year = Number(match[4]);
    const month = MONTH_INDEX[match[3].toLowerCase()] || 0;
    const checkIn = isoDate(year, month, Number(match[1]));
    const checkOut = isoDate(year, month, Number(match[2]));
    return checkIn && checkOut && checkOut > checkIn ? { checkIn, checkOut } : null;
  }
  return null;
}

function parseCompactBatchLine(line: string): ParsedMsraEnquiry | null {
  const numbered = line.trim().match(/^\d+[.)]\s*(.+)$/);
  if (!numbered) return null;
  const fields = numbered[1].split('|').map((field) => field.trim());
  if (fields.length < 6) return null;
  const header = fields.shift() || '';
  const separator = header.match(/^(.+?)\s+[—–]\s+(.+)$/);
  if (!separator) return null;

  const resortName = separator[1].trim().replace(/&amp;/gi, '&');
  const guestLabel = separator[2].trim();
  const guestMatch = guestLabel.match(/^(.*?)\s*\(([^)]+)\)\s*$/);
  const fullName = (guestMatch?.[1] || guestLabel).trim();
  const country = (guestMatch?.[2] || 'Unknown').trim();
  const rawPhone = fields[0] || '';
  const rawEmail = fields[1] || '';
  const dateRange = fields[2] || '';
  const villaType = fields[3] || 'Villa Category Pending';
  const occupancy = fields[4] || '';
  const notes = fields.slice(5).join(' | ');
  const dates = parseCompactDateRange(dateRange);
  const checkIn = dates?.checkIn || '2027-02-05';
  const checkOut = dates?.checkOut || '2027-02-12';
  const { label: dateRangeShort, nights } = formatShortDateRange(checkIn, checkOut);
  const adultsMatch = occupancy.match(/(\d+)\s*adults?/i);
  const childrenMatch = occupancy.match(/(\d+)\s*children?/i);
  const infantsMatch = occupancy.match(/(\d+)\s*infants?/i);
  const adults = adultsMatch ? Number(adultsMatch[1]) : 2;
  const children = childrenMatch ? Number(childrenMatch[1]) : 0;
  const infants = infantsMatch ? Number(infantsMatch[1]) : 0;
  const firstName = (fullName.split(/\s+/)[0] || 'Guest').replace(/[^a-zA-Z0-9'-]/g, '') || 'Guest';
  const resortCode = resolveResortCode(resortName);
  const occupancyLabel = formatOccupancyLabel(adults, children, infants);
  const contactSaveName = buildContactSaveName({ resortCode, firstName, dateRangeShort, villaType, occupancyLabel });
  const maskedPhone = maskPhoneRef(rawPhone);
  const maskedEmail = maskEmailRef(rawEmail);
  const hashSeed = rawPhone.replace(/\D/g, '') || rawEmail.toLowerCase() || firstName + ':' + checkIn;
  const contactHash = computeDeterministicHash(hashSeed, 'wa_');
  const dedupeKey = computeDeterministicHash([
    'msra_enquiries', resortCode, firstName.toLowerCase(), checkIn, checkOut, maskedPhone, villaType.toLowerCase(),
  ].join('|'), 'wamid.msra.');
  const missingFields = [
    ...(children > 0 ? [] : ['Preferred meal plan (BB/HB/FB/AI)']),
    'Transfer preference & MLE flight timing',
    'Positive resort availability confirmation (Available)',
    'Verified supplier contract rate within RATE_TTL_DAYS = 14',
  ];
  if (!rawEmail) missingFields.unshift('Guest email address');
  if (!dates) missingFields.unshift('Exact check-in & check-out dates');
  if (!villaType || villaType === 'Villa Category Pending') missingFields.unshift('Requested villa category');
  return {
    sourceGroup: 'MSRA Enquiries', resortName, resortCode, fullName, firstName,
    rawEmail, maskedEmail, rawPhone, maskedPhone, contactHash, country, villaType,
    checkIn, checkOut, nights, dateRangeShort, adults, children, infants,
    occupancyLabel, notes, contactSaveName, dedupeKey, missingFields,
  };
}


export function parseMsraEnquiryBatch(rawText: string, overrideCode?: string): ParsedMsraEnquiry[] {
  const normalized = rawText.trim();
  if (!normalized) return [];

  // Split if multiple "New rate enquiry from..." messages are pasted together
  const chunks = normalized
    .split(/(?=^new\s+(?:rate\s+)?enquiry\s+from\b)/gim)
    .map((c) => c.trim())
    .filter(Boolean);

  const results: ParsedMsraEnquiry[] = [];
  for (const chunk of chunks) {
    const parsed = parseSingleBlock(chunk, chunks.length === 1 ? overrideCode : undefined);
    if (parsed) results.push(parsed);
  }
  const compactResults = normalized.split(/\r?\n/).map(parseCompactBatchLine).filter((item): item is ParsedMsraEnquiry => Boolean(item));
  return [...results, ...compactResults];
}

export interface MsraFollowUpPrompt {
  step: 'Fact sheet & map' | 'Official villa details' | 'Villa confirmation' | 'Children ages';
  text: string;
}

function safeHttpsUrl(value?: string): string | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password ? url.toString() : null;
  } catch {
    return null;
  }
}

export function buildMsraFollowUpPrompts(
  enquiry: ParsedMsraEnquiry,
  links: { factSheetUrl?: string; mapUrl?: string; officialVillaUrl?: string } = {},
): MsraFollowUpPrompt[] {
  const factSheetUrl = safeHttpsUrl(links.factSheetUrl);
  const mapUrl = safeHttpsUrl(links.mapUrl);
  const officialVillaUrl = safeHttpsUrl(links.officialVillaUrl);
  const prompts: MsraFollowUpPrompt[] = [
    {
      step: 'Fact sheet & map',
      text: factSheetUrl && mapUrl
        ? `Thank you for considering ${enquiry.resortName}. Here is the resort fact sheet: ${factSheetUrl} and location map: ${mapUrl}.`
        : `Thank you for considering ${enquiry.resortName}. I’ll share the verified resort fact sheet and location map with you shortly.`,
    },
    {
      step: 'Official villa details',
      text: officialVillaUrl
        ? `Here are the official details for the ${enquiry.villaType}: ${officialVillaUrl}.`
        : `I’ll share the resort’s official ${enquiry.villaType} details page once I verify the correct villa link.`,
    },
    {
      step: 'Villa confirmation',
      text: `Would you like me to proceed with the ${enquiry.villaType} you requested, or would you prefer another villa category?`,
    },
  ];
  const childAgesProvided = /(?:children?|kids?)\s*(?:ages?|age)\s*[:=]?\s*\d+/i.test(enquiry.notes) || /\b\d+\s*(?:years?|yrs?)\b/i.test(enquiry.notes);
  if (enquiry.children > 0 && !childAgesProvided) {
    prompts.push({
      step: 'Children ages',
      text: `You mentioned ${enquiry.children} child${enquiry.children === 1 ? '' : 'ren'}. Could you please share each child’s age at the time of travel so we can verify the correct occupancy and pricing?`,
    });
  }
  return prompts.slice(0, 4);
}

/**
 * Generates a standard RFC-6350 vCard (.vcf) locally in the browser for direct import into
 * Apple Contacts / Google Contacts using the exact VELI_Cindy_06-18Feb_Sunset Ocean Villa_2 Adults
 * convention without ever persisting raw phone or email to Cloud SQL.
 */
export function buildContactVCard(enq: ParsedMsraEnquiry): string {
  const safeFn = enq.contactSaveName.replace(/[\r\n;]/g, ' ');
  const noteParts = [
    `Source: MSRA Enquiries (WhatsApp Group)`,
    `Resort: ${enq.resortName} (${enq.resortCode})`,
    `Stay: ${enq.checkIn} to ${enq.checkOut} (${enq.nights} nights)`,
    `Villa: ${enq.villaType}`,
    `Guests: ${enq.occupancyLabel}`,
    `Country: ${enq.country}`,
    enq.notes ? `Notes: ${enq.notes}` : '',
  ]
    .filter(Boolean)
    .join('\\n');

  const lines = [
    'BEGIN:VCARD',
    'VERSION:3.0',
    `FN:${safeFn}`,
    `N:${safeFn};;;;`,
    enq.rawPhone ? `TEL;TYPE=CELL,VOICE:${enq.rawPhone.trim()}` : '',
    enq.rawEmail ? `EMAIL;TYPE=INTERNET:${enq.rawEmail.trim()}` : '',
    `ORG:${enq.resortName}`,
    `NOTE:${noteParts}`,
    'END:VCARD',
  ].filter(Boolean);

  return lines.join('\r\n');
}
