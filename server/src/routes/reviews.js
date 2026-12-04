/*
 * Public Google Review page.
 *   /review/{slug}[?t=table-4]   tap a star, then continue to the owner's Google review form
 * Every customer is offered the Google link, whatever they rate. Low ratings may also leave a private note; it never replaces Google.
 */
const express = require('express');
const rateLimit = require('express-rate-limit');
const M = require('../models');
const { wrap, fail } = require('../utils/http');
const settings = require('../services/settings');
const reviews = require('../services/reviews');
const { vcardCsp } = require('../views/templates/render');
const view = require('../views/reviews');
const { clientUrl } = require('../config');

const r = express.Router();
const headers = (res) => { res.set('X-Robots-Tag', 'noindex, nofollow').set('Cache-Control', 'no-store').set('Content-Security-Policy', vcardCsp(res.locals.nonce, clientUrl)); };
const limiter = (limit, windowMin, message) => rateLimit({ windowMs: windowMin * 60 * 1000, limit, standardHeaders: true, legacyHeaders: false, message: { message } });
const rateLimiter = limiter(30, 10, 'Too many ratings from this device. Please try again in a few minutes.');
const noteLimiter = limiter(10, 10, 'Too many messages from this device. Please try again in a few minutes.');
const goLimiter = limiter(60, 10, 'Too many requests');
const slugOk = (s) => /^[a-z0-9-]{1,60}$/.test(String(s || '').toLowerCase());
const json = (fn) => async (req, res, next) => { try { await fn(req, res); } catch (e) { if (e && e.status) return res.status(e.status).json({ message: e.message, errors: e.errors }); next(e); } };
const pageOr404 = async (req) => { const p = slugOk(req.params.slug) ? await reviews.livePage(req.params.slug) : null; if (!p) fail(404, 'This review page is not available'); return p; };
const ratingOf = async (page, id) => { const x = /^\d{1,12}$/.test(String(id)) ? await M.ReviewRating.findOne({ where: { id, page_id: page.id } }) : null; if (!x) fail(404, 'Rating not found'); return x; };

r.get('/review/:slug', wrap(async (req, res) => {
  headers(res);
  const app = await settings.all();
  const p = slugOk(req.params.slug) ? await reviews.livePage(req.params.slug) : null;
  if (!p) return res.status(404).send(view.unavailable({ app }));
  res.send(view.page({ page: reviews.publicView(p), tag: reviews.tagOf(req.query.t), app, nonce: res.locals.nonce }));
}));

r.post('/review/:slug/rate', rateLimiter, json(async (req, res) => {
  const p = await pageOr404(req);
  if (req.body.website) return res.json({ id: 0 }); // honeypot
  const stars = parseInt(req.body.stars, 10);
  if (!(stars >= 1 && stars <= 5)) fail(422, 'Choose 1 to 5 stars');
  const x = await M.ReviewRating.create({ page_id: p.id, stars, tag: reviews.tagOf(req.body.tag) });
  res.json({ id: x.id });
}));

r.post('/review/:slug/feedback', noteLimiter, json(async (req, res) => {
  const p = await pageOr404(req);
  if (!p.private_enabled) fail(422, 'Private messages are switched off for this page');
  const rating = await ratingOf(p, req.body.id);
  const message = String(req.body.message || '').trim().slice(0, 1500);
  if (!message) fail(422, 'Please write a short message');
  if (await M.ReviewFeedback.count({ where: { rating_id: rating.id } })) fail(422, 'Your message was already sent. Thank you!');
  await M.ReviewFeedback.create({ page_id: p.id, rating_id: rating.id, stars: rating.stars, message, name: String(req.body.name || '').trim().slice(0, 100) || null, contact: String(req.body.contact || '').trim().slice(0, 120) || null });
  res.json({ ok: true });
}));

/* the customer pressed a Google button (sent as a beacon: the body arrives as JSON text) */
r.post('/review/:slug/go', goLimiter, express.text({ type: '*/*', limit: '2kb' }), json(async (req, res) => {
  const p = await pageOr404(req);
  let id = req.body && req.body.id;
  if (typeof req.body === 'string') { try { id = JSON.parse(req.body).id; } catch { id = null; } }
  const rating = await ratingOf(p, id);
  if (!rating.went_to_google) await rating.update({ went_to_google: true });
  res.json({ ok: true });
}));

module.exports = r;
