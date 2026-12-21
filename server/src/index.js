const express = require('express');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const helmet = require('helmet');
const compression = require('compression');
const cookieParser = require('cookie-parser');
const rateLimit = require('express-rate-limit');
const config = require('./config');
const { sequelize } = require('./models');
const { loadUser } = require('./middleware/auth');
const { HttpError } = require('./utils/http');
const errorPage = require('./views/errors');

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);
// a repeated query parameter (?search=a&search=b) would reach handlers as an array and crash string handling: keep the last value
app.set('query parser', (str) => { const q = require('querystring').parse(str); for (const k of Object.keys(q)) if (Array.isArray(q[k])) q[k] = q[k][q[k].length - 1]; return q; });
// abuse guard first: temporarily bans IPs that flood auth / scan for exploits
const security = require('./services/security');
app.use(security.ipGuard);
// generous per-IP limit for everything (pages, assets, uploads); the API has its own stricter limits
app.use(require('express-rate-limit')({ windowMs: 60 * 1000, limit: 600, standardHeaders: true, legacyHeaders: false, message: 'Too many requests',
  skip: (req) => req.path.startsWith('/api/') || /^\/(build|vendor|brand|uploads|fonts)\//.test(req.path) || /\.(js|css|svg|png|jpe?g|webp|woff2?|ico|map)$/.test(req.path) }));

// per-request nonce for the small inline scripts on server rendered pages
app.use((_req, res, next) => { res.locals.nonce = crypto.randomBytes(16).toString('base64'); next(); });
// origins of the extra scripts the super admin added in Front settings (a widget may also call home or open a frame)
const extraOrigins = () => { const o = [...new Set(require('./services/settings').extraScripts().map((u) => new URL(u).origin))]; return o.length ? o.join(' ') : "'self'"; };
app.use(helmet({
  contentSecurityPolicy: {
    useDefaults: true,
    directives: {
      'script-src': ["'self'", (_req, res) => `'nonce-${res.locals.nonce}'`, 'https://www.googletagmanager.com', 'https://js.stripe.com', 'https://accounts.google.com', 'https://www.google.com', 'https://www.gstatic.com', 'https://connect.facebook.net', extraOrigins],
      'style-src': ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com', 'https://accounts.google.com'],
      'font-src': ["'self'", 'data:', 'https://fonts.gstatic.com'],
      'img-src': ["'self'", 'data:', 'blob:', 'https:'],
      'connect-src': ["'self'", 'https://fonts.googleapis.com', 'https://fonts.gstatic.com', 'https://www.google-analytics.com', 'https://*.google-analytics.com', 'https://accounts.google.com', 'https://graph.facebook.com', 'https://www.facebook.com', extraOrigins],
      'frame-src': ["'self'", 'https://js.stripe.com', 'https://accounts.google.com', 'https://www.google.com', 'https://www.facebook.com', 'https://staticxx.facebook.com', extraOrigins],
      'frame-ancestors': ["'self'", config.clientUrl],
      'form-action': ["'self'"],
      'upgrade-insecure-requests': config.isProd ? [] : null,
    },
  },
  crossOriginEmbedderPolicy: false,
}));
app.use(compression());
app.use(cookieParser());
app.use(express.json({ limit: '1mb', verify: (req, _res, buf) => { if (req.url.startsWith('/webhooks/')) req.rawBody = buf; } })); // webhooks are signed over the raw bytes
app.use(express.urlencoded({ extended: false, limit: '1mb' }));

/* ---------------------------------------------------------------- static */
if (config.homeIsLogin) app.get('/', (_req, res) => res.redirect(302, '/login'));
app.use(express.static(config.publicDir, { index: false, maxAge: config.isProd ? '30d' : 0 }));
app.use('/uploads', (_req, res, next) => { res.set('X-Content-Type-Options', 'nosniff').set('Content-Security-Policy', "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; sandbox"); next(); },
  express.static(config.uploadDir, { maxAge: config.isProd ? '7d' : 0, fallthrough: false }));

/* uptime check for monitors: answers before the API limiter, reports only ok / down, nothing about the setup */
app.get('/api/health', async (_req, res) => {
  res.set('Cache-Control', 'no-store');
  try { await sequelize.query('SELECT 1'); res.json({ status: 'ok' }); } catch { res.status(503).json({ status: 'down' }); }
});

/* ------------------------------------------------------------------- API */
const api = express.Router();
api.use((_req, res, next) => { res.set('Cache-Control', 'no-store'); next(); }); // account data must never be served from a cache; the few public routes that want caching set their own header
api.use(rateLimit({ windowMs: 60 * 1000, limit: 1500, standardHeaders: true, legacyHeaders: false, message: { message: 'Too many requests' } }));
// CSRF defence: session cookies are SameSite=strict, and state-changing calls must carry a header a cross-site form cannot set
api.use((req, _res, next) => {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  if (req.get('X-Requested-With') !== 'XMLHttpRequest') return next(new HttpError(403, 'Invalid request'));
  next();
});
api.use(loadUser);
api.use('/auth', require('./routes/auth').router);
api.use(require('./services/trash').middleware); // files of deleted (deactivated) rows stay
api.use('/admin', require('./services/softdelete').middleware); // ?deactivated=1 lists, /tools removes for good
api.use('/admin', require('./routes/admin'));
api.use('/user', require('./routes/user'));
api.use('/public', require('./routes/public').api);
api.use('/shop', require('./routes/shop'));
api.use((_req, _res, next) => next(new HttpError(404, 'Not found')));
app.use('/api', api);

/* a tiny page for the keep-alive cron job (see Admin > WhatsApp leads) */
app.get('/health', (_req, res) => res.type('text/plain').send('ok'));

/* ------------------------------------------- WhatsApp Cloud API webhook */
// outside /api: Meta cannot send the CSRF header. Every delivery is checked against the Meta app secret.
const waLimiter = rateLimit({ windowMs: 60 * 1000, limit: 300, standardHeaders: true, legacyHeaders: false });
app.get('/webhooks/whatsapp', waLimiter, async (req, res) => {
  const c = await require('./services/whatsapp').challenge(req.query).catch(() => null);
  return c ? res.type('text/plain').send(c) : res.sendStatus(403);
});
app.post('/webhooks/whatsapp', waLimiter, async (req, res) => {
  const wa = require('./services/whatsapp');
  if (!(await wa.signatureOk(req.rawBody, req.get('X-Hub-Signature-256')).catch(() => false))) return res.sendStatus(403);
  res.sendStatus(200); // answer first; Meta retries slow replies
  wa.ingest(req.body);
});

/* ---------------------------------------------- payment gateway returns */
// some gateways POST back to the return URL, so this lives outside /api (no CSRF header possible)
const RETURN_KEYS = ['token', 'reference', 'trxref', 'tx_ref', 'transaction_id', 'status', 'razorpay_payment_id', 'razorpay_payment_link_id', 'razorpay_payment_link_reference_id', 'razorpay_payment_link_status', 'razorpay_signature', 'payment_id', 'collection_id', 'external_reference', 'link_id', 'val_id', 'tran_id', 'm_payment_id', 'mtid'];
app.all('/pay/return/:gateway', (req, res) => {
  if (!require('./services/payments').NAMES.includes(req.params.gateway)) return res.redirect(303, `${config.clientUrl}/user/plans`);
  const src = { ...req.query, ...(req.body || {}) };
  const q = new URLSearchParams(Object.fromEntries(RETURN_KEYS.filter((k) => src[k] !== undefined).map((k) => [k, String(src[k]).slice(0, 300)])));
  res.redirect(303, `${config.clientUrl}/user/payment/${req.params.gateway}/success?${q}`);
});
app.post('/pay/notify/payfast', (req, res) => {
  require('./services/payments').payfastNotify(req.body || {}).catch((e) => console.error('payfast itn', e.message)).finally(() => res.sendStatus(200));
});

/* a visitor comes back from a card owner's payment page: confirm with the gateway, then show the card again */
app.get('/pay/card/:token', async (req, res) => {
  try {
    const o = await require('./services/userpay').confirm(req.params.token, req.query);
    const state = o.payment_status === 'paid' ? 'paid' : req.query.cancelled ? 'cancelled' : 'pending';
    res.redirect(303, `/${encodeURIComponent(o.vcard.url_alias)}?order=${state}&no=${encodeURIComponent(o.order_number)}`);
  } catch { res.redirect(303, '/'); }
});

/* -------------------------------------------- dynamic short links (QR / NFC) */
app.get('/r/:code', require('./routes/redirects').redirect);
app.get('/invoice/:token', require('./routes/redirects').invoice);
app.get('/invoice/:token/pdf', require('./routes/redirects').invoicePdf);

/* ------------------------------------------------------- custom domains */
app.use(require('./routes/public').customDomain);

/* ------------------------------------------------------------------ SPA */
const SPA = /^\/($|(login|register|forgot-password|reset-password|verify-email|two-factor|terms-conditions|privacy-policy|pricing|directory|blog|shop|cart|checkout|track|claim|join|admin|user)(\/|$))/;
const spaIndex = path.join(config.clientDist, 'index.html');
app.use((req, res, next) => {
  if (req.method !== 'GET' || !SPA.test(req.path)) return next();
  if (fs.existsSync(spaIndex)) return res.sendFile(spaIndex);
  return res.redirect(config.clientUrl + req.originalUrl); // development: React runs on the Vite dev server
});
if (fs.existsSync(config.clientDist)) app.use(express.static(config.clientDist, { index: false, maxAge: config.isProd ? '30d' : 0 }));

/* ---------------------------------------------------- landing and profiles */
app.use(require('./routes/stamps'));
app.use(require('./routes/reviews'));
app.use(require('./routes/hub'));
app.use(require('./routes/public').pages);

/* ---------------------------------------------------------------- errors */
app.use((req, res) => res.status(404).send(errorPage(404, 'Oops, the page you are looking for is not available.', 'The page you are trying to access has been removed or never existed.')));
// eslint-disable-next-line no-unused-vars
app.use((err, req, res, _next) => {
  let status = err.status || (err.code === 'LIMIT_FILE_SIZE' ? 422 : 500);
  let message = err.code === 'LIMIT_FILE_SIZE' ? 'The file is too large' : err.message;
  if (err.name === 'SequelizeUniqueConstraintError') { status = 422; message = 'This value is already taken (it may belong to a deactivated item: reactivate that one instead)'; }
  if (err.name === 'SequelizeForeignKeyConstraintError') { status = 422; message = 'This record is in use and cannot be changed'; }
  if (status >= 500) { console.error(err); message = config.isProd ? 'Server error' : message; }
  if (req.originalUrl.startsWith('/api')) return res.status(status).json({ message, errors: err.errors && !Array.isArray(err.errors) ? err.errors : undefined });
  res.status(status).send(errorPage(status, status === 404 ? 'Not found' : 'Something went wrong', message));
});

/** the same safe upgrade as Settings > General > Upgrade database: missing columns and tables, new templates and the one-time data steps. A failure is logged and the app still runs. Runs once per process. */
let upgrading = null;
function upgradeOnce() {
  upgrading ||= (async () => {
    try { await sequelize.authenticate(); const added = await require('./services/dbsync').safeSync(); if (added.length) console.log(`[db] upgraded: ${added.join(', ')}`); } catch (e) { console.error('[db] automatic upgrade failed:', e.original?.sqlMessage || e.message); }
  })();
  return upgrading;
}

async function start() {
  if (config.isProd && (config.jwtSecret === 'dev-secret' || config.jwtSecret.startsWith('change-me'))) {
    throw new Error('Set a strong JWT_SECRET environment variable before running in production');
  }
  await sequelize.authenticate();
  if (config.db.dialect === 'sqlite') await sequelize.query('PRAGMA foreign_keys = ON');
  await upgradeOnce();
  require('./services/jobs').start();
  require('./services/wagateway').start(); // WhatsApp QR numbers (idle unless switched on in Admin > WhatsApp leads)
  app.listen(config.port, '0.0.0.0', () => console.log(`Server running on ${config.appUrl} (port ${config.port})`));
}
if (require.main === module) start().catch((e) => { console.error('Failed to start:', e.message); process.exit(1); });
else if (config.env !== 'test') upgradeOnce(); // started by a host's loader (cPanel / Passenger) that calls listen itself: start() never runs there, so upgrade on load

module.exports = app;
