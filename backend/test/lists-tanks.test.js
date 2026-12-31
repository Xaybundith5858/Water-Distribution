// Editable lists (places, positions, skip reasons), system codes, and the plant tanks customers hold
const { models, sequelize, loginAs, userWithRole, api } = require('./helpers');
const { test, before, after, describe } = require('node:test');
const assert = require('node:assert/strict');

after(() => sequelize.close());

describe('places and lists', () => {
  let admin;
  let staff;
  let office;
  before(async () => {
    admin = api(await loginAs());
    staff = api(await userWithRole('lt_staff', 'STAFF'));
    office = api(await userWithRole('lt_office', 'OFFICE'));
  });

  test('province > district > village: parents checked, names unique per parent', async () => {
    const prov = await admin.post('/master/areas', { level: 'PROVINCE', name: 'ແຂວງ (lt)' });
    assert.equal(prov.status, 201, JSON.stringify(prov.body));
    assert.equal((await admin.post('/master/areas', { level: 'PROVINCE', name: 'ແຂວງ (lt)' })).body.error.code, 'DUPLICATE');
    const dA = (await admin.post('/master/areas', { level: 'DISTRICT', name: 'ເມືອງ A (lt)', parent_id: prov.body.id })).body;
    const dB = (await admin.post('/master/areas', { level: 'DISTRICT', name: 'ເມືອງ B (lt)', parent_id: prov.body.id })).body;
    // A village needs a district; a district needs a province; a province has no parent
    assert.equal((await admin.post('/master/areas', { level: 'VILLAGE', name: 'x', parent_id: prov.body.id })).status, 400);
    assert.equal((await admin.post('/master/areas', { level: 'VILLAGE', name: 'x' })).status, 400);
    assert.equal((await admin.post('/master/areas', { level: 'DISTRICT', name: 'x', parent_id: dA.id })).status, 400);
    assert.equal((await admin.post('/master/areas', { level: 'PROVINCE', name: 'x', parent_id: prov.body.id })).status, 400);
    for (const n of ['ບ້ານ 1 (lt)', 'ບ້ານ 2 (lt)']) await admin.post('/master/areas', { level: 'VILLAGE', name: n, parent_id: dA.id });
    // The same village name may exist in another district, but not twice in one
    assert.equal((await admin.post('/master/areas', { level: 'VILLAGE', name: 'ບ້ານ 1 (lt)', parent_id: dB.id })).status, 201);
    assert.equal((await admin.post('/master/areas', { level: 'VILLAGE', name: 'ບ້ານ 1 (lt)', parent_id: dA.id })).status, 409);

    // Choose district A: only its villages
    const inA = await staff.get(`/master/areas?level=VILLAGE&parent_id=${dA.id}`);
    assert.equal(inA.status, 200);
    assert.deepEqual(inA.body.data.map((x) => x.name), ['ບ້ານ 1 (lt)', 'ບ້ານ 2 (lt)']);

    // Rename yes; moving to another parent or level is ignored
    const v1 = inA.body.data[0];
    const ren = await admin.patch(`/master/areas/${v1.id}`, { name: 'ບ້ານ ໜຶ່ງ (lt)', parent_id: dB.id, level: 'PROVINCE' });
    assert.equal(ren.status, 200);
    assert.deepEqual([ren.body.name, ren.body.parent_id, ren.body.level], ['ບ້ານ ໜຶ່ງ (lt)', dA.id, 'VILLAGE']);
    assert.equal((await admin.patch(`/master/areas/${v1.id}`, { name: 'ບ້ານ 2 (lt)' })).status, 409);
    // Who cannot manage customers cannot add places
    assert.equal((await staff.post('/master/areas', { level: 'PROVINCE', name: 'y' })).status, 403);
  });

  test('a customer stores its village and shows the whole place', async () => {
    const prov = (await admin.post('/master/areas', { level: 'PROVINCE', name: 'ແຂວງ C (lt)' })).body;
    const dist = (await admin.post('/master/areas', { level: 'DISTRICT', name: 'ເມືອງ C (lt)', parent_id: prov.id })).body;
    const vil = (await admin.post('/master/areas', { level: 'VILLAGE', name: 'ບ້ານ C (lt)', parent_id: dist.id })).body;
    assert.equal((await admin.post('/master/customers', { name: 'x', category: 'RETAIL', village_id: dist.id })).status, 400);
    const c = await admin.post('/master/customers', { name: 'ລູກຄ້າ ບ້ານ C (lt)', category: 'RETAIL', village_id: vil.id });
    assert.equal(c.status, 201);
    assert.deepEqual([c.body.village, c.body.district, c.body.province, c.body.district_id], ['ບ້ານ C (lt)', 'ເມືອງ C (lt)', 'ແຂວງ C (lt)', dist.id]);
    const byVillage = await admin.get(`/master/customers?village_id=${vil.id}`);
    assert.deepEqual(byVillage.body.data.map((x) => x.id), [c.body.id]);
    // null clears the village
    const cleared = await admin.patch(`/master/customers/${c.body.id}`, { village_id: null });
    assert.equal(cleared.status, 200);
    assert.equal(cleared.body.village_id, null);
    assert.equal(cleared.body.village, null);
    // A required field sent empty is ignored, not wiped
    assert.equal((await admin.patch(`/master/customers/${c.body.id}`, { name: null })).status, 400);
  });

  test('codes are made by the system, in order, whatever the request says', async () => {
    const a = (await admin.post('/master/customers', { name: 'ລະຫັດ 1 (lt)', category: 'RETAIL', code: 'C0000' })).body;
    const b = (await admin.post('/master/customers', { name: 'ລະຫັດ 2 (lt)', category: 'RETAIL' })).body;
    assert.match(a.code, /^C\d{3,}$/);
    assert.equal(Number(b.code.slice(1)), Number(a.code.slice(1)) + 1);
    // Editing cannot change it either
    await admin.patch(`/master/customers/${a.id}`, { code: 'X1', name: 'ລະຫັດ 1 ແກ້ (lt)' });
    assert.equal((await admin.get(`/master/customers/${a.id}`)).body.code, a.code);
    const e = (await admin.post('/master/employees', { nickname: 'ລະຫັດ (lt)', code: 'ZZZ' })).body;
    assert.match(e.code, /^E\d{3,}$/);
  });

  test('positions and skip reasons are editable lists', async () => {
    assert.equal((await office.post('/master/list-items', { list_key: 'POSITION', name: 'y' })).status, 403);
    assert.equal((await admin.post('/master/list-items', { list_key: 'COLOUR', name: 'y' })).status, 400);
    const pos = await admin.post('/master/list-items', { list_key: 'POSITION', name: 'ຜູ້ຈັດການ (lt)', sort_order: 9 });
    assert.equal(pos.status, 201);
    assert.equal((await admin.post('/master/list-items', { list_key: 'POSITION', name: 'ຜູ້ຈັດການ (lt)' })).status, 409);
    const reason = (await admin.post('/master/list-items', { list_key: 'SKIP_REASON', name: 'ຝົນຕົກ (lt)' })).body;
    const listed = await staff.get('/master/list-items?list_key=POSITION&limit=100');
    assert.ok(listed.body.data.some((x) => x.id === pos.body.id));
    assert.ok(!listed.body.data.some((x) => x.id === reason.id));

    const emp = await admin.post('/master/employees', { nickname: 'ຕຳແໜ່ງ (lt)', position_id: pos.body.id });
    assert.equal(emp.status, 201);
    assert.equal(emp.body.position_name, 'ຜູ້ຈັດການ (lt)');
    // A skip reason is not a position
    assert.equal((await admin.post('/master/employees', { nickname: 'x', position_id: reason.id })).status, 400);
    // Renaming the item renames it everywhere
    await admin.patch(`/master/list-items/${pos.body.id}`, { name: 'ຫົວໜ້າ (lt)', list_key: 'SKIP_REASON' });
    assert.equal((await admin.get(`/master/employees/${emp.body.id}`)).body.position_name, 'ຫົວໜ້າ (lt)');
    assert.equal((await admin.get(`/master/list-items/${pos.body.id}`)).body.list_key, 'POSITION');
  });
});

describe('plant tanks and deposit', () => {
  let admin;
  let staff;
  let w20;
  let acc;
  let original;
  const today = '2026-11-02';
  const bill = (customer, qty, extra = {}) => admin.post('/sales', { sale_date: today, shift: 'MORNING', channel: 'VILLAGE', customer_id: customer.id, items: [{ product_id: w20.id, qty }], ...extra });
  const tanksOf = async (c) => (await admin.get(`/customers/${c.id}/tanks`)).body;

  before(async () => {
    admin = api(await loginAs());
    staff = api(await userWithRole('lt_staff2', 'STAFF'));
    w20 = await models.Product.findOne({ where: { code: 'W20' } });
    acc = (await admin.post('/master/money-accounts', { name: 'ເງິນ (lt)', type: 'CASH' })).body;
    original = (await admin.get('/settings/company')).body;
    assert.equal((await admin.patch('/settings/company', { tank_deposit_amount: 50000 })).status, 200);
  });
  after(async () => {
    await admin.patch('/settings/company', { tank_deposit_amount: original.tank_deposit_amount });
  });

  const newCustomer = async (name, extra = {}) => {
    const c = (await admin.post('/master/customers', { name, category: 'RETAIL', ...extra })).body;
    await admin.post(`/customers/${c.id}/prices`, { product_id: w20.id, price: 13000, effective_from: '2026-11-01' });
    return c;
  };

  test('home customer: first water leaves tanks with them, then a straight swap; no deposit', async () => {
    const c = await newCustomer('ບ້ານ ທຳມະດາ (lt)');
    const first = await bill(c, 2);
    assert.equal(first.status, 201, JSON.stringify(first.body));
    assert.deepEqual([first.body.deposit_amount, first.body.grand_total], [0, 26000]);
    assert.equal((await tanksOf(c)).customer.tanks_held, 2);
    // Next time they swap two empties: still two held
    await bill(c, 2);
    assert.equal((await tanksOf(c)).customer.tanks_held, 2);
    // Three this time: one more held
    const q = await admin.post('/sales/quote', { sale_date: today, shift: 'MORNING', channel: 'VILLAGE', customer_id: c.id, items: [{ product_id: w20.id, qty: 3 }] });
    assert.deepEqual([q.body.tanks.returned, q.body.tanks.held_after, q.body.tanks.deposit], [2, 3, 0]);
    // More empties back than they hold is refused
    assert.equal((await bill(c, 1, { tanks_returned: 5 })).body.error.code, 'TANKS_NOT_HELD');
    // Holds 2, takes 2 and hands back 4: the 2 full tanks just given are not empties, so it is refused too
    const six = await bill(c, 2, { tanks_returned: 4 });
    assert.deepEqual([six.status, six.body.error.code], [409, 'TANKS_NOT_HELD']);
    assert.equal((await tanksOf(c)).customer.tanks_held, 2);
  });

  test('rented room: each extra tank kept pays the deposit on the bill; void undoes it', async () => {
    const c = await newCustomer('ຫ້ອງເຊົ່າ (lt)', { deposit_required: true });
    const s = await bill(c, 2);
    assert.equal(s.status, 201, JSON.stringify(s.body));
    // 2 x 13,000 water + 2 x 50,000 deposit
    assert.deepEqual([s.body.total, s.body.deposit_amount, s.body.grand_total, s.body.balance_due], [26000, 100000, 126000, 126000]);
    let t = await tanksOf(c);
    assert.deepEqual([t.customer.tanks_held, t.customer.deposit_balance, t.deposit_rate], [2, 100000, 50000]);
    // Swap: water only
    const swap = await bill(c, 2);
    assert.deepEqual([swap.body.deposit_amount, swap.body.grand_total], [0, 26000]);
    // Giving extra tanks back on a bill is refused: use a tank return with a refund
    assert.equal((await bill(c, 1, { tanks_returned: 2 })).body.error.code, 'USE_TANK_RETURN');

    // Void the first bill: tanks and deposit go back
    assert.equal((await admin.post(`/sales/${swap.body.id}/void`, { reason: 'ທົດສອບ' })).status, 200);
    assert.equal((await admin.post(`/sales/${s.body.id}/void`, { reason: 'ທົດສອບ' })).status, 200);
    t = await tanksOf(c);
    assert.deepEqual([t.customer.tanks_held, t.customer.deposit_balance], [0, 0]);
  });

  test('tank return pays the deposit back from an account', async () => {
    const c = await newCustomer('ຫ້ອງເຊົ່າ ຍ້າຍອອກ (lt)', { deposit_required: true });
    await bill(c, 3);
    await admin.post('/money/adjustments', { source: 'OPENING', money_account_id: acc.id, amount: 60000, note: 'ທົດສອບ' });
    // Staff cannot; account needed when money goes back; not enough money is refused
    assert.equal((await staff.post(`/customers/${c.id}/tanks/return`, { qty: 1, money_account_id: acc.id })).status, 403);
    assert.equal((await admin.post(`/customers/${c.id}/tanks/return`, { qty: 1 })).status, 400);
    assert.equal((await admin.post(`/customers/${c.id}/tanks/return`, { qty: 4, money_account_id: acc.id })).body.error.code, 'TANKS_NOT_HELD');
    const one = await admin.post(`/customers/${c.id}/tanks/return`, { qty: 1, money_account_id: acc.id });
    assert.equal(one.status, 200, JSON.stringify(one.body));
    assert.deepEqual([one.body.customer.tanks_held, one.body.customer.deposit_balance], [2, 100000]);
    assert.equal((await models.MoneyAccount.findByPk(acc.id)).balance, 10000);
    const move = await models.MoneyMovement.findOne({ where: { money_account_id: acc.id, source: 'DEPOSIT' } });
    assert.equal(move.amount, -50000);
    // The rest: 100,000 needed, 10,000 in the account
    const short = await admin.post(`/customers/${c.id}/tanks/return`, { qty: 2, money_account_id: acc.id });
    assert.equal(short.status, 409);
    assert.equal((await tanksOf(c)).customer.tanks_held, 2);
    // A bill holding returned tanks cannot be voided
    const sale = await models.Sale.findOne({ where: { customer_id: c.id } });
    assert.equal((await admin.post(`/sales/${sale.id}/void`, { reason: 'x' })).body.error.code, 'TANKS_ALREADY_RETURNED');
  });

  test('adjust sets tanks and deposit from before the system; agents have no plant tanks', async () => {
    const c = await newCustomer('ລູກຄ້າເກົ່າ (lt)', { deposit_required: true });
    assert.equal((await admin.post(`/customers/${c.id}/tanks/adjust`, { tanks_held: 4 })).status, 400);
    const adj = await admin.post(`/customers/${c.id}/tanks/adjust`, { tanks_held: 4, deposit_balance: 200000, note: 'ຍອດຍົກມາ' });
    assert.equal(adj.status, 200);
    assert.deepEqual([adj.body.customer.tanks_held, adj.body.customer.deposit_balance], [4, 200000]);
    assert.equal(adj.body.movements[0].type, 'ADJUST');
    // Money is untouched by an adjustment
    assert.equal(await models.MoneyMovement.count({ where: { ref_table: 'tank_movements', ref_id: adj.body.movements[0].id } }), 0);

    const agent = (await admin.post('/master/customers', { name: 'ຕົວແທນ (lt)', category: 'AGENT', bonus_bp: 1200 })).body;
    assert.equal((await admin.post(`/customers/${agent.id}/tanks/adjust`, { tanks_held: 1, note: 'x' })).status, 400);
  });

  test('a new customer can bring the tanks they hold; the deposit is tanks x rate unless given', async () => {
    const dep = await admin.post('/master/customers', { name: 'ຫ້ອງເຊົ່າ ມີຕຸກ (lt)', category: 'RETAIL', deposit_required: true, opening_tanks: 10 });
    assert.equal(dep.status, 201, JSON.stringify(dep.body));
    assert.deepEqual([dep.body.tanks_held, dep.body.deposit_balance], [10, 500000]);
    const moves = (await admin.get(`/customers/${dep.body.id}/tanks`)).body.movements;
    assert.deepEqual(moves.map((x) => [x.type, x.qty, x.deposit_amount, x.note]), [['ADJUST', 10, 500000, 'ຍອດຍົກມາ']]);
    // Paid at an older rate: the amount given wins
    const old = (await admin.post('/master/customers', { name: 'ເຊົ່າເກົ່າ (lt)', category: 'RETAIL', deposit_required: true, opening_tanks: 3, opening_deposit: 90000 })).body;
    assert.deepEqual([old.tanks_held, old.deposit_balance], [3, 90000]);
    // No deposit for a home customer
    const home = (await admin.post('/master/customers', { name: 'ບ້ານ ມີຕຸກ (lt)', category: 'RETAIL', opening_tanks: 4 })).body;
    assert.deepEqual([home.tanks_held, home.deposit_balance], [4, 0]);
    // Agents use their own tanks; a bad count leaves no customer behind
    const before = await models.Customer.count();
    assert.equal((await admin.post('/master/customers', { name: 'ຕົວແທນ ມີຕຸກ (lt)', category: 'AGENT', opening_tanks: 2 })).status, 400);
    assert.equal((await admin.post('/master/customers', { name: 'ຜິດ (lt)', category: 'RETAIL', opening_tanks: -1 })).status, 400);
    assert.equal(await models.Customer.count(), before);
    // The screen reads the rate from /company
    assert.equal((await staff.get('/company')).body.tank_deposit_amount, 50000);
  });

  test('the type changes only with no bills and nothing left in tanks or deposit', async () => {
    const setType = (c, category, more = {}) => admin.patch(`/master/customers/${c.id}`, { category, ...more });
    // never billed, nothing held: both ways, with the rate sent along
    const free = (await admin.post('/master/customers', { name: 'ປ່ຽນປະເພດ (lt)', category: 'RETAIL' })).body;
    assert.equal(free.has_bills, false);
    const agent = await setType(free, 'AGENT', { bonus_bp: 1200 });
    assert.deepEqual([agent.status, agent.body.category, agent.body.bonus_bp], [200, 'AGENT', 1200]);
    // an agent's tanks waiting at the plant would be lost to a customer
    const intake = await admin.post('/tank-intakes', { intake_date: '2025-03-12', customer_id: free.id, qty: 5 });
    assert.equal(intake.status, 201, JSON.stringify(intake.body));
    const waiting = await setType(free, 'RETAIL', { bonus_bp: 0 });
    assert.deepEqual([waiting.status, waiting.body.error.code, waiting.body.error.details.tanks_stored], [409, 'CUSTOMER_HAS_TANKS', 5]);

    // opening tanks and deposit, no bill yet
    const held = (await admin.post('/master/customers', { name: 'ມີຕຸກ ປ່ຽນປະເພດ (lt)', category: 'RETAIL', deposit_required: true, opening_tanks: 5 })).body;
    const refused = await setType(held, 'AGENT', { name: 'ບໍ່ບັນທຶກ' });
    assert.deepEqual([refused.status, refused.body.error.code], [409, 'CUSTOMER_HAS_TANKS']);
    const same = (await admin.get(`/master/customers/${held.id}`)).body;
    assert.deepEqual([same.name, same.category, same.tanks_held], [held.name, 'RETAIL', 5]);
    // other edits, with the type sent unchanged, still save
    assert.equal((await setType(held, 'RETAIL', { note: 'x' })).status, 200);
    // the deposit alone is enough to refuse; at 0 and 0 it goes through
    await admin.post(`/customers/${held.id}/tanks/adjust`, { tanks_held: 0, deposit_balance: 1000, note: 'x' });
    assert.equal((await setType(held, 'AGENT')).body.error.code, 'CUSTOMER_HAS_TANKS');
    assert.equal((await admin.post(`/customers/${held.id}/tanks/adjust`, { tanks_held: 0, deposit_balance: 0, note: 'x' })).status, 200);
    assert.equal((await setType(held, 'AGENT')).status, 200);

    // billed once: refused, and the list says so before anyone tries
    const sale = await models.Sale.findOne({ include: [{ model: models.Customer, as: 'customer', where: { category: 'RETAIL' } }] });
    const billed = (await admin.get(`/master/customers/${sale.customer_id}`)).body;
    assert.equal(billed.has_bills, true);
    assert.equal((await setType(billed, 'AGENT')).body.error.code, 'CUSTOMER_HAS_SALES');
    const listed = (await admin.get('/master/customers?limit=200&active=all')).body.data;
    assert.deepEqual([billed.id, free.id].map((id) => listed.find((c) => c.id === id)?.has_bills), [true, false]);
  });

  test('deposit amount is a whole kip', async () => {
    for (const bad of [-1, 1.5, '5e4']) assert.equal((await admin.patch('/settings/company', { tank_deposit_amount: bad })).status, 400);
  });
});
