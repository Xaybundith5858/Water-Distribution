const stockService = require('../services/stockService');
const { paging, pageResult, ctxOf } = require('../utils/paging');

const overview = async (req, res) => res.json(await stockService.overview());
async function movements(req, res) {
  const p = paging(req.query);
  res.json(pageResult(await stockService.movements(req.query, p), p));
}
const adjust = async (req, res) => res.status(201).json(await stockService.adjust(req.body, ctxOf(req)));
async function listPurchases(req, res) {
  const p = paging(req.query);
  res.json(pageResult(await stockService.listPurchases(req.query, p), p));
}
const getPurchase = async (req, res) => res.json(await stockService.getPurchase(req.params.id));
const createPurchase = async (req, res) => res.status(201).json(await stockService.createPurchase(req.body, ctxOf(req)));
const voidPurchase = async (req, res) => res.json(await stockService.voidPurchase(req.params.id, req.body, ctxOf(req)));

module.exports = { overview, movements, adjust, listPurchases, getPurchase, createPurchase, voidPurchase };
