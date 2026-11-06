// Shop details screen API: owner settings, validated, audited; a new wash rate only affects batches recorded after it
const { models, sequelize, loginAs, userWithRole, api } = require('./helpers');
const { test, before, after, describe } = require('node:test');
const assert = require('node:assert/strict');

describe('company settings', () => {
  let admin;
  let owner;
  let original;
  let worker;

  before(async () => {
    admin = api(await loginAs());
    owner = api(await userWithRole('c_owner', 'OWNER'));
    original = (await admin.get('/settings/company')).body;
    worker = (await admin.post('/master/employees', { nickname: 'ຄົນລ້າງ (company)', is_washer: true })).body;
  });

  // Later test files expect the seeded rate and shop name
  after(async () => {
    await admin.patch('/settings/company', original);
    await sequelize.close();
  });

  test('only settings.manage reaches it', async () => {
    for (const [name, code] of [['c_office', 'OFFICE'], ['c_staff', 'STAFF']]) {
      const who = api(await userWithRole(name, code));
      assert.equal((await who.get('/settings/company')).status, 403);
      assert.equal((await who.patch('/settings/company', { name: 'x' })).status, 403);
    }
    const res = await owner.get('/settings/company');
    assert.equal(res.status, 200);
    assert.deepEqual(Object.keys(res.body).sort(), ['address', 'debt_alert_days', 'name', 'phone', 'receipt_footer', 'tank_deposit_amount', 'wash_rate']);
  });

  test('bad values are refused and nothing changes', async () => {
    const bad = [{}, { name: '' }, { name: 'x'.repeat(161) }, { wash_rate: -1 }, { wash_rate: 1.5 }, { wash_rate: '1e3' }, { debt_alert_days: 0 }, { phone: 123 }];
    for (const body of bad) assert.equal((await owner.patch('/settings/company', body)).status, 400, JSON.stringify(body));
    assert.deepEqual((await owner.get('/settings/company')).body, original);
  });

  test('shop details show on slips; blank optional text is stored as empty', async () => {
    const res = await owner.patch('/settings/company', { name: ' ໂຮງງານທົດສອບ ', phone: '', receipt_footer: 'ຂອບໃຈ' });
    assert.equal(res.status, 200);
    assert.equal(res.body.name, 'ໂຮງງານທົດສອບ');
    assert.equal(res.body.phone, null);
    const slip = (await api(await userWithRole('c_staff', 'STAFF')).get('/company')).body;
    assert.equal(slip.name, 'ໂຮງງານທົດສອບ');
    assert.equal(slip.receipt_footer, 'ຂອບໃຈ');
  });

  test('a new wash rate applies to batches recorded after it, not to older ones', async () => {
    const first = (await admin.post('/production/batches', { batch_date: '2025-05-01', qty_washed: 100, worker_ids: [worker.id] })).body;
    assert.equal(first.wage_total, 100 * original.wash_rate);
    assert.equal((await owner.patch('/settings/company', { wash_rate: 1500 })).body.wash_rate, 1500);
    const second = (await admin.post('/production/batches', { batch_date: '2025-05-02', qty_washed: 100, worker_ids: [worker.id] })).body;
    assert.equal(second.wage_total, 150000);
    assert.equal((await models.ProductionBatch.findByPk(first.id)).wage_total, 100 * original.wash_rate);
  });

  test('changes are in the audit log', async () => {
    const logs = await models.AuditLog.findAll({ where: { table_name: 'company_settings' }, order: [['id', 'ASC']] });
    assert.equal(logs.length, 2);
    assert.equal(logs[1].before_json.wash_rate, original.wash_rate);
    assert.equal(logs[1].after_json.wash_rate, 1500);
  });
});
