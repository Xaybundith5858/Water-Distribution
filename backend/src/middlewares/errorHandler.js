const AppError = require('../utils/AppError');

function notFound(req, res, next) {
  next(AppError.notFound(`Route ${req.method} ${req.originalUrl} not found`));
}

// eslint-disable-next-line no-unused-vars
function errorHandler(err, req, res, next) {
  if (err instanceof AppError) {
    return res.status(err.status).json({ error: { code: err.code, message: err.message, details: err.details } });
  }
  if (err.type === 'entity.parse.failed') {
    return res.status(400).json({ error: { code: 'BAD_JSON', message: 'Invalid JSON body' } });
  }
  if (err.name === 'SequelizeUniqueConstraintError') {
    return res.status(409).json({ error: { code: 'DUPLICATE', message: 'Duplicate value', details: err.errors?.map((e) => e.path) } });
  }
  console.error(err);
  return res.status(500).json({ error: { code: 'SERVER_ERROR', message: 'Unexpected server error' } });
}

module.exports = { notFound, errorHandler };
