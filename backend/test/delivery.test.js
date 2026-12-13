// Delivery queue: plan a run by district/village in queue order, deliver (a sale at 13,000 per tank,
// paid on the spot or owed), skip with a reason, close with full tanks back, carry the rest.
const { models, sequelize, loginAs, userWithRole, api } = require('./helpers');
const { test, before, after, describe } = require('node:test');
const assert = require('node:assert/strict');

after(() => sequelize.close());

const DAY = '2026-11-07';
const NEXT = '2026-11-08';

describe('delivery queue', () => {
  let admin;
  let staff;
  let office;
  let w20;
  let cap;
  let cash;
  let vehicle;
  let driver;
  // A second truck and driver for runs that are out at the same time
  let truck2;
  let driver2;
  const c = {};
  const places = {};
  let run;
  const reload = async (model, id) => (await model.findByPk(id)).get({ plain: true });
  const stopOf = (r, customer) => r.stops.find((s) => s.customer_id === customer.id);
  // The run as it stands now (stops change with every action)
  const fresh = async () => { run = (await admin.get(`/delivery/runs/${run.id}`)).body; return run; };

  before(async () => {
    admin = api(await loginAs());
    staff = api(await userWithRole('d_staff', 'STAFF'));
    office = api(await userWithRole('d_office', 'OFFICE'));
    w20 = await models.Product.findOne({ where: { code: 'W20' } });
    // A cap product of its own, so other test files' cap stock is untouched
    cap = (await admin.post('/master/products', { code: 'CAPDLV', name: 'ຝາ (dlv)', unit: 'ອັນ', kind: 'CAP', is_sellable: true, track_stock: true })).body;
    await admin.post('/stock/adjustments', { mode: 'OPENING', product_id: cap.id, qty: 10, date: '2026-11-01' });
    const area = async (level, name, parent) => (await admin.post('/master/areas', { level, name, parent_id: parent?.id })).body;
    const prov = await area('PROVINCE', 'ນະຄອນຫຼວງ (dlv)');
    const xay = await area('DISTRICT', 'ໄຊທານີ (dlv)', prov);
    const sis = await area('DISTRICT', 'ສີສັດຕະນາກ (dlv)', prov);
    places.phonthan = await area('VILLAGE', 'ໂພນທັນ (dlv)', xay);
    places.dongdok = await area('VILLAGE', 'ດົງໂດກ (dlv)', xay);
    places.thongkang = await area('VILLAGE', 'ທົ່ງກາງ (dlv)', sis);
    places.xay = xay;
    const mk = async (key, body) => {
      c[key] = (await admin.post('/master/customers', { category: 'RETAIL', ...body })).body;
      await admin.post(`/customers/${c[key].id}/prices`, { product_id: w20.id, price: 13000, effective_from: '2026-11-01' });
    };
    // Queue order inside ບ້ານໂພນທັນ: seq 1, seq 2, then the one without a seq
    await mk('third', { name: 'ນາງ ຄຳ (dlv)', village_id: places.phonthan.id });
    await mk('second', { name: 'ທ້າວ ບຸນ (dlv)', village_id: places.phonthan.id, delivery_seq: 2, address: 'ຮ່ອມ 1' });
    await mk('first', { name: 'ນາງ ແກ້ວ (dlv)', village_id: places.phonthan.id, delivery_seq: 1, phone: '020 5555 0001' });
    await mk('other', { name: 'ທ້າວ ສີ (dlv)', village_id: places.dongdok.id, delivery_seq: 1 });
    await mk('oncall', { name: 'ຮ້ານ ໃໝ່ (dlv)', village_id: places.thongkang.id });
    c.agent = (await admin.post('/master/customers', { name: 'ຕົວແທນ (dlv)', category: 'AGENT' })).body;
    cash = (await admin.post('/master/money-accounts', { name: 'ເງິນສົດ ຄົນຂັບ (dlv)', type: 'CASH' })).body;
    vehicle = (await admin.post('/master/vehicles', { plate_no: 'ກຂ 1234 (dlv)' })).body;
    driver = (await admin.post('/master/employees', { nickname: 'ຄົນຂັບ (dlv)', is_driver: true })).body;
  });

  test('route options group villages under districts with customer counts', async () => {
    const res = await staff.get('/delivery/route-options');
    assert.equal(res.status, 200);
    const d = res.body.data.find((x) => x.district_id === places.xay.id);
    assert.deepEqual([d.district, d.province, d.customers], ['ໄຊທານີ (dlv)', 'ນະຄອນຫຼວງ (dlv)', 4]);
    assert.deepEqual(d.villages.map((x) => [x.village_id, x.customers]), [[places.dongdok.id, 1], [places.phonthan.id, 3]]);
  });

  test('route customers come in queue order: delivery_seq first, unset last', async () => {
    const res = await admin.get(`/delivery/route-customers?village_ids=${places.phonthan.id}`);
    assert.equal(res.status, 200);
    assert.deepEqual(res.body.data.map((x) => x.id), [c.first.id, c.second.id, c.third.id]);
    assert.deepEqual([res.body.data[0].village, res.body.data[0].district], ['ໂພນທັນ (dlv)', 'ໄຊທານີ (dlv)']);
    // Two villages: village name order, then the queue inside each
    const both = await admin.get(`/delivery/route-customers?village_ids=${places.phonthan.id}&village_ids=${places.dongdok.id}`);
    assert.deepEqual(both.body.data.map((x) => x.id), [c.other.id, c.first.id, c.second.id, c.third.id]);
  });

  test('create a run: stops keep the given order, agents and bad input refused', async () => {
    const base = { run_date: DAY, shift: 'MORNING', vehicle_id: vehicle.id, driver_id: driver.id, qty_loaded: 20 };
    assert.equal((await admin.post('/delivery/runs', { ...base, customer_ids: [c.agent.id] })).status, 400);
    assert.equal((await admin.post('/delivery/runs', { ...base, customer_ids: [c.first.id, c.first.id] })).status, 400);
    assert.equal((await admin.post('/delivery/runs', { ...base, qty_loaded: -1 })).status, 400);

    const res = await staff.post('/delivery/runs', { ...base, carry_ids: [], customer_ids: [c.first.id, c.second.id, c.third.id] });
    assert.equal(res.status, 201, JSON.stringify(res.body));
    run = res.body;
    assert.match(run.run_no, /^DR-\d{4}-\d{5}$/);
    assert.deepEqual(run.stops.map((s) => [s.customer_id, s.seq, s.status]), [[c.first.id, 1, 'PENDING'], [c.second.id, 2, 'PENDING'], [c.third.id, 3, 'PENDING']]);
    assert.equal(stopOf(run, c.first).customer.phone, '020 5555 0001');
    assert.equal(run.summary.tanks_left, 20);
  });

  test('add an on-call stop at the end; the same customer twice is refused', async () => {
    const res = await admin.post(`/delivery/runs/${run.id}/stops`, { customer_id: c.oncall.id, qty_planned: 3, note: 'ໂທມາສັ່ງ' });
    assert.equal(res.status, 201);
    assert.deepEqual([stopOf(res.body, c.oncall).seq, stopOf(res.body, c.oncall).qty_planned], [4, 3]);
    assert.equal((await admin.post(`/delivery/runs/${run.id}/stops`, { customer_id: c.oncall.id })).body.error.code, 'STOP_EXISTS');
  });

  test('move a stop up swaps it with its neighbour', async () => {
    const stop = stopOf(await fresh(), c.third);
    const res = await admin.post(`/delivery/runs/${run.id}/stops/${stop.id}/move`, { direction: 'up' });
    assert.equal(res.status, 200);
    assert.deepEqual(res.body.stops.map((s) => s.customer_id), [c.first.id, c.third.id, c.second.id, c.oncall.id]);
  });

  test('deliver and pay in full: 2 tanks x 13,000 = 26,000 cash, nothing owed', async () => {
    const stop = stopOf(await fresh(), c.first);
    const res = await admin.post(`/delivery/runs/${run.id}/stops/${stop.id}/deliver`, {
      items: [{ product_id: w20.id, qty: 2 }],
      payment: { method: 'CASH', money_account_id: cash.id },
    });
    assert.equal(res.status, 200, JSON.stringify(res.body));
    const s = stopOf(res.body, c.first);
    assert.equal(s.status, 'DELIVERED');
    assert.deepEqual([s.sale.grand_total, s.sale.paid_amount, s.sale.balance_due, s.tanks], [26000, 26000, 0, 2]);
    const sale = await reload(models.Sale, s.sale_id);
    assert.deepEqual([sale.channel, sale.shift, sale.sale_date, sale.delivery_run_id], ['WEEKEND', 'MORNING', DAY, run.id]);
    assert.equal((await reload(models.MoneyAccount, cash.id)).balance, 26000);
    assert.equal((await reload(models.Customer, c.first.id)).balance_due, 0);
    // The same stop cannot be delivered twice
    const again = await admin.post(`/delivery/runs/${run.id}/stops/${stop.id}/deliver`, { items: [{ product_id: w20.id, qty: 2 }] });
    assert.equal(again.body.error.code, 'STOP_NOT_PENDING');
    // The run form is told who already got water that day (a hint: a second order is still allowed)
    const routeOn = async (date) => (await admin.get(`/delivery/route-customers?village_ids=${places.phonthan.id}&date=${date}`)).body.data;
    assert.deepEqual((await routeOn(DAY)).find((x) => x.id === c.first.id).received_on_date, { bills: 1, qty: 2 });
    assert.equal((await routeOn(DAY)).find((x) => x.id === c.second.id).received_on_date, null);
    assert.equal((await routeOn(NEXT)).find((x) => x.id === c.first.id).received_on_date, null);
    // ...and what each got on their latest earlier bill, to suggest the tanks to load (that day's own bill not counted)
    assert.equal((await routeOn(NEXT)).find((x) => x.id === c.first.id).last_qty, 2);
    assert.equal((await routeOn(DAY)).find((x) => x.id === c.first.id).last_qty, null);
    assert.equal((await routeOn(NEXT)).find((x) => x.id === c.second.id).last_qty, null);
  });

  test('deliver on credit with a cap: 3 x 13,000 owed, the cap leaves stock', async () => {
    const stop = stopOf(await fresh(), c.oncall);
    const capBefore = (await reload(models.Product, cap.id)).stock_qty;
    await admin.post('/customers/' + c.oncall.id + '/prices', { product_id: cap.id, price: 5000, effective_from: '2026-11-01' });
    const res = await admin.post(`/delivery/runs/${run.id}/stops/${stop.id}/deliver`, { items: [{ product_id: w20.id, qty: 3 }, { product_id: cap.id, qty: 1 }] });
    assert.equal(res.status, 200, JSON.stringify(res.body));
    const s = stopOf(res.body, c.oncall);
    assert.deepEqual([s.sale.grand_total, s.sale.balance_due, s.tanks], [44000, 44000, 3]);
    assert.equal((await reload(models.Customer, c.oncall.id)).balance_due, 44000);
    assert.equal((await reload(models.Product, cap.id)).stock_qty, capBefore - 1);
    assert.deepEqual([res.body.summary.tanks_delivered, res.body.summary.billed, res.body.summary.collected, res.body.summary.unpaid, res.body.summary.tanks_left], [5, 70000, 26000, 44000, 15]);
  });

  test('prices come from the customer, not the request; staff cannot discount or take money', async () => {
    const stop = stopOf(await fresh(), c.third);
    const priced = await staff.post(`/delivery/runs/${run.id}/stops/${stop.id}/deliver`, { items: [{ product_id: w20.id, qty: 1, unit_price: 1 }], discount: 1000 });
    assert.equal(priced.status, 403);
    const paid = await staff.post(`/delivery/runs/${run.id}/stops/${stop.id}/deliver`, { items: [{ product_id: w20.id, qty: 1 }], payment: { method: 'CASH', money_account_id: cash.id } });
    assert.equal(paid.status, 403);
    const tooMuch = await admin.post(`/delivery/runs/${run.id}/stops/${stop.id}/deliver`, { items: [{ product_id: w20.id, qty: 1 }], payment: { method: 'CASH', money_account_id: cash.id, amount: 13001 } });
    assert.equal(tooMuch.status, 400);
    // The failed attempts left nothing behind
    assert.equal((await reload(models.DeliveryStop, stop.id)).status, 'PENDING');
    assert.equal((await reload(models.Customer, c.third.id)).balance_due, 0);
  });

  test('skip needs a reason and can be undone while the run is out', async () => {
    const stop = stopOf(await fresh(), c.third);
    assert.equal((await admin.post(`/delivery/runs/${run.id}/stops/${stop.id}/skip`, {})).status, 400);
    const res = await admin.post(`/delivery/runs/${run.id}/stops/${stop.id}/skip`, { reason: 'ບໍ່ຢູ່ເຮືອນ' });
    assert.equal(stopOf(res.body, c.third).status, 'SKIPPED');
    const back = await admin.post(`/delivery/runs/${run.id}/stops/${stop.id}/reopen`, {});
    assert.equal(stopOf(back.body, c.third).status, 'PENDING');
    await admin.post(`/delivery/runs/${run.id}/stops/${stop.id}/skip`, { reason: 'ບໍ່ຢູ່ເຮືອນ' });
  });

  test('pin a stop house from the phone GPS: only lat/lng change, staff with delivery rights can', async () => {
    const stop = stopOf(await fresh(), c.second);
    const url = `/delivery/runs/${run.id}/stops/${stop.id}/pin`;
    assert.equal((await staff.post(url, { lat: 95, lng: 102.6 })).status, 400);
    assert.equal((await staff.post(url, { lat: 18.01, lng: 'x' })).status, 400);
    assert.equal((await staff.post(url, {})).status, 400);
    const res = await staff.post(url, { lat: 18.0123456, lng: 102.6543219 });
    assert.equal(res.status, 200);
    const row = await reload(models.Customer, c.second.id);
    assert.deepEqual([Number(row.lat), Number(row.lng), row.name, row.address], [18.0123456, 102.6543219, c.second.name, 'ຮ່ອມ 1']);
    assert.deepEqual([stopOf(await fresh(), c.second).customer.lat, run.stops.length > 0].map(Number), [18.0123456, 1]);
    const log = await models.AuditLog.findOne({ where: { action: 'PIN', record_id: c.second.id }, order: [['id', 'DESC']] });
    assert.ok(log);
    // a stop of another run is not found
    assert.equal((await staff.post(`/delivery/runs/${run.id + 100000}/stops/${stop.id}/pin`, { lat: 18, lng: 102 })).status, 404);
  });

  test('close: full tanks back cannot exceed the load; waiting stops are carried', async () => {
    assert.equal((await admin.post(`/delivery/runs/${run.id}/close`, { qty_returned_full: 21 })).status, 400);
    const res = await admin.post(`/delivery/runs/${run.id}/close`, { qty_returned_full: 15 });
    assert.equal(res.status, 200);
    assert.equal(res.body.status, 'CLOSED');
    assert.deepEqual(res.body.stops.map((s) => s.status), ['DELIVERED', 'SKIPPED', 'CARRIED', 'DELIVERED']);
    const late = await admin.post(`/delivery/runs/${run.id}/stops/${stopOf(res.body, c.second).id}/deliver`, { items: [{ product_id: w20.id, qty: 1 }] });
    assert.equal(late.body.error.code, 'RUN_NOT_OPEN');
  });

  test('carried stops wait for the next run and are picked up once', async () => {
    const waiting = (await admin.get('/delivery/carryover')).body.data.filter((s) => s.run_id === run.id);
    assert.deepEqual(waiting.map((s) => s.customer_id), [c.second.id]);
    const base = { run_date: NEXT, shift: 'MORNING', vehicle_id: vehicle.id, driver_id: driver.id, qty_loaded: 10 };
    const next = await admin.post('/delivery/runs', { ...base, carry_ids: [waiting[0].id], customer_ids: [c.second.id, c.other.id] });
    assert.equal(next.status, 201, JSON.stringify(next.body));
    // The carried stop comes first and the duplicate customer is not added again
    assert.deepEqual(next.body.stops.map((s) => [s.customer_id, s.carried_from_id]), [[c.second.id, waiting[0].id], [c.other.id, null]]);
    assert.equal((await admin.get('/delivery/carryover')).body.data.filter((s) => s.run_id === run.id).length, 0);
    assert.equal((await admin.post('/delivery/runs', { ...base, carry_ids: [waiting[0].id] })).status, 409);

    // Voiding the new run puts its waiting stops back in the carry-over list
    assert.equal((await admin.post(`/delivery/runs/${next.body.id}/void`, {})).status, 400);
    const voided = await admin.post(`/delivery/runs/${next.body.id}/void`, { reason: 'ວາງແຜນຜິດ' });
    assert.equal(voided.body.status, 'VOID');
    const again = (await admin.get('/delivery/carryover')).body.data.map((s) => s.customer_id);
    assert.ok(again.includes(c.second.id) && again.includes(c.other.id));
  });

  test('voiding a delivered bill sends the stop back to the queue; a run with bills cannot be voided', async () => {
    const res = await admin.post('/delivery/runs', { run_date: NEXT, shift: 'EVENING', vehicle_id: vehicle.id, driver_id: driver.id, qty_loaded: 5, customer_ids: [c.third.id] });
    const stop = res.body.stops[0];
    const done = await admin.post(`/delivery/runs/${res.body.id}/stops/${stop.id}/deliver`, { items: [{ product_id: w20.id, qty: 1 }] });
    assert.equal((await admin.post(`/delivery/runs/${res.body.id}/void`, { reason: 'x' })).body.error.code, 'HAS_SALES');
    const saleId = done.body.stops[0].sale_id;
    assert.equal((await admin.post(`/sales/${saleId}/void`, { reason: 'ສົ່ງຜິດຄົນ' })).status, 200);
    const after = (await admin.get(`/delivery/runs/${res.body.id}`)).body;
    assert.deepEqual([after.stops[0].status, after.stops[0].sale_id], ['PENDING', null]);
    assert.equal((await reload(models.Customer, c.third.id)).balance_due, 0);
    // With its bill voided the run can be voided, which frees the truck for the next tests
    assert.equal((await admin.post(`/delivery/runs/${res.body.id}/void`, { reason: 'ທົດສອບ' })).status, 200);
  });

  test('list runs with stop counts; roles without delivery rights are refused', async () => {
    const res = await office.get(`/delivery/runs?date_from=${DAY}&date_to=${DAY}`);
    assert.equal(res.status, 200);
    const mine = res.body.data.find((r) => r.id === run.id);
    assert.deepEqual(mine.stop_counts, { total: 4, pending: 0, delivered: 2, skipped: 1, carried: 1 });

    // filters by driver and truck: only that driver's / truck's runs; a bad id is refused
    const byDriver = (await office.get(`/delivery/runs?driver_id=${driver.id}`)).body.data;
    assert.ok(byDriver.length > 0 && byDriver.every((r) => r.driver.id === driver.id));
    const byTruck = (await office.get(`/delivery/runs?vehicle_id=${vehicle.id}&limit=1`)).body.data;
    assert.equal(byTruck.length, 1);
    assert.equal(byTruck[0].vehicle.id, vehicle.id);
    assert.equal((await office.get(`/delivery/runs?driver_id=${driver.id + 100000}`)).body.data.length, 0);
    assert.equal((await office.get('/delivery/runs?driver_id=abc')).status, 400);

    const role = await models.Role.findOne({ where: { code: 'STAFF' } });
    const kept = await models.RolePermission.findAll({ where: { role_id: role.id, permission_code: ['delivery.view', 'delivery.manage'] } });
    assert.equal(kept.length, 2);
    await models.RolePermission.destroy({ where: { role_id: role.id, permission_code: ['delivery.view', 'delivery.manage'] } });
    try {
      const plain = api(await loginAs('d_staff', 'd_staff-pass-1'));
      assert.equal((await plain.get('/delivery/runs')).status, 403);
      assert.equal((await plain.post('/delivery/runs', {})).status, 403);
    } finally {
      await models.RolePermission.bulkCreate(kept.map((k) => ({ role_id: k.role_id, permission_code: k.permission_code })));
    }
  });

  test('the order arranged when opening a run is saved as each village queue', async () => {
    const base = { run_date: DAY, shift: 'EXTRA', vehicle_id: vehicle.id, driver_id: driver.id, qty_loaded: 5 };
    const seqOf = async () => Object.fromEntries((await models.Customer.findAll({ where: { id: [c.first.id, c.second.id, c.third.id, c.other.id] } })).map((x) => [x.id, x.delivery_seq]));
    const before = await seqOf();
    // A bad id anywhere refuses the whole run and leaves the queue as it was
    const bad = await admin.post('/delivery/runs', { ...base, customer_ids: [c.third.id], queue_order: [c.third.id, c.agent.id] });
    assert.equal(bad.status, 400, JSON.stringify(bad.body));
    assert.deepEqual(await seqOf(), before);
    // ນາງ ຄຳ (no number yet) moved to the front of ໂພນທັນ; ທ້າວ ສີ alone in ດົງໂດກ stays 1
    const res = await staff.post('/delivery/runs', { ...base, customer_ids: [c.third.id], queue_order: [c.third.id, c.first.id, c.second.id, c.other.id] });
    assert.equal(res.status, 201, JSON.stringify(res.body));
    assert.deepEqual(await seqOf(), { [c.third.id]: 1, [c.first.id]: 2, [c.second.id]: 3, [c.other.id]: 1 });
    const route = (await admin.get(`/delivery/route-customers?village_ids=${places.phonthan.id}`)).body.data.map((x) => x.id);
    assert.deepEqual(route, [c.third.id, c.first.id, c.second.id]);
    // The change is in the audit log
    assert.equal(await models.AuditLog.count({ where: { action: 'QUEUE', table_name: 'customers' } }), 1);
    assert.equal((await admin.post(`/delivery/runs/${res.body.id}/void`, { reason: 'ທົດສອບຄິວ' })).status, 200);
  });

  test('a stop cannot take more full tanks than are left on the truck', async () => {
    // 4 loaded; the house wants 10: 10 is refused and nothing is billed, 4 goes through, then the truck is empty
    const run = (await admin.post('/delivery/runs', { run_date: NEXT, shift: 'EXTRA', vehicle_id: vehicle.id, driver_id: driver.id, qty_loaded: 4, customer_ids: [c.first.id, c.second.id] })).body;
    const stopA = run.stops.find((x) => x.customer_id === c.first.id);
    const stopB = run.stops.find((x) => x.customer_id === c.second.id);
    const bills = await models.Sale.count();
    const ten = await admin.post(`/delivery/runs/${run.id}/stops/${stopA.id}/deliver`, { items: [{ product_id: w20.id, qty: 10 }] });
    assert.equal(ten.status, 409, JSON.stringify(ten.body));
    assert.deepEqual([ten.body.error.code, ten.body.error.details.left], ['TRUCK_SHORT', 4]);
    assert.equal(await models.Sale.count(), bills);
    const four = await admin.post(`/delivery/runs/${run.id}/stops/${stopA.id}/deliver`, { items: [{ product_id: w20.id, qty: 4 }] });
    assert.equal(four.status, 200, JSON.stringify(four.body));
    assert.equal(four.body.summary.tanks_left, 0);
    const none = await admin.post(`/delivery/runs/${run.id}/stops/${stopB.id}/deliver`, { items: [{ product_id: w20.id, qty: 1 }] });
    assert.deepEqual([none.status, none.body.error.details.left], [409, 0]);
    // Caps and other items are not tanks and do not count against the load
    const sale = (await admin.get(`/delivery/runs/${run.id}`)).body.stops.find((x) => x.customer_id === c.first.id).sale_id;
    assert.equal((await admin.post(`/sales/${sale}/void`, { reason: 'ທົດສອບລົດ' })).status, 200);
    const back = (await admin.get(`/delivery/runs/${run.id}`)).body.summary;
    assert.equal(back.tanks_left, 4);
    assert.equal((await admin.post(`/delivery/runs/${run.id}/void`, { reason: 'ທົດສອບລົດ' })).status, 200);
  });

  test('one open run per truck and per driver, only staff ticked as drivers, a waiting customer is not queued twice', async () => {
    truck2 = (await admin.post('/master/vehicles', { plate_no: 'ກຂ 5678 (dlv)' })).body;
    driver2 = (await admin.post('/master/employees', { nickname: 'ຄົນຂັບ 2 (dlv)', is_driver: true })).body;
    const washer = (await admin.post('/master/employees', { nickname: 'ຄົນລ້າງ (dlv)', is_washer: true })).body;
    const base = { run_date: '2026-12-02', shift: 'MORNING', qty_loaded: 5 };

    const notDriver = await admin.post('/delivery/runs', { ...base, vehicle_id: truck2.id, driver_id: washer.id });
    assert.deepEqual([notDriver.status, notDriver.body.error.code], [400, 'NOT_DRIVER']);

    const a = await admin.post('/delivery/runs', { ...base, vehicle_id: vehicle.id, driver_id: driver.id, customer_ids: [c.second.id] });
    assert.equal(a.status, 201, JSON.stringify(a.body));
    const runs = await models.DeliveryRun.count();
    const sameTruck = await admin.post('/delivery/runs', { ...base, vehicle_id: vehicle.id, driver_id: driver2.id });
    assert.deepEqual([sameTruck.status, sameTruck.body.error.code, sameTruck.body.error.details.run_no], [409, 'VEHICLE_BUSY', a.body.run_no]);
    const sameDriver = await admin.post('/delivery/runs', { ...base, vehicle_id: truck2.id, driver_id: driver.id });
    assert.deepEqual([sameDriver.status, sameDriver.body.error.code], [409, 'DRIVER_BUSY']);
    const twice = await admin.post('/delivery/runs', { ...base, vehicle_id: truck2.id, driver_id: driver2.id, customer_ids: [c.second.id] });
    assert.deepEqual([twice.status, twice.body.error.code, twice.body.error.details.run_no], [409, 'CUSTOMER_ON_RUN', a.body.run_no]);
    assert.equal(await models.DeliveryRun.count(), runs, 'a refused run leaves nothing behind');

    // The run form is told who is busy and which customers are already waiting
    const opts = (await admin.get('/delivery/route-options')).body;
    assert.ok(opts.busy.some((x) => x.run_no === a.body.run_no && x.vehicle_id === vehicle.id && x.driver_id === driver.id));
    assert.ok('tank_pool' in opts);
    const route = (await admin.get(`/delivery/route-customers?village_ids=${places.phonthan.id}`)).body.data;
    assert.equal(route.find((x) => x.id === c.second.id).on_run, a.body.run_no);
    assert.equal(route.find((x) => x.id === c.first.id).on_run, null);

    // Another truck may go out at the same time, but cannot pick up the waiting customer on the way
    const b2 = await admin.post('/delivery/runs', { ...base, vehicle_id: truck2.id, driver_id: driver2.id });
    assert.equal(b2.status, 201, JSON.stringify(b2.body));
    const add = await admin.post(`/delivery/runs/${b2.body.id}/stops`, { customer_id: c.second.id });
    assert.deepEqual([add.status, add.body.error.code], [409, 'CUSTOMER_ON_RUN']);

    for (const id of [a.body.id, b2.body.id]) assert.equal((await admin.post(`/delivery/runs/${id}/void`, { reason: 'ທົດສອບລົດຊ້ອນ' })).status, 200);
    // Once that run is gone the customer can be queued again
    assert.equal((await admin.get(`/delivery/route-customers?village_ids=${places.phonthan.id}`)).body.data.find((x) => x.id === c.second.id).on_run, null);
  });

  test('a customer left over twice shows once in the carry-over list, as the latest stop', async () => {
    const base = { run_date: '2026-12-03', qty_loaded: 5, vehicle_id: vehicle.id, driver_id: driver.id };
    const waitingFor = async (id) => (await admin.get('/delivery/carryover')).body.data.filter((s) => s.customer_id === id);
    // Run X closes without reaching ທ້າວ ສີ: he waits once
    const x = (await admin.post('/delivery/runs', { ...base, shift: 'MORNING', customer_ids: [c.other.id] })).body;
    assert.equal((await admin.post(`/delivery/runs/${x.id}/close`, { qty_returned_full: 5 })).status, 200);
    const oldStop = (await waitingFor(c.other.id))[0];
    assert.equal(oldStop.run.run_no, x.run_no);
    // Run Y picks him from the village list instead of the leftover: while Y is out he is not waiting
    const y = (await admin.post('/delivery/runs', { ...base, shift: 'EVENING', customer_ids: [c.other.id] })).body;
    assert.deepEqual(await waitingFor(c.other.id), []);
    // Y closes without reaching him again: one row, from Y, not two
    assert.equal((await admin.post(`/delivery/runs/${y.id}/close`, { qty_returned_full: 5 })).status, 200);
    const rows = await waitingFor(c.other.id);
    assert.deepEqual(rows.map((s) => s.run.run_no), [y.run_no]);
    // The settled leftover from X cannot be carried any more; the latest one can
    const z = { ...base, run_date: '2026-12-04', shift: 'MORNING' };
    const stale = await admin.post('/delivery/runs', { ...z, carry_ids: [oldStop.id] });
    assert.equal(stale.status, 400, JSON.stringify(stale.body));
    const ok = await admin.post('/delivery/runs', { ...z, carry_ids: [rows[0].id] });
    assert.equal(ok.status, 201, JSON.stringify(ok.body));
    assert.equal(ok.body.stops[0].carried_from_id, rows[0].id);
    assert.equal((await admin.post(`/delivery/runs/${ok.body.id}/void`, { reason: 'ທົດສອບຄ້າງຊ້ຳ' })).status, 200);
  });

  test('tanks a short stop still owes wait in the carry-over list and go on the next run', async () => {
    const runA = (await admin.post('/delivery/runs', { run_date: '2026-12-01', shift: 'MORNING', vehicle_id: vehicle.id, driver_id: driver.id, qty_loaded: 4, customer_ids: [c.first.id] })).body;
    const stop = runA.stops[0];
    assert.equal((await admin.post(`/delivery/runs/${runA.id}/stops/${stop.id}/deliver`, { items: [{ product_id: w20.id, qty: 4 }], qty_owed: -1 })).status, 400);
    const done = await admin.post(`/delivery/runs/${runA.id}/stops/${stop.id}/deliver`, { items: [{ product_id: w20.id, qty: 4 }], qty_owed: 6 });
    assert.equal(done.status, 200, JSON.stringify(done.body));
    assert.equal(done.body.stops[0].qty_owed, 6);
    // Waiting while run A is still out, planned for just the 6 still owed
    let wait = (await admin.get('/delivery/carryover')).body.data.find((x) => x.id === stop.id);
    assert.deepEqual([wait.status, wait.qty_planned], ['DELIVERED', 6]);
    // Run A is still out, so run B goes on the second truck
    const runB = (await admin.post('/delivery/runs', { run_date: '2026-12-01', shift: 'EVENING', vehicle_id: truck2.id, driver_id: driver2.id, qty_loaded: 20, carry_ids: [stop.id] })).body;
    assert.deepEqual([runB.stops[0].customer_id, runB.stops[0].qty_planned, runB.stops[0].carried_from_id], [c.first.id, 6, stop.id]);
    wait = (await admin.get('/delivery/carryover')).body.data.find((x) => x.id === stop.id);
    assert.equal(wait, undefined);
    // Voiding the short bill clears what it owed
    const saleId = (await admin.get(`/delivery/runs/${runA.id}`)).body.stops[0].sale_id;
    assert.equal((await admin.post(`/sales/${saleId}/void`, { reason: 'ທົດສອບ' })).status, 200);
    const back = (await admin.get(`/delivery/runs/${runA.id}`)).body.stops[0];
    assert.deepEqual([back.status, back.qty_owed], ['PENDING', null]);
  });
});
