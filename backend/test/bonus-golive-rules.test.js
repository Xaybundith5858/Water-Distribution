// Owner's go-live rules (2026-12-13, docs/AUDIT_REPORT.md items 1-3):
// 1. a bill added or voided for last month works this month's free tanks out again (12%, rounded up)
// 2. only OWNER/ADMIN may set opening balances or change a balance by hand (money.adjust); OFFICE may not
// 3. sales, payments and expenses cannot be dated after today (Vientiane)
const { models, sequelize, loginAs, userWithRole, api } = require('./helpers');
const { test, before, after, describe } = require('node:test');
const assert = require('node:assert/strict');
const bonusService = require('../src/services/bonusService');

after(() => sequelize.close());

const THIS_MONTH = bonusService.currentPeriod();
const LAST_MONTH = bonusService.previousPeriod(THIS_MONTH);
const day = (period, d) => `${period}-${String(d).padStart(2, '0')}`;
const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Vientiane' }).format(new Date());
const tomorrow = () => new Date(Date.now() + 86400000).toISOString().slice(0, 10) > today()
  ? new Date(Date.now() + 86400000).toISOString().slice(0, 10)
  : new Date(Date.now() + 2 * 86400000).toISOString().slice(0, 10);

describe('go-live rules', () => {
  let admin;
  let office;
  let owner;
  let agent;
  let fill;
  let cash;
  const sale = (body) => admin.post('/sales', { shift: 'MORNING', channel: 'AGENT', customer_id: agent.id, ...body });
  const period = () => models.BonusPeriod.findOne({ where: { customer_id: agent.id, period: THIS_MONTH } });

  before(async () => {
    admin = api(await loginAs());
    office = api(await userWithRole('g_office', 'OFFICE'));
    owner = api(await userWithRole('g_owner', 'OWNER'));
    agent = (await admin.post('/master/customers', { name: 'ສາຂາ ທົດສອບ (go-live)', category: 'AGENT', bonus_bp: 1200 })).body;
    fill = await models.Product.findOne({ where: { code: 'FILL20' } });
    await admin.post(`/customers/${agent.id}/prices`, { product_id: fill.id, price: 4000, effective_from: day(LAST_MONTH, 1) });
    cash = (await admin.post('/master/money-accounts', { name: 'ເງິນສົດ (go-live)', type: 'CASH' })).body;
  });

  test('1. last month bills added or voided rework this month free tanks', async () => {
    const l1 = await sale({ sale_date: day(LAST_MONTH, 3), items: [{ product_id: fill.id, qty: 100 }] });
    assert.equal(l1.status, 201, JSON.stringify(l1.body));
    assert.equal((await sale({ sale_date: day(LAST_MONTH, 10), items: [{ product_id: fill.id, qty: 150 }] })).status, 201);

    // first bill of this month: 12% of 250 = 30 free; 10 taken
    const t1 = await sale({ sale_date: today(), items: [{ product_id: fill.id, qty: 10 }] });
    assert.equal(t1.status, 201, JSON.stringify(t1.body));
    let p = await period();
    assert.deepEqual([p.base_qty, p.entitled_qty, p.used_qty], [250, 30, 10]);

    // void the 100-tank bill: 12% of 150 = 18
    const v1 = await admin.post(`/sales/${l1.body.id}/void`, { reason: 'ບັນທຶກຜິດ' });
    assert.equal(v1.status, 200, JSON.stringify(v1.body));
    assert.equal(v1.body.bonus_capped, undefined);
    p = await period();
    assert.deepEqual([p.base_qty, p.entitled_qty], [150, 18]);

    // a late 51-tank bill for last month: 12% of 201 = 24.12 -> 25 (rounded up)
    const l3 = await sale({ sale_date: day(LAST_MONTH, 20), items: [{ product_id: fill.id, qty: 51 }] });
    assert.equal(l3.status, 201);
    p = await period();
    assert.deepEqual([p.base_qty, p.entitled_qty], [201, 25]);
    assert.ok(await models.AuditLog.findOne({ where: { table_name: 'bonus_periods', record_id: p.id, action: 'UPDATE' } }));

    // take all 25, then void the late bill: the rule says 18, but 25 were handed over already
    const t2 = await sale({ sale_date: today(), items: [{ product_id: fill.id, qty: 15 }] });
    assert.equal(t2.status, 201);
    assert.equal((await period()).used_qty, 25);
    const v3 = await admin.post(`/sales/${l3.body.id}/void`, { reason: 'ບັນທຶກຜິດ' });
    assert.equal(v3.status, 200, JSON.stringify(v3.body));
    assert.deepEqual(v3.body.bonus_capped, { period: THIS_MONTH, entitled_qty: 18, used_qty: 25 });
    p = await period();
    assert.deepEqual([p.base_qty, p.entitled_qty, p.used_qty], [150, 25, 25]);
  });

  test('1. a month set by hand at go-live is left alone', async () => {
    const other = (await admin.post('/master/customers', { name: 'ສາຂາ ມືຕັ້ງ (go-live)', category: 'AGENT', bonus_bp: 1200 })).body;
    await admin.post(`/customers/${other.id}/prices`, { product_id: fill.id, price: 4000, effective_from: day(LAST_MONTH, 1) });
    assert.equal((await admin.post('/bonus-periods/manual', { customer_id: other.id, period: THIS_MONTH, entitled_qty: 470, base_qty: 3914, note: 'ຈາກປຶ້ມ' })).status, 200);
    const res = await admin.post('/sales', { shift: 'MORNING', channel: 'AGENT', customer_id: other.id, sale_date: day(LAST_MONTH, 28), items: [{ product_id: fill.id, qty: 40 }] });
    assert.equal(res.status, 201);
    const p = await models.BonusPeriod.findOne({ where: { customer_id: other.id, period: THIS_MONTH } });
    assert.deepEqual([p.base_qty, p.entitled_qty], [3914, 470]);
  });

  // The screen sends no base tanks, so the row's base is 0, the same as a month with no bills yet
  test('1. a month set by hand on the screen (no base tanks) is left alone by late bills and voids', async () => {
    const other = (await admin.post('/master/customers', { name: 'ສາຂາ ມືຕັ້ງ (ໜ້າຈໍ)', category: 'AGENT', bonus_bp: 1200 })).body;
    await admin.post(`/customers/${other.id}/prices`, { product_id: fill.id, price: 4000, effective_from: day(LAST_MONTH, 1) });
    const row = async () => {
      const p = await models.BonusPeriod.findOne({ where: { customer_id: other.id, period: THIS_MONTH } });
      return [p.base_qty, p.entitled_qty];
    };
    assert.equal((await admin.post('/bonus-periods/manual', { customer_id: other.id, period: THIS_MONTH, entitled_qty: 622, note: 'ຈາກປຶ້ມ' })).status, 200);
    const late = await admin.post('/sales', { shift: 'MORNING', channel: 'AGENT', customer_id: other.id, sale_date: day(LAST_MONTH, 28), items: [{ product_id: fill.id, qty: 90 }] });
    assert.equal(late.status, 201, JSON.stringify(late.body));
    assert.deepEqual(await row(), [0, 622]);
    assert.equal((await admin.post(`/sales/${late.body.id}/void`, { reason: 'ບັນທຶກຜິດ' })).status, 200);
    assert.deepEqual(await row(), [0, 622]);
    // the calculate button is the way back to the rule: from then on late bills count again
    assert.equal((await admin.post('/bonus-periods/generate', { period: THIS_MONTH })).status, 200);
    assert.deepEqual(await row(), [0, 0]);
    assert.equal((await admin.post('/sales', { shift: 'MORNING', channel: 'AGENT', customer_id: other.id, sale_date: day(LAST_MONTH, 28), items: [{ product_id: fill.id, qty: 100 }] })).status, 201);
    assert.deepEqual(await row(), [100, 12]);
  });

  test('2. opening balances and hand adjustments: OWNER and ADMIN only', async () => {
    const office403 = await office.post('/money/adjustments', { source: 'OPENING', money_account_id: cash.id, amount: 100000, note: 'x' });
    assert.equal(office403.status, 403);
    const ok = await owner.post('/money/adjustments', { source: 'OPENING', money_account_id: cash.id, amount: 100000, note: 'ຍອດຍົກມາ' });
    assert.equal(ok.status, 201, JSON.stringify(ok.body));
    assert.equal((await admin.post('/money/adjustments', { source: 'ADJUST', money_account_id: cash.id, amount: -1000, note: 'ນັບຂາດ' })).status, 201);
    assert.equal((await office.post('/money/adjustments', { source: 'ADJUST', money_account_id: cash.id, amount: 5000, note: 'x' })).status, 403);
    // OFFICE keeps cash counts
    assert.equal((await office.post('/money/cash-counts', { money_account_id: cash.id, counted_amount: 99000, note: 'ນັບແລງ' })).status, 201);
    const me = await office.get('/auth/me');
    assert.ok(!me.body.user.permissions.includes('money.adjust'));
    assert.ok(me.body.user.permissions.includes('money.manage'));
  });

  test('3. no records dated after today', async () => {
    const ahead = tomorrow();
    const s = await sale({ sale_date: ahead, items: [{ product_id: fill.id, qty: 1 }] });
    assert.equal(s.status, 400);
    assert.equal(s.body.error.code, 'FUTURE_DATE');
    const e = await admin.post('/expenses', { expense_date: ahead, category_id: (await models.ExpenseCategory.findOne()).id, description: 'x', amount: 1000, money_account_id: cash.id });
    assert.equal(e.status, 400);
    assert.equal(e.body.error.code, 'FUTURE_DATE');
    const pay = await admin.post('/payments', { customer_id: agent.id, method: 'CASH', money_account_id: cash.id, amount: 1000, paid_at: `${ahead}T09:00` });
    assert.equal(pay.status, 400);
    assert.equal(pay.body.error.code, 'FUTURE_DATE');
    const ob = await admin.post('/sales/opening', { customer_id: agent.id, sale_date: ahead, amount: 1000 });
    assert.equal(ob.status, 400);
    // today and back-dated stay allowed
    assert.equal((await sale({ sale_date: today(), items: [{ product_id: fill.id, qty: 1 }] })).status, 201);
    assert.equal((await admin.post('/payments', { customer_id: agent.id, method: 'CASH', money_account_id: cash.id, amount: 1000, paid_at: `${today()}T00:01` })).status, 201);
  });
});
