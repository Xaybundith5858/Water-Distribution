const productionService = require('../services/productionService');
const moneyService = require('../services/moneyService');
const { paging, pageResult, ctxOf } = require('../utils/paging');

const listOf = (fn) => async (req, res) => {
  const p = paging(req.query);
  res.json(pageResult(await fn(req.query, p), p));
};

module.exports = {
  listBatches: listOf(productionService.list),
  async getBatch(req, res) {
    res.json(await productionService.get(req.params.id));
  },
  async createBatch(req, res) {
    res.status(201).json(await productionService.create(req.body, ctxOf(req)));
  },
  async voidBatch(req, res) {
    res.json(await productionService.voidBatch(req.params.id, req.body, ctxOf(req)));
  },
  async reconcile(req, res) {
    res.json(await productionService.reconcile(req.query));
  },
  async wages(req, res) {
    res.json(await productionService.wagesForPeriod(req.query));
  },

  async moneySummary(req, res) {
    res.json(await moneyService.summary());
  },
  async movements(req, res) {
    const p = paging(req.query);
    res.json(pageResult(await moneyService.listMovements(req.params.id, req.query, p), p));
  },
  async adjust(req, res) {
    res.status(201).json(await moneyService.adjust(req.body, ctxOf(req)));
  },
  listTransfers: listOf(moneyService.listTransfers),
  async createTransfer(req, res) {
    res.status(201).json(await moneyService.createTransfer(req.body, ctxOf(req)));
  },
  async voidTransfer(req, res) {
    res.json(await moneyService.voidTransfer(req.params.id, req.body, ctxOf(req)));
  },
  listCashCounts: listOf(moneyService.listCashCounts),
  async createCashCount(req, res) {
    res.status(201).json(await moneyService.createCashCount(req.body, ctxOf(req)));
  },

  listExpenses: listOf(moneyService.listExpenses),
  async getExpense(req, res) {
    res.json(await moneyService.getExpense(req.params.id));
  },
  async createExpense(req, res) {
    res.status(201).json(await moneyService.createExpense(req.body, ctxOf(req)));
  },
  async voidExpense(req, res) {
    res.json(await moneyService.voidExpense(req.params.id, req.body, ctxOf(req)));
  },
};
