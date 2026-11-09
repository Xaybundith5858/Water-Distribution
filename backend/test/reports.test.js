// Report figures must add up from the documents behind them. Everything here happens in January 2025,
// a month no other test file touches, so day and month totals are exact.
const { models, sequelize, loginAs, userWithRole, api } = require('./helpers');
const { test, before, after, describe } = require('node:test');
const assert = require('node:assert/strict');

after(() => sequelize.close());

describe('reports', () => {
  let admin;
  let staff;
  let office;
  let agent;
  let retail;
  let fill;
  let cash;
  let washRate;
  const DAY = '2025-01-15';
  const sale = (body) => admin.post('/sales', { shift: 'MORNING', channel: 'AGENT', customer_id: agent.id, ...body });

  before(async () => {
    admin = api(await loginAs());
    staff = api(await userWithRole('r_staff', 'STAFF'));
    office = api(await userWithRole('r_office', 'OFFICE'));
    // No free tanks here: January would otherwise get 12% of December's tanks on its own (tested in sales.test.js)
    agent = (await admin.post('/master/customers', { name: 'ອ້າຍລັດ (reports)', category: 'AGENT', bonus_bp: 0 })).body;
    retail = (await admin.post('/master/customers', { name: 'ບ້ານທົ່ງ (reports)', category: 'RETAIL' })).body;
    fill = await models.Product.findOne({ where: { code: 'FILL20' } });
    const w20 = await models.Product.findOne({ where: { code: 'W20' } });
    await admin.post(`/customers/${agent.id}/prices`, { product_id: fill.id, price: 3500, effective_from: '2024-12-01' });
    await admin.post(`/customers/${retail.id}/prices`, { product_id: w20.id, price: 10000, effective_from: '2024-12-01' });
    cash = (await admin.post('/master/money-accounts', { name: 'ເງິນສົດ ແມ່ຕິມ (reports)', type: 'CASH' })).body;
    washRate = (await models.CompanySetting.findOne({ order: [['id', 'ASC']] })).wash_rate;

    // December: 10 tanks owed = the January opening balance
    assert.equal((await sale({ sale_date: '2024-12-20', items: [{ product_id: fill.id, qty: 10 }] })).status, 201);
    // January 15: two agent pickups, one village sale, one voided sale the next day
    assert.equal((await sale({ sale_date: DAY, items: [{ product_id: fill.id, qty: 120 }] })).body.grand_total, 420000);
    assert.equal((await sale({ sale_date: DAY, shift: 'EVENING', items: [{ product_id: fill.id, qty: 100 }] })).body.grand_total, 350000);
    const village = await admin.post('/sales', { sale_date: DAY, shift: 'MORNING', channel: 'VILLAGE', customer_id: retail.id, items: [{ product_id: w20.id, qty: 3 }] });
    assert.equal(village.body.grand_total, 30000);
    const voided = await sale({ sale_date: '2025-01-16', items: [{ product_id: fill.id, qty: 10 }] });
    assert.equal((await admin.post(`/sales/${voided.body.id}/void`, { reason: 'ບັນທຶກຊ້ຳ' })).status, 200);
    // 300,000 paid in cash: FIFO pays December's 35,000 first, then 265,000 of the first January bill
    const pay = await admin.post('/payments', { customer_id: agent.id, amount: 300000, method: 'CASH', money_account_id: cash.id, paid_at: `${DAY} 10:00:00` });
    assert.equal(pay.status, 201, JSON.stringify(pay.body));
    const fuel = await models.ExpenseCategory.findOne({ where: { code: 'FUEL' } });
    assert.equal((await admin.post('/expenses', { expense_date: DAY, category_id: fuel.id, amount: 50000, money_account_id: cash.id, description: 'ນ້ຳມັນ' })).status, 201);
    const worker = (await admin.post('/master/employees', { nickname: 'ຂຽວ (reports)', is_washer: true })).body;
    assert.equal((await admin.post('/production/batches', { batch_date: DAY, qty_washed: 220, worker_ids: [worker.id] })).status, 201);
  });

  test('dashboard: tanks out, washed, per-agent pickups and money for the day', async () => {
    const res = await admin.get(`/reports/dashboard?date=${DAY}`);
    assert.equal(res.status, 200, JSON.stringify(res.body));
    // 220 agent fills + 3 tanks of water sold in the village: all 223 left the plant washed
    assert.deepEqual(res.body.tanks, { out: 223, charged: 223, bonus: 0, water: 3, gift: 0, washed: 220, bills: 3 });
    const mine = res.body.agents.filter((a) => a.customer_id === agent.id).map((a) => [a.shift, a.tanks]);
    assert.deepEqual(mine, [['MORNING', 120], ['EVENING', 100]]);
    assert.equal(res.body.money.revenue, 800000);
    assert.equal(res.body.money.received_total, 300000);
    assert.deepEqual(res.body.money.received.map((r) => [r.account_id, r.amount]), [[cash.id, 300000]]);
    assert.equal(res.body.money.expenses, 50000);
    assert.ok(res.body.money.owing_total >= 535000);
    // Received split by method; today's unpaid bills match the bills themselves
    assert.deepEqual(res.body.money.by_method, { cash: 300000, transfer: 0, total: 300000, count: 1 });
    const [[open]] = await sequelize.query(`SELECT COALESCE(SUM(balance_due),0) AS a, COUNT(*) AS b FROM sales WHERE status='COMPLETED' AND opening_amount=0 AND balance_due>0 AND sale_date=?`, { replacements: [DAY] });
    assert.deepEqual([res.body.money.owing_today, res.body.money.owing_today_bills], [Number(open.a), Number(open.b)]);
    // Where the money came from: 35,000 paid December's bill, 265,000 today's first bill; no deposits today
    assert.deepEqual(res.body.money.received_for, { today_bills: 265000, old_bills: 35000 });
    assert.equal(res.body.money.deposit_today, 0);
    // The three cards add up: sales + deposits = paid on today's bills + still owing from today
    assert.equal(res.body.money.revenue + res.body.money.deposit_today, res.body.money.received_for.today_bills + res.body.money.owing_today);
    // Bills per channel, and no delivery run that day
    const mineCh = Object.fromEntries(res.body.channels.map((c) => [c.channel, c.bills]));
    assert.ok(mineCh.AGENT >= 2 && mineCh.VILLAGE >= 1);
    assert.deepEqual(res.body.delivery, { empties_returned: 0, skipped: [] });
  });

  test('dashboard hides money from roles without reports.view', async () => {
    const res = await staff.get(`/reports/dashboard?date=${DAY}`);
    assert.equal(res.status, 200);
    assert.equal(res.body.tanks.out, 223);
    assert.equal(res.body.money, undefined);
  });

  test('sales summary: per day, customer and channel; void excluded', async () => {
    const res = await admin.get('/reports/sales-summary?date_from=2025-01-01&date_to=2025-01-31');
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.deepEqual(res.body.days.map((d) => [d.date, d.bills, d.fill_out, d.revenue]), [[DAY, 3, 220, 800000]]);
    assert.equal(res.body.totals.revenue, 800000);
    assert.equal(res.body.totals.owing, 535000);
    assert.deepEqual(res.body.channels.map((c) => [c.channel, c.bills, c.revenue]), [['AGENT', 2, 770000], ['VILLAGE', 1, 30000]]);
    const a = res.body.customers.find((c) => c.customer_id === agent.id);
    assert.deepEqual([a.bills, a.fill_out, a.revenue, a.owing], [2, 220, 770000, 505000]);
  });

  test('receivables: balance and oldest unpaid bill per customer', async () => {
    const res = await admin.get('/reports/receivables');
    assert.equal(res.status, 200);
    const a = res.body.customers.find((c) => c.customer_id === agent.id);
    assert.deepEqual([a.owing, a.open_bills, a.oldest_bill], [505000, 2, DAY]);
    assert.equal(a.overdue, true);
    const r = res.body.customers.find((c) => c.customer_id === retail.id);
    assert.equal(r.owing, 30000);
    assert.equal(res.body.total, res.body.customers.reduce((s, c) => s + c.owing, 0));
  });

  test('agent statement: opening, each pickup and payment, running balance', async () => {
    const res = await admin.get(`/reports/agent-statement?customer_id=${agent.id}&period=2025-01`);
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.equal(res.body.opening, 35000);
    assert.deepEqual(res.body.lines.map((l) => [l.type, l.tanks ?? null, l.debit, l.credit, l.balance]), [
      ['SALE', 120, 420000, 0, 455000],
      ['SALE', 100, 350000, 0, 805000],
      ['PAYMENT', null, 0, 300000, 505000],
    ]);
    assert.equal(res.body.closing, 505000);
    assert.deepEqual([res.body.totals.tanks, res.body.totals.debit, res.body.totals.credit], [220, 770000, 300000]);
    assert.equal((await admin.get(`/reports/agent-statement?customer_id=${agent.id}&period=2025-13`)).status, 400);
  });

  test('profit: sales minus active expenses, admin and owner only', async () => {
    const res = await admin.get('/reports/profit?date_from=2025-01-01&date_to=2025-01-31');
    assert.equal(res.status, 200);
    assert.deepEqual([res.body.revenue, res.body.expenses, res.body.profit], [800000, 50000, 750000]);
    assert.deepEqual(res.body.categories.map((c) => [c.code, c.amount]), [['FUEL', 50000]]);
    assert.equal(res.body.wash_wages_earned, 220 * washRate);
    // Every day of the range, and the days add up to the totals
    assert.equal(res.body.by_day.length, 31);
    assert.deepEqual(res.body.by_day.find((d) => d.date === DAY), { date: DAY, revenue: 800000, expenses: 50000, profit: 750000 });
    const add = (k) => res.body.by_day.reduce((s, d) => s + d[k], 0);
    assert.deepEqual([add('revenue'), add('expenses'), add('profit')], [res.body.revenue, res.body.expenses, res.body.profit]);
    const sum = await admin.get('/reports/sales-summary?date_from=2025-01-01&date_to=2025-01-31');
    assert.deepEqual(sum.body.received, { cash: 300000, transfer: 0, total: 300000, count: 1 });
    assert.equal((await office.get('/reports/profit?date_from=2025-01-01&date_to=2025-01-31')).status, 403);
  });

  test('permissions and bad ranges', async () => {
    assert.equal((await staff.get('/reports/sales-summary?date_from=2025-01-01&date_to=2025-01-31')).status, 403);
    assert.equal((await staff.get('/reports/receivables')).status, 403);
    assert.equal((await office.get('/reports/receivables')).status, 200);
    assert.equal((await admin.get('/reports/sales-summary?date_from=2025-02-01&date_to=2025-01-01')).status, 400);
    assert.equal((await admin.get('/reports/sales-summary?date_from=2020-01-01&date_to=2025-12-31')).status, 400);
    const company = await staff.get('/company');
    assert.equal(company.status, 200);
    assert.equal(typeof company.body.name, 'string');
  });
});
