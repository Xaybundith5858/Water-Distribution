'use strict';
// Wash by owner and wash pay as you go (owner, 2026-11-10):
// - each wash record lists whose tanks were washed (the logo on the tank tells): production_lines
//   (employee_id when counted per person, customer_id = agent or NULL = plant tanks). The batch keeps
//   qty_washed / plant_qty as totals of its lines.
// - an agent's tanks at the plant split into washed and full, waiting for pickup (customers.tanks_ready,
//   cache of tank_stock_moves pool AGENT_FULL) and not washed yet (tanks_stored - tanks_ready).
// - washers are paid for what they washed whenever the owner pays (not only at month end): wash_payments
//   pays the unpaid production_workers rows of a person, books expense WASH and takes the money in one go.
const { TS, OPT } = require('../sql-helpers');

module.exports = {
  async up(qi) {
    const q = (sql) => qi.sequelize.query(sql);
    await q(`CREATE TABLE production_lines (
      id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
      batch_id INT UNSIGNED NOT NULL,
      employee_id INT UNSIGNED NULL COMMENT 'who washed them, when counted per person',
      customer_id INT UNSIGNED NULL COMMENT 'agent who owns the tanks; NULL = plant tanks',
      qty INT UNSIGNED NOT NULL,
      KEY ix_line_batch (batch_id),
      KEY ix_line_customer (customer_id),
      CONSTRAINT fk_line_batch FOREIGN KEY (batch_id) REFERENCES production_batches(id) ON DELETE CASCADE,
      CONSTRAINT fk_line_emp FOREIGN KEY (employee_id) REFERENCES employees(id),
      CONSTRAINT fk_line_customer FOREIGN KEY (customer_id) REFERENCES customers(id),
      CONSTRAINT ck_line_qty CHECK (qty > 0)
    ) ${OPT}`);
    await q(`ALTER TABLE customers
      ADD COLUMN tanks_ready INT NOT NULL DEFAULT 0 COMMENT 'agent: own tanks washed and full, waiting for pickup (cache of tank_stock_moves AGENT_FULL)' AFTER tanks_stored`);
    await q(`ALTER TABLE tank_stock_moves
      MODIFY pool ENUM('AGENT','FULL','AGENT_FULL') NOT NULL,
      DROP CHECK ck_tsm_owner,
      ADD CONSTRAINT ck_tsm_owner CHECK ((pool IN ('AGENT','AGENT_FULL')) = (customer_id IS NOT NULL))`);
    await q(`CREATE TABLE wash_payments (
      id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
      payment_no VARCHAR(20) NOT NULL,
      employee_id INT UNSIGNED NOT NULL,
      paid_at DATETIME NOT NULL,
      up_to DATE NOT NULL COMMENT 'wash records up to this day were paid',
      qty_x100 INT UNSIGNED NOT NULL,
      amount BIGINT NOT NULL,
      money_account_id INT UNSIGNED NOT NULL,
      status ENUM('ACTIVE','VOID') NOT NULL DEFAULT 'ACTIVE',
      void_reason VARCHAR(255) NULL,
      voided_at DATETIME NULL,
      voided_by INT UNSIGNED NULL,
      note VARCHAR(255) NULL,
      created_by INT UNSIGNED NOT NULL,
      ${TS},
      UNIQUE KEY uq_wash_payment_no (payment_no),
      KEY ix_wash_payment_emp (employee_id, paid_at),
      CONSTRAINT fk_wp_emp FOREIGN KEY (employee_id) REFERENCES employees(id),
      CONSTRAINT fk_wp_account FOREIGN KEY (money_account_id) REFERENCES money_accounts(id),
      CONSTRAINT fk_wp_user FOREIGN KEY (created_by) REFERENCES users(id),
      CONSTRAINT fk_wp_void_user FOREIGN KEY (voided_by) REFERENCES users(id),
      CONSTRAINT ck_wp_amount CHECK (amount > 0),
      CONSTRAINT ck_wp_void CHECK ((status = 'VOID') = (void_reason IS NOT NULL AND voided_at IS NOT NULL AND voided_by IS NOT NULL))
    ) ${OPT}`);
    await q(`ALTER TABLE production_workers
      ADD COLUMN wash_payment_id INT UNSIGNED NULL COMMENT 'paid by this wash payment' AFTER wage_amount,
      ADD CONSTRAINT fk_worker_wash_payment FOREIGN KEY (wash_payment_id) REFERENCES wash_payments(id)`);
    await q(`ALTER TABLE expenses
      ADD COLUMN wash_payment_id INT UNSIGNED NULL AFTER payroll_id,
      ADD CONSTRAINT fk_expense_wash_payment FOREIGN KEY (wash_payment_id) REFERENCES wash_payments(id)`);
  },

  async down(qi) {
    const q = (sql) => qi.sequelize.query(sql);
    await q('ALTER TABLE expenses DROP FOREIGN KEY fk_expense_wash_payment');
    await q('ALTER TABLE expenses DROP COLUMN wash_payment_id');
    await q('ALTER TABLE production_workers DROP FOREIGN KEY fk_worker_wash_payment');
    await q('ALTER TABLE production_workers DROP COLUMN wash_payment_id');
    await q('DROP TABLE wash_payments');
    await q("DELETE FROM tank_stock_moves WHERE pool = 'AGENT_FULL'");
    await q(`ALTER TABLE tank_stock_moves DROP CHECK ck_tsm_owner,
      MODIFY pool ENUM('AGENT','FULL') NOT NULL,
      ADD CONSTRAINT ck_tsm_owner CHECK ((pool = 'AGENT') = (customer_id IS NOT NULL))`);
    await q('ALTER TABLE customers DROP COLUMN tanks_ready');
    await q('DROP TABLE production_lines');
  },
};
