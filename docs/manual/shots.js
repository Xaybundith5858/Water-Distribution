// Screenshots for the manual, taken from the sample stack (see sample-data.js).
// Usage: node docs/manual/shots.js <playwright-module> <chromium-exe> http://localhost:3221 [only-these,names]
// Writes docs/manual/img/*.jpg. Logs in with the test admin from backend/.env.test (never printed).
const path = require('path');
const fs = require('fs');
const root = path.resolve(__dirname, '..', '..');
require(path.join(root, 'backend', 'node_modules', 'dotenv')).config({ path: path.join(root, 'backend', '.env.test'), quiet: true });
const { chromium } = require(process.argv[2] || 'playwright');
const EXE = process.argv[3];
const BASE = process.argv[4] || 'http://localhost:3221';
const ONLY = process.argv[5] ? process.argv[5].split(',') : null;
const IMG = path.join(__dirname, 'img');
const USER = process.env.ADMIN_USERNAME;
const PASS = process.env.ADMIN_PASSWORD;

let token;
const api = async (url) => (await fetch(BASE + '/api' + url, { headers: { Authorization: 'Bearer ' + token } })).json();

async function login(page, user = USER) {
  await page.goto(BASE + '/login');
  await page.locator('input').first().fill(user);
  await page.locator('input[type=password]').fill(PASS);
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => !location.pathname.startsWith('/login'), null, { timeout: 20000 });
  await settle(page);
}
async function go(page, url) {
  await page.goto(BASE + url);
  await page.waitForLoadState('networkidle');
  await page.waitForTimeout(700);
}
const settle = (page, ms = 600) => page.waitForLoadState('networkidle').then(() => page.waitForTimeout(ms));
const clickText = async (page, text, opts = {}) => {
  await page.getByText(text, { exact: opts.exact ?? true }).filter({ visible: true }).first().click();
  await settle(page);
};
const tab = (page, text) => page.getByRole('tab', { name: text }).first().click().then(() => settle(page));
const button = (page, text) => page.getByRole('button', { name: text }).filter({ visible: true }).first().click().then(() => settle(page));
const dialog = (page) => page.locator('.v-overlay--active .v-card').last();
async function closeDialogs(page) {
  for (let i = 0; i < 4 && await page.locator('.v-overlay--active .v-card').count(); i += 1) {
    const d = dialog(page);
    const x = d.locator('button:has(.mdi-close)').first();
    const cancel = d.getByRole('button', { name: 'ຍົກເລີກ', exact: true }).last();
    if (await x.count()) await x.click({ timeout: 3000 }).catch(() => {});
    else if (await cancel.count()) await cancel.click({ timeout: 3000 }).catch(() => {});
    else await page.keyboard.press('Escape');
    await page.waitForTimeout(500);
  }
}
// Pick an option in a Vuetify select/autocomplete found by its label
async function choose(page, label, option, scope) {
  const s = scope || page;
  const field = s.locator('.v-field').filter({ has: page.locator('label', { hasText: label }) }).first();
  await field.click();
  const input = field.locator('input').first();
  if (await input.isEditable().catch(() => false)) await input.fill(option);
  await page.waitForTimeout(500);
  await page.locator('.v-overlay--active .v-list-item').filter({ hasText: option }).first().click();
  await settle(page, 400);
}
async function fill(page, label, value, scope) {
  const s = scope || page;
  const input = s.locator('.v-field').filter({ has: page.locator('label', { hasText: label }) }).first().locator('input, textarea').first();
  await input.fill(String(value));
  await settle(page, 400);
}
async function shot(target, name, opts = {}) {
  const file = path.join(IMG, name + '.jpg');
  await target.screenshot({ path: file, type: 'jpeg', quality: 82, ...opts });
  console.log('ok', name);
}

const SHOTS = [];
const def = (name, fn) => SHOTS.push({ name, fn });

def('01-login', async ({ fresh }) => {
  const p = await fresh();
  await p.goto(BASE + '/login');
  await settle(p);
  await shot(p, '01-login');
});
def('02-dashboard', async ({ page }) => { await go(page, '/'); await shot(page, '02-dashboard', { fullPage: true }); });

def('03-sales', async ({ page, ids }) => {
  await go(page, '/sales');
  await shot(page, '03-sales-list');
  // Agent bill: bonus tanks and stored tanks
  await button(page, 'ບັນທຶກການຂາຍ');
  const d = dialog(page);
  await choose(page, 'ລູກຄ້າ', 'ອ້າຍກອງ', d);
  await fill(page, 'ຈຳນວນ', 100, d);
  await page.waitForTimeout(1200);
  await shot(d, '03-sales-form');
  await closeDialogs(page);
  // Retail bill: tank swap and pay full / part (taller window so the payment part shows)
  await page.setViewportSize({ width: 1366, height: 1250 });
  await button(page, 'ບັນທຶກການຂາຍ');
  const d2 = dialog(page);
  await choose(page, 'ລູກຄ້າ', 'ຫໍພັກ ສີລາ', d2);
  await choose(page, 'ສິນຄ້າ', 'ນ້ຳດື່ມ', d2).catch(() => {});
  await fill(page, 'ຈຳນວນ', 6, d2);
  await page.waitForTimeout(1200);
  const pay = d2.getByText('ຮັບເງິນທັນທີ').first();
  if (await pay.count()) { await pay.click(); await page.waitForTimeout(500); }
  await shot(d2, '03-sales-form-retail');
  await closeDialogs(page);
  await page.setViewportSize({ width: 1366, height: 860 });
  // Bill detail and slip
  await go(page, `/sales?id=${ids.agentSale}`);
  await page.locator('tbody tr').first().click();
  await settle(page);
  await shot(dialog(page), '03-sales-detail');
  await closeDialogs(page);
  await go(page, `/print/sale/${ids.agentSale}?preview=1`);
  await shot(page.locator('body > *').first(), '03-print-slip');
  // Bonus tab
  await go(page, '/sales');
  await tab(page, 'ຕຸກແຖມ');
  await shot(page, '03-sales-bonus');
  // Opening debt
  await go(page, '/sales');
  await button(page, 'ໜີ້ຍົກມາ');
  await shot(dialog(page), '03-sales-opening');
  await closeDialogs(page);
});

def('04-delivery', async ({ page, ids, mobile }) => {
  await go(page, '/delivery');
  await shot(page, '04-delivery-list');
  await button(page, 'ເປີດຖ້ຽວສົ່ງ');
  const d = dialog(page);
  await page.waitForTimeout(800);
  // pick the district and two villages if the form asks for them
  await choose(page, 'ເມືອງ', 'ໄຊທານີ', d).catch(() => {});
  for (const v of ['ໂພນທອງ', 'ຄຳຮຸ່ງ']) await d.getByText(v, { exact: false }).first().click().catch(() => {});
  await page.waitForTimeout(800);
  await shot(d, '04-delivery-newrun');
  await closeDialogs(page);
  await go(page, `/delivery/${ids.openRun}`);
  await shot(page, '04-delivery-run', { fullPage: true });
  const m = await mobile();
  await m.setViewportSize({ width: 390, height: 1150 });
  await go(m, `/delivery/${ids.openRun}`);
  await shot(m, '04-delivery-run-mobile');
  await m.getByRole('button', { name: 'ສົ່ງແລ້ວ' }).first().click();
  await settle(m, 900);
  await shot(m, '04-delivery-deliver-mobile');
});

def('05-payments', async ({ page }) => {
  await go(page, '/payments');
  await shot(page, '05-payments-list');
  await button(page, 'ຮັບເງິນ');
  const d = dialog(page);
  await choose(page, 'ລູກຄ້າ', 'ອ້າຍລັດ', d);
  await page.waitForTimeout(800);
  await shot(d, '05-payments-form');
  await closeDialogs(page);
});

def('06-customers', async ({ page }) => {
  await go(page, '/customers');
  await shot(page, '06-customers');
  await button(page, 'ເພີ່ມລູກຄ້າ');
  await shot(dialog(page), '06-customers-form');
  await closeDialogs(page);
  const row = page.locator('tbody tr').filter({ hasText: 'ຫໍພັກ ສີລາ' }).first();
  await row.getByRole('button', { name: /ລາຄາ/ }).first().click().catch(async () => { await row.locator('button').nth(0).click(); });
  await settle(page);
  await shot(dialog(page), '06-customers-prices');
  await closeDialogs(page);
  await row.getByRole('button', { name: /ຕຸກ/ }).first().click().catch(async () => { await row.locator('button').nth(1).click(); });
  await settle(page);
  await shot(dialog(page), '06-customers-tanks');
  await closeDialogs(page);
  await button(page, 'ນຳເຂົ້າ Excel');
  await shot(dialog(page), '06-customers-import');
  await closeDialogs(page);
});

def('07-production', async ({ page }) => {
  await go(page, '/production');
  await shot(page, '07-production');
  await button(page, 'ບັນທຶກການລ້າງ');
  const d = dialog(page);
  await page.waitForTimeout(800);
  await d.getByText('ນັບລວມ', { exact: true }).first().click();
  await page.waitForTimeout(500);
  for (const w of ['ນ້ອຍ', 'ແກ້ວ', 'ຄຳ']) await choose(page, 'ຄົນລ້າງ', w, d).catch(() => {});
  await page.keyboard.press('Escape').catch(() => {});
  await page.waitForTimeout(300);
  await d.locator('input').filter({ hasNot: page.locator('[readonly]') }).nth(0).evaluate(() => 0).catch(() => {});
  const qtyInputs = d.locator('.v-field').filter({ has: page.locator('label', { hasText: 'ຕຸກທີ່ລ້າງ' }) }).locator('input');
  if (await qtyInputs.count() > 1) { await qtyInputs.nth(1).fill('30'); }
  await page.waitForTimeout(800);
  await shot(d, '07-production-form');
  await closeDialogs(page);
  await tab(page, 'ຮັບຕຸກສາຂາ');
  await shot(page, '07-production-intakes');
  await tab(page, 'ຕຸກລ້າງທຽບຕຸກອອກ');
  await shot(page, '07-production-reconcile');
});

def('08-stock', async ({ page }) => {
  await go(page, '/stock');
  await shot(page, '08-stock');
  await button(page, 'ນັບຕຸກເຕັມ');
  await shot(dialog(page), '08-stock-count-full');
  await closeDialogs(page);
  await tab(page, 'ຊື້ເຂົ້າ');
  await shot(page, '08-stock-purchases');
});

def('09-expenses', async ({ page }) => {
  await go(page, '/expenses');
  await shot(page, '09-expenses');
  await button(page, 'ບັນທຶກລາຍຈ່າຍ');
  await shot(dialog(page), '09-expenses-form');
  // the form shows which fields are missing when saved empty
  await dialog(page).getByRole('button', { name: 'ບັນທຶກ' }).last().click();
  await page.waitForTimeout(700);
  await shot(dialog(page), '15-form-check');
  await closeDialogs(page);
});

def('10-money', async ({ page }) => { await go(page, '/money'); await shot(page, '10-money'); });

def('11-payroll', async ({ page }) => {
  await go(page, '/payroll');
  await shot(page, '11-payroll-wash');
  await page.getByRole('button', { name: 'ຈ່າຍ' }).first().click();
  await settle(page);
  await shot(dialog(page), '11-payroll-wash-pay');
  await closeDialogs(page);
  await tab(page, 'ເງິນເດືອນ');
  await shot(page, '11-payroll');
});

def('12-reports', async ({ page, ids }) => {
  await go(page, '/reports');
  await shot(page, '12-reports-sales', { fullPage: true });
  await tab(page, 'ລູກໜີ້');
  await shot(page, '12-reports-receivables');
  await tab(page, 'ໃບແຈ້ງໜີ້ສາຂາ');
  await choose(page, 'ສາຂາ', 'ອ້າຍລັດ').catch(() => choose(page, 'ລູກຄ້າ', 'ອ້າຍລັດ')).catch(() => {});
  await settle(page, 900);
  await shot(page, '12-reports-statement');
  await tab(page, 'ກຳໄລ');
  await shot(page, '12-reports-profit', { fullPage: true });
  await tab(page, 'ຕຸກໂຮງງານ');
  await shot(page, '12-reports-tanks');
});

def('13-settings', async ({ page }) => {
  await go(page, '/settings');
  const tabs = ['ຂໍ້ມູນຮ້ານ', 'ພະນັກງານ', 'ບັນຊີເງິນ', 'ສິນຄ້າ', 'ລົດ', 'ລາຍການເລືອກ', 'ສະຖານທີ່', 'ຜູ້ໃຊ້ລະບົບ', 'ສິດຂອງບົດບາດ'];
  for (const [i, t] of tabs.entries()) {
    await tab(page, t).catch(() => clickText(page, t));
    await shot(page, `13-settings-${String(i).padStart(2, '0')}`);
  }
  await tab(page, 'ພະນັກງານ').catch(() => clickText(page, 'ພະນັກງານ'));
  await page.locator('tbody tr').filter({ hasText: 'ປ໋ອບ' }).first().click();
  await settle(page);
  await shot(dialog(page), '13-settings-employee-form');
  await closeDialogs(page);
});

def('14-staff', async ({ fresh }) => {
  const p = await fresh();
  await login(p, 'bob');
  await go(p, '/sales');
  await shot(p, '14-staff-view');
});

(async () => {
  fs.mkdirSync(IMG, { recursive: true });
  token = (await (await fetch(BASE + '/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: USER, password: PASS }) })).json()).token;
  const runs = (await api('/delivery/runs?limit=50')).data;
  const sales = (await api('/sales?channel=AGENT&limit=5')).data;
  const ids = { openRun: runs.find((r) => r.status === 'OPEN')?.id, agentSale: sales[0]?.id };

  const browser = await chromium.launch(EXE ? { executablePath: EXE } : {});
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 860 }, deviceScaleFactor: 1.5 });
  const page = await ctx.newPage();
  await login(page);
  const fresh = async () => (await browser.newContext({ viewport: { width: 1366, height: 860 }, deviceScaleFactor: 1.5 })).newPage();
  const mobile = async () => {
    const c = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
    const p = await c.newPage();
    await login(p);
    return p;
  };
  const failed = [];
  for (const s of SHOTS) {
    if (ONLY && !ONLY.includes(s.name)) continue;
    try { await s.fn({ page, ids, fresh, mobile }); } catch (e) { failed.push(s.name); console.log('FAIL', s.name, e.message.split('\n')[0]); await closeDialogs(page); }
  }
  await browser.close();
  if (failed.length) { console.log('failed:', failed.join(', ')); process.exit(1); }
})();
