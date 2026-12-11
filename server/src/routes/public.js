const express = require('express');
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const rateLimit = require('express-rate-limit');
const QRCode = require('qrcode');
const dayjs = require('dayjs');
const { Op, fn, col } = require('sequelize');
const analytics = require('../services/analytics');
const M = require('../models');
const { wrap, fail, validate, HttpError } = require('../utils/http');
const links = require('../services/links');
const cardfeatures = require('../services/cardfeatures');
const { issueToken } = require('../middleware/auth');
const settings = require('../services/settings');
const subs = require('../services/subscription');
const extras = require('../services/extras');
const mail = require('../services/mail');
const webhooks = require('../services/webhooks');
const googlecontacts = require('../services/googlecontacts');
const wallet = require('../services/wallet');
const qrstyle = require('../services/qrstyle');
const usersettings = require('../services/usersettings');
const userpay = require('../services/userpay');
const currencyFor = (all) => String(all.currency_code || 'USD').toUpperCase().slice(0, 10);
const { makeUpload, fileUrl, DOC_TYPES } = require('../middleware/upload');
const { render, renderSubPage, renderLocked, renderUnavailable, manifest, vcardFile, vcardCsp } = require('../views/templates/render');
const { renderStore, renderStorePage } = require('../views/store');
const { TEMPLATES } = require('../views/templates/catalog');
const { appUrl, clientUrl, jwtSecret, isProd } = require('../config');
const { esc } = require('../utils/html');
const RESERVED = require('../utils/reserved');

const { isLive } = require('../services/organisation'); // blocked organisation members have no public pages
const api = express.Router();
const pages = express.Router();
const formLimiter = rateLimit({ windowMs: 10 * 60 * 1000, limit: 10, standardHeaders: true, legacyHeaders: false, message: { message: 'Too many requests, please try again later.' } });
const orderLimiter = rateLimit({ windowMs: 10 * 60 * 1000, limit: 20, standardHeaders: true, legacyHeaders: false, message: { message: 'Too many orders, please try again later.' } });

/* ================================================================= API */
/* ---- managed links: the first person who opens an unclaimed link attaches it to an e-mail (one-time code), no account needed first */
const linkLimiter = rateLimit({ windowMs: 10 * 60 * 1000, limit: 15, standardHeaders: true, legacyHeaders: false, message: { message: 'Too many attempts, please try again later.' } });
const managedLink = async (code) => {
  const l = /^[A-Za-z0-9_-]{3,40}$/.test(String(code)) ? await M.ShortLink.findOne({ where: { code: String(code) } }) : null;
  if (l && !l.kind) await links.adoptLegacy(l); // a link made from an order page and not used yet becomes claimable
  if (!l || !l.kind) throw new HttpError(404, 'This link was not found');
  return l;
};
api.get('/links/:code', wrap(async (req, res) => res.json({ data: await links.publicInfo(await managedLink(req.params.code)) })));
api.post('/links/:code/claim/start', linkLimiter, wrap(async (req, res) => {
  const l = await managedLink(req.params.code);
  if (links.stateOf(l) !== 'unclaimed') fail(409, 'This link has already been claimed.');
  res.json({ ...(await links.startOtp(l, req.body.email, 'claim', {}, 'claim')), message: 'We e-mailed you a code' });
}));
api.post('/links/:code/claim/verify', linkLimiter, wrap(async (req, res) => {
  const l = await managedLink(req.params.code);
  if (links.stateOf(l) !== 'unclaimed') fail(409, 'This link has already been claimed.');
  links.validateDetails(l, req.body.details || {}); // a typo in the details must not use up the code
  await links.checkOtp(l, req.body.email, 'claim', req.body.code);
  const user = await links.ensureUser(req.body.email);
  await links.claim(l, user, req.body.details || {});
  issueToken(res, user);
  res.json({ user: require('./auth').publicUser(user), data: await links.publicInfo(l), message: 'Done! This link now belongs to your e-mail.' });
}));

api.get('/settings', wrap(async (_req, res) => res.json({ data: await settings.publicSettings() })));

/* data for the React landing page (front CMS) */
api.get('/landing', wrap(async (_req, res) => {
  const [features, about, plans, testimonials, faqs, templates, blogs] = await Promise.all([
    M.Feature.findAll({ order: [['id', 'ASC']] }), M.AboutUs.findAll({ order: [['id', 'ASC']], limit: 6 }),
    M.Plan.findAll({ where: { status: true, kind: 'cards' }, include: [M.Currency, { model: M.Template, attributes: ['id'] }], order: [['price', 'ASC']] }),
    M.FrontTestimonial.findAll({ order: [['id', 'DESC']] }), M.FrontFaq.findAll({ order: [['id', 'ASC']] }),
    M.Template.findAll({ where: { status: true }, attributes: ['id', 'name', 'slug', 'profession'], order: [['id', 'ASC']] }),
    M.FrontBlog.findAll({ where: { status: true }, attributes: ['id', 'title', 'slug', 'excerpt', 'image', 'created_at'], order: [['id', 'DESC']], limit: 3 }),
  ]);
  res.set('Cache-Control', 'public, max-age=60');
  res.json({
    settings: await settings.publicSettings(), features, about, testimonials, faqs, templates, blogs,
    plans: plans.map((p) => ({ ...p.toJSON(), templates_count: p.templates.length, templates: undefined })),
  });
}));

api.get('/pages/:slug', wrap(async (req, res) => {
  const key = { 'terms-conditions': 'terms_conditions', 'privacy-policy': 'privacy_policy' }[req.params.slug];
  if (!key) fail(404, 'Not found');
  res.json({ title: req.params.slug === 'terms-conditions' ? 'Terms & Conditions' : 'Privacy Policy', html: await settings.get(key) });
}));

/* front blog */
api.get('/blogs', wrap(async (_req, res) => {
  res.json({ data: await M.FrontBlog.findAll({ where: { status: true }, attributes: ['id', 'title', 'slug', 'excerpt', 'image', 'created_at'], order: [['id', 'DESC']] }) });
}));
api.get('/blogs/:slug', wrap(async (req, res) => {
  const b = await M.FrontBlog.findOne({ where: { slug: req.params.slug, status: true } });
  if (!b) fail(404, 'Not found');
  res.json({ data: b });
}));

/* business directory (Profiles + WhatsApp stores that opted in): Recent / Popular / Trending / All, type filter, 12 per page */
const DIR_PER_PAGE = 12;
api.get('/directory', wrap(async (req, res) => {
  const page = Math.max(1, parseInt(req.query.page, 10) || 1);
  if ((await settings.get('business_directory_enable')) === '0') return res.json({ data: [], meta: { page, per_page: DIR_PER_PAGE, total: 0, pages: 1 }, templates: [] });
  const q = String(req.query.search || '').trim().slice(0, 80);
  const sort = ['recent', 'popular', 'trending', 'all'].includes(req.query.sort) ? req.query.sort : 'recent';
  const type = ['all', 'vcard', 'store'].includes(req.query.type) ? req.query.type : 'all';
  const templateId = Number(req.query.template_id) || 0;
  const where = { business_directory: true, status: true };
  if (q) where[Op.or] = ['name', 'occupation', 'company', 'location', 'first_name', 'last_name'].map((f) => ({ [f]: { [Op.like]: `%${q}%` } }));
  if (templateId) where.template_id = templateId;
  const [vcards, stores, templates, recent] = await Promise.all([
    type === 'store' ? [] : M.Vcard.findAll({ where, attributes: ['id', 'name', 'first_name', 'last_name', 'url_alias', 'occupation', 'company', 'location', 'description', 'profile_image', 'cover_image', 'is_verified', 'template_id', 'theme', 'views', 'created_at'], include: [{ model: M.Template, attributes: ['name', 'profession'] }, { model: M.User, attributes: ['is_active', 'org_status'], where: { is_active: true, org_status: { [Op.or]: [null, { [Op.ne]: 'blocked' }] } } }], limit: 1000 }),
    type === 'vcard' || templateId ? [] : M.WhatsappStore.findAll({ where: { business_directory: true, status: true, ...(q ? { name: { [Op.like]: `%${q}%` } } : {}) }, attributes: ['id', 'name', 'url_alias', 'slogan', 'logo', 'cover_image', 'address', 'views', 'created_at'], limit: 1000 }),
    M.Template.findAll({ where: { status: true }, attributes: ['id', 'name', 'profession'], order: [['id', 'ASC']] }),
    // trending = visits in the last 7 days
    sort === 'trending' && type !== 'store' ? M.VcardView.findAll({ where: { created_at: { [Op.gte]: new Date(Date.now() - 7 * 864e5) } }, attributes: ['vcard_id', [fn('COUNT', col('id')), 'n']], group: ['vcard_id'], raw: true }) : [],
  ]);
  const trend = new Map(recent.map((x) => [x.vcard_id, Number(x.n)]));
  const items = [
    ...vcards.map((v) => ({
      type: 'vcard', id: v.id, name: [v.first_name, v.last_name].filter(Boolean).join(' ') || v.name, url: `/${v.url_alias}`, tagline: [v.occupation, v.company].filter(Boolean).join(' · '),
      description: String(v.description || '').slice(0, 140), location: v.location, cover: v.cover_image, avatar: v.profile_image, verified: v.is_verified, label: v.template?.profession || 'Profile', color: v.theme?.primary || null,
      views: v.views || 0, trend: trend.get(v.id) || 0, date: v.get('created_at'),
    })),
    ...stores.map((st) => ({ type: 'store', id: st.id, name: st.name, url: `/s/${st.url_alias}`, tagline: st.slogan, location: st.address, cover: st.cover_image, avatar: st.logo, label: 'WhatsApp store', views: st.views || 0, trend: 0, date: st.get('created_at') })),
  ];
  const byDate = (a, b) => new Date(b.date) - new Date(a.date);
  items.sort(sort === 'popular' ? (a, b) => b.views - a.views || byDate(a, b)
    : sort === 'trending' ? (a, b) => b.trend - a.trend || b.views - a.views || byDate(a, b)
      : sort === 'all' ? (a, b) => a.name.localeCompare(b.name) : byDate);
  const total = items.length;
  const pages = Math.max(1, Math.ceil(total / DIR_PER_PAGE));
  res.set('Cache-Control', 'public, max-age=60');
  res.json({ data: items.slice((Math.min(page, pages) - 1) * DIR_PER_PAGE, Math.min(page, pages) * DIR_PER_PAGE), meta: { page: Math.min(page, pages), per_page: DIR_PER_PAGE, total, pages }, templates });
}));

async function guardEmail(email) { if (email && (await extras.isBlockedEmail(email))) fail(422, 'Validation failed', { email: 'This e-mail domain is not allowed' }); }

api.post('/contact', formLimiter, wrap(async (req, res) => {
  if (req.body.website) return res.json({ message: 'Thank you!' }); // honeypot
  validate(req.body, { name: 'required|max:120', email: 'required|email|max:191', subject: 'max:255', message: 'required|max:3000' });
  if (!(await extras.verifyRecaptcha(req.body.recaptcha_token, req.ip))) fail(422, 'reCAPTCHA check failed, please try again');
  await guardEmail(req.body.email);
  await M.Enquiry.create({ name: req.body.name, email: req.body.email, subject: req.body.subject, message: req.body.message });
  res.json({ message: 'Thank you for contacting us. We will get back to you soon.' });
}));

api.post('/subscribe', formLimiter, wrap(async (req, res) => {
  validate(req.body, { email: 'required|email|max:191' });
  await guardEmail(req.body.email);
  const email = String(req.body.email).toLowerCase().trim();
  await M.EmailSubscription.findOrCreate({ where: { email } });
  res.json({ message: 'You are subscribed to our newsletter.' });
}));

/* ------------------------------------------------------- profile public API */
/** the owner asked visitors to accept the card's terms before sending a form */
function needsTerms(v, body) {
  if (v.extras?.terms_checkbox && (v.terms_conditions || v.privacy_policy) && body.message !== 'Downloaded the contact card' && !['1', 'true', 'on', true].includes(body.accept_terms)) fail(422, 'Please accept the terms first', { accept_terms: 'Please accept the terms first' });
}
async function liveVcard(alias) {
  const v = await M.Vcard.findOne({ where: { url_alias: alias, status: true }, include: [{ model: M.User, attributes: ['id', 'email', 'first_name', 'is_active', 'org_status'] }] });
  if (!v || !isLive(v.user)) fail(404, 'Not found');
  return v;
}

const enquiryUpload = makeUpload('enquiries', { types: DOC_TYPES, maxMb: 5 }).single('attachment');
/* analytics: taps on call / e-mail / WhatsApp / directions / share / social / custom links (sent by the card page; no cookies, no personal data) */
const eventLimiter = rateLimit({ windowMs: 60 * 1000, limit: 90, standardHeaders: true, legacyHeaders: false, message: { message: 'Too many requests.' } });
api.post('/vcards/:alias/event', eventLimiter, wrap(async (req, res) => {
  const v = await findVcard(String(req.params.alias || ''));
  const type = String(req.body?.type || '');
  if (v && analytics.ACTIONS.includes(type) && type !== 'save') countEvent(req, v, type, req.body?.label);
  res.status(204).end();
}));

api.post('/vcards/:alias/enquiry', formLimiter, enquiryUpload, wrap(async (req, res) => {
  if (req.body.website) return res.json({ message: 'Thank you!' });
  const v = await liveVcard(req.params.alias);
  if ((!v.enable_enquiry_form || !(await cardfeatures.featuresOf(v)).enquiry_form) && req.body.message !== 'Downloaded the contact card') fail(404, 'Not found');
  needsTerms(v, req.body);
  validate(req.body, { name: 'required|max:120', email: 'email|max:191', phone: 'phone', message: 'required|max:2000', product_name: 'max:150' });
  await guardEmail(req.body.email);
  const e = await M.VcardEnquiry.create({
    vcard_id: v.id, name: req.body.name, email: req.body.email || null, phone: req.body.phone || null, message: req.body.message,
    product_name: req.body.product_name || null, attachment: v.enquiry_attachment && req.file ? fileUrl('enquiries', req.file) : null,
  });
  webhooks.emit(v.user_id, 'lead.created', webhooks.leadPayload(v, e));
  googlecontacts.onLead(v.user_id, e, v);
  if (req.body.message !== 'Downloaded the contact card') {
    mail.sendTemplate('enquiry_received', v.user.email, { vcard: v.name, customer: e.name, contact: [e.email, e.phone].filter(Boolean).join(' · '), message: e.message }).catch(() => {});
  }
  res.json({ message: 'Your message has been sent. Thank you!' });
}));


/* Google Contacts: Google sends the user back here after they allow access */
api.get('/integrations/google/callback', wrap(async (req, res) => {
  const back = (q) => res.redirect(302, `${clientUrl}/user/webhooks?${q}`);
  const userId = googlecontacts.readState(req.query.state);
  if (!userId) return res.status(400).send('This link has expired. Go back to NFC Profile and press Connect again.');
  if (req.query.error || !req.query.code) return back('google=denied');
  try { await googlecontacts.connect(userId, String(req.query.code)); return back('google=connected'); } catch (e) { console.error('[google contacts] connect:', e.message); return back(`google=failed&reason=${encodeURIComponent(String(e.message).slice(0, 120))}`); }
}));

api.post('/vcards/:alias/subscribe', formLimiter, wrap(async (req, res) => {
  const v = await liveVcard(req.params.alias);
  await cardfeatures.need(v, 'newsletter');
  validate(req.body, { email: 'required|email|max:191' });
  await guardEmail(req.body.email);
  const [sub, fresh] = await M.VcardSubscriber.findOrCreate({ where: { vcard_id: v.id, email: String(req.body.email).toLowerCase().trim() } });
  if (fresh) webhooks.emit(v.user_id, 'subscriber.created', { card: { id: v.id, name: v.name, alias: v.url_alias }, subscriber: { email: sub.email, created_at: sub.created_at } });
  res.json({ message: 'Thanks for subscribing!' });
}));

/** free slots for a day (minus booked ones and blocked dates) */
async function freeSlots(v, date) {
  const a = v.appointment_settings || {};
  if (!a.enabled || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return [];
  const d = dayjs(date);
  if (!d.isValid() || d.isBefore(dayjs().startOf('day')) || d.isAfter(dayjs().add(90, 'day')) || (a.blocked || []).includes(date)) return [];
  const key = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'][d.day()];
  const dur = Number(a.duration) || 30;
  const toMin = (t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
  const fmt = (m) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
  const booked = new Set((await M.Appointment.findAll({ where: { vcard_id: v.id, date, status: { [Op.ne]: 'cancelled' } }, attributes: ['from_time'], raw: true })).map((x) => x.from_time));
  const nowMin = d.isSame(dayjs(), 'day') ? dayjs().hour() * 60 + dayjs().minute() + 30 : -1;
  const out = [];
  for (const w of a.slots?.[key] || []) {
    for (let m = toMin(w.from); m + dur <= toMin(w.to); m += dur) if (m > nowMin && !booked.has(fmt(m))) out.push({ from: fmt(m), to: fmt(m + dur) });
  }
  return out;
}
api.get('/vcards/:alias/slots', wrap(async (req, res) => {
  const v = await liveVcard(req.params.alias);
  await cardfeatures.need(v, 'appointments');
  res.set('Cache-Control', 'no-store').json({ data: await freeSlots(v, String(req.query.date || '')) });
}));
api.post('/vcards/:alias/appointments', formLimiter, wrap(async (req, res) => {
  const v = await liveVcard(req.params.alias);
  await cardfeatures.need(v, 'appointments');
  validate(req.body, { name: 'required|max:120', email: 'email|max:191', phone: 'phone', date: 'required|date', from_time: 'required', to_time: 'required', notes: 'max:1000', service_name: 'max:150' });
  if (!req.body.email && !req.body.phone) fail(422, 'Please leave an e-mail or phone number');
  needsTerms(v, req.body);
  await guardEmail(req.body.email);
  const slot = (await freeSlots(v, req.body.date)).find((s) => s.from === req.body.from_time && s.to === req.body.to_time);
  if (!slot) fail(422, 'This time is no longer available, please pick another slot');
  const a = v.appointment_settings || {};
  const price = a.paid ? Number(a.price || 0) : 0;
  const all = await usersettings.full(v.user_id);
  const methods = price > 0 ? usersettings.methodsOf(all) : [];
  if (methods.length && !methods.some((m) => m.id === req.body.method)) fail(422, 'Please choose how you want to pay', { method: 'Please choose how you want to pay' });
  const ap = await M.Appointment.create({ vcard_id: v.id, name: req.body.name, email: req.body.email || null, phone: req.body.phone || null, date: req.body.date, from_time: slot.from, to_time: slot.to, notes: req.body.notes || null, service_name: req.body.service_name || null, amount: price });
  mail.sendTemplate('appointment_booked', v.user.email, { customer: ap.name, date: ap.date, time: `${ap.from_time} - ${ap.to_time}`, vcard: v.name, notes: ap.notes || '' }).catch(() => {});
  webhooks.emit(v.user_id, 'appointment.created', { card: { id: v.id, name: v.name, alias: v.url_alias }, appointment: { id: ap.id, name: ap.name, email: ap.email, phone: ap.phone, date: ap.date, from: ap.from_time, to: ap.to_time, notes: ap.notes, service: ap.service_name } });
  extras.slack('appointment', `New appointment on ${ap.date} ${ap.from_time} for ${v.name}`);
  if (methods.length) {
    let out;
    try {
      out = await userpay.begin(v, { kind: 'appointment', appointment_id: ap.id, item_name: `Appointment ${ap.date} ${ap.from_time}${ap.service_name ? ` (${ap.service_name})` : ''}`.slice(0, 190), quantity: 1, unit_price: price, amount: price, currency_code: currencyFor(all), customer_name: ap.name, customer_email: ap.email, customer_phone: ap.phone, notes: ap.notes }, req.body.method);
    } catch (e) { await ap.destroy(); throw e; } // the slot is free again when the payment page could not be opened
    if (out.url) return res.status(201).json({ message: 'Opening the payment page...', pay_url: out.url });
    return res.status(201).json({ message: 'Your appointment request was sent. Please pay as described below; it is confirmed once the payment is received.', guide: out.guide || '' });
  }
  res.status(201).json({ message: 'Your appointment request was sent. You will receive a confirmation soon.' });
}));

api.post('/stores/:alias/subscribe', formLimiter, wrap(async (req, res) => {
  const st = await M.WhatsappStore.findOne({ where: { url_alias: req.params.alias, status: true }, attributes: ['id', 'extras'] });
  if (!st || !st.extras?.newsletter_popup) fail(404, 'Not found');
  validate(req.body, { email: 'required|email|max:191' }, { email: 'E-mail address' });
  await guardEmail(req.body.email);
  await M.StoreSubscriber.findOrCreate({ where: { store_id: st.id, email: String(req.body.email).toLowerCase() } });
  res.status(201).json({ message: 'Thank you for subscribing!' });
}));

/* ------------------------------------------- buy a product on a profile */
api.post('/vcards/:alias/orders', orderLimiter, wrap(async (req, res) => {
  const v = await liveVcard(req.params.alias);
  await cardfeatures.need(v, 'products');
  validate(req.body, { product_id: 'required|integer', customer_name: 'required|max:120', customer_email: 'email|max:191', customer_phone: 'phone', customer_address: 'max:500', notes: 'max:1000', quantity: 'integer|minv:1|maxv:99', method: 'required' },
    { product_id: 'Product', customer_name: 'Name', customer_email: 'E-mail address', customer_phone: 'Phone number', customer_address: 'Address', method: 'Payment method' });
  if (!req.body.customer_email && !req.body.customer_phone) fail(422, 'Please leave an e-mail address or phone number', { customer_phone: 'Please leave an e-mail address or phone number' });
  await guardEmail(req.body.customer_email);
  const pr = await M.VcardProduct.findOne({ where: { id: req.body.product_id, vcard_id: v.id } });
  if (!pr || pr.price === null || Number(pr.price) <= 0) fail(404, 'This product cannot be ordered online');
  if (pr.in_stock === false) fail(422, 'This product is out of stock');
  const all = await usersettings.full(v.user_id);
  const qty = Math.min(99, Math.max(1, parseInt(req.body.quantity, 10) || 1));
  const out = await userpay.begin(v, { kind: 'product', product_id: pr.id, item_name: pr.name, quantity: qty, unit_price: Number(pr.price), amount: Math.round(Number(pr.price) * qty * 100) / 100, currency_code: String(pr.currency_code || currencyFor(all)).toUpperCase().slice(0, 10), customer_name: req.body.customer_name, customer_email: req.body.customer_email || null, customer_phone: req.body.customer_phone || null, customer_address: req.body.customer_address || null, notes: req.body.notes || null }, req.body.method);
  extras.slack('store_order', `New product order ${out.order.order_number} on ${v.name}`);
  if (out.url) return res.status(201).json({ message: 'Opening the payment page...', pay_url: out.url, order: out.order.order_number });
  userpay.notify(out.order, 'placed').catch(() => {});
  res.status(201).json({ message: `Order ${out.order.order_number} received. Please pay as described below.`, guide: out.guide || '', order: out.order.order_number });
}));

/* -------------------------------------------------- WhatsApp store API */
api.post('/stores/:alias/orders', orderLimiter, wrap(async (req, res) => {
  const st = await M.WhatsappStore.findOne({ where: { url_alias: req.params.alias, status: true }, include: [{ model: M.User, attributes: ['email', 'is_active', 'org_status'] }] });
  if (!st || !isLive(st.user)) fail(404, 'Store not found');
  validate(req.body, { customer_name: 'required|max:120', customer_phone: 'required|phone', customer_address: 'max:500', notes: 'max:500', delivery_type: 'in:delivery,takeaway' });
  const type = req.body.delivery_type || (st.delivery_enabled ? 'delivery' : 'takeaway');
  if ((type === 'delivery' && !st.delivery_enabled) || (type === 'takeaway' && !st.takeaway_enabled)) fail(422, 'This option is not available');
  if (type === 'delivery' && !String(req.body.customer_address || '').trim()) fail(422, 'Validation failed', { customer_address: 'Please enter your delivery address' });
  const lines = (Array.isArray(req.body.items) ? req.body.items : []).slice(0, 50).map((x) => ({ id: Number(x.product_id), qty: Math.min(99, Math.max(1, parseInt(x.qty, 10) || 1)) })).filter((x) => x.id);
  if (!lines.length) fail(422, 'Your cart is empty');
  const products = await M.StoreProduct.findAll({ where: { id: lines.map((l) => l.id), store_id: st.id, status: true } });
  const items = [];
  for (const l of lines) {
    const p = products.find((x) => x.id === l.id);
    if (!p) continue;
    if (p.stock !== null && p.stock < l.qty) fail(422, `Only ${p.stock} left of ${p.name}`);
    items.push({ product_id: p.id, name: p.name, qty: l.qty, price: Number(p.sale_price ?? p.price) });
  }
  if (!items.length) fail(422, 'These products are no longer available');
  const subtotal = Math.round(items.reduce((n, i) => n + i.price * i.qty, 0) * 100) / 100;
  const delivery = type === 'delivery' ? Number(st.delivery_charge || 0) : 0;
  const order = await M.StoreOrder.create({
    store_id: st.id, order_number: `WS-${dayjs().format('YYMMDD')}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`,
    customer_name: req.body.customer_name, customer_phone: req.body.customer_phone, customer_address: req.body.customer_address || null,
    delivery_type: type, items, subtotal, delivery_charge: delivery, total: subtotal + delivery, notes: req.body.notes || null,
  });
  for (const i of items) await M.StoreProduct.decrement('stock', { by: i.qty, where: { id: i.product_id, stock: { [Op.ne]: null } } });
  const cur = st.currency_icon || '';
  const msg = [`*New order ${order.order_number}*`, '', ...items.map((i) => `• ${i.qty} x ${i.name} - ${cur}${(i.price * i.qty).toFixed(2)}`), '',
    `Subtotal: ${cur}${subtotal.toFixed(2)}`, delivery ? `Delivery: ${cur}${delivery.toFixed(2)}` : null, `*Total: ${cur}${(subtotal + delivery).toFixed(2)}*`, '',
    `Name: ${order.customer_name}`, `Phone: ${order.customer_phone}`, type === 'delivery' ? `Address: ${order.customer_address}` : 'Pick-up: Take-away', order.notes ? `Notes: ${order.notes}` : null].filter((x) => x !== null).join('\n');
  mail.sendTemplate('store_order', st.user.email, { order: order.order_number, total: `${cur}${Number(order.total).toFixed(2)}`, store: st.name, customer: order.customer_name }).catch(() => {});
  extras.slack('store_order', `New WhatsApp store order ${order.order_number} (${cur}${Number(order.total).toFixed(2)}) on ${st.name}`);
  res.status(201).json({ message: 'Order created', order_number: order.order_number, whatsapp_url: `https://wa.me/${`${st.region_code || ''}${st.whatsapp_number}`.replace(/\D/g, '')}?text=${encodeURIComponent(msg)}` });
}));

/* ======================================================= profile pages */
/* the demo people shown on template previews (the picker clients choose from): Pakistani names, cities, numbers and businesses.
   Each template shows one of them, always the same one, so the gallery looks varied. */
const DEMO_PEOPLE = [
  { first: 'Sarah', last: 'Malik', job: 'Interior Designer', company: 'Malik Interiors', city: 'DHA Phase 6, Karachi', phone: '3001234567', site: 'malikinteriors.com.pk', about: 'I design warm, practical homes and offices across Karachi. Let’s plan your space together.', services: [['Home Interiors', 'Complete design for apartments and bungalows.'], ['Office Fit-outs', 'Modern, budget-friendly workspaces.']], by: ['Hamza Tariq', 'Sarah transformed our flat, delivered on time and within budget.'] },
  { first: 'Zayn', last: 'Ahmed', job: 'Software Engineer', company: 'TechNova Solutions', city: 'Gulberg III, Lahore', phone: '3211234567', site: 'technova.com.pk', about: 'I build web and mobile apps for growing Pakistani businesses. Happy to talk about your idea.', services: [['Web Development', 'Fast, secure websites and web apps.'], ['Mobile Apps', 'Android and iOS apps for your customers.']], by: ['Usman Ali', 'Zayn understood our needs and shipped a great product.'] },
  { first: 'Rayaan', last: 'Khan', job: 'Real Estate Consultant', company: 'Khan Estates', city: 'F-7 Markaz, Islamabad', phone: '3331234567', site: 'khanestates.com.pk', about: 'Buying, selling and renting in Islamabad and Rawalpindi, with honest advice at every step.', services: [['Property Sales', 'Plots, houses and apartments in prime areas.'], ['Rentals', 'Verified homes and offices for rent.']], by: ['Bilal Ahmed', 'Rayaan found us the perfect house in just two weeks.'] },
  { first: 'Ayaan', last: 'Siddiqui', job: 'Digital Marketing Lead', company: 'Pixel Perfect Agency', city: 'Clifton, Karachi', phone: '3451234567', site: 'pixelperfect.pk', about: 'We help Pakistani brands grow online with ads, social media and search that bring real customers.', services: [['Social Media', 'Content and campaigns that get noticed.'], ['Google & Meta Ads', 'Ads that bring leads, not just clicks.']], by: ['Fatima Noor', 'Our sales doubled in three months with Ayaan’s team.'] },
  { first: 'Ibrahim', last: 'Qureshi', job: 'Chartered Accountant', company: 'Qureshi & Associates', city: 'Model Town, Lahore', phone: '3001237654', site: 'qureshiassociates.com.pk', about: 'Tax, audit and business advice for companies and individuals, with clear and timely service.', services: [['Tax Returns', 'FBR filing for individuals and companies.'], ['Audit & Accounts', 'Bookkeeping and annual audits.']], by: ['Saad Mehmood', 'Professional and always on time. Highly recommended.'] },
  { first: 'Zara', last: 'Hussain', job: 'Fashion Designer', company: 'Zara Couture', city: 'Bahria Town, Rawalpindi', phone: '3121234567', site: 'zaracouture.pk', about: 'Bridal and formal wear with a modern Pakistani touch, made to measure for your special day.', services: [['Bridal Wear', 'Custom lehngas, gharara and sharara.'], ['Formal Wear', 'Eid and party outfits, stitched to fit.']], by: ['Hira Aslam', 'My wedding dress was exactly what I dreamed of.'] },
  { first: 'Maya', last: 'Sheikh', job: 'Dentist', company: 'Smile Care Clinic', city: 'Johar Town, Lahore', phone: '3151234567', site: 'smilecare.com.pk', about: 'Gentle, modern dental care for the whole family. Book a check-up and keep your smile healthy.', services: [['Check-ups & Cleaning', 'Regular care for healthy teeth.'], ['Braces & Whitening', 'Straighter, brighter smiles.']], by: ['Ayesha Khan', 'Painless treatment and very friendly staff.'] },
  { first: 'Aaliyah', last: 'Raza', job: 'Wedding Photographer', company: 'Aaliyah Raza Photography', city: 'Hayatabad, Peshawar', phone: '3461234567', site: 'aaliyahraza.pk', about: 'Natural, candid photos and films of your biggest day, for weddings, mehndi and engagements.', services: [['Wedding Coverage', 'Full-day photo and video.'], ['Pre-wedding Shoots', 'Relaxed shoots in beautiful locations.']], by: ['Mariam Shah', 'The photos captured every emotion perfectly.'] },
  { first: 'Sophia', last: 'Iqbal', job: 'Corporate Lawyer', company: 'Iqbal Law Associates', city: 'I-8 Markaz, Islamabad', phone: '3011234567', site: 'iqballaw.com.pk', about: 'Company registration, contracts and dispute resolution for businesses of every size.', services: [['Company Registration', 'SECP, NTN and compliance.'], ['Contracts & Disputes', 'Clear agreements and strong representation.']], by: ['Omar Farooq', 'Sophia handled our case with great care and skill.'] },
  { first: 'Hamza', last: 'Chaudhry', job: 'Chief Executive Officer', company: 'Chaudhry Group', city: 'Blue Area, Islamabad', phone: '3001239988', site: 'chaudhrygroup.com.pk', about: 'Leading a growing Pakistani business across trading, logistics and technology. Open to partnerships and speaking invitations.', services: [['Business Consulting', 'Strategy and growth for established companies.'], ['Partnerships', 'Joint ventures across trading and logistics.']], by: ['Bilal Mirza', 'A clear thinker who delivers what he promises.'] },
  { first: 'Jasmine', last: 'Farooq', job: 'Boutique Owner', company: 'Jasmine’s Boutique', city: 'D Ground, Faisalabad', phone: '3211239876', site: 'jasmineboutique.pk', about: 'Ready-to-wear and unstitched collections, delivered across Pakistan. Visit us or order on WhatsApp.', services: [['Ready-to-Wear', 'New arrivals every week.'], ['Unstitched Fabric', 'Lawn, cotton and festive collections.']], by: ['Noor Fatima', 'Lovely quality and quick delivery to Karachi.'] },
];
/** the same template always shows the same demo person */
const BY_PROFESSION = [[/ceo|cxo|executive|chief|founder|managing director/i, 'Chief Executive Officer'], [/doctor|dental|dentist|medic|clinic|health|nurse|pharma/i, 'Dentist'], [/law|legal|advoc/i, 'Corporate Lawyer'], [/account|finance|tax|audit|bank/i, 'Chartered Accountant'], [/real estate|property|realtor/i, 'Real Estate Consultant'], [/photo/i, 'Wedding Photographer'], [/fashion|tailor|couture/i, 'Fashion Designer'], [/boutique|retail|shop|store/i, 'Boutique Owner'], [/software|developer|engineer|tech|it\b/i, 'Software Engineer'], [/market|agency|social media|influenc/i, 'Digital Marketing Lead'], [/interior|architect|design/i, 'Interior Designer']];
const demoFor = (slug, profession) => {
  const hit = BY_PROFESSION.find(([re]) => re.test(String(profession || '')));
  const match = hit && DEMO_PEOPLE.find((d) => d.job === hit[1]);
  return match || DEMO_PEOPLE[[...String(slug)].reduce((a, c) => a + c.charCodeAt(0), 0) % DEMO_PEOPLE.length];
};
const sampleFor = (d) => ({
  url_alias: 'preview', profile_image: '/brand/sample-portrait.svg', name: `${d.first} ${d.last}`, first_name: d.first, last_name: d.last, occupation: d.job, company: d.company,
  description: d.about, email: `${d.first.toLowerCase()}@${d.site}`, phone: d.phone, region_code: '92', location: d.city, is_verified: true, show_qr_code: false, enable_enquiry_form: true, sticky_bar: false,
  social_links: { website: `https://${d.site}`, linkedin: 'https://linkedin.com', instagram: 'https://instagram.com', facebook: 'https://facebook.com', whatsapp: `https://wa.me/92${d.phone}` },
  custom_links: [{ label: 'Our Website', url: `https://${d.site}`, desc: 'Services, prices and past work' }, { label: 'Book an appointment', url: `https://wa.me/92${d.phone}`, desc: 'Message us on WhatsApp', badge: 'New', icon: 'ri-calendar-event-line', featured: true }],
  business_hours: Object.fromEntries(['mon', 'tue', 'wed', 'thu', 'fri', 'sat'].map((k) => [k, { open: true, from: '10:00', to: k === 'fri' ? '14:00' : '19:00' }])),
  sections: {}, theme: {},
});
const setCsp = (res) => res.set('Content-Security-Policy', vcardCsp(res.locals.nonce, clientUrl));

pages.get('/t/preview/:slug', wrap(async (req, res) => {
  const tpl = await M.Template.findOne({ where: { slug: req.params.slug } }) || TEMPLATES.find((t) => t.slug === req.params.slug);
  if (!tpl) fail(404, 'Not found');
  const s = await settings.all();
  const demo = demoFor(req.params.slug, tpl.profession); const SAMPLE = sampleFor(demo);
  const services = demo.services.map(([name, description]) => ({ name, description }));
  const testimonials = [{ name: demo.by[0], description: demo.by[1] }];
  res.set('X-Robots-Tag', 'noindex').set('Cache-Control', 'private, max-age=300'); // the admin template grid opens dozens of these at once; a repeat visit reuses them
  setCsp(res);
  // ?full=1 shows the quick-action bar and a sample gallery (the picker thumbnails leave them out)
  const full = req.query.full === '1';
  const gallery = full ? Array.from({ length: 6 }, (_, i) => ({ image: '/brand/sample-portrait.svg', caption: `Sample ${i + 1}` })) : [];
  res.send(render({ v: { ...SAMPLE, sticky_bar: full, menu_pages: full ? ['/brand/sample-portrait.svg', '/brand/sample-portrait.svg', '/brand/sample-portrait.svg'] : [], menu_desc: 'Biryani, karahi and family deals', social_links: { ...SAMPLE.social_links, telegram: 'https://t.me/example' }, theme: req.query.primary ? { primary: `#${String(req.query.primary).replace(/[^0-9a-f]/gi, '')}` } : {} }, template: tpl, services, gallery, testimonials, app: s, appUrl, nonce: res.locals.nonce }));
}));

const unlockSig = (v) => crypto.createHmac('sha256', jwtSecret).update(`${v.id}:${v.password}`).digest('hex').slice(0, 32);
const recentViews = new Map(); // ip+vcard -> timestamp (de-duplicate view counting)
const BOT = /bot|crawl|spider|preview|facebookexternalhit|whatsapp|slurp|curl|wget/i;

const visitorHash = (req) => crypto.createHash('sha256').update(`${req.ip}:${jwtSecret}`).digest('hex');
const deviceOf = (ua) => (/mobile|android|iphone/i.test(ua) ? 'mobile' : /ipad|tablet/i.test(ua) ? 'tablet' : 'desktop');

/** a visitor action on a card (analytics): anonymous, bots are ignored */
function countEvent(req, v, type, label) {
  const ua = String(req.get('user-agent') || '');
  if (BOT.test(ua) || !analytics.ACTIONS.includes(type)) return;
  M.VcardEvent.create({ vcard_id: v.id, type, label: label ? String(label).slice(0, 80) : null, visitor: visitorHash(req), device: deviceOf(ua) }).catch(() => {});
}

function countView(req, v) {
  const ua = String(req.get('user-agent') || '');
  if (BOT.test(ua)) return;
  const ipHash = visitorHash(req);
  const key = `${v.id}:${ipHash}`;
  const now = Date.now();
  if (recentViews.get(key) > now - 30 * 60 * 1000) return;
  recentViews.set(key, now);
  if (recentViews.size > 50000) recentViews.clear();
  const device = deviceOf(ua);
  M.Vcard.increment('views', { where: { id: v.id } }).catch(() => {});
  M.VcardView.create({ vcard_id: v.id, ip_hash: ipHash, user_agent: ua.slice(0, 255), referrer: String(req.get('referer') || '').slice(0, 255), device, ...analytics.trackingOf(req.query) }).catch(() => {});
}

async function findVcard(alias) {
  if (!/^[a-z0-9][a-z0-9-_]{1,79}$/i.test(alias) || RESERVED.has(alias.toLowerCase())) return null;
  const v = await M.Vcard.findOne({ where: { url_alias: alias.toLowerCase() }, include: [M.Template, { model: M.User, attributes: ['id', 'is_active', 'org_status'] }] });
  if (!v || !v.status || !isLive(v.user)) return null;
  return v;
}

/* plan checks are cached for a minute to keep the page instant */
const planCache = new Map();
async function planGate(v) {
  const hit = planCache.get(`${v.user_id}:${v.id}`);
  if (hit && hit.t > Date.now() - 60_000) return hit.reason;
  let reason = null;
  const sub = await links.subFor(v); // a card attached to a managed link follows that link's own plan and expiry
  if (!sub || new Date(sub.ends_at) < new Date()) reason = 'This card is currently unavailable.';
  else if (sub.plan?.no_of_visitors) {
    const ids = (await M.Vcard.findAll({ where: { user_id: v.user_id }, attributes: ['id'], raw: true })).map((x) => x.id);
    const used = await M.VcardView.count({ where: { vcard_id: ids, created_at: { [Op.gte]: extras.periodStart(sub) } } });
    if (used >= sub.plan.no_of_visitors) reason = 'This card has reached its visitor limit for now. Please try again later.';
  }
  planCache.set(`${v.user_id}:${v.id}`, { t: Date.now(), reason });
  if (planCache.size > 20000) planCache.clear();
  return reason;
}

const locked = (req, v) => v.password && req.cookies[`vc_unlock_${v.id}`] !== unlockSig(v);
/** password protection only counts while the plan includes it */
const lockedBy = async (req, v) => !!v.password && !!(await cardfeatures.featuresOf(v)).password && locked(req, v);

async function vcardPage(req, res, v) {
  const s = await settings.all();
  setCsp(res);
  const reason = await planGate(v);
  if (reason) return res.status(503).send(renderUnavailable({ v, app: s, reason }));
  if ((await lockedBy(req, v))) return res.send(renderLocked({ v, app: s, nonce: res.locals.nonce }));
  const [services, gallery, testimonials, products, blogs, pageList] = await Promise.all([
    M.VcardService.findAll({ where: { vcard_id: v.id }, order: [['sort', 'ASC'], ['id', 'ASC']] }),
    M.VcardGallery.findAll({ where: { vcard_id: v.id }, limit: 60 }),
    M.VcardTestimonial.findAll({ where: { vcard_id: v.id }, limit: 20 }),
    M.VcardProduct.findAll({ where: { vcard_id: v.id }, order: [['sort', 'ASC'], ['id', 'ASC']], limit: 60 }),
    M.VcardBlog.findAll({ where: { vcard_id: v.id, status: true }, attributes: ['title', 'slug', 'image', 'created_at'], order: [['id', 'DESC']], limit: 6 }),
    M.VcardPage.findAll({ where: { vcard_id: v.id, status: true }, attributes: ['title', 'slug'], order: [['id', 'ASC']] }),
  ]);
  countView(req, v);
  res.set('Cache-Control', 'no-cache');
  if (v.custom_code_enabled && v.custom_code && (await customCodeAllowed(v))) {
    // own design: shown in a sandboxed frame (opaque origin: its scripts can never touch this site's cookies or APIs)
    res.set('Content-Security-Policy', `default-src 'none'; frame-src 'self'; style-src 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src 'self' data:; frame-ancestors 'self' ${clientUrl}`);
    return res.send(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(v.name)}</title><meta name="description" content="${esc(v.description || v.occupation || '')}"><link rel="icon" href="${esc(s.favicon || '/brand/favicon.svg')}"><style>html,body{margin:0;height:100%}iframe{border:0;width:100%;height:100%;display:block}</style></head><body><iframe src="/c/${esc(v.url_alias)}" title="${esc(v.name)}" sandbox="allow-scripts allow-forms allow-popups allow-popups-to-escape-sandbox allow-modals allow-downloads" allow="clipboard-write; web-share"></iframe></body></html>`);
  }
  const payMethods = await usersettings.methods(v.user_id).catch(() => []);
  const store = v.extras?.store_id ? await M.WhatsappStore.findOne({ where: { id: v.extras.store_id, user_id: v.user_id, status: true }, attributes: ['name', 'url_alias', 'slogan', 'logo', 'cover_image'] }) : null;
  const f = await cardfeatures.featuresOf(v);
  const part = cardfeatures.restrictParts({ services, gallery, testimonials, products, blogs, pages: pageList }, f);
  res.send(render({ v: cardfeatures.restrictCard(v.toJSON(), f), template: v.template, ...part, pages: part.pages, app: s, appUrl, nonce: res.locals.nonce, payMethods, store: f.whatsapp_store ? store : null }));
}

async function customCodeAllowed(v) {
  const sub = await links.subFor(v);
  return !!sub?.plan?.features?.custom_code;
}
/* the owner's own HTML/CSS/JS, served with a CSP sandbox (unique origin) so it cannot read cookies or call the API */
pages.get('/c/:alias', wrap(async (req, res, next) => {
  const v = await findVcard(req.params.alias);
  if (!v || !v.custom_code_enabled || !v.custom_code || !(await customCodeAllowed(v))) return next();
  if ((await lockedBy(req, v))) return res.redirect(302, `/${v.url_alias}`);
  const vals = { name: [v.first_name, v.last_name].filter(Boolean).join(' ') || v.name, first_name: v.first_name, last_name: v.last_name, occupation: v.occupation, company: v.company, email: v.email, phone: v.phone ? `+${v.region_code || ''}${v.phone}` : '', location: v.location, description: v.description, profile_image: v.profile_image ? `${appUrl}${v.profile_image}` : '', cover_image: v.cover_image ? `${appUrl}${v.cover_image}` : '', vcf_url: `${appUrl}/${v.url_alias}/contact.vcf`, card_url: `${appUrl}/${v.url_alias}` };
  const html = String(v.custom_code).replace(/\{\{\s*(\w+)\s*\}\}/g, (m, k) => (k in vals ? esc(vals[k] ?? '') : m));
  res.set('Content-Security-Policy', "sandbox allow-scripts allow-forms allow-popups allow-popups-to-escape-sandbox allow-modals allow-downloads; default-src * data: blob: 'unsafe-inline' 'unsafe-eval'; frame-ancestors 'self'");
  res.set('X-Robots-Tag', 'noindex').set('Cache-Control', 'no-cache');
  res.type('html').send(/<html[\s>]/i.test(html) ? html : `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head><body>${html}</body></html>`);
}));

/* custom domains: an approved domain serves its profile at "/" */
const appHost = new URL(appUrl).hostname;
async function customDomain(req, res, next) {
  const host = String(req.hostname || '').toLowerCase();
  if (!host || host === appHost || host === 'localhost' || host.endsWith('.up.railway.app') || /^[\d.]+$/.test(host)) return next();
  if (req.path.startsWith('/api') || req.path.startsWith('/uploads') || req.path.startsWith('/vendor') || req.path.startsWith('/brand') || req.path === '/sw.js') return next();
  const v = await M.Vcard.findOne({ where: { custom_domain: host, custom_domain_status: 'approved' }, include: [M.Template, { model: M.User, attributes: ['id', 'is_active', 'org_status'] }] }).catch(() => null);
  if (!v || !v.status || !isLive(v.user)) return next();
  if (req.path === '/' || req.path === `/${v.url_alias}`) return vcardPage(req, res, v).catch(next);
  return next();
}

/* sitemap + robots */
pages.get('/sitemap.xml', wrap(async (_req, res) => {
  const [vcards, blogs, stores] = await Promise.all([
    M.Vcard.findAll({ where: { status: true, password: null }, attributes: ['url_alias', 'updated_at'], limit: 45000 }),
    M.FrontBlog.findAll({ where: { status: true }, attributes: ['slug', 'updated_at'] }),
    M.WhatsappStore.findAll({ where: { status: true }, attributes: ['url_alias', 'updated_at'] }),
  ]);
  const u = (loc, d) => `<url><loc>${appUrl}${loc}</loc>${d ? `<lastmod>${dayjs(d).format('YYYY-MM-DD')}</lastmod>` : ''}</url>`;
  const body = ['/', '/directory', '/blog', '/terms-conditions', '/privacy-policy'].map((x) => u(x)).join('')
    + vcards.map((v) => u(`/${v.url_alias}`, v.updated_at)).join('') + blogs.map((b) => u(`/blog/${b.slug}`, b.updated_at)).join('') + stores.map((st) => u(`/s/${st.url_alias}`, st.updated_at)).join('');
  res.type('application/xml').send(`<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${body}</urlset>`);
}));
pages.get('/robots.txt', (_req, res) => res.type('text/plain').send(`User-agent: *\nDisallow: /admin\nDisallow: /user\nDisallow: /api\nSitemap: ${appUrl}/sitemap.xml\n`));

/* WhatsApp store pages */
pages.get('/s/:alias', wrap(async (req, res, next) => {
  const st = await M.WhatsappStore.findOne({ where: { url_alias: String(req.params.alias).toLowerCase(), status: true }, include: [{ model: M.User, attributes: ['is_active', 'org_status'] }] });
  if (!st || !isLive(st.user)) return next();
  const [categories, products] = await Promise.all([
    M.StoreCategory.findAll({ where: { store_id: st.id }, order: [['sort', 'ASC'], ['id', 'ASC']] }),
    M.StoreProduct.findAll({ where: { store_id: st.id, status: true }, order: [['sort', 'ASC'], ['id', 'ASC']] }),
  ]);
  M.WhatsappStore.increment('views', { where: { id: st.id } }).catch(() => {});
  setCsp(res);
  res.send(renderStore({ st, categories, products, app: await settings.all(), nonce: res.locals.nonce, appUrl }));
}));
pages.get('/s/:alias/qr.png', wrap(async (req, res, next) => {
  const st = await M.WhatsappStore.findOne({ where: { url_alias: String(req.params.alias).toLowerCase(), status: true }, attributes: ['url_alias'] });
  if (!st) return next();
  res.set('Content-Type', 'image/png').set('Cache-Control', 'public, max-age=3600').send(await QRCode.toBuffer(`${appUrl}/s/${st.url_alias}`, { width: 360, margin: 1 }));
}));
pages.get('/s/:alias/manifest.webmanifest', wrap(async (req, res, next) => {
  const st = await M.WhatsappStore.findOne({ where: { url_alias: String(req.params.alias).toLowerCase(), status: true } });
  if (!st || !st.extras?.pwa) return next();
  const app = await settings.all(); const icon = st.logo || app.favicon || '/brand/favicon.svg';
  res.type('application/manifest+json').send(JSON.stringify({ name: st.name, short_name: st.name.slice(0, 12), start_url: `/s/${st.url_alias}`, scope: `/s/${st.url_alias}`, display: 'standalone', background_color: '#ffffff', theme_color: /^#[0-9a-f]{6}$/i.test(st.theme?.primary || '') ? st.theme.primary : '#6d5dfc', icons: [{ src: icon, sizes: '192x192', purpose: 'any' }, { src: icon, sizes: '512x512', purpose: 'any' }] }));
}));
pages.get('/s/:alias/:page', wrap(async (req, res, next) => {
  if (!['terms', 'privacy', 'refund', 'shipping'].includes(req.params.page)) return next();
  const st = await M.WhatsappStore.findOne({ where: { url_alias: String(req.params.alias).toLowerCase(), status: true } });
  const key = { terms: 'terms', privacy: 'privacy', refund: 'refund_policy', shipping: 'shipping_policy' }[req.params.page];
  if (!st || !st[key]) return next();
  res.send(renderStorePage({ st, title: { terms: 'Terms & Conditions', privacy: 'Privacy Policy', refund: 'Refund & Cancellation', shipping: 'Shipping & Delivery' }[req.params.page], html: st[key] }));
}));

/* ------------------------------------------------------- contact tags (/tag/{code}): reach the owner without seeing their number */
const contactTags = require('../services/contacttags');
const { renderTag, renderInactive, renderManage } = require('../views/tag');
const tagLimiter = rateLimit({ windowMs: 10 * 60 * 1000, limit: 8, standardHeaders: true, legacyHeaders: false, message: { message: 'Too many messages from this device, please try again later.' } });
const tagScans = new Map(); // ip+tag -> timestamp (one scan counted per minute)
const tagOf = async (code) => (/^[A-Z2-9]{6,12}$/.test(String(code).toUpperCase()) ? M.ContactTag.findOne({ where: { code: String(code).toUpperCase() } }) : null);
const tagHeaders = (res) => { res.set('X-Robots-Tag', 'noindex, nofollow'); res.set('Cache-Control', 'no-store'); setCsp(res); };

pages.get('/tag/:code', wrap(async (req, res) => {
  const [tag, app] = [await tagOf(req.params.code), await settings.all()];
  tagHeaders(res);
  if (!tag || !tag.status) return res.status(404).send(renderInactive({ app, appUrl }));
  const key = `${req.ip}|${tag.id}`;
  if (!BOT.test(req.get('user-agent') || '') && Date.now() - (tagScans.get(key) || 0) > 60000) { tagScans.set(key, Date.now()); if (tagScans.size > 5000) tagScans.clear(); M.ContactTag.increment('scans', { where: { id: tag.id } }).catch(() => {}); }
  res.send(renderTag({ tag, app, appUrl, nonce: res.locals.nonce }));
}));

pages.get('/tag/:code/qr.png', wrap(async (req, res) => {
  const tag = await tagOf(req.params.code);
  if (!tag) return res.status(404).end();
  const png = await QRCode.toBuffer(contactTags.url(tag), { width: 640, margin: 2, errorCorrectionLevel: 'M' });
  res.set('Content-Type', 'image/png').set('Cache-Control', 'public, max-age=86400').send(png);
}));

/** a visitor's message or call-back request: stored, then relayed to the owner (the number is never returned) */
pages.post('/tag/:code/send', tagLimiter, async (req, res, next) => {
  // errors here are JSON (the tag page's script reads them), not the HTML error page
  try { await sendToTagOwner(req, res); } catch (e) { if (e && e.status) return res.status(e.status).json({ message: e.message }); next(e); }
});
const sendToTagOwner = async (req, res) => {
  const tag = await tagOf(req.params.code);
  if (!tag || !tag.status) fail(404, 'This tag is not active');
  const b = req.body || {};
  if (b.website) return res.json({ message: 'Sent.' }); // honeypot
  const type = b.type === 'callback' ? 'callback' : 'message';
  const phone = contactTags.cleanPhone(b.phone);
  const text = String(b.text || '').trim().slice(0, 500);
  const name = String(b.name || '').trim().slice(0, 80);
  if (type === 'callback' && !contactTags.validPhone(phone)) fail(422, 'Please enter your phone number so the owner can call you back.');
  if (type === 'message' && !text) fail(422, 'Please write a short message.');
  if (phone && !contactTags.validPhone(phone)) fail(422, 'That phone number does not look right.');
  const recent = await M.ContactTagMessage.count({ where: { contact_tag_id: tag.id, created_at: { [Op.gte]: new Date(Date.now() - 3600 * 1000) } } });
  if (recent >= 10) fail(429, 'This tag has received many messages in the last hour. Please try again later.');
  const to_role = b.to_role === 'emergency' && tag.emergency_phone ? 'emergency' : 'owner';
  const msg = await M.ContactTagMessage.create({ contact_tag_id: tag.id, to_role, type, name: name || null, phone: phone || null, text: text || null, ip: req.ip });
  const { delivery } = await contactTags.notify(tag, { to_role, type, name, phone, text });
  await msg.update({ delivery });
  const alerted = Object.values(delivery).includes('sent');
  res.json({ delivered: alerted, message: alerted ? (type === 'callback' ? 'Done. The owner has been asked to call you back.' : 'Sent. The owner has been notified.') : 'Your message was saved, but we could not alert the owner right now. Please try again in a little while.' });
};

/* the owner's secret page */
const manageTag = async (req, res) => {
  const tag = await tagOf(req.params.code);
  const k = req.method === 'POST' ? req.body?.k : req.query.k;
  if (!tag || !contactTags.sameToken(k, tag.manage_token)) { tagHeaders(res); return res.status(404).send(renderInactive({ app: await settings.all(), appUrl })); }
  return tag;
};
pages.get('/tag/:code/manage', wrap(async (req, res) => {
  const tag = await manageTag(req, res); if (!tag || res.headersSent) return;
  tagHeaders(res);
  const messages = await M.ContactTagMessage.findAll({ where: { contact_tag_id: tag.id }, order: [['id', 'DESC']], limit: 20 });
  res.send(renderManage({ tag, messages, app: await settings.all(), appUrl, nonce: res.locals.nonce, saved: req.query.saved === '1' }));
}));
pages.post('/tag/:code/manage', formLimiter, wrap(async (req, res) => {
  const tag = await manageTag(req, res); if (!tag || res.headersSent) return;
  const b = req.body; const str = (v, n) => String(v || '').trim().slice(0, n) || null;
  const phone = contactTags.cleanPhone(b.owner_phone); const ephone = contactTags.cleanPhone(b.emergency_phone);
  const email = str(b.owner_email, 191);
  let error = null;
  if (!phone && !email) error = 'Add your phone number or your e-mail, so people can reach you.';
  else if (phone && !contactTags.validPhone(phone)) error = 'Your phone number does not look right.';
  else if (ephone && !contactTags.validPhone(ephone)) error = 'The emergency phone number does not look right.';
  else if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) error = 'Enter a valid e-mail address.';
  if (error) {
    tagHeaders(res);
    const messages = await M.ContactTagMessage.findAll({ where: { contact_tag_id: tag.id }, order: [['id', 'DESC']], limit: 20 });
    return res.status(422).send(renderManage({ tag, messages, app: await settings.all(), appUrl, nonce: res.locals.nonce, error }));
  }
  await tag.update({
    label: str(b.label, 80), kind: contactTags.KINDS.includes(b.kind) ? b.kind : 'other', public_note: str(b.public_note, 300), owner_name: str(b.owner_name, 120), owner_phone: phone || null, owner_email: email,
    emergency_name: str(b.emergency_name, 120), emergency_phone: ephone || null, notify_whatsapp: b.notify_whatsapp === '1', notify_sms: b.notify_sms === '1', notify_email: b.notify_email === '1', status: b.status === '1',
  });
  res.redirect(303, `/tag/${tag.code}/manage?k=${tag.manage_token}&saved=1`);
}));

pages.get('/:alias', wrap(async (req, res, next) => {
  const v = await findVcard(req.params.alias);
  if (!v) return next();
  await vcardPage(req, res, v);
}));

/* sub pages: blog post, custom page, terms, privacy */
async function subPage(req, res, next, build) {
  const v = await findVcard(req.params.alias);
  if (!v) return next();
  const s = await settings.all();
  setCsp(res);
  if (await planGate(v)) return res.status(503).send(renderUnavailable({ v, app: s }));
  if ((await lockedBy(req, v))) return res.redirect(302, `/${v.url_alias}`);
  const data = await build(v);
  if (!data) return next();
  res.send(renderSubPage({ v, template: v.template, app: s, appUrl, nonce: res.locals.nonce, ...data }));
}
pages.get('/:alias/blog/:slug', wrap((req, res, next) => subPage(req, res, next, async (v) => {
  if (!(await cardfeatures.featuresOf(v)).blog) return null;
  const b = await M.VcardBlog.findOne({ where: { vcard_id: v.id, slug: req.params.slug, status: true } });
  return b && { title: b.title, bodyHtml: b.description, image: b.image, date: b.created_at };
})));
pages.get('/:alias/p/:slug', wrap((req, res, next) => subPage(req, res, next, async (v) => {
  if (!(await cardfeatures.featuresOf(v)).custom_pages) return null;
  const pg = await M.VcardPage.findOne({ where: { vcard_id: v.id, slug: req.params.slug, status: true } });
  return pg && { title: pg.title, bodyHtml: pg.content };
})));
pages.get('/:alias/:doc', wrap((req, res, next) => (!['terms', 'privacy'].includes(req.params.doc) ? next() : subPage(req, res, next, async (v) => {
  const html = req.params.doc === 'terms' ? v.terms_conditions : v.privacy_policy;
  return html && { title: req.params.doc === 'terms' ? 'Terms & Conditions' : 'Privacy Policy', bodyHtml: html };
}))));

pages.get('/:alias/manifest.webmanifest', wrap(async (req, res, next) => {
  const v = await findVcard(req.params.alias);
  if (!v || !v.pwa_enable || !(await cardfeatures.featuresOf(v)).pwa) return next();
  res.type('application/manifest+json').send(JSON.stringify(manifest(v, await settings.all())));
}));

pages.post('/:alias/unlock', formLimiter, express.urlencoded({ extended: false }), wrap(async (req, res, next) => {
  const v = await findVcard(req.params.alias);
  if (!v || !v.password) return next();
  if (!String(req.body.password || '').trim()) return res.status(422).send(renderLocked({ v, app: await settings.all(), error: 'Enter the card password', nonce: res.locals.nonce }));
  if (!(await bcrypt.compare(String(req.body.password || ''), v.password))) {
    return res.status(422).send(renderLocked({ v, app: await settings.all(), error: 'Incorrect password', nonce: res.locals.nonce }));
  }
  res.cookie(`vc_unlock_${v.id}`, unlockSig(v), { httpOnly: true, sameSite: 'lax', secure: isProd, maxAge: 12 * 3600 * 1000 });
  res.redirect(303, `/${v.url_alias}`);
}));

pages.get('/:alias/contact.vcf', wrap(async (req, res, next) => {
  const v = await findVcard(req.params.alias);
  if (!v || (await lockedBy(req, v))) return next();
  countEvent(req, v, 'save');
  res.set('Content-Type', 'text/vcard; charset=utf-8').set('Content-Disposition', `attachment; filename="${v.url_alias}.vcf"`).send(vcardFile(cardfeatures.restrictCard(v.toJSON(), await cardfeatures.featuresOf(v)), { appUrl }));
}));

pages.get('/:alias/wallet.pkpass', wrap(async (req, res, next) => {
  const v = await findVcard(req.params.alias);
  if (!v || (await lockedBy(req, v))) return next();
  let buf; try { buf = await wallet.applePass(v, appUrl); } catch (e) { if (e.status === 404) return next(); console.error('[wallet] apple:', e.message); return res.status(502).type('text').send('The Apple Wallet pass could not be created. Please try again later.'); }
  countEvent(req, v, 'save');
  res.set('Content-Type', 'application/vnd.apple.pkpass').set('Content-Disposition', `attachment; filename="${v.url_alias}.pkpass"`).set('Cache-Control', 'no-store').send(buf);
}));
pages.get('/:alias/wallet-google', wrap(async (req, res, next) => {
  const v = await findVcard(req.params.alias);
  if (!v || (await lockedBy(req, v))) return next();
  let url; try { url = await wallet.googleSaveUrl(v, appUrl); } catch (e) { if (e.status === 404) return next(); console.error('[wallet] google:', e.message); return res.status(502).type('text').send('The Google Wallet link could not be created. Please try again later.'); }
  countEvent(req, v, 'save');
  res.set('Cache-Control', 'no-store').redirect(302, url);
}));

/* the Wi-Fi QR code: phones join the network when they scan it (the card is public on purpose: so is this) */
const wifiEscape = (x) => String(x).replace(/([\\;,:"])/g, '\\$1');
pages.get('/:alias/wifi.svg', wrap(async (req, res, next) => {
  const v = await findVcard(req.params.alias);
  if (!v || (await lockedBy(req, v))) return next();
  const f = await cardfeatures.featuresOf(v); const w = v.extras?.wifi;
  if (!f.wifi || !w?.enabled || !w.ssid) return next();
  const text = `WIFI:T:${w.security === 'nopass' ? 'nopass' : w.security};S:${wifiEscape(w.ssid)};${w.security === 'nopass' ? '' : `P:${wifiEscape(w.password)};`}${w.hidden ? 'H:true;' : ''};`;
  res.set('Content-Type', 'image/svg+xml').set('Cache-Control', 'no-store').set('X-Robots-Tag', 'noindex').send(qrstyle.svg(text, { fg: '#111111', bg: '#ffffff', margin: 2, ec: 'M', size: 600 }));
}));
/* iPhone / iPad: a Wi-Fi configuration profile. Safari offers to install it and the phone joins the network (the only way a web page can do it) */
const xml = (x) => String(x).replace(/[<>&"']/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' }[c]));
const uuidFor = (s) => { const h = require('crypto').createHash('sha256').update(s).digest('hex'); return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`.toUpperCase(); };
pages.get('/:alias/wifi.mobileconfig', wrap(async (req, res, next) => {
  const v = await findVcard(req.params.alias);
  if (!v || (await lockedBy(req, v))) return next();
  const f = await cardfeatures.featuresOf(v); const w = v.extras?.wifi;
  if (!f.wifi || !w?.enabled || !w.ssid) return next();
  const enc = w.security === 'nopass' ? 'None' : w.security === 'WEP' ? 'WEP' : 'WPA';
  const id = `app.nfcprofile.wifi.${v.id}`;
  const body = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>PayloadContent</key><array><dict>
<key>AutoJoin</key><true/>
<key>EncryptionType</key><string>${enc}</string>
<key>HIDDEN_NETWORK</key>${w.hidden ? '<true/>' : '<false/>'}
<key>IsHotspot</key><false/>${enc === 'None' ? '' : `\n<key>Password</key><string>${xml(w.password)}</string>`}
<key>PayloadDescription</key><string>Joins the Wi-Fi network ${xml(w.ssid)}</string>
<key>PayloadDisplayName</key><string>Wi-Fi ${xml(w.ssid)}</string>
<key>PayloadIdentifier</key><string>${id}.network</string>
<key>PayloadType</key><string>com.apple.wifi.managed</string>
<key>PayloadUUID</key><string>${uuidFor(`${id}:network:${w.ssid}`)}</string>
<key>PayloadVersion</key><integer>1</integer>
<key>ProxyType</key><string>None</string>
<key>SSID_STR</key><string>${xml(w.ssid)}</string>
</dict></array>
<key>PayloadDescription</key><string>Wi-Fi ${xml(w.ssid)}</string>
<key>PayloadDisplayName</key><string>Wi-Fi ${xml(w.ssid)}</string>
<key>PayloadIdentifier</key><string>${id}</string>
<key>PayloadRemovalDisallowed</key><false/>
<key>PayloadType</key><string>Configuration</string>
<key>PayloadUUID</key><string>${uuidFor(`${id}:profile:${w.ssid}`)}</string>
<key>PayloadVersion</key><integer>1</integer>
</dict></plist>`;
  res.set('Content-Type', 'application/x-apple-aspen-config').set('Content-Disposition', 'attachment; filename="wifi.mobileconfig"').set('Cache-Control', 'no-store').set('X-Robots-Tag', 'noindex').send(body);
}));
pages.get('/:alias/qr.svg', wrap(async (req, res, next) => {
  const v = await findVcard(req.params.alias);
  if (!v) return next();
  const q = v.qr_settings || {}; const hex = (c) => /^#[0-9a-f]{6}$/i.test(c || '');
  res.set('Content-Type', 'image/svg+xml').set('Cache-Control', 'public, max-age=3600').send(qrstyle.svg(`${appUrl}/${v.url_alias}?via=qr`, { fg: hex(q.fg) ? q.fg : hex(v.theme?.primary) ? v.theme.primary : '#000000', bg: q.bg, margin: q.margin ?? 1, ec: q.ec, style: q.style, eye: q.eye, size: 480 }));
}));
pages.get('/:alias/qr.png', wrap(async (req, res, next) => {
  const v = await findVcard(req.params.alias);
  if (!v) return next();
  const q = v.qr_settings || {};
  if (qrstyle.isStyled(q)) return res.redirect(302, `/${encodeURIComponent(v.url_alias)}/qr.svg`);
  const png = await QRCode.toBuffer(`${appUrl}/${v.url_alias}?via=qr`, { width: 480, margin: q.margin ?? 1, errorCorrectionLevel: q.ec || 'M', color: { dark: /^#[0-9a-f]{6}$/i.test(q.fg || '') ? q.fg : /^#[0-9a-f]{6}$/i.test(v.theme?.primary || '') ? v.theme.primary : '#000000', light: /^#[0-9a-f]{6}$/i.test(q.bg || '') ? q.bg : '#ffffff' } });
  res.set('Content-Type', 'image/png').set('Cache-Control', 'public, max-age=3600').send(png);
}));

module.exports = { api, pages, customDomain };
