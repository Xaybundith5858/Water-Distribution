'use strict';
// Each customer import is one batch. A batch imported by mistake (the same file twice) can be undone
// while none of its customers has documents: they are deactivated, never deleted.
const { TS, OPT } = require('../sql-helpers');

module.exports = {
  async up(qi) {
    const q = (sql) => qi.sequelize.query(sql);
    await q(`CREATE TABLE import_batches (
      id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
      kind VARCHAR(20) NOT NULL DEFAULT 'CUSTOMERS',
      file_name VARCHAR(255) NULL,
      row_count INT UNSIGNED NOT NULL,
      status ENUM('ACTIVE','UNDONE') NOT NULL DEFAULT 'ACTIVE',
      undo_reason VARCHAR(255) NULL,
      undone_at DATETIME NULL,
      undone_by INT UNSIGNED NULL,
      created_by INT UNSIGNED NOT NULL,
      ${TS},
      KEY ix_import_kind (kind, created_at),
      CONSTRAINT fk_import_user FOREIGN KEY (created_by) REFERENCES users(id),
      CONSTRAINT fk_import_undo_user FOREIGN KEY (undone_by) REFERENCES users(id),
      CONSTRAINT ck_import_undo CHECK ((status = 'UNDONE') = (undone_at IS NOT NULL AND undone_by IS NOT NULL AND undo_reason IS NOT NULL))
    ) ${OPT}`);
    await q(`ALTER TABLE customers
      ADD COLUMN import_batch_id INT UNSIGNED NULL COMMENT 'set when the customer came from a file import' AFTER note,
      ADD CONSTRAINT fk_cust_import FOREIGN KEY (import_batch_id) REFERENCES import_batches(id)`);
  },

  async down(qi) {
    const q = (sql) => qi.sequelize.query(sql);
    await q('ALTER TABLE customers DROP FOREIGN KEY fk_cust_import');
    await q('ALTER TABLE customers DROP COLUMN import_batch_id');
    await q('DROP TABLE import_batches');
  },
};
