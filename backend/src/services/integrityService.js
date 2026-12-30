// Read-only cross-checks: every cached balance must equal what its documents and ledger add up to.
// Used by test/zz-integrity.test.js and by `npm run check:integrity` (safe on the real database).
const { QueryTypes } = require('sequelize');
const { sequelize } = require('../models');

const q = (sql, transaction) => sequelize.query(sql, { type: QueryTypes.SELECT, transaction });

const CHECKS = {
  // Customer balance = open bill balances = bills minus payments
  customer_balance: `
    SELECT c.id, c.code, c.balance_due AS cached,
           COALESCE(b.bills, 0) AS bills, COALESCE(b.grand, 0) - COALESCE(p.paid, 0) AS documents
      FROM customers c
      LEFT JOIN (SELECT customer_id, SUM(balance_due) AS bills, SUM(grand_total) AS grand FROM sales WHERE status = 'COMPLETED' GROUP BY customer_id) b ON b.customer_id = c.id
      LEFT JOIN (SELECT customer_id, SUM(amount) AS paid FROM payments WHERE status = 'ACTIVE' GROUP BY customer_id) p ON p.customer_id = c.id
     WHERE c.balance_due <> COALESCE(b.bills, 0) OR c.balance_due <> COALESCE(b.grand, 0) - COALESCE(p.paid, 0) OR c.balance_due < 0`,
  // A sale's paid amount = its allocations from ACTIVE payments; voided sales hold no money
  sale_paid: `
    SELECT s.id, s.sale_no, s.status, s.paid_amount AS cached, COALESCE(a.paid, 0) AS allocations
      FROM sales s
      LEFT JOIN (SELECT pa.sale_id, SUM(pa.amount) AS paid FROM payment_allocations pa JOIN payments p ON p.id = pa.payment_id
                  WHERE p.status = 'ACTIVE' GROUP BY pa.sale_id) a ON a.sale_id = s.id
     WHERE s.paid_amount <> COALESCE(a.paid, 0) OR s.paid_amount > s.grand_total
        OR s.payment_status <> CASE WHEN s.paid_amount <= 0 THEN 'UNPAID' WHEN s.paid_amount >= s.grand_total THEN 'PAID' ELSE 'PARTIAL' END`,
  // An ACTIVE payment is fully allocated
  payment_allocated: `
    SELECT p.id, p.payment_no, p.amount, COALESCE(SUM(pa.amount), 0) AS allocated
      FROM payments p LEFT JOIN payment_allocations pa ON pa.payment_id = p.id
     WHERE p.status = 'ACTIVE' GROUP BY p.id, p.payment_no, p.amount HAVING p.amount <> allocated`,
  // Sale totals add up from the lines
  sale_lines: `
    SELECT s.id, s.sale_no, s.subtotal, COALESCE(SUM(si.line_total), 0) AS line_sum
      FROM sales s LEFT JOIN sale_items si ON si.sale_id = s.id
     GROUP BY s.id, s.sale_no, s.subtotal, s.discount, s.total, s.grand_total, s.deposit_amount, s.opening_amount
    HAVING s.subtotal <> line_sum OR s.total <> s.subtotal - s.discount OR s.grand_total <> s.total + s.deposit_amount + s.opening_amount
        OR (s.opening_amount > 0 AND line_sum <> 0)`,
  // Plant tanks and deposit a customer holds = their tank ledger
  customer_tanks: `
    SELECT c.id, c.code, c.tanks_held, c.deposit_balance, COALESCE(SUM(t.qty), 0) AS ledger_qty, COALESCE(SUM(t.deposit_amount), 0) AS ledger_deposit
      FROM customers c LEFT JOIN tank_movements t ON t.customer_id = c.id
     GROUP BY c.id, c.code, c.tanks_held, c.deposit_balance
    HAVING c.tanks_held <> ledger_qty OR c.deposit_balance <> ledger_deposit`,
  // Money held = its ledger
  money_balance: `
    SELECT a.id, a.name, a.balance AS cached, COALESCE(SUM(m.amount), 0) AS ledger
      FROM money_accounts a LEFT JOIN money_movements m ON m.money_account_id = a.id
     GROUP BY a.id, a.name, a.balance HAVING a.balance <> ledger OR a.balance < 0`,
  // Each ACTIVE payment and expense moved its money once; voided ones were reversed
  money_documents: `
    SELECT 'payments' AS doc, p.id, p.status, p.amount, COALESCE(SUM(m.amount), 0) AS net
      FROM payments p LEFT JOIN money_movements m ON m.ref_table = 'payments' AND m.ref_id = p.id
     GROUP BY p.id, p.status, p.amount HAVING net <> CASE WHEN p.status = 'ACTIVE' THEN p.amount ELSE 0 END
    UNION ALL
    SELECT 'expenses', e.id, e.status, e.amount, COALESCE(SUM(m.amount), 0)
      FROM expenses e LEFT JOIN money_movements m ON m.ref_table = 'expenses' AND m.ref_id = e.id
     GROUP BY e.id, e.status, e.amount HAVING COALESCE(SUM(m.amount), 0) <> CASE WHEN e.status = 'ACTIVE' THEN -e.amount ELSE 0 END
    UNION ALL
    SELECT 'money_transfers', t.id, t.status, t.amount, COALESCE(SUM(m.amount), 0)
      FROM money_transfers t LEFT JOIN money_movements m ON m.ref_table = 'money_transfers' AND m.ref_id = t.id
     GROUP BY t.id, t.status, t.amount HAVING COALESCE(SUM(m.amount), 0) <> 0`,
  // A paid payslip booked its gross (+ carried in - carried out, whole thousands paid) as expenses and took back
  // exactly its advances; a voided one undid both
  payroll_documents: `
    SELECT * FROM (
      SELECT p.id, p.payroll_no, p.status, p.wash_amount + p.monthly_salary + p.extra_amount + p.carry_in - p.carry_out AS gross,
             p.net_amount + p.carry_in - p.carry_out AS paid, p.advance_deducted,
             COALESCE((SELECT SUM(e.amount) FROM expenses e WHERE e.payroll_id = p.id AND e.status = 'ACTIVE'), 0) AS expensed,
             COALESCE((SELECT SUM(a.amount) FROM salary_advances a WHERE a.payroll_id = p.id), 0) AS advances,
             COALESCE((SELECT SUM(mm.amount) FROM money_movements mm WHERE mm.ref_table = 'payrolls' AND mm.ref_id = p.id), 0) AS taken_back
        FROM payrolls p) x
     WHERE (x.status = 'PAID' AND (x.expensed <> x.gross OR x.advances <> x.advance_deducted OR x.taken_back <> x.advance_deducted OR (x.paid > 0 AND x.paid % 1000 <> 0)))
        OR (x.status <> 'PAID' AND (x.expensed <> 0 OR x.advances <> 0 OR x.taken_back <> 0))`,
  // A split of the month's money moved out exactly its lines; a voided one came back
  profit_splits: `
    SELECT * FROM (
      SELECT s.id, s.split_no, s.status, s.total,
             COALESCE((SELECT SUM(l.amount) FROM profit_split_lines l WHERE l.split_id = s.id), 0) AS line_sum,
             COALESCE((SELECT SUM(mm.amount) FROM money_movements mm WHERE mm.ref_table = 'profit_splits' AND mm.ref_id = s.id), 0) AS net
        FROM profit_splits s) x
     WHERE x.line_sum <> x.total OR x.net <> IF(x.status = 'ACTIVE', -x.total, 0)`,
  // Each advance moved its money out once; a voided one came back
  advance_money: `
    SELECT a.id, a.status, a.amount, COALESCE(SUM(mm.amount), 0) AS net
      FROM salary_advances a LEFT JOIN money_movements mm ON mm.ref_table = 'salary_advances' AND mm.ref_id = a.id
     GROUP BY a.id, a.status, a.amount HAVING net <> CASE WHEN a.status = 'ACTIVE' THEN -a.amount ELSE 0 END`,
  // Stock on hand = its ledger
  stock_balance: `
    SELECT p.id, p.code, p.stock_qty AS cached, COALESCE(SUM(sm.qty), 0) AS ledger
      FROM products p LEFT JOIN stock_movements sm ON sm.product_id = p.id
     WHERE p.track_stock = 1 GROUP BY p.id, p.code, p.stock_qty HAVING p.stock_qty <> ledger OR p.stock_qty < 0`,
  // Free tanks used = BONUS lines on COMPLETED sales
  bonus_used: `
    SELECT bp.id, bp.customer_id, bp.period, bp.used_qty AS cached, COALESCE(x.used, 0) AS line_sum
      FROM bonus_periods bp
      LEFT JOIN (SELECT si.bonus_period_id, SUM(si.qty_free) AS used FROM sale_items si JOIN sales s ON s.id = si.sale_id
                  WHERE s.status = 'COMPLETED' AND si.free_reason = 'BONUS' GROUP BY si.bonus_period_id) x ON x.bonus_period_id = bp.id
     WHERE bp.used_qty <> COALESCE(x.used, 0) OR bp.used_qty > bp.entitled_qty`,
  // Batch wage = sum of worker wages
  batch_wages: `
    SELECT b.id, b.batch_no, b.wage_total, COALESCE(SUM(w.wage_amount), 0) AS workers
      FROM production_batches b LEFT JOIN production_workers w ON w.batch_id = b.id
     GROUP BY b.id, b.batch_no, b.wage_total, b.qty_washed, b.rate HAVING b.wage_total <> workers OR b.wage_total <> b.qty_washed * b.rate`,
  // An agent's tanks left at the plant = its AGENT rows in the tank ledger
  agent_tanks_stored: `
    SELECT c.id, c.code, c.tanks_stored AS cached, COALESCE(SUM(x.qty), 0) AS ledger
      FROM customers c LEFT JOIN tank_stock_moves x ON x.customer_id = c.id AND x.pool = 'AGENT'
     GROUP BY c.id, c.code, c.tanks_stored HAVING c.tanks_stored <> ledger
    UNION ALL
    SELECT c.id, c.code, c.tanks_ready, COALESCE(SUM(x.qty), 0)
      FROM customers c LEFT JOIN tank_stock_moves x ON x.customer_id = c.id AND x.pool = 'AGENT_FULL'
     GROUP BY c.id, c.code, c.tanks_ready HAVING c.tanks_ready <> COALESCE(SUM(x.qty), 0)`,
  // A wash record with lines: the lines add up to the tanks washed and the plant tanks; counted per person, each
  // person's lines add up to their share
  batch_lines: `
    SELECT b.id, b.batch_no, b.qty_washed, b.plant_qty, SUM(l.qty) AS line_total, SUM(IF(l.customer_id IS NULL, l.qty, 0)) AS plant_lines
      FROM production_batches b JOIN production_lines l ON l.batch_id = b.id
     GROUP BY b.id, b.batch_no, b.qty_washed, b.plant_qty
    HAVING line_total <> b.qty_washed OR plant_lines <> b.plant_qty
    UNION ALL
    SELECT b.id, b.batch_no, w.employee_id, w.share_qty_x100, COALESCE(SUM(l.qty), 0) * 100, NULL
      FROM production_batches b JOIN production_workers w ON w.batch_id = b.id
      JOIN production_lines l ON l.batch_id = b.id AND l.employee_id = w.employee_id
     GROUP BY b.id, b.batch_no, w.employee_id, w.share_qty_x100 HAVING w.share_qty_x100 <> COALESCE(SUM(l.qty), 0) * 100`,
  // A wash payment marked exactly its wages and booked wages + carried in - carried out as one expense
  // (paid in whole thousands); a voided one marks nothing
  wash_payments: `
    SELECT * FROM (
      SELECT p.id, p.payment_no, p.status, p.amount, p.carry_in, p.carry_out, p.qty_x100,
             COALESCE((SELECT SUM(w.wage_amount) FROM production_workers w WHERE w.wash_payment_id = p.id), 0) AS wages,
             COALESCE((SELECT SUM(w.share_qty_x100) FROM production_workers w WHERE w.wash_payment_id = p.id), 0) AS shares,
             COALESCE((SELECT SUM(e.amount) FROM expenses e WHERE e.wash_payment_id = p.id AND e.status = 'ACTIVE'), 0) AS expensed
        FROM wash_payments p) x
     WHERE (x.status = 'ACTIVE' AND (x.wages <> x.amount OR x.shares <> x.qty_x100 OR x.expensed <> x.amount + x.carry_in - x.carry_out OR (x.amount + x.carry_in - x.carry_out) % 1000 <> 0))
        OR (x.status = 'VOID' AND (x.wages <> 0 OR x.expensed <> 0))`,
  // What each document moved in the tank ledger = what it says now (a voided one nets to zero).
  // Intakes and wash records since 2026-11-10 must have rows; runs and bills are checked once they have rows
  // (the ones before the tank ledger started have none).
  tank_moves_documents: `
    SELECT 'tank_intakes' AS ref, i.id, i.intake_no AS doc, IF(i.status = 'ACTIVE', i.qty, 0) AS expected, COALESCE(SUM(x.qty), 0) AS ledger
      FROM tank_intakes i LEFT JOIN tank_stock_moves x ON x.ref_table = 'tank_intakes' AND x.ref_id = i.id
     GROUP BY i.id, i.intake_no, i.status, i.qty HAVING expected <> ledger
    UNION ALL
    SELECT 'production_batches', b.id, b.batch_no, IF(b.status = 'ACTIVE', b.plant_qty, 0), COALESCE(SUM(x.qty), 0)
      FROM production_batches b LEFT JOIN tank_stock_moves x ON x.ref_table = 'production_batches' AND x.ref_id = b.id AND x.pool = 'FULL'
     WHERE b.plant_qty IS NOT NULL
     GROUP BY b.id, b.batch_no, b.status, b.plant_qty HAVING IF(b.status = 'ACTIVE', b.plant_qty, 0) <> COALESCE(SUM(x.qty), 0)
    UNION ALL
    SELECT 'production_batches/agent', l.batch_id, CONCAT(b.batch_no, ' #', l.customer_id), IF(b.status = 'ACTIVE', SUM(l.qty), 0),
           COALESCE((SELECT SUM(x.qty) FROM tank_stock_moves x WHERE x.ref_table = 'production_batches' AND x.ref_id = l.batch_id
                       AND x.pool = 'AGENT_FULL' AND x.customer_id = l.customer_id), 0) AS ledger
      FROM production_lines l JOIN production_batches b ON b.id = l.batch_id
     WHERE l.customer_id IS NOT NULL
     GROUP BY l.batch_id, l.customer_id, b.batch_no, b.status HAVING IF(b.status = 'ACTIVE', SUM(l.qty), 0) <> ledger
    UNION ALL
    SELECT 'delivery_runs', r.id, r.run_no,
           CASE r.status WHEN 'VOID' THEN 0 WHEN 'CLOSED' THEN CAST(COALESCE(r.qty_returned_full, 0) AS SIGNED) - CAST(r.qty_loaded AS SIGNED) ELSE -CAST(r.qty_loaded AS SIGNED) END, SUM(x.qty)
      FROM delivery_runs r JOIN tank_stock_moves x ON x.ref_table = 'delivery_runs' AND x.ref_id = r.id
     GROUP BY r.id, r.run_no, r.status, r.qty_loaded, r.qty_returned_full
    HAVING CASE r.status WHEN 'VOID' THEN 0 WHEN 'CLOSED' THEN CAST(COALESCE(r.qty_returned_full, 0) AS SIGNED) - CAST(r.qty_loaded AS SIGNED) ELSE -CAST(r.qty_loaded AS SIGNED) END <> SUM(x.qty)
    UNION ALL
    SELECT CONCAT('sales/', x.pool), s.id, s.sale_no,
           IF(s.status = 'VOID', 0, -COALESCE((SELECT SUM(si.qty_total) FROM sale_items si JOIN products p ON p.id = si.product_id
                                                WHERE si.sale_id = s.id AND p.kind = IF(x.pool IN ('AGENT', 'AGENT_FULL'), 'FILL', 'WATER')), 0)),
           SUM(x.qty)
      FROM sales s JOIN tank_stock_moves x ON x.ref_table = 'sales' AND x.ref_id = s.id
     GROUP BY s.id, s.sale_no, s.status, x.pool
    HAVING IF(s.status = 'VOID', 0, -COALESCE((SELECT SUM(si.qty_total) FROM sale_items si JOIN products p ON p.id = si.product_id
                                                WHERE si.sale_id = s.id AND p.kind = IF(x.pool IN ('AGENT', 'AGENT_FULL'), 'FILL', 'WATER')), 0)) <> SUM(x.qty)`,
};

// Returns { check: [rows that disagree] } for every failing check; {} means all consistent
async function run(transaction) {
  const failures = {};
  for (const [name, sql] of Object.entries(CHECKS)) {
    const rows = await q(sql, transaction);
    if (rows.length) failures[name] = rows.slice(0, 20);
  }
  return failures;
}

module.exports = { run, CHECKS };
