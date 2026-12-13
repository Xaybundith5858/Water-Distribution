// Permission codes live in code; roles get them through role_permissions.
// records.viewAll: see sales and payments recorded by others (without it, only your own).
// sales.discount: give a discount or free gift tanks on a bill (both lower the set price).
// money.adjust: set an account's opening balance or change a balance by hand (owner 2026-12-13: not OFFICE).
// delivery.manage: plan delivery runs and record each stop (a delivered stop is a sale).
// ADMIN always has every permission. users.manage stays ADMIN-only to block self-promotion.

const PERMISSIONS = [
  'dashboard.view',
  'records.viewAll',
  'sales.view', 'sales.create', 'sales.discount', 'sales.void',
  'payments.view', 'payments.create', 'payments.void',
  'delivery.view', 'delivery.manage',
  'customers.view', 'customers.manage',
  'products.manage',
  'production.view', 'production.manage',
  'stock.view', 'stock.manage',
  'purchases.manage',
  'expenses.view', 'expenses.manage',
  'money.view', 'money.manage', 'money.adjust',
  'payroll.manage',
  'debts.manage',
  'reports.view', 'reports.profit',
  'settings.manage',
];

const ADMIN_ONLY = ['users.manage'];

// Granting an action also grants what it needs to be usable (you cannot void a bill you cannot see)
const IMPLIES = {
  'sales.create': ['sales.view'],
  'sales.discount': ['sales.create'],
  'sales.void': ['sales.view'],
  'payments.create': ['payments.view'],
  'payments.void': ['payments.view'],
  'delivery.manage': ['delivery.view', 'sales.create'],
  'customers.manage': ['customers.view'],
  'production.manage': ['production.view'],
  'stock.manage': ['stock.view'],
  'expenses.manage': ['expenses.view'],
  'money.manage': ['money.view'],
  'money.adjust': ['money.manage'],
  'reports.profit': ['reports.view'],
};

// The set plus everything it implies, in PERMISSIONS order
function withImplied(codes) {
  const out = new Set();
  const add = (c) => {
    if (out.has(c)) return;
    out.add(c);
    (IMPLIES[c] || []).forEach(add);
  };
  codes.forEach(add);
  return PERMISSIONS.filter((p) => out.has(p));
}

// Defaults seeded on first install; ADMIN changes them in Settings > Role permissions
const DEFAULT_GRANTS = {
  OWNER: PERMISSIONS,
  OFFICE: PERMISSIONS.filter((p) => !['reports.profit', 'settings.manage', 'payroll.manage', 'debts.manage', 'money.adjust'].includes(p)),
  STAFF: ['dashboard.view', 'sales.view', 'sales.create', 'delivery.view', 'delivery.manage', 'payments.view', 'customers.view', 'production.view', 'production.manage', 'stock.view'],
};

module.exports = { PERMISSIONS, ADMIN_ONLY, IMPLIES, withImplied, DEFAULT_GRANTS };
