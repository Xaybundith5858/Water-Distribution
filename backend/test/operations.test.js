// Washing wages, money per holder, transfers, cash counts and expenses.
// Wage numbers follow the logbook: 1,000 kip per tank split equally among workers present.
const { models, sequelize, loginAs, userWithRole, api } = require('./helpers');
const { test, before, after, describe } = require('node:test');
const assert = require('node:assert/strict');

after(() => sequelize.close());

describe('production and money', () => {
  let admin;
  let staff;
  let workers;
  const reload = async (model, id) => (await model.findByPk(id)).get({ plain: true });

  before(async () => {
    admin = api(await loginAs());
    staff = api(await userWithRole('o_staff', 'STAFF'));
    workers = [];
    for (const nickname of ['ແກ້ວ', 'ບົວ', 'ສົມ', 'ນ້ອຍ']) {
      workers.push((await admin.post('/master/employees', { nickname: `${nickname} (ops)`, is_washer: true })).body);
    }
  });

  test('536 tanks, 4 workers: 134,000 each', async () => {
    const res = await staff.post('/production/batches', { batch_date: '2026-08-10', qty_washed: 536, worker_ids: workers.map((w) => w.id) });
    assert.equal(res.status, 201, JSON.stringify(res.body));
    assert.equal(res.body.rate, 1000);
    assert.equal(res.body.wage_total, 536000);
    assert.deepEqual(res.body.workers.map((w) => w.wage_amount), [134000, 134000, 134000, 134000]);
    assert.deepEqual(res.body.workers.map((w) => w.share_qty_x100), [13400, 13400, 13400, 13400]);
  });

  test('446 tanks, 3 workers: leftover kip goes to the first listed', async () => {
    const ids = [workers[2].id, workers[0].id, workers[1].id];
    const res = await admin.post('/production/batches', { batch_date: '2026-08-11', shift: 'MORNING', qty_washed: 446, worker_ids: ids });
    assert.deepEqual(res.body.workers.map((w) => [w.employee_id, w.wage_amount, w.share_qty_x100]), [
      [ids[0], 148667, 14867], [ids[1], 148667, 14867], [ids[2], 148666, 14866],
    ]);
    const sum = res.body.workers.reduce((s, w) => s + w.wage_amount, 0);
    assert.equal(sum, 446000);
  });

  test('counted per person: each is paid for their own tanks', async () => {
    const res = await admin.post('/production/batches', { batch_date: '2026-07-20', workers: [{ employee_id: workers[0].id, qty: 120 }, { employee_id: workers[1].id, qty: 85 }] });
    assert.equal(res.status, 201, JSON.stringify(res.body));
    assert.deepEqual([res.body.qty_washed, res.body.wage_total], [205, 205000]);
    assert.deepEqual(res.body.workers.map((w) => [w.employee_id, w.share_qty_x100, w.wage_amount]), [[workers[0].id, 12000, 120000], [workers[1].id, 8500, 85000]]);
    const wages = await admin.get('/production/wages?period=2026-07');
    assert.equal(wages.body.workers.find((w) => w.employee_id === workers[1].id).wage_amount, 85000);
    // A person without a count, or listed twice, is refused
    assert.equal((await admin.post('/production/batches', { batch_date: '2026-07-20', workers: [{ employee_id: workers[0].id }] })).status, 400);
    assert.equal((await admin.post('/production/batches', { batch_date: '2026-07-20', workers: [{ employee_id: workers[0].id, qty: 1 }, { employee_id: workers[0].id, qty: 2 }] })).status, 400);
    // One person over 100,000, or a per-person total over 100,000, is refused like a typing slip
    const before = await models.ProductionBatch.count();
    assert.equal((await admin.post('/production/batches', { batch_date: '2026-07-20', workers: [{ employee_id: workers[0].id, qty: 300000000 }] })).status, 400);
    const sum = await admin.post('/production/batches', { batch_date: '2026-07-20', workers: [{ employee_id: workers[0].id, qty: 60000 }, { employee_id: workers[1].id, qty: 60000 }] });
    assert.deepEqual([sum.status, sum.body.error.details.field], [400, 'workers']);
    assert.equal(await models.ProductionBatch.count(), before);
  });

  test('caps beyond stock roll back the whole batch', async () => {
    const before = await models.ProductionBatch.count();
    const res = await admin.post('/production/batches', { batch_date: '2026-08-12', qty_washed: 10, caps_used: 10, worker_ids: [workers[0].id] });
    assert.equal(res.status, 409);
    assert.equal(res.body.error.code, 'INSUFFICIENT_STOCK');
    assert.equal(await models.ProductionBatch.count(), before);
  });

  test('bad batches are rejected', async () => {
    assert.equal((await admin.post('/production/batches', { batch_date: '2026-08-12', qty_washed: 10, worker_ids: [] })).status, 400);
    assert.equal((await admin.post('/production/batches', { batch_date: '2026-08-12', qty_washed: 10, worker_ids: [workers[0].id, workers[0].id] })).status, 400);
    assert.equal((await admin.post('/production/batches', { batch_date: '2026-08-12', qty_washed: 0, worker_ids: [workers[0].id] })).status, 400);
    assert.equal((await admin.post('/production/batches', { batch_date: '2026-08-12', qty_washed: 5, worker_ids: [999999] })).status, 400);
  });

  test('reconcile and monthly wages; void drops the batch from both', async () => {
    const rec = await admin.get('/production/reconcile?date_from=2026-08-10&date_to=2026-08-11');
    assert.equal(rec.status, 200);
    assert.deepEqual(rec.body.days.map((d) => [d.date, d.washed, d.tanks_out, d.diff]), [['2026-08-10', 536, 0, 536], ['2026-08-11', 446, 0, 446]]);

    const wages = await admin.get('/production/wages?period=2026-08');
    const first = wages.body.workers.find((w) => w.employee_id === workers[0].id);
    assert.equal(first.wage_amount, 134000 + 148667);
    assert.equal((await staff.get('/production/wages?period=2026-08')).status, 403);

    const list = await admin.get('/production/batches?date_from=2026-08-11&date_to=2026-08-11');
    const v = await admin.post(`/production/batches/${list.body.data[0].id}/void`, { reason: 'ນັບຜິດ' });
    assert.equal(v.body.status, 'VOID');
    const after = await admin.get('/production/reconcile?date_from=2026-08-10&date_to=2026-08-11');
    assert.deepEqual(after.body.totals, { washed: 536, tanks_out: 0, tanks_water: 0, diff: 536 });
    assert.equal((await staff.post(`/production/batches/${list.body.data[0].id}/void`, { reason: 'x' })).status, 409);
  });

  describe('money', () => {
    let mother;
    let pop;
    let bank;
    before(async () => {
      mother = (await admin.post('/master/money-accounts', { name: 'ເງິນສົດ ແມ່ຕິມ (ops)', type: 'CASH' })).body;
      pop = (await admin.post('/master/money-accounts', { name: 'ເງິນສົດ ປ໋ອບ (ops)', type: 'CASH' })).body;
      bank = (await admin.post('/master/money-accounts', { name: 'BCEL ຂຽວ (ops)', type: 'BANK' })).body;
    });

    test('opening balance once per account', async () => {
      const res = await admin.post('/money/adjustments', { source: 'OPENING', money_account_id: mother.id, amount: 1000000, note: 'ເງິນສົດຍົກມາ' });
      assert.equal(res.status, 201);
      assert.equal(res.body.balance, 1000000);
      const again = await admin.post('/money/adjustments', { source: 'OPENING', money_account_id: mother.id, amount: 1, note: 'x' });
      assert.equal(again.status, 409);
      assert.equal((await admin.post('/money/adjustments', { source: 'ADJUST', money_account_id: mother.id, amount: 0, note: 'x' })).status, 400);
    });

    test('hand-over between holders, never more than held', async () => {
      const res = await admin.post('/money/transfers', { from_account_id: mother.id, to_account_id: pop.id, amount: 300000, note: 'ໃຫ້ປ໋ອບໄປຊື້ຂອງ' });
      assert.equal(res.status, 201, JSON.stringify(res.body));
      assert.match(res.body.transfer_no, /^MT-/);
      assert.equal((await reload(models.MoneyAccount, mother.id)).balance, 700000);
      assert.equal((await reload(models.MoneyAccount, pop.id)).balance, 300000);
      const over = await admin.post('/money/transfers', { from_account_id: pop.id, to_account_id: bank.id, amount: 300001 });
      assert.equal(over.status, 409);
      assert.equal(over.body.error.code, 'INSUFFICIENT_FUNDS');
      assert.equal((await admin.post('/money/transfers', { from_account_id: pop.id, to_account_id: pop.id, amount: 1 })).status, 400);
    });

    test('expense out of a holder, then void puts it back', async () => {
      const fuel = await models.ExpenseCategory.findOne({ where: { code: 'FUEL' } });
      const res = await admin.post('/expenses', { expense_date: '2026-08-12', category_id: fuel.id, amount: 50000, money_account_id: pop.id, description: 'ນ້ຳມັນລົດສົ່ງນ້ຳ' });
      assert.equal(res.status, 201, JSON.stringify(res.body));
      assert.equal((await reload(models.MoneyAccount, pop.id)).balance, 250000);
      const thb = await admin.post('/expenses', { expense_date: '2026-08-12', category_id: fuel.id, amount: 70000, currency: 'THB', money_account_id: pop.id, description: 'x' });
      assert.equal(thb.status, 400, 'THB needs foreign_amount');
      const v = await admin.post(`/expenses/${res.body.id}/void`, { reason: 'ບັນທຶກຊ້ຳ' });
      assert.equal(v.body.status, 'VOID');
      assert.equal((await reload(models.MoneyAccount, pop.id)).balance, 300000);
      assert.equal((await admin.post(`/expenses/${res.body.id}/void`, { reason: 'x' })).status, 409);
    });

    test('cash count records the gap without changing the balance', async () => {
      const res = await admin.post('/money/cash-counts', { money_account_id: pop.id, counted_amount: 290000 });
      assert.equal(res.status, 201);
      assert.deepEqual([res.body.system_balance, res.body.counted_amount, res.body.diff], [300000, 290000, -10000]);
      assert.equal((await reload(models.MoneyAccount, pop.id)).balance, 300000);
      assert.equal((await admin.post('/money/cash-counts', { money_account_id: bank.id, counted_amount: 0 })).status, 400);
    });

    test('voiding a transfer reverses both sides; summary and ledger agree', async () => {
      const tr = (await admin.get(`/money/transfers?account_id=${pop.id}`)).body.data[0];
      const v = await admin.post(`/money/transfers/${tr.id}/void`, { reason: 'ຄືນເງິນ' });
      assert.equal(v.status, 200);
      assert.equal((await reload(models.MoneyAccount, pop.id)).balance, 0);
      assert.equal((await reload(models.MoneyAccount, mother.id)).balance, 1000000);

      const moves = await admin.get(`/money/accounts/${mother.id}/movements`);
      assert.deepEqual(moves.body.data.map((x) => x.amount).sort((a, b) => a - b), [-300000, 300000, 1000000]);
      // newest first; each row carries the balance right after it, the top one equals the account balance
      const rows = moves.body.data;
      assert.equal(rows[0].balance_after, 1000000);
      for (let i = 0; i < rows.length - 1; i += 1) assert.equal(rows[i].balance_after - rows[i].amount, rows[i + 1].balance_after);
      assert.equal(rows[rows.length - 1].balance_after, rows[rows.length - 1].amount);
      // a page further down still counts every older entry
      const page2 = (await admin.get(`/money/accounts/${mother.id}/movements?limit=1&page=2`)).body.data[0];
      assert.equal(page2.balance_after, rows[1].balance_after);
      const sum = await admin.get('/money/summary');
      const row = sum.body.accounts.find((a) => a.id === mother.id);
      assert.equal(row.balance, 1000000);
      assert.equal(sum.body.totals.all, sum.body.totals.cash + sum.body.totals.bank);
    });

    test('staff cannot see or move money', async () => {
      assert.equal((await staff.get('/money/summary')).status, 403);
      assert.equal((await staff.post('/money/transfers', { from_account_id: mother.id, to_account_id: pop.id, amount: 1 })).status, 403);
      assert.equal((await staff.get('/expenses')).status, 403);
      const accounts = await staff.get('/master/money-accounts?limit=200');
      assert.equal(accounts.status, 200);
      assert.ok(accounts.body.data.every((a) => a.balance === undefined), 'balance hidden without money.view');
    });
  });
});
