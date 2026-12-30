// The investors' monthly split: money collected in the month - tank deposits - expenses, by their percentages
const { models, sequelize, loginAs, userWithRole, api } = require('./helpers');
const { test, before, after, describe } = require('node:test');
const assert = require('node:assert/strict');
const { Op } = require('sequelize');

after(() => sequelize.close());

const MAY = '2024-05';
const JUNE = '2024-06';

describe('monthly split between investors', () => {
  let admin;
  let office;
  let cash;
  let bank;
  let partners;
  let companyBefore;
  let first;
  const balance = async (a) => (await models.MoneyAccount.findByPk(a.id)).balance;
  const month = async (p) => (await admin.get(`/profit-splits?period=${p}`)).body;
  const pay = async (customer, sale, amount, at) => {
    const res = await admin.post('/payments', { customer_id: customer.id, amount, method: 'CASH', money_account_id: cash.id, paid_at: `${at}T10:00:00`, allocations: [{ sale_id: sale.id, amount }] });
    assert.equal(res.status, 201, JSON.stringify(res.body));
    return res.body;
  };
  const split = (amount, shares, extra = {}) => admin.post('/profit-splits', {
    period: MAY, split_on: '2024-06-01', amount,
    lines: partners.map((p, i) => ({ partner_id: p.id, expected_amount: shares[i] })), ...extra,
  });

  before(async () => {
    admin = api(await loginAs());
    office = api(await userWithRole('ps_office', 'OFFICE'));
    companyBefore = (await admin.get('/settings/company')).body;
    await admin.patch('/settings/company', { tank_deposit_amount: 50000 });
    const products = (await admin.get('/master/products?limit=100')).body.data;
    const fill = products.find((p) => p.code === 'FILL20');
    const water = products.find((p) => p.code === 'W20');
    cash = (await admin.post('/master/money-accounts', { name: 'ເງິນສົດ (ps)', type: 'CASH' })).body;
    bank = (await admin.post('/master/money-accounts', { name: 'ທະນາຄານ (ps)', type: 'BANK' })).body;
    const agent = (await admin.post('/master/customers', { name: 'ສາຂາ (ps)', category: 'AGENT', bonus_bp: 0 })).body;
    const room = (await admin.post('/master/customers', { name: 'ຫ້ອງເຊົ່າ (ps)', category: 'RETAIL', deposit_required: true })).body;
    await admin.post(`/customers/${agent.id}/prices`, { product_id: fill.id, price: 4000, effective_from: '2024-01-01' });
    await admin.post(`/customers/${room.id}/prices`, { product_id: water.id, price: 13000, effective_from: '2024-01-01' });
    const sale = async (customer, product, qty, day, channel) => {
      const res = await admin.post('/sales', { sale_date: day, shift: 'MORNING', channel, customer_id: customer.id, items: [{ product_id: product.id, qty }] });
      assert.equal(res.status, 201, JSON.stringify(res.body));
      return res.body;
    };
    const april = await sale(agent, fill, 500, '2024-04-20', 'AGENT'); // 2,000,000
    const may = await sale(agent, fill, 1000, '2024-05-10', 'AGENT'); // 4,000,000
    const rent = await sale(room, water, 2, '2024-05-11', 'WEEKEND'); // 26,000 water + 100,000 deposit
    await pay(agent, april, 1000000, '2024-05-05'); // an April debt collected in May
    await pay(agent, may, 3000000, '2024-05-31');
    await pay(room, rent, 50000, '2024-05-11'); // 26,000 water, then 24,000 of the deposit
    await pay(agent, may, 1000000, '2024-06-01'); // the rest of the May bill, collected in June
    await pay(room, rent, 76000, '2024-06-02'); // deposit only
    const cat = (await admin.get('/master/expense-categories?limit=100')).body.data.find((c) => !['WASH', 'PAYROLL'].includes(c.code));
    const exp = await admin.post('/expenses', { expense_date: '2024-05-20', category_id: cat.id, amount: 600500, money_account_id: cash.id, description: 'ໄຟຟ້າ (ps)' });
    assert.equal(exp.status, 201, JSON.stringify(exp.body));
  });
  after(() => admin.patch('/settings/company', { tank_deposit_amount: companyBefore.tank_deposit_amount }));

  test('only money collected in the month counts; deposits stay out; old debts count when paid', async () => {
    const m = await month(MAY);
    assert.deepEqual([m.collected, m.deposits, m.expenses, m.available, m.split, m.left], [4050000, 24000, 600500, 3425500, 0, 3425500]);
    const j = await month(JUNE);
    assert.deepEqual([j.collected, j.deposits, j.expenses, j.available], [1076000, 76000, 0, 1000000]);
  });

  test('partners must add up to 100%', async () => {
    const set = (rows) => admin.put('/profit-splits/partners', { partners: rows });
    const short = await set([{ name: 'A (ps)', share_bp: 6000 }, { name: 'B (ps)', share_bp: 3900 }]);
    assert.deepEqual([short.status, short.body.error.code], [400, 'SHARES_NOT_FULL']);
    const twice = await set([{ name: 'A (ps)', share_bp: 6000 }, { name: 'A (ps)', share_bp: 4000 }]);
    assert.equal(twice.body.error.code, 'PARTNER_TWICE');
    const ok = await set([{ name: 'A (ps)', share_bp: 6000 }, { name: 'B (ps)', share_bp: 4000 }]);
    assert.equal(ok.status, 200, JSON.stringify(ok.body));
    partners = ok.body;
    assert.deepEqual(partners.map((p) => p.share_bp), [6000, 4000]);
  });

  test('a split pays whole thousands from the accounts and is not an expense', () => alone(async () => {
    const had = await balance(cash);
    const profit = async () => (await admin.get('/reports/profit?date_from=2024-05-01&date_to=2024-05-31')).body;
    const profitBefore = await profit();
    const over = await split(3426000, [2055000, 1370000]);
    assert.deepEqual([over.status, over.body.error.code, over.body.error.details.left], [409, 'SPLIT_OVER', 3425500], JSON.stringify(over.body));
    const stale = await split(3425500, [2055000, 1300000]);
    assert.deepEqual([stale.status, stale.body.error.code], [409, 'AMOUNT_CHANGED']);
    const res = await split(3425500, [2055000, 1370000]);
    assert.equal(res.status, 201, JSON.stringify(res.body));
    first = res.body;
    assert.match(first.split_no, /^PS-2024-/);
    assert.deepEqual([first.total, first.collected, first.deposits, first.expenses], [3425000, 4050000, 24000, 600500]);
    assert.deepEqual(first.lines.map((l) => [l.partner.name, l.amount]), [['A (ps)', 2055000], ['B (ps)', 1370000]]);
    assert.equal(await balance(cash), had - 3425000);
    const m = await month(MAY);
    assert.deepEqual([m.split, m.left, m.splits.length], [3425000, 500, 1]);
    assert.deepEqual(await profit(), profitBefore);
    const again = await split(3425500, [2055000, 1370000]);
    assert.equal(again.body.error.code, 'SPLIT_OVER');
  }));

  // The other test files leave accounts behind: park them so only these two hold money
  const alone = async (fn) => {
    const others = await models.MoneyAccount.findAll({ where: { is_active: true, id: { [Op.notIn]: [cash.id, bank.id] } } });
    const ids = others.map((a) => a.id);
    await models.MoneyAccount.update({ is_active: false }, { where: { id: ids } });
    try { await fn(); } finally { await models.MoneyAccount.update({ is_active: true }, { where: { id: ids } }); }
  };
  const june = (amount, shares) => ({ period: JUNE, split_on: '2024-06-30', amount, lines: partners.map((p, i) => ({ partner_id: p.id, expected_amount: shares[i] })) });

  test('no account is asked for: cash goes first, then the bank; void puts each back', () => alone(async () => {
    // leave 700,000 in cash and 300,000 in the bank for a 1,000,000 split
    const had = await balance(cash);
    await admin.post('/money/adjustments', { source: 'ADJUST', money_account_id: cash.id, amount: 700000 - had, note: 'ທົດສອບ' });
    await admin.post('/money/adjustments', { source: 'OPENING', money_account_id: bank.id, amount: 299000, note: 'ທົດສອບ' });
    const short = await admin.post('/profit-splits', june(1000000, [600000, 400000]));
    assert.deepEqual([short.status, short.body.error.code, short.body.error.details.balance], [409, 'SPLIT_NO_MONEY', 999000]);
    assert.deepEqual([await balance(cash), await balance(bank), (await month(JUNE)).split], [700000, 299000, 0]);
    await admin.post('/money/adjustments', { source: 'ADJUST', money_account_id: bank.id, amount: 1000, note: 'ທົດສອບ' });
    const res = await admin.post('/profit-splits', june(1000000, [600000, 400000]));
    assert.equal(res.status, 201, JSON.stringify(res.body));
    assert.deepEqual([await balance(cash), await balance(bank)], [0, 0]);
    const moves = await models.MoneyMovement.findAll({ where: { ref_table: 'profit_splits', ref_id: res.body.id }, order: [['id', 'ASC']] });
    assert.deepEqual(moves.map((x) => [x.money_account_id, x.amount]), [[cash.id, -600000], [cash.id, -100000], [bank.id, -300000]]);
    assert.equal((await admin.post(`/profit-splits/${res.body.id}/void`, { reason: 'x' })).status, 200);
    assert.deepEqual([await balance(cash), await balance(bank)], [700000, 300000]);
  }));

  test('two splits at the same time: one wins', () => alone(async () => {
    const body = { period: JUNE, split_on: '2024-06-30', amount: 1000000, lines: [{ partner_id: partners[0].id, expected_amount: 600000 }, { partner_id: partners[1].id, expected_amount: 400000 }] };
    const both = await Promise.all([admin.post('/profit-splits', body), admin.post('/profit-splits', body)]);
    assert.deepEqual(both.map((r) => r.status).sort(), [201, 409]);
    assert.equal((await month(JUNE)).left, 0);
  }));

  test('void gives the money back once; the shares used stay on the split', async () => {
    const had = await balance(cash);
    assert.equal((await admin.post(`/profit-splits/${first.id}/void`, {})).status, 400);
    const v = await admin.post(`/profit-splits/${first.id}/void`, { reason: 'ຜິດ' });
    assert.equal(v.status, 200, JSON.stringify(v.body));
    assert.equal(await balance(cash), had + 3425000);
    assert.equal((await admin.post(`/profit-splits/${first.id}/void`, { reason: 'x' })).body.error.code, 'ALREADY_VOID');
    assert.equal((await month(MAY)).left, 3425500);
    const kept = await admin.put('/profit-splits/partners', { partners: [{ id: partners[0].id, name: 'A (ps)', share_bp: 10000 }] });
    assert.deepEqual(kept.body.map((p) => p.id), [partners[0].id]);
    const old = (await month(MAY)).splits[0];
    assert.deepEqual([old.status, old.lines.map((l) => l.share_bp)], ['VOID', [6000, 4000]]);
  });

  test('dates and rights', async () => {
    const one = (extra) => admin.post('/profit-splits', { period: MAY, split_on: '2024-06-01', amount: 100000, lines: [{ partner_id: partners[0].id, expected_amount: 100000 }], ...extra });
    assert.equal((await one({ split_on: '2024-04-30' })).body.error.code, 'SPLIT_BEFORE_MONTH');
    assert.equal((await one({ split_on: '2999-01-01' })).body.error.code, 'FUTURE_DATE');
    assert.equal((await one({ amount: 999 })).status, 400);
    assert.equal((await admin.get('/profit-splits?period=2999-01')).status, 400);
    assert.equal((await office.get(`/profit-splits?period=${MAY}`)).status, 403);
    assert.equal((await office.post('/profit-splits', {})).status, 403);
    assert.equal((await office.put('/profit-splits/partners', { partners: [] })).status, 403);
    assert.equal((await office.post(`/profit-splits/${first.id}/void`, { reason: 'x' })).status, 403);
  });
});
