'use strict';
// Delivery queue: customers get a district (ເມືອງ) and a queue order inside their village;
// each delivery run holds its stops in order. Stops not reached are carried to a later run.
const { TS, OPT } = require('../sql-helpers');

module.exports = {
  async up(qi) {
    const q = (sql) => qi.sequelize.query(sql);

    await q(`ALTER TABLE customers
      ADD COLUMN district VARCHAR(120) NULL AFTER village,
      ADD COLUMN delivery_seq INT UNSIGNED NULL COMMENT 'queue order inside the village, smaller first' AFTER district,
      ADD KEY ix_cust_route (district, village, delivery_seq)`);

    await q(`CREATE TABLE delivery_stops (
      id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
      run_id INT UNSIGNED NOT NULL,
      customer_id INT UNSIGNED NOT NULL,
      seq INT UNSIGNED NOT NULL,
      qty_planned INT UNSIGNED NULL COMMENT 'tanks ordered, when the customer called ahead',
      status ENUM('PENDING','DELIVERED','SKIPPED','CARRIED') NOT NULL DEFAULT 'PENDING',
      sale_id BIGINT UNSIGNED NULL,
      skip_reason VARCHAR(255) NULL,
      carried_from_id INT UNSIGNED NULL COMMENT 'the stop of an earlier run this one continues',
      done_at DATETIME NULL,
      note VARCHAR(255) NULL,
      created_by INT UNSIGNED NOT NULL,
      ${TS},
      UNIQUE KEY uq_stop_customer (run_id, customer_id),
      UNIQUE KEY uq_stop_sale (sale_id),
      UNIQUE KEY uq_stop_carried (carried_from_id),
      KEY ix_stop_status (status),
      CONSTRAINT fk_stop_run FOREIGN KEY (run_id) REFERENCES delivery_runs(id),
      CONSTRAINT fk_stop_cust FOREIGN KEY (customer_id) REFERENCES customers(id),
      CONSTRAINT fk_stop_sale FOREIGN KEY (sale_id) REFERENCES sales(id),
      CONSTRAINT fk_stop_carried FOREIGN KEY (carried_from_id) REFERENCES delivery_stops(id),
      CONSTRAINT fk_stop_user FOREIGN KEY (created_by) REFERENCES users(id),
      CONSTRAINT ck_stop_sale CHECK ((status = 'DELIVERED') = (sale_id IS NOT NULL)),
      CONSTRAINT ck_stop_skip CHECK (status <> 'SKIPPED' OR skip_reason IS NOT NULL)
    ) ${OPT}`);
  },

  async down(qi) {
    await qi.sequelize.query('DROP TABLE IF EXISTS delivery_stops');
    await qi.sequelize.query('ALTER TABLE customers DROP KEY ix_cust_route, DROP COLUMN delivery_seq, DROP COLUMN district');
  },
};
