const path = require('path');
const express = require('express');
const cors = require('cors');
const { corsOrigin, frontendDist } = require('./config/env');
const routes = require('./routes');
const { notFound, errorHandler } = require('./middlewares/errorHandler');

const app = express();

app.disable('x-powered-by');
app.set('trust proxy', 'loopback');
app.use((req, res, next) => {
  res.set({ 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'SAMEORIGIN', 'Referrer-Policy': 'same-origin' });
  next();
});
app.use(cors({ origin: corsOrigin }));
app.use(express.json({ limit: '1mb' }));

// The Lao user manual (docs/manual, built by build-pdf.js): opened from the user menu, no login needed
const manual = path.join(__dirname, '../../docs/manual/User-Manual-LO.pdf');
app.get('/api/manual.pdf', (req, res, next) => res.sendFile(manual, { headers: { 'Cache-Control': 'no-cache' } }, (err) => err && next()));

app.use('/api', routes);

// Production: one process serves the built UI too, so the browser calls /api on the same origin
if (frontendDist) {
  const index = path.join(frontendDist, 'index.html');
  app.use('/assets', express.static(path.join(frontendDist, 'assets'), { immutable: true, maxAge: '365d' }));
  app.use(express.static(frontendDist, { index: false, maxAge: 0 }));
  app.use((req, res, next) => {
    // Only page routes get index.html; a missing file (has an extension) stays a 404
    if (!['GET', 'HEAD'].includes(req.method) || req.path.startsWith('/api/') || path.extname(req.path)) return next();
    return res.sendFile(index, { cacheControl: false, headers: { 'Cache-Control': 'no-cache' } });
  });
}

app.use(notFound);
app.use(errorHandler);

module.exports = app;
