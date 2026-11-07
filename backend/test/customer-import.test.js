// Customers from a spreadsheet: every row checked, then all saved or none
const { models, sequelize, loginAs, userWithRole, api } = require('./helpers');
const { test, before, after, describe } = require('node:test');
const assert = require('node:assert/strict');

after(() => sequelize.close());

describe('customer import', () => {
  let admin;
  let staff;
  let original;
  before(async () => {
    admin = api(await loginAs());
    staff = api(await userWithRole('ci_staff', 'STAFF'));
    const prov = (await admin.post('/master/areas', { level: 'PROVINCE', name: 'ແຂວງ (ci)' })).body;
    const dA = (await admin.post('/master/areas', { level: 'DISTRICT', name: 'ເມືອງ A (ci)', parent_id: prov.id })).body;
    const dB = (await admin.post('/master/areas', { level: 'DISTRICT', name: 'ເມືອງ B (ci)', parent_id: prov.id })).body;
    await admin.post('/master/areas', { level: 'VILLAGE', name: 'ບ້ານ ໜຶ່ງ (ci)', parent_id: dA.id });
    // Same village name in two districts: the district is needed to tell them apart
    await admin.post('/master/areas', { level: 'VILLAGE', name: 'ບ້ານ ຊ້ຳ (ci)', parent_id: dA.id });
    await admin.post('/master/areas', { level: 'VILLAGE', name: 'ບ້ານ ຊ້ຳ (ci)', parent_id: dB.id });
    original = (await admin.get('/settings/company')).body;
    await admin.patch('/settings/company', { tank_deposit_amount: 50000 });
  });
  after(async () => {
    await admin.patch('/settings/company', { tank_deposit_amount: original.tank_deposit_amount });
  });

  const good = [
    { line: 2, name: 'ຕົວແທນ ນຳເຂົ້າ (ci)', category: 'AGENT', phone: '020 1111 0001', bonus_bp: 1200 },
    { line: 3, name: 'ຫ້ອງເຊົ່າ ນຳເຂົ້າ (ci)', category: 'RETAIL', village: 'ບ້ານ ໜຶ່ງ (ci)', delivery_seq: 1, deposit_required: true, opening_tanks: 6 },
    { line: 4, name: 'ບ້ານ ນຳເຂົ້າ (ci)', category: 'RETAIL', district: 'ເມືອງ B (ci)', village: 'ບ້ານ ຊ້ຳ (ci)', opening_tanks: 2 },
  ];

  test('only who manages customers may import', async () => {
    assert.equal((await staff.post('/customers/import', { rows: good, dry_run: true })).status, 403);
  });

  test('every bad row is reported with its line, and nothing is saved', async () => {
    const before = await models.Customer.count();
    const rows = [
      ...good,
      { line: 5, name: '', category: 'RETAIL' },
      { line: 6, name: 'ບໍ່ມີບ້ານ (ci)', category: 'RETAIL', village: 'ບໍ່ມີ' },
      { line: 7, name: 'ບ້ານຊ້ຳ ບໍ່ບອກເມືອງ (ci)', category: 'RETAIL', village: 'ບ້ານ ຊ້ຳ (ci)' },
      { line: 8, name: 'ຕົວແທນ ມີຕຸກ (ci)', category: 'AGENT', opening_tanks: 3 },
      { line: 9, name: 'ຫ້ອງເຊົ່າ ນຳເຂົ້າ (ci)', category: 'RETAIL' },
      { line: 10, name: 'ເບີຊ້ຳ (ci)', category: 'RETAIL', phone: '020 1111 0001' },
      { line: 11, name: 'ຕຸກຜິດ (ci)', category: 'RETAIL', opening_tanks: 1.5 },
      { line: 12, name: 'ປະເພດຜິດ (ci)', category: 'SHOP' },
    ];
    const dry = await admin.post('/customers/import', { rows, dry_run: true });
    assert.equal(dry.status, 200, JSON.stringify(dry.body));
    assert.deepEqual([dry.body.total, dry.body.valid, dry.body.invalid], [11, 3, 8]);
    const codes = Object.fromEntries(dry.body.rows.filter((r) => r.errors.length).map((r) => [r.line, r.errors.map((e) => e.code)]));
    assert.deepEqual(codes, {
      5: ['INVALID'], 6: ['VILLAGE_NOT_FOUND'], 7: ['VILLAGE_AMBIGUOUS'], 8: ['AGENT_TANKS'],
      9: ['NAME_TWICE'], 10: ['PHONE_TWICE'], 11: ['INVALID'], 12: ['INVALID'],
    });
    const real = await admin.post('/customers/import', { rows });
    assert.equal(real.status, 400);
    assert.equal(real.body.error.details.rows.length, 8);
    assert.equal(await models.Customer.count(), before);
  });

  test('a clean file saves every row with system codes, places and opening tanks', async () => {
    const dry = await admin.post('/customers/import', { rows: good, dry_run: true });
    assert.deepEqual([dry.body.valid, dry.body.invalid], [3, 0]);
    const res = await admin.post('/customers/import', { rows: good });
    assert.equal(res.status, 201, JSON.stringify(res.body));
    assert.equal(res.body.codes.length, 3);
    const [agent, room, home] = await Promise.all(good.map((g) => models.Customer.findOne({ where: { name: g.name }, include: ['villageArea'] })));
    assert.equal(agent.code, res.body.codes[0]);
    assert.match(agent.code, /^A\d{3}$/);
    assert.equal(agent.bonus_bp, 1200);
    assert.deepEqual([room.tanks_held, room.deposit_balance, room.villageArea.name], [6, 300000, 'ບ້ານ ໜຶ່ງ (ci)']);
    assert.deepEqual([home.tanks_held, home.deposit_balance], [2, 0]);
    // The same file again: every name is already there
    const again = await admin.post('/customers/import', { rows: good, dry_run: true });
    assert.equal(again.body.invalid, 3);
    assert.ok(again.body.rows.every((r) => r.errors.some((e) => e.code === 'NAME_EXISTS')));
  });

  test('row count is limited', async () => {
    assert.equal((await admin.post('/customers/import', { rows: [] })).status, 400);
    assert.equal((await admin.post('/customers/import', { rows: Array.from({ length: 2001 }, (_, i) => ({ name: `x${i}`, category: 'RETAIL' })), dry_run: true })).status, 400);
  });
});
