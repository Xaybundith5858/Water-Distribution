const path = require('path');
const dotenv = require('dotenv');

// NODE_ENV=test reads .env.test so tests can never pick up the real DB name by accident
const file = process.env.NODE_ENV === 'test' ? '.env.test' : '.env';
dotenv.config({ path: path.join(__dirname, '..', '..', file), quiet: true });

const required = ['DB_HOST', 'DB_USER', 'DB_NAME', 'JWT_SECRET'];
for (const key of required) {
  if (!process.env[key]) throw new Error(`Missing env ${key} (${file})`);
}

// Production must not run on the example secret, or anyone could forge a login token
if (process.env.NODE_ENV === 'production' && (process.env.JWT_SECRET.length < 32 || /change-me/.test(process.env.JWT_SECRET))) {
  throw new Error('Set JWT_SECRET to a random string of at least 32 characters');
}

module.exports = {
  env: process.env.NODE_ENV || 'development',
  port: Number(process.env.PORT || 3210),
  corsOrigin: process.env.CORS_ORIGIN || 'http://localhost:5210',
  // e.g. ../frontend/dist; resolved from the backend folder. Empty = API only (dev uses the Vite server)
  frontendDist: process.env.FRONTEND_DIST ? path.resolve(__dirname, '..', '..', process.env.FRONTEND_DIST) : null,
  db: {
    host: process.env.DB_HOST,
    port: Number(process.env.DB_PORT || 3306),
    username: process.env.DB_USER,
    password: process.env.DB_PASSWORD || '',
    database: process.env.DB_NAME,
  },
  jwt: {
    secret: process.env.JWT_SECRET,
    expiresIn: process.env.JWT_EXPIRES_IN || '8h',
  },
};
