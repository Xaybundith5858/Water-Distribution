// Manages login accounts until the users screen exists. The password comes from the USER_PASSWORD env var,
// never from argv, so it does not end up in shell history or the process list.
// Usage:
//   USER_PASSWORD=... node scripts/user.js add <username> <ADMIN|OWNER|OFFICE|STAFF>
//   USER_PASSWORD=... node scripts/user.js reset <username>
//   node scripts/user.js disable <username> | enable <username> | list
const bcrypt = require('bcryptjs');
const { sequelize, User, Role } = require('../src/models');
const { db } = require('../src/config/env');

async function main() {
  const [cmd, username, roleCode] = process.argv.slice(2);
  const password = () => {
    const p = process.env.USER_PASSWORD || '';
    if (p.length < 8) throw new Error('set USER_PASSWORD to at least 8 characters');
    return bcrypt.hash(p, 10);
  };
  const find = async () => {
    const user = await User.findOne({ where: { username } });
    if (!user) throw new Error(`no user ${username}`);
    return user;
  };

  if (cmd === 'list') {
    const users = await User.findAll({ include: [{ model: Role, as: 'role' }], order: [['username', 'ASC']] });
    for (const u of users) console.log(`${u.username}\t${u.role?.code}\t${u.is_active ? 'active' : 'disabled'}`);
  } else if (cmd === 'add') {
    if (!username || !/^[A-Za-z0-9_.-]{3,60}$/.test(username)) throw new Error('username: 3-60 letters, digits, _ . -');
    const role = await Role.findOne({ where: { code: roleCode || '' } });
    if (!role) throw new Error('role must be one of ADMIN, OWNER, OFFICE, STAFF');
    if (await User.findOne({ where: { username } })) throw new Error(`${username} already exists; use reset`);
    await User.create({ username, password_hash: await password(), role_id: role.id });
    console.log(`added ${username} (${role.code}) in ${db.database}`);
  } else if (cmd === 'reset') {
    const user = await find();
    await user.update({ password_hash: await password() });
    console.log(`password reset for ${username} in ${db.database}`);
  } else if (cmd === 'disable' || cmd === 'enable') {
    const user = await find();
    await user.update({ is_active: cmd === 'enable' });
    console.log(`${username} ${cmd}d in ${db.database}`);
  } else {
    throw new Error('commands: list | add <username> <role> | reset <username> | disable <username> | enable <username>');
  }
}

main()
  .catch((err) => {
    console.error(err.message);
    process.exitCode = 1;
  })
  .finally(() => sequelize.close());
