'use strict';
// Opening debt (ໜີ້ຍົກມາ): what a customer already owed before the system started is entered as a bill
// without items. The amount sits in sales.opening_amount: it is owed (grand_total, balance_due) and paid
// like any bill, but it is not revenue (total stays 0).

module.exports = {
  async up(qi) {
    const q = (sql) => qi.sequelize.query(sql);
    await q(`ALTER TABLE sales
      ADD COLUMN opening_amount BIGINT NOT NULL DEFAULT 0 COMMENT 'debt from before the system, not revenue' AFTER deposit_amount,
      DROP CHECK ck_sale_total`);
    await q(`ALTER TABLE sales ADD CONSTRAINT ck_sale_total
      CHECK (total = subtotal - discount AND grand_total = total + deposit_amount + opening_amount AND opening_amount >= 0)`);
  },

  async down(qi) {
    const q = (sql) => qi.sequelize.query(sql);
    await q('ALTER TABLE sales DROP CHECK ck_sale_total');
    await q('ALTER TABLE sales DROP COLUMN opening_amount');
    await q('ALTER TABLE sales ADD CONSTRAINT ck_sale_total CHECK (total = subtotal - discount AND grand_total = total + deposit_amount)');
  },
};
