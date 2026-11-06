'use strict';
// Washing/filling batches with per-worker wages, stock ledger, purchases
const { TS, OPT, dropAll } = require('../sql-helpers');

module.exports = {
  async up(qi) {
    const q = (sql) => qi.sequelize.query(sql);

    await q(`CREATE TABLE production_batches (
      id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
      batch_no VARCHAR(20) NOT NULL UNIQUE,
      batch_date DATE NOT NULL,
      shift ENUM('MORNING','EVENING','EXTRA') NULL,
      team_name VARCHAR(60) NOT NULL,
      qty_washed INT UNSIGNED NOT NULL,
      caps_used INT UNSIGNED NOT NULL DEFAULT 0,
      rate BIGINT NOT NULL COMMENT 'LAK per tank',
      wage_total BIGINT NOT NULL,
      status ENUM('ACTIVE','VOID') NOT NULL DEFAULT 'ACTIVE',
      void_reason VARCHAR(255) NULL,
      note VARCHAR(255) NULL,
      created_by INT UNSIGNED NOT NULL,
      ${TS},
      KEY ix_batch_date (batch_date),
      CONSTRAINT fk_batch_user FOREIGN KEY (created_by) REFERENCES users(id),
      CONSTRAINT ck_batch_wage CHECK (rate >= 0 AND wage_total = qty_washed * rate)
    ) ${OPT}`);

    await q(`CREATE TABLE production_workers (
      id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
      batch_id INT UNSIGNED NOT NULL,
      employee_id INT UNSIGNED NOT NULL,
      share_qty_x100 INT UNSIGNED NOT NULL COMMENT 'tanks x100, e.g. 9160 = 91.6',
      wage_amount BIGINT NOT NULL,
      UNIQUE KEY uq_batch_worker (batch_id, employee_id),
      KEY ix_worker_emp (employee_id),
      CONSTRAINT fk_worker_batch FOREIGN KEY (batch_id) REFERENCES production_batches(id) ON DELETE CASCADE,
      CONSTRAINT fk_worker_emp FOREIGN KEY (employee_id) REFERENCES employees(id),
      CONSTRAINT ck_worker_wage CHECK (wage_amount >= 0)
    ) ${OPT}`);

    await q(`CREATE TABLE stock_movements (
      id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
      moved_at DATETIME NOT NULL,
      product_id INT UNSIGNED NOT NULL,
      type ENUM('OPENING','PURCHASE','SALE','PRODUCE_USE','ADJUST','DAMAGE','VOID') NOT NULL,
      qty INT NOT NULL COMMENT '+ in / - out',
      ref_table VARCHAR(40) NULL,
      ref_id BIGINT UNSIGNED NULL,
      note VARCHAR(255) NULL,
      created_by INT UNSIGNED NOT NULL,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      KEY ix_stock_prod (product_id, moved_at),
      KEY ix_stock_ref (ref_table, ref_id),
      CONSTRAINT fk_stock_prod FOREIGN KEY (product_id) REFERENCES products(id),
      CONSTRAINT fk_stock_user FOREIGN KEY (created_by) REFERENCES users(id)
    ) ${OPT}`);

    await q(`CREATE TABLE purchases (
      id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
      purchase_no VARCHAR(20) NOT NULL UNIQUE,
      purchased_at DATE NOT NULL,
      supplier_id INT UNSIGNED NULL,
      total BIGINT NOT NULL COMMENT 'LAK',
      currency CHAR(3) NOT NULL DEFAULT 'LAK',
      foreign_amount DECIMAL(14,2) NULL COMMENT 'original amount when paid in THB/USD',
      money_account_id INT UNSIGNED NOT NULL,
      status ENUM('ACTIVE','VOID') NOT NULL DEFAULT 'ACTIVE',
      void_reason VARCHAR(255) NULL,
      note VARCHAR(255) NULL,
      created_by INT UNSIGNED NOT NULL,
      ${TS},
      CONSTRAINT fk_pur_sup FOREIGN KEY (supplier_id) REFERENCES suppliers(id),
      CONSTRAINT fk_pur_acc FOREIGN KEY (money_account_id) REFERENCES money_accounts(id),
      CONSTRAINT fk_pur_user FOREIGN KEY (created_by) REFERENCES users(id),
      CONSTRAINT ck_pur_total CHECK (total >= 0)
    ) ${OPT}`);

    await q(`CREATE TABLE purchase_items (
      id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
      purchase_id INT UNSIGNED NOT NULL,
      product_id INT UNSIGNED NOT NULL,
      qty INT UNSIGNED NOT NULL,
      unit_cost BIGINT NOT NULL,
      line_total BIGINT NOT NULL,
      CONSTRAINT fk_pitem_pur FOREIGN KEY (purchase_id) REFERENCES purchases(id) ON DELETE CASCADE,
      CONSTRAINT fk_pitem_prod FOREIGN KEY (product_id) REFERENCES products(id),
      CONSTRAINT ck_pitem CHECK (qty > 0 AND unit_cost >= 0 AND line_total = qty * unit_cost)
    ) ${OPT}`);
  },

  async down(qi) {
    await dropAll(qi, ['purchase_items', 'purchases', 'stock_movements', 'production_workers', 'production_batches']);
  },
};
