// Login accounts (users.manage, ADMIN only). Accounts are never deleted: disable them so audit logs keep their owner.
const bcrypt = require('bcryptjs');
const { Op } = require('sequelize');
const { sequelize, User, Role, Employee } = require('../models');
const AppError = require('../utils/AppError');
const v = require('../utils/validate');
const audit = require('./auditService');

const include = [
  { model: Role, as: 'role', attributes: ['id', 'code', 'name'] },
  { model: Employee, as: 'employee', attributes: ['id', 'code', 'nickname'] },
];
// What the audit log keeps: never the password hash
const snapshot = (u) => ({ username: u.username, role_id: u.role_id, employee_id: u.employee_id, is_active: u.is_active });

// Used as typed (no trim). bcrypt only reads the first 72 bytes, and a Lao letter is 3 bytes
function password(value) {
  const bad = (msg) => AppError.badRequest(`password: ${msg}`, { field: 'password' });
  if (typeof value !== 'string' || value.length < 8) throw bad('at least 8 characters');
  if (Buffer.byteLength(value, 'utf8') > 72) throw bad('too long');
  return bcrypt.hash(value, 10);
}

async function roleOf(id, transaction) {
  const role = await Role.findByPk(v.id(id, 'role_id'), { transaction });
  if (!role) throw AppError.badRequest('role_id: no such role', { field: 'role_id' });
  return role;
}

async function employeeOf(id, transaction) {
  if (id === null || id === undefined || id === '') return null;
  const emp = await Employee.findByPk(v.id(id, 'employee_id'), { transaction });
  if (!emp) throw AppError.badRequest('employee_id: no such employee', { field: 'employee_id' });
  return emp.id;
}

async function list(query) {
  const where = {};
  if (query.active === 'true') where.is_active = true;
  if (query.active === 'false') where.is_active = false;
  if (query.q) where.username = { [Op.like]: `%${String(query.q).trim()}%` };
  const rows = await User.findAll({ where, include, order: [['is_active', 'DESC'], ['username', 'ASC']] });
  return { data: rows };
}

const roles = async () => ({ data: await Role.findAll({ attributes: ['id', 'code', 'name'], order: [['id', 'ASC']] }) });

async function create(body, ctx) {
  const username = v.str(body.username, 'username', { max: 60 });
  if (!/^[A-Za-z0-9_.-]{3,60}$/.test(username)) throw AppError.badRequest('username: 3-60 letters, digits, _ . -', { field: 'username' });
  const hash = await password(body.password);
  return sequelize.transaction(async (t) => {
    const role = await roleOf(body.role_id, t);
    const employee_id = await employeeOf(body.employee_id, t);
    if (await User.findOne({ where: { username }, transaction: t })) {
      throw AppError.conflict('Username already exists', { code: 'USERNAME_TAKEN', field: 'username' });
    }
    const user = await User.create({ username, password_hash: hash, role_id: role.id, employee_id }, { transaction: t });
    await audit.log(ctx, { action: 'CREATE', table: 'users', recordId: user.id, after: snapshot(user) }, t);
    return User.findByPk(user.id, { include, transaction: t });
  });
}

// At least one active ADMIN must remain, or nobody could manage accounts again
async function keepAnAdmin(user, next, t) {
  const wasAdmin = user.role.code === 'ADMIN' && user.is_active;
  const staysAdmin = next.role.code === 'ADMIN' && next.is_active;
  if (!wasAdmin || staysAdmin) return;
  const others = await User.count({
    where: { is_active: true, id: { [Op.ne]: user.id } },
    include: [{ model: Role, as: 'role', where: { code: 'ADMIN' } }],
    transaction: t,
  });
  if (!others) throw AppError.conflict('At least one active ADMIN is required', { code: 'LAST_ADMIN' });
}

async function update(id, body, ctx) {
  return sequelize.transaction(async (t) => {
    const user = await User.findByPk(v.id(id, 'id'), { include, transaction: t, lock: t.LOCK.UPDATE });
    if (!user) throw AppError.notFound('User not found');
    const before = snapshot(user);
    const role = body.role_id !== undefined ? await roleOf(body.role_id, t) : user.role;
    const is_active = body.is_active !== undefined ? v.bool(body.is_active, 'is_active') : user.is_active;
    const employee_id = body.employee_id !== undefined ? await employeeOf(body.employee_id, t) : user.employee_id;
    // Changing your own role or disabling yourself would lock you out mid-session
    if (user.id === ctx.user.id && (role.id !== user.role_id || !is_active)) {
      throw AppError.conflict('You cannot change your own role or disable yourself', { code: 'SELF_CHANGE' });
    }
    await keepAnAdmin(user, { role, is_active }, t);
    await user.update({ role_id: role.id, is_active, employee_id }, { transaction: t });
    await audit.log(ctx, { action: 'UPDATE', table: 'users', recordId: user.id, before, after: snapshot(user) }, t);
    return User.findByPk(user.id, { include, transaction: t });
  });
}

async function setPassword(id, body, ctx) {
  const hash = await password(body.password);
  return sequelize.transaction(async (t) => {
    const user = await User.findByPk(v.id(id, 'id'), { transaction: t, lock: t.LOCK.UPDATE });
    if (!user) throw AppError.notFound('User not found');
    await user.update({ password_hash: hash }, { transaction: t });
    await audit.log(ctx, { action: 'PASSWORD', table: 'users', recordId: user.id, after: { username: user.username } }, t);
    return { ok: true };
  });
}

module.exports = { list, roles, create, update, setPassword };
