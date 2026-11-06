// Phase 7 audit: bad input, double clicks, parallel requests, skipped states and roles without rights.
// Runs in March 2025 so no other test file shares its bills.
const { request, app, models, sequelize, loginAs, userWithRole, api } = require('./helpers');
const { test, before, after, describe } = require('node:test');
const assert = require('node:assert/strict');

after(() => sequelize.close());

describe('audit', () => {
  let admin;
  let staff;
  let office;
  let agent;
  let fill;
  let cash;
  const DAY = '2025-03-10';
  const sale = (who, body) => who.post('/sales', { sale_date: DAY, shift: 'MORNING', channel: 'AGENT', customer_id: agent.id, ...body });
  const reload = async (model, id) => (await model.findByPk(id)).get({ plain: true });

  before(async () => {
    admin = api(await loginAs());
    staff = api(await userWithRole('a_staff', 'STAFF'));
    office = api(await userWithRole('a_office', 'OFFICE'));
    agent = (await admin.post('/master/customers', { name: 'ສາຂາ (audit)', category: 'AGENT', bonus_bp: 1200 })).body;
    fill = await models.Product.findOne({ where: { code: 'FILL20' } });
    await admin.post(`/customers/${agent.id}/prices`, { product_id: fill.id, price: 3500, effective_from: '2025-01-01' });
    cash = (await admin.post('/master/money-accounts', { name: 'ເງິນສົດ (audit)', type: 'CASH' })).body;
  });

  test('bad numbers are refused before anything is written', async () => {
    const before = await models.Sale.count();
    const bad = [
      { items: [{ product_id: fill.id, qty: -5 }] },
      { items: [{ product_id: fill.id, qty: 0 }] },
      { items: [{ product_id: fill.id, qty: 2.5 }] },
      { items: [{ product_id: fill.id, qty: '1e3' }] },
      { items: [{ product_id: fill.id, qty: 10, gift_qty: 11 }] },
      { items: [{ product_id: fill.id, qty: 10 }], discount: -1 },
      { items: [{ product_id: fill.id, qty: 10 }], discount: 35001 },
      { items: [{ product_id: fill.id, qty: 10, unit_price: 1 }], shift: 'NIGHT' },
      { items: [] },
    ];
    for (const body of bad) assert.equal((await sale(admin, body)).status, 400, JSON.stringify(body));
    // A price sent by the client is ignored: the bill still uses 3,500
    const res = await sale(admin, { items: [{ product_id: fill.id, qty: 2, unit_price: 1, line_total: 2 }] });
    assert.equal(res.status, 201);
    assert.equal(res.body.grand_total, 7000);
    assert.equal(await models.Sale.count(), before + 1);
    for (const amount of [0, -100, 10.5, '7000abc']) {
      assert.equal((await admin.post('/payments', { customer_id: agent.id, amount, method: 'CASH', money_account_id: cash.id })).status, 400, String(amount));
    }
    assert.equal((await admin.post('/payments', { customer_id: agent.id, amount: 7000, method: 'QR', money_account_id: cash.id })).status, 400);
  });

  test('staff cannot lower the price through discount or free gifts', async () => {
    const disc = await sale(staff, { items: [{ product_id: fill.id, qty: 10 }], discount: 5000 });
    assert.equal(disc.status, 403, JSON.stringify(disc.body));
    const gift = await sale(staff, { items: [{ product_id: fill.id, qty: 10, gift_qty: 10 }] });
    assert.equal(gift.status, 403);
    const quote = await staff.post('/sales/quote', { sale_date: DAY, shift: 'MORNING', channel: 'AGENT', customer_id: agent.id, items: [{ product_id: fill.id, qty: 10, gift_qty: 1 }] });
    assert.equal(quote.status, 403);
    // A plain sale at the set price still works for staff
    assert.equal((await sale(staff, { items: [{ product_id: fill.id, qty: 10 }] })).status, 201);
    // Office (sales.discount) may
    const ok = await sale(office, { items: [{ product_id: fill.id, qty: 10, gift_qty: 1 }], discount: 500 });
    assert.equal(ok.status, 201, JSON.stringify(ok.body));
    assert.equal(ok.body.grand_total, 9 * 3500 - 500);
  });

  test('double void and voiding a paid bill are refused', async () => {
    const s = (await sale(admin, { items: [{ product_id: fill.id, qty: 4 }] })).body;
    const [a, b] = await Promise.all([
      admin.post(`/sales/${s.id}/void`, { reason: 'x' }),
      admin.post(`/sales/${s.id}/void`, { reason: 'x' }),
    ]);
    assert.deepEqual([a.status, b.status].sort(), [200, 409]);
    assert.equal((await admin.post(`/sales/${s.id}/void`, { reason: 'again' })).status, 409);
    assert.equal((await admin.post(`/sales/${s.id}/void`, {})).status, 400, 'reason is required');

    const paid = (await sale(admin, { items: [{ product_id: fill.id, qty: 2 }], payment: { amount: 7000, method: 'CASH', money_account_id: cash.id } })).body;
    assert.equal(paid.payment_status, 'PAID');
    const refused = await admin.post(`/sales/${paid.id}/void`, { reason: 'x' });
    assert.equal(refused.status, 409);
    assert.equal(refused.body.error.code, 'HAS_PAYMENTS');
    const pay = paid.allocations[0].Payment;
    const [p1, p2] = await Promise.all([
      admin.post(`/payments/${pay.id}/void`, { reason: 'x' }),
      admin.post(`/payments/${pay.id}/void`, { reason: 'x' }),
    ]);
    assert.deepEqual([p1.status, p2.status].sort(), [200, 409]);
    assert.equal((await admin.post(`/sales/${paid.id}/void`, { reason: 'x' })).status, 200);
  });

  test('two payments at once cannot settle the same debt twice', async () => {
    const owed = (await reload(models.Customer, agent.id)).balance_due;
    assert.ok(owed > 0);
    const body = { customer_id: agent.id, amount: owed, method: 'CASH', money_account_id: cash.id };
    const results = await Promise.all([admin.post('/payments', body), admin.post('/payments', body), admin.post('/payments', body)]);
    const codes = results.map((r) => r.status).sort();
    assert.deepEqual(codes, [201, 409, 409], JSON.stringify(results.map((r) => r.body)));
    assert.equal((await reload(models.Customer, agent.id)).balance_due, 0);
  });

  test('parallel sales get unique gapless numbers and the right balance', async () => {
    const start = (await reload(models.Customer, agent.id)).balance_due;
    const results = await Promise.all(Array.from({ length: 8 }, () => sale(admin, { sale_date: '2025-03-11', items: [{ product_id: fill.id, qty: 3 }] })));
    assert.deepEqual(results.map((r) => r.status), Array(8).fill(201), JSON.stringify(results.map((r) => r.body.error)));
    const nos = results.map((r) => Number(r.body.sale_no.slice(-5))).sort((x, y) => x - y);
    assert.equal(new Set(nos).size, 8);
    assert.equal(nos[7] - nos[0], 7, 'numbers are consecutive');
    assert.equal((await reload(models.Customer, agent.id)).balance_due, start + 8 * 10500);
  });

  test('parallel use of free tanks never exceeds the entitlement', async () => {
    await admin.post('/bonus-periods/manual', { customer_id: agent.id, period: '2025-04', entitled_qty: 10, note: 'audit' });
    const results = await Promise.all(Array.from({ length: 4 }, () => sale(admin, { sale_date: '2025-04-02', items: [{ product_id: fill.id, qty: 4 }] })));
    assert.ok(results.every((r) => r.status === 201));
    const period = await models.BonusPeriod.findOne({ where: { customer_id: agent.id, period: '2025-04' } });
    assert.equal(period.used_qty, 10);
    const free = results.reduce((s, r) => s + r.body.items.filter((i) => i.free_reason === 'BONUS').reduce((a, i) => a + i.qty_free, 0), 0);
    assert.equal(free, 10);
  });

  test('money cannot be spent or handed over beyond what a holder has, even at once', async () => {
    const other = (await admin.post('/master/money-accounts', { name: 'ເງິນສົດ 2 (audit)', type: 'CASH' })).body;
    const held = (await reload(models.MoneyAccount, cash.id)).balance;
    const half = Math.floor(held / 2) + 1;
    const results = await Promise.all([
      admin.post('/money/transfers', { from_account_id: cash.id, to_account_id: other.id, amount: half }),
      admin.post('/money/transfers', { from_account_id: cash.id, to_account_id: other.id, amount: half }),
    ]);
    assert.deepEqual(results.map((r) => r.status).sort(), [201, 409]);
    const fuel = await models.ExpenseCategory.findOne({ where: { code: 'FUEL' } });
    const over = await admin.post('/expenses', { expense_date: DAY, category_id: fuel.id, amount: held, money_account_id: cash.id, description: 'x' });
    assert.equal(over.status, 409);
    assert.equal((await admin.post('/money/adjustments', { source: 'OPENING', money_account_id: cash.id, amount: 5, note: 'late' })).status, 409);
  });

  test('every write route refuses users without the right, and anonymous users', async () => {
    const routes = [
      ['post', '/sales/1/void'], ['post', '/bonus-periods/generate'], ['post', '/bonus-periods/manual'],
      ['post', '/payments/1/void'], ['post', '/money/adjustments'], ['post', '/money/transfers'],
      ['post', '/money/transfers/1/void'], ['post', '/money/cash-counts'], ['post', '/expenses'], ['post', '/expenses/1/void'],
      ['post', '/customers/1/prices'], ['post', '/master/customers'], ['patch', '/master/customers/1'],
      ['post', '/master/products'], ['post', '/master/money-accounts'], ['post', '/master/employees'],
      ['get', '/money/summary'], ['get', '/expenses'], ['get', '/production/wages?period=2025-03'],
      ['get', '/reports/sales-summary?date_from=2025-03-01&date_to=2025-03-31'], ['get', '/reports/profit?date_from=2025-03-01&date_to=2025-03-31'],
      ['get', '/reports/receivables'], ['get', '/reports/agent-statement?customer_id=1&period=2025-03'],
    ];
    for (const [method, url] of routes) {
      assert.equal((await staff[method](url, {})).status, 403, `staff ${method} ${url}`);
      assert.equal((await request(app)[method](`/api${url}`).send({})).status, 401, `anonymous ${method} ${url}`);
    }
    for (const url of ['/reports/profit?date_from=2025-03-01&date_to=2025-03-31', '/production/wages?period=2025-03']) {
      assert.equal((await office.get(url)).status, 403, `office ${url}`);
    }
    assert.equal((await office.post('/bonus-periods/manual', {})).status, 403);
    // A forged or expired token is refused
    assert.equal((await request(app).get('/api/sales').set('Authorization', 'Bearer abc.def.ghi')).status, 401);
  });

  test('staff see only the sales and payments they recorded', async () => {
    const mine = (await sale(staff, { items: [{ product_id: fill.id, qty: 1 }] })).body;
    const theirs = (await sale(admin, { items: [{ product_id: fill.id, qty: 1 }] })).body;
    assert.equal((await staff.get(`/sales/${mine.id}`)).status, 200);
    assert.equal((await staff.get(`/sales/${theirs.id}`)).status, 404);
    const list = (await staff.get('/sales?limit=100')).body.data;
    assert.ok(list.every((s) => s.created_by === mine.created_by));
  });

  test('repeated wrong passwords lock that login for a while', async () => {
    const tries = [];
    for (let i = 0; i < 12; i += 1) tries.push((await request(app).post('/api/auth/login').send({ username: 'brute_audit', password: `guess${i}` })).status);
    assert.equal(tries[0], 401);
    assert.equal(tries.at(-1), 429);
    // Other users are not locked out by someone else's attempts
    assert.equal((await request(app).post('/api/auth/login').send({ username: process.env.ADMIN_USERNAME, password: process.env.ADMIN_PASSWORD })).status, 200);
  });

  test('every money change leaves an audit log row without passwords', async () => {
    const logs = await models.AuditLog.findAll({ where: { table_name: ['sales', 'payments', 'money_transfers', 'money_accounts'] } });
    assert.ok(logs.length > 10);
    assert.ok(logs.every((l) => !JSON.stringify(l.after_json || {}).includes('password')));
  });
});

describe('audit: day boundaries follow Vientiane time (+07:00)', () => {
  test('a payment at 00:30 Vientiane counts on that day even when sent in UTC', async () => {
    const admin = api(await loginAs());
    const c = (await admin.post('/master/customers', { name: 'tz (audit)', category: 'RETAIL' })).body;
    const w20 = await models.Product.findOne({ where: { code: 'W20' } });
    await admin.post(`/customers/${c.id}/prices`, { product_id: w20.id, price: 10000, effective_from: '2025-01-01' });
    const acc = (await admin.post('/master/money-accounts', { name: 'tz cash (audit)', type: 'CASH' })).body;
    await admin.post('/sales', { sale_date: '2025-05-20', shift: 'EVENING', channel: 'VILLAGE', customer_id: c.id, items: [{ product_id: w20.id, qty: 2 }] });
    // 2025-05-20T17:30Z = 2025-05-21 00:30 in Vientiane
    const pay = await admin.post('/payments', { customer_id: c.id, amount: 20000, method: 'CASH', money_account_id: acc.id, paid_at: '2025-05-20T17:30:00Z' });
    assert.equal(pay.status, 201, JSON.stringify(pay.body));
    assert.equal(pay.body.paid_at.slice(0, 16).replace('T', ' '), '2025-05-21 00:30');
    const d20 = (await admin.get('/reports/dashboard?date=2025-05-20')).body.money.received.find((r) => r.account_id === acc.id);
    const d21 = (await admin.get('/reports/dashboard?date=2025-05-21')).body.money.received.find((r) => r.account_id === acc.id);
    assert.equal(d20, undefined);
    assert.equal(d21.amount, 20000);
    assert.equal(pay.body.payment_no.slice(3, 7), '2025');
  });
});
