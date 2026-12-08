/*
 * Public stamp card pages and their small JSON API.
 *   /stamps/{slug}              join (name + mobile number), then the customer's own card
 *   /stamps/{slug}/c/{token}    the customer's card (stamps fill in live)
 *   /stamps/{slug}/staff        the counter page: staff PIN, then add stamps / redeem by mobile number, or by CNIC with an e-mailed code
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

/* a sample card in each ready-made design, for the plan form and for owners choosing one (nothing is stored, nobody can stamp it) */
r.get('/stamps/preview/:design', wrap(async (req, res) => {
  const d = stamps.DESIGNS[req.params.design];
  if (!d) return res.status(404).send(view.unavailable({ app: await settings.all() }));
  headers(res);
  const program = stamps.programView({ design: req.params.design, name: 'Sample Restaurant', slug: `preview-${req.params.design}`, reward: 'Free dessert', stamps_required: 8, color: d.color, message: 'Collect stamps, get rewarded.', terms: 'This is a preview of the card design.', hours: '12 pm - 11 pm', address: 'Main Boulevard, Karachi', offers: 'Free drink on your 3rd visit' });
  res.send(view.card({ program, card: { name: 'Ayesha', phone: '+92 300 1234567', stamps: 5, rewards_ready: false, required: 8, rewards_redeemed: 1, total_stamps: 13, birthday: null, consent: false }, token: 'preview', app: await settings.all(), nonce: res.locals.nonce }));
}));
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


/* the customer's own details (birthday, offers) and anonymous feedback, both from their card page */
const cardOwner = async (req) => { const program = await programOr404(req); const c = await customerByToken(program, req.params.token); if (!c) fail(404, 'Card not found'); return { program, c }; };
r.post('/stamps/:slug/c/:token/profile', joinLimiter, json(async (req, res) => {
  const { program, c } = await cardOwner(req);
  const data = {};
  if (req.body.birthday !== undefined) {
    const raw = String(req.body.birthday || '').trim();
    if (!raw) data.birthday = null;
    else {
      const m = raw.match(/^(?:\d{4}-)?(\d{2})-(\d{2})$/);
      const mm = m && Number(m[1]); const dd = m && Number(m[2]);
      if (!m || mm < 1 || mm > 12 || dd < 1 || dd > new Date(2024, mm, 0).getDate()) fail(422, 'Choose a valid birthday', { birthday: 'Choose a valid birthday' });
      data.birthday = `${m[1]}-${m[2]}`;
      if (data.birthday !== c.birthday) data.birthday_year = null; // a new date can earn this year's bonus once
    }
  }
  if (req.body.consent !== undefined) data.consent = req.body.consent === true || req.body.consent === 'true' || req.body.consent === 1;
  await c.update(data);
  res.json({ message: 'Saved', card: stamps.cardView(program, c) });
}));
r.post('/stamps/:slug/c/:token/feedback', joinLimiter, json(async (req, res) => {
  const { program } = await cardOwner(req);
  if (req.body.website) return res.json({ message: 'Thank you' }); // honeypot
  const rating = parseInt(req.body.rating, 10);
  if (!(rating >= 1 && rating <= 5)) fail(422, 'Choose 1 to 5 stars', { rating: 'Choose 1 to 5 stars' });
  await M.StampFeedback.create({ program_id: program.id, rating, message: String(req.body.message || '').trim().slice(0, 500) || null });
  res.json({ message: 'Thank you for your feedback' });
}));

r.post('/stamps/:slug/join', joinLimiter, json(async (req, res) => {
  const program = await programOr404(req);
  if (req.body.website) return res.json({ url: `/stamps/${program.slug}` }); // honeypot
  if (!(await stamps.findExisting(program, req.body))) await stamps.assertRoom(program); // a full programme says so before any code is e-mailed
  if (stamps.isCnicMode(program)) { // step one: check the details and e-mail a code; the card is made when the code is confirmed
    const b = req.body;
    stamps.cnicOrFail(b.cnic); stamps.emailOrFail(b.email);
    if (!String(b.name || '').trim()) fail(422, 'Enter the name on the CNIC', { name: 'Enter the name on the CNIC' });
    const existing = await stamps.findByCnic(program, b.cnic);
    if (existing && existing.email !== stamps.emailOrFail(b.email)) fail(422, 'This CNIC already has a card with another e-mail. Please ask the staff for help.');
    return res.json({ verify: true, ...(await stamps.sendOtp(program, { purpose: 'join', details: b })) });
  }
  const { customer, created } = await stamps.join(program, { name: req.body.name, phone: req.body.phone });
  res.json({ url: `/stamps/${program.slug}/c/${customer.token}`, token: customer.token, created });
}));
r.post('/stamps/:slug/join/verify', joinLimiter, json(async (req, res) => {
  const program = await programOr404(req);
  if (!stamps.isCnicMode(program)) fail(404, 'Not found');
  const { customer, created } = await stamps.joinWithCode(program, req.body);
  res.json({ url: `/stamps/${program.slug}/c/${customer.token}`, token: customer.token, created });
}));

/* ------------------------------------------------------------ counter */
r.get('/stamps/:slug/staff', page(({ program, app, nonce }) => view.staff({ program: stamps.programView(program), max: program.max_per_visit, app, nonce })));

r.post('/stamps/:slug/staff/login', pinLimiter, json(async (req, res) => {
  const program = await programOr404(req);
  const session = await stamps.staffLogin(program, req.body.pin);
  if (!session) fail(401, 'That PIN is not right');
  res.json({ token: session.token, staff: { name: session.who.name, role: session.who.role, branch: session.who.branch } });
}));

const staff = (fn) => [staffLimiter, json(async (req, res) => {
  const program = await programOr404(req);
  const who = await stamps.staffOk(program, req.get('x-stamp-token'));
  if (!who) fail(401, 'Please enter the staff PIN again');
  await fn(req, res, program, who);
})];
const staffCard = (program, c) => ({ id: c.id, name: c.name, phone: stamps.ident(program, c), email: c.email ? stamps.maskEmail(c.email) : null, ...stamps.cardView(program, c) });
const customerOf = (program, id) => M.StampCustomer.findOne({ where: { id, program_id: program.id } });

/* a manager sees the customer's latest stamps and rewards with an Undo button; sales staff do not */
const recentFor = async (program, c, who) => (who.role === 'manager' && c ? (await M.StampEvent.findAll({ where: { customer_id: c.id, program_id: program.id, type: { [require('sequelize').Op.in]: ['stamp', 'redeem'] }, reversed: false }, order: [['id', 'DESC']], limit: 5 })).map((e) => ({ id: e.id, type: e.type, qty: e.qty, staff: e.staff_name, branch: e.branch, at: e.created_at })) : []);
r.post('/stamps/:slug/staff/lookup', ...staff(async (req, res, program, who) => {
  const c = stamps.isCnicMode(program) ? await stamps.findByCnic(program, req.body.cnic) : await stamps.findByPhone(program, req.body.phone);
  res.json({ customer: c ? staffCard(program, c) : null, role: who.role, recent: await recentFor(program, c, who) });
}));
r.post('/stamps/:slug/staff/reverse', ...staff(async (req, res, program, who) => {
  if (who.role !== 'manager') fail(403, 'Only a manager can undo a stamp or a reward');
  const event = await M.StampEvent.findOne({ where: { id: Number(req.body.event_id) || 0, program_id: program.id } });
  const c = await stamps.reverseEvent(program, event, { by: 'staff', staff: who, note: req.body.note });
  res.json({ message: 'Undone', customer: staffCard(program, c), recent: await recentFor(program, c, who) });
}));
/* CNIC mode: a code goes to the customer's e-mail first; stamping and redeeming need it. For a customer without a card, the details are checked and the code confirms the new card */
r.post('/stamps/:slug/staff/otp', ...staff(async (req, res, program) => {
  if (!stamps.isCnicMode(program)) fail(404, 'Not found');
  const purpose = String(req.body.purpose);
  if (purpose === 'join') {
    const b = req.body;
    if (await stamps.findByCnic(program, b.cnic)) fail(422, 'This customer already has a card. Search the CNIC again.');
    await stamps.assertRoom(program);
    return res.json(await stamps.sendOtp(program, { purpose: 'join', details: b }));
  }
  if (!['stamp', 'redeem'].includes(purpose)) fail(422, 'Unknown request');
  const c = await customerOf(program, req.body.customer_id);
  if (!c) fail(404, 'Customer not found');
  if (purpose === 'redeem' && !stamps.available(program, c)) fail(422, `This customer needs ${program.stamps_required - c.stamps} more stamp(s) for the reward.`);
  if (purpose === 'stamp') await stamps.checkCooldown(program, c); // do not e-mail a code that cannot be used yet
  res.json(await stamps.sendOtp(program, { purpose, customer: c }));
}));
r.post('/stamps/:slug/staff/stamp', ...staff(async (req, res, program, who) => {
  let c; let created = false;
  if (stamps.isCnicMode(program)) {
    if (req.body.customer_id) {
      c = await customerOf(program, req.body.customer_id);
      if (!c) fail(404, 'Customer not found');
      await stamps.checkOtp(program, { otp_id: req.body.otp_id, code: req.body.code, purpose: 'stamp', customer_id: c.id });
    } else { // new customer: the join code confirms the e-mail and creates the card, then the first stamp is added
      ({ customer: c, created } = await stamps.joinWithCode(program, req.body));
    }
  } else {
    c = req.body.customer_id ? await customerOf(program, req.body.customer_id) : await stamps.findByPhone(program, req.body.phone);
    if (!c) { // a customer who has not joined yet: the counter creates the card on the spot (needs the full number)
      ({ customer: c, created } = await stamps.join(program, { name: req.body.name, phone: req.body.phone }));
    }
  }
  const out = await stamps.addStamps(program, c, req.body.qty, { by: 'staff', staff: who });
  await c.reload();
  res.json({ message: out.reward_ready ? 'Stamp added. A reward is ready to redeem.' : `${out.added > 1 ? `${out.added} stamps` : 'Stamp'} added`, created, recent: await recentFor(program, c, who), customer: staffCard(program, c), card_url: created ? `${appUrl}/stamps/${program.slug}/c/${c.token}` : undefined });
}));
r.post('/stamps/:slug/staff/redeem', ...staff(async (req, res, program, who) => {
  const c = await customerOf(program, req.body.customer_id);
  if (!c) fail(404, 'Customer not found');
  if (stamps.isCnicMode(program)) await stamps.checkOtp(program, { otp_id: req.body.otp_id, code: req.body.code, purpose: 'redeem', customer_id: c.id });
  await stamps.redeem(program, c, { by: 'staff', staff: who });
  await c.reload();
  res.json({ message: `Reward given: ${program.reward}`, recent: await recentFor(program, c, who), customer: staffCard(program, c) });
}));

module.exports = r;
