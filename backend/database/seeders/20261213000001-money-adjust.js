'use strict';
// money.adjust split from money.manage (owner 2026-12-13): opening balances and hand changes to a balance
// for OWNER only (ADMIN has every permission); OFFICE keeps transfers, cash counts and accounts
module.exports = {
  async up(qi) {
    await qi.sequelize.query(
      `INSERT IGNORE INTO role_permissions (role_id, permission_code) SELECT id, 'money.adjust' FROM roles WHERE code = 'OWNER'`,
    );
  },
  async down() {},
};
