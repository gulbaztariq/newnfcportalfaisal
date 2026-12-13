/*
 * Orders (NFC products from the shop, the user portal or created by admins):
 * pricing (variants, customisation, tax, delivery, COD charges), creation, workflow steps with history,
 * notifications (e-mail + WhatsApp/SMS), stock consumption and invoices.
 */
const crypto = require('crypto');
const dayjs = require('dayjs');
const { Op } = require('sequelize');
const settings = require('./settings');
const messaging = require('./messaging');
const inventory = require('./inventory');
const stock = require('./stock');
const mail = require('./mail');
const { HttpError } = require('../utils/http');

const M = () => require('../models');
const r2 = (n) => Math.round(Number(n || 0) * 100) / 100;

const STEPS = ['pending', 'confirmed', 'designing', 'printing', 'ready', 'shipped', 'delivered'];
const ALL_STATUSES = [...STEPS, 'processing', 'returned', 'cancelled'];
const LABELS = { pending: 'Pending', confirmed: 'Confirmed', designing: 'Designing', printing: 'Printing', processing: 'Processing', ready: 'Ready to dispatch', shipped: 'Dispatched', delivered: 'Delivered', returned: 'Returned', cancelled: 'Cancelled' };

/** Placeholder e-mail on our own domain, for customers without an e-mail address (admin orders) */
async function dummyDomain() {
  const s = await settings.all();
  if (s.dummy_email_domain) return String(s.dummy_email_domain).trim().replace(/^@/, '').toLowerCase();
  const host = new URL(require('../config').appUrl).hostname;
  return host.includes('.') ? host.replace(/^www\./, '') : `${host}.local`;
}
async function isDummyEmail(email) { return String(email || '').toLowerCase().endsWith(`@${await dummyDomain()}`); }

const orderNumber = () => `ORD-${dayjs().format('YYMMDD')}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;

/**
 * Price a cart. lines: [{product_id, quantity, variant, customization, unit_price?}]
 * returns { lines:[{product, name, variant, quantity, unit_price, customization, customization_price, total}], subtotal, discount, tax, delivery, cod, total }
 * Admin-only options (never passed by the website shop): priceOverride (use each line's unit_price), discountType + discountValue
 * (fixed amount or percent), delivery (manual delivery charges) and collection (customer collects at the office: no delivery / COD fee).
 */
/** Wholesale tiers: [{min, percent}] sorted by min. A product can override the global tiers from the settings. */
function parseTiers(raw) {
  let t = raw;
  if (typeof t === 'string') { try { t = JSON.parse(t); } catch { t = []; } }
  return (Array.isArray(t) ? t : []).map((x) => ({ min: Math.max(1, parseInt(x?.min, 10) || 0), percent: Math.min(100, Math.max(0, Number(x?.percent) || 0)) })).filter((x) => x.min > 0).sort((a, b) => a.min - b.min);
}
const tierFor = (tiers, qty) => tiers.filter((x) => x.min <= qty).at(-1) || null;
/** Product price after its own discount (fixed or percent) */
const afterDiscount = (price, type, value) => {
  const v = Math.max(0, Number(value) || 0);
  return Math.max(0, r2(type === 'percent' ? price * (1 - Math.min(100, v) / 100) : price - (type === 'fixed' ? v : 0)));
};

/** Order types: what each one needs. Used by the order wizard and by quote(). */
const ORDER_TYPES = {
  nfc_profile: { label: 'NFC Business Card', physical: true },
  social: { label: 'Social / review card', physical: true },
  wholesale: { label: 'Wholesale (bulk)', physical: true },
  sample: { label: 'Samples before bulk', physical: true },
  card_printing: { label: 'Card + printing (no profile)', physical: true },
  printing: { label: 'Printing only', physical: true },
  reprint: { label: 'Card reprinting (metal / wood / PVC...)', physical: true },
  digital: { label: 'Digital profile only', physical: false },
  renewal: { label: 'Plan renewal', physical: false },
  upgrade: { label: 'Plan upgrade', physical: false },
  contact_tag: { label: 'Car contact tag (number hidden)', physical: true },
  airport_tag: { label: 'Airport tag (luggage)', physical: true },
};
const NO_SHIP_TYPES = ['digital', 'renewal', 'upgrade']; // nothing is delivered: no delivery or COD charge

async function quote(lines, { is_cod = false, discount = 0, discountType, discountValue, delivery: deliveryOverride, collection = false, priceOverride = false, orderType = 'nfc_profile', sampleCredit = 0, planCredit = 0, allowEmpty = false } = {}) {
  const s = await settings.all();
  const type = ORDER_TYPES[orderType] ? orderType : 'nfc_profile';
  const globalTiers = parseTiers(s.wholesale_tiers);
  const sampleMarkup = Math.max(0, Number(s.sample_markup_percent) || 0);
  const sampleMax = Math.max(1, parseInt(s.sample_max_qty, 10) || 5);
  const warnings = [];
  const { NfcCard, Plan } = M();
  const out = [];
  for (const l of (Array.isArray(lines) ? lines : []).slice(0, 50)) {
    const p = await NfcCard.findOne({ where: { id: l.product_id, status: true }, include: [{ model: Plan, as: 'plan', attributes: ['id', 'name', 'frequency'] }] });
    if (!p) throw new HttpError(422, 'A product in your cart is no longer available');
    const qty = Math.min(1000, Math.max(1, parseInt(l.quantity, 10) || 1));
    const variant = (p.variants || []).find((v) => v.name === l.variant && v.enabled !== false) || null;
    if ((p.variants || []).length && !variant) throw new HttpError(422, `Choose an option for ${p.name}`);
    { const av = stock.available(p, variant?.name); if (av.tracked && qty > av.qty) throw new HttpError(422, av.qty > 0 ? `Only ${av.qty} left of ${p.name}${variant ? ` (${variant.name})` : ''}` : `${p.name}${variant ? ` (${variant.name})` : ''} is out of stock`); }
    // a variation carries its own price; older ones only have a change from the product price
    const vBase = variant && variant.price !== undefined && variant.price !== null && variant.price !== '' ? Number(variant.price) : Number(p.price) + Number(variant?.price_delta || 0);
    const basePrice = r2(vBase);
    const discounted = afterDiscount(basePrice, p.discount_type, p.discount_value); // the product's own discount
    let listPrice = discounted; let tierPercent = 0;
    if (type === 'sample') {
      if (qty > sampleMax) throw new HttpError(422, `Samples are limited to ${sampleMax} pieces per product (${p.name})`);
      // a sample costs more than a normal piece: its own price, or the normal price plus the sample markup
      listPrice = Number(p.sample_price) > 0 ? r2(Number(p.sample_price) + (vBase - Number(p.price))) : r2(basePrice * (1 + sampleMarkup / 100));
    } else if (type === 'wholesale') {
      const tiers = p.no_wholesale_tiers ? [] : parseTiers(p.wholesale_tiers).length ? parseTiers(p.wholesale_tiers) : globalTiers; // switched off: the price is already a wholesale price
      const tier = tierFor(tiers, qty);
      tierPercent = tier?.percent || 0;
      listPrice = r2(discounted * (1 - tierPercent / 100));
      if (tiers.length && qty < tiers[0].min) warnings.push(`${p.name}: wholesale pricing starts at ${tiers[0].min} pieces`);
    }
    const own = priceOverride && l.unit_price !== undefined && l.unit_price !== null && l.unit_price !== '' ? r2(l.unit_price) : null;
    if (own !== null && (Number.isNaN(own) || own < 0)) throw new HttpError(422, `Enter a valid price for ${p.name}`);
    const unit = own ?? listPrice;
    const custom = !!l.customization && Number(p.customization_price) > 0;
    const cPrice = custom ? r2(p.customization_price) : 0;
    out.push({ product: p, name: p.name, variant: variant?.name || null, quantity: qty, list_price: listPrice, base_price: basePrice, tier_percent: tierPercent, unit_price: unit, customization: custom, customization_price: cPrice, total: r2((unit + cPrice) * qty), plan_id: variant?.plan_id || p.plan_id || null, plan: p.plan ? { id: p.plan.id, name: p.plan.name } : null });
  }
  if (!out.length && !allowEmpty) throw new HttpError(422, 'Your cart is empty'); // staff may sell a digital profile alone: links with plans, no product
  const subtotal = r2(out.reduce((a, l) => a + l.total, 0));
  const dVal = Math.max(0, r2(discountValue ?? discount));
  const dType = discountType === 'percent' ? 'percent' : 'fixed';
  const disc = Math.min(subtotal, dType === 'percent' ? r2((subtotal * Math.min(100, dVal)) / 100) : dVal);
  // sample credit: what the customer paid for samples is deducted from the bulk order
  const credit = type === 'wholesale' ? Math.min(Math.max(0, r2(sampleCredit)), r2(subtotal - disc)) : 0;
  // plan upgrade: the unused time of the current plan comes off the price
  const pcredit = type === 'upgrade' ? Math.min(Math.max(0, r2(planCredit)), r2(subtotal - disc)) : 0;
  // tax is only charged on a parcel that goes out cash on delivery
  const tax = is_cod ? r2(((subtotal - disc - credit - pcredit) * Number(s.nfc_tax_rate || 0)) / 100) : 0;
  const freeAbove = Number(s.free_delivery_above || 0);
  const autoDelivery = freeAbove > 0 && subtotal - disc >= freeAbove ? 0 : r2(s.delivery_charges || 0);
  const manual = deliveryOverride !== undefined && deliveryOverride !== null && deliveryOverride !== '' ? Math.max(0, r2(deliveryOverride)) : null;
  const noShip = collection || !ORDER_TYPES[type].physical; // digital profiles ship nothing
  const delivery = noShip ? 0 : manual ?? autoDelivery;
  const cod = is_cod && !noShip ? r2(s.cod_charges || 0) : 0;
  return {
    lines: out, is_cod: !!is_cod, order_type: type, sample_credit: credit, plan_credit: pcredit, warnings, subtotal, discount: disc, discount_type: dType, discount_value: dVal, tax, delivery, delivery_default: autoDelivery, cod,
    total: r2(subtotal - disc - credit - pcredit + tax + delivery + cod), tax_name: s.nfc_tax_name || 'Tax', tax_rate: Number(s.nfc_tax_rate || 0),
  };
}

/**
 * Plans are priced on their own, apart from the cards: every card link that activates a plan adds that plan's price to the order
 * (or the price typed for that link). specs: [{ kind, plan_id, price? }]. Adds q.plan_lines and moves subtotal, tax and total.
 */
async function applyPlanCharges(q, specs, extraDiscount = {}) {
  const { Plan } = M();
  const wanted = (Array.isArray(specs) ? specs : []).filter((x) => x && x.kind !== 'redirect' && Number(x.plan_id) > 0).slice(0, 500);
  q.plan_lines = [];
  const finish = async () => {
    // one more discount on the whole order (cards and plans): a flat amount or a percentage
    const dv = Math.max(0, Number(extraDiscount.value) || 0);
    if (dv > 0) {
      const base = r2(q.subtotal - q.discount);
      const extra = Math.min(base, extraDiscount.type === 'percent' ? r2((base * Math.min(100, dv)) / 100) : r2(dv));
      q.discount = r2(q.discount + extra); q.discount_type = 'fixed'; q.discount_value = q.discount; q.extra_discount = extra;
    }
    const s = await settings.all();
    q.tax = q.is_cod ? r2(((q.subtotal - q.discount - (q.sample_credit || 0) - (q.plan_credit || 0)) * Number(s.nfc_tax_rate || 0)) / 100) : 0;
    q.total = r2(q.subtotal - q.discount - (q.sample_credit || 0) - (q.plan_credit || 0) + q.tax + q.delivery + q.cod);
    return q;
  };
  if (!wanted.length) return finish();
  const plans = new Map((await Plan.findAll({ where: { id: [...new Set(wanted.map((x) => Number(x.plan_id)))] }, attributes: ['id', 'name', 'price'] })).map((p) => [p.id, p]));
  const by = new Map();
  for (const x of wanted) {
    const plan = plans.get(Number(x.plan_id)); if (!plan) continue;
    const typed = x.price !== undefined && x.price !== null && x.price !== '';
    const unit = typed ? Math.max(0, r2(x.price)) : r2(plan.price);
    const k = `${plan.id}|${unit}`; const row = by.get(k) || { plan_id: plan.id, name: `Plan: ${plan.name}`, quantity: 0, unit_price: unit, total: 0 };
    row.quantity += 1; row.total = r2(row.unit_price * row.quantity); by.set(k, row);
  }
  q.plan_lines = [...by.values()];
  q.subtotal = r2(q.subtotal + r2(q.plan_lines.reduce((a, l) => a + l.total, 0)));
  return finish();
}

/** Create an order + its items. data: customer fields, source, user_id, vcard_id, design fields */
async function create(data, q) {
  const { NfcOrder, NfcOrderItem, sequelize } = M();
  const first = q.lines[0];
  // the random part of an order number can repeat on a busy day: retry with a fresh number instead of failing the checkout
  const attempt = () => sequelize.transaction(async (t) => {
    const o = await NfcOrder.create({
      ...data,
      order_number: module.exports.orderNumber(), access_token: crypto.randomBytes(16).toString('hex'),
      nfc_card_id: first ? first.product.id : null, quantity: q.lines.reduce((a, l) => a + l.quantity, 0) || (q.plan_lines || []).reduce((a, l) => a + l.quantity, 0) || 1, unit_price: first ? first.unit_price : (q.plan_lines?.[0]?.unit_price || 0),
      order_type: q.order_type || 'nfc_profile', sample_credit: q.sample_credit || 0, plan_credit: q.plan_credit || 0, subtotal: q.subtotal, discount: q.discount, discount_type: q.discount ? q.discount_type : null, discount_value: q.discount ? q.discount_value : 0, tax_amount: q.tax, delivery_charges: q.delivery, cod_charges: q.cod, amount: q.total,
      status_history: [{ status: 'pending', at: new Date(), by: data.source === 'shop' ? 'customer' : 'system' }],
    }, { transaction: t });
    for (const l of q.lines) {
      await NfcOrderItem.create({ nfc_order_id: o.id, nfc_card_id: l.product.id, name: l.name, variant: l.variant, quantity: l.quantity, unit_price: l.unit_price, customization: l.customization, customization_price: l.customization_price, total: l.total }, { transaction: t });
    }
    for (const pl of q.plan_lines || []) await NfcOrderItem.create({ nfc_order_id: o.id, nfc_card_id: null, name: pl.name, variant: null, quantity: pl.quantity, unit_price: pl.unit_price, customization: false, customization_price: 0, total: pl.total }, { transaction: t });
    await stock.take(q.lines, o, t); // pieces leave the product / variation stock; refused when there are not enough
    return o;
  });
  let order;
  for (let i = 0; ; i++) {
    try { order = await attempt(); break; } catch (e) {
      const dup = e?.name === 'SequelizeUniqueConstraintError' && (e.fields?.order_number !== undefined || (e.errors || []).some((x) => x.path === 'order_number') || /order_number/.test(e.parent?.message || ''));
      if (!dup || i >= 4) throw e;
    }
  }
  const s = await settings.all();
  const { appUrl } = require('../config');
  if (order.email && !(await isDummyEmail(order.email))) mail.sendTemplate('order_placed', order.email, { name: order.name, order: order.order_number, total: `${s.shop_currency_icon || 'Rs'} ${Number(order.amount).toLocaleString('en-US')}`, payment: order.is_cod ? 'Cash on delivery' : order.payment_type, track_url: `${appUrl}/track/${order.order_number}?t=${order.access_token}` }).catch(() => {});
  messaging.orderEvent('order_placed', order).catch(() => {});
  messaging.orderEvent('admin_order_placed', order).catch(() => {});
  if ((await settings.get('invoice_auto_orders')) !== '0') await require('./invoices').fromOrder(order.id).catch((e) => console.error('[invoice]', e.message)); // the invoice exists from the moment the order is placed
  require('./extras').slack('nfc_order', `New order ${order.order_number} from ${order.name} (${order.city || '-'}) - ${order.amount}`).catch?.(() => {});
  return order;
}

/** Move an order through the workflow */
async function setStatus(order, status, { actor, note, vendorId } = {}) {
  if (!ALL_STATUSES.includes(status)) throw new HttpError(422, 'Unknown status');
  if (order.order_status === status) return order;
  const prev = order.order_status;
  // a courier delivery cannot be sent or delivered without a courier and a tracking number (office collection and digital orders have none)
  if (['shipped', 'delivered'].includes(status) && order.fulfilment === 'delivery' && (!String(order.courier || '').trim() || !String(order.tracking_number || '').trim())) {
    throw new HttpError(422, 'Add the courier and the tracking number first, then dispatch the order');
  }
  if (status === 'shipped' && !order.stock_consumed) await inventory.consumeForOrder(order, vendorId ?? order.stock_vendor_id, actor?.id);
  if ((status === 'cancelled' || status === 'returned') && order.stock_consumed) await inventory.restoreForOrder(order, actor?.id);
  if (status === 'cancelled' || status === 'returned') await stock.give(order, actor);
  const history = [...(order.status_history || []), { status, at: new Date(), by: actor ? `${actor.first_name} ${actor.last_name}`.trim() : 'system', note: note || undefined }];
  const data = { order_status: status, status_history: history };
  if (status === 'shipped') data.dispatched_at = new Date();
  // office collection is paid at the counter. Cash on delivery is NOT paid yet: the courier still owes it until a COD settlement is recorded
  if (status === 'delivered') { data.delivered_at = new Date(); if (!order.is_cod && order.payment_type === 'collection') data.payment_status = 'paid'; }
  await order.update(data);
  // e-mail for portal orders (existing template) + WhatsApp/SMS step messages
  if (order.email && !(await isDummyEmail(order.email))) {
    // every step of the journey is e-mailed with a link to follow the order; the dispatch step carries the courier and tracking number
    const { appUrl } = require('../config'); const esc = mail.esc;
    const details = status === 'shipped' && (order.courier || order.tracking_number) ? `<p><b>Courier:</b> ${esc(order.courier || '-')}<br><b>Tracking number:</b> ${esc(order.tracking_number || '-')}</p>${Number(order.delivery_charges) > 0 ? `<p><b>Delivery fee:</b> ${esc(Number(order.delivery_charges).toLocaleString('en-US'))}</p>` : ''}`
      : status === 'delivered' ? '<p>Thank you for your order!</p>' : status === 'cancelled' ? '<p>If you did not ask for this, please contact us.</p>' : '';
    mail.sendTemplate('nfc_status', order.email, { order: order.order_number, status: LABELS[status], details_html: details, track_url: `${appUrl}/track/${order.order_number}?t=${order.access_token}` }).catch(() => {});
  }
  messaging.orderEvent(`order_${status}`, order).catch(() => {});
  if (status === 'shipped') messaging.orderEvent('admin_order_shipped', order).catch(() => {});
  if (status === 'confirmed' && prev === 'pending' && (await settings.get('invoice_auto_orders')) !== '0') require('./invoices').fromOrder(order.id).catch((e) => console.error('[invoice]', e.message));
  return order;
}

/**
 * Renewal orders add their plan to the customer's subscription once they are paid (never twice).
 * Called when an order is created as paid and whenever its payment status changes to paid.
 */
async function applyRenewal(order) {
  if (!order || !['renewal', 'upgrade'].includes(order.order_type) || order.plan_applied_at || order.payment_status !== 'paid' || !order.user_id) return null;
  const { NfcOrderItem, NfcCard, Plan } = M();
  const item = await NfcOrderItem.findOne({ where: { nfc_order_id: order.id }, include: [{ model: NfcCard, as: 'product' }] });
  const planId = item?.product?.plan_id;
  const plan = planId ? await Plan.findByPk(planId) : null;
  if (!plan) return null;
  const subs = require('./subscription');
  // claim the order first (atomic): two confirmations arriving together (gateway webhook + admin approval) must not both apply the plan
  const { NfcOrder } = M();
  const [claimed] = await NfcOrder.update({ plan_applied_at: new Date() }, { where: { id: order.id, plan_applied_at: null } });
  if (!claimed) return null;
  try {
    // renewal: the new period follows the current one. upgrade: the new plan starts now, the unused time was credited in the price
    const sub = order.order_type === 'upgrade'
      ? await subs.activate(order.user_id, plan, { amount: order.amount, paymentType: order.payment_type || 'upgrade' })
      : await subs.renew(order.user_id, plan, { amount: order.amount, paymentType: order.payment_type || 'renewal' });
    order.plan_applied_at = new Date();
    return sub;
  } catch (e) { await NfcOrder.update({ plan_applied_at: null }, { where: { id: order.id } }); throw e; } // let a retry apply it
}

/** Revenue-recognised orders (for analytics): delivered, or paid and not cancelled/returned */
const revenueWhere = () => ({ [Op.or]: [{ order_status: 'delivered' }, { payment_status: 'paid', order_status: { [Op.notIn]: ['cancelled', 'returned'] } }] });

/** move the order's totals by `delta` (the plan lines changed): discount, tax and amount follow like when items are added */
async function applyDelta(order, delta, transaction) {
  const subtotal = Math.max(0, r2(Number(order.subtotal) + delta));
  const discount = Math.min(subtotal, order.discount_type === 'percent' && Number(order.discount_value) > 0 ? r2((subtotal * Math.min(100, Number(order.discount_value))) / 100) : r2(order.discount));
  const credits = Number(order.sample_credit || 0) + Number(order.plan_credit || 0);
  const rate = Number(await settings.get('nfc_tax_rate')) || 0;
  const tax = order.is_cod ? r2(((subtotal - discount - credits) * rate) / 100) : r2(order.tax_amount);
  const amount = r2(subtotal - discount - credits + tax + Number(order.delivery_charges || 0) + Number(order.cod_charges || 0));
  await order.update({ subtotal, discount, discount_value: order.discount_type === 'percent' ? order.discount_value : discount, tax_amount: tax, amount }, { transaction });
}

/**
 * The plan lines of an order always follow the plans of its links (a link got another plan, or a link was added later):
 * one line per plan with the number of links. A price typed for a plan line is kept for as many links as it covered; the others
 * take the plan's price. Not done once the order is paid or closed (the money is settled then). Returns { priced, delta }.
 */
async function resyncPlanLines(orderId) {
  const X = M();
  const order = await X.NfcOrder.findByPk(orderId);
  if (!order || order.payment_status === 'paid' || ['cancelled', 'returned'].includes(order.order_status)) return { priced: false, delta: 0 };
  const links = await X.ShortLink.findAll({ where: { nfc_order_id: orderId, kind: ['vcard', 'review'] }, attributes: ['plan_id'] });
  if (!links.length) return { priced: false, delta: 0 };
  const count = new Map(); for (const l of links) if (l.plan_id) count.set(l.plan_id, (count.get(l.plan_id) || 0) + 1);
  const plans = count.size ? new Map((await X.Plan.findAll({ where: { id: [...count.keys()] }, attributes: ['id', 'name', 'price'] })).map((p) => [p.id, p])) : new Map();
  const old = (await X.NfcOrderItem.findAll({ where: { nfc_order_id: orderId, nfc_card_id: null }, order: [['id', 'ASC']] })).filter((it) => /^Plan: /.test(it.name));
  // what the plan lines should be
  const want = [];
  for (const [pid, n] of count) {
    const plan = plans.get(pid); if (!plan) continue;
    const name = `Plan: ${plan.name}`; let left = n;
    for (const it of old.filter((x) => x.name === name)) { const take = Math.min(left, Number(it.quantity)); if (take > 0) { want.push({ name, quantity: take, unit_price: Number(it.unit_price) }); left -= take; } }
    if (left > 0) want.push({ name, quantity: left, unit_price: r2(plan.price) });
  }
  const merged = new Map(); for (const w of want) { const k = `${w.name}|${r2(w.unit_price)}`; const m = merged.get(k); if (m) m.quantity += w.quantity; else merged.set(k, { ...w }); }
  want.length = 0; want.push(...merged.values());
  const key = (rows) => rows.map((r) => `${r.name}|${Number(r.quantity)}|${r2(r.unit_price)}`).sort().join(';');
  const oldMerged = new Map(); for (const it of old) { const k = `${it.name}|${r2(it.unit_price)}`; oldMerged.set(k, (oldMerged.get(k) || 0) + Number(it.quantity)); }
  const sameRows = oldMerged.size === want.length && want.every((w) => oldMerged.get(`${w.name}|${r2(w.unit_price)}`) === w.quantity);
  if (sameRows && old.length === want.length) return { priced: false, delta: 0 };
  const oldSum = old.reduce((a, it) => a + Number(it.unit_price) * Number(it.quantity), 0); const newSum = want.reduce((a, it) => a + it.unit_price * it.quantity, 0);
  const delta = r2(newSum - oldSum);
  await X.sequelize.transaction(async (transaction) => {
    for (const it of old) await it.destroy({ transaction });
    for (const w of want) await X.NfcOrderItem.create({ nfc_order_id: orderId, nfc_card_id: null, name: w.name, variant: null, quantity: w.quantity, unit_price: w.unit_price, customization: false, customization_price: 0, total: r2(w.unit_price * w.quantity) }, { transaction });
    if (delta) await applyDelta(order, delta, transaction);
  });
  return { priced: true, delta };
}
/** a link of an order got another plan: the order follows (see resyncPlanLines) */
const changeLinkPlan = (link) => (link.nfc_order_id ? resyncPlanLines(link.nfc_order_id) : Promise.resolve({ priced: false, delta: 0 }));

module.exports = { changeLinkPlan, resyncPlanLines, applyPlanCharges, NO_SHIP_TYPES, applyRenewal, ORDER_TYPES, parseTiers, tierFor, afterDiscount, STEPS, ALL_STATUSES, LABELS, quote, create, setStatus, revenueWhere, orderNumber, dummyDomain, isDummyEmail };
