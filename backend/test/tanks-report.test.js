// Plant tanks on a delivery run and in the tank report.
// House A holds 10 tanks, is planned for 10, drinks only 5: we hand over 5 and take 5 empties back.
const { models, sequelize, loginAs, userWithRole, api } = require('./helpers');
const { test, before, after, describe } = require('node:test');
const assert = require('node:assert/strict');

after(() => sequelize.close());

const DAY = '2026-11-14';

describe('tank tracking', () => {
  let admin;
  let staff;
  let w20;
  let run;
  const c = {};
  const stopOf = (r, cust) => r.stops.find((s) => s.customer_id === cust.id);
  const report = async (from = DAY, to = DAY) => (await admin.get(`/reports/tanks?date_from=${from}&date_to=${to}`)).body;
  const rowOf = (rep, cust) => rep.customers.find((x) => x.customer_id === cust.id);

  before(async () => {
    admin = api(await loginAs());
    staff = api(await userWithRole('tr_staff', 'STAFF'));
    w20 = await models.Product.findOne({ where: { code: 'W20' } });
    for (const [key, name] of [['a', 'ເຮືອນ A (tr)'], ['b', 'ເຮືອນ B (tr)']]) {
      c[key] = (await admin.post('/master/customers', { name, category: 'RETAIL' })).body;
      await admin.post(`/customers/${c[key].id}/prices`, { product_id: w20.id, price: 10000, effective_from: '2026-11-01' });
    }
    // House A already has 10 of our tanks
    const adj = await admin.post(`/customers/${c.a.id}/tanks/adjust`, { tanks_held: 10, note: 'ຍອດຍົກມາ (tr)' });
    assert.equal(adj.status, 200, JSON.stringify(adj.body));
    const vehicle = (await admin.post('/master/vehicles', { plate_no: 'ກທ 9999 (tr)' })).body;
    const driver = (await admin.post('/master/employees', { nickname: 'ຄົນຂັບ (tr)', is_driver: true })).body;
    const res = await admin.post('/delivery/runs', { run_date: DAY, shift: 'MORNING', vehicle_id: vehicle.id, driver_id: driver.id, qty_loaded: 100, carry_ids: [], customer_ids: [c.a.id, c.b.id] });
    assert.equal(res.status, 201, JSON.stringify(res.body));
    run = res.body;
  });

  test('a stop bills what was handed over and counts the empties taken back', async () => {
    const a = await admin.post(`/delivery/runs/${run.id}/stops/${stopOf(run, c.a).id}/deliver`, { items: [{ product_id: w20.id, qty: 5 }], tanks_returned: 5 });
    assert.equal(a.status, 200, JSON.stringify(a.body));
    const sa = stopOf(a.body, c.a);
    assert.deepEqual([sa.tanks, sa.empties, sa.sale.grand_total], [5, 5, 50000]);
    // House B has none of our tanks: 2 out, nothing back (default swap = what it holds)
    const b = await admin.post(`/delivery/runs/${run.id}/stops/${stopOf(run, c.b).id}/deliver`, { items: [{ product_id: w20.id, qty: 2 }] });
    assert.equal(b.status, 200, JSON.stringify(b.body));
    assert.equal(stopOf(b.body, c.b).empties, 0);
    // 100 loaded - 7 handed over = 93 full left; 5 empties on the truck
    const s = b.body.summary;
    assert.deepEqual([s.tanks_delivered, s.tanks_left, s.empties_returned], [7, 93, 5]);
    // A still holds 10 (5 back, 5 new), B now holds 2
    assert.equal((await models.Customer.findByPk(c.a.id)).tanks_held, 10);
    assert.equal((await models.Customer.findByPk(c.b.id)).tanks_held, 2);
  });

  test('the tank report shows each customer and the totals add up', async () => {
    const rep = await report();
    assert.deepEqual(rep.date_from, DAY);
    const a = rowOf(rep, c.a);
    const b = rowOf(rep, c.b);
    assert.deepEqual([a.held, a.out, a.returned], [10, 5, 5]);
    assert.deepEqual([b.held, b.out, b.returned], [2, 2, 0]);
    // The opening count was made today (not on the run date): it shows in today's range, not in DAY's
    assert.equal(a.adjusted, 0);
    for (const k of ['out', 'returned', 'adjusted']) assert.equal(rep.totals[k], rep.customers.reduce((s, x) => s + x[k], 0), k);
    assert.equal(rep.totals.at_customers, rep.customers.reduce((s, x) => s + x.held, 0));
    // This open run alone leaves 93 full tanks on a truck
    assert.ok(rep.totals.on_trucks >= 93, String(rep.totals.on_trucks));
    assert.ok(rep.totals.open_runs >= 1);
    // Agents use their own tanks and are not listed
    assert.ok(rep.customers.every((x) => x.customer_id !== null));
  });

  test('a voided bill leaves the report and gives the empties back', async () => {
    const fresh = (await admin.get(`/delivery/runs/${run.id}`)).body;
    const saleId = stopOf(fresh, c.b).sale_id;
    const v = await admin.post(`/sales/${saleId}/void`, { reason: 'ສົ່ງຜິດ (tr)' });
    assert.equal(v.status, 200, JSON.stringify(v.body));
    const b = rowOf(await report(), c.b);
    assert.ok(!b || (b.out === 0 && b.held === 0), JSON.stringify(b));
    const after = (await admin.get(`/delivery/runs/${run.id}`)).body.summary;
    assert.deepEqual([after.tanks_delivered, after.tanks_left, after.empties_returned], [5, 95, 5]);
  });

  test('the daily wash check counts water sold in plant tanks as tanks out', async () => {
    // After the void only house A's 5 tanks of water are left on DAY
    const rec = (await admin.get(`/production/reconcile?date_from=${DAY}&date_to=${DAY}`)).body;
    assert.deepEqual([rec.totals.tanks_out, rec.totals.tanks_water, rec.totals.diff], [5, 5, -5]);
    const dash = (await admin.get(`/reports/dashboard?date=${DAY}`)).body.tanks;
    assert.deepEqual([dash.out, dash.water, dash.charged], [5, 5, 5]);
  });

  test('plant tank pool: owned - at customers - on trucks, warns under the minimum', async () => {
    const tank = await models.Product.findOne({ where: { code: 'TANK20' } });
    const before = (await report()).pool;
    assert.ok(before, 'TANK20 is a tracked TANK product');
    // Count the plant's tanks so that exactly 20 sit at the plant, with a minimum of 30
    const owned = before.at_customers + before.on_trucks + 20;
    await tank.update({ min_stock: 30 });
    const cnt = await admin.post('/stock/adjustments', { mode: 'COUNT', product_id: tank.id, qty: owned, note: 'ນັບຕຸກ (tr)' });
    assert.equal(cnt.status, 201, JSON.stringify(cnt.body));
    const pool = (await report()).pool;
    assert.deepEqual(pool, { owned, at_customers: before.at_customers, on_trucks: before.on_trucks, at_plant: 20, min_stock: 30, low: true });
    // House A brings its 10 tanks back: at the plant 30, not under the minimum
    const back = await admin.post(`/customers/${c.a.id}/tanks/adjust`, { tanks_held: 0, note: 'ຄືນຕຸກ (tr)' });
    assert.equal(back.status, 200, JSON.stringify(back.body));
    const after = (await report()).pool;
    assert.deepEqual([after.at_customers, after.at_plant, after.low], [before.at_customers - 10, 30, false]);
    // The dashboard carries the same pool for its to-do box
    assert.deepEqual((await staff.get(`/reports/dashboard?date=${DAY}`)).body.plant_tanks, after);
    await tank.update({ min_stock: 0 });
  });

  test('bad ranges are refused and the report needs reports.view', async () => {
    assert.equal((await admin.get('/reports/tanks?date_from=2026-11-10&date_to=2026-11-01')).status, 400);
    assert.equal((await admin.get('/reports/tanks')).status, 400);
    assert.equal((await staff.get(`/reports/tanks?date_from=${DAY}&date_to=${DAY}`)).status, 403);
  });
});
