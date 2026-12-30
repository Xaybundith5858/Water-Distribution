// Go-live reset: empties every transaction and trial setup row, keeps the system setup.
// Kept: users, roles, role_permissions, products (stock set to 0), expense_categories, areas,
//       list_items, company_settings, migration tables.
// Emptied: sales, payments, delivery, production, stock and tank movements, money, payroll, bonus,
//          purchases, debts, audit log, document numbers, customers (+ prices), employees,
//          money accounts, vehicles, suppliers.
// --keep-setup also keeps employees, money accounts (balance back to 0), vehicles and suppliers,
// for starting a trial again without typing the staff and accounts in twice.
// --keep-customers also keeps customers and their prices; what they owe, hold, paid as deposit or left at
// the plant goes back to 0 (those numbers come from the documents being emptied).
// Usage (back up first: npm run db:backup):
//   node scripts/clear-transactions.js --db water_plant_test --yes
//   node scripts/clear-transactions.js --db water_plant --yes [--keep-setup] [--keep-customers]
//   node scripts/clear-transactions.js --db water_plant_deploy --yes   (a restored copy, to dump for a new server)
require('dotenv').config({ path: require('path').join(__dirname, '..', '.env'), quiet: true });
const mysql = require('mysql2/promise');

const args = process.argv.slice(2);
const db = args[args.indexOf('--db') + 1];
if (!['water_plant', 'water_plant_test', 'water_plant_deploy'].includes(db) || !args.includes('--yes')) {
  console.error('usage: node scripts/clear-transactions.js --db <water_plant|water_plant_test|water_plant_deploy> --yes');
  process.exit(2);
}

// Tables to empty (the delete order is worked out from the foreign keys below)
const EMPTY = [
  'payment_allocations', 'payments',
  'delivery_stops', 'sale_items', 'tank_movements', 'sales', 'delivery_runs',
  'bonus_periods',
  'production_workers', 'production_lines', 'wash_payments', 'production_batches',
  'tank_stock_moves', 'tank_intakes',
  'purchase_items', 'purchases',
  'stock_movements',
  'salary_advances', 'payrolls',
  'debt_transactions', 'debts',
  'profit_split_lines', 'profit_splits',
  'cash_counts', 'money_transfers', 'expenses', 'money_movements',
  'customer_prices', 'customers',
  'money_accounts', 'vehicles', 'suppliers', 'employees',
  'document_sequences', 'audit_logs', 'import_batches',
];
const SETUP = ['money_accounts', 'vehicles', 'suppliers', 'employees'];
const keepSetup = args.includes('--keep-setup');
if (keepSetup) for (const t of SETUP) EMPTY.splice(EMPTY.indexOf(t), 1);
const keepCustomers = args.includes('--keep-customers');
if (keepCustomers) for (const t of ['customer_prices', 'customers']) EMPTY.splice(EMPTY.indexOf(t), 1);

(async () => {
  const c = await mysql.createConnection({
    host: process.env.DB_HOST, port: process.env.DB_PORT, user: process.env.DB_USER,
    password: process.env.DB_PASSWORD, database: db, multipleStatements: false,
  });
  const [[{ name }]] = await c.query('SELECT DATABASE() AS name');
  if (name !== db) throw new Error(`connected to ${name}, expected ${db}`);
  const [tables] = await c.query('SELECT table_name AS t FROM information_schema.tables WHERE table_schema = DATABASE()');
  const all = tables.map((x) => x.t);
  const missing = EMPTY.filter((t) => !all.includes(t));
  if (missing.length) throw new Error(`unknown tables: ${missing.join(', ')}`);

  // Delete order from the foreign keys: a table goes before every table it points at.
  // Rows pointing at the same table (a stop carried from another stop) are unlinked first.
  const [fks] = await c.query(
    `SELECT table_name AS t, column_name AS col, referenced_table_name AS ref
       FROM information_schema.key_column_usage
      WHERE table_schema = DATABASE() AND referenced_table_name IS NOT NULL`,
  );
  // A kept row linked to an emptied one (a user linked to an employee) loses only that link
  const unlink = fks.filter((f) => EMPTY.includes(f.ref) && !EMPTY.includes(f.t));
  for (const f of unlink) {
    const [[col]] = await c.query(
      'SELECT is_nullable AS n FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = ? AND column_name = ?',
      [f.t, f.col],
    );
    if (col.n !== 'YES') throw new Error(`${f.t}.${f.col} points at ${f.ref} and cannot be unset`);
  }
  const selfRefs = fks.filter((f) => f.t === f.ref && EMPTY.includes(f.t));
  const order = [];
  const left = [...EMPTY];
  while (left.length) {
    // a table is free once no remaining table (other than itself) points at it
    const free = left.filter((t) => !fks.some((f) => f.ref === t && f.t !== t && left.includes(f.t)));
    if (!free.length) throw new Error(`foreign key cycle among: ${left.join(', ')}`);
    for (const t of free) { order.push(t); left.splice(left.indexOf(t), 1); }
  }

  await c.beginTransaction();
  try {
    for (const { t, col } of unlink) {
      const [r] = await c.query(`UPDATE \`${t}\` SET \`${col}\` = NULL WHERE \`${col}\` IS NOT NULL`);
      console.log(`${t}.${col} unlinked: ${r.affectedRows}`);
    }
    for (const { t, col } of selfRefs) {
      await c.query(`UPDATE \`${t}\` SET \`${col}\` = NULL WHERE \`${col}\` IS NOT NULL`);
    }
    for (const t of order) {
      const [r] = await c.query(`DELETE FROM \`${t}\``);
      console.log(`${t}: ${r.affectedRows}`);
    }
    const [p] = await c.query('UPDATE products SET stock_qty = 0');
    console.log(`products stock_qty -> 0: ${p.affectedRows}`);
    if (keepSetup) {
      // The balance is a cache of money movements, which are gone
      const [a] = await c.query('UPDATE money_accounts SET balance = 0');
      console.log(`money_accounts kept, balance -> 0: ${a.affectedRows}`);
    }
    if (keepCustomers) {
      const [cu] = await c.query('UPDATE customers SET balance_due = 0, tanks_held = 0, deposit_balance = 0, tanks_stored = 0, tanks_ready = 0');
      console.log(`customers kept, owed/held/deposit/stored -> 0: ${cu.affectedRows}`);
    }
    await c.commit();
  } catch (err) {
    await c.rollback();
    throw err;
  }
  // New ids start from 1 again (DDL, after the commit)
  for (const t of EMPTY) await c.query(`ALTER TABLE \`${t}\` AUTO_INCREMENT = 1`);
  await c.end();
  console.log(`done: ${db}`);
})().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
