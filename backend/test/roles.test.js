// Role permissions screen API: ADMIN only, ADMIN role locked, implied permissions added, effect is immediate
const { request, app, models, sequelize, loginAs, userWithRole, api } = require('./helpers');
const { test, before, after, describe } = require('node:test');
const assert = require('node:assert/strict');
const { PERMISSIONS, DEFAULT_GRANTS } = require('../src/utils/permissions');

describe('role permissions', () => {
  let admin;
  let staffToken;
  let roles;
  const role = (code) => roles.find((r) => r.code === code);

  before(async () => {
    admin = api(await loginAs());
    staffToken = await userWithRole('p_staff', 'STAFF');
    roles = (await admin.get('/roles/permissions')).body.roles;
  });

  // Put STAFF back to the seeded defaults so later test files see the normal roles
  after(async () => {
    await admin.put(`/roles/${role('STAFF').id}/permissions`, { permissions: DEFAULT_GRANTS.STAFF });
    await sequelize.close();
  });

  test('only ADMIN reaches the matrix', async () => {
    const owner = api(await userWithRole('p_owner', 'OWNER'));
    assert.equal((await owner.get('/roles/permissions')).status, 403);
    assert.equal((await owner.put(`/roles/${role('STAFF').id}/permissions`, { permissions: [] })).status, 403);
    assert.equal((await api(staffToken).get('/roles/permissions')).status, 403);
  });

  test('matrix lists every role; ADMIN has everything and is locked', async () => {
    const res = await admin.get('/roles/permissions');
    assert.deepEqual(res.body.permissions, PERMISSIONS);
    assert.deepEqual(roles.map((r) => r.code), ['ADMIN', 'OWNER', 'OFFICE', 'STAFF']);
    assert.equal(role('ADMIN').editable, false);
    assert.deepEqual(role('ADMIN').permissions, PERMISSIONS);
    assert.deepEqual([...role('STAFF').permissions].sort(), [...DEFAULT_GRANTS.STAFF].sort());
    const locked = await admin.put(`/roles/${role('ADMIN').id}/permissions`, { permissions: [] });
    assert.equal(locked.status, 409);
    assert.equal(locked.body.error.code, 'ROLE_LOCKED');
  });

  test('bad input is refused', async () => {
    const id = role('STAFF').id;
    for (const body of [{}, { permissions: 'sales.view' }, { permissions: ['nope'] }, { permissions: ['users.manage'] }]) {
      assert.equal((await admin.put(`/roles/${id}/permissions`, body)).status, 400, JSON.stringify(body));
    }
    assert.equal((await admin.put('/roles/9999/permissions', { permissions: [] })).status, 404);
  });

  test('implied permissions are added and the change applies to open sessions', async () => {
    const staff = api(staffToken);
    assert.equal((await staff.get('/sales')).status, 200);

    const res = await admin.put(`/roles/${role('STAFF').id}/permissions`, { permissions: ['sales.discount', 'reports.profit'] });
    assert.equal(res.status, 200);
    assert.deepEqual(res.body.permissions, ['sales.view', 'sales.create', 'sales.discount', 'reports.view', 'reports.profit']);

    const me = (await staff.get('/auth/me')).body.user;
    assert.deepEqual(me.permissions, res.body.permissions);
    assert.equal((await staff.get('/production/batches')).status, 403);
    assert.equal((await staff.get('/reports/profit?date_from=2025-01-01&date_to=2025-01-31')).status, 200);

    const none = await admin.put(`/roles/${role('STAFF').id}/permissions`, { permissions: [] });
    assert.deepEqual(none.body.permissions, []);
    assert.equal((await staff.get('/sales')).status, 403);
  });

  test('each change is in the audit log with before and after', async () => {
    const logs = await models.AuditLog.findAll({ where: { table_name: 'roles', record_id: role('STAFF').id, action: 'PERMISSIONS' }, order: [['id', 'ASC']] });
    assert.equal(logs.length, 2);
    assert.deepEqual([...logs[0].before_json.permissions].sort(), [...DEFAULT_GRANTS.STAFF].sort());
    assert.deepEqual(logs[1].after_json.permissions, []);
  });
});
