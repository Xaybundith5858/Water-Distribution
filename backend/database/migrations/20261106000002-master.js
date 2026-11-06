'use strict';
// Customers (agents and retail), products, prices, vehicles, suppliers, expense categories, money holders
const { TS, OPT, dropAll } = require('../sql-helpers');

module.exports = {
  async up(qi) {
    const q = (sql) => qi.sequelize.query(sql);

    await q(`CREATE TABLE customers (
      id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
      code VARCHAR(20) NOT NULL UNIQUE,
      name VARCHAR(160) NOT NULL,
      category ENUM('AGENT','RETAIL') NOT NULL,
      phone VARCHAR(40) NULL,
      address VARCHAR(255) NULL,
      village VARCHAR(120) NULL,
      lat DECIMAL(10,7) NULL,
      lng DECIMAL(10,7) NULL,
      bonus_bp INT UNSIGNED NOT NULL DEFAULT 0 COMMENT 'monthly free-tank rate, 1200 = 12%',
      credit_limit BIGINT NULL,
      balance_due BIGINT NOT NULL DEFAULT 0 COMMENT 'cache of unpaid sales',
      tanks_held INT NOT NULL DEFAULT 0 COMMENT 'cache of tank_movements',
      note VARCHAR(255) NULL,
      is_active TINYINT(1) NOT NULL DEFAULT 1,
      ${TS},
      KEY ix_cust_category (category, is_active),
      CONSTRAINT ck_cust_bonus CHECK (bonus_bp <= 10000)
    ) ${OPT}`);

    await q(`CREATE TABLE products (
      id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
      code VARCHAR(20) NOT NULL UNIQUE,
      name VARCHAR(160) NOT NULL,
      unit VARCHAR(20) NOT NULL,
      kind ENUM('FILL','WATER','CAP','MATERIAL','TANK') NOT NULL,
      sale_price BIGINT NOT NULL DEFAULT 0,
      is_sellable TINYINT(1) NOT NULL DEFAULT 0,
      track_stock TINYINT(1) NOT NULL DEFAULT 0,
      stock_qty INT NOT NULL DEFAULT 0 COMMENT 'cache of stock_movements',
      min_stock INT NOT NULL DEFAULT 0,
      is_active TINYINT(1) NOT NULL DEFAULT 1,
      ${TS},
      CONSTRAINT ck_prod_price CHECK (sale_price >= 0)
    ) ${OPT}`);

    await q(`CREATE TABLE customer_prices (
      id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
      customer_id INT UNSIGNED NOT NULL,
      product_id INT UNSIGNED NOT NULL,
      price BIGINT NOT NULL,
      effective_from DATE NOT NULL,
      ${TS},
      UNIQUE KEY uq_cprice (customer_id, product_id, effective_from),
      CONSTRAINT fk_cprice_cust FOREIGN KEY (customer_id) REFERENCES customers(id),
      CONSTRAINT fk_cprice_prod FOREIGN KEY (product_id) REFERENCES products(id),
      CONSTRAINT ck_cprice CHECK (price >= 0)
    ) ${OPT}`);

    await q(`CREATE TABLE vehicles (
      id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
      plate_no VARCHAR(30) NOT NULL UNIQUE,
      name VARCHAR(80) NULL,
      is_active TINYINT(1) NOT NULL DEFAULT 1,
      ${TS}
    ) ${OPT}`);

    await q(`CREATE TABLE suppliers (
      id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
      name VARCHAR(160) NOT NULL,
      phone VARCHAR(40) NULL,
      address VARCHAR(255) NULL,
      note VARCHAR(255) NULL,
      is_active TINYINT(1) NOT NULL DEFAULT 1,
      ${TS}
    ) ${OPT}`);

    await q(`CREATE TABLE expense_categories (
      id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
      code VARCHAR(20) NOT NULL UNIQUE,
      name VARCHAR(120) NOT NULL,
      is_system TINYINT(1) NOT NULL DEFAULT 0,
      is_active TINYINT(1) NOT NULL DEFAULT 1,
      ${TS}
    ) ${OPT}`);

    await q(`CREATE TABLE money_accounts (
      id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
      name VARCHAR(120) NOT NULL,
      type ENUM('CASH','BANK') NOT NULL,
      holder_employee_id INT UNSIGNED NULL,
      bank_name VARCHAR(60) NULL,
      account_no VARCHAR(60) NULL,
      qr_image VARCHAR(255) NULL,
      balance BIGINT NOT NULL DEFAULT 0 COMMENT 'cache of money_movements',
      is_active TINYINT(1) NOT NULL DEFAULT 1,
      ${TS},
      CONSTRAINT fk_macc_holder FOREIGN KEY (holder_employee_id) REFERENCES employees(id)
    ) ${OPT}`);
  },

  async down(qi) {
    await dropAll(qi, ['money_accounts', 'expense_categories', 'suppliers', 'vehicles', 'customer_prices', 'products', 'customers']);
  },
};
