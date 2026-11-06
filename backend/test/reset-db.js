// Rebuilds water_plant_test from scratch: drop, create, migrate, seed.
// Refuses to touch any other database.
process.env.NODE_ENV = 'test';
const { execSync } = require('child_process');
const mysql = require('mysql2/promise');
const { db } = require('../src/config/env');

const TEST_DB = 'water_plant_test';

(async () => {
  if (db.database !== TEST_DB) throw new Error(`reset-db refuses to run on ${db.database}`);
  const conn = await mysql.createConnection({ host: db.host, port: db.port, user: db.username, password: db.password });
  await conn.query(`DROP DATABASE IF EXISTS \`${TEST_DB}\``);
  await conn.query(`CREATE DATABASE \`${TEST_DB}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);
  await conn.end();

  const run = (cmd) => execSync(`npx sequelize-cli ${cmd}`, { stdio: 'inherit', env: { ...process.env, NODE_ENV: 'test' } });
  run('db:migrate');
  run('db:seed:all');
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
