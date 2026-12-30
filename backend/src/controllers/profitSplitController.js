const splits = require('../services/profitSplitService');
const { ctxOf } = require('../utils/paging');

module.exports = {
  async month(req, res) {
    res.json(await splits.month(req.query));
  },
  async setPartners(req, res) {
    res.json(await splits.setPartners(req.body, ctxOf(req)));
  },
  async create(req, res) {
    res.status(201).json(await splits.create(req.body, ctxOf(req)));
  },
  async voidSplit(req, res) {
    res.json(await splits.voidSplit(req.params.id, req.body, ctxOf(req)));
  },
};
