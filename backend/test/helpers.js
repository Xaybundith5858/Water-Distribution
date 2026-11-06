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

module.exports = { request, app, models, sequelize: models.sequelize, loginAs };
