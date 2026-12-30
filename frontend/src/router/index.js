import { createRouter, createWebHistory } from 'vue-router';
import { useAuthStore } from '@/stores/auth';
import { NAV_ITEMS } from './nav';

// Screens built so far; the rest show the placeholder until their phase
const VIEWS = {
  sales: () => import('@/views/SalesView.vue'),
  delivery: () => import('@/views/DeliveryView.vue'),
  payments: () => import('@/views/PaymentsView.vue'),
  customers: () => import('@/views/CustomersView.vue'),
  production: () => import('@/views/ProductionView.vue'),
  stock: () => import('@/views/StockView.vue'),
  expenses: () => import('@/views/ExpensesView.vue'),
  money: () => import('@/views/MoneyView.vue'),
  settings: () => import('@/views/SettingsView.vue'),
  reports: () => import('@/views/ReportsView.vue'),
  payroll: () => import('@/views/PayrollView.vue'),
};

const moduleRoutes = NAV_ITEMS.filter((n) => n.name !== 'dashboard').map((n) => ({
  path: n.path.slice(1),
  name: n.name,
  component: VIEWS[n.name] || (() => import('@/views/PlaceholderView.vue')),
  meta: { permission: n.permission, titleKey: n.titleKey },
}));

const routes = [
  { path: '/login', name: 'login', component: () => import('@/views/LoginView.vue'), meta: { public: true } },
  // 80mm slip, outside the app layout so only the slip prints
  { path: '/print/sale/:id', name: 'print-sale', component: () => import('@/views/PrintSaleView.vue'), meta: { permission: 'sales.view' } },
  {
    path: '/',
    component: () => import('@/layouts/AppLayout.vue'),
    children: [
      { path: '', name: 'dashboard', component: () => import('@/views/HomeView.vue'), meta: { permission: 'dashboard.view', titleKey: 'nav.dashboard' } },
      // the full dashboard while the simple view's home is at /
      { path: 'overview', name: 'overview', component: () => import('@/views/DashboardView.vue'), meta: { permission: 'dashboard.view', titleKey: 'nav.dashboard', navName: 'dashboard' } },
      // one month for the owner, opened from the simple home
      { path: 'month', name: 'month', component: () => import('@/views/MonthView.vue'), meta: { permission: 'reports.profit', titleKey: 'month.title', navName: 'reports' } },
      ...moduleRoutes,
      // One run with its stops; navName keeps the sidebar and breadcrumb on Delivery
      { path: 'delivery/:id', name: 'delivery-run', component: () => import('@/views/DeliveryRunView.vue'), meta: { permission: 'delivery.view', titleKey: 'nav.delivery', navName: 'delivery' } },
      { path: 'forbidden', name: 'forbidden', component: () => import('@/views/ErrorView.vue'), props: { kind: 'forbidden' } },
      { path: ':pathMatch(.*)*', name: 'not-found', component: () => import('@/views/ErrorView.vue'), props: { kind: 'notFound' } },
    ],
  },
];

const router = createRouter({ history: createWebHistory(), routes });

// After the first page shows, fetch the other menu pages' code in the background, so the first click on
// a menu does not wait for its file (that wait looked like the screen blinking)
let prefetched = false;
router.afterEach((to) => {
  if (prefetched || to.meta.public) return;
  prefetched = true;
  const idle = window.requestIdleCallback || ((fn) => setTimeout(fn, 1500));
  idle(() => Object.values(VIEWS).forEach((load) => load().catch(() => {})));
});

router.beforeEach(async (to) => {
  const auth = useAuthStore();
  await auth.restore();
  if (auth.startError) return false; // App.vue shows the error with a retry button
  if (to.meta.public) return auth.isLoggedIn && to.name === 'login' ? { name: 'dashboard' } : true;
  if (!auth.isLoggedIn) return { name: 'login', query: to.fullPath !== '/' ? { redirect: to.fullPath } : {} };
  if (to.meta.permission && !auth.can(to.meta.permission)) return { name: 'forbidden' };
  return true;
});

// A page chunk that fails to load (new deploy, dev re-optimize) gets one full reload; if it fails again the error is shown
router.onError((err, to) => {
  const chunkFailed = /dynamically imported module|Importing a module script failed/i.test(err?.message || '');
  if (!chunkFailed) return showStartError(err);
  let reloaded = null;
  try {
    reloaded = sessionStorage.getItem('chunk-reload');
    sessionStorage.setItem('chunk-reload', to.fullPath);
  } catch {
    /* storage blocked */
  }
  if (reloaded !== to.fullPath) return window.location.assign(to.fullPath);
  return showStartError(err);
});

// The router's own start-up warning leaves the cause out, and with no page yet the screen stayed blank:
// log the cause, and when nothing is shown yet let App.vue show it with a retry button
function showStartError(err) {
  console.error('[router]', err);
  if (!router.currentRoute.value.matched.length) useAuthStore().startError = err;
}

router.afterEach(() => {
  try {
    sessionStorage.removeItem('chunk-reload');
  } catch {
    /* storage blocked */
  }
});

export default router;
