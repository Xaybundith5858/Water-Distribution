// Shares of the investors' split, worked out the same way as the server (profitSplitService.js): whole thousands,
// rounded down. The server compares its own figures with the ones shown before any money moves.
export const UNIT = 1000;
export const shareOf = (amount, bp) => Math.floor((amount * bp) / 10000 / UNIT) * UNIT;
export const percent = (bp) => `${bp / 100}%`;
// "33.33" -> 3333; null when it is not a percentage with up to two decimals
export function toBp(text) {
  const m = /^(\d{1,3})(?:[.,](\d{1,2}))?$/.exec(String(text ?? '').trim());
  if (!m) return null;
  const bp = Number(m[1]) * 100 + Number((m[2] || '').padEnd(2, '0'));
  return bp >= 1 && bp <= 10000 ? bp : null;
}
