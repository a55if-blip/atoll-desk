import { getCountries, parsePhoneNumberFromString } from 'libphonenumber-js';

/**
 * Conservative contact matching helpers. Never infer a country calling code:
 * only explicit international (+country-code) phone values are comparable.
 */
export function normalizeEmailForMatch(value: string | null | undefined): string | null {
  const normalized = (value || '').trim().toLowerCase();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized) ? normalized : null;
}

export function normalizePhoneForMatch(value: string | null | undefined): string | null {
  const raw = (value || '').trim();
  if (!raw.startsWith('+')) return null;
  const digits = raw.slice(1).replace(/[\s().-]/g, '');
  return /^[1-9]\d{7,14}$/.test(digits) ? digits : null;
}


const COUNTRY_ALIASES: Record<string, string> = {
  uk: 'GB', 'u.k.': 'GB', 'great britain': 'GB', 'united kingdom': 'GB',
  uae: 'AE', 'u.a.e.': 'AE', 'united arab emirates': 'AE',
  usa: 'US', us: 'US', 'u.s.a.': 'US', 'united states of america': 'US',
  russia: 'RU', 'south korea': 'KR', 'north korea': 'KP',
  vietnam: 'VN', laos: 'LA', bolivia: 'BO', tanzania: 'TZ',
  'ivory coast': 'CI', 'czech republic': 'CZ', iran: 'IR', syria: 'SY',
  moldova: 'MD', palestine: 'PS', macau: 'MO', taiwan: 'TW',
};

const countryNames = new Intl.DisplayNames(['en'], { type: 'region' });
const COUNTRY_NAME_TO_ISO = new Map<string, string>();
for (const iso of getCountries()) {
  const name = countryNames.of(iso);
  if (name) COUNTRY_NAME_TO_ISO.set(name.toLowerCase(), iso);
}

function countryIso(value: string): string | null {
  const normalized = value.trim().toLowerCase();
  return COUNTRY_ALIASES[normalized] || COUNTRY_NAME_TO_ISO.get(normalized) || null;
}

/** Returns true only when a valid E.164 number belongs to the stated country. */
export function isPhoneCountryConsistent(phoneValue: string | null | undefined, countryValue: string | null | undefined): boolean {
  const phone = (phoneValue || '').trim();
  const country = countryIso(countryValue || '');
  if (!country || !normalizePhoneForMatch(phone)) return false;
  const parsed = parsePhoneNumberFromString(phone);
  return Boolean(parsed && parsed.isValid() && parsed.country === country);
}

export function isDuplicateContact(
  candidate: { email?: string | null; phone?: string | null },
  existing: Array<{ email?: string | null; phone?: string | null }>,
): boolean {
  const email = normalizeEmailForMatch(candidate.email);
  const phone = normalizePhoneForMatch(candidate.phone);
  if (!email && !phone) return false;
  return existing.some((record) => {
    const emailMatch = !!email && normalizeEmailForMatch(record.email) === email;
    const phoneMatch = !!phone && normalizePhoneForMatch(record.phone) === phone;
    return emailMatch || phoneMatch;
  });
}
