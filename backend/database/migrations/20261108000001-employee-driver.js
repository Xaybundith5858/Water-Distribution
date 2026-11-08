'use strict';
// Who may be picked as the driver of a delivery run. Staff whose position is the driver position
// (named ຄົນຂັບ by the seed) start ticked; anyone else can be ticked on the employee form.
module.exports = {
  async up(qi) {
    const q = (sql) => qi.sequelize.query(sql);
    await q(`ALTER TABLE employees
      ADD COLUMN is_driver TINYINT(1) NOT NULL DEFAULT 0 COMMENT 'can be the driver of a delivery run' AFTER is_washer`);
    await q(`UPDATE employees e JOIN list_items li ON li.id = e.position_id AND li.list_key = 'POSITION'
                SET e.is_driver = 1 WHERE li.name = 'ຄົນຂັບ'`);
  },

  async down(qi) {
    await qi.sequelize.query('ALTER TABLE employees DROP COLUMN is_driver');
  },
};
