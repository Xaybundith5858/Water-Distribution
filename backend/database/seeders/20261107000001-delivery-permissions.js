'use strict';
// delivery.view / delivery.manage were added after the first install: the delivery queue for OWNER, OFFICE and STAFF (drivers)
module.exports = {
  async up(qi) {
    for (const role of ['OWNER', 'OFFICE', 'STAFF']) {
      for (const code of ['delivery.view', 'delivery.manage']) {
        await qi.sequelize.query(
          `INSERT IGNORE INTO role_permissions (role_id, permission_code) SELECT id, ? FROM roles WHERE code = ?`,
          { replacements: [code, role] },
        );
      }
    }
  },
  async down() {},
};
