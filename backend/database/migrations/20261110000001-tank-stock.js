'use strict';
// Tanks at the plant, by owner (owner, 2026-11-10):
// - agents bring their own tanks (tank_intakes); what they take out is their FILL bills. What is left with
//   us is customers.tanks_stored (cache of the AGENT rows in tank_stock_moves). It may dip below zero when a
//   drop-off was not recorded: the screen shows that instead of refusing the bill.
// - the plant's own full tanks ready to go (pool FULL, no customer): + plant tanks washed (production_batches.plant_qty),
//   - loaded on a run, + brought back full when the run closes, - water sold at the plant; set by a count.
// Every change is a signed row; a voided document gets rows that cancel its own.
const { TS, OPT } = require('../sql-helpers');

module.exports = {
  async up(qi) {
    const q = (sql) => qi.sequelize.query(sql);
    await q(`ALTER TABLE customers
      ADD COLUMN tanks_stored INT NOT NULL DEFAULT 0 COMMENT 'agent: own tanks left at the plant (cache of tank_stock_moves AGENT)' AFTER deposit_balance`);
    await q(`ALTER TABLE production_batches
      ADD COLUMN plant_qty INT UNSIGNED NULL COMMENT 'of qty_washed: plant tanks filled (the rest are agents tanks); null before 2026-11-10' AFTER qty_washed,
      ADD CONSTRAINT ck_batch_plant_qty CHECK (plant_qty IS NULL OR plant_qty <= qty_washed)`);
    await q(`CREATE TABLE tank_intakes (
      id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
      intake_no VARCHAR(20) NOT NULL,
      intake_date DATE NOT NULL,
      customer_id INT UNSIGNED NOT NULL,
      qty INT UNSIGNED NOT NULL,
      note VARCHAR(255) NULL,
      status ENUM('ACTIVE','VOID') NOT NULL DEFAULT 'ACTIVE',
      void_reason VARCHAR(255) NULL,
      voided_at DATETIME NULL,
      voided_by INT UNSIGNED NULL,
      created_by INT UNSIGNED NOT NULL,
      ${TS},
      UNIQUE KEY uq_intake_no (intake_no),
      KEY ix_intake_day (intake_date, customer_id),
      CONSTRAINT fk_intake_customer FOREIGN KEY (customer_id) REFERENCES customers(id),
      CONSTRAINT fk_intake_user FOREIGN KEY (created_by) REFERENCES users(id),
      CONSTRAINT fk_intake_void_user FOREIGN KEY (voided_by) REFERENCES users(id),
      CONSTRAINT ck_intake_qty CHECK (qty > 0),
      CONSTRAINT ck_intake_void CHECK ((status = 'VOID') = (void_reason IS NOT NULL AND voided_at IS NOT NULL AND voided_by IS NOT NULL))
    ) ${OPT}`);
    await q(`CREATE TABLE tank_stock_moves (
      id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
      moved_at DATETIME NOT NULL,
      move_date DATE NOT NULL,
      pool ENUM('AGENT','FULL') NOT NULL,
      customer_id INT UNSIGNED NULL,
      type ENUM('INTAKE','TAKE','WASH','LOAD','BACK','SALE','COUNT','VOID') NOT NULL,
      qty INT NOT NULL,
      counted INT UNSIGNED NULL COMMENT 'COUNT: the number counted (qty = counted - what the system had)',
      ref_table VARCHAR(40) NULL,
      ref_id BIGINT UNSIGNED NULL,
      note VARCHAR(255) NULL,
      created_by INT UNSIGNED NOT NULL,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      KEY ix_tsm_pool (pool, customer_id, move_date),
      KEY ix_tsm_ref (ref_table, ref_id),
      CONSTRAINT fk_tsm_customer FOREIGN KEY (customer_id) REFERENCES customers(id),
      CONSTRAINT fk_tsm_user FOREIGN KEY (created_by) REFERENCES users(id),
      CONSTRAINT ck_tsm_owner CHECK ((pool = 'AGENT') = (customer_id IS NOT NULL)),
      CONSTRAINT ck_tsm_qty CHECK (qty <> 0 OR type = 'COUNT'),
      CONSTRAINT ck_tsm_count CHECK ((type = 'COUNT') = (counted IS NOT NULL))
    ) ${OPT}`);
  },

  async down(qi) {
    const q = (sql) => qi.sequelize.query(sql);
    await q('DROP TABLE tank_stock_moves');
    await q('DROP TABLE tank_intakes');
    await q('ALTER TABLE production_batches DROP CHECK ck_batch_plant_qty');
    await q('ALTER TABLE production_batches DROP COLUMN plant_qty');
    await q('ALTER TABLE customers DROP COLUMN tanks_stored');
  },
};
