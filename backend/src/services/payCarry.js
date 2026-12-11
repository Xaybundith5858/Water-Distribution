// Pay in whole thousands (owner, 2026-12-11). Splitting a day's wash wages evenly leaves 1-2 kip that cannot be
// paid in notes, so every payment to a person (a wash payment or a monthly payslip) pays what is due + the kip
// carried from that person's last payment, rounded down to 1,000; the rest (under 1,000) is carried to the next one.
//   ໜ່ອຍ due 517,002, carried 6 -> pays 517,000, carries 8. Next payslip: net 1,875,002 + 8 -> pays 1,875,000, carries 10.
// One carry per person, shared by wash_payments and payrolls (carry_in / carry_out on each document).
const { QueryTypes } = require('sequelize');
const { sequelize } = require('../models');
const AppError = require('../utils/AppError');

const PAY_UNIT = 1000;
const n = (x) => Number(x || 0);

// What leaves the account and what is carried on, for a sum due (>= 0)
const rounded = (total) => ({ pay: Math.floor(total / PAY_UNIT) * PAY_UNIT, carryOut: total % PAY_UNIT });

// Kip each person has waiting: carried out minus carried in, over documents not voided
async function carryByEmployee(ids, t) {
  if (!ids.length) return new Map();
  const rows = await sequelize.query(
    `SELECT employee_id, SUM(c) AS carry FROM (
       SELECT employee_id, carry_out - carry_in AS c FROM wash_payments WHERE status = 'ACTIVE' AND employee_id IN (:ids)
       UNION ALL
       SELECT employee_id, carry_out - carry_in FROM payrolls WHERE status = 'PAID' AND employee_id IN (:ids)
     ) x GROUP BY employee_id`,
    { replacements: { ids }, type: QueryTypes.SELECT, transaction: t },
  );
  return new Map(rows.map((r) => [r.employee_id, n(r.carry)]));
}

// A document whose carried kip went into a later payment cannot be voided before that one (the person would be
// owed the kip twice). doc: { table: 'wash_payments' | 'payrolls', id, employee_id, carry_out, createdAt }
async function assertCarryFree(doc, t) {
  if (!n(doc.carry_out)) return;
  const [later] = await sequelize.query(
    `SELECT no FROM (
       SELECT 'wash_payments' AS tb, id, payment_no AS no, created_at FROM wash_payments
        WHERE status = 'ACTIVE' AND employee_id = :emp AND carry_in > 0
       UNION ALL
       SELECT 'payrolls', id, payroll_no, created_at FROM payrolls
        WHERE status = 'PAID' AND employee_id = :emp AND carry_in > 0
     ) x WHERE NOT (tb = :tb AND id = :id) AND (created_at > :at OR (created_at = :at AND (tb <> :tb OR id > :id)))
     ORDER BY created_at LIMIT 1`,
    { replacements: { emp: doc.employee_id, tb: doc.table, id: doc.id, at: doc.createdAt }, type: QueryTypes.SELECT, transaction: t },
  );
  if (later) throw AppError.conflict(`Its carried kip is in ${later.no}: void that one first`, { code: 'CARRY_USED', payment_no: later.no });
}

module.exports = { PAY_UNIT, rounded, carryByEmployee, assertCarryFree };
