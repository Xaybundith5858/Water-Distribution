// Append-only change log, written inside the same transaction as the change it records
const { AuditLog } = require('../models');

const plain = (v) => (v && typeof v.get === 'function' ? v.get({ plain: true }) : v ?? null);

async function log(ctx, { action, table, recordId, before, after }, transaction) {
  await AuditLog.create({
    user_id: ctx.user.id,
    action,
    table_name: table,
    record_id: recordId ?? null,
    before_json: plain(before),
    after_json: plain(after),
    ip: ctx.ip || null,
  }, { transaction });
}

module.exports = { log };
