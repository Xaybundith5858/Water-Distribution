// Stock screen API: counts, damage, purchases that book their expense, and voids that undo both
const { models, sequelize, loginAs, userWithRole, api } = require('./helpers');
const { test, before, after, describe } = require('node:test');
const assert = require('node:assert/strict');
const integrity = require('../src/services/integrityService');

after(() => sequelize.close());

describe('stock', () => {
  let admin;
  let office;
  let staff;
  let glue;
  let pipe;
  let loose;
  let cash;
  let material;
  const DAY = '2025-06-10';
  const stockOf = async (p) => (await models.Product.findByPk(p.id)).stock_qty;
  const balanceOf = async (a) => (await models.MoneyAccount.findByPk(a.id)).balance;

  before(async () => {
    admin = api(await loginAs());
    office = api(await userWithRole('s_office', 'OFFICE'));
    staff = api(await userWithRole('s_staff', 'STAFF'));
    const product = (code, track) => admin.post('/master/products', { code, name: `${code} (stock)`, kind: 'MATERIAL', unit: 'ອັນ', track_stock: track, min_stock: 20 });
    glue = (await product('ST-GLUE', true)).body;
    pipe = (await product('ST-PIPE', true)).body;
    loose = (await product('ST-LOOSE', false)).body;
    cash = (await admin.post('/master/money-accounts', { name: 'ເງິນສົດ (stock)', type: 'CASH' })).body;
    await admin.post('/money/adjustments', { source: 'OPENING', money_account_id: cash.id, amount: 500000, note: 'ຍອດຍົກມາ' });
    material = await models.ExpenseCategory.findOne({ where: { code: 'MATERIAL' } });
  });

  test('STAFF can look but not change stock or buy', async () => {
    assert.equal((await staff.get('/stock')).status, 200);
    assert.equal((await staff.get('/stock/movements')).status, 200);
    assert.equal((await staff.post('/stock/adjustments', { mode: 'COUNT', product_id: glue.id, qty: 1 })).status, 403);
    assert.equal((await staff.get('/purchases')).status, 403);
    assert.equal((await staff.post('/purchases', {})).status, 403);
  });

  test('opening once, then counts and damage; bad input refused', async () => {
    const open = (body) => office.post('/stock/adjustments', { product_id: glue.id, ...body });
    for (const body of [{ mode: 'OPENING', qty: 0 }, { mode: 'OPENING', qty: -1 }, { mode: 'OPENING', qty: 1.5 }, { mode: 'DAMAGE', qty: 2 }, { mode: 'COUNT', qty: 1, date: '2999-01-01' }, { mode: 'NOPE', qty: 1 }]) {
      assert.equal((await open(body)).status, 400, JSON.stringify(body));
    }
    assert.equal((await office.post('/stock/adjustments', { mode: 'COUNT', product_id: loose.id, qty: 5 })).status, 400);

    assert.equal((await open({ mode: 'OPENING', qty: 100, date: DAY })).body.stock_qty, 100);
    const again = await open({ mode: 'OPENING', qty: 100 });
    assert.equal(again.status, 409);
    assert.equal(again.body.error.code, 'STOCK_OPENING_EXISTS');

    assert.equal((await open({ mode: 'DAMAGE', qty: 5, note: 'ແຕກ' })).body.stock_qty, 95);
    const count = (await open({ mode: 'COUNT', qty: 90, note: 'ນັບທ້າຍເດືອນ' })).body;
    assert.deepEqual([count.stock_qty, count.delta], [90, -5]);
    const before = await models.StockMovement.count({ where: { product_id: glue.id } });
    assert.equal((await open({ mode: 'COUNT', qty: 90 })).body.delta, 0);
    assert.equal(await models.StockMovement.count({ where: { product_id: glue.id } }), before);

    const tooMuch = await open({ mode: 'DAMAGE', qty: 1000, note: 'x' });
    assert.equal(tooMuch.status, 409);
    assert.equal(tooMuch.body.error.code, 'INSUFFICIENT_STOCK');
    assert.equal(await stockOf(glue), 90);

    const moves = (await staff.get(`/stock/movements?product_id=${glue.id}`)).body;
    assert.deepEqual(moves.data.map((x) => [x.type, x.qty]), [['ADJUST', -5], ['DAMAGE', -5], ['OPENING', 100]]);
    const overview = (await staff.get('/stock')).body.data.find((p) => p.id === glue.id);
    assert.equal(overview.low, false);
  });

  test('a purchase adds stock, pays from the account and books one expense', async () => {
    const body = {
      purchased_at: DAY, money_account_id: cash.id, category_id: material.id, total: 1,
      items: [{ product_id: glue.id, qty: 50, unit_cost: 2000 }, { product_id: loose.id, qty: 10, unit_cost: 500 }],
    };
    const bad = [
      { ...body, items: [] },
      { ...body, items: [{ product_id: glue.id, qty: 0, unit_cost: 2000 }] },
      { ...body, items: [{ product_id: glue.id, qty: 1, unit_cost: -1 }] },
      { ...body, items: [{ product_id: glue.id, qty: 1, unit_cost: 0 }] },
      { ...body, items: [body.items[0], body.items[0]] },
      { ...body, purchased_at: '2999-01-01' },
      { ...body, currency: 'THB' },
      { ...body, category_id: 9999 },
    ];
    for (const b of bad) assert.equal((await office.post('/purchases', b)).status, 400, JSON.stringify(b).slice(0, 120));

    const res = await office.post('/purchases', body);
    assert.equal(res.status, 201);
    assert.equal(res.body.total, 105000, 'total from the lines, not from the client');
    assert.match(res.body.purchase_no, /^PR-2025-\d{5}$/);
    assert.equal(await stockOf(glue), 140);
    assert.equal(await stockOf(loose), 0, 'untracked product keeps no stock');
    assert.equal(await balanceOf(cash), 395000);

    const exp = await models.Expense.findOne({ where: { purchase_id: res.body.id } });
    assert.deepEqual([exp.amount, exp.category_id, exp.status, exp.expense_date], [105000, material.id, 'ACTIVE', DAY]);
    const direct = await admin.post(`/expenses/${exp.id}/void`, { reason: 'x' });
    assert.equal(direct.status, 409);
  });

  test('not enough money: nothing is written', async () => {
    const counts = async () => [await models.Purchase.count(), await models.Expense.count(), await stockOf(pipe)];
    const before = await counts();
    const res = await office.post('/purchases', { purchased_at: DAY, money_account_id: cash.id, category_id: material.id, items: [{ product_id: pipe.id, qty: 1000, unit_cost: 1000 }] });
    assert.equal(res.status, 409);
    assert.equal(res.body.error.code, 'INSUFFICIENT_FUNDS');
    assert.deepEqual(await counts(), before);
  });

  test('void takes the stock out, returns the money and voids the expense', async () => {
    const p = (await office.post('/purchases', { purchased_at: DAY, money_account_id: cash.id, category_id: material.id, items: [{ product_id: pipe.id, qty: 30, unit_cost: 1000 }] })).body;
    assert.equal(await stockOf(pipe), 30);
    assert.equal(await balanceOf(cash), 365000);
    assert.equal((await office.post(`/purchases/${p.id}/void`, {})).status, 400, 'reason required');
    const res = await office.post(`/purchases/${p.id}/void`, { reason: 'ຊື້ຜິດ' });
    assert.equal(res.status, 200);
    assert.equal(res.body.status, 'VOID');
    assert.equal(res.body.expense.status, 'VOID');
    assert.equal(await stockOf(pipe), 0);
    assert.equal(await balanceOf(cash), 395000);
    assert.equal((await office.post(`/purchases/${p.id}/void`, { reason: 'again' })).status, 409);
  });

  test('stock already used cannot be voided back out', async () => {
    const cap = await models.Product.findOne({ where: { code: 'CAP' } });
    const start = cap.stock_qty;
    const p = (await office.post('/purchases', { purchased_at: DAY, money_account_id: cash.id, category_id: material.id, items: [{ product_id: cap.id, qty: 10, unit_cost: 300 }] })).body;
    const worker = (await admin.post('/master/employees', { nickname: 'ຄົນລ້າງ (stock)', is_washer: true })).body;
    const batch = await admin.post('/production/batches', { batch_date: DAY, qty_washed: 10, caps_used: start + 10, worker_ids: [worker.id] });
    assert.equal(batch.status, 201);
    const res = await office.post(`/purchases/${p.id}/void`, { reason: 'x' });
    assert.equal(res.status, 409);
    assert.equal(res.body.error.code, 'INSUFFICIENT_STOCK');
    assert.equal((await models.Purchase.findByPk(p.id)).status, 'ACTIVE');
  });

  test('stock and money still agree with their ledgers', async () => {
    assert.deepEqual(await integrity.run(), {});
  });
});
