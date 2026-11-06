const { request, app, models, sequelize, loginAs } = require('./helpers');
const { test, after, describe } = require('node:test');
const assert = require('node:assert/strict');
const bcrypt = require('bcryptjs');

after(() => sequelize.close());

describe('auth', () => {
  test('health check reaches the database', async () => {
    const res = await request(app).get('/api/health');
    assert.equal(res.status, 200);
    assert.equal(res.body.ok, true);
  });

  test('admin logs in and gets every permission', async () => {
    const res = await request(app).post('/api/auth/login')
      .send({ username: process.env.ADMIN_USERNAME, password: process.env.ADMIN_PASSWORD });
    assert.equal(res.status, 200);
    assert.ok(res.body.token);
    assert.equal(res.body.user.role, 'ADMIN');
    assert.ok(res.body.user.permissions.includes('users.manage'));
    assert.equal(res.body.user.password_hash, undefined);
  });

  test('wrong password and unknown user give the same 401', async () => {
    const a = await request(app).post('/api/auth/login').send({ username: process.env.ADMIN_USERNAME, password: 'nope' });
    const b = await request(app).post('/api/auth/login').send({ username: 'ghost', password: 'nope' });
    assert.equal(a.status, 401);
    assert.equal(b.status, 401);
    assert.equal(a.body.error.message, b.body.error.message);
  });

  test('missing fields give 400', async () => {
    const res = await request(app).post('/api/auth/login').send({ username: '' });
    assert.equal(res.status, 400);
  });

  test('/auth/me needs a valid token', async () => {
    assert.equal((await request(app).get('/api/auth/me')).status, 401);
    assert.equal((await request(app).get('/api/auth/me').set('Authorization', 'Bearer bad.token')).status, 401);
    const token = await loginAs();
    const res = await request(app).get('/api/auth/me').set('Authorization', `Bearer ${token}`);
    assert.equal(res.status, 200);
    assert.equal(res.body.user.username, process.env.ADMIN_USERNAME);
  });

  test('staff gets only granted permissions, never users.manage', async () => {
    const role = await models.Role.findOne({ where: { code: 'STAFF' } });
    await models.User.create({ username: 'staff1', password_hash: await bcrypt.hash('staff-pass-1', 10), role_id: role.id });
    const token = await loginAs('staff1', 'staff-pass-1');
    const res = await request(app).get('/api/auth/me').set('Authorization', `Bearer ${token}`);
    assert.equal(res.body.user.role, 'STAFF');
    assert.ok(res.body.user.permissions.includes('sales.create'));
    assert.ok(!res.body.user.permissions.includes('reports.profit'));
    assert.ok(!res.body.user.permissions.includes('users.manage'));
  });

  test('a disabled user is rejected even with a valid token', async () => {
    const token = await loginAs('staff1', 'staff-pass-1');
    await models.User.update({ is_active: false }, { where: { username: 'staff1' } });
    const res = await request(app).get('/api/auth/me').set('Authorization', `Bearer ${token}`);
    assert.equal(res.status, 401);
  });
});
