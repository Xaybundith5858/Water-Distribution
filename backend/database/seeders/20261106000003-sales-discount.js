'use strict';
// sales.discount was added after the first install: OWNER and OFFICE may give discounts and free gift tanks; STAFF sells at the set price
module.exports = {
  async up(qi) {
    for (const role of ['OWNER', 'OFFICE']) {
      await qi.sequelize.query(
        `INSERT IGNORE INTO role_permissions (role_id, permission_code) SELECT id, 'sales.discount' FROM roles WHERE code = ?`,
        { replacements: [role] },
      );
    }
  },
  async down() {},
};
