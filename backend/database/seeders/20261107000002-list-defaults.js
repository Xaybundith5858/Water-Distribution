'use strict';
// Starting items for the editable lists, and the owner's tank deposit (50,000 kip per tank for rooms and
// apartments, answered 2026-11-06). All of it can be changed in Settings; nothing is overwritten on re-run.
const POSITIONS = ['ຄົນຂັບ', 'ຄົນລ້າງ', 'ພະນັກງານຂາຍ', 'ບັນຊີ'];
const SKIP_REASONS = ['ບໍ່ຢູ່ເຮືອນ', 'ບໍ່ຕ້ອງການມື້ນີ້', 'ນ້ຳຍັງບໍ່ໝົດ', 'ເລື່ອນມື້ອື່ນ'];

module.exports = {
  async up(qi) {
    const q = (sql, replacements) => qi.sequelize.query(sql, { replacements });
    for (const [key, names] of [['POSITION', POSITIONS], ['SKIP_REASON', SKIP_REASONS]]) {
      for (const [i, name] of names.entries()) {
        await q('INSERT IGNORE INTO list_items (list_key, name, sort_order) VALUES (?, ?, ?)', [key, name, i + 1]);
      }
    }
    await q('UPDATE company_settings SET tank_deposit_amount = 50000 WHERE tank_deposit_amount = 0');
  },
  async down() {},
};
