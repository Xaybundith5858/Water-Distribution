'use strict';
// Payroll, advances, debts, expenses, money ledger per holder, transfers and cash counts
const { TS, OPT, dropAll } = require('../sql-helpers');

module.exports = {
  async up(qi) {
    const q = (sql) => qi.sequelize.query(sql);

    await q(`CREATE TABLE payrolls (
      id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
      payroll_no VARCHAR(20) NOT NULL UNIQUE,
      employee_id INT UNSIGNED NOT NULL,
      period CHAR(7) NOT NULL COMMENT 'YYYY-MM',
      wash_qty_x100 INT UNSIGNED NOT NULL DEFAULT 0,
      wash_amount BIGINT NOT NULL DEFAULT 0,
      monthly_salary BIGINT NOT NULL DEFAULT 0,
      extra_amount BIGINT NOT NULL DEFAULT 0,
      advance_deducted BIGINT NOT NULL DEFAULT 0,
      net_amount BIGINT NOT NULL,
      status ENUM('DRAFT','PAID','VOID') NOT NULL DEFAULT 'DRAFT',
      money_account_id INT UNSIGNED NULL,
      paid_at DATETIME NULL,
      note VARCHAR(255) NULL,
      created_by INT UNSIGNED NOT NULL,
      ${TS},
      KEY ix_payroll_emp (employee_id, period),
      CONSTRAINT fk_payroll_emp FOREIGN KEY (employee_id) REFERENCES employees(id),
      CONSTRAINT fk_payroll_acc FOREIGN KEY (money_account_id) REFERENCES money_accounts(id),
      CONSTRAINT fk_payroll_user FOREIGN KEY (created_by) REFERENCES users(id),
      CONSTRAINT ck_payroll_net CHECK (net_amount = wash_amount + monthly_salary + extra_amount - advance_deducted)
    ) ${OPT}`);

    await q(`CREATE TABLE salary_advances (
      id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
      employee_id INT UNSIGNED NOT NULL,
      advanced_at DATE NOT NULL,
      amount BIGINT NOT NULL,
      money_account_id INT UNSIGNED NOT NULL,
      payroll_id INT UNSIGNED NULL COMMENT 'set when deducted',
      status ENUM('ACTIVE','VOID') NOT NULL DEFAULT 'ACTIVE',
      note VARCHAR(255) NULL,
      created_by INT UNSIGNED NOT NULL,
      ${TS},
      KEY ix_adv_emp (employee_id, advanced_at),
      CONSTRAINT fk_adv_emp FOREIGN KEY (employee_id) REFERENCES employees(id),
      CONSTRAINT fk_adv_acc FOREIGN KEY (money_account_id) REFERENCES money_accounts(id),
      CONSTRAINT fk_adv_payroll FOREIGN KEY (payroll_id) REFERENCES payrolls(id),
      CONSTRAINT fk_adv_user FOREIGN KEY (created_by) REFERENCES users(id),
      CONSTRAINT ck_adv_amount CHECK (amount > 0)
    ) ${OPT}`);

    await q(`CREATE TABLE debts (
      id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
      debt_no VARCHAR(20) NOT NULL UNIQUE,
      direction ENUM('PAYABLE','LOAN_OUT') NOT NULL COMMENT 'PAYABLE = factory owes, LOAN_OUT = lent to someone',
      title VARCHAR(160) NOT NULL,
      customer_id INT UNSIGNED NULL,
      party_name VARCHAR(160) NULL,
      principal BIGINT NOT NULL,
      balance BIGINT NOT NULL COMMENT 'cache of debt_transactions',
      opened_at DATE NOT NULL,
      status ENUM('OPEN','CLOSED','VOID') NOT NULL DEFAULT 'OPEN',
      note VARCHAR(255) NULL,
      created_by INT UNSIGNED NOT NULL,
      ${TS},
      CONSTRAINT fk_debt_cust FOREIGN KEY (customer_id) REFERENCES customers(id),
      CONSTRAINT fk_debt_user FOREIGN KEY (created_by) REFERENCES users(id),
      CONSTRAINT ck_debt CHECK (principal > 0 AND balance >= 0)
    ) ${OPT}`);

    await q(`CREATE TABLE debt_transactions (
      id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
      debt_id INT UNSIGNED NOT NULL,
      txn_at DATE NOT NULL,
      amount BIGINT NOT NULL COMMENT 'repayment amount',
      money_account_id INT UNSIGNED NOT NULL,
      status ENUM('ACTIVE','VOID') NOT NULL DEFAULT 'ACTIVE',
      note VARCHAR(255) NULL,
      created_by INT UNSIGNED NOT NULL,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT fk_dtx_debt FOREIGN KEY (debt_id) REFERENCES debts(id),
      CONSTRAINT fk_dtx_acc FOREIGN KEY (money_account_id) REFERENCES money_accounts(id),
      CONSTRAINT fk_dtx_user FOREIGN KEY (created_by) REFERENCES users(id),
      CONSTRAINT ck_dtx_amount CHECK (amount > 0)
    ) ${OPT}`);

    await q(`CREATE TABLE expenses (
      id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
      expense_no VARCHAR(20) NOT NULL UNIQUE,
      expense_date DATE NOT NULL,
      category_id INT UNSIGNED NOT NULL,
      amount BIGINT NOT NULL COMMENT 'LAK',
      currency CHAR(3) NOT NULL DEFAULT 'LAK',
      foreign_amount DECIMAL(14,2) NULL,
      money_account_id INT UNSIGNED NOT NULL COMMENT 'who paid',
      vehicle_id INT UNSIGNED NULL,
      employee_id INT UNSIGNED NULL,
      purchase_id INT UNSIGNED NULL,
      payroll_id INT UNSIGNED NULL,
      debt_transaction_id INT UNSIGNED NULL,
      description VARCHAR(255) NOT NULL,
      attachment_path VARCHAR(255) NULL,
      status ENUM('ACTIVE','VOID') NOT NULL DEFAULT 'ACTIVE',
      void_reason VARCHAR(255) NULL,
      created_by INT UNSIGNED NOT NULL,
      ${TS},
      KEY ix_exp_date (expense_date, category_id),
      CONSTRAINT fk_exp_cat FOREIGN KEY (category_id) REFERENCES expense_categories(id),
      CONSTRAINT fk_exp_acc FOREIGN KEY (money_account_id) REFERENCES money_accounts(id),
      CONSTRAINT fk_exp_vehicle FOREIGN KEY (vehicle_id) REFERENCES vehicles(id),
      CONSTRAINT fk_exp_emp FOREIGN KEY (employee_id) REFERENCES employees(id),
      CONSTRAINT fk_exp_pur FOREIGN KEY (purchase_id) REFERENCES purchases(id),
      CONSTRAINT fk_exp_payroll FOREIGN KEY (payroll_id) REFERENCES payrolls(id),
      CONSTRAINT fk_exp_dtx FOREIGN KEY (debt_transaction_id) REFERENCES debt_transactions(id),
      CONSTRAINT fk_exp_user FOREIGN KEY (created_by) REFERENCES users(id),
      CONSTRAINT ck_exp_amount CHECK (amount > 0)
    ) ${OPT}`);

    await q(`CREATE TABLE money_transfers (
      id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
      transfer_no VARCHAR(20) NOT NULL UNIQUE,
      transferred_at DATETIME NOT NULL,
      from_account_id INT UNSIGNED NOT NULL,
      to_account_id INT UNSIGNED NOT NULL,
      amount BIGINT NOT NULL,
      status ENUM('ACTIVE','VOID') NOT NULL DEFAULT 'ACTIVE',
      note VARCHAR(255) NULL,
      created_by INT UNSIGNED NOT NULL,
      ${TS},
      CONSTRAINT fk_mt_from FOREIGN KEY (from_account_id) REFERENCES money_accounts(id),
      CONSTRAINT fk_mt_to FOREIGN KEY (to_account_id) REFERENCES money_accounts(id),
      CONSTRAINT fk_mt_user FOREIGN KEY (created_by) REFERENCES users(id),
      CONSTRAINT ck_mt CHECK (amount > 0 AND from_account_id <> to_account_id)
    ) ${OPT}`);

    await q(`CREATE TABLE money_movements (
      id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
      moved_at DATETIME NOT NULL,
      money_account_id INT UNSIGNED NOT NULL,
      amount BIGINT NOT NULL COMMENT '+ in / - out',
      source ENUM('PAYMENT','EXPENSE','TRANSFER','ADVANCE','PAYROLL','DEBT','OPENING','ADJUST') NOT NULL,
      ref_table VARCHAR(40) NULL,
      ref_id BIGINT UNSIGNED NULL,
      note VARCHAR(255) NULL,
      created_by INT UNSIGNED NOT NULL,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      KEY ix_mm_acc (money_account_id, moved_at),
      KEY ix_mm_ref (ref_table, ref_id),
      CONSTRAINT fk_mm_acc FOREIGN KEY (money_account_id) REFERENCES money_accounts(id),
      CONSTRAINT fk_mm_user FOREIGN KEY (created_by) REFERENCES users(id),
      CONSTRAINT ck_mm CHECK (amount <> 0)
    ) ${OPT}`);

    await q(`CREATE TABLE cash_counts (
      id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
      money_account_id INT UNSIGNED NOT NULL,
      counted_at DATETIME NOT NULL,
      system_balance BIGINT NOT NULL,
      counted_amount BIGINT NOT NULL,
      diff BIGINT NOT NULL,
      note VARCHAR(255) NULL,
      counted_by INT UNSIGNED NOT NULL,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      KEY ix_cc_acc (money_account_id, counted_at),
      CONSTRAINT fk_cc_acc FOREIGN KEY (money_account_id) REFERENCES money_accounts(id),
      CONSTRAINT fk_cc_user FOREIGN KEY (counted_by) REFERENCES users(id),
      CONSTRAINT ck_cc CHECK (diff = counted_amount - system_balance)
    ) ${OPT}`);
  },

  async down(qi) {
    await dropAll(qi, ['cash_counts', 'money_movements', 'money_transfers', 'expenses', 'debt_transactions', 'debts', 'salary_advances', 'payrolls']);
  },
};
