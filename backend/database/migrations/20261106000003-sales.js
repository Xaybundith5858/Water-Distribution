'use strict';
// Sales (agent pickups, weekend delivery, village counter), monthly bonus, payments, tanks
const { TS, OPT, dropAll } = require('../sql-helpers');

module.exports = {
  async up(qi) {
    const q = (sql) => qi.sequelize.query(sql);

    await q(`CREATE TABLE delivery_runs (
      id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
      run_no VARCHAR(20) NOT NULL UNIQUE,
      run_date DATE NOT NULL,
      shift ENUM('MORNING','EVENING','EXTRA') NOT NULL,
      vehicle_id INT UNSIGNED NOT NULL,
      driver_id INT UNSIGNED NOT NULL,
      qty_loaded INT UNSIGNED NOT NULL,
      qty_returned_full INT UNSIGNED NOT NULL DEFAULT 0,
      status ENUM('OPEN','CLOSED','VOID') NOT NULL DEFAULT 'OPEN',
      closed_at DATETIME NULL,
      note VARCHAR(255) NULL,
      created_by INT UNSIGNED NOT NULL,
      ${TS},
      KEY ix_run_date (run_date, shift),
      CONSTRAINT fk_run_vehicle FOREIGN KEY (vehicle_id) REFERENCES vehicles(id),
      CONSTRAINT fk_run_driver FOREIGN KEY (driver_id) REFERENCES employees(id),
      CONSTRAINT fk_run_user FOREIGN KEY (created_by) REFERENCES users(id),
      CONSTRAINT ck_run_qty CHECK (qty_returned_full <= qty_loaded)
    ) ${OPT}`);

    await q(`CREATE TABLE bonus_periods (
      id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
      customer_id INT UNSIGNED NOT NULL,
      period CHAR(7) NOT NULL COMMENT 'YYYY-MM the free tanks can be taken',
      base_qty INT UNSIGNED NOT NULL COMMENT 'charged tanks of the previous month',
      bonus_bp INT UNSIGNED NOT NULL,
      entitled_qty INT UNSIGNED NOT NULL,
      used_qty INT UNSIGNED NOT NULL DEFAULT 0 COMMENT 'cache of sale_items.qty_free',
      status ENUM('OPEN','CLOSED') NOT NULL DEFAULT 'OPEN',
      ${TS},
      UNIQUE KEY uq_bonus (customer_id, period),
      CONSTRAINT fk_bonus_cust FOREIGN KEY (customer_id) REFERENCES customers(id),
      CONSTRAINT ck_bonus_used CHECK (used_qty <= entitled_qty)
    ) ${OPT}`);

    await q(`CREATE TABLE sales (
      id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
      sale_no VARCHAR(20) NOT NULL UNIQUE,
      sale_date DATE NOT NULL,
      shift ENUM('MORNING','EVENING','EXTRA') NOT NULL,
      channel ENUM('AGENT','WEEKEND','VILLAGE') NOT NULL,
      customer_id INT UNSIGNED NOT NULL,
      delivery_run_id INT UNSIGNED NULL,
      subtotal BIGINT NOT NULL DEFAULT 0,
      discount BIGINT NOT NULL DEFAULT 0,
      total BIGINT NOT NULL DEFAULT 0 COMMENT 'revenue',
      deposit_amount BIGINT NOT NULL DEFAULT 0 COMMENT 'tank deposit, a liability not revenue',
      grand_total BIGINT NOT NULL DEFAULT 0,
      paid_amount BIGINT NOT NULL DEFAULT 0 COMMENT 'cache of payment_allocations',
      balance_due BIGINT NOT NULL DEFAULT 0,
      payment_status ENUM('UNPAID','PARTIAL','PAID') NOT NULL DEFAULT 'UNPAID',
      status ENUM('PENDING','COMPLETED','VOID') NOT NULL DEFAULT 'COMPLETED',
      void_reason VARCHAR(255) NULL,
      voided_at DATETIME NULL,
      voided_by INT UNSIGNED NULL,
      note VARCHAR(255) NULL,
      created_by INT UNSIGNED NOT NULL,
      ${TS},
      KEY ix_sale_cust (customer_id, sale_date),
      KEY ix_sale_date (sale_date, channel),
      CONSTRAINT fk_sale_cust FOREIGN KEY (customer_id) REFERENCES customers(id),
      CONSTRAINT fk_sale_run FOREIGN KEY (delivery_run_id) REFERENCES delivery_runs(id),
      CONSTRAINT fk_sale_user FOREIGN KEY (created_by) REFERENCES users(id),
      CONSTRAINT fk_sale_voider FOREIGN KEY (voided_by) REFERENCES users(id),
      CONSTRAINT ck_sale_total CHECK (total = subtotal - discount AND grand_total = total + deposit_amount),
      CONSTRAINT ck_sale_paid CHECK (paid_amount >= 0 AND balance_due = grand_total - paid_amount)
    ) ${OPT}`);

    await q(`CREATE TABLE sale_items (
      id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
      sale_id BIGINT UNSIGNED NOT NULL,
      product_id INT UNSIGNED NOT NULL,
      qty_total INT UNSIGNED NOT NULL,
      qty_free INT UNSIGNED NOT NULL DEFAULT 0,
      qty_charged INT UNSIGNED NOT NULL,
      unit_price BIGINT NOT NULL,
      line_total BIGINT NOT NULL,
      free_reason ENUM('BONUS','GIFT') NULL,
      bonus_period_id INT UNSIGNED NULL,
      KEY ix_item_product (product_id),
      CONSTRAINT fk_item_sale FOREIGN KEY (sale_id) REFERENCES sales(id) ON DELETE CASCADE,
      CONSTRAINT fk_item_product FOREIGN KEY (product_id) REFERENCES products(id),
      CONSTRAINT fk_item_bonus FOREIGN KEY (bonus_period_id) REFERENCES bonus_periods(id),
      CONSTRAINT ck_item_qty CHECK (qty_free <= qty_total AND qty_charged = qty_total - qty_free),
      CONSTRAINT ck_item_total CHECK (unit_price >= 0 AND line_total = qty_charged * unit_price)
    ) ${OPT}`);

    await q(`CREATE TABLE payments (
      id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
      payment_no VARCHAR(20) NOT NULL UNIQUE,
      paid_at DATETIME NOT NULL,
      customer_id INT UNSIGNED NOT NULL,
      amount BIGINT NOT NULL,
      tank_count INT UNSIGNED NULL COMMENT 'agents pay by tank count',
      method ENUM('CASH','TRANSFER') NOT NULL,
      money_account_id INT UNSIGNED NOT NULL COMMENT 'who received the money',
      transfer_ref VARCHAR(80) NULL,
      status ENUM('ACTIVE','VOID') NOT NULL DEFAULT 'ACTIVE',
      void_reason VARCHAR(255) NULL,
      voided_at DATETIME NULL,
      voided_by INT UNSIGNED NULL,
      note VARCHAR(255) NULL,
      created_by INT UNSIGNED NOT NULL,
      ${TS},
      KEY ix_pay_cust (customer_id, paid_at),
      CONSTRAINT fk_pay_cust FOREIGN KEY (customer_id) REFERENCES customers(id),
      CONSTRAINT fk_pay_acc FOREIGN KEY (money_account_id) REFERENCES money_accounts(id),
      CONSTRAINT fk_pay_user FOREIGN KEY (created_by) REFERENCES users(id),
      CONSTRAINT fk_pay_voider FOREIGN KEY (voided_by) REFERENCES users(id),
      CONSTRAINT ck_pay_amount CHECK (amount > 0)
    ) ${OPT}`);

    await q(`CREATE TABLE payment_allocations (
      id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
      payment_id BIGINT UNSIGNED NOT NULL,
      sale_id BIGINT UNSIGNED NOT NULL,
      amount BIGINT NOT NULL,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE KEY uq_alloc (payment_id, sale_id),
      KEY ix_alloc_sale (sale_id),
      CONSTRAINT fk_alloc_pay FOREIGN KEY (payment_id) REFERENCES payments(id),
      CONSTRAINT fk_alloc_sale FOREIGN KEY (sale_id) REFERENCES sales(id),
      CONSTRAINT ck_alloc_amount CHECK (amount > 0)
    ) ${OPT}`);

    await q(`CREATE TABLE tank_movements (
      id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
      moved_at DATETIME NOT NULL,
      customer_id INT UNSIGNED NOT NULL,
      sale_id BIGINT UNSIGNED NULL,
      type ENUM('OUT','RETURN','DAMAGED','LOST','ADJUST') NOT NULL,
      qty INT NOT NULL,
      deposit_amount BIGINT NOT NULL DEFAULT 0 COMMENT '+ collected / - refunded',
      note VARCHAR(255) NULL,
      created_by INT UNSIGNED NOT NULL,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      KEY ix_tank_cust (customer_id, moved_at),
      CONSTRAINT fk_tank_cust FOREIGN KEY (customer_id) REFERENCES customers(id),
      CONSTRAINT fk_tank_sale FOREIGN KEY (sale_id) REFERENCES sales(id),
      CONSTRAINT fk_tank_user FOREIGN KEY (created_by) REFERENCES users(id)
    ) ${OPT}`);
  },

  async down(qi) {
    await dropAll(qi, ['tank_movements', 'payment_allocations', 'payments', 'sale_items', 'sales', 'bonus_periods', 'delivery_runs']);
  },
};
