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
  onyx: { name: 'Onyx Gold', color: '#b8892b', icon: 'ri-vip-diamond-fill', gift: 'ri-vip-crown-2-fill' },
  ivory: { name: 'Ivory', color: '#8b6b3e', icon: 'ri-star-s-fill', gift: 'ri-gift-2-fill' },
  royal: { name: 'Royal Navy', color: '#c9a227', icon: 'ri-vip-crown-fill', gift: 'ri-trophy-fill' },
  rose: { name: 'Rosé', color: '#b76e79', icon: 'ri-heart-3-fill', gift: 'ri-gift-2-fill' },
  emerald: { name: 'Emerald Luxe', color: '#d4af37', icon: 'ri-sparkling-2-fill', gift: 'ri-vip-diamond-fill' },
};
/* ---- card theme: the owner's own colours, font, corners, stamp shape and section order ---- */
const THEME_FONTS = {
  system: { name: 'Modern', css: "system-ui,-apple-system,'Segoe UI',Roboto,sans-serif" },
  rounded: { name: 'Friendly', css: "ui-rounded,'Nunito','Trebuchet MS',system-ui,sans-serif" },
  serif: { name: 'Classic serif', css: "Georgia,'Times New Roman',serif" },
  elegant: { name: 'Elegant', css: "'Palatino Linotype',Palatino,'Book Antiqua',Georgia,serif" },
  bold: { name: 'Bold', css: "'Arial Black','Helvetica Neue',Arial,sans-serif" },
  mono: { name: 'Typewriter', css: "ui-monospace,SFMono-Regular,Menlo,Consolas,monospace" },
};
const THEME_CORNERS = { sharp: '6px', soft: '16px', round: '26px' };
const THEME_STAMPS = { circle: '50%', rounded: '28%', square: '8%' };
const SECTIONS = { reward: 'Your reward', stamps: 'Stamp grid', nearby: 'Nearby reminder', who: 'Customer and rewards used', rules: 'Programme rules', terms: 'Terms', info: 'Contact details and feedback' };
const THEME_COLORS = ['bg', 'card', 'text', 'hero', 'hero_text'];
const HEX = /^#[0-9a-f]{6}$/i;
/** a clean theme from anything stored or sent; unknown values fall back to the default look. { errors } lists what was rejected. */
function normTheme(raw, errors) {
  let t = raw;
  if (typeof t === 'string') { try { t = JSON.parse(t); } catch { t = {}; } }
  if (!t || typeof t !== 'object') t = {};
  const bad = (k, m) => { if (errors) errors[k] = m; };
  const out = {};
  for (const k of THEME_COLORS) { const v = t[k]; if (v === undefined || v === null || v === '') out[k] = null; else if (HEX.test(String(v))) out[k] = String(v).toLowerCase(); else { out[k] = null; bad(k, 'Colour must look like #e11d48'); } }
  const pick = (k, set) => { const v = t[k]; if (v === undefined || v === null || v === '' || v === 'default') return 'default'; if (Object.prototype.hasOwnProperty.call(set, v)) return v; bad(k, 'Choose one of the listed options'); return 'default'; };
  out.font = pick('font', THEME_FONTS); out.corners = pick('corners', THEME_CORNERS); out.stamp = pick('stamp', THEME_STAMPS);
  const seen = new Set(); const sections = [];
  for (const x of Array.isArray(t.sections) ? t.sections : []) {
    const id = typeof x === 'string' ? x : x && x.id; const show = typeof x === 'string' ? true : !(x && (x.show === false || x.show === 'false' || x.show === 0));
    if (!Object.prototype.hasOwnProperty.call(SECTIONS, id)) { bad('sections', 'Unknown section'); continue; }
    if (seen.has(id)) continue;
    seen.add(id); sections.push({ id, show: id === 'stamps' ? true : show });
  }
  for (const id of Object.keys(SECTIONS)) if (!seen.has(id)) sections.push({ id, show: true });
  out.sections = sections;
  return out;
}
const themeOf = (p) => normTheme(p && p.theme);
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
const sign = (program, exp, sid, pinHash) => crypto.createHmac('sha256', config.jwtSecret).update(`stamps:${program.id}:${exp}:${sid}:${String(pinHash || '').slice(-12)}`).digest('hex').slice(0, 40);
/** a counter session: changing the PIN ends every open session. sid is the staff account, 0 for the shared PIN */
function staffToken(program, staff) {
  const exp = Date.now() + STAFF_HOURS * 3600 * 1000; const sid = staff ? staff.id : 0;
  return `${exp}.${sid}.${sign(program, exp, sid, staff ? staff.pin_hash : program.pin_hash)}`;
}
const SHARED = { id: 0, name: 'Counter', role: 'sales', branch: null };
/** who is at the counter: the staff account (or the shared PIN) a valid token belongs to, else null */
async function staffOk(program, token) {
  const [exp, sid, sig] = String(token || '').split('.');
  if (!exp || sid === undefined || !sig || Number(exp) < Date.now() || !/^\d+$/.test(sid)) return null;
  let who = SHARED; let pinHash = program.pin_hash;
  if (Number(sid) > 0) {
    const st = await M().StampStaff.findOne({ where: { id: Number(sid), program_id: program.id, active: true } });
    if (!st) return null;
    who = { id: st.id, name: st.name, role: st.role, branch: st.branch || null }; pinHash = st.pin_hash;
  }
  const want = sign(program, exp, sid, pinHash);
  return sig.length === want.length && crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(want)) ? who : null;
}
/** a PIN typed at the counter: a named staff account first, then the shared PIN */
async function staffLogin(program, pin) {
  if (!validPin(pin)) return null;
  const accounts = await M().StampStaff.findAll({ where: { program_id: program.id, active: true } });
  for (const a of accounts) if (checkPin(pin, a.pin_hash)) return { token: staffToken(program, a), who: { id: a.id, name: a.name, role: a.role, branch: a.branch || null } };
  if (checkPin(pin, program.pin_hash)) return { token: staffToken(program), who: SHARED };
  return null;
}
/** a PIN already used by the shared PIN or another staff account would make two people look like one */
async function pinTaken(program, pin, exceptId) {
  if (program.pin_hash && checkPin(pin, program.pin_hash)) return true;
  const accounts = await M().StampStaff.findAll({ where: { program_id: program.id } });
  return accounts.some((a) => a.id !== Number(exceptId) && checkPin(pin, a.pin_hash));
}
const branchesOf = (program) => { try { const b = JSON.parse(program.branches || '[]'); return Array.isArray(b) ? b.filter((x) => typeof x === 'string' && x.trim()) : []; } catch { return []; } };

/* ------------------------------------------------------------ customer limit (from the owner's plans) */
/** every loyalty plan the owner holds: their own subscription's and the ones that came with activated links */
async function heldLoyaltyPlans(userId) {
  const loy = await require('./subscription').loyalty(userId);
  return [...(loy && loy.plan ? [loy.plan] : []), ...(await linkLoyaltyPlans(userId))];
}
/** how many customers the owner's plans let register: Infinity when a plan has no limit; a running loyalty plan and a card plan that includes stamp cards both count, the roomier one wins */
async function customerLimit(userId) {
  const subs = require('./subscription');
  const limits = [];
  for (const pl of await heldLoyaltyPlans(userId)) limits.push(Number(pl.max_customers) || 0);
  const cards = await subs.current(userId);
  if (cards && cards.plan && cards.plan.features && cards.plan.features.stamp_cards && new Date(cards.ends_at) >= new Date()) limits.push(Number(cards.plan.max_customers) || 0);
  if (!limits.length) return Infinity; // the feature came some other way: no cap
  return limits.some((l) => l === 0) ? Infinity : Math.max(...limits);
}
async function customerRoom(program) {
  const limit = await customerLimit(program.user_id);
  const used = await customersOf(program.user_id); // one limit for the whole account, across its campaigns
  return { limit, used, full: used >= limit, left: limit === Infinity ? Infinity : Math.max(0, limit - used) };
}
/** customers across all of an owner's campaigns */
async function customersOf(userId) {
  const ids = (await M().StampProgram.findAll({ where: { user_id: userId }, attributes: ['id'] })).map((p) => p.id);
  return ids.length ? M().StampCustomer.count({ where: { program_id: { [Op.in]: ids } } }) : 0;
}
/** a limit from the owner's plans: the roomiest plan wins, 0 on a plan means no limit; with no plan data (link plans) the fallback */
async function planLimit(userId, field, fallback) {
  const subs = require('./subscription');
  const limits = [];
  for (const pl of await heldLoyaltyPlans(userId)) limits.push(Number(pl[field]));
  const cards = await subs.current(userId);
  if (cards && cards.plan && cards.plan.features && cards.plan.features.stamp_cards && new Date(cards.ends_at) >= new Date()) limits.push(Number(cards.plan[field]));
  const known = limits.map((l) => (Number.isNaN(l) ? fallback : l));
  if (!known.length) return fallback;
  return known.some((l) => l === 0) ? Infinity : Math.max(...known);
}
const campaignLimit = (userId) => planLimit(userId, 'max_campaigns', 1);
const BRANCH_CAP = 10; const STAFF_CAP = 20; // hard ceilings whatever the plan says
const branchLimit = async (userId) => Math.min(BRANCH_CAP, await planLimit(userId, 'max_branches', Infinity));
const staffLimit = async (userId) => Math.min(STAFF_CAP, await planLimit(userId, 'max_staff', Infinity));
/** custom stamp and reward pictures: the stamp_branding feature, which every loyalty plan includes */
/** loyalty plans an owner holds through activated links (not a subscription of their own) */
async function linkLoyaltyPlans(userId) {
  const m = M(); const { Op } = require('sequelize');
  const rows = await m.ShortLink.findAll({ where: { user_id: userId, kind: 'vcard', plan_id: { [Op.ne]: null }, claimed_at: { [Op.ne]: null }, status: true }, attributes: ['plan_id', 'expires_at'] });
  const out = [];
  for (const l of rows) {
    if (l.expires_at && new Date(l.expires_at) < new Date()) continue;
    const plan = await m.Plan.findByPk(l.plan_id);
    if (plan && plan.kind === 'loyalty') out.push(plan);
  }
  return out;
}
async function brandingOn(userId) {
  const { featuresOf } = require('../routes/user/helpers');
  if ((await featuresOf({ user: { id: userId } })).stamp_branding) return true;
  const loy = await require('./subscription').loyalty(userId);
  const held = [...(loy && loy.plan ? [loy.plan] : []), ...(await linkLoyaltyPlans(userId))];
  return held.some((pl) => pl.features?.stamp_branding !== false); // plans saved before this choice existed (no entry) keep it
}
/** the card designs this owner may pick: a loyalty plan can hold back some; a card plan with stamp cards, or no plan data, allows all */
async function allowedDesigns(userId) {
  const all = Object.keys(DESIGNS);
  const subs = require('./subscription');
  const sets = [];
  const loy = await subs.loyalty(userId);
  const held = [...(loy && loy.plan ? [loy.plan] : []), ...(await linkLoyaltyPlans(userId))];
  for (const pl of held) sets.push(Array.isArray(pl.stamp_designs) && pl.stamp_designs.length ? pl.stamp_designs : all);
  const cards = await subs.current(userId);
  if (cards && cards.plan && cards.plan.features && cards.plan.features.stamp_cards && new Date(cards.ends_at) >= new Date()) sets.push(all);
  if (!sets.length) return all;
  return all.filter((k) => sets.some((s) => s.includes(k)));
}
/** remove a campaign with everything that belongs to it */
async function destroyCampaign(program) {
  const m = M(); const where = { program_id: program.id };
  await m.StampEvent.destroy({ where }); await m.StampOtp.destroy({ where }); await m.StampStaff.destroy({ where }); await m.StampFeedback.destroy({ where });
  await m.StampCustomer.destroy({ where }); await program.destroy();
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
/** extra stamps on the customer's birthday, once a year */
function birthdayBonus(program, c) {
  if (!(program.birthday_bonus > 0) || !c.birthday) return 0;
  return c.birthday === dayjs().format('MM-DD') && c.birthday_year !== new Date().getFullYear() ? program.birthday_bonus : 0;
}
const who = (w) => ({ staff_name: w && w.name ? String(w.name).slice(0, 80) : null, branch: w && w.branch ? String(w.branch).slice(0, 60) : null });
async function addStamps(program, customer, qty, { by = 'staff', note, staff } = {}) {
  const n = Math.min(Math.max(parseInt(qty, 10) || 1, 1), by === 'owner' ? 50 : program.max_per_visit || 1);
  if (by === 'staff') { // a second stamp inside the wait time is refused and logged, so repeated tries show up in the owner's records
    try { await checkCooldown(program, customer); } catch (e) {
      await M().StampEvent.create({ program_id: program.id, customer_id: customer.id, type: 'blocked', qty: 0, by, note: 'Stamp refused: too soon after the last one', ...who(staff) });
      throw e;
    }
  }
  const before = available(program, customer);
  const bonus = birthdayBonus(program, customer);
  const total = customer.stamps + n + bonus;
  await customer.update({ ...(bonus ? { birthday_year: new Date().getFullYear() } : {}), stamps: total, total_stamps: customer.total_stamps + n + bonus, rewards_earned: customer.rewards_redeemed + Math.floor(total / program.stamps_required), last_stamp_at: new Date() });
  await M().StampEvent.create({ program_id: program.id, customer_id: customer.id, type: 'stamp', qty: n, by, note: note ? String(note).slice(0, 200) : null, ...who(staff) });
  if (bonus) await M().StampEvent.create({ program_id: program.id, customer_id: customer.id, type: 'bonus', qty: bonus, by, note: 'Birthday bonus', ...who(staff) });
  if (!before && available(program, customer) > 0) require('./stampnotify').rewardReady(program, customer).catch(() => {});
  return { added: n, bonus, reward_ready: available(program, customer) > 0, reward_new: !before && available(program, customer) > 0 };
}
/** rewards a customer can claim now: stamps beyond the ones already spent on redeemed rewards */
const available = (program, c) => Math.max(0, Math.floor(c.stamps / program.stamps_required));
async function redeem(program, customer, { by = 'staff', note, staff } = {}) {
  if (!available(program, customer)) throw new HttpError(422, `This customer needs ${program.stamps_required - customer.stamps} more stamp${program.stamps_required - customer.stamps === 1 ? '' : 's'} for the reward.`);
  await customer.update({ stamps: customer.stamps - program.stamps_required, rewards_redeemed: customer.rewards_redeemed + 1 }); // rewards_earned stays: it already counted this one
  await M().StampEvent.create({ program_id: program.id, customer_id: customer.id, type: 'redeem', qty: program.stamps_required, by, note: note ? String(note).slice(0, 200) : null, ...who(staff) });
}
/** the owner fixes a mistake: sets the current stamps */
async function adjust(program, customer, stamps, note) {
  const to = Math.min(Math.max(parseInt(stamps, 10) || 0, 0), 999);
  await M().StampEvent.create({ program_id: program.id, customer_id: customer.id, type: 'adjust', qty: to - customer.stamps, by: 'owner', note: note ? String(note).slice(0, 200) : null });
  await customer.update({ stamps: to, rewards_earned: Math.max(customer.rewards_earned, customer.rewards_redeemed + Math.floor(to / program.stamps_required)) });
}


/** undo a stamp or a reward (a refund, or a wrong tap). The event stays in the record, marked as reversed, with a new line saying who undid it */
async function reverseEvent(program, event, { by = 'owner', staff, note } = {}) {
  if (!event || event.program_id !== program.id || !['stamp', 'redeem'].includes(event.type)) throw new HttpError(404, 'Nothing to undo');
  if (event.reversed) throw new HttpError(422, 'This was already undone');
  const c = await M().StampCustomer.findByPk(event.customer_id);
  if (!c) throw new HttpError(404, 'Customer not found');
  if (event.type === 'stamp') {
    if (c.stamps < event.qty) throw new HttpError(422, 'These stamps were already spent on a reward. Undo that reward first.');
    await c.update({ stamps: c.stamps - event.qty, total_stamps: Math.max(0, c.total_stamps - event.qty), rewards_earned: Math.max(c.rewards_redeemed, c.rewards_earned - (Math.floor(c.stamps / program.stamps_required) - Math.floor((c.stamps - event.qty) / program.stamps_required))) });
  } else {
    await c.update({ stamps: c.stamps + event.qty, rewards_redeemed: Math.max(0, c.rewards_redeemed - 1) });
  }
  await event.update({ reversed: true });
  await M().StampEvent.create({ program_id: program.id, customer_id: c.id, type: 'reverse', qty: event.qty, by, ref_id: event.id, note: note ? String(note).slice(0, 200) : (event.type === 'stamp' ? 'Stamp undone' : 'Reward undone'), ...who(staff) });
  return c;
}

/** a customer's full record: every event with who and where, plus how often they visit */
async function history(program, customer) {
  const rows = await M().StampEvent.findAll({ where: { customer_id: customer.id, program_id: program.id }, order: [['id', 'DESC']], limit: 200 });
  const visits = rows.filter((e) => e.type === 'stamp' && !e.reversed);
  const days = visits.map((e) => dayjs(e.created_at).startOf('day').valueOf());
  const distinct = [...new Set(days)].sort((a, b) => a - b);
  const gaps = distinct.slice(1).map((d, i) => (d - distinct[i]) / 86400000);
  return {
    visits: distinct.length,
    avg_days_between: gaps.length ? Math.round((gaps.reduce((a, b) => a + b, 0) / gaps.length) * 10) / 10 : null,
    first_visit: distinct.length ? new Date(distinct[0]) : null,
    events: rows.map((e) => ({ id: e.id, type: e.type, qty: e.qty, by: e.by, note: e.note, staff: e.staff_name, branch: e.branch, reversed: !!e.reversed, at: e.created_at })),
  };
}

/** headline numbers for the owner: totals, redemption rate, new vs returning, branches, staff and refused attempts */
async function analytics(program, days = 30) {
  const since = dayjs().subtract(days, 'day').startOf('day').toDate();
  const [events, customers] = await Promise.all([
    M().StampEvent.findAll({ where: { program_id: program.id, type: { [Op.in]: ['stamp', 'bonus', 'redeem', 'reverse', 'blocked'] } }, attributes: ['id', 'customer_id', 'type', 'qty', 'reversed', 'staff_name', 'branch', 'created_at'] }),
    M().StampCustomer.findAll({ where: { program_id: program.id }, attributes: ['id', 'created_at', 'rewards_earned', 'rewards_redeemed'] }),
  ]);
  const live = events.filter((e) => (e.type === 'stamp' || e.type === 'bonus') && !e.reversed);
  const inRange = (e) => new Date(e.created_at) >= since;
  const visitDays = {};
  live.forEach((e) => { (visitDays[e.customer_id] = visitDays[e.customer_id] || new Set()).add(dayjs(e.created_at).format('YYYY-MM-DD')); });
  const returning = Object.values(visitDays).filter((s) => s.size > 1).length;
  const newCust = customers.filter((c) => new Date(c.created_at) >= since).length;
  const earned = customers.reduce((a, c) => a + (c.rewards_earned || 0), 0);
  const redeemed = events.filter((e) => e.type === 'redeem' && !e.reversed).length;
  const tally = (key) => { const m = {}; live.filter(inRange).forEach((e) => { const k = e[key] || (key === 'branch' ? 'No branch' : 'Counter'); m[k] = (m[k] || 0) + e.qty; }); return Object.entries(m).map(([name, stamps]) => ({ name, stamps })).sort((a, b) => b.stamps - a.stamps); };
  const series = []; for (let i = days - 1; i >= 0; i--) { const d = dayjs().subtract(i, 'day').format('YYYY-MM-DD'); series.push({ date: d, stamps: live.filter((e) => dayjs(e.created_at).format('YYYY-MM-DD') === d).reduce((a, e) => a + e.qty, 0) }); }
  return {
    days, customers: customers.length, new_customers: newCust,
    returning_customers: returning, one_visit_customers: Math.max(0, Object.keys(visitDays).length - returning),
    stamps_total: live.reduce((a, e) => a + e.qty, 0), stamps_period: live.filter(inRange).reduce((a, e) => a + e.qty, 0),
    rewards_earned: earned, rewards_redeemed: redeemed, redemption_rate: earned ? Math.round((redeemed / earned) * 100) : 0,
    undone: events.filter((e) => e.type === 'reverse' && inRange(e)).length, refused: events.filter((e) => e.type === 'blocked' && inRange(e)).length,
    by_branch: tally('branch'), by_staff: tally('staff_name'), series,
  };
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
  rewards_ready: available(program, c), required: program.stamps_required, rewards_redeemed: c.rewards_redeemed, total_stamps: c.total_stamps, birthday: c.birthday || null, consent: !!c.consent,
});
const programView = (p) => ({ theme: p.branding ? themeOf(p) : null, stamp_image: p.branding && p.stamp_image ? p.stamp_image : null, reward_image: p.branding && p.reward_image ? p.reward_image : null, celebrate: !!p.branding, nearby: p.nearby_on && p.latitude != null && p.longitude != null ? { lat: Number(p.latitude), lng: Number(p.longitude), meters: p.nearby_meters || 300 } : null, contact_phone: p.contact_phone || null, whatsapp: p.whatsapp || null, social_links: p.social_links || {}, address: p.address || null, hours: p.hours || null, offers: p.offers || null, birthday_bonus: p.birthday_bonus || 0, product: p.product || null, reward_note: p.reward_note || null, expiry_note: p.expiry_note || null, refund_note: p.refund_note || null, design: designOf(p), id_mode: p.id_mode || 'phone', name: p.name, slug: p.slug, reward: p.reward, stamps_required: p.stamps_required, color: p.color, logo: p.logo, message: p.message, terms: p.terms });

/** the programme is live only while its owner's plan still includes stamp cards */
async function liveProgram(slug) {
  const program = await M().StampProgram.findOne({ where: { slug: String(slug || '').toLowerCase() } });
  if (!program || !program.status) return null;
  const { featuresOf } = require('../routes/user/helpers');
  const f = await featuresOf({ user: { id: program.user_id } });
  if (!f.stamp_cards) return null;
  program.branding = await brandingOn(program.user_id); // not stored: decided by the plan each time the page loads
  return program;
}

module.exports = { THEME_FONTS, THEME_CORNERS, THEME_STAMPS, SECTIONS, normTheme, themeOf, findExisting, customerLimit, customersOf, campaignLimit, branchLimit, staffLimit, brandingOn, allowedDesigns, BRANCH_CAP, STAFF_CAP, destroyCampaign, customerRoom, assertRoom, FULL_MESSAGE, DESIGNS, designOf, checkCooldown, cnicOrFail, cnicHash, emailOrFail, isCnicMode, findByCnic, joinCnic, sendOtp, checkOtp, joinWithCode, maskEmail, ident, slugify, uniqueSlug, validPin, hashPin, checkPin, staffToken, staffOk, staffLogin, pinTaken, branchesOf, reverseEvent, history, analytics, phoneOrFail, findByPhone, join, addStamps, redeem, adjust, available, cardView, programView, liveProgram, maskPhone, cleanPhone };
