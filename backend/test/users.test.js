// Login accounts screen API: ADMIN only, never returns or logs a password hash, and cannot lock everyone out
const { request, app, models, sequelize, loginAs, userWithRole, api } = require('./helpers');
const { test, before, after, describe } = require('node:test');
const assert = require('node:assert/strict');
const userService = require('../src/services/userService');

after(() => sequelize.close());

const login = (username, password) => request(app).post('/api/auth/login').send({ username, password });

describe('users', () => {
  let admin;
  let roles;
  const roleId = (code) => roles.find((r) => r.code === code).id;

  before(async () => {
    admin = api(await loginAs());
    roles = (await admin.get('/roles')).body.data;
  });

  test('only ADMIN reaches the account routes', async () => {
    for (const [name, code] of [['u_owner', 'OWNER'], ['u_office', 'OFFICE'], ['u_staff', 'STAFF']]) {
      const who = api(await userWithRole(name, code));
      const calls = [who.get('/users'), who.get('/roles'), who.post('/users', {}), who.patch('/users/1', {}), who.post('/users/1/password', {})];
      for (const res of await Promise.all(calls)) assert.equal(res.status, 403, `${code} ${res.req.path}`);
    }
    assert.equal((await request(app).get('/api/users')).status, 401);
  });

  test('create: validates, refuses duplicates, never returns the hash', async () => {
    const bad = [
      { username: 'ab', password: 'long-enough-1', role_id: roleId('STAFF') },
      { username: 'has space', password: 'long-enough-1', role_id: roleId('STAFF') },
      { username: 'u_new', password: 'short', role_id: roleId('STAFF') },
      { username: 'u_new', password: 'ກ'.repeat(25), role_id: roleId('STAFF') },
      { username: 'u_new', password: 'long-enough-1', role_id: 9999 },
      { username: 'u_new', password: 'long-enough-1', role_id: roleId('STAFF'), employee_id: 9999 },
    ];
    for (const body of bad) assert.equal((await admin.post('/users', body)).status, 400, JSON.stringify(body));

    const emp = (await admin.post('/master/employees', { nickname: 'ປ໋ອບ (users)' })).body;
    const res = await admin.post('/users', { username: 'u_new', password: 'long-enough-1', role_id: roleId('STAFF'), employee_id: emp.id });
    assert.equal(res.status, 201);
    assert.equal(res.body.role.code, 'STAFF');
    assert.equal(res.body.employee.id, emp.id);
    assert.equal(res.body.password_hash, undefined);

    const dup = await admin.post('/users', { username: 'u_new', password: 'long-enough-1', role_id: roleId('STAFF') });
    assert.equal(dup.status, 409);
    assert.equal(dup.body.error.code, 'USERNAME_TAKEN');

    assert.equal((await login('u_new', 'long-enough-1')).status, 200);
    const list = (await admin.get('/users?q=u_new')).body.data;
    assert.equal(list.length, 1);
    assert.equal(list[0].password_hash, undefined);
  });

  test('disable cuts an open session at once; enable restores it', async () => {
    const token = (await login('u_new', 'long-enough-1')).body.token;
    const id = (await models.User.findOne({ where: { username: 'u_new' } })).id;
    assert.equal((await api(token).get('/auth/me')).status, 200);

    assert.equal((await admin.patch(`/users/${id}`, { is_active: false })).status, 200);
    assert.equal((await api(token).get('/auth/me')).status, 401);
    assert.equal((await login('u_new', 'long-enough-1')).status, 401);

    const back = await admin.patch(`/users/${id}`, { is_active: true, role_id: roleId('OFFICE') });
    assert.equal(back.body.role.code, 'OFFICE');
    const me = await api(token).get('/auth/me');
    assert.equal(me.status, 200);
    assert.equal(me.body.user.role, 'OFFICE');
  });

  test('password reset: new one works, old one does not', async () => {
    const id = (await models.User.findOne({ where: { username: 'u_new' } })).id;
    assert.equal((await admin.post(`/users/${id}/password`, { password: 'short' })).status, 400);
    assert.equal((await admin.post(`/users/${id}/password`, { password: 'second-pass-2' })).status, 200);
    assert.equal((await login('u_new', 'long-enough-1')).status, 401);
    assert.equal((await login('u_new', 'second-pass-2')).status, 200);
    assert.equal((await admin.post('/users/999999/password', { password: 'second-pass-2' })).status, 404);
  });

  test('an admin cannot demote or disable themselves', async () => {
    const me = (await admin.get('/auth/me')).body.user;
    for (const body of [{ is_active: false }, { role_id: roleId('STAFF') }]) {
      const res = await admin.patch(`/users/${me.id}`, body);
      assert.equal(res.status, 409);
      assert.equal(res.body.error.code, 'SELF_CHANGE');
    }
  });

  test('the last active ADMIN cannot be disabled or demoted', async () => {
    const adminRole = await models.Role.findOne({ where: { code: 'ADMIN' } });
    const admins = await models.User.findAll({ where: { role_id: adminRole.id, is_active: true } });
    assert.equal(admins.length, 1);
    // Through the API the caller is always another active ADMIN, so call the service as someone else
    const ctx = { user: { id: 0 }, ip: 'test' };
    await assert.rejects(userService.update(admins[0].id, { is_active: false }, ctx), { code: 'LAST_ADMIN' });
    await assert.rejects(userService.update(admins[0].id, { role_id: roleId('OWNER') }, ctx), { code: 'LAST_ADMIN' });
    assert.equal((await models.User.findByPk(admins[0].id)).is_active, true);
  });

  test('every change is in the audit log without a password hash', async () => {
    const id = (await models.User.findOne({ where: { username: 'u_new' } })).id;
    const logs = await models.AuditLog.findAll({ where: { table_name: 'users', record_id: id }, order: [['id', 'ASC']] });
    assert.deepEqual(logs.map((l) => l.action), ['CREATE', 'UPDATE', 'UPDATE', 'PASSWORD']);
    const text = JSON.stringify(logs.map((l) => [l.before_json, l.after_json]));
    assert.ok(!text.includes('password_hash') && !text.includes('$2'), 'no hash in audit log');
  });
});
