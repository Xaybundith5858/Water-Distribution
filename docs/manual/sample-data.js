// Fills water_plant_test with one month of sample data for the manual's screenshots.
// Usage (from the repo root, with a test-mode backend serving that database, e.g. on port 3221):
//   node docs/manual/sample-data.js http://localhost:3221 --yes
// 1. Rebuilds water_plant_test from scratch (backend/test/reset-db.js refuses any other database).
// 2. Writes a random marker into water_plant_test and checks the server returns it, so the API calls
//    below can only land in the test database.
// 3. Records everything through the API, so balances, tanks and documents follow the real rules.
// The data is invented (names, numbers); it never touches the real database water_plant.
const path = require('path');
const crypto = require('crypto');
const { execFileSync } = require('child_process');

const root = path.resolve(__dirname, '..', '..');
const backend = path.join(root, 'backend');
const need = (m) => require(path.join(backend, 'node_modules', m));
need('dotenv').config({ path: path.join(backend, '.env.test'), quiet: true });
const mysql = need('mysql2/promise');

const BASE = process.argv[2];
if (!BASE || !/^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(BASE) || !process.argv.includes('--yes')) {
  console.error('Usage: node docs/manual/sample-data.js http://localhost:<port> --yes   (a test-mode backend)');
  process.exit(1);
}
if (process.env.DB_NAME !== 'water_plant_test') throw new Error('backend/.env.test must point at water_plant_test');

let token = null;
async function call(method, url, body, { ok = true } = {}) {
  const res = await fetch(BASE + '/api' + url, {
    method, headers: { 'Content-Type': 'application/json', ...(token && { Authorization: 'Bearer ' + token }) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = res.status === 204 ? null : await res.json();
  if (ok && res.status >= 400) throw new Error(`${method} ${url} → ${res.status} ${JSON.stringify(data)}\n${JSON.stringify(body)}`);
  return data;
}
const get = (u) => call('GET', u);
const post = (u, b) => call('POST', u, b);
const patch = (u, b) => call('PATCH', u, b);
const list = async (u) => (await get(u + (u.includes('?') ? '&' : '?') + 'limit=200')).data;

// Dates: one month back from today (+07:00)
const today = new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10);
const addDays = (d, n) => new Date(Date.parse(d + 'T00:00:00Z') + n * 86400e3).toISOString().slice(0, 10);
const dow = (d) => new Date(d + 'T00:00:00Z').getUTCDay(); // 0 Sun .. 6 Sat
const at = (d, hh = '15:00') => `${d}T${hh}:00+07:00`;
const monthStart = today.slice(0, 8) + '01';
const START = addDays(monthStart, -40); // about five weeks before this month, then this month up to today

// Small deterministic random so a rebuild gives the same pictures
let seed = 20261210;
const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
const pick = (a, b) => a + Math.floor(rnd() * (b - a + 1));

(async () => {
  console.log('1/4 rebuild water_plant_test');
  execFileSync(process.execPath, ['test/reset-db.js'], { cwd: backend, stdio: 'ignore', env: { ...process.env, NODE_ENV: 'test' } });

  const marker = 'SAMPLE-' + crypto.randomBytes(6).toString('hex');
  const conn = await mysql.createConnection({ host: process.env.DB_HOST, port: process.env.DB_PORT, user: process.env.DB_USER, password: process.env.DB_PASSWORD, database: 'water_plant_test' });
  await conn.query('UPDATE company_settings SET name = ? WHERE id = 1', [marker]);
  await conn.end();

  token = (await call('POST', '/auth/login', { username: process.env.ADMIN_USERNAME, password: process.env.ADMIN_PASSWORD })).token;
  const company = await get('/company');
  if (company.name !== marker) throw new Error('The server at ' + BASE + ' is not using water_plant_test: stopped before writing anything');

  console.log('2/4 setup');
  await patch('/settings/company', {
    name: 'ໂຮງງານນ້ຳດື່ມ ຈະເລີນຊັບ', phone: '020 5555 1234', address: 'ບ້ານດົງໂດກ, ເມືອງໄຊທານີ, ນະຄອນຫຼວງວຽງຈັນ',
    receipt_footer: 'ຂອບໃຈທີ່ອຸດໜູນ · ສັ່ງນ້ຳໂທ 020 5555 1234', wash_rate: 1000, debt_alert_days: 30, tank_deposit_amount: 50000,
  });
  const products = await list('/master/products');
  const P = Object.fromEntries(products.map((p) => [p.code, p]));
  await patch(`/master/products/${P.FILL20.id}`, { sale_price: 4000 });
  await patch(`/master/products/${P.W20.id}`, { sale_price: 13000 });
  await patch(`/master/products/${P.CAP.id}`, { min_stock: 500 });
  await patch(`/master/products/${P.CHEM.id}`, { min_stock: 5 });
  await patch(`/master/products/${P.TANK20.id}`, { min_stock: 50 });

  const positions = await list('/master/list-items?list_key=POSITION');
  const pos = (i) => positions[Math.min(i, positions.length - 1)]?.id;
  const emp = async (b) => post('/master/employees', b);
  const E = {
    tim: await emp({ nickname: 'ແມ່ຕິມ', full_name: 'ນາງ ຕິມ', phone: '020 2222 1111', position_id: pos(0), monthly_salary: 2500000 }),
    bob: await emp({ nickname: 'ປ໋ອບ', full_name: 'ທ້າວ ປ໋ອບ', phone: '020 2222 2222', position_id: pos(1), monthly_salary: 2000000, is_driver: true }),
    khiao: await emp({ nickname: 'ຂຽວ', full_name: 'ທ້າວ ຂຽວ', phone: '020 2222 3333', position_id: pos(1), monthly_salary: 1800000, is_driver: true }),
    noy: await emp({ nickname: 'ນ້ອຍ', phone: '020 3333 1111', position_id: pos(2), is_washer: true }),
    kaew: await emp({ nickname: 'ແກ້ວ', phone: '020 3333 2222', position_id: pos(2), is_washer: true }),
    kham: await emp({ nickname: 'ຄຳ', phone: '020 3333 3333', position_id: pos(2), is_washer: true }),
  };
  const washers = [E.noy, E.kaew, E.kham];

  const acc = async (b) => post('/master/money-accounts', b);
  const A = {
    tim: await acc({ name: 'ເງິນສົດ ແມ່ຕິມ', type: 'CASH', holder_employee_id: E.tim.id }),
    bob: await acc({ name: 'ເງິນສົດ ປ໋ອບ', type: 'CASH', holder_employee_id: E.bob.id }),
    khiao: await acc({ name: 'ເງິນສົດ ຂຽວ', type: 'CASH', holder_employee_id: E.khiao.id }),
    bcel: await acc({ name: 'BCEL ແມ່ຕິມ', type: 'BANK', holder_employee_id: E.tim.id, bank_name: 'BCEL', account_no: '010-12-00-0123456' }),
  };
  await post('/money/adjustments', { source: 'OPENING', money_account_id: A.tim.id, amount: 5000000, note: 'ເງິນທີ່ນັບໄດ້ມື້ເລີ່ມໃຊ້' });
  await post('/money/adjustments', { source: 'OPENING', money_account_id: A.bob.id, amount: 800000, note: 'ເງິນທີ່ນັບໄດ້ມື້ເລີ່ມໃຊ້' });
  await post('/money/adjustments', { source: 'OPENING', money_account_id: A.khiao.id, amount: 300000, note: 'ເງິນທີ່ນັບໄດ້ມື້ເລີ່ມໃຊ້' });
  await post('/money/adjustments', { source: 'OPENING', money_account_id: A.bcel.id, amount: 12500000, note: 'ຍອດໃນບັນຊີ BCEL' });

  const truck = await post('/master/vehicles', { plate_no: 'ກຂ 1234', name: 'ລົດກະບະ' });
  await post('/master/vehicles', { plate_no: 'ກງ 5678', name: 'ລົດສາມລໍ້' });
  const capShop = await post('/master/suppliers', { name: 'ຮ້ານຝາ ສີສະຫວາດ', phone: '021 444 555' });
  await post('/master/suppliers', { name: 'ຮ້ານນ້ຳຢາ ໂພນໄຊ', phone: '021 666 777' });

  // Places: province > district > villages
  const area = async (level, name, parent_id) => {
    const found = (await list(`/master/areas?level=${level}&q=${encodeURIComponent(name)}`)).find((x) => x.name === name && (x.parent_id || null) === (parent_id || null));
    return found || post('/master/areas', { level, name, parent_id });
  };
  const prov = await area('PROVINCE', 'ນະຄອນຫຼວງວຽງຈັນ');
  const dist = await area('DISTRICT', 'ໄຊທານີ', prov.id);
  const V = {};
  for (const n of ['ດົງໂດກ', 'ໂພນທອງ', 'ນາແຊ', 'ຄຳຮຸ່ງ']) V[n] = await area('VILLAGE', n, dist.id);

  // Agents: own logo tanks, 12% bonus, own price
  const agent = async (name, phone, village) => post('/master/customers', { name, category: 'AGENT', phone, village_id: V[village].id, bonus_bp: 1200 });
  const G = {
    kong: await agent('ອ້າຍກອງ', '020 5511 0001', 'ດົງໂດກ'),
    lat: await agent('ອ້າຍລັດ', '020 5511 0002', 'ໂພນທອງ'),
    pany: await agent('ທ້າວ ປານີ', '020 5511 0003', 'ນາແຊ'),
  };
  for (const [c, price] of [[G.kong, 3500], [G.lat, 3500], [G.pany, 3800]]) {
    await post(`/customers/${c.id}/prices`, { product_id: P.FILL20.id, price, effective_from: addDays(START, -30) });
  }
  // Retail customers on the delivery route; opening tanks they already hold
  const RETAIL = [
    ['ຮ້ານກາເຟ ດາວ', 'ດົງໂດກ', 3, false], ['ເຮືອນ ນາງ ແສງ', 'ດົງໂດກ', 2, false], ['ຫໍພັກ ສີລາ', 'ດົງໂດກ', 4, true],
    ['ຮ້ານອາຫານ ນ້ອຍ', 'ໂພນທອງ', 3, false], ['ເຮືອນ ທ້າວ ບຸນມີ', 'ໂພນທອງ', 1, false], ['ຫ້ອງເຊົ່າ ພູວົງ', 'ໂພນທອງ', 2, true],
    ['ຮ້ານຕັດຜົມ ຈັນ', 'ນາແຊ', 1, false], ['ເຮືອນ ນາງ ມາລີ', 'ນາແຊ', 2, false], ['ໂຮງຮຽນ ອະນຸບານ ນາແຊ', 'ນາແຊ', 6, false],
    ['ເຮືອນ ທ້າວ ສົມພອນ', 'ຄຳຮຸ່ງ', 2, false], ['ຮ້ານຄ້າ ແກ້ວມະນີ', 'ຄຳຮຸ່ງ', 3, false], ['ຫ້ອງການບ້ານ ຄຳຮຸ່ງ', 'ຄຳຮຸ່ງ', 2, false],
  ];
  const R = [];
  let seq = {};
  for (const [name, village, tanks, deposit] of RETAIL) {
    seq[village] = (seq[village] || 0) + 1;
    R.push(await post('/master/customers', {
      name, category: 'RETAIL', phone: `020 77${String(R.length).padStart(2, '0')} ${pick(1000, 9999)}`, village_id: V[village].id,
      delivery_seq: seq[village], deposit_required: deposit, opening_tanks: tanks, opening_note: 'ຕຸກທີ່ຖືຢູ່ກ່ອນໃຊ້ລະບົບ',
    }));
  }
  await post(`/customers/${R[2].id}/prices`, { product_id: P.W20.id, price: 12000, effective_from: addDays(START, -30) });
  const walkIn = (await list('/master/customers?q=C0000'))[0];
  const held = RETAIL.reduce((s, r) => s + r[2], 0);

  // Opening stock: TANK20 = every plant tank (at the plant + at customers)
  await post('/stock/adjustments', { mode: 'OPENING', product_id: P.CAP.id, qty: 3000, date: addDays(START, -1), note: 'ນັບມື້ເລີ່ມໃຊ້' });
  await post('/stock/adjustments', { mode: 'OPENING', product_id: P.CHEM.id, qty: 12, date: addDays(START, -1), note: 'ນັບມື້ເລີ່ມໃຊ້' });
  await post('/stock/adjustments', { mode: 'OPENING', product_id: P.TANK20.id, qty: 260 + held, date: addDays(START, -1), note: `ໃນໂຮງງານ 260 + ລູກຄ້າຖື ${held}` });
  await post('/sales/opening', { customer_id: G.lat.id, sale_date: addDays(START, -1), amount: 850000, note: 'ຍອດຄ້າງຕາມປຶ້ມ' });
  await post('/sales/opening', { customer_id: R[8].id, sale_date: addDays(START, -1), amount: 156000, note: 'ຍອດຄ້າງຕາມປຶ້ມ' });
  await post('/bonus-periods/manual', { customer_id: G.kong.id, period: START.slice(0, 7), entitled_qty: 180, base_qty: 1500, note: 'ຕາມປຶ້ມເດືອນກ່ອນ' });
  await post('/bonus-periods/manual', { customer_id: G.lat.id, period: START.slice(0, 7), entitled_qty: 130, base_qty: 1080, note: 'ຕາມປຶ້ມເດືອນກ່ອນ' });

  // Users for the screenshots of other roles (password from .env.test, never printed)
  const roles = await get('/roles');
  const roleId = (code) => (roles.data || roles).find((r) => r.code === code).id;
  await post('/users', { username: 'tim', password: process.env.ADMIN_PASSWORD, role_id: roleId('OFFICE'), employee_id: E.tim.id });
  await post('/users', { username: 'bob', password: process.env.ADMIN_PASSWORD, role_id: roleId('STAFF'), employee_id: E.bob.id });

  console.log('3/4 days', START, '→', today);
  const tankStock = (d) => get(`/tank-stock?date=${d}`);
  let counted = false;
  const sell = (d, c, items, extra = {}) => post('/sales', { sale_date: d, shift: extra.shift || 'MORNING', channel: c.category === 'AGENT' ? 'AGENT' : (extra.channel || 'VILLAGE'), customer_id: c.id, items, ...extra.body });
  const pay = (d, c, body) => post('/payments', { customer_id: c.id, paid_at: at(d, '17:30'), ...body });

  for (let d = START; d <= today; d = addDays(d, 1)) {
    const wd = dow(d);
    const weekend = wd === 0 || wd === 6;
    // The go-live count of full tanks: first day of this month, before anything else that day
    if (d === monthStart && !counted) {
      const ts = await tankStock(d);
      await post('/tank-stock/count', { counted: Math.min(80, ts.at_plant), note: 'ນັບຕຸກເຕັມມື້ເລີ່ມນັບ' });
      counted = true;
    }
    // Agents bring their tanks in the morning and take them back washed
    const pickups = weekend ? [[G.kong, pick(90, 130)]] : [[G.kong, pick(100, 140)], [G.lat, pick(80, 120)], ...(wd % 2 ? [[G.pany, pick(50, 70)]] : [])];
    for (const [c, q] of pickups) await post('/tank-intakes', { intake_date: d, customer_id: c.id, qty: q });

    // Wash: agent tanks + plant tanks, per person on even days, together on odd days
    const ts = await tankStock(d);
    const empties = Math.max(0, ts.empty_at_plant);
    const plantQty = Math.min(empties, Math.max(pick(5, 10), (weekend ? 70 : 55) - (ts.full.qty || 0)));
    const owners = [...pickups.map(([c, q]) => [c.id, q]), ...(plantQty ? [[null, plantQty]] : [])];
    const capsNeed = owners.reduce((s, o) => s + o[1], 0);
    const capNow = (await get('/stock')).data.find((x) => x.code === 'CAP');
    if ((capNow?.stock_qty ?? 0) < capsNeed + 300) {
      const mat = (await list('/master/expense-categories?q=MATERIAL'))[0];
      await post('/purchases', { purchased_at: d, supplier_id: capShop.id, category_id: mat.id, money_account_id: A.bcel.id, items: [{ product_id: P.CAP.id, qty: 3000, unit_cost: 350 }], note: 'ຊື້ຝາ' });
    }
    const perPerson = Number(d.slice(8)) % 2 === 0;
    let lines;
    if (perPerson) {
      lines = [];
      owners.forEach(([cid, q]) => {
        const base = Math.floor(q / 3);
        washers.forEach((w, i) => lines.push({ employee_id: w.id, customer_id: cid, qty: base + (i < q - base * 3 ? 1 : 0) }));
      });
      lines = lines.filter((l) => l.qty > 0);
      await post('/production/batches', { batch_date: d, shift: 'MORNING', caps_used: owners.reduce((s, o) => s + o[1], 0), lines });
    } else {
      lines = owners.map(([cid, q]) => ({ customer_id: cid, qty: q }));
      await post('/production/batches', { batch_date: d, shift: 'MORNING', caps_used: owners.reduce((s, o) => s + o[1], 0), worker_ids: washers.map((w) => w.id), lines });
    }

    // Agent bills (bonus tanks taken first on the first bill of the month)
    for (const [c, q] of pickups) await sell(d, c, [{ product_id: P.FILL20.id, qty: q }], { shift: Number(d.slice(8)) % 3 ? 'MORNING' : 'EVENING' });

    // Weekday sales at the plant
    if (!weekend) {
      const n = pick(1, 3);
      for (let i = 0; i < n; i += 1) {
        const c = i === 0 ? walkIn : R[pick(0, R.length - 1)];
        const qty = pick(1, 3);
        const q = await post('/sales/quote', { sale_date: d, shift: 'MORNING', channel: 'VILLAGE', customer_id: c.id, items: [{ product_id: P.W20.id, qty }] });
        const cash = i === 0 || rnd() < 0.6;
        await sell(d, c, [{ product_id: P.W20.id, qty }], { body: cash ? { payment: { method: 'CASH', money_account_id: A.tim.id, amount: q.totals.grand_total, paid_at: at(d, '10:00') } } : {} });
      }
    }

    // Weekend delivery runs (and one open run today)
    if (weekend || d === today) {
      const villages = wd === 6 ? ['ດົງໂດກ', 'ໂພນທອງ'] : wd === 0 ? ['ນາແຊ', 'ຄຳຮຸ່ງ'] : ['ດົງໂດກ', 'ນາແຊ'];
      const route = await get(`/delivery/route-customers?${villages.map((n) => 'village_ids=' + V[n].id).join('&')}&date=${d}`);
      const custs = (route.data || route).filter((c) => !c.on_run);
      const carry = (await get('/delivery/carryover')).data || [];
      const st = await tankStock(d);
      const load = Math.min(counted ? st.full.qty : 60, 40);
      if (load > 0 && custs.length) {
        const driver = wd === 0 ? E.khiao : E.bob;
        const run = await post('/delivery/runs', { run_date: d, shift: 'MORNING', vehicle_id: truck.id, driver_id: driver.id, qty_loaded: load, carry_ids: carry.map((s) => s.id), customer_ids: custs.map((c) => c.id) });
        const full = await get(`/delivery/runs/${run.id}`);
        const stops = full.stops.filter((s) => s.status === 'PENDING');
        const isToday = d === today;
        const doCount = isToday ? Math.min(3, stops.length) : stops.length;
        let left = load;
        for (let i = 0; i < doCount; i += 1) {
          const s = stops[i];
          if (!isToday && i === 2) { await post(`/delivery/runs/${run.id}/stops/${s.id}/skip`, { reason: 'ບໍ່ຢູ່ເຮືອນ' }); continue; }
          const qty = Math.min(left, s.customer?.category === 'RETAIL' && /ໂຮງຮຽນ/.test(s.customer?.name || '') ? 6 : pick(1, 3));
          if (qty <= 0) break;
          const cash = rnd() < 0.7;
          await post(`/delivery/runs/${run.id}/stops/${s.id}/deliver`, {
            items: [{ product_id: P.W20.id, qty }],
            ...(cash && isToday && { payment: { method: 'CASH', money_account_id: driver.id === E.bob.id ? A.bob.id : A.khiao.id } }),
          });
          left -= qty;
          if (cash && !isToday) {
            const sale = (await list(`/sales?customer_id=${s.customer_id}&date_from=${d}&date_to=${d}`)).find((x) => x.balance_due > 0);
            if (sale) await pay(d, { id: s.customer_id }, { amount: sale.balance_due, method: 'CASH', money_account_id: driver.id === E.bob.id ? A.bob.id : A.khiao.id });
          }
        }
        if (!isToday) await post(`/delivery/runs/${run.id}/close`, { qty_returned_full: left });
      }
    }

    // Agents pay in instalments, counted in tanks or in money
    if (wd === 2 || wd === 5) {
      const owed = (c) => get(`/master/customers/${c.id}`).then((x) => x.balance_due);
      const kongTanks = Math.floor((await owed(G.kong)) * 0.85 / 3500);
      if (kongTanks > 0) await pay(d, G.kong, { tank_count: kongTanks, method: 'CASH', money_account_id: A.tim.id });
      const latDue = await owed(G.lat);
      if (latDue > 0) await pay(d, G.lat, { amount: Math.round(latDue * 0.7 / 1000) * 1000, method: 'TRANSFER', money_account_id: A.bcel.id, transfer_ref: 'BCEL' + d.replace(/-/g, '') });
    }
    if (wd === 1 && (await get(`/master/customers/${G.pany.id}`)).balance_due > 0) {
      await pay(d, G.pany, { amount: (await get(`/master/customers/${G.pany.id}`)).balance_due, method: 'TRANSFER', money_account_id: A.bcel.id, transfer_ref: 'QR' + d.replace(/-/g, '') });
    }

    // Money moves and expenses
    if (wd === 1) await post('/expenses', { expense_date: d, category_id: (await list('/master/expense-categories?q=FUEL'))[0].id, amount: pick(30, 45) * 10000, money_account_id: A.tim.id, description: 'ນ້ຳມັນລົດ ກຂ 1234' });
    if (weekend && d !== today) {
      const ac = wd === 0 ? A.khiao : A.bob;
      const bal = (await get('/money/summary')).accounts?.find?.((a) => a.id === ac.id)?.balance;
      if (bal > 200000) await post('/money/transfers', { from_account_id: ac.id, to_account_id: A.tim.id, amount: Math.floor((bal - 100000) / 10000) * 10000, note: 'ສົ່ງເງິນສົ່ງນ້ຳ' });
    }
    if (d === addDays(START, 6)) {
      const mat = (await list('/master/expense-categories?q=MATERIAL'))[0];
      await post('/purchases', { purchased_at: d, supplier_id: capShop.id, category_id: mat.id, money_account_id: A.bcel.id, items: [{ product_id: P.CAP.id, qty: 2000, unit_cost: 350 }, { product_id: P.CHEM.id, qty: 4, unit_cost: 85000 }], note: 'ຊື້ຝາ ແລະ ນ້ຳຢາ' });
    }
    if (d === addDays(monthStart, -12)) {
      const ut = (await list('/master/expense-categories?q=UTILITY'))[0];
      await post('/expenses', { expense_date: d, category_id: ut.id, amount: 1850000, money_account_id: A.bcel.id, description: 'ຄ່າໄຟຟ້າ ເດືອນກ່ອນ' });
    }
    if (d === addDays(monthStart, 2)) {
      await post('/payroll/advances', { employee_id: E.bob.id, advanced_at: d, amount: 500000, money_account_id: A.tim.id, note: 'ເບີກກ່ອນ' });
    }
    // Last month's salaries paid on the 3rd; washers paid as they go every Saturday
    if (d === addDays(monthStart, 2)) {
      const period = addDays(monthStart, -1).slice(0, 7);
      for (const e of [E.tim, E.khiao]) await post('/payroll/pay', { employee_id: e.id, period, money_account_id: A.bcel.id, paid_on: d });
    }
    if (wd === 6 && d !== today) {
      const unpaid = await get(`/wash-pay/unpaid?up_to=${addDays(d, -1)}`);
      for (const r of unpaid.people) {
        if (r.pay_amount > 0) await post('/wash-pay', { employee_id: r.employee_id, money_account_id: A.tim.id, paid_on: d, up_to: addDays(d, -1), expected_amount: r.pay_amount });
      }
    }
    // Evening cash count, now and then
    if (wd === 5) {
      const bal = (await get('/money/summary')).accounts?.find?.((a) => a.id === A.tim.id)?.balance;
      if (bal != null) await post('/money/cash-counts', { money_account_id: A.tim.id, counted_amount: bal - (rnd() < 0.5 ? 0 : 10000), note: 'ນັບເງິນຕອນແລງ' });
    }
    process.stdout.write(d.slice(5) + ' ');
  }
  // A drop-off today still waiting to wash, for the agent cards
  await post('/tank-intakes', { intake_date: today, customer_id: G.pany.id, qty: 40, note: 'ເອົາມາຝາກຕອນແລງ' });

  console.log('\n4/4 check');
  const ts = await tankStock(today);
  console.log('full', ts.full.qty, 'empty at plant', ts.empty_at_plant, 'agents', ts.agents.map((a) => `${a.name}:${a.stored}/${a.ready}`).join(' '));
  console.log('done: sample data in water_plant_test');
})().catch((e) => { console.error(e.message); process.exit(1); });
