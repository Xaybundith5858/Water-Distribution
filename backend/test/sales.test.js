// Agent pickups with the monthly free tanks, payments by tank count, voids. Numbers follow the logbook:
// 3,500 kip per tank, 12% of last month's charged tanks free this month.
const { models, sequelize, loginAs, userWithRole, api } = require('./helpers');
const { test, before, after, describe } = require('node:test');
const assert = require('node:assert/strict');
const bonusService = require('../src/services/bonusService');

after(() => sequelize.close());

const THIS_MONTH = bonusService.currentPeriod();
const LAST_MONTH = bonusService.previousPeriod(THIS_MONTH);
const day = (period, d) => `${period}-${String(d).padStart(2, '0')}`;

describe('sales, bonus and payments', () => {
  let admin;
  let staff;
  let agent;
  let retail;
  let fill;
  let w20;
  let cash;
  let bank;
  const sale = (body) => admin.post('/sales', { shift: 'MORNING', channel: 'AGENT', customer_id: agent.id, ...body });
  const reload = async (model, id) => (await model.findByPk(id)).get({ plain: true });

  before(async () => {
    admin = api(await loginAs());
    staff = api(await userWithRole('s_staff', 'STAFF'));
    agent = (await admin.post('/master/customers', { name: 'ອ້າຍລັດ (sales)', category: 'AGENT', bonus_bp: 1200 })).body;
    retail = (await admin.post('/master/customers', { name: 'ບ້ານທົ່ງ (sales)', category: 'RETAIL' })).body;
    fill = await models.Product.findOne({ where: { code: 'FILL20' } });
    w20 = await models.Product.findOne({ where: { code: 'W20' } });
    await admin.post(`/customers/${agent.id}/prices`, { product_id: fill.id, price: 3500, effective_from: day(LAST_MONTH, 1) });
    await admin.post(`/customers/${retail.id}/prices`, { product_id: w20.id, price: 10000, effective_from: day(LAST_MONTH, 1) });
    cash = (await admin.post('/master/money-accounts', { name: 'ເງິນສົດ ຂຽວ (sales)', type: 'CASH' })).body;
    bank = (await admin.post('/master/money-accounts', { name: 'BCEL ປ໋ອບ (sales)', type: 'BANK' })).body;
  });

  test('last month: 120 + 130 tanks charged at 3,500, no free tanks yet', async () => {
    const a = await sale({ sale_date: day(LAST_MONTH, 3), items: [{ product_id: fill.id, qty: 120 }] });
    assert.equal(a.status, 201, JSON.stringify(a.body));
    assert.match(a.body.sale_no, /^SL-\d{4}-\d{5}$/);
    assert.equal(a.body.grand_total, 420000);
    assert.equal(a.body.items.length, 1);
    assert.equal(a.body.items[0].qty_charged, 120);
    const b = await sale({ sale_date: day(LAST_MONTH, 4), shift: 'EVENING', items: [{ product_id: fill.id, qty: 130 }] });
    assert.equal(b.body.grand_total, 455000);
    assert.equal((await reload(models.Customer, agent.id)).balance_due, 875000);
  });

  test('channel must match the customer, and prices must exist', async () => {
    const wrong = await admin.post('/sales', { sale_date: day(THIS_MONTH, 1), shift: 'MORNING', channel: 'AGENT', customer_id: retail.id, items: [{ product_id: w20.id, qty: 1 }] });
    assert.equal(wrong.status, 400);
    const noPrice = await sale({ sale_date: day(THIS_MONTH, 1), items: [{ product_id: w20.id, qty: 1 }] });
    assert.equal(noPrice.status, 409);
    assert.equal(noPrice.body.error.code, 'PRICE_NOT_SET');
    const tooMuch = await admin.post('/sales', { sale_date: day(THIS_MONTH, 1), shift: 'MORNING', channel: 'VILLAGE', customer_id: retail.id, discount: 20001, items: [{ product_id: w20.id, qty: 2 }] });
    assert.equal(tooMuch.status, 400);
    const badDate = await sale({ sale_date: '2026-02-30', items: [{ product_id: fill.id, qty: 1 }] });
    assert.equal(badDate.status, 400);
  });

  test('no button needed: the first bill of the month works out 250 tanks x 12% = 30 free', async () => {
    const thisMonth = { customer_id: agent.id, period: THIS_MONTH };
    assert.equal(await models.BonusPeriod.count({ where: thisMonth }), 0);
    const q = await admin.post('/sales/quote', { shift: 'MORNING', channel: 'AGENT', customer_id: agent.id, sale_date: day(THIS_MONTH, 2), items: [{ product_id: fill.id, qty: 1 }] });
    assert.equal(q.status, 200, JSON.stringify(q.body));
    assert.deepEqual([q.body.bonus.entitled_qty, q.body.bonus.used_before, q.body.bonus.used_now], [30, 0, 1]);
    assert.equal(await models.BonusPeriod.count({ where: thisMonth }), 0, 'a quote only previews the month, it saves nothing');
  });

  let freeSale;
  test('quote and sale use the 30 free tanks first, then charge the rest', async () => {
    const body = { sale_date: day(THIS_MONTH, 2), items: [{ product_id: fill.id, qty: 120 }] };
    const q = await admin.post('/sales/quote', { shift: 'MORNING', channel: 'AGENT', customer_id: agent.id, ...body });
    assert.equal(q.status, 200);
    assert.equal(q.body.totals.grand_total, 315000);
    assert.equal(q.body.bonus.left_after, 0);

    const res = await sale(body);
    assert.equal(res.status, 201);
    freeSale = res.body;
    const lines = res.body.items.map((i) => [i.free_reason, i.qty_total, i.qty_free, i.qty_charged, i.line_total]);
    assert.deepEqual(lines, [['BONUS', 30, 30, 0, 0], [null, 90, 0, 90, 315000]]);
    assert.equal(res.body.grand_total, 315000);
    // The bill saved the month (base 250, 30 free, all used) and closed last month: free tanks do not carry over
    const period = await models.BonusPeriod.findOne({ where: { customer_id: agent.id, period: THIS_MONTH } });
    assert.deepEqual([period.base_qty, period.entitled_qty, period.used_qty, period.status], [250, 30, 30, 'OPEN']);
    assert.equal((await models.BonusPeriod.findOne({ where: { customer_id: agent.id, period: LAST_MONTH } })).status, 'CLOSED');
    assert.ok(await models.AuditLog.findOne({ where: { table_name: 'bonus_periods', record_id: period.id, action: 'CREATE' } }));

    const next = await sale({ sale_date: day(THIS_MONTH, 3), items: [{ product_id: fill.id, qty: 10, gift_qty: 2 }] });
    assert.deepEqual(next.body.items.map((i) => [i.free_reason, i.qty_free, i.qty_charged]), [['GIFT', 2, 8]]);
    assert.equal(next.body.grand_total, 28000);
  });

  test('the button works the month out again (after late bills) and keeps what was used', async () => {
    const res = await admin.post('/bonus-periods/generate', { period: THIS_MONTH });
    assert.equal(res.status, 200, JSON.stringify(res.body));
    const mine = res.body.results.find((r) => r.customer_id === agent.id);
    assert.deepEqual([mine.base_qty, mine.entitled_qty, mine.used_qty], [250, 30, 30]);
    assert.equal((await admin.post('/bonus-periods/generate', { period: '2999-01' })).status, 400);
    assert.equal((await staff.post('/bonus-periods/generate', { period: THIS_MONTH })).status, 403);
  });

  test('payment by tank count goes to the oldest bill first', async () => {
    const res = await admin.post('/payments', { customer_id: agent.id, tank_count: 150, method: 'CASH', money_account_id: cash.id });
    assert.equal(res.status, 201, JSON.stringify(res.body));
    assert.equal(res.body.amount, 525000);
    assert.deepEqual(res.body.allocations.map((a) => a.amount), [420000, 105000]);
    // read-only tank count from the bills paid: 120 of 120 + 130 x 105,000 / 455,000 = 30 -> the 150 tanks paid for
    assert.equal(res.body.bill_tanks_x100, 15000);
    const [first, second] = res.body.allocations.map((a) => a.sale_id);
    assert.equal((await reload(models.Sale, first)).payment_status, 'PAID');
    const s2 = await reload(models.Sale, second);
    assert.deepEqual([s2.payment_status, s2.balance_due], ['PARTIAL', 350000]);
    assert.equal((await reload(models.MoneyAccount, cash.id)).balance, 525000);
    // 875,000 + 315,000 + 28,000 - 525,000
    assert.equal((await reload(models.Customer, agent.id)).balance_due, 693000);
  });

  test('payments refuse an unknown account, a wrong amount for the tanks, and overpayment', async () => {
    // Cash and transfer may land in any account (owner keeps one); the account must exist
    assert.equal((await admin.post('/payments', { customer_id: agent.id, amount: 1000, method: 'TRANSFER', money_account_id: 999999 })).status, 400);
    assert.equal((await admin.post('/payments', { customer_id: agent.id, tank_count: 2, amount: 6000, method: 'CASH', money_account_id: cash.id })).status, 400);
    const over = await admin.post('/payments', { customer_id: agent.id, amount: 693001, method: 'TRANSFER', money_account_id: bank.id });
    assert.equal(over.status, 409);
    assert.equal(over.body.error.code, 'OVERPAYMENT');
    assert.equal((await reload(models.MoneyAccount, bank.id)).balance, 0);
  });

  test('a paid sale cannot be voided until its payment is voided', async () => {
    const pay = await admin.post('/payments', { customer_id: agent.id, amount: 315000, method: 'TRANSFER', money_account_id: bank.id, allocations: [{ sale_id: freeSale.id, amount: 315000 }] });
    assert.equal(pay.status, 201);
    const blocked = await admin.post(`/sales/${freeSale.id}/void`, { reason: 'ຜິດ' });
    assert.equal(blocked.status, 409);
    assert.equal(blocked.body.error.code, 'HAS_PAYMENTS');

    assert.equal((await admin.post(`/payments/${pay.body.id}/void`, {})).status, 400, 'reason required');
    const voided = await admin.post(`/payments/${pay.body.id}/void`, { reason: 'ໂອນຜິດບັນຊີ' });
    assert.equal(voided.body.status, 'VOID');
    assert.equal((await reload(models.MoneyAccount, bank.id)).balance, 0);

    const v = await admin.post(`/sales/${freeSale.id}/void`, { reason: 'ບັນທຶກຊ້ຳ' });
    assert.equal(v.status, 200);
    assert.equal(v.body.status, 'VOID');
    const period = await models.BonusPeriod.findOne({ where: { customer_id: agent.id, period: THIS_MONTH } });
    assert.equal(period.used_qty, 0, 'free tanks come back');
    assert.equal((await reload(models.Customer, agent.id)).balance_due, 693000 - 315000);
    assert.equal((await admin.post(`/sales/${freeSale.id}/void`, { reason: 'again' })).status, 409);
  });

  test('cached balances match the documents', async () => {
    const [row] = await sequelize.query(
      `SELECT c.balance_due AS cached, COALESCE(SUM(s.balance_due), 0) AS real_due
         FROM customers c LEFT JOIN sales s ON s.customer_id = c.id AND s.status = 'COMPLETED'
        WHERE c.id = ? GROUP BY c.id`,
      { replacements: [agent.id], type: sequelize.QueryTypes.SELECT },
    );
    assert.equal(Number(row.cached), Number(row.real_due));
    const [acc] = await sequelize.query('SELECT COALESCE(SUM(amount),0) AS s FROM money_movements WHERE money_account_id = ?', { replacements: [cash.id], type: sequelize.QueryTypes.SELECT });
    assert.equal(Number(acc.s), (await reload(models.MoneyAccount, cash.id)).balance);
  });

  test('staff records sales but sees only their own and cannot void', async () => {
    const own = await staff.post('/sales', { sale_date: day(THIS_MONTH, 4), shift: 'MORNING', channel: 'VILLAGE', customer_id: retail.id, items: [{ product_id: w20.id, qty: 3 }] });
    assert.equal(own.status, 201, JSON.stringify(own.body));
    assert.equal(own.body.grand_total, 30000);
    const list = await staff.get('/sales?limit=200');
    assert.ok(list.body.data.length >= 1);
    assert.ok(list.body.data.every((s) => s.created_by === own.body.created_by));
    assert.equal((await staff.get(`/sales/${freeSale.id}`)).status, 404);
    assert.equal((await staff.post(`/sales/${own.body.id}/void`, { reason: 'x' })).status, 403);
    assert.ok((await admin.get('/sales?limit=200')).body.total > list.body.total);
  });

  test('a customer with sales cannot switch category', async () => {
    assert.equal((await admin.patch(`/master/customers/${agent.id}`, { category: 'RETAIL' })).status, 409);
  });

  test('manual opening bonus for go-live', async () => {
    const other = (await admin.post('/master/customers', { name: 'ທ້າວ ປານີ (sales)', category: 'AGENT', bonus_bp: 1200 })).body;
    const res = await admin.post('/bonus-periods/manual', { customer_id: other.id, period: THIS_MONTH, entitled_qty: 470, base_qty: 3914, note: 'ຍອດເດືອນກ່ອນຈາກປຶ້ມ' });
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.equal(res.body.entitled_qty, 470);
    assert.equal((await admin.post('/bonus-periods/manual', { customer_id: retail.id, period: THIS_MONTH, entitled_qty: 1, note: 'x' })).status, 400);
  });
});
