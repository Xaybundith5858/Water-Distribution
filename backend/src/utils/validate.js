// Small request validators. Each throws AppError 400 with the field name; nothing is coerced silently.
const AppError = require('./AppError');

const fail = (field, msg) => {
  throw AppError.badRequest(`${field}: ${msg}`, { field });
};
const missing = (v) => v === undefined || v === null || v === '';
// Today in Vientiane (YYYY-MM-DD): a record of something that happened cannot be dated after it (owner 2026-12-13)
const todayVientiane = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Vientiane' }).format(new Date());
const notLater = (day, field) => {
  if (day > todayVientiane()) throw AppError.badRequest(`${field}: later than today`, { field, code: 'FUTURE_DATE' });
};

// When something dated that day happened: now for today, noon for an earlier day (only the day is known)
const momentOf = (day) => (day === todayVientiane() ? new Date() : new Date(`${day}T12:00:00+07:00`));

function str(value, field, { optional = false, max = 255, min = 1 } = {}) {
  if (missing(value)) return optional ? null : fail(field, 'required');
  if (typeof value !== 'string') fail(field, 'must be text');
  const s = value.trim();
  if (s.length < min) return optional ? null : fail(field, 'required');
  if (s.length > max) fail(field, `max ${max} characters`);
  return s;
}

function int(value, field, { optional = false, min = Number.MIN_SAFE_INTEGER, max = Number.MAX_SAFE_INTEGER } = {}) {
  if (missing(value)) return optional ? null : fail(field, 'required');
  // Strings must be plain digits: Number('1e3') or Number('0x10') would turn a typo into 1000 or 16
  if (typeof value === 'string' && !/^-?\d+$/.test(value.trim())) fail(field, 'must be a whole number');
  const n = typeof value === 'string' ? Number(value.trim()) : value;
  if (!Number.isSafeInteger(n)) fail(field, 'must be a whole number');
  if (n < min) fail(field, `must be at least ${min}`);
  if (n > max) fail(field, `must be at most ${max}`);
  return n;
}

const id = (value, field, opts = {}) => int(value, field, { ...opts, min: 1 });
const lak = (value, field, opts = {}) => int(value, field, { min: 0, ...opts });

function oneOf(value, field, allowed, { optional = false } = {}) {
  if (missing(value)) return optional ? null : fail(field, 'required');
  if (!allowed.includes(value)) fail(field, `must be one of ${allowed.join(', ')}`);
  return value;
}

function bool(value, field, { optional = false } = {}) {
  if (missing(value)) return optional ? null : fail(field, 'required');
  if (typeof value !== 'boolean') fail(field, 'must be true or false');
  return value;
}

function date(value, field, { optional = false, notFuture = false } = {}) {
  if (missing(value)) return optional ? null : fail(field, 'required');
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) fail(field, 'must be YYYY-MM-DD');
  const d = new Date(`${value}T00:00:00Z`);
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== value) fail(field, 'is not a real date');
  if (notFuture) notLater(value, field);
  return value;
}

function period(value, field, { optional = false } = {}) {
  if (missing(value)) return optional ? null : fail(field, 'required');
  if (typeof value !== 'string' || !/^\d{4}-(0[1-9]|1[0-2])$/.test(value)) fail(field, 'must be YYYY-MM');
  return value;
}

// Date-time from the client; without a zone it is read as Vientiane time
function datetime(value, field, { optional = false, notFuture = false } = {}) {
  if (missing(value)) return optional ? null : fail(field, 'required');
  if (typeof value !== 'string') fail(field, 'must be a date-time');
  const withZone = /[zZ]|[+-]\d{2}:?\d{2}$/.test(value) ? value : `${value}+07:00`;
  const d = new Date(withZone);
  if (Number.isNaN(d.getTime())) fail(field, 'is not a valid date-time');
  if (notFuture) notLater(new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Vientiane' }).format(d), field);
  return d;
}

function decimal(value, field, { optional = false } = {}) {
  if (missing(value)) return optional ? null : fail(field, 'required');
  const s = String(value);
  if (!/^-?\d{1,12}(\.\d{1,7})?$/.test(s)) fail(field, 'must be a number');
  return s;
}

function arr(value, field, { min = 1, max = 100 } = {}) {
  if (!Array.isArray(value)) fail(field, 'must be a list');
  if (value.length < min) fail(field, `needs at least ${min} item(s)`);
  if (value.length > max) fail(field, `max ${max} items`);
  return value;
}

module.exports = { str, int, id, lak, oneOf, bool, date, period, datetime, decimal, arr, missing, momentOf };
