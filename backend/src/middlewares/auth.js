const jwt = require('jsonwebtoken');
const { jwt: jwtConfig } = require('../config/env');
const AppError = require('../utils/AppError');
const authService = require('../services/authService');

// Loads the user fresh on every request so a deactivated user or changed role takes effect at once
async function authenticate(req, res, next) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;
  if (!token) return next(AppError.unauthorized());

  let payload;
  try {
    payload = jwt.verify(token, jwtConfig.secret);
  } catch {
    return next(AppError.unauthorized('Session expired, please log in again'));
  }

  const user = await authService.loadSessionUser(payload.sub);
  if (!user) return next(AppError.unauthorized('Account disabled'));
  req.user = user;
  next();
}

function requirePermission(...codes) {
  return (req, res, next) => {
    const ok = codes.every((c) => req.user.permissions.includes(c));
    next(ok ? undefined : AppError.forbidden());
  };
}

module.exports = { authenticate, requirePermission };
