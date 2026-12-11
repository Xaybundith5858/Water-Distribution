'use strict';
// Monthly payslips also pay in whole thousands (owner, 2026-12-11), sharing one carry per person with wash payments:
//   paid = net_amount + carry_in - carry_out, carry_out = (net_amount + carry_in) mod 1000
//   e.g. net 1,875,002 + 8 carried -> pays 1,875,000, carries 10.
// net_amount stays gross - advances; the expenses book the money that left (the WASH line, or PAYROLL without wash wages,
// takes carry_in - carry_out).
module.exports = {
  async up(qi) {
    await qi.sequelize.query(`ALTER TABLE payrolls
      ADD COLUMN carry_in BIGINT NOT NULL DEFAULT 0 COMMENT 'kip carried in from this person''s earlier payment' AFTER net_amount,
      ADD COLUMN carry_out BIGINT NOT NULL DEFAULT 0 COMMENT 'kip under 1,000 left for the next payment' AFTER carry_in,
      ADD CONSTRAINT ck_payroll_carry CHECK (carry_in >= 0 AND carry_out >= 0 AND carry_out < 1000)`);
  },
  async down(qi) {
    await qi.sequelize.query(`ALTER TABLE payrolls DROP CHECK ck_payroll_carry, DROP COLUMN carry_out, DROP COLUMN carry_in`);
  },
};
