// Tanks at the plant by owner: agents' own tanks dropped off and stored, the plant's full tanks ready to go
const { models, sequelize, loginAs, userWithRole, api } = require('./helpers');
const { test, before, after, describe } = require('node:test');
const assert = require('node:assert/strict');

after(() => sequelize.close());

const D1 = '2027-01-15';
const D2 = '2027-01-16';

describe('tank stock', () => {
  let admin;
  let staff;
  let agentA;
  let agentB;
  let retail;
  let fill;
  let water;
  let workers;
  let vehicle;
  let driver;
  let tank;
  const stored = async (c) => (await models.Customer.findByPk(c.id)).tanks_stored;
  const full = async () => (await admin.get('/tank-stock')).body.full;
  const sell = (customer, product, qty, date = D1, extra = {}) => admin.post('/sales', {
    sale_date: date, shift: 'MORNING', channel: customer.category === 'AGENT' ? 'AGENT' : 'WEEKEND', customer_id: customer.id, items: [{ product_id: product.id, qty }], ...extra,
  });

  before(async () => {
    admin = api(await loginAs());
    staff = api(await userWithRole('ts_staff', 'STAFF'));
    const products = (await admin.get('/master/products?limit=100')).body.data;
    fill = products.find((p) => p.code === 'FILL20');
    water = products.find((p) => p.code === 'W20');
    tank = products.find((p) => p.kind === 'TANK');
    agentA = (await admin.post('/master/customers', { name: 'ສາຂາ A (ts)', category: 'AGENT', bonus_bp: 0 })).body;
    agentB = (await admin.post('/master/customers', { name: 'ສາຂາ B (ts)', category: 'AGENT', bonus_bp: 0 })).body;
    retail = (await admin.post('/master/customers', { name: 'ລູກຄ້າ (ts)', category: 'RETAIL' })).body;
    for (const c of [agentA, agentB]) await admin.post(`/customers/${c.id}/prices`, { product_id: fill.id, price: 4000, effective_from: '2027-01-01' });
    await admin.post(`/customers/${retail.id}/prices`, { product_id: water.id, price: 13000, effective_from: '2027-01-01' });
    workers = [(await admin.post('/master/employees', { nickname: 'ລ້າງ 1 (ts)', is_washer: true })).body];
    vehicle = (await admin.post('/master/vehicles', { plate_no: 'ກຂ 9999 (ts)' })).body;
    driver = (await admin.post('/master/employees', { nickname: 'ຂັບ (ts)', is_driver: true })).body;
  });

  test('agent A brings 100 and takes 90: 10 stay with us; next day brings 100 and takes 100: still 10', async () => {
    const in1 = await staff.post('/tank-intakes', { intake_date: D1, customer_id: agentA.id, qty: 100 });
    assert.equal(in1.status, 201, JSON.stringify(in1.body));
    assert.match(in1.body.intake_no, /^TI-2027-\d{5}$/);
    assert.equal(await stored(agentA), 100);

    // The bill shows what is stored before and after the pickup
    const q = await admin.post('/sales/quote', { sale_date: D1, shift: 'MORNING', channel: 'AGENT', customer_id: agentA.id, items: [{ product_id: fill.id, qty: 90 }] });
    assert.deepEqual(q.body.stored, { before: 100, take: 90, after: 10, ready: 0 });
    const s1 = await sell(agentA, fill, 90);
    assert.equal(s1.status, 201, JSON.stringify(s1.body));
    assert.equal(await stored(agentA), 10);

    await admin.post('/tank-intakes', { intake_date: D2, customer_id: agentA.id, qty: 100 });
    assert.equal(await stored(agentA), 110, 'the 10 left yesterday are not counted twice');
    const s2 = await sell(agentA, fill, 100, D2);
    assert.equal(await stored(agentA), 10);

    // The day's summary per agent
    const day = (await admin.get(`/tank-stock?date=${D2}`)).body.agents.find((a) => a.id === agentA.id);
    assert.deepEqual([day.stored, day.brought, day.taken], [10, 100, 100]);

    // Voiding the bill puts its tanks back; voiding the drop-off takes them out again
    assert.equal((await admin.post(`/sales/${s2.body.id}/void`, { reason: 'ທົດສອບ' })).status, 200);
    assert.equal(await stored(agentA), 110);
    assert.equal((await admin.post(`/tank-intakes/${in1.body.id}/void`, { reason: 'ລົງຜິດ' })).status, 200);
    assert.equal(await stored(agentA), 10);
    assert.equal((await admin.post(`/tank-intakes/${in1.body.id}/void`, { reason: 'x' })).status, 409);

    // Before the go-live count of full tanks, taking more than stored is let through and shows below zero
    await sell(agentA, fill, 30, D2);
    assert.equal(await stored(agentA), -20);
  });

  test('only agents drop off tanks; bad numbers are refused', async () => {
    assert.equal((await admin.post('/tank-intakes', { intake_date: D1, customer_id: retail.id, qty: 5 })).status, 400);
    for (const qty of [0, -1, 1.5, 100001]) assert.equal((await admin.post('/tank-intakes', { intake_date: D1, customer_id: agentB.id, qty })).status, 400, `qty ${qty}`);
  });

  test('a wash splits into agent tanks dropped off that day and plant tanks, which become full tanks ready', async () => {
    const date = '2027-01-20';
    // The plant owns 2000 tanks (set at the stock page before the full tanks are counted)
    assert.equal((await admin.post('/stock/adjustments', { mode: 'COUNT', product_id: tank.id, qty: 2000 })).status, 201);
    assert.equal((await staff.post('/tank-stock/count', { counted: 100 })).status, 403, 'counting needs stock.manage');
    const c = await admin.post('/tank-stock/count', { counted: 100, note: 'ນັບເປີດ' });
    assert.equal(c.status, 201, JSON.stringify(c.body));
    assert.deepEqual([c.body.full.counted, c.body.full.qty], [true, 100]);

    for (const a of [agentA, agentB]) await admin.post('/tank-intakes', { intake_date: date, customer_id: a.id, qty: 100 });
    // 250 washed: 200 are the agents' (dropped off today), 50 are ours
    const b1 = await admin.post('/production/batches', { batch_date: date, qty_washed: 250, worker_ids: workers.map((w) => w.id) });
    assert.equal(b1.status, 201, JSON.stringify(b1.body));
    assert.equal(b1.body.plant_qty, 50);
    assert.equal((await full()).qty, 150);
    // The agents' tanks are all washed now: the next wash is all ours
    const b2 = await admin.post('/production/batches', { batch_date: date, qty_washed: 30, worker_ids: workers.map((w) => w.id) });
    assert.equal(b2.body.plant_qty, 30);
    // Said by hand; never more than washed
    const b3 = await admin.post('/production/batches', { batch_date: date, qty_washed: 20, plant_qty: 10, worker_ids: workers.map((w) => w.id) });
    assert.equal(b3.body.plant_qty, 10);
    assert.equal((await admin.post('/production/batches', { batch_date: date, qty_washed: 20, plant_qty: 21, worker_ids: workers.map((w) => w.id) })).status, 400);
    assert.equal((await full()).qty, 190);
    const wash = (await admin.get(`/tank-stock?date=${date}`)).body.wash;
    assert.deepEqual(wash, { brought: 200, washed: 210, pending: 0 });

    // Voiding a wash takes its plant tanks back out
    assert.equal((await admin.post(`/production/batches/${b1.body.id}/void`, { reason: 'ລົງຊ້ຳ' })).status, 200);
    assert.equal((await full()).qty, 140);
  });

  test('runs load full tanks and bring some back; water sold at the plant leaves the stock, delivered water does not', async () => {
    await admin.post('/tank-stock/count', { counted: 200 });
    const run = await admin.post('/delivery/runs', { run_date: D1, shift: 'MORNING', vehicle_id: vehicle.id, driver_id: driver.id, qty_loaded: 90 });
    assert.equal(run.status, 201, JSON.stringify(run.body));
    assert.equal((await full()).qty, 110);
    assert.equal((await admin.post(`/delivery/runs/${run.body.id}/close`, { qty_returned_full: 80 })).status, 200);
    assert.equal((await full()).qty, 190, '90 out, 80 back');

    // Water bought at the plant comes from the full stock
    const counter = await sell(retail, water, 5);
    assert.equal(counter.status, 201, JSON.stringify(counter.body));
    assert.equal((await full()).qty, 185);
    assert.equal((await admin.post(`/sales/${counter.body.id}/void`, { reason: 'ທົດສອບ' })).status, 200);
    assert.equal((await full()).qty, 190);

    // A run planned by mistake gives its load back when voided
    const wrong = await admin.post('/delivery/runs', { run_date: D1, shift: 'EVENING', vehicle_id: vehicle.id, driver_id: driver.id, qty_loaded: 20 });
    assert.equal((await full()).qty, 170);
    assert.equal((await admin.post(`/delivery/runs/${wrong.body.id}/void`, { reason: 'ລົງຜິດ' })).status, 200);
    assert.equal((await full()).qty, 190);

    // A count sets the figure again (the difference is kept as its own row)
    const recount = await admin.post('/tank-stock/count', { counted: 187 });
    assert.equal(recount.body.full.qty, 187);
    const last = await models.TankStockMove.findOne({ where: { pool: 'FULL', type: 'COUNT' }, order: [['id', 'DESC']] });
    assert.deepEqual([last.counted, last.qty], [187, -3]);

    // The dashboard's getting-ready card reads the same figures
    const prep = (await admin.get('/reports/dashboard')).body.prep;
    assert.deepEqual([prep.full.counted, prep.full.qty], [true, 187]);
    assert.equal(prep.agents_stored.find((a) => a.id === agentA.id).stored, await stored(agentA));
    assert.ok(Number.isInteger(prep.waiting.tanks) && Number.isInteger(prep.waiting.stops));
    // The run form gets the full tanks too
    assert.equal((await admin.get('/delivery/route-options')).body.full.qty, 187);
  });

  test('once counted, no save can make the tank numbers contradict each other', async () => {
    const code = (r) => r.body?.error?.code;
    const w = workers.map((x) => x.id);
    const atPlant = (await admin.get('/tank-stock')).body.at_plant;

    // Full tanks are plant tanks at the plant: never more than those
    const over = await admin.post('/tank-stock/count', { counted: atPlant + 1 });
    assert.deepEqual([over.status, code(over), over.body.error.details.at_plant], [409, 'FULL_OVER_PLANT', atPlant]);

    // Every tank here is full: no empties to wash, to write off, or to leave with a customer
    await admin.post('/tank-stock/count', { counted: atPlant });
    const wash0 = await admin.post('/production/batches', { batch_date: D2, lines: [{ customer_id: null, qty: 1 }], worker_ids: w });
    assert.deepEqual([wash0.status, code(wash0), wash0.body.error.details.empty], [409, 'NOT_ENOUGH_EMPTIES', 0]);
    const broken = await admin.post('/stock/adjustments', { mode: 'DAMAGE', product_id: tank.id, qty: 1, note: 'ແຕກ' });
    assert.deepEqual([broken.status, code(broken)], [409, 'NOT_ENOUGH_EMPTIES']);
    const fewer = await admin.post('/stock/adjustments', { mode: 'COUNT', product_id: tank.id, qty: 1999 });
    assert.deepEqual([fewer.status, code(fewer)], [409, 'NOT_ENOUGH_EMPTIES']);
    const held = (await models.Customer.findByPk(retail.id)).tanks_held;
    const setHeld = await admin.post(`/customers/${retail.id}/tanks/adjust`, { tanks_held: held + 1, note: 'ທົດສອບ' });
    assert.deepEqual([setHeld.status, code(setHeld)], [409, 'NOT_ENOUGH_EMPTIES']);

    // 10 full: no more can leave on a truck or over the counter
    await admin.post('/tank-stock/count', { counted: 10 });
    const load = await admin.post('/delivery/runs', { run_date: D2, shift: 'MORNING', vehicle_id: vehicle.id, driver_id: driver.id, qty_loaded: 11 });
    assert.deepEqual([load.status, code(load), load.body.error.details.full], [409, 'NOT_ENOUGH_FULL', 10]);
    const counter = await sell(retail, water, 11, D2);
    assert.deepEqual([counter.status, code(counter)], [409, 'NOT_ENOUGH_FULL']);

    // A wash whose full tanks went out on a truck cannot be voided until the run is
    const wash = await admin.post('/production/batches', { batch_date: D2, lines: [{ customer_id: null, qty: 5 }], worker_ids: w });
    assert.equal(wash.status, 201, JSON.stringify(wash.body));
    const run = await admin.post('/delivery/runs', { run_date: D2, shift: 'MORNING', vehicle_id: vehicle.id, driver_id: driver.id, qty_loaded: 15 });
    assert.equal(run.status, 201, JSON.stringify(run.body));
    const used = await admin.post(`/production/batches/${wash.body.id}/void`, { reason: 'ທົດສອບ' });
    assert.deepEqual([used.status, code(used)], [409, 'TANKS_USED']);
    assert.equal((await admin.post(`/delivery/runs/${run.body.id}/void`, { reason: 'ທົດສອບ' })).status, 200);
    assert.equal((await admin.post(`/production/batches/${wash.body.id}/void`, { reason: 'ທົດສອບ' })).status, 200);

    // Agents: wash only tanks dropped off and waiting; pick up only washed ones
    await admin.post('/tank-intakes', { intake_date: D2, customer_id: agentB.id, qty: 10 });
    const b = await models.Customer.findByPk(agentB.id);
    const waiting = b.tanks_stored - b.tanks_ready;
    const tooMany = await admin.post('/production/batches', { batch_date: D2, lines: [{ customer_id: agentB.id, qty: waiting + 1 }], worker_ids: w });
    assert.deepEqual([tooMany.status, code(tooMany), tooMany.body.error.details.unwashed], [409, 'AGENT_NOT_WAITING', waiting]);
    const notWashed = await sell(agentB, fill, b.tanks_ready + 1, D2);
    assert.deepEqual([notWashed.status, code(notWashed)], [409, 'AGENT_TANKS_NOT_WASHED']);
    assert.equal((await admin.post('/production/batches', { batch_date: D2, lines: [{ customer_id: agentB.id, qty: 5 }], worker_ids: w })).status, 201);
    const ok = await sell(agentB, fill, b.tanks_ready + 5, D2);
    assert.equal(ok.status, 201, JSON.stringify(ok.body));
    const notStored = await sell(agentB, fill, b.tanks_stored - b.tanks_ready - 5 + 1, D2);
    assert.deepEqual([notStored.status, code(notStored)], [409, 'AGENT_TANKS_NOT_STORED']);

    // Later test files start before go-live: drop the counts (test database only) so the guards are off again
    await models.TankStockMove.destroy({ where: { pool: 'FULL', type: 'COUNT' } });
  });
});
