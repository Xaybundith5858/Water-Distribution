const { models, sequelize } = require('./helpers');
const { test, after } = require('node:test');
const assert = require('node:assert/strict');

after(() => sequelize.close());

test('every model matches its migrated table column for column', async () => {
  const qi = sequelize.getQueryInterface();
  const modelList = Object.values(models).filter((m) => m && m.rawAttributes && m.getTableName);
  assert.equal(modelList.length, 35);

  for (const model of modelList) {
    const table = model.getTableName();
    const columns = Object.keys(await qi.describeTable(table)).sort();
    const fields = Object.values(model.rawAttributes).map((a) => a.field).sort();
    assert.deepEqual(fields, columns, `model ${model.name} vs table ${table}`);
  }
});

test('database CHECKs reject lines and sales whose numbers do not add up', async () => {
  const [saleId] = await sequelize.query(`INSERT INTO sales
    (sale_no, sale_date, shift, channel, customer_id, subtotal, total, grand_total, balance_due, created_by)
    VALUES ('CHK-1', '2026-11-06', 'MORNING', 'AGENT', 1, 24000, 24000, 24000, 24000, 1)`);
  const item = (qtyTotal, qtyFree, qtyCharged, price, lineTotal) => sequelize.query(
    `INSERT INTO sale_items (sale_id, product_id, qty_total, qty_free, qty_charged, unit_price, line_total)
     VALUES (?, 1, ?, ?, ?, ?, ?)`, { replacements: [saleId, qtyTotal, qtyFree, qtyCharged, price, lineTotal] });

  await item(10, 2, 8, 3000, 24000); // valid: 8 charged x 3,000
  await assert.rejects(item(10, 2, 8, 3000, 30000), /ck_item_total/); // charged the free tanks too
  await assert.rejects(item(10, 2, 9, 3000, 27000), /ck_item_qty/); // charged + free != total
  await assert.rejects(sequelize.query(`INSERT INTO sales
    (sale_no, sale_date, shift, channel, customer_id, subtotal, total, grand_total, balance_due, created_by)
    VALUES ('CHK-2', '2026-11-06', 'MORNING', 'AGENT', 1, 24000, 20000, 20000, 20000, 1)`), /ck_sale_total/);

  // The raw row skipped the ledger; remove it so report totals in the test DB stay consistent
  await sequelize.query('DELETE FROM sale_items WHERE sale_id = ?', { replacements: [saleId] });
  await sequelize.query('DELETE FROM sales WHERE id = ?', { replacements: [saleId] });
});
