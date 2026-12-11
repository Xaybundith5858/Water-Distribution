// Plant tanks held by customers. Bills move tanks out and empties back (saleService); here:
// - return: the customer gives tanks back for good (moving out). Deposit customers get their deposit back
//   from a money account: qty x current deposit, or everything left when the last tank comes back.
// - adjust: set the count and deposit a customer already had before using the system (or after a recount).
const m = require('../models');
const v = require('../utils/validate');
const AppError = require('../utils/AppError');
const audit = require('./auditService');
const ledger = require('./ledgerService');

const { sequelize, Customer, TankMovement, CompanySetting } = m;

async function lockCustomer(t, id) {
  const c = await Customer.findByPk(v.id(id, 'id'), { transaction: t, lock: t.LOCK.UPDATE });
  if (!c) throw AppError.notFound();
  if (c.category === 'AGENT') throw AppError.badRequest('Agents use their own tanks');
  return c;
}

async function depositRate(t) {
  const s = await CompanySetting.findOne({ order: [['id', 'ASC']], transaction: t });
  return s ? s.tank_deposit_amount : 0;
}

async function get(id) {
  const c = await Customer.findByPk(v.id(id, 'id'), { attributes: ['id', 'code', 'name', 'category', 'tanks_held', 'deposit_required', 'deposit_balance'] });
  if (!c) throw AppError.notFound();
  const movements = await TankMovement.findAll({
    where: { customer_id: c.id },
    include: [{ model: m.Sale, as: 'sale', attributes: ['id', 'sale_no', 'sale_date'] }],
    order: [['moved_at', 'DESC'], ['id', 'DESC']],
    limit: 100,
  });
  return { customer: c, deposit_rate: await depositRate(), movements };
}

// What a return of qty tanks would refund (also used by the screen before saving)
function refundFor(customer, qty, rate) {
  if (!customer.deposit_balance) return 0;
  if (qty >= customer.tanks_held) return customer.deposit_balance;
  return Math.min(qty * rate, customer.deposit_balance);
}

async function returnTanks(id, body, ctx) {
  body = body || {};
  const qty = v.int(body.qty, 'qty', { min: 1, max: 100000 });
  const accountId = v.id(body.money_account_id, 'money_account_id', { optional: true });
  const note = v.str(body.note, 'note', { optional: true });
  await sequelize.transaction(async (t) => {
    const c = await lockCustomer(t, id);
    if (qty > c.tanks_held) throw AppError.conflict(`The customer holds only ${c.tanks_held} of our tanks`, { code: 'TANKS_NOT_HELD', held: c.tanks_held });
    const refund = refundFor(c, qty, await depositRate(t));
    if (refund > 0 && !accountId) throw AppError.badRequest('money_account_id: the deposit is paid back from an account', { field: 'money_account_id' });
    const move = await TankMovement.create({ moved_at: new Date(), customer_id: c.id, type: 'RETURN', qty: -qty, deposit_amount: -refund, note, created_by: ctx.user.id }, { transaction: t });
    if (refund > 0) {
      await ledger.moveMoney(t, ctx, { accountId, amount: -refund, source: 'DEPOSIT', refTable: 'tank_movements', refId: move.id, note: `${c.code} ${c.name}`.slice(0, 255) });
    }
    const before = c.get({ plain: true });
    await c.update({ tanks_held: c.tanks_held - qty, deposit_balance: c.deposit_balance - refund }, { transaction: t });
    await audit.log(ctx, { action: 'TANK_RETURN', table: 'customers', recordId: c.id, before, after: { tanks_held: c.tanks_held, deposit_balance: c.deposit_balance, refund } }, t);
  });
  return get(id);
}

// Sets the counts directly; the difference is booked as one ADJUST row. No money moves:
// a deposit taken before the system started is already in someone's hands.
async function adjust(id, body, ctx) {
  body = body || {};
  const tanks = v.int(body.tanks_held, 'tanks_held', { min: 0, max: 100000 });
  const deposit = v.lak(body.deposit_balance, 'deposit_balance', { optional: true }) ?? null;
  const note = v.str(body.note, 'note');
  await sequelize.transaction(async (t) => {
    const c = await lockCustomer(t, id);
    await setCounts(t, c, tanks, deposit ?? c.deposit_balance, note, ctx);
  });
  return get(id);
}

// Books the difference as one ADJUST row and sets the cached counts, inside the caller's transaction
async function setCounts(t, c, tanks, deposit, note, ctx) {
  const dq = tanks - c.tanks_held;
  const dd = deposit - c.deposit_balance;
  if (!dq && !dd) return;
  // More tanks with the customer = fewer at the plant: only empties can be the ones they hold
  if (dq > 0) await require('./tankStockService').needEmpties(t, dq, 'the tanks set on the customer');
  const before = c.get({ plain: true });
  await TankMovement.create({ moved_at: new Date(), customer_id: c.id, type: 'ADJUST', qty: dq, deposit_amount: dd, note, created_by: ctx.user.id }, { transaction: t });
  await c.update({ tanks_held: tanks, deposit_balance: deposit }, { transaction: t });
  await audit.log(ctx, { action: 'TANK_ADJUST', table: 'customers', recordId: c.id, before, after: c }, t);
}

// Tanks a new customer already holds when added. The deposit defaults to tanks x the current rate
// for deposit customers; a different amount (an older rate) can be given.
async function opening(t, c, body, ctx) {
  const tanks = v.int(body.opening_tanks, 'opening_tanks', { optional: true, min: 0, max: 100000 }) ?? 0;
  const given = v.lak(body.opening_deposit, 'opening_deposit', { optional: true });
  if (!tanks && !given) return;
  if (c.category === 'AGENT') throw AppError.badRequest('opening_tanks: agents use their own tanks', { field: 'opening_tanks' });
  const deposit = given ?? (c.deposit_required ? tanks * (await depositRate(t)) : 0);
  await setCounts(t, c, tanks, deposit, v.str(body.opening_note, 'opening_note', { optional: true }) || 'ຍອດຍົກມາ', ctx);
}

module.exports = { get, returnTanks, adjust, refundFor, opening, depositRate, setCounts };
