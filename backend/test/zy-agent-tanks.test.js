// scripts/set-agent-tanks.js: an agent billed without drop-off records is set to the counted tanks.
// Named zy: it needs the full tanks counted (tank-stock.test.js checks the time before that count).
const { models, sequelize, loginAs, api } = require('./helpers');
const tankStock = require('../src/services/tankStockService');
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

after(() => sequelize.close());

const script = path.join(__dirname, '../scripts/set-agent-tanks.js');
const run = (...args) => spawnSync(process.execPath, [script, '--db', 'water_plant_test', '--user', process.env.ADMIN_USERNAME, '--note', 'ຍອດເລີ່ມຕົ້ນ', ...args], { encoding: 'utf8', env: { ...process.env, NODE_ENV: 'test' } });

test('negative agent tanks are set to the count, then drop-off, wash and bill work again', async () => {
  const admin = api(await loginAs());
  const products = (await admin.get('/master/products?limit=100')).body.data;
  const byCode = (code) => products.find((p) => p.code === code);
  const agent = (await admin.post('/master/customers', { name: 'ສາຂາ (at)', category: 'AGENT', bonus_bp: 0 })).body;
  await admin.post(`/customers/${agent.id}/prices`, { product_id: byCode('FILL20').id, price: 3500, effective_from: '2025-01-01' });
  const washer = (await admin.post('/master/employees', { nickname: 'ລ້າງ (at)', is_washer: true })).body;
  assert.equal((await admin.post('/stock/adjustments', { mode: 'COUNT', product_id: byCode('CAP').id, qty: 5000 })).status, 201);
  if (!(await tankStock.fullStock()).counted) assert.equal((await admin.post('/tank-stock/count', { counted: 0 })).status, 201);

  const tanks = async () => { const c = await models.Customer.findByPk(agent.id); return [c.tanks_stored, c.tanks_ready]; };
  const sell = (qty) => admin.post('/sales', { sale_date: '2025-03-11', shift: 'MORNING', channel: 'AGENT', customer_id: agent.id, items: [{ product_id: byCode('FILL20').id, qty }] });
  const bringAndWash = async (qty) => {
    assert.equal((await admin.post('/tank-intakes', { intake_date: '2025-03-11', customer_id: agent.id, qty })).status, 201);
    return admin.post('/production/batches', { batch_date: '2025-03-11', worker_ids: [washer.id], lines: [{ customer_id: agent.id, qty }] });
  };

  // As on the live server: tanks taken on bills with no drop-off and no wash
  const user = await models.User.findOne({ where: { username: process.env.ADMIN_USERNAME } });
  await sequelize.transaction(async (t) => {
    for (const pool of ['AGENT', 'AGENT_FULL']) await tankStock.move(t, { user }, { pool, customerId: agent.id, type: 'TAKE', qty: -2781 });
  });
  await bringAndWash(10);
  assert.equal((await sell(10)).status, 409, 'negative tanks block the agent even after a proper drop-off and wash');

  const money = async () => [await models.Sale.count(), await models.ProductionBatch.count(), Number(await models.Customer.sum('balance_due')), Number(await models.MoneyAccount.sum('balance'))];
  const before = await money();
  const start = await tanks();
  const dry = run(`${agent.code}=0/0`);
  assert.equal(dry.status, 0, dry.stderr);
  assert.deepEqual(await tanks(), start, 'a dry run saves nothing');
  assert.equal(run(`${agent.code}=5/6`, '--yes').status, 1, 'more washed than stored is refused');
  assert.equal(run('NOPE=0/0', '--yes').status, 1, 'unknown agent is refused');

  const done = run(`${agent.code}=0/0`, '--yes');
  assert.equal(done.status, 0, done.stderr);
  assert.deepEqual(await tanks(), [0, 0]);
  assert.deepEqual(await money(), before, 'bills, wash records, debts and money are unchanged');

  const rows = await models.TankStockMove.count();
  assert.equal(run(`${agent.code}=0/0`, '--yes').status, 0);
  assert.equal(await models.TankStockMove.count(), rows, 'running it twice adds nothing');

  assert.equal((await sell(10)).status, 409, 'nothing stored: refused');
  const wash = await bringAndWash(10);
  assert.equal(wash.status, 201, JSON.stringify(wash.body));
  assert.equal((await sell(10)).status, 201);
  assert.deepEqual(await tanks(), [0, 0]);
});
