import { getCurrentScope, onScopeDispose, ref } from 'vue';
import { api, setWriteHandler } from '@/api/http';

// Active reference lists for selects (staff, accounts, customers...). One shared list per entity:
// every select that uses it sees the same rows, so a change saved anywhere shows everywhere at once.
const entries = {};

// Every page: the API gives at most 200 rows a call, and a select must offer all of them
// (a 201st customer must still be selectable at a sale)
async function fetchAll(entity, extra = '') {
  const out = [];
  for (let page = 1; ; page += 1) {
    const res = await api(`/master/${entity}?limit=200&page=${page}${extra}`);
    out.push(...res.data);
    if (res.data.length < 200 || out.length >= (res.total ?? 0)) return out;
  }
}

function entry(entity, extra) {
  const key = `${entity}${extra}`;
  if (!entries[key]) entries[key] = { entity, extra, items: ref([]), loading: ref(false), error: ref(null), users: 0, stale: true, seq: 0 };
  return entries[key];
}

async function load(e) {
  const mine = ++e.seq;
  e.stale = false;
  e.loading.value = true;
  e.error.value = null;
  try {
    const rows = await fetchAll(e.entity, e.extra);
    if (mine === e.seq) e.items.value = rows;
  } catch (err) {
    if (mine === e.seq) {
      e.error.value = err;
      e.stale = true;
    }
  } finally {
    if (mine === e.seq) e.loading.value = false;
  }
}

export function useLookup(entity, extra = '') {
  const e = entry(entity, extra);
  e.users += 1;
  if (getCurrentScope()) onScopeDispose(() => { e.users -= 1; });
  if (e.stale) load(e);
  return { items: e.items, loading: e.loading, error: e.error, refresh: () => load(e) };
}

// These lists changed: the ones on screen reload now, the others on their next use.
// No argument = all of them.
export function refreshLookups(entities) {
  for (const e of Object.values(entries)) {
    if (entities && !entities.includes(e.entity)) continue;
    e.stale = true;
    if (e.users > 0) load(e);
  }
}

// Logout: forget every row (the next user may see less)
export function clearLookups() {
  for (const e of Object.values(entries)) {
    e.seq += 1;
    e.items.value = [];
    e.loading.value = false;
    e.stale = true;
    if (e.users > 0) load(e);
  }
}

// Which lists a successful save may have changed. Account balances move with almost every document
// (they drive the "not enough money" warnings), so any save refreshes them; the list is short.
function changedBy(path) {
  if (path.startsWith('/auth') || path.startsWith('/sales/quote')) return [];
  const out = ['money-accounts'];
  const master = path.match(/^\/master\/([a-z-]+)/);
  if (master) out.push(master[1]);
  if (path.startsWith('/customers')) out.push('customers');
  if (/^\/(stock|purchases|production)\b/.test(path)) out.push('products');
  return out;
}
setWriteHandler((path) => {
  const list = changedBy(path);
  if (list.length) refreshLookups(list);
});
