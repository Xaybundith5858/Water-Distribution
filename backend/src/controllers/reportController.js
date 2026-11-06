const reportService = require('../services/reportService');

module.exports = {
  async dashboard(req, res) {
    res.json(await reportService.dashboard(req.query, req.user));
  },
  async salesSummary(req, res) {
    res.json(await reportService.salesSummary(req.query));
  },
  async receivables(req, res) {
    res.json(await reportService.receivables());
  },
  async agentStatement(req, res) {
    res.json(await reportService.agentStatement(req.query));
  },
  async profit(req, res) {
    res.json(await reportService.profit(req.query));
  },
  async tanks(req, res) {
    res.json(await reportService.tanks(req.query));
  },
  async company(req, res) {
    res.json(await reportService.company());
  },
};
