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
async function join(program, { name, phone }) {
  const p = phoneOrFail(phone);
  const n = String(name || '').trim().slice(0, 100);
  let c = await M().StampCustomer.findOne({ where: { program_id: program.id, phone: p } });
  if (c) { if (n && !c.name) await c.update({ name: n }); return { customer: c, created: false }; }
  c = await M().StampCustomer.create({ program_id: program.id, phone: p, name: n || null, token: crypto.randomBytes(18).toString('hex') });
  await M().StampEvent.create({ program_id: program.id, customer_id: c.id, type: 'join', qty: 0, by: 'system' });
  return { customer: c, created: true };
}

/** give stamps; a customer who has just been stamped has to wait the cool-down (it stops double stamping on one bill) */
async function addStamps(program, customer, qty, { by = 'staff', note } = {}) {
  const n = Math.min(Math.max(parseInt(qty, 10) || 1, 1), by === 'owner' ? 50 : program.max_per_visit || 1);
  if (by === 'staff' && program.cooldown_minutes > 0 && customer.last_stamp_at) {
    const wait = dayjs(customer.last_stamp_at).add(program.cooldown_minutes, 'minute').diff(dayjs(), 'minute', true);
    if (wait > 0) throw new HttpError(422, `This customer was stamped a moment ago. Please wait ${Math.ceil(wait)} more minute${Math.ceil(wait) === 1 ? '' : 's'}.`);
  }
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

/* ------------------------------------------------------------ views */
const maskPhone = (p) => (p ? `${'•'.repeat(Math.max(0, String(p).length - 4))}${String(p).slice(-4)}` : '');
/** what the customer's own card page may show */
const cardView = (program, c) => ({
  name: c.name, phone: maskPhone(c.phone), stamps: available(program, c) ? program.stamps_required : c.stamps,
  rewards_ready: available(program, c), required: program.stamps_required, rewards_redeemed: c.rewards_redeemed, total_stamps: c.total_stamps,
});
const programView = (p) => ({ name: p.name, slug: p.slug, reward: p.reward, stamps_required: p.stamps_required, color: p.color, logo: p.logo, message: p.message, terms: p.terms });

/** the programme is live only while its owner's plan still includes stamp cards */
async function liveProgram(slug) {
  const program = await M().StampProgram.findOne({ where: { slug: String(slug || '').toLowerCase() } });
  if (!program || !program.status) return null;
  const { featuresOf } = require('../routes/user/helpers');
  const f = await featuresOf({ user: { id: program.user_id } });
  return f.stamp_cards ? program : null;
}

module.exports = { slugify, uniqueSlug, validPin, hashPin, checkPin, staffToken, staffOk, phoneOrFail, findByPhone, join, addStamps, redeem, adjust, available, cardView, programView, liveProgram, maskPhone, cleanPhone };
