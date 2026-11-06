const saleService = require('../services/saleService');
const bonusService = require('../services/bonusService');
const paymentService = require('../services/paymentService');
const { paging, pageResult, ctxOf } = require('../utils/paging');

module.exports = {
  async listSales(req, res) {
    const p = paging(req.query);
    res.json(pageResult(await saleService.list(req.query, req.user, p), p));
  },
  async getSale(req, res) {
    res.json(await saleService.get(req.params.id, req.user));
  },
  async quoteSale(req, res) {
    res.json(await saleService.quote(req.body, req.user));
  },
  async createSale(req, res) {
    res.status(201).json(await saleService.create(req.body || {}, ctxOf(req)));
  },
  async createOpening(req, res) {
    res.status(201).json(await saleService.createOpening(req.body, ctxOf(req)));
  },
  async voidSale(req, res) {
    res.json(await saleService.voidSale(req.params.id, req.body, ctxOf(req)));
  },

  async listBonus(req, res) {
    res.json({ data: await bonusService.list(req.query) });
  },
  async generateBonus(req, res) {
    res.json(await bonusService.generate(req.body || {}, ctxOf(req)));
  },
  async setBonus(req, res) {
    res.json(await bonusService.setManual(req.body || {}, ctxOf(req)));
  },

  async listPayments(req, res) {
    const p = paging(req.query);
    res.json(pageResult(await paymentService.list(req.query, req.user, p), p));
  },
  async getPayment(req, res) {
    res.json(await paymentService.get(req.params.id, req.user));
  },
  async createPayment(req, res) {
    res.status(201).json(await paymentService.create(req.body, ctxOf(req)));
  },
  async voidPayment(req, res) {
    res.json(await paymentService.voidPayment(req.params.id, req.body, ctxOf(req)));
  },
};
