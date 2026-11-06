// Shared by the app and sequelize-cli
const { db, env } = require('./env');

const config = {
  ...db,
  dialect: 'mysql',
  timezone: '+07:00',
  logging: false,
  dialectOptions: {
    charset: 'utf8mb4',
    // BIGINT money comes back as Number while safe, never as float
    supportBigNumbers: true,
    bigNumberStrings: false,
    decimalNumbers: true,
    dateStrings: true,
    typeCast: true,
  },
  define: {
    underscored: true,
    charset: 'utf8mb4',
    collate: 'utf8mb4_unicode_ci',
  },
  migrationStorageTableName: 'sequelize_meta',
  seederStorage: 'sequelize',
  seederStorageTableName: 'sequelize_data',
};

module.exports = { [env]: config, development: config, test: config, production: config };
