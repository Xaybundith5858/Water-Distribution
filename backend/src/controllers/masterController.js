const masterService = require('../services/masterService');
const priceService = require('../services/priceService');
const tankService = require('../services/tankService');
const customerImportService = require('../services/customerImportService');
const AppError = require('../utils/AppError');
const { paging, pageResult, ctxOf } = require('../utils/paging');

// Permission depends on the entity in the URL, so it is checked here rather than in the router
function guard(req, kind) {
  const e = masterService.entity(req.params.entity);
  const needed = kind === 'write' ? e.write : e.read;
  if (needed && !req.user.permissions.includes(needed)) throw AppError.forbidden();
}

async function list(req, res) {
  guard(req, 'read');
  const p = paging(req.query);
  res.json(pageResult(await masterService.list(req.params.entity, req.query, req.user, p), p));
}

async function get(req, res) {
  guard(req, 'read');
  res.json(await masterService.get(req.params.entity, req.params.id, req.user));
}

async function create(req, res) {
  guard(req, 'write');
  res.status(201).json(await masterService.create(req.params.entity, req.body, ctxOf(req)));
}

async function update(req, res) {
  guard(req, 'write');
  res.json(await masterService.update(req.params.entity, req.params.id, req.body, ctxOf(req)));
}

async function listPrices(req, res) {
  res.json({ data: await priceService.listForCustomer(req.params.id) });
}

async function setPrice(req, res) {
  res.status(201).json(await priceService.setPrice(req.params.id, req.body || {}, ctxOf(req)));
}

async function tanks(req, res) {
  res.json(await tankService.get(req.params.id));
}

async function returnTanks(req, res) {
  res.json(await tankService.returnTanks(req.params.id, req.body, ctxOf(req)));
}

async function adjustTanks(req, res) {
  res.json(await tankService.adjust(req.params.id, req.body, ctxOf(req)));
}

async function importCustomers(req, res) {
  const out = await customerImportService.run(req.body, ctxOf(req));
  res.status(out.dry_run ? 200 : 201).json(out);
}

async function importBatches(req, res) {
  res.json({ data: await customerImportService.batches() });
}

async function undoImport(req, res) {
  res.json({ data: await customerImportService.undo(req.params.id, req.body, ctxOf(req)) });
}

async function duplicates(req, res) {
  res.json({ data: await customerImportService.duplicates() });
}

module.exports = { list, get, create, update, listPrices, setPrice, tanks, returnTanks, adjustTanks, importCustomers, importBatches, undoImport, duplicates };
