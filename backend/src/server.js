const { port, env, db } = require('./config/env');
const app = require('./app');
const { sequelize } = require('./models');

(async () => {
  await sequelize.authenticate();
  app.listen(port, () => console.log(`API on http://localhost:${port} (${env}, db ${db.database})`));
})().catch((err) => {
  console.error('Failed to start:', err.message);
  process.exit(1);
});
