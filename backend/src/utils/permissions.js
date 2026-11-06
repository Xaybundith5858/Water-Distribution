// Permission codes live in code; roles get them through role_permissions.
// records.viewAll: see sales and payments recorded by others (without it, only your own).
// sales.discount: give a discount or free gift tanks on a bill (both lower the set price).
// ADMIN always has every permission. users.manage stays ADMIN-only to block self-promotion.

const PERMISSIONS = [
  'dashboard.view',
  'records.viewAll',
  'sales.view', 'sales.create', 'sales.discount', 'sales.void',
  'payments.view', 'payments.create', 'payments.void',
  'customers.view', 'customers.manage',
  'products.manage',
  'production.view', 'production.manage',
  'stock.view', 'stock.manage',
  'purchases.manage',
  'expenses.view', 'expenses.manage',
  'money.view', 'money.manage',
  'payroll.manage',
  'debts.manage',
  'reports.view', 'reports.profit',
  'settings.manage',
];

const ADMIN_ONLY = ['users.manage'];

// Defaults seeded on first install; the owner changes them on screen later
const DEFAULT_GRANTS = {
  OWNER: PERMISSIONS,
  OFFICE: PERMISSIONS.filter((p) => !['reports.profit', 'settings.manage', 'payroll.manage', 'debts.manage'].includes(p)),
  STAFF: ['dashboard.view', 'sales.view', 'sales.create', 'payments.view', 'customers.view', 'production.view', 'production.manage', 'stock.view'],
};

module.exports = { PERMISSIONS, ADMIN_ONLY, DEFAULT_GRANTS };
