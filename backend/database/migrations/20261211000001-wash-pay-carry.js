'use strict';
// Wash pay in whole thousands (owner, 2026-12-11): splitting a day's wash wages evenly leaves 1-2 kip that cannot
// be paid in notes (517,002 / 511,999). A wash payment now pays the wages it marks plus what was carried from the
// person's last payment, rounded down to 1,000 kip; the rest is carried to the next payment, so nobody loses a kip.
//   paid = amount + carry_in - carry_out, carry_out = (amount + carry_in) mod 1000
//   e.g. 517,002 + 0 -> pays 517,000, carries 2; next time 300,000 + 2 -> pays 300,000, carries 2.
// amount stays = the wages marked (production_workers), so the wash records still add up.
module.exports = {
  async up(qi) {
    await qi.sequelize.query(`ALTER TABLE wash_payments
      ADD COLUMN carry_in BIGINT NOT NULL DEFAULT 0 COMMENT 'kip carried in from this person''s earlier payment' AFTER amount,
      ADD COLUMN carry_out BIGINT NOT NULL DEFAULT 0 COMMENT 'kip under 1,000 left for the next payment' AFTER carry_in,
      ADD CONSTRAINT ck_wp_carry CHECK (carry_in >= 0 AND carry_out >= 0 AND carry_out < 1000 AND carry_out <= amount + carry_in)`);
  },
  async down(qi) {
    await qi.sequelize.query(`ALTER TABLE wash_payments DROP CHECK ck_wp_carry, DROP COLUMN carry_out, DROP COLUMN carry_in`);
  },
};
