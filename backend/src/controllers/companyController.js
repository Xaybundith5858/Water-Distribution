const companyService = require('../services/companyService');
const { ctxOf } = require('../utils/paging');

const get = async (req, res) => res.json(await companyService.get());
const update = async (req, res) => res.json(await companyService.update(req.body || {}, ctxOf(req)));

module.exports = { get, update };
