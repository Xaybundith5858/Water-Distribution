'use strict';
// records.viewAll was added after the first install: grant it to OWNER and OFFICE (STAFF sees only their own)
module.exports = {
  async up(qi) {
    for (const role of ['OWNER', 'OFFICE']) {
      await qi.sequelize.query(
        `INSERT IGNORE INTO role_permissions (role_id, permission_code) SELECT id, 'records.viewAll' FROM roles WHERE code = ?`,
        { replacements: [role] },
      );
    }
  },
  async down() {},
};
