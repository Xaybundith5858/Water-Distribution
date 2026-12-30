'use strict';
// Monthly split between the investors (owner, 2026-12-30): what was collected in the month minus what was spent in it
// is shared by their percentages. A debt collected later belongs to the month it is collected in.
// Taking a share is not an expense: the money leaves an account (money_movements source SPLIT) and profit stays as it is.
// - partners: who shares and how much (share_bp of 10000); past splits keep the share they used in their lines.
// - profit_splits + profit_split_lines: one split of a month, one line per partner and the account it was paid from.
const { TS, OPT } = require('../sql-helpers');

const SOURCES = "'PAYMENT','EXPENSE','TRANSFER','ADVANCE','PAYROLL','DEBT','OPENING','ADJUST','DEPOSIT'";

module.exports = {
  async up(qi) {
    const q = (sql) => qi.sequelize.query(sql);
    await q(`ALTER TABLE money_movements MODIFY source ENUM(${SOURCES},'SPLIT') NOT NULL`);
    await q(`CREATE TABLE partners (
      id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
      name VARCHAR(120) NOT NULL,
      share_bp INT UNSIGNED NOT NULL COMMENT '5000 = 50%',
      is_active TINYINT(1) NOT NULL DEFAULT 1,
      ${TS},
      CONSTRAINT ck_partner_share CHECK (share_bp BETWEEN 1 AND 10000)
    ) ${OPT}`);
    await q(`CREATE TABLE profit_splits (
      id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
      split_no VARCHAR(20) NOT NULL,
      period CHAR(7) NOT NULL COMMENT 'month whose money is shared, YYYY-MM',
      split_on DATE NOT NULL,
      collected BIGINT NOT NULL COMMENT 'as it stood when split: received from customers in the month',
      deposits BIGINT NOT NULL COMMENT 'tank deposits inside collected (owed back, not shared)',
      expenses BIGINT NOT NULL,
      total BIGINT NOT NULL COMMENT 'paid out = sum of the lines',
      status ENUM('ACTIVE','VOID') NOT NULL DEFAULT 'ACTIVE',
      void_reason VARCHAR(255) NULL,
      voided_at DATETIME NULL,
      voided_by INT UNSIGNED NULL,
      note VARCHAR(255) NULL,
      created_by INT UNSIGNED NOT NULL,
      ${TS},
      UNIQUE KEY uq_split_no (split_no),
      KEY ix_split_period (period, status),
      CONSTRAINT fk_split_user FOREIGN KEY (created_by) REFERENCES users(id),
      CONSTRAINT fk_split_void_user FOREIGN KEY (voided_by) REFERENCES users(id),
      CONSTRAINT ck_split_total CHECK (total > 0),
      CONSTRAINT ck_split_void CHECK ((status = 'VOID') = (void_reason IS NOT NULL AND voided_at IS NOT NULL AND voided_by IS NOT NULL))
    ) ${OPT}`);
    await q(`CREATE TABLE profit_split_lines (
      id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
      split_id INT UNSIGNED NOT NULL,
      partner_id INT UNSIGNED NOT NULL,
      share_bp INT UNSIGNED NOT NULL,
      amount BIGINT NOT NULL,
      money_account_id INT UNSIGNED NOT NULL,
      UNIQUE KEY uq_split_partner (split_id, partner_id),
      CONSTRAINT fk_sl_split FOREIGN KEY (split_id) REFERENCES profit_splits(id) ON DELETE CASCADE,
      CONSTRAINT fk_sl_partner FOREIGN KEY (partner_id) REFERENCES partners(id),
      CONSTRAINT fk_sl_account FOREIGN KEY (money_account_id) REFERENCES money_accounts(id),
      CONSTRAINT ck_sl_amount CHECK (amount > 0)
    ) ${OPT}`);
  },
  async down(qi) {
    const q = (sql) => qi.sequelize.query(sql);
    // First: MySQL refuses this while split money is in the ledger, so nothing is dropped then
    await q(`ALTER TABLE money_movements MODIFY source ENUM(${SOURCES}) NOT NULL`);
    await q('DROP TABLE profit_split_lines');
    await q('DROP TABLE profit_splits');
    await q('DROP TABLE partners');
  },
};
