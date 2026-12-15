/*
 * Managed links. A super admin generates a link (kind: redirect | vcard | review) with its own plan, usually while creating an order.
 * Nothing is attached to anyone yet: whoever opens the link first lands on a claim page, confirms an e-mail with a one-time code
 * and (for a business card) adds the profile details; the link then belongs to that e-mail. One link belongs to one e-mail, one
 * e-mail can own many links. The owner (or an admin) can reset a link back to "unclaimed" or move it to another e-mail, and is
 * asked whether the data goes with it or is wiped.
 */
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const dayjs = require('dayjs');
const { Op } = require('sequelize');
const M = require('../models');
const { jwtSecret } = require('../config');
const { HttpError, fail } = require('../utils/http');
const shortlinks = require('./shortlinks');
const subscription = require('./subscription');
const settings = require('./settings');
const mail = require('./mail');

const KINDS = ['redirect', 'vcard', 'review'];
const KIND_LABEL = { redirect: 'Redirect link', vcard: 'Business card', review: 'Review link' };
const OTP_MINUTES = 10;
const COOLDOWN_S = 45;
const MAX_ATTEMPTS = 5;
const REVIEW_HOST = /^https:\/\/(www\.)?(google\.[a-z.]{2,8}|g\.page|maps\.app\.goo\.gl|goo\.gl|search\.google\.com|maps\.google\.[a-z.]{2,8})(\/|$)/i;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

const cleanEmail = (e) => String(e || '').trim().toLowerCase();
const errs = (field, message) => fail(422, 'Validation failed', { [field]: message });

/** unclaimed | active | paused | expired | details_pending | legacy (a link made before this feature: old behaviour) */
function stateOf(link) {
  if (!link.kind) return 'legacy';
  if (!link.claimed_at) return 'unclaimed';
  if (!link.status) return 'paused';
  if (link.expires_at && new Date(link.expires_at) < new Date()) return 'expired';
  if (link.details_pending) return 'details_pending';
  return 'active';
}

/** the person a link was made for, when the title is their name (links made from an order are titled with the full name) */
const GENERIC_TITLE = /^(order\b|business card|redirect link|review link)/i;
const holderOf = (link) => { const t = String(link?.title || '').replace(/\s+/g, ' ').trim(); return t && !GENERIC_TITLE.test(t) ? t.slice(0, 100) : ''; };

/**
 * A link made the old way from an order page (it has the order, no kind, nothing attached yet; pre-printed tag batches are left alone) becomes a business-card link the first time somebody opens it,
 * so the visitor gets the e-mail + code screen instead of "not activated". It gets the cheapest active plan, like a first card would.
 */
async function adoptLegacy(link) {
  if (!link || !link.nfc_order_id || link.kind || link.user_id || link.vcard_id || link.claimed_at || link.target_type !== 'unassigned' || link.target_url || !link.status) return link;
  const plan = await M.Plan.findOne({ where: { status: true, kind: 'cards' }, order: [['price', 'ASC'], ['id', 'ASC']], attributes: ['id'] });
  await link.update({ kind: 'vcard', plan_id: plan ? plan.id : null });
  return link;
}

/* ------------------------------------------------------------------ generating */
function checkDestination(kind, url, { required = false } = {}) {
  const u = String(url || '').trim();
  if (!u) { if (required) errs('url', kind === 'review' ? 'Paste the Google review link' : 'Enter the web address this link should open'); return ''; }
  if (u.length > 1000 || !/^https?:\/\/[^\s]+$/i.test(u)) errs('url', 'Enter a full web address starting with https://');
  if (kind === 'review' && !REVIEW_HOST.test(u)) errs('url', 'Use the Google review link of your business (it starts with https://search.google.com/ or https://g.page/)');
  return u;
}

/** Check a link request (type and plan) before anything is created, so an order never ends up without the link it was meant to have. */
async function checkSpec({ kind, planId, names }) {
  cleanNames(names);
  if (!KINDS.includes(kind)) errs('link', 'Choose a link type');
  const plan = planId && kind !== 'redirect' ? await M.Plan.findOne({ where: { id: planId, status: true }, attributes: ['id'] }) : null; // a redirect link has no plan; a review link may have one
  if (!plan && kind === 'vcard') errs('link_plan_id', 'Choose a plan for this link');
}

/** Create `qty` unclaimed links. `ordered_for` is only a reference to the customer; the owner is whoever claims the link. */
/** the full names typed for a product's links (one person = one link); empty when the caller only gave a count */
function cleanNames(names) {
  if (!Array.isArray(names)) return null;
  const out = names.map((x) => String(x ?? '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, 100));
  if (!out.length || out.length > 200) errs('names', 'Add between 1 and 200 people');
  if (out.some((x) => !x)) errs('names', 'Enter the full name of every person');
  return out;
}

async function generate({ kind, planId, qty = 1, names, templateId, presetUrl, orderedFor, orderId, title }) {
  if (!KINDS.includes(kind)) errs('kind', 'Choose a link type');
  const who = cleanNames(names);
  const n = who ? who.length : Math.min(200, Math.max(1, parseInt(qty, 10) || 1));
  // a review link may have no plan (it then never expires); a business card or a redirect link needs one
  const plan = planId && kind !== 'redirect' ? await M.Plan.findOne({ where: { id: planId, status: true } }) : null;
  if (!plan && kind === 'vcard') errs('plan_id', 'Choose a plan for this link');
  let template = null;
  if (kind === 'vcard' && templateId) {
    template = await M.Template.findOne({ where: { id: templateId, status: true } });
    if (!template) errs('template_id', 'This template is not available');
  }
  const preset = kind === 'vcard' ? '' : checkDestination(kind, presetUrl);
  if (orderedFor && !(await M.User.findOne({ where: { id: orderedFor, role: 'user' }, attributes: ['id'] }))) errs('user_id', 'User not found');
  const out = [];
  for (let i = 0; i < n; i += 1) {
    out.push(await M.ShortLink.create({
      code: await shortlinks.uniqueCode(M), title: String(who ? who[i] : title || KIND_LABEL[kind]).slice(0, 150), target_type: 'unassigned', kind, plan_id: plan ? plan.id : null,
      template_id: template?.id || null, preset_url: preset || null, ordered_for: orderedFor || null, nfc_order_id: orderId || null,
    }));
  }
  return out;
}

/* ------------------------------------------------------------------ one-time codes */
const hashOf = (linkId, email, purpose, code) => crypto.createHmac('sha256', jwtSecret).update(`${linkId}:${email}:${purpose}:${code}`).digest('hex');

/** E-mail a 6-digit code for `purpose` to `email`. Only the newest code works. */
async function startOtp(link, email, purpose, payload = {}, action = 'confirm') {
  email = cleanEmail(email);
  if (!EMAIL.test(email)) errs('email', 'Enter a valid e-mail address');
  if (!(await mail.isConfigured())) fail(503, 'E-mail is not set up on this server yet, so codes cannot be sent. Please contact the administrator.');
  const last = await M.LinkOtp.findOne({ where: { link_id: link.id, email, purpose, used_at: null }, order: [['id', 'DESC']] });
  if (last) {
    const wait = Math.ceil((new Date(last.created_at).getTime() + COOLDOWN_S * 1000 - Date.now()) / 1000);
    if (wait > 0) throw new HttpError(429, `Please wait ${wait} seconds before asking for another code`);
  }
  await M.LinkOtp.destroy({ where: { link_id: link.id, email, purpose } }); // earlier codes stop working at once
  const code = String(crypto.randomInt(0, 1000000)).padStart(6, '0');
  await M.LinkOtp.create({ link_id: link.id, email, purpose, code_hash: hashOf(link.id, email, purpose, code), expires_at: dayjs().add(OTP_MINUTES, 'minute').toDate(), payload });
  try {
    const info = await mail.sendTemplate('link_code', email, { code, minutes: OTP_MINUTES, action, link: shortlinks.shortUrl(link.code) });
    // say what the mail server answered, so a code that never arrives can be traced (accepted / rejected / the server's own reply)
    console.log('[mail] link code to', email, 'accepted:', JSON.stringify(info?.accepted || []), 'rejected:', JSON.stringify(info?.rejected || []), 'reply:', String(info?.response || '').slice(0, 160));
    if ((info?.rejected || []).length) throw Object.assign(new Error(`the mail server refused ${email}`), { code: 'REJECTED' });
  } catch (e) {
    // say what the mail server answered in the server log, and tell the visitor plainly (the code row is removed so a retry is not blocked by the cool-down)
    console.error('[mail] link code to', email, 'failed:', e.code || '', e.responseCode || '', e.message);
    await M.LinkOtp.destroy({ where: { link_id: link.id, email, purpose } });
    throw new HttpError(502, 'We could not send the e-mail right now. Please try again in a minute, or contact support.');
  }
  return { sent_to: email, minutes: OTP_MINUTES };
}

/** Verify a code. Burns it after 5 wrong tries and after success. Returns the payload stored with it. */
async function checkOtp(link, email, purpose, code) {
  email = cleanEmail(email);
  const bad = () => errs('code', 'The code is invalid or has expired');
  const row = await M.LinkOtp.findOne({ where: { link_id: link.id, email, purpose, used_at: null }, order: [['id', 'DESC']] });
  if (!row || new Date(row.expires_at) < new Date()) bad();
  const given = hashOf(link.id, email, purpose, String(code || '').trim());
  const ok = given.length === row.code_hash.length && crypto.timingSafeEqual(Buffer.from(given), Buffer.from(row.code_hash));
  if (!ok) {
    const attempts = (row.attempts || 0) + 1;
    if (attempts >= MAX_ATTEMPTS) await row.destroy(); else await row.update({ attempts });
    bad();
  }
  await row.update({ used_at: new Date() });
  return row.payload || {};
}

/* ------------------------------------------------------------------ accounts and cards */
async function ensureUser(email) {
  email = cleanEmail(email);
  let user = await M.User.scope('withSecrets').findOne({ where: { email } });
  if (user) {
    if (user.role !== 'user') errs('email', 'This e-mail belongs to a staff account. Use a customer e-mail address.');
    if (!user.is_active || user.org_status === 'blocked') errs('email', 'This account is not active. Please contact support.');
    return user;
  }
  const name = email.split('@')[0].replace(/[^a-zA-Z0-9]+/g, ' ').trim().slice(0, 60) || 'Customer';
  user = await M.User.create({
    first_name: name, last_name: '-', email, role: 'user', is_active: true, email_verified_at: new Date(),
    password: await bcrypt.hash(crypto.randomBytes(24).toString('hex'), 10), // signs in with the e-mailed code, can set a password later
    affiliate_code: crypto.randomBytes(5).toString('hex'),
  });
  return user;
}

const str = (x, n) => String(x ?? '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, n);
function cleanProfile(d = {}, fallbackName = '') {
  const [fn, ...ln] = String(fallbackName || '').split(/\s+/).filter(Boolean);
  const first = str(d.first_name, 100) || str(fn, 100); const last = str(d.last_name, 100) || (d.first_name ? '' : str(ln.join(' '), 100));
  if (!first) errs('first_name', 'Enter your first name');
  const phone = str(d.phone, 30);
  if (phone && !/^[0-9+()\-\s]{5,30}$/.test(phone)) errs('phone', 'Enter a valid phone number');
  return { first_name: first, last_name: last, job_title: str(d.job_title, 150) || null, company: str(d.company, 150) || null, phone: phone.replace(/\D/g, '') || null, region_code: str(d.region_code, 8).replace(/\D/g, '') || null };
}

/** the template a new card starts with: one of the plan's own templates (the preferred one if the plan has it, else the site default, else the first) */
async function startTemplate(plan, preferredId, defaultSlug) {
  const own = plan ? (await plan.getTemplates({ where: { status: true }, order: [['id', 'ASC']] })) : [];
  if (own.length) return own.find((t) => t.id === preferredId) || own.find((t) => t.slug === defaultSlug) || own[0];
  return (preferredId && (await M.Template.findOne({ where: { id: preferredId, status: true } })))
    || (await M.Template.findOne({ where: { slug: defaultSlug || 'vcard1', status: true } })) || (await M.Template.findOne({ where: { status: true }, order: [['id', 'ASC']] }));
}

async function createCard(link, user, details) {
  const p = cleanProfile(details, holderOf(link) || user.first_name);
  const s = await settings.all();
  const tpl = await startTemplate(link.plan_id ? await M.Plan.findByPk(link.plan_id) : null, link.template_id, s.default_vcard_template);
  if (!tpl) fail(503, 'No card template is available yet. Please contact the administrator.');
  const name = `${p.first_name} ${p.last_name}`.trim();
  return M.Vcard.create({
    name, url_alias: await require('./onboarding').freeAlias(name), template_id: tpl.id, user_id: user.id, ...p, email: user.email, occupation: p.job_title,
    theme: tpl.defaults || {}, sections: { contact: true, social: true, services: true, gallery: true, testimonials: true, hours: true, qr: true, enquiry: true },
  });
}

/** check the entered details without saving anything (so a typo never burns a one-time code) */
function validateDetails(link, details = {}) {
  if (link.kind === 'vcard') cleanProfile(details, holderOf(link) || 'Customer'); else checkDestination(link.kind, details.url || link.preset_url, { required: true });
}

/** apply what the owner entered for the link's kind (destination, or the profile for a card) */
async function applyDetails(link, user, details = {}) {
  const d = {};
  if (link.kind === 'vcard') {
    const card = await createCard(link, user, details);
    Object.assign(d, { target_type: 'vcard', vcard_id: card.id, target_url: null });
  } else {
    const url = checkDestination(link.kind, details.url || link.preset_url, { required: true });
    Object.assign(d, { target_type: 'url', target_url: url, vcard_id: null });
  }
  return d;
}

/* ------------------------------------------------------------------ claim */
async function claim(link, user, details) {
  if (stateOf(link) !== 'unclaimed') fail(409, 'This link has already been claimed.');
  const d = await applyDetails(link, user, details);
  const plan = link.plan_id ? await M.Plan.findByPk(link.plan_id) : null;
  await link.update({
    ...d, user_id: user.id, claimed_at: new Date(), claimed_email: user.email, details_pending: false, status: true, preset_url: null,
    expires_at: plan ? subscription.endDate(plan, new Date()) : null,
  });
  return link;
}

/** a link moved with its data wiped: the new owner adds the details first */
async function completeDetails(link, user, details) {
  if (link.user_id !== user.id || !link.details_pending) fail(422, 'Nothing to complete for this link');
  const d = await applyDetails(link, user, details);
  await link.update({ ...d, details_pending: false });
  return link;
}

/* ------------------------------------------------------------------ reset and move */
/** Back to unclaimed. keep = the previous owner keeps the card (now a normal card without this link) / the destination is remembered. wipe = deleted. */
async function reset(link, { wipe }) {
  if (stateOf(link) === 'unclaimed' || stateOf(link) === 'legacy') fail(422, 'This link is not attached to anyone.');
  const keepUrl = link.target_type === 'url' ? link.target_url : null;
  const cardId = link.vcard_id;
  await link.update({
    user_id: null, claimed_at: null, claimed_email: null, expires_at: null, status: true, details_pending: false, target_type: 'unassigned',
    vcard_id: null, target_url: null, preset_url: !wipe && keepUrl ? keepUrl : null,
  });
  if (wipe && cardId) { const card = await M.Vcard.findByPk(cardId); if (card) await card.destroy(); }
  return link;
}

/** Move to another e-mail. keep = the card/destination goes with it. wipe = deleted, the new owner adds the details first. */
async function transfer(link, toEmail, { wipe }) {
  if (stateOf(link) === 'unclaimed' || stateOf(link) === 'legacy') fail(422, 'This link is not attached to anyone, so it cannot be moved.');
  const to = await ensureUser(toEmail);
  if (to.id === link.user_id) errs('email', 'This link already belongs to that e-mail.');
  const cardId = link.vcard_id;
  const d = { user_id: to.id, claimed_email: to.email };
  if (link.kind === 'vcard' && cardId) {
    const card = await M.Vcard.findByPk(cardId);
    if (card && !wipe) {
      await card.update({ user_id: to.id, email: card.email === link.claimed_email ? to.email : card.email });
      await M.ShortLink.update({ user_id: to.id }, { where: { vcard_id: card.id, id: { [Op.ne]: link.id } } });
    } else {
      if (card) { await link.update({ vcard_id: null }); await card.destroy(); }
      Object.assign(d, { vcard_id: null, target_type: 'unassigned', details_pending: true });
    }
  } else if (wipe) Object.assign(d, { target_url: null, target_type: 'unassigned', details_pending: true });
  await link.update(d);
  return { link, to };
}

/* ------------------------------------------------------------------ plan per link */
/**
 * The plan to show for a person: their own subscription, otherwise the best plan among the card links they activated
 * (a user whose cards come from activated links has no subscription of their own, yet they are on a plan).
 */
async function userPlan(userId) {
  const own = await subscription.current(userId);
  if (own) return own;
  const rows = await M.ShortLink.findAll({ where: { user_id: userId, kind: 'vcard', plan_id: { [Op.ne]: null }, claimed_at: { [Op.ne]: null }, status: true } });
  let best = null;
  for (const l of rows) {
    if (l.expires_at && new Date(l.expires_at) < new Date()) continue;
    const plan = await M.Plan.findByPk(l.plan_id, { include: [M.Template] });
    if (plan && (!best || Number(plan.price) > Number(best.plan.price))) best = { plan, link: l };
  }
  if (!best) return null;
  return { plan: best.plan, plan_id: best.plan.id, status: 'active', starts_at: best.link.claimed_at, ends_at: best.link.expires_at || null, linked: true, link_id: best.link.id, user_id: userId };
}

/** The plan that applies to a card: the plan of the link it is attached to, otherwise its owner's subscription. */
async function subFor(v, userId) {
  if (v?.id) {
    const link = await M.ShortLink.findOne({ where: { vcard_id: v.id, kind: 'vcard', plan_id: { [Op.ne]: null }, claimed_at: { [Op.ne]: null } }, order: [['id', 'ASC']] });
    if (link) {
      const plan = await M.Plan.findByPk(link.plan_id, { include: [M.Template] });
      if (plan) return { plan, plan_id: plan.id, status: 'active', starts_at: link.claimed_at, ends_at: link.expires_at || dayjs().add(100, 'year').toDate(), linked: true, link_id: link.id, user_id: link.user_id };
    }
  }
  return subscription.current(userId || v?.user_id);
}

/** what a plan is for, so the claim page can say it: a loyalty card, a car sticker, a luggage tag, a Wi-Fi page, or a business card */
const BUSINESS_FEATURES = ['social_links', 'custom_links', 'products_services', 'gallery', 'testimonials', 'products', 'appointments', 'blog', 'custom_pages', 'menu', 'business_hours', 'enquiry_form', 'payment_links'];
function purposeOf(plan) {
  if (!plan) return 'card';
  if (plan.kind === 'loyalty') return 'loyalty';
  const f = plan.features || {};
  if (BUSINESS_FEATURES.some((k) => f[k])) return 'card';
  return (f.car_details && 'car') || (f.bag_details && 'bag') || (f.wifi && 'wifi') || 'card';
}

const publicInfo = async (link) => {
  const plan = link.plan_id ? await M.Plan.findByPk(link.plan_id, { attributes: ['id', 'name', 'kind', 'features'] }) : null;
  return {
  code: link.code, kind: link.kind, state: stateOf(link), kind_label: KIND_LABEL[link.kind] || null,
  plan: plan?.name || null, purpose: link.kind === 'vcard' ? purposeOf(plan) : null,
  needs: link.kind === 'vcard' ? 'profile' : 'url', preset_url: link.preset_url || null, holder: holderOf(link) || null, vcard_id: link.claimed_at ? link.vcard_id || null : null,
  };
};

module.exports = { purposeOf, startTemplate, userPlan, adoptLegacy, holderOf, cleanNames, checkSpec, validateDetails, KINDS, KIND_LABEL, OTP_MINUTES, stateOf, generate, startOtp, checkOtp, ensureUser, claim, completeDetails, reset, transfer, subFor, publicInfo, cleanEmail, checkDestination };
