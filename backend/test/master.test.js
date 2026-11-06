const { models, sequelize, loginAs, userWithRole, api } = require('./helpers');
const { test, before, after, describe } = require('node:test');
const assert = require('node:assert/strict');

after(() => sequelize.close());

describe('master data', () => {
  let admin;
  let staff;
  let office;
  before(async () => {
    admin = api(await loginAs());
    staff = api(await userWithRole('m_staff', 'STAFF'));
    office = api(await userWithRole('m_office', 'OFFICE'));
  });

  test('customer gets an auto code by category and is audited', async () => {
    const agent = await admin.post('/master/customers', { name: 'ອ້າຍກອງ (master)', category: 'AGENT', bonus_bp: 1200 });
    assert.equal(agent.status, 201, JSON.stringify(agent.body));
    assert.match(agent.body.code, /^A\d{3}$/);
    const retail = await admin.post('/master/customers', { name: 'ຮ້ານບ້ານນາ', category: 'RETAIL' });
    assert.match(retail.body.code, /^C\d{3}$/);
    const log = await models.AuditLog.findOne({ where: { table_name: 'customers', record_id: agent.body.id, action: 'CREATE' } });
    assert.ok(log);
  });

  test('bad input is rejected with the field name', async () => {
    const res = await admin.post('/master/customers', { name: 'x', category: 'VIP' });
    assert.equal(res.status, 400);
    assert.match(res.body.error.message, /category/);
    const neg = await admin.post('/master/products', { code: 'NEG', name: 'n', unit: 'u', kind: 'WATER', sale_price: -5 });
    assert.equal(neg.status, 400);
    const frac = await admin.post('/master/products', { code: 'FRA', name: 'n', unit: 'u', kind: 'WATER', sale_price: 3500.5 });
    assert.equal(frac.status, 400);
  });

  test('unknown entity is 404, no token is 401', async () => {
    assert.equal((await admin.get('/master/secrets')).status, 404);
    assert.equal((await api('bad').get('/master/customers')).status, 401);
  });

  test('staff can read customers but not change them', async () => {
    assert.equal((await staff.get('/master/customers')).status, 200);
    assert.equal((await staff.post('/master/customers', { name: 'x', category: 'RETAIL' })).status, 403);
    assert.equal((await staff.post('/master/money-accounts', { name: 'x', type: 'CASH' })).status, 403);
  });

  test('salary is hidden without payroll.manage', async () => {
    const emp = await admin.post('/master/employees', { nickname: 'ຕຸ້ຍ', monthly_salary: 2000000, is_washer: true });
    assert.equal(emp.status, 201);
    assert.equal(emp.body.monthly_salary, 2000000);
    const seen = await office.get(`/master/employees/${emp.body.id}`);
    assert.equal(seen.status, 200);
    assert.equal(seen.body.monthly_salary, undefined);
  });

  test('search, inactive filter and paging', async () => {
    const res = await admin.get('/master/customers?q=ຮ້ານບ້ານນາ');
    assert.equal(res.body.total, 1);
    const c = res.body.data[0];
    await admin.patch(`/master/customers/${c.id}`, { is_active: false });
    assert.equal((await admin.get('/master/customers?q=ຮ້ານບ້ານນາ')).body.total, 0);
    assert.equal((await admin.get('/master/customers?q=ຮ້ານບ້ານນາ&active=false')).body.total, 1);
    const paged = await admin.get('/master/expense-categories?limit=3&page=2');
    assert.equal(paged.body.limit, 3);
    assert.equal(paged.body.page, 2);
    assert.equal(paged.body.data.length, 3);
  });

  test('system expense category code cannot change; money account with balance cannot close', async () => {
    const cats = await admin.get('/master/expense-categories?q=FUEL');
    const fuel = cats.body.data.find((x) => x.code === 'FUEL');
    assert.equal((await admin.patch(`/master/expense-categories/${fuel.id}`, { code: 'GAS' })).status, 409);
    assert.equal((await admin.patch(`/master/expense-categories/${fuel.id}`, { name: 'ນ້ຳມັນລົດ' })).status, 200);

    const acc = await admin.post('/master/money-accounts', { name: 'ເງິນສົດ (master)', type: 'CASH' });
    await admin.post('/money/adjustments', { source: 'OPENING', money_account_id: acc.body.id, amount: 5000, note: 'ທົດສອບ' });
    assert.equal((await admin.patch(`/master/money-accounts/${acc.body.id}`, { is_active: false })).status, 409);
  });

  test('customer price: history by date, same date replaces', async () => {
    const cust = (await admin.post('/master/customers', { name: 'ລູກຄ້າລາຄາ', category: 'AGENT', bonus_bp: 1200 })).body;
    const fill = await models.Product.findOne({ where: { code: 'FILL20' } });
    assert.equal((await admin.post(`/customers/${cust.id}/prices`, { product_id: fill.id, price: 3000, effective_from: '2026-01-01' })).status, 201);
    await admin.post(`/customers/${cust.id}/prices`, { product_id: fill.id, price: 3500, effective_from: '2026-06-01' });
    await admin.post(`/customers/${cust.id}/prices`, { product_id: fill.id, price: 3600, effective_from: '2026-06-01' });
    const list = await admin.get(`/customers/${cust.id}/prices`);
    assert.deepEqual(list.body.data.map((p) => [p.effective_from, p.price]), [['2026-06-01', 3600], ['2026-01-01', 3000]]);

    const chem = await models.Product.findOne({ where: { code: 'CHEM' } });
    assert.equal((await admin.post(`/customers/${cust.id}/prices`, { product_id: chem.id, price: 1, effective_from: '2026-01-01' })).status, 400);
    assert.equal((await staff.post(`/customers/${cust.id}/prices`, { product_id: fill.id, price: 1, effective_from: '2026-01-01' })).status, 403);
  });
});
