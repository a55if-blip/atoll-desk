/** Convert a USD amount to integer cents, allowing only IEEE-754 representation noise. */
export function toCents(amount: number): number | null {
  if (!Number.isFinite(amount)) return null;
  const scaled = amount * 100;
  const cents = Math.round(scaled);
  if (!Number.isSafeInteger(cents) || Math.abs(scaled - cents) > 1e-7) return null;
  return cents;
}

export function centsToUsd(cents: number): number {
  if (!Number.isSafeInteger(cents)) throw new RangeError('USD cents must be a safe integer.');
  return cents / 100;
}

/** Preserve the existing finance repository's cent-rounding rule for calculated values.
 * Ledger inputs are not rounded: validateJournalLines uses toCents and exact integer equality.
 */
export function roundUsd(amount: number): number {
  if (!Number.isFinite(amount)) throw new RangeError('USD amount must be finite.');
  return centsToUsd(Math.round((amount + Number.EPSILON) * 100));
}

export function sumCents(...amounts: number[]): number {
  let total = 0n;
  for (const amount of amounts) {
    if (!Number.isSafeInteger(amount)) throw new RangeError('USD cents must be safe integers.');
    total += BigInt(amount);
  }
  const result = Number(total);
  if (!Number.isSafeInteger(result)) throw new RangeError('USD total exceeds the supported range.');
  return result;
}

export function multiplyCents(amountCents: number, multiplier: number): number {
  if (!Number.isSafeInteger(amountCents) || !Number.isSafeInteger(multiplier)) {
    throw new RangeError('USD-cent multiplication requires safe integers.');
  }
  const result = Number(BigInt(amountCents) * BigInt(multiplier));
  if (!Number.isSafeInteger(result)) throw new RangeError('USD product exceeds the supported range.');
  return result;
}

/** Apply a decimal rate to integer cents, rounding half away from zero with BigInt arithmetic. */
export function applyRateCents(amountCents: number, rate: number): number {
  if (!Number.isSafeInteger(amountCents) || !Number.isFinite(rate) || rate < 0) {
    throw new RangeError('A valid non-negative rate and safe USD-cent amount are required.');
  }
  const basisPoints = Math.round(rate * 10_000);
  if (Math.abs(rate * 10_000 - basisPoints) > 1e-7) {
    throw new RangeError('Rate precision exceeds four decimal places.');
  }
  const product = BigInt(amountCents) * BigInt(basisPoints);
  const rounded = (product + 5_000n) / 10_000n;
  const result = Number(rounded);
  if (!Number.isSafeInteger(result)) throw new RangeError('Rated USD amount exceeds the supported range.');
  return result;
}
