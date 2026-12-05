const dayjs = require('dayjs');
const { Subscription, Plan, Vcard, Template, CouponCode } = require('../models');

function endDate(plan, start = new Date()) {
  if (plan.custom_duration_days) return dayjs(start).add(plan.custom_duration_days, 'day').toDate();
  if (plan.frequency === 'unlimited') return dayjs(start).add(100, 'year').toDate();
  return dayjs(start).add(1, plan.frequency === 'yearly' ? 'year' : 'month').toDate();
}

/** Deactivate the current subscription and start a new active one. */
const kindOf = (plan) => (plan && plan.kind === 'loyalty' ? 'loyalty' : 'cards');
async function activate(userId, plan, { transactionId = null, paymentType = 'free', amount = 0, discount = 0, tax = 0, coupon = null, trial = false } = {}) {
  const kind = kindOf(plan); // a loyalty plan runs alongside the card plan: only the same kind is replaced
  await Subscription.update({ status: 'inactive' }, { where: { user_id: userId, status: 'active', kind } });
  const now = new Date();
  const trialEnds = trial && plan.trial_days ? dayjs(now).add(plan.trial_days, 'day').toDate() : null;
  return Subscription.create({
    user_id: userId, kind, plan_id: plan.id, transaction_id: transactionId, plan_amount: plan.price, discount,
    payable_amount: amount, plan_frequency: plan.frequency, starts_at: now,
    ends_at: trialEnds || endDate(plan, now), trial_ends_at: trialEnds, status: 'active', payment_type: paymentType,
    coupon_code_meta: coupon, tax_amount: tax,
  });
}

/**
 * Renew: the new period starts where the current one ends (renewing early never loses days);
 * an expired or missing subscription starts today. The plan can be the same or a different one.
 */
async function renew(userId, plan, opts = {}) {
  const now = new Date();
  const kind = kindOf(plan);
  const cur = await Subscription.findOne({ where: { user_id: userId, status: 'active', kind }, order: [['id', 'DESC']] });
  const base = cur && new Date(cur.ends_at) > now ? new Date(cur.ends_at) : now;
  await Subscription.update({ status: 'inactive' }, { where: { user_id: userId, status: 'active', kind } });
  return Subscription.create({
    user_id: userId, kind, plan_id: plan.id, plan_amount: plan.price, discount: opts.discount || 0, payable_amount: opts.amount || 0, plan_frequency: plan.frequency,
    starts_at: now, ends_at: endDate(plan, base), status: 'active', payment_type: opts.paymentType || 'renewal', tax_amount: opts.tax || 0,
  });
}

/** What an upgrade credits: the part of the current period the customer already paid for and has not used. */
async function upgradeCredit(userId, kind = 'cards') {
  const sub = await Subscription.findOne({ where: { user_id: userId, status: 'active', kind }, include: [Plan], order: [['id', 'DESC']] });
  if (!sub) return { sub: null, credit: 0 };
  const start = new Date(sub.starts_at).getTime(); const end = new Date(sub.ends_at).getTime(); const now = Date.now();
  const paid = Number(sub.payable_amount || 0);
  const left = end > now && end > start ? Math.min(1, (end - now) / (end - start)) : 0;
  return { sub, credit: Math.round(paid * left * 100) / 100, paid, left };
}

async function current(userId, kind = 'cards') {
  return Subscription.findOne({ where: { user_id: userId, status: 'active', kind }, include: [{ model: Plan, include: [Template] }], order: [['id', 'DESC']] });
}

/** Gives the default plan (with trial) to a freshly registered user. */
async function defaultPlan() {
  // the plan marked as default; if none is marked, the cheapest active plan, so a new user is never left without one
  return (await Plan.findOne({ where: { is_default: true, status: true, kind: 'cards' } })) || (await Plan.findOne({ where: { status: true, kind: 'cards' }, order: [['price', 'ASC'], ['id', 'ASC']] }));
}
async function assignDefaultPlan(userId) {
  const plan = await defaultPlan();
  if (plan) await activate(userId, plan, { trial: true });
  return plan;
}

/** true when the owner's plan has expired (their public profiles go offline) */
async function isExpired(userId, kind = 'cards') {
  const sub = await Subscription.findOne({ where: { user_id: userId, status: 'active', kind }, order: [['id', 'DESC']] });
  return !sub || new Date(sub.ends_at) < new Date();
}

/** profiles the plan lets the user create by hand: cards that came with an activated link plan have their own plan and do not use this plan's places */
async function vcardAllowance(userId) {
  const sub = await current(userId);
  const active = !!sub && new Date(sub.ends_at) >= new Date();
  const M = require('../models'); const { Op } = require('sequelize');
  const linked = (await M.ShortLink.findAll({ where: { user_id: userId, kind: 'vcard', plan_id: { [Op.ne]: null }, vcard_id: { [Op.ne]: null } }, attributes: ['vcard_id'], raw: true })).map((l) => l.vcard_id);
  const all = await Vcard.count({ where: { user_id: userId } });
  const own = await Vcard.count({ where: { user_id: userId, ...(linked.length ? { id: { [Op.notIn]: linked } } : {}) } });
  const ownLimit = active ? Number(sub.plan.no_of_vcards) : 0;
  // each card that came with an activated link has its own place; the plan's places are for cards the user makes
  const limit = ownLimit + linked.length;
  return { sub, active, linkedCount: linked.length, used: all, limit, left: Math.max(0, ownLimit - own), canCreate: active && own < ownLimit };
}

async function canCreateVcard(userId) {
  const a = await vcardAllowance(userId);
  if (!a.active) return { ok: false, reason: a.linkedCount ? 'Your profile comes with your card plan. To add more profiles, choose a plan on Plans & billing.' : 'You do not have an active subscription plan. Choose a plan on Plans & billing.' };
  if (!a.canCreate) return { ok: false, reason: `Your plan allows ${a.limit} profile${a.limit === 1 ? '' : 's'}. Upgrade your plan to create more.` };
  return { ok: true, sub: a.sub };
}

const withTax = (plan, price, discount, coupon) => {
  const subtotal = Math.round((price - discount) * 100) / 100;
  const tax = Math.round(subtotal * Number(plan.tax_rate || 0)) / 100;
  const total = Math.round((subtotal + tax) * 100) / 100;
  return { discount, subtotal, tax, tax_name: plan.tax_name || 'Tax', tax_rate: Number(plan.tax_rate || 0), total, payable: total, coupon };
};

/** Returns { discount, subtotal, tax, total, payable(=total), coupon } or throws a message */
async function applyCoupon(plan, code) {
  const price = Number(plan.price);
  if (!code) return withTax(plan, price, 0, null);
  const coupon = await CouponCode.findOne({ where: { coupon_name: code, status: true } });
  if (!coupon) throw new Error('Invalid coupon code');
  if (coupon.expire_at && dayjs(coupon.expire_at).endOf('day').isBefore(dayjs())) throw new Error('Coupon code has expired');
  if (coupon.coupon_limit && coupon.coupon_limit_left <= 0) throw new Error('Coupon usage limit reached');
  if (coupon.min_purchase && price < Number(coupon.min_purchase)) throw new Error(`This coupon needs a purchase of at least ${Number(coupon.min_purchase)}`);
  if (coupon.max_purchase && price > Number(coupon.max_purchase)) throw new Error(`This coupon works only on purchases up to ${Number(coupon.max_purchase)}`);
  const d = coupon.type === 'percentage' ? (price * Number(coupon.discount)) / 100 : Number(coupon.discount);
  const discount = Math.min(price, Math.round(d * 100) / 100);
  return withTax(plan, price, discount, { id: coupon.id, code: coupon.coupon_name, type: coupon.type, discount: coupon.discount });
}
async function consumeCoupon(meta) {
  if (!meta?.id) return;
  const c = await CouponCode.findByPk(meta.id);
  if (c && c.coupon_limit) await c.update({ coupon_limit_left: Math.max(0, (c.coupon_limit_left ?? c.coupon_limit) - 1) });
}

/** the user's running loyalty (stamp card) plan, or null when none or it has ended */
async function loyalty(userId) {
  const sub = await current(userId, 'loyalty');
  return sub && new Date(sub.ends_at) >= new Date() ? sub : null;
}

/**
 * How many accounts run each plan right now: an account counts once, under its card plan (its own active subscription, else the best plan
 * from an activated link) and, separately, under its loyalty plan. Subscriptions of deleted accounts are ignored.
 */
async function holderCounts() {
  const { User, ShortLink } = require('../models'); const { Op } = require('sequelize');
  const subs = await Subscription.findAll({ where: { status: 'active' }, attributes: ['user_id', 'plan_id', 'kind'], include: [{ model: User, attributes: ['id'], required: true }] });
  const counts = {}; const hasCard = new Set();
  for (const x of subs) { counts[x.plan_id] = (counts[x.plan_id] || 0) + 1; if (x.kind !== 'loyalty') hasCard.add(x.user_id); }
  const links = await ShortLink.findAll({ where: { kind: 'vcard', status: true, plan_id: { [Op.ne]: null }, user_id: { [Op.ne]: null }, claimed_at: { [Op.ne]: null }, [Op.or]: [{ expires_at: null }, { expires_at: { [Op.gte]: new Date() } }] }, attributes: ['user_id', 'plan_id'] });
  const plans = Object.fromEntries((await Plan.findAll({ attributes: ['id', 'price'] })).map((p) => [p.id, Number(p.price)]));
  const best = {};
  for (const l of links) { if (hasCard.has(l.user_id) || plans[l.plan_id] === undefined) continue; if (!best[l.user_id] || plans[l.plan_id] > plans[best[l.user_id]]) best[l.user_id] = l.plan_id; }
  const alive = new Set((await User.findAll({ where: { id: Object.keys(best) }, attributes: ['id'] })).map((u) => u.id));
  for (const [uid, pid] of Object.entries(best)) if (alive.has(Number(uid))) counts[pid] = (counts[pid] || 0) + 1;
  return counts;
}

module.exports = { holderCounts, kindOf, loyalty, defaultPlan, upgradeCredit, renew, activate, current, assignDefaultPlan, canCreateVcard, vcardAllowance, applyCoupon, consumeCoupon, endDate, isExpired };
