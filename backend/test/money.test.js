require('./helpers');
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const { sequelize } = require('../src/models');
const { toLak, bonusEntitlement, splitEvenly } = require('../src/utils/money');
const documentNumber = require('../src/services/documentNumberService');

after(() => sequelize.close());

test('bonus entitlement matches the logbook months', () => {
  // ອ້າຍລັດ Oct 6,249 charged tanks -> 749.88 -> 750 in Nov
  assert.equal(bonusEntitlement(6249, 1200), 750);
  // ອ້າຍກອງ Aug 2,334 -> 280.08 -> 280
  assert.equal(bonusEntitlement(2334, 1200), 280);
  // ທ້າວ ປານີ Jul 3,914 -> 469.68 -> 470
  assert.equal(bonusEntitlement(3914, 1200), 470);
  assert.equal(bonusEntitlement(0, 1200), 0);
  assert.throws(() => bonusEntitlement(10.5, 1200));
});

test('wage split always adds up to the total', () => {
  // Sep 1 logbook: 536 tanks x 1,000 among 4 washers
  assert.deepEqual(splitEvenly(536000, 4), [134000, 134000, 134000, 134000]);
  // Sep 2: 446,000 among 3 -> remainder kip goes to the first
  const parts = splitEvenly(446000, 3);
  assert.deepEqual(parts, [148667, 148667, 148666]);
  assert.equal(parts.reduce((a, b) => a + b, 0), 446000);
});

test('toLak rejects floats and junk', () => {
  assert.equal(toLak('13000'), 13000);
  assert.throws(() => toLak(1.5));
  assert.throws(() => toLak('abc'));
  assert.throws(() => toLak(null));
});

test('document numbers are sequential per prefix', async () => {
  const a = await sequelize.transaction((t) => documentNumber.next('SL', t, new Date('2026-11-06T10:00:00+07:00')));
  const b = await sequelize.transaction((t) => documentNumber.next('SL', t, new Date('2026-11-06T10:00:00+07:00')));
  // Other test files may have used SL numbers this year already; each call takes the next one
  assert.match(a, /^SL-2026-\d{5}$/);
  assert.equal(b, `SL-2026-${String(Number(a.slice(-5)) + 1).padStart(5, '0')}`);
  await assert.rejects(() => documentNumber.next('SL'));
});
