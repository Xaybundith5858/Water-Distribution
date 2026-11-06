const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { jwt: jwtConfig } = require('../config/env');
const { User, Role, RolePermission, Employee } = require('../models');
const { PERMISSIONS, ADMIN_ONLY } = require('../utils/permissions');
const AppError = require('../utils/AppError');

async function permissionsFor(role) {
  if (role.code === 'ADMIN') return [...PERMISSIONS, ...ADMIN_ONLY];
  const rows = await RolePermission.findAll({ where: { role_id: role.id }, attributes: ['permission_code'] });
  // Ignore stale codes no longer defined in code
  return rows.map((r) => r.permission_code).filter((c) => PERMISSIONS.includes(c));
}

async function loadSessionUser(userId) {
  const user = await User.findOne({
    where: { id: userId, is_active: true },
    include: [
      { model: Role, as: 'role' },
      { model: Employee, as: 'employee', attributes: ['id', 'code', 'nickname'] },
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

async function login(username, password) {
  if (typeof username !== 'string' || typeof password !== 'string' || !username || !password) {
    throw AppError.badRequest('Username and password are required');
  }
  const user = await User.scope('withPassword').findOne({ where: { username: username.trim() } });
  // Same message for unknown user and wrong password
  const valid = user && user.is_active && (await bcrypt.compare(password, user.password_hash));
  if (!valid) throw AppError.unauthorized('Invalid username or password');

  await user.update({ last_login_at: new Date() });
  const token = jwt.sign({ sub: user.id }, jwtConfig.secret, { expiresIn: jwtConfig.expiresIn });
  return { token, user: await loadSessionUser(user.id) };
}

module.exports = { login, loadSessionUser };
