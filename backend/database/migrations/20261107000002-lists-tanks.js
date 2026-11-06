'use strict';
// Editable lists instead of typed text: places (province > district > village) and simple lists
// (staff position, delivery skip reasons). Customers point at a village and can owe a tank deposit;
// employees point at a position. Tank deposit refunds move money out with source DEPOSIT.
const { TS, OPT } = require('../sql-helpers');

module.exports = {
  async up(qi) {
    const q = (sql, replacements) => qi.sequelize.query(sql, { replacements });

    await q(`CREATE TABLE areas (
      id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
      level ENUM('PROVINCE','DISTRICT','VILLAGE') NOT NULL,
      parent_id INT UNSIGNED NULL,
      name VARCHAR(120) NOT NULL,
      is_active TINYINT(1) NOT NULL DEFAULT 1,
      ${TS},
      UNIQUE KEY uq_area_name (parent_id, name),
      KEY ix_area_level (level, name),
      CONSTRAINT fk_area_parent FOREIGN KEY (parent_id) REFERENCES areas(id),
      CONSTRAINT ck_area_parent CHECK ((level = 'PROVINCE') = (parent_id IS NULL))
    ) ${OPT}`);

    await q(`CREATE TABLE list_items (
      id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
      list_key VARCHAR(30) NOT NULL COMMENT 'POSITION, SKIP_REASON',
      name VARCHAR(120) NOT NULL,
      sort_order INT NOT NULL DEFAULT 0,
      is_active TINYINT(1) NOT NULL DEFAULT 1,
      ${TS},
      UNIQUE KEY uq_list_item (list_key, name)
    ) ${OPT}`);

    // Customers: typed district/village become a village from the list
    await q(`ALTER TABLE customers
      ADD COLUMN village_id INT UNSIGNED NULL AFTER address,
      ADD COLUMN deposit_required TINYINT(1) NOT NULL DEFAULT 0 COMMENT 'rooms/apartments pay a deposit per tank' AFTER tanks_held,
      ADD COLUMN deposit_balance BIGINT NOT NULL DEFAULT 0 COMMENT 'cache of tank_movements.deposit_amount' AFTER deposit_required,
      ADD CONSTRAINT fk_cust_village FOREIGN KEY (village_id) REFERENCES areas(id),
      ADD CONSTRAINT ck_cust_tanks CHECK (tanks_held >= 0 AND deposit_balance >= 0)`);

    const [places] = await q(`SELECT DISTINCT district, village FROM customers WHERE village IS NOT NULL OR district IS NOT NULL`);
    if (places.length) {
      // Text typed before the lists existed goes under one province to be sorted out in Settings
      await q(`INSERT INTO areas (level, parent_id, name) VALUES ('PROVINCE', NULL, 'ບໍ່ລະບຸແຂວງ')`);
      const [[prov]] = await q(`SELECT id FROM areas WHERE level = 'PROVINCE' AND name = 'ບໍ່ລະບຸແຂວງ'`);
      for (const p of places) {
        const district = p.district || 'ບໍ່ລະບຸເມືອງ';
        const village = p.village || 'ບໍ່ລະບຸບ້ານ';
        await q(`INSERT IGNORE INTO areas (level, parent_id, name) VALUES ('DISTRICT', ?, ?)`, [prov.id, district]);
        const [[d]] = await q(`SELECT id FROM areas WHERE parent_id = ? AND name = ?`, [prov.id, district]);
        await q(`INSERT IGNORE INTO areas (level, parent_id, name) VALUES ('VILLAGE', ?, ?)`, [d.id, village]);
        const [[vl]] = await q(`SELECT id FROM areas WHERE parent_id = ? AND name = ?`, [d.id, village]);
        await q(`UPDATE customers SET village_id = ? WHERE COALESCE(district, '') = ? AND COALESCE(village, '') = ?`, [vl.id, p.district || '', p.village || '']);
      }
    }
    await q(`ALTER TABLE customers DROP KEY ix_cust_route, DROP COLUMN district, DROP COLUMN village,
      ADD KEY ix_cust_route (village_id, delivery_seq)`);

    // Employees: typed position becomes an item of the POSITION list
    await q(`ALTER TABLE employees ADD COLUMN position_id INT UNSIGNED NULL AFTER phone,
      ADD CONSTRAINT fk_emp_position FOREIGN KEY (position_id) REFERENCES list_items(id)`);
    await q(`INSERT IGNORE INTO list_items (list_key, name) SELECT DISTINCT 'POSITION', TRIM(position) FROM employees WHERE position IS NOT NULL AND TRIM(position) <> ''`);
    await q(`UPDATE employees e JOIN list_items li ON li.list_key = 'POSITION' AND li.name = TRIM(e.position) SET e.position_id = li.id`);
    await q(`ALTER TABLE employees DROP COLUMN position`);

    await q(`ALTER TABLE money_movements MODIFY source ENUM('PAYMENT','EXPENSE','TRANSFER','ADVANCE','PAYROLL','DEBT','OPENING','ADJUST','DEPOSIT') NOT NULL`);
  },

  async down(qi) {
    const q = (sql) => qi.sequelize.query(sql);
    await q(`ALTER TABLE money_movements MODIFY source ENUM('PAYMENT','EXPENSE','TRANSFER','ADVANCE','PAYROLL','DEBT','OPENING','ADJUST') NOT NULL`);
    await q(`ALTER TABLE employees ADD COLUMN position VARCHAR(60) NULL AFTER phone`);
    await q(`UPDATE employees e JOIN list_items li ON li.id = e.position_id SET e.position = li.name`);
    await q(`ALTER TABLE employees DROP FOREIGN KEY fk_emp_position, DROP COLUMN position_id`);
    await q(`ALTER TABLE customers ADD COLUMN village VARCHAR(120) NULL AFTER address, ADD COLUMN district VARCHAR(120) NULL AFTER village`);
    await q(`UPDATE customers c JOIN areas v ON v.id = c.village_id JOIN areas d ON d.id = v.parent_id SET c.village = v.name, c.district = d.name`);
    await q(`ALTER TABLE customers DROP KEY ix_cust_route, DROP FOREIGN KEY fk_cust_village, DROP CHECK ck_cust_tanks,
      DROP COLUMN village_id, DROP COLUMN deposit_required, DROP COLUMN deposit_balance, ADD KEY ix_cust_route (district, village, delivery_seq)`);
    await q('DROP TABLE IF EXISTS list_items');
    await q('DROP TABLE IF EXISTS areas');
  },
};
