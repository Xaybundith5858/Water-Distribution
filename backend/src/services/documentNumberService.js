// Gapless per-year numbers like SL-2026-00001. Must run inside the caller's transaction
// so the number is released if the document fails to save.
const { DocumentSequence } = require('../models');

const PREFIXES = ['SL', 'PM', 'DR', 'PD', 'PR', 'EX', 'PY', 'DB', 'MT', 'OB', 'TI', 'WP', 'PS'];

async function next(prefix, transaction, date = new Date()) {
  if (!PREFIXES.includes(prefix)) throw new Error(`Unknown document prefix ${prefix}`);
  if (!transaction) throw new Error('documentNumberService.next needs a transaction');
  const year = Number(new Intl.DateTimeFormat('en', { timeZone: 'Asia/Vientiane', year: 'numeric' }).format(date));

  await DocumentSequence.findOrCreate({ where: { prefix, year }, defaults: { last_no: 0 }, transaction });
  const seq = await DocumentSequence.findOne({ where: { prefix, year }, transaction, lock: transaction.LOCK.UPDATE });
  seq.last_no += 1;
  await seq.save({ transaction });
  return `${prefix}-${year}-${String(seq.last_no).padStart(5, '0')}`;
}

module.exports = { next, PREFIXES };
