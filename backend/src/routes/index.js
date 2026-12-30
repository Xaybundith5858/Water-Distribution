const { Router } = require('express');
const { sequelize } = require('../models');
const { authenticate, requirePermission: can } = require('../middlewares/auth');
const authController = require('../controllers/authController');
const master = require('../controllers/masterController');
const sales = require('../controllers/salesController');
const ops = require('../controllers/operationsController');
const reports = require('../controllers/reportController');
const users = require('../controllers/userController');
const company = require('../controllers/companyController');
const stock = require('../controllers/stockController');
const delivery = require('../controllers/deliveryController');
const payroll = require('../controllers/payrollController');
const splits = require('../controllers/profitSplitController');
const tankStock = require('../controllers/tankStockController');

const router = Router();

router.get('/health', async (req, res) => {
  await sequelize.query('SELECT 1');
  res.json({ ok: true });
});

router.post('/auth/login', authController.login);
router.get('/auth/me', authenticate, authController.me);

router.use(authenticate);

// Sales and the agents' monthly free tanks
router.get('/sales', can('sales.view'), sales.listSales);
router.post('/sales/quote', can('sales.create'), sales.quoteSale);
router.post('/sales', can('sales.create'), sales.createSale);
// Debt from before the system (ໜີ້ຍົກມາ): owner/admin only
router.post('/sales/opening', can('settings.manage'), sales.createOpening);
router.get('/sales/:id', can('sales.view'), sales.getSale);
router.post('/sales/:id/void', can('sales.void'), sales.voidSale);
router.get('/bonus-periods', can('sales.view'), sales.listBonus);
router.post('/bonus-periods/generate', can('customers.manage'), sales.generateBonus);
router.post('/bonus-periods/manual', can('settings.manage'), sales.setBonus);

router.get('/payments', can('payments.view'), sales.listPayments);
router.post('/payments', can('payments.create'), sales.createPayment);
router.get('/payments/:id', can('payments.view'), sales.getPayment);
router.post('/payments/:id/void', can('payments.void'), sales.voidPayment);

// Delivery queue: runs with stops in order; a delivered stop is a sale
router.get('/delivery/route-options', can('delivery.view'), delivery.routeOptions);
router.get('/delivery/route-customers', can('delivery.view'), delivery.routeCustomers);
router.get('/delivery/carryover', can('delivery.view'), delivery.carryover);
router.get('/delivery/runs', can('delivery.view'), delivery.listRuns);
router.post('/delivery/runs', can('delivery.manage'), delivery.createRun);
router.get('/delivery/runs/:id', can('delivery.view'), delivery.getRun);
router.post('/delivery/runs/:id/stops', can('delivery.manage'), delivery.addStop);
router.post('/delivery/runs/:id/stops/:stopId/move', can('delivery.manage'), delivery.moveStop);
router.post('/delivery/runs/:id/stops/:stopId/deliver', can('delivery.manage'), delivery.deliver);
router.post('/delivery/runs/:id/stops/:stopId/skip', can('delivery.manage'), delivery.skip);
router.post('/delivery/runs/:id/stops/:stopId/reopen', can('delivery.manage'), delivery.reopen);
router.post('/delivery/runs/:id/stops/:stopId/pin', can('delivery.manage'), delivery.pin);
router.post('/delivery/runs/:id/close', can('delivery.manage'), delivery.closeRun);
router.post('/delivery/runs/:id/void', can('delivery.manage'), delivery.voidRun);

// Washing batches and wages
router.get('/production/batches', can('production.view'), ops.listBatches);
router.post('/production/batches', can('production.manage'), ops.createBatch);
router.get('/production/batches/:id', can('production.view'), ops.getBatch);
router.post('/production/batches/:id/void', can('production.manage'), ops.voidBatch);
router.get('/production/reconcile', can('production.view'), ops.reconcile);
// Tanks at the plant: agents' own tanks dropped off / stored, the plant's full tanks ready (count at the stock page)
router.get('/tank-intakes', can('production.view'), tankStock.listIntakes);
router.post('/tank-intakes', can('production.manage'), tankStock.createIntake);
router.post('/tank-intakes/:id/void', can('production.manage'), tankStock.voidIntake);
router.get('/tank-stock', can('dashboard.view'), tankStock.summary);
router.post('/tank-stock/count', can('stock.manage'), tankStock.count);
router.get('/production/wages', can('payroll.manage'), ops.wages);

// Monthly pay (wash wages + salary + extra - advances) and advances
router.get('/payroll', can('payroll.manage'), payroll.month);
router.get('/wash-pay/unpaid', can('payroll.manage'), payroll.washUnpaid);
router.get('/wash-pay', can('payroll.manage'), payroll.washList);
router.post('/wash-pay', can('payroll.manage'), payroll.washPay);
router.get('/wash-pay/:id', can('payroll.manage'), payroll.washGet);
router.post('/wash-pay/:id/void', can('payroll.manage'), payroll.washVoid);
router.post('/payroll/pay', can('payroll.manage'), payroll.pay);
router.get('/payroll/advances', can('payroll.manage'), payroll.listAdvances);
router.post('/payroll/advances', can('payroll.manage'), payroll.createAdvance);
router.post('/payroll/advances/:id/void', can('payroll.manage'), payroll.voidAdvance);
router.get('/payroll/:id', can('payroll.manage'), payroll.get);
router.post('/payroll/:id/void', can('payroll.manage'), payroll.voidPayroll);

// Money per holder
router.get('/money/summary', can('money.view'), ops.moneySummary);
router.get('/money/accounts/:id/movements', can('money.view'), ops.movements);
router.post('/money/adjustments', can('money.adjust'), ops.adjust);
router.get('/money/transfers', can('money.view'), ops.listTransfers);
router.post('/money/transfers', can('money.manage'), ops.createTransfer);
router.post('/money/transfers/:id/void', can('money.manage'), ops.voidTransfer);
router.get('/money/cash-counts', can('money.view'), ops.listCashCounts);
router.post('/money/cash-counts', can('money.manage'), ops.createCashCount);

// Stock on hand, counts and purchases (a purchase also books its expense)
router.get('/stock', can('stock.view'), stock.overview);
router.get('/stock/movements', can('stock.view'), stock.movements);
router.post('/stock/adjustments', can('stock.manage'), stock.adjust);
router.get('/purchases', can('purchases.manage'), stock.listPurchases);
router.post('/purchases', can('purchases.manage'), stock.createPurchase);
router.get('/purchases/:id', can('purchases.manage'), stock.getPurchase);
router.post('/purchases/:id/void', can('purchases.manage'), stock.voidPurchase);

router.get('/expenses', can('expenses.view'), ops.listExpenses);
router.post('/expenses', can('expenses.manage'), ops.createExpense);
router.get('/expenses/:id', can('expenses.view'), ops.getExpense);
router.post('/expenses/:id/void', can('expenses.manage'), ops.voidExpense);

// Dashboard and reports (read-only)
router.get('/company', reports.company);
router.get('/reports/dashboard', can('dashboard.view'), reports.dashboard);
router.get('/reports/sales-summary', can('reports.view'), reports.salesSummary);
router.get('/reports/receivables', can('reports.view'), reports.receivables);
router.get('/reports/agent-statement', can('reports.view'), reports.agentStatement);
router.get('/reports/profit', can('reports.profit'), reports.profit);
// The investors' monthly split: seen with the profit, done by whoever may take money out by hand
router.get('/profit-splits', can('reports.profit'), splits.month);
router.post('/profit-splits', can('money.adjust'), splits.create);
router.post('/profit-splits/:id/void', can('money.adjust'), splits.voidSplit);
router.put('/profit-splits/partners', can('money.adjust'), splits.setPartners);
router.get('/reports/tanks', can('reports.view'), reports.tanks);

// Shop details and plant-wide settings
router.get('/settings/company', can('settings.manage'), company.get);
router.patch('/settings/company', can('settings.manage'), company.update);

// Login accounts: ADMIN only
router.get('/users', can('users.manage'), users.list);
router.get('/roles', can('users.manage'), users.roles);
router.get('/roles/permissions', can('users.manage'), users.permissionMatrix);
router.put('/roles/:id/permissions', can('users.manage'), users.setRolePermissions);
router.post('/users', can('users.manage'), users.create);
router.patch('/users/:id', can('users.manage'), users.update);
router.post('/users/:id/password', can('users.manage'), users.setPassword);

// Customer prices before the generic master routes so /customers/:id/prices is not taken as an entity
router.get('/customers/:id/prices', can('customers.view'), master.listPrices);
router.post('/customers/:id/prices', can('customers.manage'), master.setPrice);
// Customers from a spreadsheet: dry_run checks, then all rows or none
router.post('/customers/import', can('customers.manage'), master.importCustomers);
router.get('/customers/import-batches', can('customers.manage'), master.importBatches);
router.post('/customers/import-batches/:id/undo', can('customers.manage'), master.undoImport);
// Active customers that may be the same person (one phone, or one name in one village)
router.get('/customers/duplicates', can('customers.view'), master.duplicates);
// Plant tanks a customer holds, and the tank deposit
router.get('/customers/:id/tanks', can('customers.view'), master.tanks);
router.post('/customers/:id/tanks/return', can('customers.manage'), master.returnTanks);
router.post('/customers/:id/tanks/adjust', can('customers.manage'), master.adjustTanks);

// Reference data; permission depends on the entity, checked in the controller
router.get('/master/:entity', master.list);
router.post('/master/:entity', master.create);
router.get('/master/:entity/:id', master.get);
router.patch('/master/:entity/:id', master.update);

module.exports = router;
