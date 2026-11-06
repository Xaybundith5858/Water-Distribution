'use strict';
// System rows needed before anyone can log in. Idempotent: INSERT IGNORE on unique keys.
// No customers, prices or staff here: those are the owner's real data.
const bcrypt = require('bcryptjs');
const { DEFAULT_GRANTS } = require('../../src/utils/permissions');

const ROLES = [
  ['ADMIN', 'ຜູ້ດູແລລະບົບ'],
  ['OWNER', 'ເຈົ້າຂອງ'],
  ['OFFICE', 'ຫ້ອງການ / ບັນຊີ'],
  ['STAFF', 'ພະນັກງານ'],
];

const EXPENSE_CATEGORIES = [
  ['WASH', 'ຄ່າລ້າງຕຸກ'],
  ['PAYROLL', 'ເງິນເດືອນ ແລະ ຄ່າແຮງ'],
  ['MATERIAL', 'ຝາ, ນ້ຳຢາ ແລະ ວັດຖຸດິບ'],
  ['UTILITY', 'ຄ່າໄຟຟ້າ ແລະ ນ້ຳປະປາ'],
  ['FUEL', 'ຄ່ານ້ຳມັນລົດ'],
  ['MAINTENANCE', 'ສ້ອມແປງລົດ ແລະ ເຄື່ອງຈັກ'],
  ['EQUIPMENT', 'ຊື້ຕຸກ ແລະ ອຸປະກອນ'],
  ['DEBT', 'ຊຳລະໜີ້ເກົ່າ'],
  ['TAX', 'ພາສີ ແລະ ຄ່າທຳນຽມ'],
  ['OTHER', 'ອື່ນໆ'],
];

// Prices are 0 until the owner confirms them (agent prices go in customer_prices)
const PRODUCTS = [
  ['FILL20', 'ເຕີມນ້ຳຕຸກ 20L (ສາຂາ)', 'ຕຸກ', 'FILL', 1, 0],
  ['W20', 'ນ້ຳດື່ມ ຈະເລີນຊັບ 20L', 'ຕຸກ', 'WATER', 1, 0],
  ['CAP', 'ຝາຕຸກ', 'ອັນ', 'CAP', 1, 1],
  ['CHEM', 'ນ້ຳຢາ', 'ຖົງ', 'MATERIAL', 0, 1],
  ['TANK20', 'ຕຸກເປົ່າ 20L ຂອງໂຮງງານ', 'ຕຸກ', 'TANK', 0, 1],
];

module.exports = {
  async up(qi) {
    const q = (sql, replacements) => qi.sequelize.query(sql, { replacements });

    await q(`INSERT IGNORE INTO company_settings (id, name, phone, address) VALUES (1, ?, ?, ?)`,
      ['ໂຮງງານນ້ຳດື່ມຈະເລີນຊັບ', '02029802629', 'ນາທົ່ມ']);

    for (const [code, name] of ROLES) {
      await q(`INSERT IGNORE INTO roles (code, name, is_system) VALUES (?, ?, 1)`, [code, name]);
    }
    for (const [roleCode, perms] of Object.entries(DEFAULT_GRANTS)) {
      for (const p of perms) {
        await q(`INSERT IGNORE INTO role_permissions (role_id, permission_code)
                 SELECT id, ? FROM roles WHERE code = ?`, [p, roleCode]);
      }
    }

    for (const [code, name] of EXPENSE_CATEGORIES) {
      await q(`INSERT IGNORE INTO expense_categories (code, name, is_system) VALUES (?, ?, 1)`, [code, name]);
    }
    for (const [code, name, unit, kind, sellable, track] of PRODUCTS) {
      await q(`INSERT IGNORE INTO products (code, name, unit, kind, is_sellable, track_stock) VALUES (?, ?, ?, ?, ?, ?)`,
        [code, name, unit, kind, sellable, track]);
    }

    // Walk-in buyer so every sale has a customer
    await q(`INSERT IGNORE INTO customers (code, name, category) VALUES ('C0000', 'ລູກຄ້າທົ່ວໄປ', 'RETAIL')`);

    const { ADMIN_USERNAME, ADMIN_PASSWORD } = process.env;
    if (!ADMIN_USERNAME || !ADMIN_PASSWORD) throw new Error('Set ADMIN_USERNAME and ADMIN_PASSWORD in .env before seeding');
    const hash = await bcrypt.hash(ADMIN_PASSWORD, 10);
    await q(`INSERT IGNORE INTO users (username, password_hash, role_id)
             SELECT ?, ?, id FROM roles WHERE code = 'ADMIN'`, [ADMIN_USERNAME, hash]);
  },

  // Deliberately a no-op: undoing a seed must never delete rows that real data now points at
  async down() {},
};
