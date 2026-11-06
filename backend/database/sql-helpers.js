// Shared DDL fragments for the raw-SQL migrations (kept outside migrations/ so sequelize-cli does not run it)
const TS = `created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP`;
const OPT = 'ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci';

async function dropAll(qi, tables) {
  for (const t of tables) await qi.sequelize.query(`DROP TABLE IF EXISTS ${t}`);
}

module.exports = { TS, OPT, dropAll };
