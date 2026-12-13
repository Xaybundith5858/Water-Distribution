const delivery = require('../services/deliveryService');
const { paging, pageResult, ctxOf } = require('../utils/paging');

module.exports = {
  async routeOptions(req, res) {
    res.json(await delivery.routeOptions());
  },
  async routeCustomers(req, res) {
    res.json(await delivery.routeCustomers(req.query));
  },
  async carryover(req, res) {
    res.json(await delivery.carryover());
  },
  async listRuns(req, res) {
    const p = paging(req.query);
    res.json(pageResult(await delivery.listRuns(req.query, p), p));
  },
  async getRun(req, res) {
    res.json(await delivery.getRun(req.params.id));
  },
  async createRun(req, res) {
    res.status(201).json(await delivery.createRun(req.body, ctxOf(req)));
  },
  async addStop(req, res) {
    res.status(201).json(await delivery.addStop(req.params.id, req.body, ctxOf(req)));
  },
  async moveStop(req, res) {
    res.json(await delivery.moveStop(req.params.id, req.params.stopId, req.body));
  },
  async deliver(req, res) {
    res.json(await delivery.deliver(req.params.id, req.params.stopId, req.body, ctxOf(req)));
  },
  async skip(req, res) {
    res.json(await delivery.skip(req.params.id, req.params.stopId, req.body, ctxOf(req)));
  },
  async pin(req, res) {
    res.json(await delivery.pinStop(req.params.id, req.params.stopId, req.body, ctxOf(req)));
  },
  async reopen(req, res) {
    res.json(await delivery.reopen(req.params.id, req.params.stopId, ctxOf(req)));
  },
  async closeRun(req, res) {
    res.json(await delivery.closeRun(req.params.id, req.body, ctxOf(req)));
  },
  async voidRun(req, res) {
    res.json(await delivery.voidRun(req.params.id, req.body, ctxOf(req)));
  },
};
