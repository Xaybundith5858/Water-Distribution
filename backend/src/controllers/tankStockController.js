const tankStock = require('../services/tankStockService');
const { paging, pageResult, ctxOf } = require('../utils/paging');

async function listIntakes(req, res) {
  const p = paging(req.query);
  res.json(pageResult(await tankStock.listIntakes(req.query, p), p));
}
const createIntake = async (req, res) => res.status(201).json(await tankStock.createIntake(req.body, ctxOf(req)));
const voidIntake = async (req, res) => res.json(await tankStock.voidIntake(req.params.id, req.body, ctxOf(req)));
const summary = async (req, res) => res.json(await tankStock.summary(req.query));
const count = async (req, res) => res.status(201).json(await tankStock.count(req.body, ctxOf(req)));

module.exports = { listIntakes, createIntake, voidIntake, summary, count };
