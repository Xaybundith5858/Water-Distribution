// ?page=&limit= -> Sequelize offset/limit, capped so a list call cannot pull a whole table
function paging(query, { defaultLimit = 50, maxLimit = 200 } = {}) {
  const page = Math.max(1, Number.parseInt(query.page, 10) || 1);
  const limit = Math.min(maxLimit, Math.max(1, Number.parseInt(query.limit, 10) || defaultLimit));
  return { page, limit, offset: (page - 1) * limit };
}

const pageResult = ({ rows, count }, { page, limit }) => ({ data: rows, page, limit, total: count });

// Request context passed to services: who and from where
const ctxOf = (req) => ({ user: req.user, ip: req.ip });

module.exports = { paging, pageResult, ctxOf };
