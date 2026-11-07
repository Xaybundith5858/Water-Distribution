// Customers from a spreadsheet: every row checked, then all saved or none; batches can be undone;
// possible duplicates listed
const { models, sequelize, loginAs, userWithRole, api } = require('./helpers');
const { test, before, after, describe } = require('node:test');
const assert = require('node:assert/strict');

after(() => sequelize.close());

describe('customer import', () => {
  let admin;
  let staff;
  let original;
  let vilOne;
  before(async () => {
    admin = api(await loginAs());
    staff = api(await userWithRole('ci_staff', 'STAFF'));
    const prov = (await admin.post('/master/areas', { level: 'PROVINCE', name: 'ແຂວງ (ci)' })).body;
    const dA = (await admin.post('/master/areas', { level: 'DISTRICT', name: 'ເມືອງ A (ci)', parent_id: prov.id })).body;
    const dB = (await admin.post('/master/areas', { level: 'DISTRICT', name: 'ເມືອງ B (ci)', parent_id: prov.id })).body;
    vilOne = (await admin.post('/master/areas', { level: 'VILLAGE', name: 'ບ້ານ ໜຶ່ງ (ci)', parent_id: dA.id })).body;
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
  const codesOf = (rows, kind) => Object.fromEntries(rows.filter((r) => r[kind].length).map((r) => [r.line, r[kind].map((e) => e.code)]));

  test('only who manages customers may import or undo', async () => {
    assert.equal((await staff.post('/customers/import', { rows: good, dry_run: true })).status, 403);
    assert.equal((await staff.get('/customers/import-batches')).status, 403);
  });

  test('bad rows are reported with their line and nothing is saved; a shared name only warns', async () => {
    const before = await models.Customer.count();
    const rows = [
      ...good,
      { line: 5, name: '', category: 'RETAIL' },
      { line: 6, name: 'ບໍ່ມີບ້ານ (ci)', category: 'RETAIL', village: 'ບໍ່ມີ' },
      { line: 7, name: 'ບ້ານຊ້ຳ ບໍ່ບອກເມືອງ (ci)', category: 'RETAIL', village: 'ບ້ານ ຊ້ຳ (ci)' },
      { line: 8, name: 'ຕົວແທນ ມີຕຸກ (ci)', category: 'AGENT', opening_tanks: 3 },
      { line: 9, name: 'ຫ້ອງເຊົ່າ ນຳເຂົ້າ (ci)', category: 'RETAIL' },
      // the same number written another way, and the Excel cell that lost its leading 0
      { line: 10, name: 'ເບີຊ້ຳ (ci)', category: 'RETAIL', phone: '+856 20 1111 0001' },
      { line: 11, name: 'ຕຸກຜິດ (ci)', category: 'RETAIL', opening_tanks: 1.5 },
      { line: 12, name: 'ປະເພດຜິດ (ci)', category: 'SHOP' },
    ];
    const dry = await admin.post('/customers/import', { rows, dry_run: true });
    assert.equal(dry.status, 200, JSON.stringify(dry.body));
    assert.deepEqual([dry.body.total, dry.body.valid, dry.body.invalid], [11, 3, 8]);
    assert.deepEqual(codesOf(dry.body.rows, 'errors'), {
      2: ['PHONE_TWICE'], 5: ['INVALID'], 6: ['VILLAGE_NOT_FOUND'], 7: ['VILLAGE_AMBIGUOUS'], 8: ['AGENT_TANKS'],
      10: ['PHONE_TWICE'], 11: ['INVALID'], 12: ['INVALID'],
    });
    // Two rows with one name: both warned, neither blocked
    assert.deepEqual(codesOf(dry.body.rows, 'warnings'), { 3: ['NAME_TWICE'], 9: ['NAME_TWICE'] });
    assert.deepEqual(dry.body.rows.find((r) => r.line === 3).warnings[0].lines, [9]);
    const real = await admin.post('/customers/import', { rows });
    assert.equal(real.status, 400);
    assert.equal(real.body.error.details.rows.length, 8);
    assert.equal(await models.Customer.count(), before);
  });

  let batchId;
  test('a clean file saves every row as one batch with system codes, places and opening tanks', async () => {
    const res = await admin.post('/customers/import', { rows: good, file_name: 'ລູກຄ້າ.xlsx' });
    assert.equal(res.status, 201, JSON.stringify(res.body));
    batchId = res.body.batch_id;
    assert.equal(res.body.codes.length, 3);
    const [agent, room, home] = await Promise.all(good.map((g) => models.Customer.findOne({ where: { name: g.name }, include: ['villageArea'] })));
    assert.match(agent.code, /^A\d{3}$/);
    assert.deepEqual([agent.bonus_bp, agent.import_batch_id], [1200, batchId]);
    assert.deepEqual([room.tanks_held, room.deposit_balance, room.villageArea.name], [6, 300000, 'ບ້ານ ໜຶ່ງ (ci)']);
    assert.deepEqual([home.tanks_held, home.deposit_balance], [2, 0]);
    // The same file again: phones block, names only warn (with the codes already there)
    const again = (await admin.post('/customers/import', { rows: good, dry_run: true })).body;
    assert.deepEqual(codesOf(again.rows, 'errors'), { 2: ['PHONE_EXISTS'] });
    assert.deepEqual(codesOf(again.rows, 'warnings'), { 2: ['NAME_EXISTS'], 3: ['NAME_IN_VILLAGE'], 4: ['NAME_IN_VILLAGE'] });
    assert.deepEqual(again.rows[1].warnings[0].codes, [room.code]);
  });

  test('a batch is undone while its customers have no documents: deactivated, tanks back to 0', async () => {
    const list = (await admin.get('/customers/import-batches')).body.data;
    const b = list.find((x) => x.id === batchId);
    assert.deepEqual([b.customers, b.can_undo, b.file_name, b.creator.username.length > 0], [3, true, 'ລູກຄ້າ.xlsx', true]);
    assert.equal((await admin.post(`/customers/import-batches/${batchId}/undo`, {})).status, 400); // reason needed
    const res = await admin.post(`/customers/import-batches/${batchId}/undo`, { reason: 'ນຳເຂົ້າຊ້ຳ' });
    assert.equal(res.status, 200, JSON.stringify(res.body));
    const room = await models.Customer.findOne({ where: { name: good[1].name } });
    assert.deepEqual([room.is_active, room.tanks_held, room.deposit_balance], [false, 0, 0]);
    assert.equal(res.body.data.find((x) => x.id === batchId).status, 'UNDONE');
    assert.equal((await admin.post(`/customers/import-batches/${batchId}/undo`, { reason: 'x' })).body.error.code, 'ALREADY_UNDONE');
    // Fixed file imports again: undone customers no longer count as existing
    const again = (await admin.post('/customers/import', { rows: good, dry_run: true })).body;
    assert.deepEqual([again.invalid, again.warned], [0, 0]);
  });

  test('a batch whose customer already has a bill cannot be undone', async () => {
    const res = await admin.post('/customers/import', { rows: [{ name: 'ໃຊ້ແລ້ວ (ci)', category: 'RETAIL' }] });
    const c = await models.Customer.findOne({ where: { name: 'ໃຊ້ແລ້ວ (ci)' } });
    await admin.post('/sales/opening', { customer_id: c.id, sale_date: '2026-10-31', amount: 10000, note: 'ci' });
    const b = (await admin.get('/customers/import-batches')).body.data.find((x) => x.id === res.body.batch_id);
    assert.deepEqual([b.in_use, b.can_undo], [1, false]);
    const undo = await admin.post(`/customers/import-batches/${res.body.batch_id}/undo`, { reason: 'x' });
    assert.equal(undo.body.error.code, 'BATCH_IN_USE');
    assert.deepEqual(undo.body.error.details.codes, [c.code]);
    assert.equal((await c.reload()).is_active, true);
  });

  test('possible duplicates: one phone, or one name in one village', async () => {
    await admin.post('/master/customers', { name: 'ນາງ ແກ້ວ (ci)', category: 'RETAIL', village_id: vilOne.id });
    await admin.post('/master/customers', { name: 'ນາງ  ແກ້ວ (ci)', category: 'RETAIL', village_id: vilOne.id });
    await admin.post('/master/customers', { name: 'ເບີ 1 (ci)', category: 'RETAIL', phone: '020 9999 0002' });
    await admin.post('/master/customers', { name: 'ເບີ 2 (ci)', category: 'RETAIL', phone: '2099990002' });
    const res = await staff.get('/customers/duplicates');
    assert.equal(res.status, 200);
    const mine = res.body.data.filter((g) => g.customers.some((c) => c.name.includes('(ci)')));
    const byReason = (r) => mine.filter((g) => g.reason === r).map((g) => g.customers.map((c) => c.name).sort());
    assert.deepEqual(byReason('NAME_VILLAGE'), [['ນາງ  ແກ້ວ (ci)', 'ນາງ ແກ້ວ (ci)']]);
    assert.deepEqual(byReason('PHONE'), [['ເບີ 1 (ci)', 'ເບີ 2 (ci)']]);
  });

  test('row count is limited', async () => {
    assert.equal((await admin.post('/customers/import', { rows: [] })).status, 400);
    assert.equal((await admin.post('/customers/import', { rows: Array.from({ length: 2001 }, (_, i) => ({ name: `x${i}`, category: 'RETAIL' })), dry_run: true })).status, 400);
  });
});
