// Sets an agent's own tanks at the plant to what was counted (go-live opening figure, or after bills were
// saved without a drop-off and a wash record). Adds COUNT rows to the tank ledger; bills, money, wash pay
// and bonus tanks are not touched. Without --yes it only prints what would change.
// Usage (back up first: npm run db:backup):
//   node scripts/set-agent-tanks.js --db water_plant --user admin --note "..." A001=0/0 A002=80/50 [--yes]
//   A002=80/50: 80 tanks stored in all, 50 of those washed and waiting for pickup
const { db } = require('../src/config/env');
const { sequelize, Customer, User } = require('../src/models');
const tankStock = require('../src/services/tankStockService');
const integrity = require('../src/services/integrityService');
const audit = require('../src/services/auditService');

const args = process.argv.slice(2);
const opt = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : null);
const targets = args.filter((a) => /^[^=\s]+=\d{1,6}\/\d{1,6}$/.test(a)).map((a) => {
  const [code, nums] = a.split('=');
  const [stored, ready] = nums.split('/').map(Number);
  return { code, stored, ready };
});

async function main() {
  const note = opt('--note');
  if (!targets.length || !note || !opt('--user') || new Set(targets.map((x) => x.code)).size !== targets.length) {
    throw new Error('usage: node scripts/set-agent-tanks.js --db <name> --user <username> --note <text> CODE=stored/ready ... [--yes]');
  }
  if (opt('--db') !== db.database) throw new Error(`.env points at ${db.database}, --db says ${opt('--db')}`);
  for (const x of targets) if (x.ready > x.stored) throw new Error(`${x.code}: washed (${x.ready}) is more than stored (${x.stored})`);
  const apply = args.includes('--yes');

  await sequelize.transaction(async (t) => {
    const user = await User.findOne({ where: { username: opt('--user') }, transaction: t });
    if (!user) throw new Error(`no user ${opt('--user')}`);
    const ctx = { user: { id: user.id } };
    for (const x of targets) {
      const c = await Customer.findOne({ where: { code: x.code }, transaction: t, lock: t.LOCK.UPDATE });
      if (!c || c.category !== 'AGENT') throw new Error(`${x.code}: not an agent`);
      const before = { stored: c.tanks_stored, ready: c.tanks_ready };
      console.log(`${x.code}: stored ${before.stored} -> ${x.stored}, washed ${before.ready} -> ${x.ready}`);
      if (!apply || (before.stored === x.stored && before.ready === x.ready)) continue;
      const row = { customerId: c.id, type: 'COUNT', note };
      await tankStock.move(t, ctx, { ...row, pool: 'AGENT', qty: x.stored - before.stored, counted: x.stored });
      await tankStock.move(t, ctx, { ...row, pool: 'AGENT_FULL', qty: x.ready - before.ready, counted: x.ready });
      await audit.log(ctx, { action: 'COUNT', table: 'customers', recordId: c.id, before, after: { stored: x.stored, ready: x.ready, note } }, t);
    }
    if (!apply) return;
    const failures = await integrity.run(t);
    if (Object.keys(failures).length) throw new Error(`integrity failed, nothing saved: ${JSON.stringify(failures)}`);
  });
  console.log(apply ? `saved on ${db.database}` : `dry run on ${db.database}: nothing saved (add --yes)`);
}

main().catch((err) => { console.error(err.message); process.exitCode = 1; }).finally(() => sequelize.close());
