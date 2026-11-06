// Loads every model group and wires associations. Schema lives in database/migrations (raw SQL);
// models mirror it and never call sync().
const { Sequelize } = require('sequelize');
const { env } = require('../config/env');
const dbConfig = require('../config/database')[env];

const sequelize = new Sequelize(dbConfig.database, dbConfig.username, dbConfig.password, dbConfig);

const models = {};
for (const group of ['system', 'master', 'sales', 'production', 'money']) {
  Object.assign(models, require(`./${group}`)(sequelize));
}
for (const model of Object.values(models)) {
  if (model.associate) model.associate(models);
}

module.exports = { sequelize, Sequelize, ...models };
