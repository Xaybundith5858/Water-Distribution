// Every test file must require this first: it forces the test env before src loads,
// and throws if the configured database is not the test one.
process.env.NODE_ENV = 'test';
const { db } = require('../src/config/env');

if (db.database !== 'water_plant_test') {
  throw new Error(`Tests refuse to run on database ${db.database}`);
}

const request = require('supertest');
const app = require('../src/app');
const models = require('../src/models');

async function loginAs(username = process.env.ADMIN_USERNAME, password = process.env.ADMIN_PASSWORD) {
  const res = await request(app).post('/api/auth/login').send({ username, password });
  if (res.status !== 200) throw new Error(`login failed for ${username}: ${res.status}`);
  return res.body.token;
}

// A user with the given role, logged in; returns its token
async function userWithRole(username, roleCode, password = `${username}-pass-1`) {
  const bcrypt = require('bcryptjs');
  const role = await models.Role.findOne({ where: { code: roleCode } });
  await models.User.findOrCreate({ where: { username }, defaults: { password_hash: await bcrypt.hash(password, 10), role_id: role.id } });
  return loginAs(username, password);
}

// Tiny client: api(token).post('/sales', body) -> supertest response
const api = (token) => ({
  get: (url) => request(app).get(`/api${url}`).set('Authorization', `Bearer ${token}`),
  post: (url, body) => request(app).post(`/api${url}`).set('Authorization', `Bearer ${token}`).send(body),
  patch: (url, body) => request(app).patch(`/api${url}`).set('Authorization', `Bearer ${token}`).send(body),
  put: (url, body) => request(app).put(`/api${url}`).set('Authorization', `Bearer ${token}`).send(body),
});

module.exports = { request, app, models, sequelize: models.sequelize, loginAs, userWithRole, api };
