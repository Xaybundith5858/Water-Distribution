// What each role may do (users.manage, ADMIN only). ADMIN always has everything and is not editable.
// Changes take effect on the next request: permissions are loaded fresh per request.
const { sequelize, Role, RolePermission } = require('../models');
const AppError = require('../utils/AppError');
const v = require('../utils/validate');
const audit = require('./auditService');
const { PERMISSIONS, IMPLIES, withImplied } = require('../utils/permissions');

async function codesOf(roleId, transaction) {
  const rows = await RolePermission.findAll({ where: { role_id: roleId }, attributes: ['permission_code'], transaction });
  const have = new Set(rows.map((r) => r.permission_code));
  return PERMISSIONS.filter((p) => have.has(p));
}

async function matrix() {
  const roles = await Role.findAll({ attributes: ['id', 'code', 'name'], order: [['id', 'ASC']] });
  const out = [];
  for (const r of roles) {
    const editable = r.code !== 'ADMIN';
    out.push({ id: r.id, code: r.code, name: r.name, editable, permissions: editable ? await codesOf(r.id) : [...PERMISSIONS] });
  }
  return { permissions: PERMISSIONS, implies: IMPLIES, roles: out };
}

async function setPermissions(id, body, ctx) {
  if (!Array.isArray(body.permissions)) throw AppError.badRequest('permissions: must be a list', { field: 'permissions' });
  const unknown = body.permissions.filter((p) => !PERMISSIONS.includes(p));
  if (unknown.length) throw AppError.badRequest(`permissions: unknown ${unknown.join(', ')}`, { field: 'permissions' });
  const next = withImplied(body.permissions);
  return sequelize.transaction(async (t) => {
    const role = await Role.findByPk(v.id(id, 'id'), { transaction: t, lock: t.LOCK.UPDATE });
    if (!role) throw AppError.notFound('Role not found');
    if (role.code === 'ADMIN') throw AppError.conflict('ADMIN always has every permission', { code: 'ROLE_LOCKED' });
    const before = await codesOf(role.id, t);
    await RolePermission.destroy({ where: { role_id: role.id }, transaction: t });
    await RolePermission.bulkCreate(next.map((p) => ({ role_id: role.id, permission_code: p })), { transaction: t });
    await audit.log(ctx, { action: 'PERMISSIONS', table: 'roles', recordId: role.id, before: { permissions: before }, after: { permissions: next } }, t);
    return { id: role.id, code: role.code, name: role.name, editable: true, permissions: next };
  });
}

module.exports = { matrix, setPermissions };
