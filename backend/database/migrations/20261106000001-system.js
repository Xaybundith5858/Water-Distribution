'use strict';
// Settings, roles, users, staff, audit trail and document numbers
const { TS, OPT, dropAll } = require('../sql-helpers');

module.exports = {
  async up(qi) {
    const q = (sql) => qi.sequelize.query(sql);

    await q(`CREATE TABLE company_settings (
      id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
      name VARCHAR(160) NOT NULL,
      phone VARCHAR(40) NULL,
      address VARCHAR(255) NULL,
      logo_path VARCHAR(255) NULL,
      receipt_footer VARCHAR(255) NULL,
      default_bonus_bp INT UNSIGNED NOT NULL DEFAULT 1200 COMMENT 'basis points, 1200 = 12%',
      wash_rate BIGINT NOT NULL DEFAULT 1000 COMMENT 'LAK per tank washed',
      tank_deposit_amount BIGINT NOT NULL DEFAULT 0,
      debt_alert_days INT UNSIGNED NOT NULL DEFAULT 30,
      go_live_date DATE NULL,
      ${TS}
    ) ${OPT}`);

    await q(`CREATE TABLE roles (
      id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
      code VARCHAR(30) NOT NULL UNIQUE,
      name VARCHAR(80) NOT NULL,
      is_system TINYINT(1) NOT NULL DEFAULT 0,
      ${TS}
    ) ${OPT}`);

    await q(`CREATE TABLE role_permissions (
      id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
      role_id INT UNSIGNED NOT NULL,
      permission_code VARCHAR(60) NOT NULL,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE KEY uq_role_perm (role_id, permission_code),
      CONSTRAINT fk_rp_role FOREIGN KEY (role_id) REFERENCES roles(id) ON DELETE CASCADE
    ) ${OPT}`);

    await q(`CREATE TABLE employees (
      id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
      code VARCHAR(20) NOT NULL UNIQUE,
      nickname VARCHAR(60) NOT NULL,
      full_name VARCHAR(160) NULL,
      phone VARCHAR(40) NULL,
      position VARCHAR(60) NULL,
      monthly_salary BIGINT NOT NULL DEFAULT 0,
      is_washer TINYINT(1) NOT NULL DEFAULT 0,
      is_active TINYINT(1) NOT NULL DEFAULT 1,
      note VARCHAR(255) NULL,
      ${TS},
      CONSTRAINT ck_emp_salary CHECK (monthly_salary >= 0)
    ) ${OPT}`);

    await q(`CREATE TABLE users (
      id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
      username VARCHAR(60) NOT NULL UNIQUE,
      password_hash VARCHAR(100) NOT NULL,
      role_id INT UNSIGNED NOT NULL,
      employee_id INT UNSIGNED NULL UNIQUE,
      is_active TINYINT(1) NOT NULL DEFAULT 1,
      last_login_at DATETIME NULL,
      ${TS},
      CONSTRAINT fk_user_role FOREIGN KEY (role_id) REFERENCES roles(id),
      CONSTRAINT fk_user_emp FOREIGN KEY (employee_id) REFERENCES employees(id)
    ) ${OPT}`);

    await q(`CREATE TABLE audit_logs (
      id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
      user_id INT UNSIGNED NULL,
      action VARCHAR(20) NOT NULL,
      table_name VARCHAR(60) NOT NULL,
      record_id BIGINT UNSIGNED NULL,
      before_json JSON NULL,
      after_json JSON NULL,
      ip VARCHAR(45) NULL,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      KEY ix_audit_record (table_name, record_id),
      KEY ix_audit_time (created_at),
      CONSTRAINT fk_audit_user FOREIGN KEY (user_id) REFERENCES users(id)
    ) ${OPT}`);

    await q(`CREATE TABLE document_sequences (
      id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
      prefix VARCHAR(10) NOT NULL,
      year SMALLINT UNSIGNED NOT NULL,
      last_no INT UNSIGNED NOT NULL DEFAULT 0,
      updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      UNIQUE KEY uq_docseq (prefix, year)
    ) ${OPT}`);
  },

  async down(qi) {
    await dropAll(qi, ['document_sequences', 'audit_logs', 'users', 'employees', 'role_permissions', 'roles', 'company_settings']);
  },
};
