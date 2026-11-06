const payrollService = require('../services/payrollService');
const { paging, pageResult, ctxOf } = require('../utils/paging');

module.exports = {
  async month(req, res) {
    res.json(await payrollService.month(req.query));
  },
  async pay(req, res) {
    res.status(201).json(await payrollService.pay(req.body, ctxOf(req)));
  },
  async get(req, res) {
    res.json(await payrollService.get(req.params.id));
  },
  async voidPayroll(req, res) {
    res.json(await payrollService.voidPayroll(req.params.id, req.body, ctxOf(req)));
  },
  async listAdvances(req, res) {
    const p = paging(req.query);
    res.json(pageResult(await payrollService.listAdvances(req.query, p), p));
  },
  async createAdvance(req, res) {
    res.status(201).json(await payrollService.createAdvance(req.body, ctxOf(req)));
  },
  async voidAdvance(req, res) {
    res.json(await payrollService.voidAdvance(req.params.id, req.body, ctxOf(req)));
  },
};
