/*
 * Admin: orders (shop + portal) with courier + workflow, product costing (BOM), dynamic short links, invoices,
 * finance (accounts, partners, expenses/income, courier settlements, ledger, profit analytics), inventory
 * (items, stock movements, transfers, purchases/imports), printing vendors (rates, bills, payments),
 * announcements, activity / message logs, roles meta, security bans.
 */
const express = require('express');
const dayjs = require('dayjs');
const { Op } = require('sequelize');
const sanitizeHtml = require('sanitize-html');
const M = require('../../models');
const { isSuperAdmin } = require('../../middleware/auth');
const crud = require('../../utils/crud');
const { wrap, fail, validate, pick, toBool, paginate, paged } = require('../../utils/http');
const { makeUpload, fileUrl, removeFile, DOC_TYPES } = require('../../middleware/upload');
const settings = require('../../services/settings');
const orders = require('../../services/orders');
const leopards = require('../../services/leopards');
const messaging = require('../../services/messaging');
const inventory = require('../../services/inventory');
const invoices = require('../../services/invoices');
const finance = require('../../services/finance');
const shortlinks = require('../../services/shortlinks');
const perms = require('../../services/permissions');
const security = require('../../services/security');
const links = require('../../services/links');
const stock = require('../../services/stock');
const mail = require('../../services/mail');
const docs = require('../../services/documents');
const { appUrl, clientUrl } = require('../../config');
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const subs = require('../../services/subscription');
const onboarding = require('../../services/onboarding');
const productsync = require('../../services/productsync');
const contacttags = require('../../services/contacttags');

const r = express.Router();
const r2 = (n) => Math.round(Number(n || 0) * 100) / 100;
const jsonList = (v) => { if (Array.isArray(v)) return v; try { const j = JSON.parse(v); return Array.isArray(j) ? j : []; } catch { return []; } };
const richText = (h) => sanitizeHtml(String(h || ''), { allowedTags: sanitizeHtml.defaults.allowedTags.concat(['img', 'h1', 'h2', 'span', 'u', 's']), allowedAttributes: { ...sanitizeHtml.defaults.allowedAttributes, '*': ['class', 'style'], img: ['src', 'alt'] }, allowedSchemes: ['http', 'https', 'mailto', 'tel'] });
const docUpload = (folder) => makeUpload(folder, { types: DOC_TYPES, maxMb: 8 });
const today = () => dayjs().format('YYYY-MM-DD');

/* ============================================================== meta */
r.get('/roles/meta', (_req, res) => res.json({ modules: perms.ADMIN_MODULES, defaults: { manager: perms.DEFAULTS.manager, supervisor: perms.DEFAULTS.supervisor } }));
r.get('/security/bans', isSuperAdmin, (_req, res) => res.json({ data: security.bannedList() }));
r.delete('/security/bans/:ip', isSuperAdmin, (req, res) => { security.unban(req.params.ip); res.json({ message: 'IP unbanned' }); });

/* ============================================================== products (shop) */
const PRODUCT_FIELDS = ['name', 'description', 'price', 'status', 'slug', 'category', 'sku', 'short_description', 'compare_price', 'customization_price', 'size_label', 'variants', 'featured', 'show_in_shop', 'sort', 'weight_grams', 'extra_cost', 'track_stock', 'plan_id', 'product_kind', 'discount_type', 'discount_value', 'sample_price', 'wholesale_tiers', 'no_wholesale_tiers', 'tags_per_unit', 'order_source_id', 'manage_stock', 'stock_qty', 'low_stock_threshold', 'allow_backorder'];
const PRODUCT_KINDS = ['plan', 'reprint', 'airport_tag', 'contact_tag', 'blank_card', 'nfc_profile', 'social_static', 'social_dynamic', 'social_profile', 'printing', 'digital'];
const slugify = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 140);
r.get('/nfc-cards/:id/components', wrap(async (req, res) => {
  const rows = await M.ProductComponent.findAll({ where: { nfc_card_id: req.params.id }, include: [{ model: M.InventoryItem, as: 'item' }] });
  res.json({ data: rows, unit_cost: await inventory.productUnitCost(req.params.id) });
}));
r.put('/nfc-cards/:id/components', wrap(async (req, res) => {
  const p = await M.NfcCard.findByPk(req.params.id);
  if (!p) fail(404, 'Not found');
  const raw = jsonList(req.body.components).filter((c) => c.inventory_item_id);
  if (raw.some((c) => !(Number(c.quantity) > 0))) fail(422, 'Validation failed', { components: 'Every component quantity must be more than 0' });
  if (req.body.extra_cost !== undefined && !(Number(req.body.extra_cost || 0) >= 0)) fail(422, 'Validation failed', { extra_cost: 'Extra cost cannot be negative' });
  const list = raw;
  await M.ProductComponent.destroy({ where: { nfc_card_id: p.id } });
  for (const c of list) await M.ProductComponent.create({ nfc_card_id: p.id, inventory_item_id: Number(c.inventory_item_id), quantity: Number(c.quantity) });
  if (req.body.extra_cost !== undefined) await p.update({ extra_cost: r2(req.body.extra_cost) });
  res.json({ message: 'Costing saved', unit_cost: await inventory.productUnitCost(p.id) });
}));
/** paginated, searchable product list (the shop catalogue and items synced from order sources are different things); `all=1` keeps the full list for dropdowns */
/* product categories (the dropdown on the product form) */
r.use('/product-categories', crud(M.ProductCategory, { fields: ['name', 'sort', 'status'], booleans: ['status'], rules: { name: 'required|max:60', sort: 'integer|minv:0' }, search: ['name'], order: [['sort', 'ASC'], ['name', 'ASC']],
  beforeSave: async (data, _req, row) => {
    _req._oldName = row?.name;
    if (data.name !== undefined) {
      data.name = String(data.name).trim();
      if (await M.ProductCategory.findOne({ where: { name: data.name, id: { [Op.ne]: row?.id || 0 } } })) fail(422, 'Validation failed', { name: 'This category already exists' });
    }
    return data;
  },
  afterSave: async (row, req) => { if (req._oldName && req._oldName !== row.name) await M.NfcCard.update({ category: row.name }, { where: { category: req._oldName } }); },
}));
/** one image per variation (a colour, a material): uploaded after the product exists */
const variantImage = makeUpload('nfc', { maxMb: 4 }).single('image');
r.post('/nfc-cards/:id/variant-image', variantImage, wrap(async (req, res) => {
  const p = await M.NfcCard.findByPk(req.params.id); if (!p) fail(404, 'Not found');
  const name = String(req.body.variant || '');
  if (!(p.variants || []).some((v) => v.name === name)) fail(422, 'Validation failed', { variant: 'Choose one of the product\'s variations' });
  if (!req.file) fail(422, 'Validation failed', { image: 'Choose an image' });
  const url = fileUrl('nfc', req.file); const old = p.variants.find((v) => v.name === name)?.image;
  await p.update({ variants: p.variants.map((v) => (v.name === name ? { ...v, image: url } : v)) });
  if (old && old !== url) removeFile(old);
  res.json({ data: { variant: name, image: url }, message: 'Image saved' });
}));
r.delete('/nfc-cards/:id/variant-image', wrap(async (req, res) => {
  const p = await M.NfcCard.findByPk(req.params.id); if (!p) fail(404, 'Not found');
  const name = String(req.query.variant || ''); const old = (p.variants || []).find((v) => v.name === name)?.image;
  await p.update({ variants: (p.variants || []).map((v) => (v.name === name ? { ...v, image: undefined } : v)) });
  if (old) removeFile(old);
  res.json({ message: 'Image removed' });
}));
/** manual stock change: { variant, change: +5 / -2 } adds or removes pieces, { variant, set: 40 } counts them again; always logged */
r.post('/nfc-cards/:id/stock', wrap(async (req, res) => {
  const p = await M.NfcCard.findByPk(req.params.id); if (!p) fail(404, 'Not found');
  await stock.adjust(p, { variant: req.body.variant, change: req.body.change, set: req.body.set, note: req.body.note }, req.user);
  const fresh = await M.NfcCard.findByPk(p.id);
  res.json({ data: { id: fresh.id, stock_qty: fresh.stock_qty, variants: fresh.variants, stock: stock.summary(fresh) }, message: 'Stock updated' });
}));
r.get('/nfc-cards/:id/stock-log', wrap(async (req, res) => {
  const rows = await M.ProductStockLog.findAll({ where: { nfc_card_id: req.params.id }, include: [{ model: M.NfcOrder, attributes: ['id', 'order_number'] }, { model: M.User, as: 'creator', attributes: ['first_name', 'last_name'] }], order: [['id', 'DESC']], limit: 100 });
  res.json({ data: rows });
}));
r.get('/nfc-cards', (req, res, next) => (req.query.all === '1' ? next() : wrap(async () => {
  const p = paginate(req, 24);
  const where = {};
  const q = String(req.query.search || '').trim().slice(0, 100);
  if (q) where[Op.or] = ['name', 'sku', 'category'].map((f) => ({ [f]: { [Op.like]: `%${q.replace(/[%_]/g, '')}%` } }));
  if (req.query.source === 'shop') where.order_source_id = null;
  else if (req.query.source === 'synced') where.order_source_id = { [Op.ne]: null };
  else if (req.query.source) where.order_source_id = Number(req.query.source) || -1;
  if (req.query.visibility === 'shown') where.show_in_shop = true; else if (req.query.visibility === 'hidden') where.show_in_shop = false;
  if (req.query.sku === 'missing') where[Op.and] = [...(where[Op.and] || []), { [Op.or]: [{ sku: null }, { sku: '' }] }];
  if (req.query.category) where.category = req.query.category;
  const { rows, count } = await M.NfcCard.findAndCountAll({ where, order: [['id', 'DESC']], limit: p.limit, offset: p.offset, include: [{ model: M.Plan, as: 'plan', attributes: ['id', 'name', 'frequency'] }, { model: M.OrderSource, as: 'order_source', attributes: ['id', 'name'], required: false }] });
  const total = await M.NfcCard.count();
  const synced = await M.NfcCard.count({ where: { order_source_id: { [Op.ne]: null } } });
  res.json({ ...paged(rows, count, p), totals: { all: total, synced, shop: total - synced } });
})(req, res, next)));
r.use('/nfc-cards', crud(M.NfcCard, {
  fields: PRODUCT_FIELDS, booleans: ['status', 'featured', 'show_in_shop', 'track_stock', 'no_wholesale_tiers', 'manage_stock', 'allow_backorder'], files: ['front_image', 'back_image'], folder: 'nfc',
  rules: { name: 'required|max:120', sort: 'integer|minv:0', price: 'required|numeric|minv:0', compare_price: 'numeric|minv:0', customization_price: 'numeric|minv:0', sku: 'max:80' }, search: ['name', 'sku', 'category'], order: [['id', 'DESC']],
  include: [{ model: M.Plan, as: 'plan', attributes: ['id', 'name', 'frequency'] }],
  afterSave: async (row, req) => {
    if (!row.manage_stock) return;
    const b = req._stockBefore; const vs = row.variants || [];
    const rows = [];
    if (vs.length) for (const v of vs) { const was = b?.manage ? Number((b.variants.find((x) => x.name === v.name) || {}).stock || 0) : 0; if (Number(v.stock || 0) !== was) rows.push({ variant: v.name, change: Number(v.stock || 0) - was, balance: Number(v.stock || 0) }); }
    else { const was = b?.manage ? Number(b.qty || 0) : 0; if (Number(row.stock_qty) !== was) rows.push({ variant: null, change: Number(row.stock_qty) - was, balance: Number(row.stock_qty) }); }
    for (const x of rows) await M.ProductStockLog.create({ nfc_card_id: row.id, ...x, reason: b ? 'adjust' : 'set', note: b ? 'Edited on the product' : 'Opening stock', created_by: req.user?.id || null });
  },
  beforeSave: async (data, _req, row) => {
    if (data.sku !== undefined) {
      data.sku = String(data.sku || '').trim().toUpperCase() || null;
      if (data.sku && (await M.NfcCard.findOne({ where: { sku: data.sku, id: { [Op.ne]: row?.id || 0 } }, attributes: ['id', 'name'] }))) fail(422, 'Validation failed', { sku: 'This SKU is already used by another product' });
    }
    if (data.compare_price !== undefined && data.compare_price !== null && data.compare_price !== '' && Number(data.compare_price) > 0 && Number(data.compare_price) < Number(data.price ?? row?.price ?? 0)) fail(422, 'Validation failed', { compare_price: 'Compare-at price cannot be lower than the price' });
    if (data.plan_id !== undefined) data.plan_id = Number(data.plan_id) || null; // empty = non-plan product
    if (data.order_source_id !== undefined) data.order_source_id = Number(data.order_source_id) || null;
    if (data.product_kind !== undefined) data.product_kind = PRODUCT_KINDS.includes(data.product_kind) ? data.product_kind : null;
    if (data.discount_type !== undefined) data.discount_type = ['fixed', 'percent'].includes(data.discount_type) ? data.discount_type : null;
    if (data.discount_value !== undefined) data.discount_value = Math.max(0, r2(data.discount_value));
    if (data.discount_type === 'percent' && Number(data.discount_value) > 100) data.discount_value = 100;
    if (data.tags_per_unit !== undefined) data.tags_per_unit = Math.min(50, Math.max(1, parseInt(data.tags_per_unit, 10) || 1));
    if (data.sample_price !== undefined) data.sample_price = data.sample_price === '' || data.sample_price === null ? null : Math.max(0, r2(data.sample_price));
    if (data.wholesale_tiers !== undefined) { const t = orders.parseTiers(data.wholesale_tiers); data.wholesale_tiers = t.length ? t : null; } // empty = use the global tiers
    if (row?.order_source_id && data.price !== undefined && r2(data.price) !== r2(row.price)) data.price_locked = true; // hand-edited price: the sync keeps it
    // the SKU is written for you: the first letters of the name and a running number (TNC-001); variations get TNC-001-01, TNC-001-02...
    const name = String(data.name ?? row?.name ?? '');
    if (!String(data.sku ?? row?.sku ?? '').trim()) {
      const words = name.toUpperCase().replace(/[^A-Z0-9 ]/g, ' ').split(/\s+/).filter(Boolean);
      const prefix = (words.length > 1 ? words.map((w) => w[0]).join('').slice(0, 4) : (words[0] || 'P').slice(0, 3)) || 'P';
      const used = (await M.NfcCard.findAll({ where: { sku: { [Op.like]: `${prefix}-%` } }, attributes: ['sku'] })).map((x) => parseInt(String(x.sku).split('-')[1], 10) || 0);
      data.sku = `${prefix}-${String(Math.max(0, ...used) + 1).padStart(3, '0')}`;
    }
    const productSku = String(data.sku ?? row?.sku ?? '');
    if (data.variants !== undefined) {
      const seen = new Set(); const before = new Map((row?.variants || []).map((x) => [x.name.toLowerCase(), x]));
      const incoming = jsonList(data.variants).filter((v) => v && String(v.name || '').trim());
      let next = Math.max(0, ...incoming.map((v) => parseInt(String(v.sku || before.get(String(v.name).trim().toLowerCase())?.sku || '').split('-').pop(), 10) || 0));
      data.variants = incoming.map((v) => {
        const name = String(v.name).trim().slice(0, 60);
        if (seen.has(name.toLowerCase())) fail(422, 'Validation failed', { variants: `The variation "${name}" is listed twice` });
        seen.add(name.toLowerCase());
        const hasPrice = v.price !== undefined && v.price !== null && v.price !== '';
        if (hasPrice && Number(v.price) < 0) fail(422, 'Validation failed', { variants: `The price of "${name}" cannot be negative` });
        const price = hasPrice ? r2(v.price) : r2(Number(data.price ?? row?.price ?? 0) + Number(v.price_delta || 0));
        let sku = String(v.sku || before.get(name.toLowerCase())?.sku || '').trim().toUpperCase().slice(0, 60);
        if (!sku) { next += 1; sku = `${productSku}-${String(next).padStart(2, '0')}`; }
        return { name, image: (/^\/uploads\/[\w./-]+$/.test(String(v.image || '')) ? String(v.image) : (before.get(name.toLowerCase())?.image || undefined)), sku, price, stock: Math.max(0, parseInt(v.stock, 10) || 0), group: String(v.group || '').trim().slice(0, 60) || undefined, plan_id: Number(v.plan_id) || undefined, enabled: v.enabled === false || v.enabled === 'false' ? false : undefined };
      });
      // variations of one group are the same physical piece: they share the quantity of the first of them
      const first = new Map(); for (const v of data.variants) if (v.group) { if (!first.has(v.group)) first.set(v.group, v.stock); v.stock = first.get(v.group); }
      if (data.variants.length) data.price = Math.min(...data.variants.map((v) => v.price)); // a product with variations shows its lowest price
    }
    if (data.stock_qty !== undefined) data.stock_qty = Math.max(0, parseInt(data.stock_qty, 10) || 0);
    if (data.low_stock_threshold !== undefined) data.low_stock_threshold = Math.max(0, parseInt(data.low_stock_threshold, 10) || 0);
    // quantities typed in the form are logged afterwards (afterSave) so the stock history shows who changed what
    _req._stockBefore = row ? { manage: row.manage_stock, qty: row.stock_qty, variants: row.variants || [] } : null;
    const base = slugify(data.slug || data.name || row?.name) || `product-${Date.now()}`;
    if (!row || (data.slug !== undefined && data.slug !== row.slug) || !row.slug) {
      let slug = base; let i = 1;
      while (await M.NfcCard.findOne({ where: { slug, id: { [Op.ne]: row?.id || 0 } } })) slug = `${base}-${++i}`;
      data.slug = slug;
    }
    return data;
  },
}));

/* ============================================================== orders */
const ORDER_INCLUDE = () => [
  { model: M.User, attributes: ['id', 'first_name', 'last_name', 'email'] }, { model: M.Vcard, attributes: ['id', 'name', 'url_alias'] },
  { model: M.NfcCard, attributes: ['id', 'name', 'front_image'] }, { model: M.NfcOrderItem, as: 'items' }, M.Transaction,
  { model: M.OrderSource, as: 'order_source', attributes: ['id', 'name'] }, { model: M.User, as: 'creator', attributes: ['id', 'first_name', 'last_name', 'role'] },
  { model: M.GuestCustomer, as: 'guest', attributes: ['id', 'name'] }, { model: M.User, as: 'organisation', attributes: ['id', 'first_name', 'last_name'], include: [{ model: M.Organisation, attributes: ['name', 'logo'] }] },
];
const listOrders = wrap(async (req, res) => {
  const p = paginate(req);
  const where = {};
  for (const k of ['order_status', 'payment_status', 'source', 'order_source_id', 'fulfilment', 'created_by', 'order_type']) if (req.query[k]) where[k] = req.query[k];
  if (req.query.customer === 'guest') where.guest_customer_id = { [Op.ne]: null };
  if (req.query.customer === 'organisation') where.organisation_id = { [Op.ne]: null };
  if (req.query.customer === 'registered') Object.assign(where, { user_id: { [Op.ne]: null }, organisation_id: null });
  for (const k of ['guest_customer_id', 'organisation_id']) if (req.query[k]) where[k] = req.query[k];
  if (req.query.is_cod !== undefined && req.query.is_cod !== '') where.is_cod = toBool(req.query.is_cod);
  if (req.query.courier === 'booked') where.tracking_number = { [Op.ne]: null };
  if (req.query.courier === 'unbooked') where.tracking_number = null;
  if (req.query.from) where.created_at = { [Op.gte]: dayjs(req.query.from).startOf('day').toDate(), ...(req.query.to ? { [Op.lte]: dayjs(req.query.to).endOf('day').toDate() } : {}) };
  const q = (req.query.search || '').trim();
  if (q) {
    where[Op.or] = ['order_number', 'name', 'email', 'phone', 'company_name', 'tracking_number', 'city'].map((f) => ({ [f]: { [Op.like]: `%${q.replace(/[%_]/g, '')}%` } }));
    // a phone typed as +92 300 1234567 finds 03001234567 and the other way round: compare the last 10 digits with the spaces and dashes removed
    const digits = q.replace(/\D/g, '');
    if (digits.length >= 7) where[Op.or].push(M.sequelize.where(M.sequelize.fn('REPLACE', M.sequelize.fn('REPLACE', M.sequelize.fn('REPLACE', M.sequelize.col('nfc_order.phone'), ' ', ''), '-', ''), '+', ''), { [Op.like]: `%${digits.slice(-10)}%` }));
  }
  const { rows, count } = await M.NfcOrder.findAndCountAll({ where, order: [['id', 'DESC']], limit: p.limit, offset: p.offset, include: ORDER_INCLUDE(), distinct: true });
  const counts = await M.NfcOrder.count({ group: ['order_status'] });
  res.json({ ...paged(rows, count, p), counts: Object.fromEntries(counts.map((c) => [c.order_status, c.count])), labels: orders.LABELS, steps: orders.STEPS });
});
r.get('/orders', listOrders);
r.get('/nfc-orders', listOrders);

r.get('/orders/:id', wrap(async (req, res) => {
  // the plan lines follow the order's links and the invoice follows the order: opening an order puts both right
  if ((await orders.resyncPlanLines(Number(req.params.id)).catch(() => ({}))).priced) await invoices.refreshFromOrder(Number(req.params.id)).catch(() => {});
  const o = await M.NfcOrder.findByPk(req.params.id, { include: ORDER_INCLUDE() });
  if (!o) fail(404, 'Not found');
  const [invoice, messages, movements, links, vendors, accounts] = await Promise.all([
    M.Invoice.findOne({ where: { nfc_order_id: o.id }, attributes: ['id', 'number', 'status', 'total', 'paid_amount', 'token'] }),
    M.MessageLog.findAll({ where: { nfc_order_id: o.id }, order: [['id', 'DESC']], limit: 50 }),
    M.StockMovement.findAll({ where: { nfc_order_id: o.id }, include: [{ model: M.InventoryItem, as: 'item', attributes: ['name'] }, { model: M.Vendor, as: 'location', attributes: ['name'] }] }),
    M.ShortLink.findAll({ where: { nfc_order_id: o.id } }),
    M.Vendor.findAll({ where: { status: true }, attributes: ['id', 'name', 'type'] }),
    M.FinanceAccount.findAll({ where: { status: true }, attributes: ['id', 'name', 'type'], order: [['id', 'ASC']] }),
  ]);
  res.json({ tax_rate: Number(await settings.get('nfc_tax_rate')) || 0, tax_name: (await settings.get('nfc_tax_name')) || 'Tax', accounts, delivery_default: Number((await settings.get('delivery_charges')) || 0), data: o, invoice, messages, movements, links: links.map((l) => ({ ...l.toJSON(), short_url: shortlinks.shortUrl(l.code) })), vendors, labels: orders.LABELS, steps: orders.STEPS, track_url: `${appUrl}/track/${o.order_number}?t=${o.access_token}` });
}));

/* ---------------------------------------------- admin creates an order (wizard: phone / WhatsApp / walk-in / other websites) */
/** credit for a bulk order that follows a sample order: the sample products' total (never delivery), once per sample order */
async function sampleCreditFor(b) {
  if (b.order_type !== 'wholesale' || !b.sample_order_id || (await settings.get('sample_credit_enable')) === '0') return { credit: 0, order: null };
  const so = await M.NfcOrder.findOne({ where: { id: b.sample_order_id, order_type: 'sample', order_status: { [Op.ne]: 'cancelled' } }, include: [{ model: M.NfcOrderItem, as: 'items' }] });
  if (!so) fail(422, 'Validation failed', { sample_order_id: 'Choose a sample order' });
  const used = await M.NfcOrder.count({ where: { parent_order_id: so.id, order_status: { [Op.ne]: 'cancelled' } } });
  if (used) fail(422, 'Validation failed', { sample_order_id: 'This sample order was already credited to a bulk order' });
  return { credit: r2((so.items || []).reduce((a, i) => a + Number(i.total), 0)), order: so };
}
/** upgrade: credit for the unused time of the current plan (an admin can type another amount) */
async function planCreditFor(b) {
  if (b.order_type !== 'upgrade') return 0;
  if (b.plan_credit !== undefined && b.plan_credit !== null && b.plan_credit !== '') return Math.max(0, r2(b.plan_credit));
  const uid = b.user_id || b.contact_id || b.organisation_id;
  return uid ? (await subs.upgradeCredit(uid)).credit : 0;
}
const adminQuoteOpts = async (b) => {
  const collection = b.fulfilment === 'collection';
  return {
    is_cod: !collection && !orders.NO_SHIP_TYPES.includes(b.order_type) && toBool(b.is_cod), collection, priceOverride: true, orderType: b.order_type || 'nfc_profile', allowEmpty: b.order_type === 'digital' && !jsonList(b.items).length, sampleCredit: (await sampleCreditFor(b)).credit, planCredit: await planCreditFor(b),
    discountType: b.discount_type === 'percent' ? 'percent' : 'fixed', discountValue: b.discount_value,
    delivery: b.delivery_charges === undefined || b.delivery_charges === null || b.delivery_charges === '' ? undefined : b.delivery_charges,
  };
};
const quoteJson = (q) => ({ ...q, lines: q.lines.map(({ product, ...l }) => ({ ...l, product_id: product.id })) });

r.get('/orders-meta', wrap(async (_req, res) => {
  const s = await settings.all();
  const [sources, products, plans, accounts] = await Promise.all([
    M.OrderSource.findAll({ where: { status: true }, attributes: ['id', 'name', 'url', 'last_synced_at', 'platform'], order: [['name', 'ASC']] }),
    M.NfcCard.findAll({ where: { status: true }, attributes: ['id', 'name', 'category', 'source_price', 'sku', 'images', 'price', 'variants', 'customization_price', 'plan_id', 'front_image', 'product_kind', 'order_source_id', 'discount_type', 'discount_value', 'sample_price', 'wholesale_tiers', 'no_wholesale_tiers', 'tags_per_unit', 'manage_stock', 'stock_qty', 'low_stock_threshold', 'allow_backorder'], include: [{ model: M.Plan, as: 'plan', attributes: ['id', 'name', 'price', 'frequency'] }], order: [['sort', 'ASC'], ['id', 'ASC']] }),
    M.Plan.findAll({ where: { status: true }, attributes: ['id', 'name', 'price', 'frequency'] }),
    M.FinanceAccount.findAll({ where: { status: true }, attributes: ['id', 'name', 'type'], order: [['id', 'ASC']] }),
  ]);
  res.json({
    sources, products, plans, accounts, dummy_domain: await orders.dummyDomain(), currency: s.shop_currency_icon || 'Rs',
    order_types: Object.entries(orders.ORDER_TYPES).map(([key, t]) => ({ key, ...t })), wholesale_tiers: orders.parseTiers(s.wholesale_tiers), sample_markup_percent: Number(s.sample_markup_percent || 0), sample_max_qty: Number(s.sample_max_qty || 5), sample_credit_enable: s.sample_credit_enable !== '0',
    delivery_charges: Number(s.delivery_charges || 0), cod_charges: Number(s.cod_charges || 0), tax_name: s.nfc_tax_name || 'Tax', tax_rate: Number(s.nfc_tax_rate || 0),
  });
}));
/* sample orders that can still be credited to a bulk order */
r.get('/sample-orders', wrap(async (req, res) => {
  const q = String(req.query.q || '').trim().slice(0, 80);
  const where = { order_type: 'sample', order_status: { [Op.ne]: 'cancelled' } };
  if (q) where[Op.or] = ['order_number', 'name', 'phone', 'company_name'].map((f) => ({ [f]: { [Op.like]: `%${q}%` } }));
  const rows = await M.NfcOrder.findAll({ where, include: [{ model: M.NfcOrderItem, as: 'items' }], order: [['id', 'DESC']], limit: 25 });
  const used = new Set((await M.NfcOrder.findAll({ where: { parent_order_id: rows.map((o) => o.id), order_status: { [Op.ne]: 'cancelled' } }, attributes: ['parent_order_id'], raw: true })).map((x) => x.parent_order_id));
  res.json({ data: rows.filter((o) => !used.has(o.id)).map((o) => ({ id: o.id, order_number: o.order_number, name: o.name, company_name: o.company_name, phone: o.phone, status: o.order_status, credit: r2((o.items || []).reduce((a, i) => a + Number(i.total), 0)), created_at: o.created_at })) });
}));
r.post('/orders/quote', wrap(async (req, res) => {
  const q = await orders.quote(jsonList(req.body.items), await adminQuoteOpts(req.body));
  res.json(quoteJson(await orders.applyPlanCharges(q, jsonList(req.body.links), { type: req.body.order_discount_type, value: req.body.order_discount_value }))); // plans are priced on their own; one more discount on the whole order
}));

/*
 * customer_type: existing (a registered customer, user_id) | new (creates an account + profile) |
 * organisation (organisation_id = owner, contact_id = the person who placed it) | guest (no account: Guest customers)
 */
const TAG_TYPES = ['contact_tag', 'airport_tag']; // order types that make contact tags
const phoneKey = (p) => String(p || '').replace(/\D/g, '').slice(-10) || null;
r.post('/orders', wrap(async (req, res) => {
  const b = req.body;
  const collection = b.fulfilment === 'collection';
  const type = ['existing', 'new', 'organisation', 'guest'].includes(b.customer_type) ? b.customer_type : toBool(b.create_account) ? 'new' : 'guest';
  // phone and address are optional for staff orders
  validate(b, { name: 'required|max:120', phone: 'phone', address: 'max:1000', city: 'max:120', email: `${type === 'new' ? 'required|' : ''}email|max:191`, company_name: 'max:150', discount_value: 'numeric', advance_amount: 'numeric|minv:0', delivery_charges: 'numeric|minv:0' });
  if (b.discount_type === 'percent' && Number(b.discount_value) > 100) fail(422, 'Validation failed', { discount_value: 'A percentage cannot be more than 100' });
  // a parcel that goes by courier needs somewhere to go and someone to call (office collection and digital orders do not)
  // (the one-page order form sends details_later: the address is added on the order afterwards, when the parcel is booked)
  if (!collection && !toBool(b.details_later) && !orders.NO_SHIP_TYPES.includes(b.order_type || 'nfc_profile')) {
    const miss = {};
    if (!String(b.phone || '').trim()) miss.phone = 'Phone number is required for courier delivery';
    if (!String(b.address || '').trim()) miss.address = 'Delivery address is required for courier delivery';
    if (!String(b.city || '').trim()) miss.city = 'City is required for courier delivery';
    if (Object.keys(miss).length) fail(422, Object.values(miss)[0], miss);
  }
  const source = b.order_source_id ? await M.OrderSource.findByPk(b.order_source_id) : null;
  if (b.order_source_id && !source) fail(422, 'Validation failed', { order_source_id: 'Unknown order source' });
  if (b.order_type && !orders.ORDER_TYPES[b.order_type]) fail(422, 'Validation failed', { order_type: 'Unknown order type' });
  if (TAG_TYPES.includes(b.order_type) && !contacttags.validPhone(contacttags.cleanPhone(b.phone))) fail(422, 'Validation failed', { phone: 'A tag needs the owner\'s phone number: that is who gets the messages' });
  // links asked for with the order (one set per product that has its link switch on): all checked before the order exists, so none is lost
  const linkSpecs = (Array.isArray(b.links) ? b.links : b.link && typeof b.link === 'object' ? [b.link] : []).slice(0, 500).map((l) => ({ kind: l.kind, planId: Number(l.plan_id) || null, qty: l.qty, names: l.names, title: l.title }));
  for (const sp of linkSpecs) await links.checkSpec(sp);
  // a digital profile alone (no product) is sold as its links: at least one is needed
  if (!jsonList(b.items).length && b.order_type === 'digital' && !linkSpecs.length) fail(422, 'Validation failed', { items: 'Add at least one link, or choose a product' });
  const sampleOf = (await sampleCreditFor(b)).order;
  if (['renewal', 'upgrade'].includes(b.order_type)) {
    // renewals and upgrades change the plan of an existing customer
    if (!['existing', 'organisation'].includes(type)) fail(422, 'Validation failed', { user_id: 'Choose the customer whose plan is being renewed' });
  }
  const q = await orders.quote(jsonList(b.items), await adminQuoteOpts(b));
  await orders.applyPlanCharges(q, jsonList(b.links), { type: b.order_discount_type, value: b.order_discount_value });
  if (['renewal', 'upgrade'].includes(b.order_type) && !q.lines.every((l) => l.product.plan_id)) fail(422, 'Validation failed', { items: `A ${b.order_type} needs a plan product` });
  if (b.order_type === 'upgrade' && q.lines.length !== 1) fail(422, 'Validation failed', { items: 'Choose one plan to upgrade to' });
  const email = b.email ? String(b.email).toLowerCase().trim() : null;
  const dummy = email ? await orders.isDummyEmail(email) : false;

  let user = null; let vcard = null; let account = null; let guest = null; let orgOwner = null;
  if (type === 'existing') {
    user = await M.User.findOne({ where: { id: b.user_id || 0, role: 'user' } });
    if (!user) fail(422, 'Validation failed', { user_id: 'Choose a customer' });
    if (user.is_organisation) orgOwner = user;
    else if (user.organisation_id) orgOwner = await M.User.findByPk(user.organisation_id);
  } else if (type === 'organisation') {
    orgOwner = await M.User.findOne({ where: { id: b.organisation_id || 0, role: 'user', is_organisation: true } });
    if (!orgOwner) fail(422, 'Validation failed', { organisation_id: 'Choose an organisation' });
    user = b.contact_id ? await M.User.findOne({ where: { id: b.contact_id, [Op.or]: [{ id: orgOwner.id }, { organisation_id: orgOwner.id }] } }) : orgOwner;
    if (!user) fail(422, 'Validation failed', { contact_id: 'This person is not in the organisation' });
  } else if (type === 'new') {
    // new customer: account + profile (plan comes from the products); an existing account with this e-mail is reused
    user = await M.User.findOne({ where: { email } });
    if (user && user.role !== 'user') fail(422, 'Validation failed', { email: 'This e-mail belongs to a staff account' });
    const plan = q.lines.find((l) => l.plan_id)?.plan_id;
    if (!user) {
      const password = crypto.randomBytes(6).toString('base64url');
      const [first, ...rest] = String(b.name).trim().split(/\s+/);
      user = await M.User.create({ first_name: first.slice(0, 100), last_name: rest.join(' ').slice(0, 100), email, contact: b.phone || null, role: 'user', password: await bcrypt.hash(password, 12), email_verified_at: new Date(), affiliate_code: crypto.randomBytes(5).toString('hex') });
      const planRow = plan ? await M.Plan.findByPk(plan) : null;
      if (planRow) await subs.activate(user.id, planRow, { paymentType: 'admin' }); else await subs.assignDefaultPlan(user.id);
      if (!dummy) mail.sendTemplate('welcome', email, { name: user.first_name, email, password, login_url: `${clientUrl}/login` }).catch(() => {});
      account = { created: true, email, password, plan: planRow?.name || null };
    } else {
      account = { created: false, email };
    }
  } else {
    // guest: recognised again by phone or e-mail, details refreshed
    const key = phoneKey(b.phone);
    guest = b.guest_customer_id ? await M.GuestCustomer.findByPk(b.guest_customer_id) : null;
    if (!guest && (key || email)) guest = await M.GuestCustomer.findOne({ where: { [Op.or]: [key && { phone_key: key }, email && { email }].filter(Boolean) }, order: [['id', 'DESC']] });
    const g = { name: b.name, phone: b.phone || null, phone_key: key, email, company_name: b.company_name || null, address: b.address || null, city: b.city || null };
    for (const k of Object.keys(g)) if (guest && (g[k] === null || g[k] === '')) delete g[k]; // keep known details when left empty
    guest = guest ? await guest.update(g) : await M.GuestCustomer.create(g);
  }
  if (user && (type === 'new' || type === 'existing' || type === 'organisation')) {
    vcard = await M.Vcard.findOne({ where: { user_id: user.id }, order: [['id', 'ASC']] });
    if (!vcard && type === 'new') vcard = await onboarding.defaultVcard(user, { force: true });
    if (vcard && type === 'new' && b.company_name && !vcard.company) await vcard.update({ company: String(b.company_name).slice(0, 150) });
    if (vcard && account) account.vcard_url = `${appUrl}/${vcard.url_alias}`;
  }

  if (b.order_type === 'upgrade') {
    // the customer needs a running plan, and the new one must be a different, more expensive plan
    const cur = await subs.current(user.id);
    const target = await M.Plan.findByPk(q.lines[0].product.plan_id);
    if (!cur || new Date(cur.ends_at) < new Date()) fail(422, 'Validation failed', { user_id: 'This customer has no running plan to upgrade. Use Renewal instead.' });
    if (cur.plan_id === target.id) fail(422, 'Validation failed', { items: 'The customer is already on this plan. Use Renewal to extend it.' });
    if (Number(target.price) <= Number(cur.plan_amount || 0)) fail(422, 'Validation failed', { items: 'That plan costs the same or less than the current one, so it is not an upgrade.' });
  }
  const isCod = !collection && !orders.NO_SHIP_TYPES.includes(b.order_type) && toBool(b.is_cod);
  // an advance is the only payment taken when the order is made; the rest (and how it is paid) is recorded when the order is completed
  const advance = r2(b.advance_amount);
  if (advance < 0 || advance > Number(q.total)) fail(422, 'Validation failed', { advance_amount: 'The advance cannot be more than the order total' });
  const advAccount = advance > 0 && b.advance_account_id ? await M.FinanceAccount.findByPk(b.advance_account_id) : null;
  if (advance > 0 && b.advance_account_id && !advAccount) fail(422, 'Validation failed', { advance_account_id: 'Choose a payment method from the list' });
  const payAccount = b.payment_account_id ? await M.FinanceAccount.findByPk(b.payment_account_id) : null;
  if (b.payment_account_id && !payAccount) fail(422, 'Validation failed', { payment_account_id: 'Choose a payment method from the list' });
  if (b.payment_status === 'paid' && !payAccount) fail(422, 'Validation failed', { payment_account_id: 'Choose the payment method the money was received in' });
  const o = await orders.create({
    payment_account_id: payAccount?.id || null,
    ...pick(b, ['name', 'phone', 'address', 'city', 'courier_city_id', 'company_name', 'designation', 'customer_note', 'admin_note']),
    email, user_id: user?.id || null, vcard_id: vcard?.id || null, guest_customer_id: guest?.id || null, organisation_id: orgOwner?.id || null,
    fulfilment: collection ? 'collection' : orders.NO_SHIP_TYPES.includes(b.order_type) ? 'digital' : 'delivery', is_cod: isCod,
    social_variant: ['static', 'dynamic', 'profile'].includes(b.social_variant) ? b.social_variant : null, parent_order_id: sampleOf?.id || null,
    advance_amount: advance, advance_account_id: advAccount?.id || null,
    payment_type: isCod ? 'cod' : advance ? 'advance' : collection && b.payment_status !== 'paid' ? 'collection' : (b.payment_type || 'manual'),
    payment_status: b.payment_status === 'paid' && !advance ? 'paid' : 'pending', source: 'admin', design_type: 'standard',
    order_source_id: source?.id || null, created_by: req.user.id,
  }, q);
  if (vcard) await M.ShortLink.create({ code: await shortlinks.uniqueCode(M), title: `Order ${o.order_number}`, target_type: 'vcard', vcard_id: vcard.id, user_id: user.id, nfc_order_id: o.id });
  // organisation orders appear in the organisation journey (services/organisation.js timeline) with the contact and the staff member
  // one tag per piece (a pack of 2 makes 2), owner = the customer
  const tags = TAG_TYPES.includes(b.order_type) ? await contacttags.createForOrder(o, q.lines.reduce((a, l) => a + l.quantity * Math.max(1, Number(l.product.tags_per_unit) || 1), 0), { userId: user?.id, kind: b.order_type === 'airport_tag' ? 'luggage' : 'vehicle' }) : null;
  let madeLinks = null;
  if (linkSpecs.length) { madeLinks = []; for (const sp of linkSpecs) madeLinks.push(...(await links.generate({ ...sp, orderedFor: user?.id || null, orderId: o.id }))); }
  const renewed = await orders.applyRenewal(o); // paid renewals extend the subscription right away
  security.audit(req, 'order.create', 'nfc_order', o.id, { number: o.order_number, type, account: account?.created || undefined, renewed: renewed ? renewed.ends_at : undefined });
  res.status(201).json({ data: o, account, links: madeLinks ? madeLinks.map((l) => ({ ...l.toJSON(), short_url: shortlinks.shortUrl(l.code), state: links.stateOf(l) })) : null, tags: tags ? tags.map((t) => ({ id: t.id, code: t.code, url: contacttags.url(t), manage_url: contacttags.manageUrl(t) })) : null, renewed: renewed ? { ends_at: renewed.ends_at } : null, guest: guest ? { id: guest.id, name: guest.name } : null, message: `Order ${o.order_number} created${renewed ? `. Plan renewed until ${dayjs(renewed.ends_at).format('DD MMM YYYY')}` : ''}` });
}));

/* customer search for the order wizard: name, e-mail or phone in one box */
const likeAny = (fields, q) => ({ [Op.or]: fields.map((f) => ({ [f]: { [Op.like]: `%${q}%` } })) });
r.get('/customers/search', wrap(async (req, res) => {
  const q = String(req.query.q || '').trim().slice(0, 100);
  const where = { role: 'user', is_active: true, ...(q ? likeAny(['first_name', 'last_name', 'email', 'contact'], q) : {}) };
  const [first, ...rest] = q.split(/\s+/); // "Fayz Khan" matches first + last name
  if (rest.length) where[Op.or].push({ first_name: { [Op.like]: `${first}%` }, last_name: { [Op.like]: `${rest.join(' ')}%` } });
  const users = await M.User.findAll({ where, attributes: ['id', 'first_name', 'last_name', 'email', 'contact', 'region_code', 'is_organisation', 'organisation_id', 'company_role'], order: [['id', 'DESC']], limit: 20 });
  const orgIds = [...new Set(users.map((u) => (u.is_organisation ? u.id : u.organisation_id)).filter(Boolean))];
  const names = orgIds.length ? Object.fromEntries((await M.Organisation.findAll({ where: { owner_id: orgIds }, attributes: ['owner_id', 'name'] })).map((o) => [o.owner_id, o.name])) : {};
  res.json({ data: users.map((u) => ({ ...u.toJSON(), name: u.fullName(), organisation_name: names[u.is_organisation ? u.id : u.organisation_id] || null })) });
}));
r.get('/organisations/search', wrap(async (req, res) => {
  const q = String(req.query.q || '').trim().slice(0, 100);
  const owners = await M.User.findAll({
    where: { role: 'user', is_organisation: true, ...(q ? { [Op.or]: [...likeAny(['first_name', 'last_name', 'email', 'contact'], q)[Op.or], { '$organisation.name$': { [Op.like]: `%${q}%` } }] } : {}) },
    include: [{ model: M.Organisation, required: false, attributes: ['name', 'logo', 'phone', 'address', 'city'] }],
    attributes: ['id', 'first_name', 'last_name', 'email', 'contact'], order: [['id', 'DESC']], limit: 20, subQuery: false,
  });
  res.json({ data: owners.map((o) => ({ id: o.id, name: o.organisation?.name || o.fullName(), logo: o.organisation?.logo || null, owner: o.fullName(), email: o.email, phone: o.organisation?.phone || o.contact, address: o.organisation?.address, city: o.organisation?.city })) });
}));
r.get('/organisations/:id/people', wrap(async (req, res) => {
  const owner = await M.User.findOne({ where: { id: req.params.id, is_organisation: true }, attributes: ['id', 'first_name', 'last_name', 'email', 'contact', 'company_role'] });
  if (!owner) fail(404, 'Not found');
  const members = await M.User.findAll({ where: { organisation_id: owner.id }, attributes: ['id', 'first_name', 'last_name', 'email', 'contact', 'company_role', 'org_status'], order: [['first_name', 'ASC']] });
  res.json({ data: [{ ...owner.toJSON(), company_role: 'owner' }, ...members.map((m) => m.toJSON())] });
}));

/* a customer's current plan (shown when renewing) */
r.get('/customers/:id/subscription', wrap(async (req, res) => {
  const sub = await subs.current(req.params.id);
  const up = sub ? await subs.upgradeCredit(req.params.id) : null;
  res.json({ data: sub ? { plan: sub.plan?.name, plan_id: sub.plan_id, plan_price: Number(sub.plan_amount || 0), ends_at: sub.ends_at, expired: new Date(sub.ends_at) < new Date(), frequency: sub.plan_frequency, paid: up.paid, unused_credit: up.credit } : null });
}));

/* guest customers: everyone who ordered without an account, with their order journey */
r.get('/guest-customers', wrap(async (req, res) => {
  const p = paginate(req, 15);
  const q = String(req.query.search || '').trim();
  const where = q ? likeAny(['name', 'phone', 'email', 'company_name', 'city'], q) : {};
  const { rows, count } = await M.GuestCustomer.findAndCountAll({ where, order: [['updated_at', 'DESC']], limit: p.limit, offset: p.offset });
  const stats = rows.length ? await M.NfcOrder.findAll({ where: { guest_customer_id: rows.map((g) => g.id), order_status: { [Op.ne]: 'cancelled' } }, attributes: ['guest_customer_id', [M.sequelize.fn('count', M.sequelize.col('id')), 'orders'], [M.sequelize.fn('sum', M.sequelize.col('amount')), 'spent'], [M.sequelize.fn('max', M.sequelize.col('created_at')), 'last_order']], group: ['guest_customer_id'], raw: true }) : [];
  const by = Object.fromEntries(stats.map((x) => [x.guest_customer_id, x]));
  res.json(paged(rows.map((g) => ({ ...g.toJSON(), orders: Number(by[g.id]?.orders || 0), spent: Number(by[g.id]?.spent || 0), last_order: by[g.id]?.last_order || null })), count, p));
}));
r.get('/guest-customers/:id', wrap(async (req, res) => {
  const g = await M.GuestCustomer.findByPk(req.params.id);
  if (!g) fail(404, 'Not found');
  const rows = await M.NfcOrder.findAll({
    where: { guest_customer_id: g.id }, order: [['id', 'DESC']],
    include: [{ model: M.NfcOrderItem, as: 'items' }, { model: M.OrderSource, as: 'order_source', attributes: ['id', 'name'] }, { model: M.User, as: 'creator', attributes: ['id', 'first_name', 'last_name'] }],
  });
  const live = rows.filter((o) => o.order_status !== 'cancelled');
  res.json({ data: g, orders: rows, stats: { orders: live.length, spent: live.reduce((a, o) => a + Number(o.amount), 0), items: live.reduce((a, o) => a + (o.items || []).reduce((x, i) => x + i.quantity, 0), 0), first: rows.at(-1)?.created_at || null } });
}));
r.put('/guest-customers/:id', wrap(async (req, res) => {
  const g = await M.GuestCustomer.findByPk(req.params.id);
  if (!g) fail(404, 'Not found');
  validate(req.body, { name: 'required|max:120', phone: 'phone', email: 'email|max:191', company_name: 'max:150', city: 'max:120', address: 'max:1000', notes: 'max:5000' });
  const data = pick(req.body, ['name', 'phone', 'email', 'company_name', 'address', 'city', 'notes']);
  for (const [k, v] of Object.entries(data)) if (v === '') data[k] = null;
  if (data.phone !== undefined) data.phone_key = phoneKey(data.phone);
  await g.update(data);
  res.json({ data: g, message: 'Guest customer saved' });
}));

/* contact tags (Sales > Contact tags): every tag made by a contact-tag order */
const tagJson = (t, counts = {}) => ({ ...t.toJSON(), manage_token: undefined, url: contacttags.url(t), manage_url: contacttags.manageUrl(t), messages: counts.total || 0, new_messages: counts.fresh || 0, order_number: t.order?.order_number || null });
r.get('/contact-tags/export', wrap(async (req, res) => {
  const where = req.query.order_id ? { nfc_order_id: Number(req.query.order_id) } : {};
  const rows = await M.ContactTag.findAll({ where, order: [['id', 'ASC']], limit: 5000 });
  const q = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  res.set('Content-Type', 'text/csv').set('Content-Disposition', 'attachment; filename="contact-tags.csv"')
    .send(['code,tag_link,qr_image,owner,manage_link', ...rows.map((t) => [t.code, contacttags.url(t), `${contacttags.url(t)}/qr.png`, t.owner_name, contacttags.manageUrl(t)].map(q).join(','))].join('\r\n'));
}));
r.get('/contact-tags', wrap(async (req, res) => {
  const p = paginate(req, 20);
  const q = String(req.query.search || '').trim();
  const where = {};
  if (q) where[Op.or] = ['code', 'label', 'owner_name', 'owner_phone'].map((f) => ({ [f]: { [Op.like]: `%${q}%` } }));
  if (req.query.order_id) where.nfc_order_id = Number(req.query.order_id);
  if (req.query.status !== undefined && req.query.status !== '') where.status = req.query.status === '1';
  const { rows, count } = await M.ContactTag.findAndCountAll({ where, include: [{ model: M.NfcOrder, as: 'order', attributes: ['order_number'] }], order: [['id', 'DESC']], limit: p.limit, offset: p.offset });
  const stats = rows.length ? await M.ContactTagMessage.findAll({ where: { contact_tag_id: rows.map((t) => t.id) }, attributes: ['contact_tag_id', 'status', [M.sequelize.fn('count', M.sequelize.col('id')), 'n']], group: ['contact_tag_id', 'status'], raw: true }) : [];
  const by = {}; for (const x of stats) { const c = (by[x.contact_tag_id] ||= { total: 0, fresh: 0 }); c.total += Number(x.n); if (x.status === 'new') c.fresh += Number(x.n); }
  res.json(paged(rows.map((t) => tagJson(t, by[t.id])), count, p));
}));
r.get('/contact-tags/:id/messages', wrap(async (req, res) => {
  const t = await M.ContactTag.findByPk(req.params.id);
  if (!t) fail(404, 'Not found');
  res.json({ data: await M.ContactTagMessage.findAll({ where: { contact_tag_id: t.id }, order: [['id', 'DESC']], limit: 100 }) });
}));
r.patch('/contact-tags/messages/:mid', wrap(async (req, res) => {
  const m = await M.ContactTagMessage.findByPk(req.params.mid);
  if (!m) fail(404, 'Not found');
  await m.update({ status: req.body.status === 'new' ? 'new' : 'handled' });
  res.json({ data: m });
}));
r.patch('/contact-tags/:id', wrap(async (req, res) => {
  const t = await M.ContactTag.findByPk(req.params.id);
  if (!t) fail(404, 'Not found');
  const b = req.body; const data = {};
  if (b.status !== undefined) data.status = toBool(b.status);
  if (b.label !== undefined) data.label = String(b.label || '').slice(0, 80) || null;
  if (b.owner_name !== undefined) data.owner_name = String(b.owner_name || '').slice(0, 120) || null;
  if (b.owner_phone !== undefined) { const ph = contacttags.cleanPhone(b.owner_phone); if (ph && !contacttags.validPhone(ph)) fail(422, 'Validation failed', { owner_phone: 'Enter a valid phone number' }); data.owner_phone = ph || null; }
  if (toBool(b.reset_link)) data.manage_token = require('crypto').randomBytes(18).toString('hex'); // the old owner link stops working
  await t.update(data);
  res.json({ data: tagJson(t), message: 'Tag updated' });
}));

/* order sources (Orders > Order sources): each website gets its own product list and price list */
const sourceOr404 = async (id) => { const src = await M.OrderSource.findByPk(id); if (!src) fail(404, 'Not found'); return src; };
r.get('/order-sources/summary', wrap(async (_req, res) => {
  const rows = await M.NfcCard.findAll({ where: { order_source_id: { [Op.ne]: null } }, attributes: ['order_source_id', [M.sequelize.fn('count', M.sequelize.col('id')), 'n']], group: ['order_source_id'], raw: true });
  const own = await M.NfcCard.count({ where: { order_source_id: null } });
  res.json({ data: Object.fromEntries(rows.map((x) => [x.order_source_id, Number(x.n)])), own, total: own + rows.reduce((t, x) => t + Number(x.n), 0) });
}));
/* refresh the prices of several sources at once (the order wizard calls this when it opens the product screen) */
const REFRESH_FRESH_MS = 10 * 60 * 1000;
r.post('/order-sources/refresh', wrap(async (req, res) => {
  const ids = Array.isArray(req.body.ids) ? req.body.ids.map(Number).filter(Boolean) : null;
  const force = toBool(req.body.force);
  const where = { status: true, url: { [Op.ne]: null } };
  if (ids?.length) where.id = ids;
  const sources = await M.OrderSource.findAll({ where, order: [['name', 'ASC']] });
  const results = [];
  const stale = [];
  for (const src of sources) {
    if (!force && src.last_synced_at && Date.now() - new Date(src.last_synced_at).getTime() < REFRESH_FRESH_MS && src.platform) results.push({ id: src.id, name: src.name, status: 'fresh', at: src.last_synced_at });
    else stale.push(src.id);
  }
  if (stale.length) results.push(...await productsync.syncAll(stale));
  res.json({ results });
}));
r.post('/order-sources/:id/sync', wrap(async (req, res) => {
  const src = await sourceOr404(req.params.id);
  const out = await productsync.syncSource(src);
  security.audit(req, 'order_source.sync', 'order_source', src.id, out);
  res.json({ data: out, message: `${out.total} products read from ${src.name} (${out.created} new, ${out.updated} updated)` });
}));
r.post('/order-sources/:id/import', wrap(async (req, res) => {
  const src = await sourceOr404(req.params.id);
  const out = await productsync.importPasted(src, req.body.text);
  if (!out.total) fail(422, 'Validation failed', { text: 'Write one product per line, like: Blue NFC card, 1500' });
  const skip = out.skipped?.length ? `. ${out.skipped.length} line${out.skipped.length > 1 ? 's' : ''} skipped (no price found): ${out.skipped.slice(0, 3).map((l) => `"${l}"`).join(', ')}${out.skipped.length > 3 ? ' ...' : ''}` : '';
  res.json({ data: out, message: `${out.total} products saved from your list (${out.created} new, ${out.updated} updated)${skip}` });
}));
const PRICE_COLS = ['id', 'name', 'sku', 'front_image', 'images', 'price', 'source_price', 'price_locked', 'discount_type', 'discount_value', 'sample_price', 'wholesale_tiers', 'no_wholesale_tiers', 'product_kind', 'status', 'source_url', 'variants', 'synced_at'];
r.get('/order-sources/:id/products', wrap(async (req, res) => {
  const src = await sourceOr404(req.params.id);
  const rows = await M.NfcCard.findAll({ where: { order_source_id: src.id }, attributes: PRICE_COLS, order: [['name', 'ASC']] });
  res.json({ source: src, data: rows });
}));
r.put('/order-sources/:id/products', wrap(async (req, res) => {
  const src = await sourceOr404(req.params.id);
  const list = jsonList(req.body.products).slice(0, 1000);
  let n = 0;
  for (const x of list) {
    const row = await M.NfcCard.findOne({ where: { id: x.id, order_source_id: src.id } });
    if (!row) continue;
    const data = {};
    if (x.price !== undefined && x.price !== '') { const price = Math.max(0, r2(x.price)); data.price = price; data.price_locked = row.source_price !== null && price !== r2(row.source_price); }
    if (x.discount_type !== undefined) data.discount_type = ['fixed', 'percent'].includes(x.discount_type) ? x.discount_type : null;
    if (x.discount_value !== undefined) data.discount_value = Math.max(0, Math.min(x.discount_type === 'percent' ? 100 : 1e9, r2(x.discount_value)));
    if (x.sample_price !== undefined) data.sample_price = x.sample_price === '' || x.sample_price === null ? null : Math.max(0, r2(x.sample_price));
    if (x.product_kind !== undefined) data.product_kind = PRODUCT_KINDS.includes(x.product_kind) ? x.product_kind : null;
    if (x.status !== undefined) data.status = toBool(x.status);
    if (x.no_wholesale_tiers !== undefined) data.no_wholesale_tiers = toBool(x.no_wholesale_tiers);
    const price = data.price ?? Number(row.price); const dType = data.discount_type !== undefined ? data.discount_type : row.discount_type; const dVal = data.discount_value !== undefined ? data.discount_value : Number(row.discount_value || 0);
    if (dVal > 0 && dType === 'fixed' && dVal > price) fail(422, `${row.name}: the discount (${dVal}) is more than the price (${price})`, { products: `${row.name}: discount cannot be more than the price` });
    if (x.price !== undefined && x.price !== '' && !(Number(x.price) >= 0)) fail(422, `${row.name}: price cannot be negative`, { products: `${row.name}: price cannot be negative` });
    if (x.sample_price !== undefined && x.sample_price !== '' && x.sample_price !== null && !(Number(x.sample_price) >= 0)) fail(422, `${row.name}: sample price cannot be negative`, { products: `${row.name}: sample price cannot be negative` });
    if (Object.keys(data).length) { await row.update(data); n++; }
  }
  res.json({ message: `${n} product${n === 1 ? '' : 's'} saved` });
}));
r.post('/nfc-cards/:id/reset-price', wrap(async (req, res) => {
  const p = await M.NfcCard.findByPk(req.params.id);
  if (!p) fail(404, 'Not found');
  if (p.source_price === null || p.source_price === undefined) fail(422, 'This product has no website price to go back to');
  await p.update({ price: p.source_price, price_locked: false });
  res.json({ data: p, message: 'Price reset to the website price' });
}));

/* order sources (Orders > Order sources) */
r.use('/order-sources', crud(M.OrderSource, {
  fields: ['name', 'url', 'status'], booleans: ['status'], rules: { name: 'required|max:100', url: 'url' }, search: ['name'], order: [['name', 'ASC']],
  beforeSave: (data) => { if (data.url === '') data.url = null; return data; },
  canDelete: async (row) => ((await M.NfcOrder.count({ where: { order_source_id: row.id } })) ? 'This source is used by orders. Switch it off instead.' : null),
}));

r.patch('/orders/:id', wrap(async (req, res) => {
  const o = await M.NfcOrder.findByPk(req.params.id);
  if (!o) fail(404, 'Not found');
  const data = pick(req.body, ['admin_note', 'city', 'courier_city_id', 'address', 'phone', 'email', 'name']);
  if (req.body.tracking_number !== undefined) data.tracking_number = String(req.body.tracking_number || '').trim() || null;
  if (req.body.courier !== undefined) data.courier = req.body.courier || null;
  if (req.body.courier_charges !== undefined) data.courier_charges = r2(req.body.courier_charges);
  if (req.body.payment_status !== undefined) { validate(req.body, { payment_status: 'in:pending,paid,rejected' }); data.payment_status = req.body.payment_status; }
  if (req.body.is_cod !== undefined) data.is_cod = toBool(req.body.is_cod);
  if (req.body.cod_settled !== undefined) { data.cod_settled = toBool(req.body.cod_settled); if (data.cod_settled && o.is_cod) { data.payment_status = 'paid'; await finance.settleCodOrders([o.tracking_number]).catch(() => {}); } }
  if (req.body.nfc_written !== undefined) data.nfc_written = toBool(req.body.nfc_written);
  // the delivery fee is decided when the order is completed; the order total follows it (not once the order is paid)
  if (req.body.delivery_charges !== undefined && req.body.delivery_charges !== '') {
    validate(req.body, { delivery_charges: 'numeric|minv:0' });
    if (o.payment_status === 'paid') fail(422, 'Validation failed', { delivery_charges: 'This order is already paid, so its total can no longer change' });
    const fee = r2(req.body.delivery_charges);
    data.delivery_charges = fee; data.amount = r2(Number(o.amount) - Number(o.delivery_charges || 0) + fee);
    if (Number(data.advance_amount ?? o.advance_amount) > data.amount) fail(422, 'Validation failed', { delivery_charges: 'The advance is already more than the new total' });
  }
  // the rest of the payment, and how it is paid, is decided when the order is closed: cod (the courier collects it) | cash | online | bank
  const rp = req.body.remaining_payment;
  if (rp && typeof rp === 'object') {
    if (!['cod', 'cash', 'online', 'bank'].includes(rp.type)) fail(422, 'Validation failed', { remaining_payment: 'Choose how the remaining amount is paid' });
    if (rp.type === 'cod') {
      if (o.fulfilment !== 'delivery') fail(422, 'Validation failed', { remaining_payment: 'Cash on delivery needs a courier delivery' });
      data.is_cod = true; data.payment_type = 'cod';
    } else {
      const acc = rp.account_id ? await M.FinanceAccount.findByPk(rp.account_id) : null;
      if (!acc) fail(422, 'Validation failed', { remaining_payment: 'Choose the payment method the money was received in' });
      data.payment_type = rp.type; data.payment_account_id = acc.id; data.payment_status = 'paid';
    }
  }
  // tax is charged only on a cash-on-delivery parcel, when the order is completed: choosing COD adds it, any other way to pay takes it off
  if (rp && typeof rp === 'object' && o.payment_status !== 'paid') {
    const rate = Number(await settings.get('nfc_tax_rate')) || 0;
    const base = Number(o.subtotal) - Number(o.discount || 0) - Number(o.sample_credit || 0) - Number(o.plan_credit || 0);
    const tax = rp.type === 'cod' ? r2((base * rate) / 100) : 0;
    data.tax_amount = tax; data.amount = r2(Number(data.amount ?? o.amount) - Number(o.tax_amount || 0) + tax);
    if (Number(data.advance_amount ?? o.advance_amount) > data.amount) fail(422, 'Validation failed', { remaining_payment: 'The advance is already more than the new total' });
  }
  if (Object.keys(data).length) await o.update(data);
  if (data.payment_status === 'paid') await orders.applyRenewal(o);
  if (req.body.order_status) {
    validate(req.body, { order_status: `in:${orders.ALL_STATUSES.join(',')}` });
    await orders.setStatus(o, req.body.order_status, { actor: req.user, note: req.body.note, vendorId: req.body.stock_vendor_id ? Number(req.body.stock_vendor_id) : undefined });
  }
  await invoices.refreshFromOrder(o.id).catch((e) => console.error('[invoice refresh]', e.message)); // delivery fee, customer details, payment: the invoice follows
  security.audit(req, 'order.update', 'nfc_order', o.id, { number: o.order_number, status: req.body.order_status });
  res.json({ data: o, message: 'Order updated' });
}));
/** more cards / products after the order was made: lines, plan links and totals are added, the invoice follows */
r.post('/orders/:id/add-items', wrap(async (req, res) => {
  const o = await M.NfcOrder.findByPk(req.params.id);
  if (!o) fail(404, 'Not found');
  if (['cancelled', 'returned', 'delivered', 'shipped'].includes(o.order_status)) fail(422, `This order is ${o.order_status}. Make a new order for the extra items.`);
  if (['renewal', 'upgrade'].includes(o.order_type)) fail(422, 'Plan renewals and upgrades cannot take more products');
  if (o.payment_status === 'paid') fail(422, 'This order is already paid, so its total can no longer change. Make a new order for the extra items.');
  const specs = (Array.isArray(req.body.links) ? req.body.links : []).slice(0, 200).map((l) => ({ kind: l.kind, planId: Number(l.plan_id) || null, qty: 1, names: l.name ? [String(l.name)] : undefined, title: `Order ${o.order_number}`, price: l.price }));
  for (const sp of specs) await links.checkSpec(sp);
  const q = await orders.quote(jsonList(req.body.items), { collection: true, priceOverride: true, orderType: o.order_type || 'nfc_profile' });
  const planRows = [];
  for (const sp of specs) {
    if (sp.kind === 'redirect' || !sp.planId) continue;
    const plan = await M.Plan.findByPk(sp.planId, { attributes: ['id', 'name', 'price'] }); if (!plan) continue;
    const typed = sp.price !== undefined && sp.price !== null && sp.price !== '';
    planRows.push({ name: `Plan: ${plan.name}`, unit_price: typed ? Math.max(0, r2(sp.price)) : r2(plan.price) });
  }
  const added = r2(q.lines.reduce((a, l) => a + l.total, 0) + planRows.reduce((a, l) => a + l.unit_price, 0));
  const subtotal = r2(Number(o.subtotal) + added);
  const discount = Math.min(subtotal, o.discount_type === 'percent' && Number(o.discount_value) > 0 ? r2((subtotal * Math.min(100, Number(o.discount_value))) / 100) : r2(o.discount));
  const credits = Number(o.sample_credit || 0) + Number(o.plan_credit || 0);
  const rate = Number(await settings.get('nfc_tax_rate')) || 0;
  const tax = o.is_cod ? r2(((subtotal - discount - credits) * rate) / 100) : r2(o.tax_amount);
  const amount = r2(subtotal - discount - credits + tax + Number(o.delivery_charges || 0) + Number(o.cod_charges || 0));
  await M.sequelize.transaction(async (t) => {
    for (const l of q.lines) await M.NfcOrderItem.create({ nfc_order_id: o.id, nfc_card_id: l.product.id, name: l.name, variant: l.variant, quantity: l.quantity, unit_price: l.unit_price, customization: l.customization, customization_price: l.customization_price, total: l.total }, { transaction: t });
    const merged = new Map();
    for (const pr of planRows) { const k = `${pr.name}|${pr.unit_price}`; const row = merged.get(k) || { ...pr, quantity: 0 }; row.quantity += 1; merged.set(k, row); }
    for (const pr of merged.values()) await M.NfcOrderItem.create({ nfc_order_id: o.id, nfc_card_id: null, name: pr.name, variant: null, quantity: pr.quantity, unit_price: pr.unit_price, customization: false, customization_price: 0, total: r2(pr.unit_price * pr.quantity) }, { transaction: t });
    await stock.take(q.lines, o, t);
    await o.update({ quantity: Number(o.quantity || 0) + q.lines.reduce((a, l) => a + l.quantity, 0), subtotal, discount, discount_value: o.discount_type === 'percent' ? o.discount_value : discount, tax_amount: tax, amount }, { transaction: t });
  });
  const made = [];
  for (const sp of specs) made.push(...(await links.generate({ kind: sp.kind, planId: sp.planId, qty: 1, names: sp.names, title: sp.title, orderedFor: o.user_id || null, orderId: o.id })));
  await invoices.refreshFromOrder(o.id).catch((e) => console.error('[invoice refresh]', e.message));
  security.audit(req, 'order.update', 'nfc_order', o.id, { number: o.order_number, added_items: q.lines.length, added_links: made.length, added_amount: added });
  res.json({ data: o, links: made, message: `Added to the order. New total: ${amount}` });
}));
/** edit an order that is not paid or dispatched yet: customer details, products (quantity, price, remove, add), discount and delivery fee; stock, totals and the invoice follow */
r.put('/orders/:id/edit', wrap(async (req, res) => {
  const o = await M.NfcOrder.findByPk(req.params.id);
  if (!o) fail(404, 'Not found');
  if (['cancelled', 'returned', 'delivered', 'shipped'].includes(o.order_status)) fail(422, `This order is ${o.order_status}, so it can no longer be edited.`);
  if (['renewal', 'upgrade'].includes(o.order_type)) fail(422, 'Plan renewals and upgrades cannot be edited');
  if (o.payment_status === 'paid') fail(422, 'This order is already paid, so its total can no longer change');
  const b = req.body;
  validate(b, { name: 'max:120', phone: 'phone', email: 'email|max:191', address: 'max:1000', city: 'max:120', discount_value: 'numeric', delivery_charges: 'numeric' });
  if (b.name !== undefined && !String(b.name).trim()) fail(422, 'Validation failed', { name: 'Name is required' });
  const details = pick(b, ['name', 'phone', 'email', 'address', 'city', 'courier_city_id', 'company_name', 'designation', 'customer_note', 'admin_note']);
  if (details.email) details.email = String(details.email).toLowerCase().trim();
  const items = await M.NfcOrderItem.findAll({ where: { nfc_order_id: o.id } });
  const productItems = items.filter((i) => i.nfc_card_id); const planItems = items.filter((i) => !i.nfc_card_id);
  let q = null;
  if (b.items !== undefined) {
    const want = jsonList(b.items);
    if (!want.length && !planItems.length) fail(422, 'Validation failed', { items: 'An order needs at least one product' });
    const oldLines = [];
    for (const i of productItems) { const p = await M.NfcCard.findByPk(i.nfc_card_id); if (p) oldLines.push({ product: p, variant: i.variant, quantity: i.quantity }); }
    await stock.give(o, req.user); // the pieces held by this order come back first, so the new quantities are checked against what is really free
    try {
      q = await orders.quote(want, { collection: true, priceOverride: true, orderType: o.order_type || 'nfc_profile', allowEmpty: planItems.length > 0 });
      await M.sequelize.transaction(async (t) => {
        await M.NfcOrderItem.destroy({ where: { id: productItems.map((i) => i.id) }, transaction: t, force: true });
        for (const l of q.lines) await M.NfcOrderItem.create({ nfc_order_id: o.id, nfc_card_id: l.product.id, name: l.name, variant: l.variant, quantity: l.quantity, unit_price: l.unit_price, customization: l.customization, customization_price: l.customization_price, total: l.total }, { transaction: t });
        await stock.take(q.lines, o, t);
      });
    } catch (e) {
      if (oldLines.length) await M.sequelize.transaction((t) => stock.take(oldLines, o, t)).catch(() => {}); // nothing changed: the order keeps its pieces
      throw e;
    }
    const planTotal = r2(planItems.reduce((a, i) => a + Number(i.total), 0));
    const subtotal = r2(q.subtotal + planTotal);
    const dType = (b.discount_type ?? o.discount_type) === 'percent' ? 'percent' : 'fixed';
    const dVal = Math.max(0, r2(b.discount_value ?? o.discount_value ?? o.discount));
    if (dType === 'percent' && dVal > 100) fail(422, 'Validation failed', { discount_value: 'A percentage cannot be more than 100' });
    const discount = Math.min(subtotal, dType === 'percent' ? r2((subtotal * dVal) / 100) : dVal);
    const credits = Number(o.sample_credit || 0) + Number(o.plan_credit || 0);
    const rate = Number(await settings.get('nfc_tax_rate')) || 0;
    const tax = o.is_cod ? r2(((subtotal - discount - credits) * rate) / 100) : r2(o.tax_amount);
    const fee = b.delivery_charges !== undefined && b.delivery_charges !== '' ? Math.max(0, r2(b.delivery_charges)) : Number(o.delivery_charges || 0);
    const amount = r2(subtotal - discount - credits + tax + fee + Number(o.cod_charges || 0));
    if (Number(o.advance_amount || 0) > amount) fail(422, 'Validation failed', { items: 'The advance already taken is more than the new total' });
    const first = q.lines[0];
    Object.assign(details, { subtotal, discount, discount_type: discount ? dType : null, discount_value: discount ? dVal : 0, tax_amount: tax, delivery_charges: fee, amount,
      quantity: q.lines.reduce((a, l) => a + l.quantity, 0) || planItems.reduce((a, i) => a + i.quantity, 0) || 1, nfc_card_id: first ? first.product.id : o.nfc_card_id, unit_price: first ? first.unit_price : o.unit_price });
  }
  if (Object.keys(details).length) await o.update(details);
  await invoices.refreshFromOrder(o.id).catch((e) => console.error('[invoice refresh]', e.message));
  security.audit(req, 'order.edit', 'nfc_order', o.id, { number: o.order_number, items: b.items !== undefined });
  res.json({ data: o, message: 'Order updated' });
}));
/**
 * Several orders at once, with everything that belongs to them: invoices, links, tags and message logs, the stock they used.
 * With delete_customers the customer accounts (and guest records) behind them go too, but only when no other order is left
 * for that customer; staff, organisation owners and the signed-in admin are never removed. Super admin only.
 */
async function removeOrders(req, rawIds, withCustomers) {
  const ids = [...new Set((Array.isArray(rawIds) ? rawIds : []).map(Number).filter((n) => n > 0))].slice(0, 500);
  if (!ids.length) fail(422, 'Choose at least one order');
  const rows = await M.NfcOrder.findAll({ where: { id: ids } });
  const userIds = new Set(); const guestIds = new Set();
  let removed = 0;
  for (const o of rows) {
    if (o.user_id) userIds.add(o.user_id);
    if (o.guest_customer_id) guestIds.add(o.guest_customer_id);
    if (o.stock_consumed) await inventory.restoreForOrder(o, req.user.id).catch((e) => console.error('[order delete] stock', e.message));
    await stock.give(o, req.user).catch((e) => console.error('[order delete] product stock', e.message));
    await M.Invoice.destroy({ where: { nfc_order_id: o.id } });
    await M.ShortLink.destroy({ where: { nfc_order_id: o.id } });
    await M.ContactTag.destroy({ where: { nfc_order_id: o.id } });
    await M.MessageLog.destroy({ where: { nfc_order_id: o.id } });
    await o.destroy();
    security.audit(req, 'order.delete', 'nfc_order', o.id, { number: o.order_number, bulk: true });
    removed += 1;
  }
  let users = 0; let guests = 0;
  if (withCustomers) {
    for (const uid of userIds) {
      if (uid === req.user.id) continue;
      const u = await M.User.findOne({ where: { id: uid, role: 'user' } });
      if (!u || u.is_organisation) continue;
      if (await M.NfcOrder.count({ where: { [Op.or]: [{ user_id: uid }, { created_by: uid }] } })) continue; // still has other orders
      await M.Vcard.destroy({ where: { user_id: uid } });
      await u.destroy();
      security.audit(req, 'user.delete', 'user', uid, { email: u.email, with_orders: true });
      users += 1;
    }
    for (const gid of guestIds) {
      if (await M.NfcOrder.count({ where: { guest_customer_id: gid } })) continue;
      guests += await M.GuestCustomer.destroy({ where: { id: gid } });
    }
  }
  return { message: `${removed} order${removed === 1 ? '' : 's'} deleted${withCustomers ? `, ${users} customer account${users === 1 ? '' : 's'} and ${guests} guest record${guests === 1 ? '' : 's'} removed` : ''}`, orders: removed, users, guests };
}
r.post('/orders/bulk-delete', isSuperAdmin, wrap(async (req, res) => { const out = await removeOrders(req, req.body.ids, toBool(req.body.delete_customers)); res.json(out); }));
/** deleting one order removes (deactivates) everything that belongs to it, including the customer behind it unless they have another order */
r.delete('/orders/:id', wrap(async (req, res) => {
  const o = await M.NfcOrder.findByPk(req.params.id);
  if (!o) fail(404, 'Not found');
  const out = await removeOrders(req, [o.id], true);
  res.json({ message: 'Order deleted', ...out });
}));
r.post('/orders/:id/notify', wrap(async (req, res) => {
  const o = await M.NfcOrder.findByPk(req.params.id);
  if (!o) fail(404, 'Not found');
  const event = req.body.event || `order_${o.order_status}`;
  if (!messaging.EVENTS[event]) fail(422, 'No message is defined for this step');
  await messaging.orderEvent(event, o);
  res.json({ message: 'Notification sent (see the message log below)' });
}));
r.post('/orders/:id/invoice', wrap(async (req, res) => {
  const inv = await invoices.fromOrder(Number(req.params.id), req.user.id);
  const fresh = (await invoices.refreshFromOrder(Number(req.params.id)).catch(() => null)) || inv; // opening the invoice again brings it up to date with the order
  res.json({ data: fresh, message: `Invoice ${fresh.number} is up to date` });
}));
r.post('/orders/:id/short-link', wrap(async (req, res) => {
  const o = await M.NfcOrder.findByPk(req.params.id);
  if (!o) fail(404, 'Not found');
  const link = await M.ShortLink.create({ code: await shortlinks.uniqueCode(M), title: `Order ${o.order_number}`, target_type: o.vcard_id ? 'vcard' : 'unassigned', vcard_id: o.vcard_id, user_id: o.user_id, nfc_order_id: o.id, locked: toBool(req.body.locked) });
  res.status(201).json({ data: { ...link.toJSON(), short_url: shortlinks.shortUrl(link.code) }, message: 'Redirect link created. Write it to the NFC chip / print it as QR.' });
}));

/* ------------------------------------------------------------- courier (Leopards) */
r.get('/courier/cities', wrap(async (_req, res) => res.json({ data: await leopards.cities() })));
r.post('/orders/:id/courier/book', wrap(async (req, res) => {
  const o = await M.NfcOrder.findByPk(req.params.id, { include: [{ model: M.NfcOrderItem, as: 'items', include: [{ model: M.NfcCard, as: 'product', attributes: ['weight_grams'] }] }] });
  if (!o) fail(404, 'Not found');
  if (o.tracking_number && o.courier === 'leopards') fail(422, `Already booked: ${o.tracking_number}`);
  if (req.body.courier_city_id) await o.update({ courier_city_id: String(req.body.courier_city_id), city: req.body.city || o.city });
  o.weight_grams = req.body.weight || (o.items || []).reduce((a, it) => a + (it.product?.weight_grams || 50) * it.quantity, 0) || undefined;
  const b = await leopards.book(o);
  await o.update({ courier: 'leopards', tracking_number: b.track_number, courier_slip: b.slip_link, courier_status: 'Booked', courier_status_at: new Date(), courier_history: [{ status: 'Booked', at: new Date().toISOString() }] });
  if (req.body.dispatch !== false && ['pending', 'confirmed', 'designing', 'printing', 'ready', 'processing'].includes(o.order_status)) {
    await orders.setStatus(o, 'shipped', { actor: req.user, note: `Leopards ${b.track_number}`, vendorId: req.body.stock_vendor_id ? Number(req.body.stock_vendor_id) : undefined });
  }
  res.json({ data: o, message: `Booked with Leopards: ${b.track_number}` });
}));
async function syncTracking(o, actor) {
  const [t] = await leopards.track(o.tracking_number);
  if (!t) return o;
  const data = { courier_status: t.status, courier_status_at: new Date(), courier_history: t.history };
  if (t.charges && !Number(o.courier_charges)) data.courier_charges = t.charges;
  await o.update(data);
  const wf = leopards.workflowStatus(t.status);
  if (wf && wf !== o.order_status && !(wf === 'shipped' && ['delivered', 'returned'].includes(o.order_status))) await orders.setStatus(o, wf, { actor, note: `Leopards: ${t.status}` });
  return o;
}
r.post('/orders/:id/courier/track', wrap(async (req, res) => {
  const o = await M.NfcOrder.findByPk(req.params.id);
  if (!o || !o.tracking_number) fail(404, 'This order has no tracking number');
  await syncTracking(o, req.user);
  res.json({ data: o, message: `Status: ${o.courier_status || '-'}` });
}));
r.post('/orders/:id/courier/cancel', wrap(async (req, res) => {
  const o = await M.NfcOrder.findByPk(req.params.id);
  if (!o || !o.tracking_number) fail(404, 'This order has no tracking number');
  await leopards.cancel(o.tracking_number);
  await o.update({ courier_status: 'Cancelled', courier_status_at: new Date(), tracking_number: null, courier_slip: null });
  res.json({ message: 'Shipment cancelled at Leopards' });
}));
r.post('/courier/sync', wrap(async (req, res) => {
  const list = await M.NfcOrder.findAll({ where: { courier: 'leopards', tracking_number: { [Op.ne]: null }, order_status: { [Op.in]: ['shipped', 'ready'] } }, limit: 200 });
  let n = 0;
  for (const o of list) { try { await syncTracking(o, req.user); n += 1; } catch (e) { if (e.status === 422 && /disabled|Add the/.test(e.message)) throw e; } }
  res.json({ message: `${n} shipment(s) refreshed` });
}));
r.post('/courier/payments-sync', wrap(async (_req, res) => {
  const list = await M.NfcOrder.findAll({ where: { courier: 'leopards', is_cod: true, cod_settled: false, tracking_number: { [Op.ne]: null } }, limit: 200 });
  if (!list.length) return res.json({ message: 'No unsettled COD shipments', data: [] });
  const pays = await leopards.payments(list.map((o) => o.tracking_number));
  let settled = 0;
  for (const p of pays) {
    if (!/paid|settled|cheque|transferred/i.test(p.status)) continue;
    const o = list.find((x) => x.tracking_number === p.track_number);
    if (o) { await o.update({ cod_settled: true, payment_status: 'paid', ...(p.charges && !Number(o.courier_charges) ? { courier_charges: p.charges } : {}) }); await finance.settleCodOrders([o.tracking_number]).catch(() => {}); settled += 1; }
  }
  res.json({ data: pays, message: `${settled} COD shipment(s) marked as settled` });
}));

/* ============================================================== short links */
r.get('/short-links', wrap(async (req, res) => {
  const p = paginate(req, 20);
  const where = {};
  if (req.query.batch) where.batch = req.query.batch;
  if (req.query.target_type) where.target_type = req.query.target_type;
  if (req.query.kind) where.kind = req.query.kind;
  if (req.query.ordered_for) where.ordered_for = Number(req.query.ordered_for) || 0;
  if (req.query.for_user) { const id = Number(req.query.for_user) || 0; where[Op.and] = [{ [Op.or]: [{ ordered_for: id }, { user_id: id }] }]; }
  if (req.query.state === 'unclaimed') Object.assign(where, { kind: { [Op.ne]: null }, claimed_at: null });
  if (req.query.state === 'claimed') Object.assign(where, { claimed_at: { [Op.ne]: null } });
  if (req.query.state === 'expired') Object.assign(where, { expires_at: { [Op.lt]: new Date() } });
  const q = (req.query.search || '').trim();
  if (q) where[Op.or] = ['code', 'title', 'target_url', 'batch', 'note'].map((f) => ({ [f]: { [Op.like]: `%${q}%` } }));
  const { rows, count } = await M.ShortLink.findAndCountAll({ where, order: [['id', 'DESC']], limit: p.limit, offset: p.offset, include: [{ model: M.User, attributes: ['id', 'first_name', 'last_name', 'email'] }, { model: M.Vcard, attributes: ['id', 'name', 'url_alias'] }] });
  const batches = await M.ShortLink.findAll({ attributes: ['batch'], where: { batch: { [Op.ne]: null } }, group: ['batch'], raw: true });
  const plans = Object.fromEntries((await M.Plan.findAll({ attributes: ['id', 'name'], raw: true })).map((x) => [x.id, x.name]));
  res.json({ ...paged(rows.map((l) => ({ ...l.toJSON(), short_url: shortlinks.shortUrl(l.code), state: links.stateOf(l), plan_name: plans[l.plan_id] || null })), count, p), batches: batches.map((b) => b.batch) });
}));
/* ---- managed links: generate for a customer / order, reset, move */
r.post('/links/generate', wrap(async (req, res) => {
  const specs = Array.isArray(req.body.links) ? req.body.links : [req.body];
  if (!specs.length || specs.length > 20) fail(422, 'Validation failed', { links: 'Add between 1 and 20 link types' });
  const userId = Number(req.body.user_id) || null; const orderId = Number(req.body.order_id) || null;
  let forUser = userId;
  if (orderId) { const o = await M.NfcOrder.findByPk(orderId, { attributes: ['id', 'user_id'] }); if (!o) fail(404, 'Order not found'); forUser = forUser || o.user_id || null; }
  const made = [];
  for (const sp of specs) made.push(...(await links.generate({ kind: sp.kind, planId: Number(sp.plan_id) || null, qty: sp.qty, names: sp.names, templateId: Number(sp.template_id) || null, presetUrl: sp.preset_url, orderedFor: forUser, orderId, title: sp.title })));
  if (orderId) { await orders.resyncPlanLines(orderId).catch((e) => console.error('[order plan lines]', e.message)); await invoices.refreshFromOrder(orderId).catch(() => {}); } // links added to an order later: its plan lines, total and invoice follow
  security.audit(req, 'link.generate', 'short_link', made[0]?.id, { count: made.length, user: forUser, order: orderId });
  res.status(201).json({ data: made.map((l) => ({ ...l.toJSON(), short_url: shortlinks.shortUrl(l.code), state: links.stateOf(l) })), message: `${made.length} link${made.length === 1 ? '' : 's'} generated. Write each one to an NFC chip or print it as a QR code.` });
}));
r.post('/short-links/:id/reset', wrap(async (req, res) => {
  const l = await M.ShortLink.findByPk(req.params.id);
  if (!l || !l.kind) fail(404, 'Not found');
  const wipe = toBool(req.body.wipe);
  await links.reset(l, { wipe });
  security.audit(req, 'link.reset', 'short_link', l.id, { code: l.code, wipe, by: 'admin' });
  res.json({ message: 'The link is unclaimed again. The next person who opens it can attach it to their e-mail.' });
}));
r.post('/short-links/:id/transfer', wrap(async (req, res) => {
  const l = await M.ShortLink.findByPk(req.params.id);
  if (!l || !l.kind) fail(404, 'Not found');
  validate(req.body, { email: 'required|email' });
  const wipe = toBool(req.body.wipe);
  const { to } = await links.transfer(l, req.body.email, { wipe });
  security.audit(req, 'link.transfer', 'short_link', l.id, { code: l.code, to: to.email, wipe, by: 'admin' });
  res.json({ message: `The link now belongs to ${to.email}.` });
}));
async function linkBody(b, row) {
  const d = pick(b, ['title', 'note', 'batch']);
  if (b.code !== undefined && b.code !== row?.code) {
    if (!shortlinks.CODE_RE.test(String(b.code))) fail(422, 'Validation failed', { code: '3-40 letters, numbers, - or _' });
    if (await M.ShortLink.findOne({ where: { code: b.code, id: { [Op.ne]: row?.id || 0 } } })) fail(422, 'Validation failed', { code: 'This code is taken' });
    d.code = b.code;
  }
  if (b.target_type !== undefined) {
    validate(b, { target_type: 'in:url,vcard,store,unassigned' });
    d.target_type = b.target_type;
    if (b.target_type === 'url') { validate(b, { target_url: 'required|url|max:1000' }); d.target_url = b.target_url; }
    if (b.target_type === 'vcard') { const v = await M.Vcard.findByPk(b.vcard_id); if (!v) fail(422, 'Validation failed', { vcard_id: 'Select a profile' }); d.vcard_id = v.id; d.user_id = v.user_id; }
    if (b.target_type === 'store') { const st = await M.WhatsappStore.findByPk(b.store_id); if (!st) fail(422, 'Validation failed', { store_id: 'Select a store' }); d.store_id = st.id; d.user_id = st.user_id; }
  }
  if (b.user_id !== undefined && b.target_type !== 'vcard' && b.target_type !== 'store') d.user_id = b.user_id || null;
  if (row && b.plan_id !== undefined) { // re-point an activation link to another business-card plan
    const plan = await M.Plan.findByPk(b.plan_id);
    if (!plan || plan.kind !== 'cards') fail(422, 'Validation failed', { plan_id: 'Choose a business card plan' });
    d.plan_id = plan.id;
  }
  for (const k of ['status', 'locked']) if (b[k] !== undefined) d[k] = toBool(b[k]);
  return d;
}
r.post('/short-links', wrap(async (req, res) => {
  const d = await linkBody({ target_type: 'url', ...req.body });
  const link = await M.ShortLink.create({ code: d.code || await shortlinks.uniqueCode(M), ...d });
  res.status(201).json({ data: link, message: `Short link ${shortlinks.shortUrl(link.code)} created` });
}));
r.put('/short-links/:id', wrap(async (req, res) => {
  const link = await M.ShortLink.findByPk(req.params.id);
  if (!link) fail(404, 'Not found');
  await link.update(await linkBody(req.body, link));
  security.audit(req, 'shortlink.update', 'short_link', link.id, { target_type: link.target_type });
  res.json({ data: link, message: 'Redirect updated' });
}));
/* a super admin or staff member changes the plan of a generated link; a claimed link's expiry is counted again from its claim date */
const setLinkPlan = async (link, plan) => {
  const before = link.plan_id;
  const upd = { plan_id: plan ? plan.id : null };
  if (link.claimed_at) upd.expires_at = plan ? subs.endDate(plan, link.claimed_at) : null;
  await link.update(upd);
  // the order the link belongs to follows: its plan line, totals and invoice
  const out = await orders.changeLinkPlan(link).catch((e) => { console.error('[link plan reprice]', e.message); return { priced: false, delta: 0 }; });
  if (link.nfc_order_id) await invoices.refreshFromOrder(link.nfc_order_id).catch((e) => console.error('[invoice refresh]', e.message));
  return out;
};
/* quick rename of a link from the order page */
r.patch('/short-links/:id/title', wrap(async (req, res) => {
  const link = await M.ShortLink.findByPk(req.params.id);
  if (!link) fail(404, 'Not found');
  const title = String(req.body.title ?? '').trim().slice(0, 150);
  await link.update({ title: title || null });
  security.audit(req, 'shortlink.rename', 'short_link', link.id, { title });
  res.json({ data: { id: link.id, title: link.title }, message: 'Name saved' });
}));
r.patch('/short-links/:id/plan', wrap(async (req, res) => {
  const link = await M.ShortLink.findByPk(req.params.id);
  if (!link || !link.kind) fail(404, 'Link not found');
  if (link.kind === 'redirect') fail(422, 'Validation failed', { plan_id: 'A redirect link has no plan' });
  const plan = req.body.plan_id ? await M.Plan.findByPk(req.body.plan_id) : null;
  if (req.body.plan_id && !plan) fail(422, 'Validation failed', { plan_id: 'Choose a plan from the list' });
  if (!plan && link.kind === 'vcard') fail(422, 'Validation failed', { plan_id: 'A business-card link needs a plan' });
  const out = await setLinkPlan(link, plan);
  security.audit(req, 'shortlink.plan', 'short_link', link.id, { plan_id: link.plan_id });
  res.json({ data: { id: link.id, plan_id: link.plan_id, expires_at: link.expires_at, order_changed: out.priced, delta: out.delta }, message: `${plan ? `Plan changed to ${plan.name}` : 'Plan removed'}${out.priced ? `. The order and its invoice were updated (${out.delta >= 0 ? '+' : ''}${out.delta})` : ''}` });
}));
/* change the plan of every business-card and review link of an order in one go */
r.patch('/orders/:id/links-plan', wrap(async (req, res) => {
  const plan = await M.Plan.findByPk(req.body.plan_id || 0);
  if (!plan) fail(422, 'Validation failed', { plan_id: 'Choose a plan from the list' });
  const rows = await M.ShortLink.findAll({ where: { nfc_order_id: req.params.id, kind: ['vcard', 'review'] } });
  let delta = 0; let priced = false;
  for (const l of rows) { const out = await setLinkPlan(l, plan); if (out.priced) { priced = true; delta += out.delta; } }
  security.audit(req, 'shortlink.plan_bulk', 'nfc_order', Number(req.params.id), { plan_id: plan.id, links: rows.length });
  res.json({ data: { changed: rows.length, order_changed: priced, delta }, message: `${rows.length} link(s) changed to ${plan.name}${priced ? `. The order and its invoice were updated (${delta >= 0 ? '+' : ''}${delta})` : ''}` });
}));
r.delete('/short-links/:id', wrap(async (req, res) => { await M.ShortLink.destroy({ where: { id: req.params.id } }); res.json({ message: 'Deleted' }); }));
/** delete a whole generated batch, but only links nobody has activated or used yet */
r.delete('/short-links/batch/:name', wrap(async (req, res) => {
  const name = String(req.params.name || '').slice(0, 60);
  const where = { batch: name };
  const total = await M.ShortLink.count({ where });
  if (!total) fail(404, 'No links in this batch');
  const n = await M.ShortLink.destroy({ where: { ...where, target_type: 'unassigned', clicks: 0 } });
  if (!n) fail(422, 'Every link in this batch is already in use, so nothing was deleted');
  res.json({ message: n === total ? `${n} links deleted` : `${n} unused links deleted. ${total - n} that are already in use were kept.` });
}));
r.post('/short-links/bulk-delete', wrap(async (req, res) => { const n = await M.ShortLink.destroy({ where: { id: jsonList(req.body.ids).map(Number) } }); res.json({ message: `${n} deleted` }); }));
/** bulk-generate unassigned links for pre-printed NFC tags / QR stickers */
r.post('/short-links/bulk', wrap(async (req, res) => {
  validate(req.body, { count: 'required|integer|minv:1|maxv:5000', length: 'integer|minv:5|maxv:12' }, { count: 'Number of links', length: 'Code length' });
  const count = parseInt(req.body.count, 10);
  const batch = String(req.body.batch || `Batch ${dayjs().format('YYYY-MM-DD HH:mm')}`).slice(0, 60);
  const d = req.body.target_url ? { target_type: 'url', target_url: req.body.target_url } : { target_type: 'unassigned' };
  if (d.target_url) validate(req.body, { target_url: 'url' });
  const rows = [];
  for (let i = 0; i < count; i += 1) rows.push({ code: await shortlinks.uniqueCode(M, Number(req.body.length) >= 5 ? Number(req.body.length) : 7), batch, locked: toBool(req.body.locked), ...d });
  await M.ShortLink.bulkCreate(rows);
  res.status(201).json({ message: `${count} links generated in "${batch}"`, batch });
}));
r.get('/short-links/export', wrap(async (req, res) => {
  const where = req.query.batch ? { batch: req.query.batch } : {};
  const rows = (await M.ShortLink.findAll({ where, order: [['id', 'ASC']], include: [{ model: M.Vcard, attributes: ['url_alias'] }] })).map((l) => ({ code: l.code, short_url: shortlinks.shortUrl(l.code), target: l.target_type === 'url' ? l.target_url : l.target_type === 'vcard' ? `${appUrl}/${l.vcard?.url_alias || ''}` : l.target_type, batch: l.batch || '', clicks: l.clicks, status: l.status ? 'active' : 'off' }));
  const out = await docs.exportRows(String(req.query.format || 'csv'), 'Short links', [['code', 'Code'], ['short_url', 'Short URL (QR / NFC)'], ['target', 'Destination'], ['batch', 'Batch'], ['clicks', 'Clicks'], ['status', 'Status']].map(([key, label]) => ({ key, label })), rows);
  res.type(out.type).set('Content-Disposition', `attachment; filename="short-links.${out.ext}"`).send(out.body);
}));
r.get('/short-links/:id/qrcode', wrap(async (req, res) => {
  const link = await M.ShortLink.findByPk(req.params.id);
  if (!link) fail(404, 'Not found');
  const png = await require('qrcode').toBuffer(shortlinks.shortUrl(link.code), { width: Math.min(2000, Number(req.query.size) || 800), margin: 2, errorCorrectionLevel: 'M' });
  res.type('image/png').set('Content-Disposition', `attachment; filename="${link.code}.png"`).send(png);
}));
r.get('/short-links/:id/stats', wrap(async (req, res) => {
  const link = await M.ShortLink.findByPk(req.params.id);
  if (!link) fail(404, 'Not found');
  const clicks = await M.ShortLinkClick.findAll({ where: { short_link_id: link.id, created_at: { [Op.gte]: dayjs().subtract(90, 'day').toDate() } }, attributes: ['device', 'browser', 'os', 'referrer', 'created_at'], raw: true });
  const by = (k) => Object.entries(clicks.reduce((a, c) => ((a[c[k] || 'Unknown'] = (a[c[k] || 'Unknown'] || 0) + 1), a), {})).map(([name, value]) => ({ name, value }));
  const days = {}; for (let i = 29; i >= 0; i -= 1) days[dayjs().subtract(i, 'day').format('YYYY-MM-DD')] = 0;
  for (const c of clicks) { const d = dayjs(c.created_at).format('YYYY-MM-DD'); if (d in days) days[d] += 1; }
  res.json({ total: link.clicks, devices: by('device'), browsers: by('browser'), os: by('os'), daily: Object.entries(days).map(([date, value]) => ({ date, value })) });
}));

/* ============================================================== invoices */
r.get('/invoices/templates', (_req, res) => res.json({ data: Object.entries(invoices.TEMPLATES).map(([key, t]) => ({ key, ...t })) }));
r.get('/invoices', wrap(async (req, res) => {
  const p = paginate(req);
  const where = {};
  if (req.query.status) where.status = req.query.status;
  if (req.query.type) where.type = req.query.type;
  const q = (req.query.search || '').trim();
  if (q) where[Op.or] = ['number', 'customer_name', 'customer_email', 'customer_phone'].map((f) => ({ [f]: { [Op.like]: `%${q}%` } }));
  // refresh overdue flags
  await M.Invoice.update({ status: 'overdue' }, { where: { status: { [Op.in]: ['sent', 'partial'] }, due_date: { [Op.lt]: today() }, paid_amount: 0 } });
  const { rows, count } = await M.Invoice.findAndCountAll({ where, order: [['id', 'DESC']], limit: p.limit, offset: p.offset, include: [{ model: M.NfcOrder, attributes: ['id', 'order_number'] }] });
  const sums = await M.Invoice.findAll({ attributes: ['status', 'total', 'paid_amount'], raw: true });
  const s = { total: 0, paid: 0, outstanding: 0, overdue: 0 };
  for (const i of sums) { if (i.status === 'cancelled' || i.status === 'draft') continue; s.total += Number(i.total); s.paid += Number(i.paid_amount); if (i.status !== 'draft') s.outstanding += Number(i.total) - Number(i.paid_amount); if (i.status === 'overdue') s.overdue += Number(i.total) - Number(i.paid_amount); }
  res.json({ ...paged(rows, count, p), summary: Object.fromEntries(Object.entries(s).map(([k, v]) => [k, r2(v)])) });
}));
r.get('/invoices/:id', wrap(async (req, res) => {
  if (!req.query.nosync) { const row = await M.Invoice.findByPk(req.params.id, { attributes: ['id', 'nfc_order_id'] }); if (row?.nfc_order_id) await invoices.refreshFromOrder(row.nfc_order_id).catch((e) => console.error('[invoice refresh]', e.message)); } // an invoice of an order always shows the order as it is now
  const inv = await M.Invoice.findByPk(req.params.id, { include: [{ model: M.InvoicePayment, as: 'payments' }, { model: M.NfcOrder, attributes: ['id', 'order_number'] }] });
  if (!inv) fail(404, 'Not found');
  res.json({ data: inv, public_url: `${appUrl}/invoice/${inv.token}` });
}));
const INVOICE_FIELDS = ['customer_name', 'customer_email', 'customer_phone', 'customer_address', 'customer_company', 'discount', 'tax_name', 'tax_rate', 'delivery_charges', 'issue_date', 'due_date', 'template', 'notes', 'terms', 'currency_code', 'currency_icon'];
const invoiceBody = (b) => {
  validate(b, { customer_name: 'required|max:150', customer_email: 'email|max:191', customer_phone: 'phone', discount: 'numeric|minv:0', tax_rate: 'numeric|minv:0|maxv:100', delivery_charges: 'numeric|minv:0', issue_date: 'date', due_date: 'date' }, { issue_date: 'Issue date', due_date: 'Due date', tax_rate: 'Tax rate' });
  if (b.currency_code && !/^[A-Za-z]{3}$/.test(String(b.currency_code).trim())) fail(422, 'Validation failed', { currency_code: 'Currency code must be 3 letters, like PKR' });
  const d = pick(b, INVOICE_FIELDS);
  if (d.template && !invoices.TEMPLATES[d.template]) d.template = 'modern';
  d.items = jsonList(b.items);
  if (!d.items.length) fail(422, 'Validation failed', { items: 'Add at least one line item' });
  d.items.forEach((it, i) => {
    const n = i + 1;
    if (!String(it.description || it.name || '').trim()) fail(422, 'Validation failed', { items: `Line ${n}: description is required` });
    if (!(Number(it.quantity || 1) > 0)) fail(422, 'Validation failed', { items: `Line ${n}: quantity must be more than zero` });
    if (Number.isNaN(Number(it.price ?? it.unit_price ?? 0)) || Number(it.price ?? it.unit_price ?? 0) < 0) fail(422, 'Validation failed', { items: `Line ${n}: price must be zero or more` });
  });
  for (const k of ['issue_date', 'due_date']) if (d[k] === '') d[k] = null;
  if (d.issue_date && d.due_date && d.due_date < d.issue_date) fail(422, 'Validation failed', { due_date: 'Due date cannot be before the issue date' });
  if (Number(d.discount) > d.items.reduce((a, it) => a + Number(it.quantity || 1) * Number(it.price ?? it.unit_price ?? 0), 0) + 0.001) fail(422, 'Validation failed', { discount: 'Discount cannot be more than the invoice subtotal' });
  return d;
};
r.post('/invoices', wrap(async (req, res) => {
  const inv = await invoices.create({ ...invoiceBody(req.body), type: 'manual', status: req.body.status === 'draft' ? 'draft' : 'sent' }, req.user.id);
  res.status(201).json({ data: inv, message: `Invoice ${inv.number} created` });
}));
r.put('/invoices/:id', wrap(async (req, res) => {
  const inv = await M.Invoice.findByPk(req.params.id);
  if (!inv) fail(404, 'Not found');
  const d = invoiceBody(req.body);
  const t = invoices.totals({ ...inv.toJSON(), ...d });
  const same = (a, b) => JSON.stringify((a || []).map((x) => [x.description, Number(x.quantity), Number(x.unit_price)])) === JSON.stringify((b || []).map((x) => [x.description, Number(x.quantity), Number(x.unit_price)]));
  if (inv.nfc_order_id && !same(inv.items, d.items)) d.manual_items = true; // the lines were changed by hand: stop following the order
  await inv.update({ ...d, ...t, ...(req.body.status && ['draft', 'sent', 'cancelled'].includes(req.body.status) ? { status: req.body.status } : {}) });
  await inv.update({ status: invoices.statusOf(inv) });
  res.json({ data: inv, message: 'Invoice updated' });
}));
r.delete('/invoices/:id', wrap(async (req, res) => { await M.Invoice.destroy({ where: { id: req.params.id } }); res.json({ message: 'Invoice deleted' }); }));
r.post('/invoices/:id/payments', wrap(async (req, res) => {
  const inv = await M.Invoice.findByPk(req.params.id);
  if (!inv) fail(404, 'Not found');
  if (inv.status === 'draft') fail(422, 'Send the invoice first: a draft cannot take a payment', { amount: 'A draft invoice cannot take a payment. Send it first.' });
  if (inv.status === 'cancelled') fail(422, 'A cancelled invoice cannot take a payment', { amount: 'A cancelled invoice cannot take a payment' });
  await invoices.addPayment(inv, req.body);
  res.json({ data: inv, message: 'Payment recorded' });
}));
r.delete('/invoices/:id/payments/:pid', wrap(async (req, res) => {
  const inv = await M.Invoice.findByPk(req.params.id);
  const p = inv && await M.InvoicePayment.findOne({ where: { id: req.params.pid, invoice_id: inv.id } });
  if (!p) fail(404, 'Not found');
  await p.destroy();
  await inv.update({ paid_amount: r2(Math.max(0, Number(inv.paid_amount) - Number(p.amount))) });
  await inv.update({ status: invoices.statusOf(inv) });
  res.json({ message: 'Payment removed' });
}));
r.post('/invoices/:id/send', wrap(async (req, res) => {
  const inv = await M.Invoice.findByPk(req.params.id);
  if (!inv) fail(404, 'Not found');
  const to = req.body.email || inv.customer_email;
  if (!to) fail(422, 'Validation failed', { email: 'Add a customer e-mail first' });
  if (inv.nfc_order_id) await invoices.refreshFromOrder(inv.nfc_order_id).catch(() => {});
  const pdf = await invoices.pdf(await M.Invoice.findByPk(inv.id));
  await mail.send({ to, subject: `Invoice ${inv.number}`, html: `<p>Hello ${mail.esc(inv.customer_name)},</p><p>Please find invoice <b>${mail.esc(inv.number)}</b> for <b>${mail.esc(inv.currency_icon)} ${Number(inv.total).toLocaleString('en-US')}</b> attached${inv.due_date ? `, due on <b>${dayjs(inv.due_date).format('DD MMM YYYY')}</b>` : ''}.</p><p><a href="${appUrl}/invoice/${inv.token}">View it online</a></p>`, attachments: [{ filename: `${inv.number}.pdf`, content: pdf }] });
  await inv.update({ sent_at: new Date(), status: inv.status === 'draft' ? 'sent' : inv.status });
  if (req.body.whatsapp && inv.customer_phone) messaging.deliver('whatsapp', inv.customer_phone, `Hello ${inv.customer_name}, your invoice ${inv.number} (${inv.currency_icon} ${Number(inv.total).toLocaleString('en-US')}): ${appUrl}/invoice/${inv.token}`, { event: 'invoice' }).catch(() => {});
  res.json({ message: `Invoice sent to ${to}` });
}));
r.get('/invoices/:id/pdf', wrap(async (req, res) => {
  let inv = await M.Invoice.findByPk(req.params.id);
  if (!inv) fail(404, 'Not found');
  if (inv.nfc_order_id) inv = (await invoices.refreshFromOrder(inv.nfc_order_id).catch(() => null)) || inv;
  res.type('application/pdf').set('Content-Disposition', `attachment; filename="${inv.number}.pdf"`).send(await invoices.pdf(inv, { template: String(req.query.template || '') }));
}));
r.post('/transactions/:id/invoice', wrap(async (req, res) => { const inv = await invoices.fromTransaction(Number(req.params.id), req.user.id); res.json({ data: inv, message: `Invoice ${inv.number} ready` }); }));

/* ============================================================== finance */
r.get('/finance/report', wrap(async (req, res) => res.json(await finance.report(req.query))));
r.get('/analytics/profit', wrap(async (req, res) => res.json(await finance.report(req.query))));
r.get('/finance/ledger', wrap(async (req, res) => res.json({ data: await finance.ledger(req.query) })));
const sendExport = async (res, fmt, name, title, cols, rows) => {
  const out = await docs.exportRows(String(fmt || 'xlsx'), title, cols.map(([key, label]) => ({ key, label })), rows);
  res.type(out.type).set('Content-Disposition', `attachment; filename="${name}.${out.ext}"`).send(out.body);
};
r.get('/finance/ledger/export', wrap(async (req, res) => {
  const rows = (await finance.ledger(req.query)).map((x) => ({ ...x, kind: x.kind === 'income' ? 'Money in' : x.kind === 'expense' ? 'Money out' : x.kind, amount: r2(x.amount) }));
  await sendExport(res, req.query.format, 'ledger', 'Ledger', [['date', 'Date'], ['kind', 'Type'], ['source', 'Source'], ['title', 'Description'], ['category', 'Category'], ['party', 'Party'], ['account', 'Account'], ['amount', 'Amount']], rows);
}));
r.get('/finance/report/export', wrap(async (req, res) => {
  const rep = await finance.report(req.query);
  if (req.query.what === 'products') return sendExport(res, req.query.format, 'product-profit', 'Profit by product', [['name', 'Product'], ['units', 'Units'], ['revenue', 'Revenue'], ['cost', 'Cost'], ['profit', 'Profit']], rep.products);
  await sendExport(res, req.query.format, 'profit-and-loss', `Profit & loss ${rep.range.from} to ${rep.range.to}`, [['month', 'Month'], ['orders', 'Orders'], ['revenue', 'Revenue'], ['cogs', 'Cost of goods'], ['courier', 'Courier'], ['expenses', 'Expenses'], ['profit', 'Net profit']],
    [...rep.series, { month: 'TOTAL', orders: rep.summary.orders, revenue: rep.summary.revenue, cogs: rep.summary.cogs, courier: rep.summary.courier, expenses: rep.summary.expenses, profit: rep.summary.net_profit }]);
}));
r.use('/finance/accounts', crud(M.FinanceAccount, { fields: ['name', 'type', 'opening_balance', 'note', 'status'], booleans: ['status'], rules: { name: 'required|max:120', opening_balance: 'numeric|minv:0' }, labels: { opening_balance: 'Opening balance' }, order: [['id', 'ASC']],
  canDelete: async (row) => {
    const n = (await Promise.all([M.FinanceEntry, M.VendorPayment, M.Purchase, M.CourierSettlement].map((X) => X.count({ where: { account_id: row.id } })))).reduce((a, b) => a + b, 0);
    return n ? `This account has ${n} transaction${n > 1 ? 's' : ''} recorded against it, so it cannot be deleted. Switch it off instead.` : null;
  } }));
r.use('/finance/partners', crud(M.Partner, { fields: ['name', 'email', 'phone', 'share_percent', 'note', 'status'], booleans: ['status'], rules: { name: 'required|max:120', email: 'email|max:191', phone: 'phone', share_percent: 'numeric|minv:0|maxv:100' }, order: [['id', 'ASC']],
  beforeSave: async (data, _req, row) => {
    if (data.share_percent === undefined || data.share_percent === null || data.share_percent === '') return data;
    const others = (await M.Partner.findAll({ where: { id: { [Op.ne]: row?.id || 0 }, status: true }, attributes: ['share_percent'], raw: true })).reduce((a, p) => a + Number(p.share_percent || 0), 0);
    if (others + Number(data.share_percent) > 100.0001) fail(422, 'Validation failed', { share_percent: `Total partner shares would be ${r2(others + Number(data.share_percent))}%. They cannot be more than 100% (other partners already have ${r2(others)}%).` });
    return data;
  },
  canDelete: async (row) => ((await M.FinanceEntry.count({ where: { partner_id: row.id } })) ? 'This partner has recorded expenses or income. Switch them off instead.' : null) }));
r.use('/finance/categories', crud(M.FinanceCategory, { fields: ['name', 'type'], rules: { name: 'required|max:120', type: 'required|in:expense,income' }, order: [['name', 'ASC']], filters: ['type'],
  beforeSave: async (data, _req, row) => {
    data.name = String(data.name ?? row?.name ?? '').trim();
    const same = (await M.FinanceCategory.findAll({ where: { type: data.type || row?.type, id: { [Op.ne]: row?.id || 0 } }, attributes: ['name'], raw: true })).some((c) => String(c.name).toLowerCase() === data.name.toLowerCase());
    if (same) fail(422, 'Validation failed', { name: 'A category with this name already exists' });
    return data;
  } }));
r.use('/finance/entries', crud(M.FinanceEntry, {
  fields: ['type', 'date', 'title', 'category', 'amount', 'account_id', 'partner_id', 'vendor_id', 'payment_method', 'reference', 'description', 'status'],
  files: ['attachment'], folder: 'finance', types: DOC_TYPES, search: ['title', 'category', 'reference', 'description'], filters: ['type', 'partner_id', 'account_id', 'category', 'status', 'vendor_id'],
  rules: { type: 'required|in:expense,income', date: 'required|date', title: 'required|max:200', amount: 'required|numeric|minv:0.01', status: 'in:paid,unpaid' },
  include: [{ model: M.Partner, as: 'partner', attributes: ['id', 'name'] }, { model: M.FinanceAccount, as: 'account', attributes: ['id', 'name'] }, { model: M.Vendor, attributes: ['id', 'name'] }, { model: M.User, as: 'creator', attributes: ['id', 'first_name', 'last_name'] }],
  order: [['date', 'DESC'], ['id', 'DESC']],
  beforeSave: async (data, req, row) => {
    if (!row) data.created_by = req.user.id;
    const status = data.status ?? row?.status ?? 'paid';
    const acc = data.account_id !== undefined ? data.account_id : row?.account_id;
    if (status === 'paid' && !acc) fail(422, 'Validation failed', { account_id: 'Choose the account the money was paid from or received into' });
    if (acc && !(await M.FinanceAccount.findByPk(acc))) fail(422, 'Validation failed', { account_id: 'Choose an account from the list' });
    return data;
  },
}));
r.use('/finance/settlements', crud(M.CourierSettlement, {
  fields: ['courier', 'date', 'reference', 'cod_amount', 'charges', 'net_amount', 'tracking_numbers', 'note', 'account_id'], files: ['attachment'], folder: 'finance', types: DOC_TYPES,
  rules: { date: 'required|date', cod_amount: 'required|numeric|minv:0.01', charges: 'numeric|minv:0' }, labels: { cod_amount: 'COD amount' }, order: [['date', 'DESC']],
  include: [{ model: M.FinanceAccount, as: 'account', attributes: ['id', 'name'] }],
  beforeSave: async (data, req, row) => {
    const cod = Number(data.cod_amount ?? row?.cod_amount ?? 0); const ch = Number(data.charges ?? row?.charges ?? 0);
    if (ch > cod) fail(422, 'Courier charges cannot be more than the COD collected', { charges: `Charges cannot be more than the COD amount (${r2(cod)})` });
    const list = Array.isArray(data.tracking_numbers) ? data.tracking_numbers : String(data.tracking_numbers || '').split(/[\s,;]+/).filter(Boolean);
    data.tracking_numbers = list;
    data.net_amount = r2(data.net_amount !== undefined && data.net_amount !== null && data.net_amount !== '' ? data.net_amount : Number(data.cod_amount || 0) - Number(data.charges || 0));
    if (list.length) {
      const out = await finance.settleCodOrders(list);
      if (out.unknown.length && !out.settled) fail(422, 'No order has these tracking numbers', { tracking_numbers: `No order found for: ${out.unknown.join(', ')}` });
    }
    return data;
  },
}));
r.get('/finance/cod-pending', wrap(async (_req, res) => {
  res.json({ data: await M.NfcOrder.findAll({ where: { is_cod: true, cod_settled: false, order_status: { [Op.in]: ['shipped', 'delivered'] } }, attributes: ['id', 'order_number', 'name', 'city', 'amount', 'courier_charges', 'tracking_number', 'order_status', 'dispatched_at', 'delivered_at'], order: [['id', 'DESC']] }) });
}));

/* ============================================================== inventory */
r.get('/inventory/items', wrap(async (req, res) => {
  const where = {};
  const q = (req.query.search || '').trim();
  if (q) where[Op.or] = ['name', 'sku', 'category'].map((f) => ({ [f]: { [Op.like]: `%${q}%` } }));
  if (req.query.category) where.category = req.query.category;
  const items = await M.InventoryItem.findAll({ where, order: [['name', 'ASC']] });
  const lv = await inventory.levels(items.map((i) => i.id));
  const vendors = await M.Vendor.findAll({ attributes: ['id', 'name'] });
  res.json({
    data: items.map((i) => ({ ...i.toJSON(), stock: r2(lv[i.id]?.total || 0), value: r2((lv[i.id]?.total || 0) * Number(i.purchase_price)), locations: Object.entries(lv[i.id]?.byLocation || {}).filter(([, q2]) => q2).map(([k, q2]) => ({ vendor_id: k === 'main' ? null : Number(k), name: k === 'main' ? 'Main store' : vendors.find((v) => v.id === Number(k))?.name || 'Vendor', qty: r2(q2) })), low: i.reorder_level > 0 && (lv[i.id]?.total || 0) <= i.reorder_level })),
    locations: [{ id: null, name: 'Main store' }, ...vendors.map((v) => ({ id: v.id, name: v.name }))],
  });
}));
r.use('/inventory/items', crud(M.InventoryItem, {
  fields: ['name', 'sku', 'category', 'unit', 'purchase_price', 'sale_price', 'reorder_level', 'description', 'status'], booleans: ['status'],
  rules: { name: 'required|max:150', purchase_price: 'numeric|minv:0', sale_price: 'numeric|minv:0', reorder_level: 'numeric|minv:0', opening_stock: 'numeric|minv:0' },
  beforeSave: async (data, req, row) => {
    if (data.sku) data.sku = String(data.sku).trim().toUpperCase();
    if (data.sku) { if (await M.InventoryItem.findOne({ where: { sku: data.sku, id: { [Op.ne]: row?.id || 0 } } })) fail(422, 'Validation failed', { sku: 'SKU already used' }); } else if (!row) data.sku = await inventory.nextSku();
    return data;
  },
  afterSave: async (row, req) => {
    const q = Number(req.body.opening_stock || 0);
    if (q > 0 && !(await M.StockMovement.count({ where: { inventory_item_id: row.id } }))) await M.StockMovement.create({ inventory_item_id: row.id, vendor_id: req.body.opening_vendor_id || null, type: 'opening', quantity: q, unit_cost: row.purchase_price, date: today(), reference: 'Opening stock', created_by: req.user.id });
  },
}));
r.get('/inventory/movements', wrap(async (req, res) => {
  const p = paginate(req, 25);
  const where = {};
  if (req.query.item_id) where.inventory_item_id = req.query.item_id;
  if (req.query.vendor_id) where.vendor_id = req.query.vendor_id === 'main' ? null : req.query.vendor_id;
  if (req.query.type) where.type = req.query.type;
  const { rows, count } = await M.StockMovement.findAndCountAll({ where, order: [['id', 'DESC']], limit: p.limit, offset: p.offset, include: [{ model: M.InventoryItem, as: 'item', attributes: ['id', 'name', 'unit'] }, { model: M.Vendor, as: 'location', attributes: ['id', 'name'] }, { model: M.User, as: 'creator', attributes: ['first_name', 'last_name'] }, { model: M.NfcOrder, attributes: ['id', 'order_number'] }] });
  res.json(paged(rows, count, p));
}));
r.post('/inventory/adjust', wrap(async (req, res) => {
  validate(req.body, { inventory_item_id: 'required', quantity: 'required|numeric', type: 'required|in:adjustment,damage,return,opening' });
  const item = await M.InventoryItem.findByPk(req.body.inventory_item_id);
  if (!item) fail(404, 'Item not found');
  let q = Number(req.body.quantity);
  if (!Number.isFinite(q) || q === 0) fail(422, 'Validation failed', { quantity: 'Quantity must not be 0' });
  if (Math.abs(q) > 1000000) fail(422, 'Validation failed', { quantity: 'Quantity is too large' });
  if (req.body.type === 'damage') q = -Math.abs(q);
  // same rule as a transfer: stock can never go below 0 at a location
  const have = await inventory.qtyAt(item.id, req.body.vendor_id || null);
  if (have + q < 0) fail(422, `Stock cannot go below 0. Only ${Math.max(0, have)} on hand at this location`, { quantity: `Only ${Math.max(0, have)} on hand at this location` });
  await M.StockMovement.create({ inventory_item_id: item.id, vendor_id: req.body.vendor_id || null, type: req.body.type, quantity: q, unit_cost: item.purchase_price, date: req.body.date || today(), note: req.body.note, reference: req.body.reference || 'Manual', created_by: req.user.id });
  res.json({ message: 'Stock updated' });
}));
r.post('/inventory/transfer', wrap(async (req, res) => {
  validate(req.body, { inventory_item_id: 'required', quantity: 'required|numeric|minv:0.0001' });
  await inventory.transfer({ itemId: req.body.inventory_item_id, fromVendorId: req.body.from_vendor_id || null, toVendorId: req.body.to_vendor_id || null, quantity: req.body.quantity, date: req.body.date, note: req.body.note, userId: req.user.id });
  res.json({ message: 'Stock transferred' });
}));
r.get('/inventory/low-stock', wrap(async (_req, res) => res.json({ data: await inventory.lowStock() })));

/* ------------------------------------------------------------- purchases / imports */
const purchaseUpload = docUpload('purchases').single('attachment');
r.get('/purchases', wrap(async (req, res) => {
  const p = paginate(req);
  const where = req.query.is_import !== undefined && req.query.is_import !== '' ? { is_import: toBool(req.query.is_import) } : {};
  const { rows, count } = await M.Purchase.findAndCountAll({ where, order: [['date', 'DESC'], ['id', 'DESC']], limit: p.limit, offset: p.offset, include: [{ model: M.Vendor, as: 'supplier', attributes: ['id', 'name'] }, { model: M.Vendor, as: 'location', attributes: ['id', 'name'] }, { model: M.Partner, as: 'partner', attributes: ['id', 'name'] }] });
  res.json(paged(rows, count, p));
}));
r.post('/purchases', purchaseUpload, wrap(async (req, res) => {
  validate(req.body, { date: 'required|date', exchange_rate: 'numeric|minv:0.0001|maxv:1000000', shipping_cost: 'numeric|minv:0', customs_duty: 'numeric|minv:0', clearing_charges: 'numeric|minv:0', other_charges: 'numeric|minv:0', paid_amount: 'numeric|minv:0' },
    { exchange_rate: 'Exchange rate', shipping_cost: 'Shipping / freight', customs_duty: 'Customs duty', clearing_charges: 'Clearing charges', other_charges: 'Other charges', paid_amount: 'Paid amount' });
  for (const [i, l] of jsonList(req.body.items).entries()) {
    if (!(Number(l.quantity) > 0)) fail(422, 'Validation failed', { items: `Line ${i + 1}: quantity must be more than 0` });
    if (!(Number(l.unit_price || 0) >= 0)) fail(422, 'Validation failed', { items: `Line ${i + 1}: unit price cannot be negative` });
  }
  const data = {
    ...pick(req.body, ['supplier_name', 'invoice_no', 'date', 'origin_country', 'currency', 'note']),
    is_import: toBool(req.body.is_import), exchange_rate: Number(req.body.exchange_rate || 1) || 1,
    supplier_id: req.body.supplier_id || null, location_vendor_id: req.body.location_vendor_id || null, account_id: req.body.account_id || null, partner_id: req.body.partner_id || null,
    items: jsonList(req.body.items).map((l) => ({ inventory_item_id: Number(l.inventory_item_id), name: String(l.name || '').slice(0, 150), quantity: Number(l.quantity), unit_price: Number(l.unit_price || 0) })),
    shipping_cost: r2(req.body.shipping_cost), customs_duty: r2(req.body.customs_duty), clearing_charges: r2(req.body.clearing_charges), other_charges: r2(req.body.other_charges),
    paid_amount: r2(req.body.paid_amount), attachment: fileUrl('purchases', req.file),
  };
  const pur = await M.sequelize.transaction(async (t) => {
    const row = await M.Purchase.create(data, { transaction: t });
    const tot = await inventory.applyPurchase(row, req.user.id, t);
    await row.update(tot, { transaction: t });
    if (req.body.paid_amount === undefined || req.body.paid_amount === '') await row.update({ paid_amount: tot.total }, { transaction: t });
    return row;
  });
  res.status(201).json({ data: pur, message: 'Purchase recorded and stock added' });
}));
r.delete('/purchases/:id', wrap(async (req, res) => {
  const pur = await M.Purchase.findByPk(req.params.id);
  if (!pur) fail(404, 'Not found');
  await M.StockMovement.destroy({ where: { purchase_id: pur.id } });
  await pur.destroy();
  res.json({ message: 'Purchase deleted and its stock removed' });
}));

/* ------------------------------------------------------------- vendors */
r.get('/vendors/:id/overview', wrap(async (req, res) => {
  const v = await M.Vendor.findByPk(req.params.id);
  if (!v) fail(404, 'Not found');
  const [bills, pays, items] = await Promise.all([
    M.VendorBill.findAll({ where: { vendor_id: v.id }, order: [['date', 'DESC']] }),
    M.VendorPayment.findAll({ where: { vendor_id: v.id }, order: [['date', 'DESC']], include: [{ model: M.Partner, as: 'partner', attributes: ['name'] }, { model: M.FinanceAccount, as: 'account', attributes: ['name'] }] }),
    M.InventoryItem.findAll({ attributes: ['id', 'name', 'unit', 'purchase_price'] }),
  ]);
  const lv = await inventory.levels(items.map((i) => i.id));
  const stock = items.map((i) => ({ id: i.id, name: i.name, unit: i.unit, qty: r2(lv[i.id]?.byLocation?.[v.id] || 0), value: r2((lv[i.id]?.byLocation?.[v.id] || 0) * Number(i.purchase_price)) })).filter((x) => x.qty);
  const billed = bills.reduce((a, b) => a + Number(b.amount), 0) + Number(v.opening_balance || 0);
  const paid = pays.reduce((a, p) => a + Number(p.amount), 0);
  res.json({ data: v, bills, payments: pays, stock, totals: { billed: r2(billed), paid: r2(paid), balance: r2(billed - paid) } });
}));
r.get('/vendors', wrap(async (req, res) => {
  const rows = await M.Vendor.findAll({ order: [['name', 'ASC']], where: req.query.type ? { type: req.query.type } : {} });
  const bal = await finance.vendorBalances();
  res.json({ data: rows.map((v) => ({ ...v.toJSON(), ...(bal.find((b) => b.id === v.id) || {}), name: v.name, type: v.type })) });
}));
r.use('/vendors', crud(M.Vendor, {
  fields: ['name', 'type', 'contact_person', 'phone', 'email', 'address', 'rates', 'opening_balance', 'notes', 'status'], booleans: ['status'],
  rules: { name: 'required|max:150', email: 'email|max:191', phone: 'phone', opening_balance: 'numeric|minv:0' },
  beforeSave: (data) => {
    if (data.rates !== undefined) {
      const rates = jsonList(data.rates).filter((x) => x && x.label);
      if (rates.some((x) => !(Number(x.rate) >= 0))) fail(422, 'Validation failed', { rates: 'A rate cannot be negative' });
      data.rates = rates.map((x) => ({ label: String(x.label).slice(0, 120), rate: r2(x.rate), unit: String(x.unit || 'pc').slice(0, 20) }));
    }
    return data;
  },
}));
r.use('/vendor-bills', crud(M.VendorBill, {
  fields: ['vendor_id', 'bill_no', 'date', 'due_date', 'amount', 'category', 'description', 'items'], files: ['attachment'], folder: 'vendors', types: DOC_TYPES,
  rules: { vendor_id: 'required', date: 'required|date', amount: 'required|numeric|minv:0.01', category: 'in:printing,other' }, filters: ['vendor_id', 'category'], order: [['date', 'DESC']],
  include: [{ model: M.Vendor, attributes: ['id', 'name'] }],
  beforeSave: (data) => { if (data.items !== undefined) data.items = jsonList(data.items); if (data.due_date === '') data.due_date = null; return data; },
}));
r.use('/vendor-payments', crud(M.VendorPayment, {
  fields: ['vendor_id', 'vendor_bill_id', 'amount', 'date', 'method', 'reference', 'note', 'account_id', 'partner_id'], files: ['attachment'], folder: 'vendors', types: DOC_TYPES,
  rules: { vendor_id: 'required', date: 'required|date', amount: 'required|numeric|minv:0.01', account_id: 'required' }, filters: ['vendor_id', 'partner_id'], order: [['date', 'DESC']],
  include: [{ model: M.Vendor, attributes: ['id', 'name'] }, { model: M.Partner, as: 'partner', attributes: ['id', 'name'] }, { model: M.FinanceAccount, as: 'account', attributes: ['id', 'name'] }],
  beforeSave: async (data, req, row) => {
    const vendorId = data.vendor_id || row?.vendor_id;
    if (data.account_id && !(await M.FinanceAccount.findByPk(data.account_id))) fail(422, 'Validation failed', { account_id: 'Choose an account from the list' });
    // never pay a vendor more than is owed (bills + opening balance - payments already made)
    const v = await M.Vendor.findByPk(vendorId);
    if (!v) fail(422, 'Validation failed', { vendor_id: 'Choose a vendor from the list' });
    const [billed, paid] = await Promise.all([M.VendorBill.sum('amount', { where: { vendor_id: v.id } }), M.VendorPayment.sum('amount', { where: { vendor_id: v.id, ...(row ? { id: { [Op.ne]: row.id } } : {}) } })]);
    const owed = r2(Number(v.opening_balance || 0) + Number(billed || 0) - Number(paid || 0));
    const amount = Number(data.amount ?? row?.amount);
    if (amount > owed + 0.004) fail(422, owed > 0 ? `This is more than you owe ${v.name} (Rs ${owed.toLocaleString('en-US')}). Enter the amount owed or less.` : `You owe ${v.name} nothing. Add a bill first, then record the payment.`, { amount: owed > 0 ? `You owe only Rs ${owed.toLocaleString('en-US')}` : 'No bills to pay for this vendor' });
    return data;
  },
}));

/* ============================================================== announcements */
r.use('/announcements', crud(M.Announcement, {
  where: { audience: { [Op.ne]: 'organisation' } }, // organisations' own announcements stay in their portal
  fields: ['title', 'body', 'type', 'audience', 'plan_id', 'starts_at', 'ends_at', 'pinned', 'send_email', 'link_url', 'link_label', 'status'], booleans: ['pinned', 'send_email', 'status'],
  rules: { title: 'required|max:200', type: 'in:info,success,warning,danger,promo', audience: 'in:all,users,staff,plan', link_url: 'url' }, search: ['title'],
  include: [{ model: M.Plan, attributes: ['id', 'name'] }],
  beforeSave: (data, req, row) => {
    if (data.body !== undefined) data.body = richText(data.body);
    for (const k of ['starts_at', 'ends_at', 'plan_id']) if (data[k] === '') data[k] = null;
    if (data.starts_at && data.ends_at && new Date(data.ends_at) < new Date(data.starts_at)) fail(422, 'Validation failed', { ends_at: 'Show until must be after Show from' });
    if (!row) data.created_by = req.user.id;
    return data;
  },
  afterSave: async (row) => { if (row.send_email && !row.emailed_at && row.status) require('../../services/announcements').email(row).catch((e) => console.error('[announcement]', e.message)); },
}));
r.get('/announcements-stats/:id', wrap(async (req, res) => res.json({ reads: await M.AnnouncementRead.count({ where: { announcement_id: req.params.id } }) })));

/* ============================================================== logs */
/* what super admins do is logged with their e-mail and shown only to super admins: other staff never see these rows, and nobody can delete or edit a log entry */
const SUPER_ROW = { [Op.or]: [{ actor_role: 'super_admin' }, { '$user.role$': 'super_admin' }] };
const NOT_SUPER = { [Op.and]: [{ [Op.or]: [{ actor_role: null }, { actor_role: { [Op.ne]: 'super_admin' } }] }, { [Op.or]: [{ '$user.role$': null }, { '$user.role$': { [Op.ne]: 'super_admin' } }] }] };
const logInclude = [{ model: M.User, attributes: ['id', 'first_name', 'last_name', 'email', 'role'], required: false }];
const mine = (req) => req.user.role === 'super_admin';
r.get('/activity-logs', wrap(async (req, res) => {
  const p = paginate(req, 25);
  const and = [mine(req) ? {} : NOT_SUPER];
  if (req.query.user_id) and.push({ user_id: req.query.user_id });
  if (req.query.search) and.push({ action: { [Op.like]: `%${req.query.search}%` } });
  const { rows, count } = await M.ActivityLog.findAndCountAll({ where: { [Op.and]: and }, order: [['id', 'DESC']], limit: p.limit, offset: p.offset, include: logInclude });
  res.json(paged(rows, count, p));
}));
r.get('/super-admin-log', isSuperAdmin, wrap(async (req, res) => {
  const p = paginate(req, 25);
  const and = [SUPER_ROW];
  if (req.query.email) and.push({ [Op.or]: [{ actor_email: req.query.email }, { '$user.email$': req.query.email }] });
  if (req.query.search) and.push({ action: { [Op.like]: `%${req.query.search}%` } });
  const { rows, count } = await M.ActivityLog.findAndCountAll({ where: { [Op.and]: and }, order: [['id', 'DESC']], limit: p.limit, offset: p.offset, include: logInclude });
  res.json(paged(rows, count, p));
}));
r.get('/message-logs', wrap(async (req, res) => {
  const p = paginate(req, 25);
  const where = {};
  if (req.query.channel) where.channel = req.query.channel;
  if (req.query.status) where.status = req.query.status;
  const { rows, count } = await M.MessageLog.findAndCountAll({ where, order: [['id', 'DESC']], limit: p.limit, offset: p.offset, include: [{ model: M.NfcOrder, attributes: ['id', 'order_number'] }] });
  res.json(paged(rows, count, p));
}));
r.get('/messaging/events', wrap(async (_req, res) => {
  const s = await settings.all();
  res.json({ data: Object.entries(messaging.EVENTS).map(([key, e]) => ({ key, label: e.label, text: s[`msg_tpl_${key}`] || e.text, default_text: e.text, wa_template: s[`wa_tpl_${key}`] || '', whatsapp: s[`notify_${key}_whatsapp`] ?? '', sms: s[`notify_${key}_sms`] ?? '' })) });
}));
r.post('/messaging/test', wrap(async (req, res) => {
  validate(req.body, { to: 'required|phone', channel: 'required|in:whatsapp,sms' });
  const to = messaging.normalizePhone(req.body.to, (await settings.get('phone_default_region')) || '92');
  try {
    if (req.body.channel === 'whatsapp') await messaging.sendWhatsapp(to, req.body.text || 'Test message from your NFC platform'); else await messaging.sendSms(to, req.body.text || 'Test message from your NFC platform');
  } catch (e) { fail(422, `Not sent: ${e.message}`); }
  res.json({ message: `Test ${req.body.channel} message sent to +${to}` });
}));

module.exports = r;
