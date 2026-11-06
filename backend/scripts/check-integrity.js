// Read-only: prints every cached balance that disagrees with its documents. Safe on the real database.
// Usage: npm run check:integrity            (database from .env)
//        NODE_ENV=test npm run check:integrity   (water_plant_test)
const { db } = require('../src/config/env');
const { sequelize } = require('../src/models');
const integrity = require('../src/services/integrityService');

integrity.run()
  .then((failures) => {
    const names = Object.keys(failures);
    console.log(`database ${db.database}: ${Object.keys(integrity.CHECKS).length} checks, ${names.length} failing`);
    for (const n of names) console.log(n, JSON.stringify(failures[n]));
    process.exitCode = names.length ? 1 : 0;
  })
  .catch((err) => {
    console.error(err);
    process.exitCode = 2;
  })
  .finally(() => sequelize.close());
