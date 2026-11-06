const authService = require('../services/authService');

async function login(req, res) {
  const { username, password } = req.body || {};
  res.json(await authService.login(username, password, req.ip));
}

function me(req, res) {
  res.json({ user: req.user });
}

module.exports = { login, me };
