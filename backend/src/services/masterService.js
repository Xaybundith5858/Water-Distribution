// CRUD for reference data. Nothing is deleted: rows are deactivated, because documents point at them.
const { Op } = require('sequelize');
const m = require('../models');
const v = require('../utils/validate');
const AppError = require('../utils/AppError');
const audit = require('./auditService');
const { placeInclude, flattenPlace } = require('../utils/place');

const { sequelize } = m;
const LIST_KEYS = ['POSITION', 'SKIP_REASON'];

// Each entity: model, who may read/write, how to validate input, which fields are hidden without a permission
const ENTITIES = {
  employees: {
    model: m.Employee,
    read: null,
    write: 'settings.manage',
    codePrefix: 'E',
    search: ['code', 'nickname', 'full_name', 'phone'],
    hidden: { monthly_salary: 'payroll.manage' },
    include: (mm) => [{ model: mm.ListItem, as: 'position', attributes: ['id', 'name'] }],
    decorate: (d) => {
      d.position_name = d.position?.name ?? null;
      delete d.position;
    },
    async check(data, t) {
      if (data.position_id) await listItem(data.position_id, 'POSITION', t);
    },
    fields: (b, partial) => ({
      nickname: v.str(b.nickname, 'nickname', { optional: partial, max: 60 }),
      full_name: v.str(b.full_name, 'full_name', { optional: true, max: 160 }),
      phone: v.str(b.phone, 'phone', { optional: true, max: 40 }),
      position_id: v.id(b.position_id, 'position_id', { optional: true }),
      monthly_salary: v.lak(b.monthly_salary, 'monthly_salary', { optional: true }),
      is_washer: v.bool(b.is_washer, 'is_washer', { optional: true }),
      is_driver: v.bool(b.is_driver, 'is_driver', { optional: true }),
      is_active: v.bool(b.is_active, 'is_active', { optional: true }),
      note: v.str(b.note, 'note', { optional: true }),
    }),
  },
  customers: {
    model: m.Customer,
    read: 'customers.view',
    write: 'customers.manage',
    codePrefix: (data) => (data.category === 'AGENT' ? 'A' : 'C'),
    search: ['code', 'name', 'phone', 'address'],
    filters: { category: ['AGENT', 'RETAIL'] },
    idFilters: ['village_id'],
    include: (mm) => [placeInclude(mm)],
    decorate: flattenPlace,
    // has_bills: the type is fixed once there is a bill (beforeUpdate below); the form locks the field from this
    async annotate(rows) {
      if (!rows.length) return;
      const sold = await m.Sale.findAll({ where: { customer_id: rows.map((r) => r.id) }, attributes: ['customer_id'], group: ['customer_id'], raw: true });
      const ids = new Set(sold.map((s) => s.customer_id));
      for (const r of rows) r.has_bills = ids.has(r.id);
    },
    async check(data, t) {
      if (data.village_id) {
        const village = await m.Area.findByPk(data.village_id, { transaction: t });
        if (!village || village.level !== 'VILLAGE') throw AppError.badRequest('village_id: not a village');
      }
    },
    fields: (b, partial) => ({
      name: v.str(b.name, 'name', { optional: partial, max: 160 }),
      category: v.oneOf(b.category, 'category', ['AGENT', 'RETAIL'], { optional: partial }),
      phone: v.str(b.phone, 'phone', { optional: true, max: 40 }),
      address: v.str(b.address, 'address', { optional: true }),
      village_id: v.id(b.village_id, 'village_id', { optional: true }),
      delivery_seq: v.int(b.delivery_seq, 'delivery_seq', { optional: true, min: 1, max: 99999 }),
      lat: v.decimal(b.lat, 'lat', { optional: true }),
      lng: v.decimal(b.lng, 'lng', { optional: true }),
      bonus_bp: v.int(b.bonus_bp, 'bonus_bp', { optional: true, min: 0, max: 10000 }),
      credit_limit: v.lak(b.credit_limit, 'credit_limit', { optional: true }),
      deposit_required: v.bool(b.deposit_required, 'deposit_required', { optional: true }),
      note: v.str(b.note, 'note', { optional: true }),
      is_active: v.bool(b.is_active, 'is_active', { optional: true }),
    }),
    // Tanks (and deposit) the customer already holds, sent with the new customer
    afterCreate: (row, body, t, ctx) => require('./tankService').opening(t, row, body, ctx),
    async beforeUpdate(row, data, t) {
      if (data.category && data.category !== row.category) {
        const used = await m.Sale.count({ where: { customer_id: row.id }, transaction: t });
        if (used) throw AppError.conflict('Cannot change category of a customer that already has sales', { code: 'CUSTOMER_HAS_SALES' });
        // Agents bring their own tanks and customers hold ours: what is still out would be stranded under the other type
        const { tanks_held, deposit_balance, tanks_stored, tanks_ready } = row;
        if (tanks_held || deposit_balance || tanks_stored || tanks_ready) {
          throw AppError.conflict('Settle the tanks and deposit before changing the category', { code: 'CUSTOMER_HAS_TANKS', tanks_held, deposit_balance, tanks_stored, tanks_ready });
        }
      }
    },
  },
  products: {
    model: m.Product,
    read: null,
    write: 'products.manage',
    search: ['code', 'name'],
    filters: { kind: ['FILL', 'WATER', 'CAP', 'MATERIAL', 'TANK'] },
    fields: (b, partial) => ({
      code: v.str(b.code, 'code', { optional: partial, max: 20 }),
      name: v.str(b.name, 'name', { optional: partial, max: 160 }),
      unit: v.str(b.unit, 'unit', { optional: partial, max: 20 }),
      kind: v.oneOf(b.kind, 'kind', ['FILL', 'WATER', 'CAP', 'MATERIAL', 'TANK'], { optional: partial }),
      sale_price: v.lak(b.sale_price, 'sale_price', { optional: true }),
      is_sellable: v.bool(b.is_sellable, 'is_sellable', { optional: true }),
      track_stock: v.bool(b.track_stock, 'track_stock', { optional: true }),
      min_stock: v.int(b.min_stock, 'min_stock', { optional: true, min: 0 }),
      is_active: v.bool(b.is_active, 'is_active', { optional: true }),
    }),
    async beforeUpdate(row, data, t) {
      if (data.track_stock === false && row.track_stock && row.stock_qty !== 0) {
        throw AppError.conflict('Stock must be 0 before turning off stock tracking', { code: 'STOCK_NOT_ZERO' });
      }
      if (data.kind && data.kind !== row.kind) {
        const used = await m.SaleItem.count({ where: { product_id: row.id }, transaction: t });
        if (used) throw AppError.conflict('Cannot change kind of a product that has been sold', { code: 'PRODUCT_SOLD' });
      }
    },
  },
  vehicles: {
    model: m.Vehicle,
    read: null,
    write: 'settings.manage',
    search: ['plate_no', 'name'],
    fields: (b, partial) => ({
      plate_no: v.str(b.plate_no, 'plate_no', { optional: partial, max: 30 }),
      name: v.str(b.name, 'name', { optional: true, max: 80 }),
      is_active: v.bool(b.is_active, 'is_active', { optional: true }),
    }),
  },
  suppliers: {
    model: m.Supplier,
    read: null,
    write: 'purchases.manage',
    search: ['name', 'phone'],
    fields: (b, partial) => ({
      name: v.str(b.name, 'name', { optional: partial, max: 160 }),
      phone: v.str(b.phone, 'phone', { optional: true, max: 40 }),
      address: v.str(b.address, 'address', { optional: true }),
      note: v.str(b.note, 'note', { optional: true }),
      is_active: v.bool(b.is_active, 'is_active', { optional: true }),
    }),
  },
  'expense-categories': {
    model: m.ExpenseCategory,
    read: null,
    write: 'settings.manage',
    search: ['code', 'name'],
    fields: (b, partial) => ({
      code: v.str(b.code, 'code', { optional: partial, max: 20 }),
      name: v.str(b.name, 'name', { optional: partial, max: 120 }),
      is_active: v.bool(b.is_active, 'is_active', { optional: true }),
    }),
    async beforeUpdate(row, data) {
      if (row.is_system && data.code && data.code !== row.code) throw AppError.conflict('System category codes cannot change', { code: 'SYSTEM_CODE_LOCKED' });
    },
  },
  'money-accounts': {
    model: m.MoneyAccount,
    read: null,
    write: 'money.manage',
    search: ['name', 'bank_name', 'account_no'],
    filters: { type: ['CASH', 'BANK'] },
    hidden: { balance: 'money.view' },
    fields: (b, partial) => ({
      name: v.str(b.name, 'name', { optional: partial, max: 120 }),
      type: v.oneOf(b.type, 'type', ['CASH', 'BANK'], { optional: partial }),
      holder_employee_id: v.id(b.holder_employee_id, 'holder_employee_id', { optional: true }),
      bank_name: v.str(b.bank_name, 'bank_name', { optional: true, max: 60 }),
      account_no: v.str(b.account_no, 'account_no', { optional: true, max: 60 }),
      is_active: v.bool(b.is_active, 'is_active', { optional: true }),
    }),
    async beforeUpdate(row, data) {
      if (data.type && data.type !== row.type && row.balance !== 0) throw AppError.conflict('Balance must be 0 before changing account type', { code: 'BALANCE_NOT_ZERO' });
      if (data.is_active === false && row.balance !== 0) throw AppError.conflict('Move the balance out before deactivating this account', { code: 'BALANCE_NOT_ZERO' });
    },
  },
  // Province > district > village. Who manages customers may add the places they need.
  areas: {
    model: m.Area,
    read: null,
    write: 'customers.manage',
    search: ['name'],
    filters: { level: ['PROVINCE', 'DISTRICT', 'VILLAGE'] },
    idFilters: ['parent_id'],
    order: [['name', 'ASC']],
    fields: (b, partial) => ({
      level: partial ? null : v.oneOf(b.level, 'level', ['PROVINCE', 'DISTRICT', 'VILLAGE']),
      parent_id: partial ? null : v.id(b.parent_id, 'parent_id', { optional: true }),
      name: v.str(b.name, 'name', { optional: partial, max: 120 }),
      is_active: v.bool(b.is_active, 'is_active', { optional: true }),
    }),
    fixed: ['level', 'parent_id'],
    async check(data, t, row) {
      const level = row ? row.level : data.level;
      const parentId = row ? row.parent_id : data.parent_id ?? null;
      if (!row) {
        const parentLevel = { PROVINCE: null, DISTRICT: 'PROVINCE', VILLAGE: 'DISTRICT' }[level];
        if (!parentLevel && parentId) throw AppError.badRequest('parent_id: a province has no parent');
        if (parentLevel) {
          const parent = parentId ? await m.Area.findByPk(parentId, { transaction: t }) : null;
          if (!parent || parent.level !== parentLevel) throw AppError.badRequest(`parent_id: a ${level.toLowerCase()} belongs to a ${parentLevel.toLowerCase()}`);
        }
      }
      // The same name twice under one parent (MySQL lets NULL parents repeat, so provinces are checked here)
      if (data.name) {
        const where = { parent_id: parentId, name: data.name };
        if (row) where.id = { [Op.ne]: row.id };
        if (await m.Area.findOne({ where, transaction: t })) throw AppError.conflict('This name already exists here', { code: 'DUPLICATE' });
      }
    },
  },
  // Short lists behind dropdowns; the list keys themselves live in code
  'list-items': {
    model: m.ListItem,
    read: null,
    write: 'settings.manage',
    search: ['name'],
    filters: { list_key: LIST_KEYS },
    order: [['sort_order', 'ASC'], ['name', 'ASC']],
    fields: (b, partial) => ({
      list_key: partial ? null : v.oneOf(b.list_key, 'list_key', LIST_KEYS),
      name: v.str(b.name, 'name', { optional: partial, max: 120 }),
      sort_order: v.int(b.sort_order, 'sort_order', { optional: true, min: 0, max: 9999 }),
      is_active: v.bool(b.is_active, 'is_active', { optional: true }),
    }),
    fixed: ['list_key'],
  },
};

async function listItem(id, key, t) {
  const item = await m.ListItem.findByPk(id, { transaction: t });
  if (!item || item.list_key !== key) throw AppError.badRequest(`${key.toLowerCase()}: not in the list`);
  return item;
}

function entity(name) {
  const e = ENTITIES[name];
  if (!e) throw AppError.notFound();
  return e;
}

const clean = (obj) => Object.fromEntries(Object.entries(obj).filter(([, val]) => val !== null));

function present(e, row, user) {
  const data = row.get({ plain: true });
  if (e.decorate) e.decorate(data);
  for (const [field, perm] of Object.entries(e.hidden || {})) {
    if (!user.permissions.includes(perm)) delete data[field];
  }
  return data;
}

async function nextCode(e, data, t) {
  const prefix = typeof e.codePrefix === 'function' ? e.codePrefix(data) : e.codePrefix;
  const rows = await e.model.findAll({ where: { code: { [Op.like]: `${prefix}%` } }, attributes: ['code'], transaction: t, lock: t.LOCK.UPDATE });
  const max = rows.reduce((acc, r) => Math.max(acc, Number(r.code.slice(prefix.length)) || 0), 0);
  return `${prefix}${String(max + 1).padStart(3, '0')}`;
}

async function list(name, query, user, { limit, offset }) {
  const e = entity(name);
  const where = {};
  if (query.active !== 'all') where.is_active = query.active === 'false' ? false : true;
  for (const [field, allowed] of Object.entries(e.filters || {})) {
    if (query[field] !== undefined) where[field] = v.oneOf(query[field], field, allowed);
  }
  for (const field of e.idFilters || []) {
    if (query[field] === 'none') where[field] = null;
    else if (query[field] !== undefined && query[field] !== '') where[field] = v.id(query[field], field);
  }
  if (query.q) {
    const q = v.str(query.q, 'q', { max: 60 });
    where[Op.or] = e.search.map((f) => ({ [f]: { [Op.like]: `%${q}%` } }));
  }
  const result = await e.model.findAndCountAll({ where, limit, offset, order: e.order || [[e.search[0], 'ASC']], include: e.include ? e.include(m) : undefined, distinct: true });
  const rows = result.rows.map((r) => present(e, r, user));
  if (e.annotate) await e.annotate(rows);
  return { rows, count: result.count };
}

async function get(name, id, user) {
  const e = entity(name);
  const row = await e.model.findByPk(v.id(id, 'id'), { include: e.include ? e.include(m) : undefined });
  if (!row) throw AppError.notFound();
  const data = present(e, row, user);
  if (e.annotate) await e.annotate([data]);
  return data;
}

// One new row inside the caller's transaction (also used by the customer import)
async function createIn(t, name, body, ctx) {
  const e = entity(name);
  const data = clean(e.fields(body || {}, false));
  if (e.check) await e.check(data, t, null);
  // Codes belong to the system: always the next number, never typed (C001, C002 ... A001 ... E001)
  if (e.codePrefix) data.code = await nextCode(e, data, t);
  const row = await e.model.create(data, { transaction: t });
  await audit.log(ctx, { action: 'CREATE', table: e.model.tableName, recordId: row.id, after: row }, t);
  if (e.afterCreate) await e.afterCreate(row, body || {}, t, ctx);
  return row;
}

async function create(name, body, ctx) {
  const row = await sequelize.transaction((t) => createIn(t, name, body, ctx));
  return get(name, row.id, ctx.user);
}

async function update(name, id, body, ctx) {
  const e = entity(name);
  body = body || {};
  // Only the fields sent change. null clears an optional field; required columns ignore an empty value.
  const attrs = e.model.rawAttributes;
  const data = Object.fromEntries(Object.entries(e.fields(body, true))
    .filter(([k, val]) => k in body && !(e.fixed || []).includes(k) && !(val === null && attrs[k] && attrs[k].allowNull === false)));
  if (!Object.keys(data).length) throw AppError.badRequest('Nothing to update');
  await sequelize.transaction(async (t) => {
    const row = await e.model.findByPk(v.id(id, 'id'), { transaction: t, lock: t.LOCK.UPDATE });
    if (!row) throw AppError.notFound();
    if (e.beforeUpdate) await e.beforeUpdate(row, data, t);
    if (e.check) await e.check(data, t, row);
    const before = row.get({ plain: true });
    await row.update(data, { transaction: t });
    await audit.log(ctx, { action: 'UPDATE', table: e.model.tableName, recordId: row.id, before, after: row }, t);
  });
  return get(name, id, ctx.user);
}

module.exports = { ENTITIES, entity, list, get, create, createIn, update };
