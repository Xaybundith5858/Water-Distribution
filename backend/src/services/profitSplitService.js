// Monthly split between the investors (owner, 2026-12-30), on money collected, not on sales:
//   to share = received from customers in the month - tank deposits in it (owed back) - expenses of the month
// A debt paid later counts in the month it is paid. Shares are paid in whole thousands; what is left stays in the
// accounts. A month may be split in several goes (part kept back, or a payment recorded late), never beyond its money.
const { QueryTypes } = require('sequelize');
const m = require('../models');
const v = require('../utils/validate');
const AppError = require('../utils/AppError');
const audit = require('./auditService');
const ledger = require('./ledgerService');
const docNo = require('./documentNumberService');

const { sequelize, Partner, ProfitSplit, ProfitSplitLine, MoneyAccount } = m;
const n = (x) => Number(x || 0);
const PAY_UNIT = 1000;
const FULL_BP = 10000;
const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Vientiane' }).format(new Date());

function pastPeriod(value) {
  const period = v.period(value, 'period');
  if (period > today().slice(0, 7)) throw AppError.badRequest('period: later than this month', { field: 'period', code: 'FUTURE_DATE' });
  return period;
}

// The part of the month's payments that is tank deposit. On a bill with a deposit the water is paid first and the
// deposit last, so a part payment is counted the same way whenever it is looked at.
async function depositsIn(from, to, t) {
  const rows = await sequelize.query(
    `SELECT pa.sale_id, pa.amount, s.grand_total - s.deposit_amount AS before_deposit, DATE_FORMAT(p.paid_at, '%Y-%m-%d') AS day
       FROM payment_allocations pa
       JOIN payments p ON p.id = pa.payment_id AND p.status = 'ACTIVE'
       JOIN sales s ON s.id = pa.sale_id AND s.deposit_amount > 0
      WHERE pa.sale_id IN (SELECT a2.sale_id FROM payment_allocations a2 JOIN payments p2 ON p2.id = a2.payment_id
                            WHERE p2.status = 'ACTIVE' AND p2.paid_at BETWEEN :start AND :end)
      ORDER BY pa.sale_id, p.paid_at, p.id`,
    { replacements: { start: `${from} 00:00:00`, end: `${to} 23:59:59` }, type: QueryTypes.SELECT, transaction: t },
  );
  let sum = 0;
  let sale = null;
  let paid = 0;
  for (const r of rows) {
    if (r.sale_id !== sale) { sale = r.sale_id; paid = 0; }
    const over = (x) => Math.max(0, x - n(r.before_deposit));
    if (r.day >= from && r.day <= to) sum += over(paid + n(r.amount)) - over(paid);
    paid += n(r.amount);
  }
  return sum;
}

async function moneyOf(period, t) {
  const [y, mo] = period.split('-').map(Number);
  const from = `${period}-01`;
  const to = new Date(Date.UTC(y, mo, 0)).toISOString().slice(0, 10);
  const one = async (sql, replacements) => n((await sequelize.query(sql, { replacements, type: QueryTypes.SELECT, transaction: t }))[0].x);
  const collected = await one("SELECT SUM(amount) AS x FROM payments WHERE status = 'ACTIVE' AND paid_at BETWEEN :a AND :b", { a: `${from} 00:00:00`, b: `${to} 23:59:59` });
  const expenses = await one("SELECT SUM(amount) AS x FROM expenses WHERE status = 'ACTIVE' AND expense_date BETWEEN :a AND :b", { a: from, b: to });
  const split = await one("SELECT SUM(total) AS x FROM profit_splits WHERE status = 'ACTIVE' AND period = :period", { period });
  const deposits = await depositsIn(from, to, t);
  const available = collected - deposits - expenses;
  return { period, collected, deposits, expenses, available, split, left: available - split };
}

const activePartners = (opts = {}) => Partner.findAll({ where: { is_active: true }, order: [['id', 'ASC']], ...opts });

const INCLUDE = [{
  model: ProfitSplitLine, as: 'lines',
  include: [{ model: Partner, as: 'partner', attributes: ['id', 'name'] }, { model: MoneyAccount, as: 'account', attributes: ['id', 'name'] }],
}];

async function month(query) {
  const period = pastPeriod(query.period);
  const [money, partners, splits] = await Promise.all([
    moneyOf(period),
    activePartners(),
    ProfitSplit.findAll({ where: { period }, include: INCLUDE, order: [['id', 'DESC'], [{ model: ProfitSplitLine, as: 'lines' }, 'id', 'ASC']] }),
  ]);
  return { ...money, partners, splits };
}

// The whole list at once, adding up to 100%. Someone left out stops sharing; their past splits stay.
async function setPartners(body, ctx) {
  const rows = v.arr((body || {}).partners, 'partners', { max: 20 }).map((p, i) => ({
    id: v.id(p.id, `partners[${i}].id`, { optional: true }),
    name: v.str(p.name, `partners[${i}].name`, { max: 120 }),
    share_bp: v.int(p.share_bp, `partners[${i}].share_bp`, { min: 1, max: FULL_BP }),
  }));
  const sum = rows.reduce((s, r) => s + r.share_bp, 0);
  if (sum !== FULL_BP) throw AppError.badRequest('partners: the shares must add up to 100%', { code: 'SHARES_NOT_FULL', sum_bp: sum });
  if (new Set(rows.map((r) => r.name)).size !== rows.length) throw AppError.badRequest('partners: each name once', { code: 'PARTNER_TWICE' });
  await sequelize.transaction(async (t) => {
    const before = await Partner.findAll({ transaction: t, lock: t.LOCK.UPDATE });
    const was = before.map((p) => p.get({ plain: true }));
    const keep = new Set(rows.map((r) => r.id).filter(Boolean));
    for (const r of rows) {
      if (!r.id) { await Partner.create({ name: r.name, share_bp: r.share_bp }, { transaction: t }); continue; }
      const row = before.find((p) => p.id === r.id);
      if (!row) throw AppError.badRequest('partners: not found');
      await row.update({ name: r.name, share_bp: r.share_bp, is_active: true }, { transaction: t });
    }
    for (const p of before) if (p.is_active && !keep.has(p.id)) await p.update({ is_active: false }, { transaction: t });
    await audit.log(ctx, { action: 'UPDATE', table: 'partners', recordId: null, before: was, after: rows }, t);
  });
  return activePartners();
}

const shareOf = (amount, bp) => Math.floor((amount * bp) / FULL_BP / PAY_UNIT) * PAY_UNIT;

// amount: how much of the month's money to share now; lines: the account each partner is paid from
async function create(body, ctx) {
  const b = body || {};
  const period = pastPeriod(b.period);
  const splitOn = v.date(b.split_on, 'split_on', { notFuture: true });
  if (splitOn < `${period}-01`) throw AppError.badRequest('split_on: before the month being shared', { field: 'split_on', code: 'SPLIT_BEFORE_MONTH' });
  const amount = v.lak(b.amount, 'amount', { min: PAY_UNIT, max: 100000000000 });
  const note = v.str(b.note, 'note', { optional: true });
  const from = new Map(v.arr(b.lines, 'lines', { max: 20 }).map((l, i) => [v.id(l.partner_id, `lines[${i}].partner_id`), {
    accountId: v.id(l.money_account_id, `lines[${i}].money_account_id`),
    shown: v.lak(l.expected_amount, `lines[${i}].expected_amount`),
  }]));

  const id = await sequelize.transaction(async (t) => {
    // The partner rows are the lock: two splits cannot share the same money
    const partners = await activePartners({ transaction: t, lock: t.LOCK.UPDATE });
    if (!partners.length) throw AppError.conflict('No partners yet', { code: 'NO_PARTNERS' });
    if (from.size !== partners.length || partners.some((p) => !from.has(p.id))) throw AppError.conflict('The partners changed: look again', { code: 'AMOUNT_CHANGED' });
    const money = await moneyOf(period, t);
    if (amount > money.left) throw AppError.conflict(`Only ${money.left} kip left to share for ${period}`, { code: 'SPLIT_OVER', left: Math.max(0, money.left) });
    const lines = partners.map((p) => ({ partner: p, share_bp: p.share_bp, amount: shareOf(amount, p.share_bp), ...from.get(p.id) }));
    if (lines.some((l) => l.amount !== l.shown)) throw AppError.conflict('The shares changed: look again', { code: 'AMOUNT_CHANGED' });
    if (lines.some((l) => !l.amount)) throw AppError.conflict('A share is under 1,000 kip', { code: 'SPLIT_TOO_SMALL' });

    const no = await docNo.next('PS', t, new Date(`${splitOn}T12:00:00+07:00`));
    const split = await ProfitSplit.create({
      split_no: no, period, split_on: splitOn, collected: money.collected, deposits: money.deposits, expenses: money.expenses,
      total: lines.reduce((s, l) => s + l.amount, 0), status: 'ACTIVE', note, created_by: ctx.user.id,
    }, { transaction: t });
    const movedAt = splitOn === today() ? new Date() : new Date(`${splitOn}T12:00:00+07:00`);
    for (const l of lines) {
      await ProfitSplitLine.create({ split_id: split.id, partner_id: l.partner.id, share_bp: l.share_bp, amount: l.amount, money_account_id: l.accountId }, { transaction: t });
      await ledger.moveMoney(t, ctx, { accountId: l.accountId, amount: -l.amount, source: 'SPLIT', refTable: 'profit_splits', refId: split.id, note: `${no} ${l.partner.name}`.slice(0, 255), movedAt });
    }
    await audit.log(ctx, { action: 'CREATE', table: 'profit_splits', recordId: split.id, after: { ...split.get({ plain: true }), lines: lines.map((l) => ({ partner_id: l.partner.id, amount: l.amount, money_account_id: l.accountId })) } }, t);
    return split.id;
  });
  return ProfitSplit.findByPk(id, { include: INCLUDE });
}

async function voidSplit(id, body, ctx) {
  const reason = v.str((body || {}).reason, 'reason');
  const splitId = v.id(id, 'id');
  await sequelize.transaction(async (t) => {
    const split = await ProfitSplit.findByPk(splitId, { transaction: t, lock: t.LOCK.UPDATE });
    if (!split) throw AppError.notFound();
    if (split.status === 'VOID') throw AppError.conflict('Split is already void', { code: 'ALREADY_VOID' });
    const before = split.get({ plain: true });
    const lines = await ProfitSplitLine.findAll({ where: { split_id: split.id }, transaction: t });
    for (const l of lines) await ledger.moveMoney(t, ctx, { accountId: l.money_account_id, amount: l.amount, source: 'SPLIT', refTable: 'profit_splits', refId: split.id, note: `void ${split.split_no}` });
    await split.update({ status: 'VOID', void_reason: reason, voided_at: new Date(), voided_by: ctx.user.id }, { transaction: t });
    await audit.log(ctx, { action: 'VOID', table: 'profit_splits', recordId: split.id, before, after: split }, t);
  });
  return ProfitSplit.findByPk(splitId, { include: INCLUDE });
}

module.exports = { month, setPartners, create, voidSplit };
