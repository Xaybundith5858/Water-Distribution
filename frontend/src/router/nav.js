// One list drives both the sidebar and the routes; permission codes match backend/src/utils/permissions.js
export const NAV_GROUPS = [
  { key: 'groupDaily', items: ['dashboard', 'sales', 'delivery', 'payments', 'customers', 'production', 'stock'] },
  { key: 'groupFinance', items: ['expenses', 'money', 'payroll', 'debts', 'reports'] },
  { key: 'groupAdmin', items: ['settings'] },
];

export const NAV_ITEMS = [
  { name: 'dashboard', path: '/', icon: 'mdi-view-dashboard-outline', permission: 'dashboard.view' },
  { name: 'sales', path: '/sales', icon: 'mdi-truck-delivery-outline', permission: 'sales.view' },
  { name: 'delivery', path: '/delivery', icon: 'mdi-map-marker-path', permission: 'delivery.view' },
  { name: 'payments', path: '/payments', icon: 'mdi-cash-check', permission: 'payments.view' },
  { name: 'customers', path: '/customers', icon: 'mdi-account-group-outline', permission: 'customers.view' },
  { name: 'production', path: '/production', icon: 'mdi-water-sync', permission: 'production.view' },
  { name: 'stock', path: '/stock', icon: 'mdi-package-variant-closed', permission: 'stock.view' },
  { name: 'expenses', path: '/expenses', icon: 'mdi-receipt-text-outline', permission: 'expenses.view' },
  { name: 'money', path: '/money', icon: 'mdi-wallet-outline', permission: 'money.view' },
  { name: 'payroll', path: '/payroll', icon: 'mdi-account-cash-outline', permission: 'payroll.manage' },
  { name: 'debts', path: '/debts', icon: 'mdi-scale-balance', permission: 'debts.manage' },
  { name: 'reports', path: '/reports', icon: 'mdi-chart-box-outline', permission: 'reports.view' },
  { name: 'settings', path: '/settings', icon: 'mdi-cog-outline', permission: 'settings.manage' },
].map((n) => ({ ...n, titleKey: `nav.${n.name}` }));
