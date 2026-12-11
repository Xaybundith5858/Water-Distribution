const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { jwt: jwtConfig } = require('../config/env');
const { User, Role, RolePermission, Employee } = require('../models');
const { PERMISSIONS, ADMIN_ONLY } = require('../utils/permissions');
const AppError = require('../utils/AppError');

async function permissionsFor(role) {
  if (role.code === 'ADMIN') return [...PERMISSIONS, ...ADMIN_ONLY];
  const rows = await RolePermission.findAll({ where: { role_id: role.id }, attributes: ['permission_code'] });
  // In code order; stale codes no longer defined in code are dropped
  const have = new Set(rows.map((r) => r.permission_code));
  return PERMISSIONS.filter((c) => have.has(c));
}

async function loadSessionUser(userId) {
  const user = await User.findOne({
    where: { id: userId, is_active: true },
    include: [
      { model: Role, as: 'role' },
      { model: Employee, as: 'employee', attributes: ['id', 'code', 'nickname', 'is_driver'] },
    ],
  });
  if (!user) return null;
  return {
    id: user.id,
    username: user.username,
    role: user.role.code,
    roleName: user.role.name,
    employee: user.employee,
    permissions: await permissionsFor(user.role),
  };
}

// Wrong passwords per username + IP; after MAX_FAILS the pair waits LOCK_MS. In memory: one server process.
const MAX_FAILS = 10;
const LOCK_MS = 15 * 60 * 1000;
const failures = new Map();

function checkLock(key, now) {
  const f = failures.get(key);
  if (f && f.count >= MAX_FAILS && now - f.last < LOCK_MS) {
    throw AppError.tooMany('Too many wrong passwords; try again in 15 minutes', { retry_after_s: Math.ceil((LOCK_MS - (now - f.last)) / 1000) });
  }
  if (f && now - f.last >= LOCK_MS) failures.delete(key);
}

function recordFailure(key, now) {
  const f = failures.get(key) || { count: 0, last: now };
  failures.set(key, { count: f.count + 1, last: now });
  if (failures.size > 10000) failures.delete(failures.keys().next().value);
}

async function login(username, password, ip = '') {
  if (typeof username !== 'string' || typeof password !== 'string' || !username || !password) {
    throw AppError.badRequest('Username and password are required');
  }
  const key = `${username.trim().toLowerCase()}|${ip}`;
  const now = Date.now();
  checkLock(key, now);
  const user = await User.scope('withPassword').findOne({ where: { username: username.trim() } });
  // Same message for unknown user and wrong password
  const valid = user && user.is_active && (await bcrypt.compare(password, user.password_hash));
  if (!valid) {
    recordFailure(key, now);
    throw AppError.unauthorized('Invalid username or password');
  }
  failures.delete(key);

  await user.update({ last_login_at: new Date() });
  const token = jwt.sign({ sub: user.id }, jwtConfig.secret, { expiresIn: jwtConfig.expiresIn });
  return { token, user: await loadSessionUser(user.id) };
}

module.exports = { login, loadSessionUser };
