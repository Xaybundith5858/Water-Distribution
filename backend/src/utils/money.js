// LAK has no decimals: every amount is a safe integer, never a float.
const AppError = require('./AppError');

function toLak(value, field = 'amount') {
  const n = typeof value === 'string' && value.trim() !== '' ? Number(value) : value;
  if (!Number.isSafeInteger(n)) throw AppError.badRequest(`${field} must be a whole number of kip`);
  return n;
}

// Free tanks for next month = base × rate, rate in basis points (1200 = 12%).
// Rounds half up (749.88 -> 750). Pending owner confirmation, question B1 in docs/REQUIREMENTS.md.
function bonusEntitlement(baseQty, bonusBp) {
  if (!Number.isSafeInteger(baseQty) || baseQty < 0) throw new Error('baseQty must be a non-negative integer');
  if (!Number.isSafeInteger(bonusBp) || bonusBp < 0 || bonusBp > 10000) throw new Error('bonusBp must be 0..10000');
  return Math.floor((baseQty * bonusBp + 5000) / 10000);
}

// Split a wage evenly; the remainder goes to the first workers one kip at a time
// so the parts always add up to the total (question B5).
function splitEvenly(total, count) {
  if (!Number.isSafeInteger(total) || total < 0) throw new Error('total must be a non-negative integer');
  if (!Number.isSafeInteger(count) || count < 1) throw new Error('count must be at least 1');
  const base = Math.floor(total / count);
  const remainder = total - base * count;
  return Array.from({ length: count }, (_, i) => base + (i < remainder ? 1 : 0));
}

module.exports = { toLak, bonusEntitlement, splitEvenly };
