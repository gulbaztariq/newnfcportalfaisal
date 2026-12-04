/*
 * Stamp cards: a loyalty programme for restaurants and shops.
 * One programme per account. Customers join with a phone number and get a card on their phone (no app).
 * Staff add stamps on the counter page with a PIN; the owner can do everything from the dashboard.
 */
const crypto = require('crypto');
const dayjs = require('dayjs');
const { Op } = require('sequelize');
const config = require('../config');
const { HttpError } = require('../utils/http');
const M = () => require('../models');

const STAFF_HOURS = 12;

/** the ready-made card designs: the stamp icon, the reward icon and the suggested colour (the owner can still change the colour) */
const DESIGNS = {
  classic: { name: 'Classic', color: '#e11d48', icon: 'ri-check-line', gift: 'ri-gift-2-fill' },
  cafe: { name: 'Café', color: '#8a5a3c', icon: 'ri-cup-fill', gift: 'ri-gift-2-fill' },
  grill: { name: 'Grill', color: '#ea580c', icon: 'ri-fire-fill', gift: 'ri-restaurant-2-fill' },
  sweet: { name: 'Sweet', color: '#db2777', icon: 'ri-heart-3-fill', gift: 'ri-cake-3-fill' },
  fresh: { name: 'Fresh', color: '#16a34a', icon: 'ri-leaf-fill', gift: 'ri-gift-2-fill' },
};
const designOf = (p) => DESIGNS[p && p.design] ? p.design : 'classic';

const slugify = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40);
async function uniqueSlug(name, exceptId) {
  const base = slugify(name) || 'rewards';
  for (let i = 0; i < 50; i++) {
    const slug = i === 0 ? base : `${base}-${i + 1}`;
    const hit = await M().StampProgram.findOne({ where: { slug }, attributes: ['id'] });
    if (!hit || hit.id === exceptId) return slug;
  }
  return `${base}-${crypto.randomBytes(2).toString('hex')}`;
}

/* ------------------------------------------------------------ staff PIN */
const validPin = (pin) => /^\d{4,8}$/.test(String(pin || ''));
function hashPin(pin) {
  const salt = crypto.randomBytes(8).toString('hex');
  return `${salt}:${crypto.scryptSync(String(pin), salt, 24).toString('hex')}`;
}
function checkPin(pin, stored) {
  if (!stored || !validPin(pin)) return false;
  const [salt, hash] = String(stored).split(':');
  const got = crypto.scryptSync(String(pin), salt, 24);
  const want = Buffer.from(hash, 'hex');
  return got.length === want.length && crypto.timingSafeEqual(got, want);
}
const sign = (program, exp) => crypto.createHmac('sha256', config.jwtSecret).update(`stamps:${program.id}:${exp}:${String(program.pin_hash || '').slice(-12)}`).digest('hex').slice(0, 40);
/** a counter session: changing the PIN ends every open session */
const staffToken = (program) => { const exp = Date.now() + STAFF_HOURS * 3600 * 1000; return `${exp}.${sign(program, exp)}`; };
function staffOk(program, token) {
  const [exp, sig] = String(token || '').split('.');
  if (!exp || !sig || Number(exp) < Date.now()) return false;
  const want = sign(program, exp);
  return sig.length === want.length && crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(want));
}

/* ------------------------------------------------------------ customer limit (from the owner's plans) */
/** how many customers the owner's plans let register: Infinity when a plan has no limit; a running loyalty plan and a card plan that includes stamp cards both count, the roomier one wins */
async function customerLimit(userId) {
  const subs = require('./subscription');
  const limits = [];
  const loy = await subs.loyalty(userId);
  if (loy && loy.plan) limits.push(Number(loy.plan.max_customers) || 0);
  const cards = await subs.current(userId);
  if (cards && cards.plan && cards.plan.features && cards.plan.features.stamp_cards && new Date(cards.ends_at) >= new Date()) limits.push(Number(cards.plan.max_customers) || 0);
  if (!limits.length) return Infinity; // the feature came some other way (link plan): no cap
  return limits.some((l) => l === 0) ? Infinity : Math.max(...limits);
}
async function customerRoom(program) {
  const limit = await customerLimit(program.user_id);
  const used = await M().StampCustomer.count({ where: { program_id: program.id } });
  return { limit, used, full: used >= limit, left: limit === Infinity ? Infinity : Math.max(0, limit - used) };
}
const FULL_MESSAGE = 'This stamp card is not taking new customers right now. Please ask the staff.';
async function assertRoom(program) {
  if ((await customerRoom(program)).full) throw new HttpError(422, FULL_MESSAGE);
}

/* ------------------------------------------------------------ customers */
const cleanPhone = (raw, region = '92') => require('./messaging').normalizePhone(raw, region);
function phoneOrFail(raw) {
  const p = cleanPhone(raw);
  if (!/^\d{10,15}$/.test(p)) throw new HttpError(422, 'Enter a valid mobile number, like 0300 1234567', { phone: 'Enter a valid mobile number, like 0300 1234567' });
  return p;
}
async function findByPhone(program, raw) {
  const digits = String(raw || '').replace(/\D/g, '');
  if (digits.length < 4) return null;
  // the full number, or the last digits (what staff type fast at the counter, when only one customer ends that way)
  if (digits.length >= 10) return M().StampCustomer.findOne({ where: { program_id: program.id, phone: cleanPhone(raw) } });
  const rows = await M().StampCustomer.findAll({ where: { program_id: program.id, phone: { [Op.like]: `%${digits}` } }, limit: 2 });
  if (rows.length > 1) throw new HttpError(422, 'More than one customer ends with those digits. Type the full number.');
  return rows[0] || null;
}
/** the card these join details belong to, if there already is one (so a full programme still lets existing customers back in) */
async function findExisting(program, b) {
  try { return isCnicMode(program) ? await findByCnic(program, b.cnic) : await findByPhone(program, b.phone); } catch { return null; }
}
async function join(program, { name, phone }) {
  const p = phoneOrFail(phone);
  const n = String(name || '').trim().slice(0, 100);
  let c = await M().StampCustomer.findOne({ where: { program_id: program.id, phone: p } });
  if (c) { if (n && !c.name) await c.update({ name: n }); return { customer: c, created: false }; }
  await assertRoom(program);
  c = await M().StampCustomer.create({ program_id: program.id, phone: p, name: n || null, token: crypto.randomBytes(18).toString('hex') });
  await M().StampEvent.create({ program_id: program.id, customer_id: c.id, type: 'join', qty: 0, by: 'system' });
  return { customer: c, created: true };
}

async function checkCooldown(program, customer) {
  if (program.cooldown_minutes > 0 && customer.last_stamp_at) {
    const wait = dayjs(customer.last_stamp_at).add(program.cooldown_minutes, 'minute').diff(dayjs(), 'minute', true);
    if (wait > 0) throw new HttpError(422, `This customer was stamped a moment ago. Please wait ${Math.ceil(wait)} more minute${Math.ceil(wait) === 1 ? '' : 's'}.`);
  }
}
/** give stamps; a customer who has just been stamped has to wait the cool-down (it stops double stamping on one bill) */
async function addStamps(program, customer, qty, { by = 'staff', note } = {}) {
  const n = Math.min(Math.max(parseInt(qty, 10) || 1, 1), by === 'owner' ? 50 : program.max_per_visit || 1);
  if (by === 'staff') await checkCooldown(program, customer);
  const total = customer.stamps + n;
  await customer.update({ stamps: total, total_stamps: customer.total_stamps + n, rewards_earned: customer.rewards_redeemed + Math.floor(total / program.stamps_required), last_stamp_at: new Date() });
  await M().StampEvent.create({ program_id: program.id, customer_id: customer.id, type: 'stamp', qty: n, by, note: note ? String(note).slice(0, 200) : null });
  return { added: n, reward_ready: available(program, customer) > 0 };
}
/** rewards a customer can claim now: stamps beyond the ones already spent on redeemed rewards */
const available = (program, c) => Math.max(0, Math.floor(c.stamps / program.stamps_required));
async function redeem(program, customer, { by = 'staff', note } = {}) {
  if (!available(program, customer)) throw new HttpError(422, `This customer needs ${program.stamps_required - customer.stamps} more stamp${program.stamps_required - customer.stamps === 1 ? '' : 's'} for the reward.`);
  await customer.update({ stamps: customer.stamps - program.stamps_required, rewards_redeemed: customer.rewards_redeemed + 1 }); // rewards_earned stays: it already counted this one
  await M().StampEvent.create({ program_id: program.id, customer_id: customer.id, type: 'redeem', qty: program.stamps_required, by, note: note ? String(note).slice(0, 200) : null });
}
/** the owner fixes a mistake: sets the current stamps */
async function adjust(program, customer, stamps, note) {
  const to = Math.min(Math.max(parseInt(stamps, 10) || 0, 0), 999);
  await M().StampEvent.create({ program_id: program.id, customer_id: customer.id, type: 'adjust', qty: to - customer.stamps, by: 'owner', note: note ? String(note).slice(0, 200) : null });
  await customer.update({ stamps: to, rewards_earned: Math.max(customer.rewards_earned, customer.rewards_redeemed + Math.floor(to / program.stamps_required)) });
}


/* ------------------------------------------------------------ CNIC + e-mail identity (id_mode = cnic) */
const OTP_MINUTES = 10, OTP_TRIES = 5, OTP_SENDS = 5;
const hmac = (s) => crypto.createHmac('sha256', config.jwtSecret).update(s).digest('hex');
const cnicDigits = (raw) => String(raw || '').replace(/\D/g, '');
function cnicOrFail(raw) {
  const d = cnicDigits(raw);
  if (d.length !== 13) throw new HttpError(422, 'Enter the 13-digit CNIC number, like 35202-1234567-1', { cnic: 'Enter the 13-digit CNIC number, like 35202-1234567-1' });
  return d;
}
const cnicHash = (program, digits) => hmac(`cnic:${program.id}:${digits}`);
function emailOrFail(raw) {
  const e = String(raw || '').trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e) || e.length > 190) throw new HttpError(422, 'Enter a valid e-mail address', { email: 'Enter a valid e-mail address' });
  return e;
}
const isCnicMode = (program) => program.id_mode === 'cnic';
const findByCnic = (program, raw) => M().StampCustomer.findOne({ where: { program_id: program.id, cnic_hash: cnicHash(program, cnicOrFail(raw)) } });

/** create (or return the existing) CNIC card. The e-mail is the one the codes go to */
async function joinCnic(program, { name, cnic, email, phone }) {
  const d = cnicOrFail(cnic); const e = emailOrFail(email); const h = cnicHash(program, d);
  const n = String(name || '').trim().slice(0, 100);
  if (!n) throw new HttpError(422, 'Enter the name on the CNIC', { name: 'Enter the name on the CNIC' });
  let c = await M().StampCustomer.findOne({ where: { program_id: program.id, cnic_hash: h } });
  if (c) {
    // someone who knows a CNIC must not be able to fetch its card with a different e-mail
    if (c.email && c.email !== e) throw new HttpError(422, 'This CNIC already has a card with another e-mail. Please ask the staff for help.');
    return { customer: c, created: false };
  }
  let p = null;
  if (String(phone || '').trim()) {
    p = phoneOrFail(phone);
    if (await M().StampCustomer.findOne({ where: { program_id: program.id, phone: p }, attributes: ['id'] })) throw new HttpError(422, 'This mobile number is already used on another card', { phone: 'This mobile number is already used on another card' });
  }
  await assertRoom(program);
  c = await M().StampCustomer.create({ program_id: program.id, phone: p || `x${h.slice(0, 18)}`, name: n, email: e, cnic_hash: h, cnic_last4: d.slice(-4), token: crypto.randomBytes(18).toString('hex') });
  await M().StampEvent.create({ program_id: program.id, customer_id: c.id, type: 'join', qty: 0, by: 'system' });
  return { customer: c, created: true };
}

/* one-time e-mail codes */
const codeHash = (nonce, code) => `${nonce}:${hmac(`otp:${nonce}:${code}`)}`;
const ACTIONS = { join: 'create your stamp card', stamp: 'get your stamp', redeem: 'claim your reward' };
/** send a code. `customer` for stamp/redeem; `details` (name, cnic, email, phone) for join */
async function sendOtp(program, { purpose, customer, details }) {
  const email = customer ? customer.email : emailOrFail(details.email);
  if (!email) throw new HttpError(422, 'This customer has no e-mail on file. Ask the owner to add it.');
  const since = dayjs().subtract(OTP_MINUTES, 'minute').toDate();
  const recent = await M().StampOtp.count({ where: { program_id: program.id, email, created_at: { [Op.gte]: since } } });
  if (recent >= OTP_SENDS) throw new HttpError(429, 'Too many codes were sent to this e-mail. Please wait a few minutes.');
  await M().StampOtp.update({ used: true }, { where: { program_id: program.id, email, purpose, used: false } }); // only the newest code works
  const code = String(crypto.randomInt(0, 1000000)).padStart(6, '0');
  const nonce = crypto.randomBytes(6).toString('hex');
  let payload = null;
  if (purpose === 'join') payload = JSON.stringify({ name: String(details.name || '').trim().slice(0, 100), cnic: cnicOrFail(details.cnic), email, phone: details.phone || '' });
  const row = await M().StampOtp.create({ program_id: program.id, customer_id: customer ? customer.id : null, purpose, email, code_hash: codeHash(nonce, code), expires_at: dayjs().add(OTP_MINUTES, 'minute').toDate(), payload });
  try {
    await require('./mail').sendTemplate('stamp_code', email, { code, minutes: OTP_MINUTES, name: (customer ? customer.name : details.name) || 'there', program: program.name, action: ACTIONS[purpose] }, { ownerId: program.user_id });
  } catch (err) { await row.update({ used: true }); throw new HttpError(502, 'We could not send the e-mail. Please try again.'); }
  return { otp_id: row.id, email: maskEmail(email), minutes: OTP_MINUTES };
}
/** check a code once; a wrong code counts a try, five wrong tries kill it */
async function checkOtp(program, { otp_id, code, purpose, customer_id }) {
  const row = otp_id ? await M().StampOtp.findOne({ where: { id: otp_id, program_id: program.id, purpose } }) : null;
  const bad = () => new HttpError(422, 'That code is not right. Check the e-mail and try again.', { code: 'That code is not right. Check the e-mail and try again.' });
  if (!row || row.used || new Date(row.expires_at) < new Date()) throw new HttpError(422, 'This code has expired. Ask for a new one.', { code: 'This code has expired. Ask for a new one.' });
  if (customer_id && row.customer_id !== Number(customer_id)) throw bad();
  if (row.attempts >= OTP_TRIES) { await row.update({ used: true }); throw new HttpError(422, 'Too many wrong tries. Ask for a new code.', { code: 'Too many wrong tries. Ask for a new code.' }); }
  const [nonce, hash] = String(row.code_hash).split(':');
  const want = Buffer.from(codeHash(nonce, String(code || '').trim()).split(':')[1], 'hex'); const have = Buffer.from(hash, 'hex');
  if (!/^\d{6}$/.test(String(code || '').trim()) || want.length !== have.length || !crypto.timingSafeEqual(want, have)) { await row.increment('attempts'); throw bad(); }
  await row.update({ used: true });
  return row;
}
/** join step two: the code is right, so the card is created */
async function joinWithCode(program, { otp_id, code }) {
  const row = await checkOtp(program, { otp_id, code, purpose: 'join' });
  return joinCnic(program, JSON.parse(row.payload));
}

/* ------------------------------------------------------------ views */
const maskPhone = (p) => (p && /^\d+$/.test(String(p)) ? `${'•'.repeat(Math.max(0, String(p).length - 4))}${String(p).slice(-4)}` : '');
const maskEmail = (e) => { const [u, d] = String(e || '').split('@'); return d ? `${u.slice(0, 2)}${'•'.repeat(Math.max(2, u.length - 2))}@${d}` : ''; };
/** what identifies a customer on screen: the masked CNIC in CNIC mode, the masked mobile number otherwise */
const ident = (program, c) => (program.id_mode === 'cnic' ? `CNIC •••••••••${c.cnic_last4 || '••••'}` : maskPhone(c.phone));
/** what the customer's own card page may show */
const cardView = (program, c) => ({
  name: c.name, phone: ident(program, c), stamps: available(program, c) ? program.stamps_required : c.stamps,
  rewards_ready: available(program, c), required: program.stamps_required, rewards_redeemed: c.rewards_redeemed, total_stamps: c.total_stamps,
});
const programView = (p) => ({ design: designOf(p), id_mode: p.id_mode || 'phone', name: p.name, slug: p.slug, reward: p.reward, stamps_required: p.stamps_required, color: p.color, logo: p.logo, message: p.message, terms: p.terms });

/** the programme is live only while its owner's plan still includes stamp cards */
async function liveProgram(slug) {
  const program = await M().StampProgram.findOne({ where: { slug: String(slug || '').toLowerCase() } });
  if (!program || !program.status) return null;
  const { featuresOf } = require('../routes/user/helpers');
  const f = await featuresOf({ user: { id: program.user_id } });
  return f.stamp_cards ? program : null;
}

module.exports = { findExisting, customerLimit, customerRoom, assertRoom, FULL_MESSAGE, DESIGNS, designOf, checkCooldown, cnicOrFail, cnicHash, emailOrFail, isCnicMode, findByCnic, joinCnic, sendOtp, checkOtp, joinWithCode, maskEmail, ident, slugify, uniqueSlug, validPin, hashPin, checkPin, staffToken, staffOk, phoneOrFail, findByPhone, join, addStamps, redeem, adjust, available, cardView, programView, liveProgram, maskPhone, cleanPhone };
