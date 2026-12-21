// Read-only figures for the dashboard and reports. Every number is summed from documents
// (COMPLETED sales, ACTIVE payments/expenses/batches) so it can be traced back to a bill.
const { QueryTypes } = require('sequelize');
const { sequelize, CompanySetting, Customer } = require('../models');
const v = require('../utils/validate');
const AppError = require('../utils/AppError');

const q = (sql, replacements, transaction) => sequelize.query(sql, { replacements, type: QueryTypes.SELECT, transaction });
const n = (x) => Number(x || 0);
const todayVientiane = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Vientiane' }).format(new Date());

function range(query, { maxDays = 1100 } = {}) {
  const from = v.date(query.date_from, 'date_from');
  const to = v.date(query.date_to, 'date_to');
  if (to < from) throw AppError.badRequest('date_to: must not be before date_from', { code: 'DATE_ORDER', field: 'date_to' });
  if ((new Date(to) - new Date(from)) / 86400000 > maxDays) throw AppError.badRequest(`date range: at most ${maxDays} days`, { code: 'RANGE_TOO_LONG', max: maxDays });
  return { from, to };
}

// Every date from..to (inclusive), so charts get a 0 for days with nothing instead of a gap
function eachDay(from, to) {
  const out = [];
  for (let d = new Date(`${from}T00:00:00Z`); d <= new Date(`${to}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + 1)) {
    out.push(d.toISOString().slice(0, 10));
  }
  return out;
}

// Money received (ACTIVE payments) split by method, by payment time in Vientiane
async function receivedByMethod(from, to) {
  const rows = await q(
    `SELECT method, SUM(amount) AS amount, COUNT(*) AS count FROM payments
      WHERE status = 'ACTIVE' AND paid_at BETWEEN :start AND :end GROUP BY method`,
    { start: `${from} 00:00:00`, end: `${to} 23:59:59` },
  );
  const get = (m) => rows.find((r) => r.method === m);
  const cash = n(get('CASH')?.amount);
  const transfer = n(get('TRANSFER')?.amount);
  return { cash, transfer, total: cash + transfer, count: rows.reduce((s, r) => s + n(r.count), 0) };
}

// FILL tanks and money per day; the shared base of the dashboard and the sales summary
async function salesByDay(from, to) {
  const rows = await q(
    `SELECT s.sale_date AS day,
            COUNT(DISTINCT s.id) AS bills,
            SUM(CASE WHEN p.kind = 'FILL' THEN si.qty_total ELSE 0 END) AS fill_out,
            SUM(CASE WHEN p.kind = 'FILL' THEN si.qty_charged ELSE 0 END) AS fill_charged,
            SUM(CASE WHEN p.kind = 'FILL' AND si.free_reason = 'BONUS' THEN si.qty_free ELSE 0 END) AS fill_bonus,
            SUM(CASE WHEN p.kind = 'WATER' THEN si.qty_total ELSE 0 END) AS water_out,
            SUM(CASE WHEN p.kind = 'WATER' THEN si.qty_charged ELSE 0 END) AS water_charged,
            SUM(CASE WHEN si.free_reason = 'GIFT' THEN si.qty_free ELSE 0 END) AS gift,
            SUM(CASE WHEN p.kind <> 'FILL' THEN si.qty_total ELSE 0 END) AS other_qty
       FROM sales s JOIN sale_items si ON si.sale_id = s.id JOIN products p ON p.id = si.product_id
      WHERE s.status = 'COMPLETED' AND s.sale_date BETWEEN :from AND :to
      GROUP BY s.sale_date`,
    { from, to },
  );
  // Money from the sale header so discounts are counted once
  const money = await q(
    `SELECT sale_date AS day, SUM(total) AS revenue, SUM(paid_amount) AS paid, SUM(balance_due) AS owing
       FROM sales WHERE status = 'COMPLETED' AND sale_date BETWEEN :from AND :to GROUP BY sale_date`,
    { from, to },
  );
  const byDay = new Map(money.map((m) => [m.day, m]));
  return rows.map((r) => {
    const m = byDay.get(r.day) || {};
    return {
      date: r.day, bills: n(r.bills), fill_out: n(r.fill_out), fill_charged: n(r.fill_charged), fill_bonus: n(r.fill_bonus),
      water_out: n(r.water_out), water_charged: n(r.water_charged), gift: n(r.gift), other_qty: n(r.other_qty), revenue: n(m.revenue), paid_on_bill: n(m.paid), owing: n(m.owing),
    };
  }).sort((a, b) => (a.date < b.date ? -1 : 1));
}

async function dashboard(query, user) {
  const day = v.date(query.date, 'date', { optional: true }) || todayVientiane();
  const seeMoney = user.permissions.includes('reports.view');

  const [sales] = await salesByDay(day, day);
  const [washed] = await q(`SELECT COALESCE(SUM(qty_washed), 0) AS qty FROM production_batches WHERE status = 'ACTIVE' AND batch_date = :day`, { day });
  const agents = await q(
    `SELECT c.id, c.code, c.name, s.shift,
            SUM(CASE WHEN p.kind = 'FILL' THEN si.qty_total ELSE 0 END) AS tanks,
            SUM(CASE WHEN p.kind = 'FILL' AND si.free_reason = 'BONUS' THEN si.qty_free ELSE 0 END) AS bonus
       FROM sales s JOIN customers c ON c.id = s.customer_id
       JOIN sale_items si ON si.sale_id = s.id JOIN products p ON p.id = si.product_id
      WHERE s.status = 'COMPLETED' AND s.channel = 'AGENT' AND s.sale_date = :day
      GROUP BY c.id, c.code, c.name, s.shift ORDER BY c.code, s.shift`,
    { day },
  );

  // Bills per channel (opening debts are not sales), and today's delivery runs: empties back, why stops were skipped
  const channels = await q(
    `SELECT channel, COUNT(*) AS bills FROM sales
      WHERE status = 'COMPLETED' AND opening_amount = 0 AND sale_date = :day GROUP BY channel ORDER BY channel`,
    { day },
  );
  const [empties] = await q(
    `SELECT COALESCE(-SUM(tm.qty), 0) AS qty
       FROM tank_movements tm
       JOIN delivery_stops ds ON ds.sale_id = tm.sale_id
       JOIN delivery_runs r ON r.id = ds.run_id
      WHERE tm.type = 'RETURN' AND r.run_date = :day AND r.status <> 'VOID'`,
    { day },
  );
  const skipped = await q(
    `SELECT ds.skip_reason AS reason, COUNT(*) AS stops
       FROM delivery_stops ds JOIN delivery_runs r ON r.id = ds.run_id
      WHERE ds.status = 'SKIPPED' AND r.run_date = :day AND r.status <> 'VOID'
      GROUP BY ds.skip_reason ORDER BY stops DESC, reason`,
    { day },
  );

  const result = {
    date: day,
    channels: channels.map((c) => ({ channel: c.channel, bills: n(c.bills) })),
    delivery: { empties_returned: n(empties.qty), skipped: skipped.map((s) => ({ reason: s.reason, stops: n(s.stops) })) },
    // Every washed tank goes out either as an agent's fill (FILL) or as water in a plant tank (WATER)
    tanks: {
      out: (sales?.fill_out ?? 0) + (sales?.water_out ?? 0), charged: (sales?.fill_charged ?? 0) + (sales?.water_charged ?? 0),
      bonus: sales?.fill_bonus ?? 0, water: sales?.water_out ?? 0, gift: sales?.gift ?? 0, washed: n(washed.qty), bills: sales?.bills ?? 0,
    },
    plant_tanks: await tankPool(),
    prep: await prepFor(day),
    agents: agents.map((a) => ({ customer_id: a.id, code: a.code, name: a.name, shift: a.shift, tanks: n(a.tanks), bonus: n(a.bonus) })),
  };
  if (!seeMoney) return result;

  // Money received today by method and holder (ACTIVE payments, by payment time in Vientiane)
  const received = await q(
    `SELECT ma.id, ma.name, ma.type, SUM(pm.amount) AS amount, COUNT(*) AS count
       FROM payments pm JOIN money_accounts ma ON ma.id = pm.money_account_id
      WHERE pm.status = 'ACTIVE' AND pm.paid_at BETWEEN :start AND :end
      GROUP BY ma.id, ma.name, ma.type ORDER BY ma.type, ma.name`,
    { start: `${day} 00:00:00`, end: `${day} 23:59:59` },
  );
  // What today's money paid: today's bills, older bills (and opening debts), or nothing (should stay 0)
  const [paidFor] = await q(
    `SELECT COALESCE(SUM(CASE WHEN s.sale_date = :day AND s.opening_amount = 0 THEN pa.amount ELSE 0 END), 0) AS today_bills,
            COALESCE(SUM(CASE WHEN s.sale_date <> :day OR s.opening_amount > 0 THEN pa.amount ELSE 0 END), 0) AS old_bills
       FROM payments pm
       JOIN payment_allocations pa ON pa.payment_id = pm.id
       JOIN sales s ON s.id = pa.sale_id
      WHERE pm.status = 'ACTIVE' AND pm.paid_at BETWEEN :start AND :end`,
    { day, start: `${day} 00:00:00`, end: `${day} 23:59:59` },
  );
  // Tank deposits on today's bills: collected with the bill but not income
  const [deposit] = await q(
    `SELECT COALESCE(SUM(deposit_amount), 0) AS amount FROM sales
      WHERE status = 'COMPLETED' AND opening_amount = 0 AND sale_date = :day`,
    { day },
  );
  const [spent] = await q(`SELECT COALESCE(SUM(amount), 0) AS amount FROM expenses WHERE status = 'ACTIVE' AND expense_date = :day`, { day });
  const [owing] = await q(`SELECT COALESCE(SUM(balance_due), 0) AS amount, COUNT(*) AS customers FROM customers WHERE balance_due > 0`);
  // Still unpaid on today's bills (opening debts are not today's sales)
  const [owingToday] = await q(
    `SELECT COALESCE(SUM(balance_due), 0) AS amount, COUNT(*) AS bills FROM sales
      WHERE status = 'COMPLETED' AND opening_amount = 0 AND balance_due > 0 AND sale_date = :day`,
    { day },
  );
  result.money = {
    revenue: sales?.revenue ?? 0,
    by_method: await receivedByMethod(day, day),
    owing_today: n(owingToday.amount),
    owing_today_bills: n(owingToday.bills),
    received: received.map((r) => ({ account_id: r.id, name: r.name, type: r.type, amount: n(r.amount), count: n(r.count) })),
    received_total: received.reduce((s, r) => s + n(r.amount), 0),
    received_for: { today_bills: n(paidFor.today_bills), old_bills: n(paidFor.old_bills) },
    deposit_today: n(deposit.amount),
    expenses: n(spent.amount),
    owing_total: n(owing.amount),
    owing_customers: n(owing.customers),
  };
  return result;
}

async function salesSummary(query) {
  const { from, to } = range(query);
  const days = await salesByDay(from, to);
  const byCustomer = await q(
    `SELECT c.id, c.code, c.name, c.category,
            COUNT(DISTINCT s.id) AS bills,
            SUM(CASE WHEN p.kind = 'FILL' THEN si.qty_total ELSE 0 END) AS fill_out,
            SUM(CASE WHEN p.kind = 'FILL' AND si.free_reason = 'BONUS' THEN si.qty_free ELSE 0 END) AS fill_bonus,
            SUM(CASE WHEN si.free_reason = 'GIFT' THEN si.qty_free ELSE 0 END) AS gift,
            SUM(si.qty_total) AS qty_all
       FROM sales s JOIN customers c ON c.id = s.customer_id
       JOIN sale_items si ON si.sale_id = s.id JOIN products p ON p.id = si.product_id
      WHERE s.status = 'COMPLETED' AND s.sale_date BETWEEN :from AND :to
      GROUP BY c.id, c.code, c.name, c.category`,
    { from, to },
  );
  const custMoney = await q(
    `SELECT customer_id, SUM(total) AS revenue, SUM(balance_due) AS owing
       FROM sales WHERE status = 'COMPLETED' AND sale_date BETWEEN :from AND :to GROUP BY customer_id`,
    { from, to },
  );
  const cm = new Map(custMoney.map((r) => [r.customer_id, r]));
  const byChannel = await q(
    `SELECT channel, COUNT(*) AS bills, SUM(total) AS revenue FROM sales
      WHERE status = 'COMPLETED' AND opening_amount = 0 AND sale_date BETWEEN :from AND :to GROUP BY channel ORDER BY channel`,
    { from, to },
  );
  const sum = (k) => days.reduce((s, d) => s + d[k], 0);
  return {
    date_from: from,
    date_to: to,
    days,
    customers: byCustomer
      .map((c) => ({ customer_id: c.id, code: c.code, name: c.name, category: c.category, bills: n(c.bills), fill_out: n(c.fill_out), fill_bonus: n(c.fill_bonus), gift: n(c.gift), qty_all: n(c.qty_all), revenue: n(cm.get(c.id)?.revenue), owing: n(cm.get(c.id)?.owing) }))
      .sort((a, b) => b.revenue - a.revenue),
    channels: byChannel.map((c) => ({ channel: c.channel, bills: n(c.bills), revenue: n(c.revenue) })),
    received: await receivedByMethod(from, to),
    totals: { bills: sum('bills'), fill_out: sum('fill_out'), fill_charged: sum('fill_charged'), fill_bonus: sum('fill_bonus'), gift: sum('gift'), revenue: sum('revenue'), owing: sum('owing') },
  };
}

// Who owes, how much, and since when (oldest unpaid bill)
async function receivables() {
  const settings = await CompanySetting.findOne({ order: [['id', 'ASC']] });
  const today = todayVientiane();
  const rows = await q(
    `SELECT c.id, c.code, c.name, c.category, c.phone, c.balance_due,
            COUNT(s.id) AS open_bills, MIN(s.sale_date) AS oldest
       FROM customers c JOIN sales s ON s.customer_id = c.id AND s.status = 'COMPLETED' AND s.balance_due > 0
      WHERE c.balance_due > 0
      GROUP BY c.id, c.code, c.name, c.category, c.phone, c.balance_due
      ORDER BY c.balance_due DESC`,
  );
  const alertDays = settings ? settings.debt_alert_days : 30;
  // Read only: the unpaid tanks behind each debt, bill by bill: charged water tanks x balance / bill total
  // (x100 whole number: 1250 = 12.5 tanks). Opening debts carry no tanks.
  const open = await q(
    `SELECT s.customer_id, s.balance_due, s.grand_total, COALESCE(w.qty, 0) AS qty
       FROM sales s
       LEFT JOIN (SELECT si.sale_id, SUM(si.qty_charged) AS qty FROM sale_items si
                    JOIN products p ON p.id = si.product_id AND p.kind IN ('FILL', 'WATER')
                   GROUP BY si.sale_id) w ON w.sale_id = s.id
      WHERE s.status = 'COMPLETED' AND s.balance_due > 0`,
  );
  const owingTanks = new Map();
  for (const b of open) {
    const qty = n(b.qty);
    const total = n(b.grand_total);
    const x100 = qty && total > 0 ? Math.min(qty * 100, Math.round((qty * n(b.balance_due) * 100) / total)) : 0;
    owingTanks.set(n(b.customer_id), (owingTanks.get(n(b.customer_id)) || 0) + x100);
  }
  const customers = rows.map((r) => {
    const days = Math.round((new Date(`${today}T00:00:00Z`) - new Date(`${r.oldest}T00:00:00Z`)) / 86400000);
    return { customer_id: r.id, code: r.code, name: r.name, category: r.category, phone: r.phone, owing: n(r.balance_due), open_bills: n(r.open_bills), oldest_bill: r.oldest, days_oldest: days, overdue: days > alertDays, owing_tanks_x100: owingTanks.get(n(r.id)) || 0 };
  });
  return { as_of: today, alert_days: alertDays, customers, total: customers.reduce((s, c) => s + c.owing, 0), total_tanks_x100: customers.reduce((s, c) => s + c.owing_tanks_x100, 0) };
}

// The agent's month as in the logbook: each pickup and payment, with a running balance
async function agentStatement(query) {
  const customerId = v.id(query.customer_id, 'customer_id');
  const period = v.period(query.period, 'period');
  const customer = await Customer.findByPk(customerId, { attributes: ['id', 'code', 'name', 'category', 'phone'] });
  if (!customer) throw AppError.notFound('Customer not found');
  const start = `${period}-01`;

  const [opening] = await q(
    `SELECT (SELECT COALESCE(SUM(grand_total), 0) FROM sales WHERE customer_id = :id AND status = 'COMPLETED' AND sale_date < :start)
          - (SELECT COALESCE(SUM(amount), 0) FROM payments WHERE customer_id = :id AND status = 'ACTIVE' AND paid_at < :start) AS balance`,
    { id: customerId, start },
  );
  const sales = await q(
    `SELECT s.id, s.sale_no AS doc_no, s.sale_date AS day, s.shift, s.grand_total, s.opening_amount,
            SUM(CASE WHEN p.kind = 'FILL' THEN si.qty_total ELSE 0 END) AS tanks,
            SUM(CASE WHEN si.free_reason = 'BONUS' THEN si.qty_free ELSE 0 END) AS bonus,
            SUM(si.qty_charged) AS charged, MAX(si.unit_price) AS price
       FROM sales s LEFT JOIN sale_items si ON si.sale_id = s.id LEFT JOIN products p ON p.id = si.product_id
      WHERE s.customer_id = :id AND s.status = 'COMPLETED' AND s.sale_date BETWEEN :start AND LAST_DAY(:start)
      GROUP BY s.id, s.sale_no, s.sale_date, s.shift, s.grand_total, s.opening_amount`,
    { id: customerId, start },
  );
  const payments = await q(
    `SELECT id, payment_no AS doc_no, DATE(paid_at) AS day, paid_at, amount, tank_count, method
       FROM payments WHERE customer_id = :id AND status = 'ACTIVE' AND paid_at >= :start AND paid_at < DATE_ADD(LAST_DAY(:start), INTERVAL 1 DAY)`,
    { id: customerId, start },
  );
  const lines = [
    // An opening-debt bill (no items) shows as its own line type
    ...sales.map((s) => ({ type: n(s.opening_amount) ? 'OPENING' : 'SALE', id: s.id, doc_no: s.doc_no, date: s.day, shift: s.shift, tanks: n(s.tanks), bonus: n(s.bonus), charged: n(s.charged), price: n(s.price), debit: n(s.grand_total), credit: 0, sort: `${s.day} 0 ${s.doc_no}` })),
    ...payments.map((p) => ({ type: 'PAYMENT', id: p.id, doc_no: p.doc_no, date: p.day, tank_count: p.tank_count, method: p.method, debit: 0, credit: n(p.amount), sort: `${p.day} 1 ${p.paid_at}` })),
  ].sort((a, b) => (a.sort < b.sort ? -1 : 1));
  let balance = n(opening.balance);
  for (const l of lines) {
    balance += l.debit - l.credit;
    l.balance = balance;
    delete l.sort;
  }
  const bonus = await q(`SELECT base_qty, entitled_qty, used_qty, status FROM bonus_periods WHERE customer_id = :id AND period = :period`, { id: customerId, period });
  return {
    customer, period, opening: n(opening.balance), closing: balance, lines,
    totals: {
      tanks: lines.reduce((s, l) => s + (l.tanks || 0), 0),
      bonus: lines.reduce((s, l) => s + (l.bonus || 0), 0),
      charged: lines.reduce((s, l) => s + (l.charged || 0), 0),
      debit: lines.reduce((s, l) => s + l.debit, 0),
      credit: lines.reduce((s, l) => s + l.credit, 0),
    },
    bonus_period: bonus[0] ? { base_qty: n(bonus[0].base_qty), entitled_qty: n(bonus[0].entitled_qty), used_qty: n(bonus[0].used_qty), status: bonus[0].status } : null,
  };
}

// Profit = sales revenue (no VAT, lump-sum tax is an expense) minus expenses; wash wages count when paid as expenses
async function profit(query) {
  const { from, to } = range(query);
  const [rev] = await q(`SELECT COALESCE(SUM(total), 0) AS revenue, COUNT(*) AS bills FROM sales WHERE status = 'COMPLETED' AND opening_amount = 0 AND sale_date BETWEEN :from AND :to`, { from, to });
  const cats = await q(
    `SELECT c.id, c.code, c.name, SUM(e.amount) AS amount, COUNT(*) AS count
       FROM expenses e JOIN expense_categories c ON c.id = e.category_id
      WHERE e.status = 'ACTIVE' AND e.expense_date BETWEEN :from AND :to
      GROUP BY c.id, c.code, c.name ORDER BY amount DESC`,
    { from, to },
  );
  const expenses = cats.reduce((s, c) => s + n(c.amount), 0);
  const [wages] = await q(`SELECT COALESCE(SUM(wage_total), 0) AS amount FROM production_batches WHERE status = 'ACTIVE' AND batch_date BETWEEN :from AND :to`, { from, to });
  // Same sums per day (sale date, expense date), every day present; they add up to the totals above
  const revDay = await q(
    `SELECT sale_date AS day, SUM(total) AS amount FROM sales
      WHERE status = 'COMPLETED' AND opening_amount = 0 AND sale_date BETWEEN :from AND :to GROUP BY sale_date`,
    { from, to },
  );
  const expDay = await q(
    `SELECT expense_date AS day, SUM(amount) AS amount FROM expenses
      WHERE status = 'ACTIVE' AND expense_date BETWEEN :from AND :to GROUP BY expense_date`,
    { from, to },
  );
  const rm = new Map(revDay.map((r) => [r.day, n(r.amount)]));
  const em = new Map(expDay.map((r) => [r.day, n(r.amount)]));
  const byDay = eachDay(from, to).map((date) => {
    const revenue = rm.get(date) || 0;
    const expenses = em.get(date) || 0;
    return { date, revenue, expenses, profit: revenue - expenses };
  });
  return {
    date_from: from, date_to: to,
    revenue: n(rev.revenue), bills: n(rev.bills),
    expenses, categories: cats.map((c) => ({ category_id: c.id, code: c.code, name: c.name, amount: n(c.amount), count: n(c.count) })),
    profit: n(rev.revenue) - expenses,
    wash_wages_earned: n(wages.amount),
    by_day: byDay,
  };
}

async function company() {
  const s = await CompanySetting.findOne({ order: [['id', 'ASC']], attributes: ['name', 'phone', 'address', 'logo_path', 'receipt_footer', 'tank_deposit_amount'] });
  return s || { name: '', phone: null, address: null, logo_path: null, receipt_footer: null, tank_deposit_amount: 0 };
}

// The plant's own tanks: owned = stock of TANK products (opening count + purchases - damaged),
// at the plant = owned - held by customers - full on open runs. null when no tank count is kept.
// Getting ready for the day: the plant's full tanks ready (once counted), stops still waiting from earlier runs,
// what runs usually hand over on this weekday (the same weekday in the last 4 weeks, days with runs only) and the
// agents' own tanks left with us. The screen works out whether more tanks need washing.
async function prepFor(day) {
  const tankStock = require('./tankStockService');
  const { carryover } = require('./deliveryService');
  const waiting = (await carryover()).data;
  const back = [7, 14, 21, 28].map((d) => new Date(Date.parse(`${day}T12:00:00Z`) - d * 86400000).toISOString().slice(0, 10));
  const usual = await q(
    `SELECT r.run_date, SUM(si.qty_total) AS qty
       FROM delivery_runs r JOIN sales s ON s.delivery_run_id = r.id AND s.status = 'COMPLETED'
       JOIN sale_items si ON si.sale_id = s.id JOIN products p ON p.id = si.product_id AND p.kind = 'WATER'
      WHERE r.status <> 'VOID' AND r.run_date IN (:back)
      GROUP BY r.run_date`,
    { back },
  );
  const stored = await q(`SELECT id, code, name, tanks_stored AS stored_qty, tanks_ready AS ready_qty FROM customers
                           WHERE category = 'AGENT' AND (tanks_stored <> 0 OR tanks_ready <> 0) ORDER BY name`);
  return {
    full: await tankStock.fullStock(),
    waiting: { stops: waiting.length, tanks: waiting.reduce((s, st) => s + n(st.qty_planned), 0) },
    usual: usual.length ? { tanks: Math.round(usual.reduce((s, r) => s + n(r.qty), 0) / usual.length), days: usual.length } : null,
    agents_stored: stored.map((a) => ({ id: a.id, code: a.code, name: a.name, stored: n(a.stored_qty), ready: n(a.ready_qty), unwashed: n(a.stored_qty) - n(a.ready_qty) })),
  };
}

async function tankPool(t) {
  const [own] = await q(`SELECT COUNT(*) AS products, COALESCE(SUM(stock_qty), 0) AS owned, COALESCE(SUM(min_stock), 0) AS min_stock
                           FROM products WHERE kind = 'TANK' AND track_stock = 1 AND is_active = 1`, undefined, t);
  if (!n(own.products)) return null;
  const [held] = await q(`SELECT COALESCE(SUM(tanks_held), 0) AS qty FROM customers`, undefined, t);
  const onTrucks = await fullOnTrucks(t);
  const owned = n(own.owned);
  const atPlant = owned - n(held.qty) - onTrucks.qty;
  return { owned, at_customers: n(held.qty), on_trucks: onTrucks.qty, at_plant: atPlant, min_stock: n(own.min_stock), low: owned > 0 && atPlant < n(own.min_stock) };
}

// Full tanks still on open runs: loaded minus the FILL/WATER tanks handed over on them
async function fullOnTrucks(t) {
  const [truck] = await q(
    `SELECT COUNT(*) AS runs, COALESCE(SUM(r.qty_loaded - COALESCE(d.qty, 0)), 0) AS on_trucks
       FROM delivery_runs r
       LEFT JOIN (SELECT ds.run_id, SUM(si.qty_total) AS qty
                    FROM delivery_stops ds JOIN sales s ON s.id = ds.sale_id AND s.status = 'COMPLETED'
                    JOIN sale_items si ON si.sale_id = s.id JOIN products p ON p.id = si.product_id AND p.kind IN ('FILL', 'WATER')
                   GROUP BY ds.run_id) d ON d.run_id = r.id
      WHERE r.status = 'OPEN'`,
    undefined,
    t,
  );
  return { runs: n(truck.runs), qty: n(truck.on_trucks) };
}

// Plant tanks: where they are now (customers, trucks) and what went out / came back in the range.
// Movements of voided bills are left out (the bill and its reversal cancel out); movements with no
// bill (tank return with refund, count adjustment) count on their own day.
async function tanks(query) {
  const { from, to } = range(query);
  const moves = await q(
    `SELECT tm.customer_id,
            SUM(CASE WHEN tm.type = 'OUT' THEN tm.qty ELSE 0 END) AS out_qty,
            SUM(CASE WHEN tm.type = 'RETURN' THEN -tm.qty ELSE 0 END) AS returned,
            SUM(CASE WHEN tm.type NOT IN ('OUT', 'RETURN') THEN tm.qty ELSE 0 END) AS adjusted,
            MAX(DATE(tm.moved_at)) AS last_day
       FROM tank_movements tm LEFT JOIN sales s ON s.id = tm.sale_id
      WHERE (tm.sale_id IS NULL OR s.status = 'COMPLETED')
        AND COALESCE(s.sale_date, DATE(tm.moved_at)) BETWEEN :from AND :to
      GROUP BY tm.customer_id`,
    { from, to },
  );
  const mv = new Map(moves.map((r) => [r.customer_id, r]));
  const custs = await q(
    `SELECT c.id, c.code, c.name, c.tanks_held, c.deposit_balance, c.deposit_required, v.name AS village
       FROM customers c LEFT JOIN areas v ON v.id = c.village_id
      WHERE c.category <> 'AGENT' AND (c.tanks_held <> 0 OR c.deposit_balance <> 0 OR c.id IN (:ids))
      ORDER BY c.tanks_held DESC, c.code`,
    { ids: moves.length ? moves.map((r) => r.customer_id) : [0] },
  );
  const truck = await fullOnTrucks();
  const pool = await tankPool();
  const customers = custs.map((c) => {
    const m = mv.get(c.id);
    return {
      customer_id: c.id, code: c.code, name: c.name, village: c.village, deposit_required: !!c.deposit_required,
      held: n(c.tanks_held), deposit: n(c.deposit_balance),
      out: n(m?.out_qty), returned: n(m?.returned), adjusted: n(m?.adjusted), last_day: m?.last_day || null,
    };
  });
  const sum = (k) => customers.reduce((s, c) => s + c[k], 0);
  return {
    date_from: from,
    date_to: to,
    totals: {
      at_customers: sum('held'), deposit: sum('deposit'), customers_holding: customers.filter((c) => c.held > 0).length,
      on_trucks: truck.qty, open_runs: truck.runs,
      out: sum('out'), returned: sum('returned'), adjusted: sum('adjusted'),
    },
    pool,
    customers,
  };
}

module.exports = { dashboard, salesSummary, receivables, agentStatement, profit, company, tanks, tankPool };
