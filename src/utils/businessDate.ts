/** Maldives business calendar helpers. Keep commercial expiry and finance dates
 * independent of the Cloud Run host's UTC clock. */
const BUSINESS_TIME_ZONE = 'Indian/Maldives';

function partsFor(date: Date): Record<string, string> {
  return Object.fromEntries(
    new Intl.DateTimeFormat('en-CA', {
      timeZone: BUSINESS_TIME_ZONE,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23',
    }).formatToParts(date).map((part) => [part.type, part.value])
  );
}

export function getMaldivesTodayIsoDate(date = new Date()): string {
  const p = partsFor(date);
  return `${p.year}-${p.month}-${p.day}`;
}

export function getMaldivesTimestamp(date = new Date()): string {
  const p = partsFor(date);
  return `${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute}:${p.second} MVT`;
}
