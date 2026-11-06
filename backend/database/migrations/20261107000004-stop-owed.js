'use strict';
// A stop handed over short (the truck ran out) keeps what is still owed in qty_owed.
// The rest waits in the carry-over list and goes on a later run as its own stop (carried_from_id).

module.exports = {
  async up(qi) {
    const q = (sql) => qi.sequelize.query(sql);
    await q(`ALTER TABLE delivery_stops
      ADD COLUMN qty_owed INT UNSIGNED NULL COMMENT 'tanks still to bring on a later run (delivered short)' AFTER qty_planned,
      ADD CONSTRAINT ck_stop_owed CHECK (qty_owed IS NULL OR (status = 'DELIVERED' AND qty_owed > 0))`);
  },

  async down(qi) {
    const q = (sql) => qi.sequelize.query(sql);
    await q('ALTER TABLE delivery_stops DROP CHECK ck_stop_owed');
    await q('ALTER TABLE delivery_stops DROP COLUMN qty_owed');
  },
};
