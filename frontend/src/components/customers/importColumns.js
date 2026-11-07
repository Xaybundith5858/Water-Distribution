// Columns of the customer import file and how each cell becomes what the API takes.
// Headers are matched in any of the three languages, so a file made in Thai or English still reads.
import { i18n } from '@/i18n';

export const COLUMNS = [
  { key: 'name', required: true },
  { key: 'category' },
  { key: 'phone' },
  { key: 'district' },
  { key: 'village' },
  { key: 'address' },
  { key: 'delivery_seq', type: 'int' },
  { key: 'deposit_required', type: 'bool' },
  { key: 'opening_tanks', type: 'int' },
  { key: 'opening_deposit', type: 'int' },
  { key: 'bonus', type: 'percent' },
  { key: 'note' },
];

// API field named in an error -> the file column it came from
export const FIELD_COLUMN = { village_id: 'village', bonus_bp: 'bonus' };

const LOCALES = ['lo', 'th', 'en'];
const norm = (s) => String(s ?? '').replace(/\*/g, '').trim().toLowerCase().replace(/\s+/g, ' ');
const msg = (locale, path) => path.split('.').reduce((o, k) => (o ? o[k] : undefined), i18n.global.getLocaleMessage(locale));
const words = (path) => new Set(LOCALES.flatMap((l) => String(msg(l, path) || '').split(',')).map(norm).filter(Boolean));

// header text -> column key
export function headerIndex() {
  const map = new Map();
  for (const c of COLUMNS) {
    map.set(norm(c.key), c.key);
    for (const l of LOCALES) {
      const label = msg(l, `import.col.${c.key}`);
      if (label) map.set(norm(label), c.key);
    }
  }
  return map;
}

function text(v) {
  if (v === null || v === undefined) return null;
  const s = String(v).trim();
  return s === '' ? null : s;
}

// Whole numbers; anything else goes to the server as typed, so the row is reported, not guessed
function whole(v) {
  if (v === null || v === undefined || v === '') return null;
  if (typeof v === 'number') return v;
  const s = String(v).replace(/[\s,]/g, '');
  if (s === '') return null;
  return /^-?\d+$/.test(s) ? Number(s) : String(v).trim();
}

// 12, "12", "12%" -> 1200 basis points; a cell formatted as percent arrives as 0.12
function basisPoints(v) {
  if (v === null || v === undefined || v === '') return null;
  if (typeof v === 'number') return Math.round(v > 0 && v < 1 ? v * 10000 : v * 100);
  const s = String(v).replace('%', '').trim();
  if (s === '') return null;
  return /^\d+(\.\d+)?$/.test(s) ? Math.round(Number(s) * 100) : String(v).trim();
}

export function makeParser() {
  const yes = words('import.yesWords');
  const agent = words('import.agentWords');
  const retail = words('import.retailWords');
  const bool = (v) => (typeof v === 'boolean' ? v : v === 1 || yes.has(norm(v)));
  const category = (v) => {
    const k = norm(v);
    if (!k || retail.has(k)) return 'RETAIL';
    if (agent.has(k)) return 'AGENT';
    return String(v).trim();
  };
  return (cells, cols, line) => {
    const row = { line };
    cols.forEach((key, i) => {
      if (!key) return;
      const v = cells[i];
      const col = COLUMNS.find((c) => c.key === key);
      if (key === 'category') row.category = category(v);
      else if (key === 'bonus') row.bonus_bp = basisPoints(v);
      else if (col.type === 'int') row[key] = whole(v);
      else if (col.type === 'bool') row[key] = bool(v);
      else row[key] = text(v);
    });
    if (!row.category) row.category = 'RETAIL';
    return row;
  };
}
