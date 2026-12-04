/*
 * Public stamp card pages and their small JSON API.
 *   /stamps/{slug}              join (name + mobile number), then the customer's own card
 *   /stamps/{slug}/c/{token}    the customer's card (stamps fill in live)
 *   /stamps/{slug}/staff        the counter page: staff PIN, then add stamps / redeem by mobile number
 */
const express = require('express');
const rateLimit = require('express-rate-limit');
const M = require('../models');
const { wrap, fail } = require('../utils/http');
const settings = require('../services/settings');
const stamps = require('../services/stamps');
const { vcardCsp } = require('../views/templates/render');
const view = require('../views/stamps');
const { appUrl, clientUrl } = require('../config');

const r = express.Router();
const headers = (res) => { res.set('X-Robots-Tag', 'noindex, nofollow').set('Cache-Control', 'no-store').set('Content-Security-Policy', vcardCsp(res.locals.nonce, clientUrl)); };
const limiter = (limit, windowMin, message) => rateLimit({ windowMs: windowMin * 60 * 1000, limit, standardHeaders: true, legacyHeaders: false, message: { message } });
const joinLimiter = limiter(12, 10, 'Too many sign-ups from this device. Please try again in a few minutes.');
const pinLimiter = limiter(10, 15, 'Too many PIN attempts. Please wait a few minutes.');
const staffLimiter = limiter(240, 10, 'Too many requests. Please slow down.');
const slugOk = (s) => /^[a-z0-9-]{1,60}$/.test(String(s || '').toLowerCase());
const json = (fn) => async (req, res, next) => { try { await fn(req, res); } catch (e) { if (e && e.status) return res.status(e.status).json({ message: e.message, errors: e.errors }); next(e); } };

const programOr404 = async (req) => { const p = slugOk(req.params.slug) ? await stamps.liveProgram(req.params.slug) : null; if (!p) fail(404, 'This stamp card is not available'); return p; };
const customerByToken = (p, token) => (/^[a-f0-9]{20,40}$/.test(String(token)) ? M.StampCustomer.findOne({ where: { program_id: p.id, token } }) : null);

const page = (fn) => wrap(async (req, res) => {
  headers(res);
  const app = await settings.all();
  const program = slugOk(req.params.slug) ? await stamps.liveProgram(req.params.slug) : null;
  if (!program) return res.status(404).send(view.unavailable({ app }));
  res.send(await fn({ req, res, program, app, nonce: res.locals.nonce }));
});

r.get('/stamps/:slug', page(({ program, app, nonce }) => view.join({ program: stamps.programView(program), app, nonce })));

r.get('/stamps/:slug/c/:token', wrap(async (req, res) => {
  const program = slugOk(req.params.slug) ? await stamps.liveProgram(req.params.slug) : null;
  const c = program && await customerByToken(program, req.params.token);
  if (req.query.json === '1') { if (!c) return res.status(404).json({ message: 'Card not found' }); return res.json({ card: stamps.cardView(program, c) }); }
  headers(res);
  const app = await settings.all();
  if (!program) return res.status(404).send(view.unavailable({ app }));
  if (!c) return res.redirect(302, `/stamps/${program.slug}`);
  res.send(view.card({ program: stamps.programView(program), card: stamps.cardView(program, c), token: c.token, app, nonce: res.locals.nonce }));
}));

r.post('/stamps/:slug/join', joinLimiter, json(async (req, res) => {
  const program = await programOr404(req);
  if (req.body.website) return res.json({ url: `/stamps/${program.slug}` }); // honeypot
  const { customer, created } = await stamps.join(program, { name: req.body.name, phone: req.body.phone });
  res.json({ url: `/stamps/${program.slug}/c/${customer.token}`, token: customer.token, created });
}));

/* ------------------------------------------------------------ counter */
r.get('/stamps/:slug/staff', page(({ program, app, nonce }) => view.staff({ program: stamps.programView(program), max: program.max_per_visit, app, nonce })));

r.post('/stamps/:slug/staff/login', pinLimiter, json(async (req, res) => {
  const program = await programOr404(req);
  if (!stamps.checkPin(req.body.pin, program.pin_hash)) fail(401, 'That PIN is not right');
  res.json({ token: stamps.staffToken(program) });
}));

const staff = (fn) => [staffLimiter, json(async (req, res) => {
  const program = await programOr404(req);
  if (!stamps.staffOk(program, req.get('x-stamp-token'))) fail(401, 'Please enter the staff PIN again');
  await fn(req, res, program);
})];
const staffCard = (program, c) => ({ id: c.id, name: c.name, phone: stamps.maskPhone(c.phone), ...stamps.cardView(program, c) });

r.post('/stamps/:slug/staff/lookup', ...staff(async (req, res, program) => {
  const c = await stamps.findByPhone(program, req.body.phone);
  res.json({ customer: c ? staffCard(program, c) : null });
}));
r.post('/stamps/:slug/staff/stamp', ...staff(async (req, res, program) => {
  let c = req.body.customer_id ? await M.StampCustomer.findOne({ where: { id: req.body.customer_id, program_id: program.id } }) : await stamps.findByPhone(program, req.body.phone);
  let created = false;
  if (!c) { // a customer who has not joined yet: the counter creates the card on the spot (needs the full number)
    ({ customer: c, created } = await stamps.join(program, { name: req.body.name, phone: req.body.phone }));
  }
  const out = await stamps.addStamps(program, c, req.body.qty, { by: 'staff' });
  await c.reload();
  res.json({ message: out.reward_ready ? 'Stamp added. A reward is ready to redeem.' : `${out.added > 1 ? `${out.added} stamps` : 'Stamp'} added`, created, customer: staffCard(program, c), card_url: created ? `${appUrl}/stamps/${program.slug}/c/${c.token}` : undefined });
}));
r.post('/stamps/:slug/staff/redeem', ...staff(async (req, res, program) => {
  const c = await M.StampCustomer.findOne({ where: { id: req.body.customer_id, program_id: program.id } });
  if (!c) fail(404, 'Customer not found');
  await stamps.redeem(program, c, { by: 'staff' });
  await c.reload();
  res.json({ message: `Reward given: ${program.reward}`, customer: staffCard(program, c) });
}));

module.exports = r;
