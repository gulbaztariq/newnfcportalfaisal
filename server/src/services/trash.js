/*
 * Recently deleted: everything a staff member deletes in the admin panel is kept for 30 days and can be restored in one click.
 *
 * How it works: while an admin DELETE request runs (or a "bulk-delete" POST), a request-scoped context collects every row the
 * request destroys, plus the rows the database removes with it (cascading children). The rows are stored as a snapshot in
 * `trash_items`, all under one batch id, so deleting an order together with its links, invoice and customer is ONE entry.
 * Restoring puts every row of the batch back with its original id (parents first) in one transaction: all or nothing.
 * Uploaded files of deleted rows are kept until the entry is purged. Product stock and inventory movements made when an order was
 * deleted are not undone (they are not data of the order).
 */
const { AsyncLocalStorage } = require('async_hooks');
const crypto = require('crypto');
const dayjs = require('dayjs');
const { Op } = require('sequelize');

const als = new AsyncLocalStorage();
const M = () => require('../models');
const KEEP_DAYS = 30;
const MAX_ROWS = 3000; // per table and delete, so a mass delete cannot flood the table

/** tables that are noise (logs, analytics, codes) or that are the trash itself: never kept */
const SKIP = new Set(['trash_item', 'organisation_event', 'link_otp', 'short_link_click', 'vcard_view', 'vcard_event', 'message_log', 'announcement_read', 'activity_log', 'webhook_delivery',
  'sent_email', 'stock_movement', 'product_stock_log', 'stamp_event', 'stamp_otp', 'contact_tag_message', 'whatsapp_message', 'setting', 'user_setting', 'plan_templates', 'wa_lease']);

const TYPE_LABEL = {
  nfc_order: 'Order', user: 'User', vcard: 'Profile', short_link: 'Link', invoice: 'Invoice', nfc_card: 'Product', plan: 'Plan', organisation: 'Organisation', guest_customer: 'Guest customer',
  coupon_code: 'Coupon', purchase: 'Purchase', whatsapp_store: 'Store', contact_tag: 'Contact tag', vendor: 'Vendor', finance_entry: 'Finance entry', staff_role: 'Staff role',
  vcard_service: 'Service', vcard_gallery: 'Gallery item', vcard_testimonial: 'Testimonial', vcard_enquiry: 'Lead', nfc_order_item: 'Order line', invoice_payment: 'Invoice payment',
  subscription: 'Subscription', transaction: 'Transaction', whatsapp_line: 'WhatsApp number', announcement: 'Announcement', stamp_program: 'Stamp campaign', _org_dissolve: 'Organisation (undone)',
};
const typeLabel = (e) => TYPE_LABEL[e] || String(e).replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase());
/** which entry heads a batch: the thing the admin actually deleted */
const PRIORITY = ['_org_dissolve', 'nfc_order', 'organisation', 'user', 'vcard', 'invoice', 'short_link', 'nfc_card', 'plan', 'guest_customer', 'whatsapp_store', 'purchase', 'contact_tag'];

function labelOf(entity, r) {
  const name = (a, b) => [r[a], r[b]].filter(Boolean).join(' ');
  switch (entity) {
    case 'nfc_order': return `${r.order_number || `#${r.id}`}${r.name ? ` · ${r.name}` : ''}`;
    case 'user': return `${name('first_name', 'last_name') || 'User'}${r.email ? ` (${r.email})` : ''}`;
    case 'vcard': return `${r.name || 'Profile'}${r.url_alias ? ` (/${r.url_alias})` : ''}`;
    case 'short_link': return r.title || r.code || `#${r.id}`;
    case 'invoice': return `${r.number || `#${r.id}`}${r.customer_name ? ` · ${r.customer_name}` : ''}`;
    default: return String(r.name || r.title || r.slug || r.number || r.code || r.email || `#${r.id}`).slice(0, 200);
  }
}

/* ------------------------------------------------------------------ context */
const active = () => !!als.getStore()?.batch;
const middleware = (req, res, next) => {
  const p = req.originalUrl.split('?')[0];
  const track = (req.method === 'DELETE' || (req.method === 'POST' && /\/bulk-delete$/.test(p))) && !/\/api\/admin\/(tools|trash)\b/.test(p);
  if (!track) return next();
  const ctx = { batch: crypto.randomBytes(10).toString('hex'), seq: 0, seen: new Set(), files: [], req };
  res.on('finish', () => finish(ctx).catch(() => {}));
  return als.run(ctx, next);
};

/* ------------------------------------------------------------------ model graph */
let topo = null;
/** parents before children, from the belongsTo links that have a real foreign key */
function order() {
  if (topo) return topo;
  const models = M().sequelize.models; const deps = {};
  for (const [n, m] of Object.entries(models)) deps[n] = new Set(Object.values(m.associations || {}).filter((a) => a.associationType === 'BelongsTo' && a.options.constraints !== false && a.target.name !== n).map((a) => a.target.name));
  const out = []; const left = new Set(Object.keys(models));
  while (left.size) {
    const ready = [...left].filter((n) => [...deps[n]].every((d) => !left.has(d) || d === n));
    const pick = ready.length ? ready : [...left]; // a cycle: take what is left
    for (const n of pick) { out.push(n); left.delete(n); }
  }
  topo = Object.fromEntries(out.map((n, i) => [n, i]));
  return topo;
}
/** children the database removes together with a row (ON DELETE CASCADE) */
const cascadeOf = (Model) => Object.values(Model.associations || {})
  .filter((a) => ['HasMany', 'HasOne'].includes(a.associationType) && String(a.options.onDelete || '').toUpperCase() === 'CASCADE' && !SKIP.has(a.target.name))
  .map((a) => ({ Model: a.target, fk: a.foreignKey }));

/* ------------------------------------------------------------------ capture */
const replacer = function (k, v) { const raw = this[k]; if (raw instanceof Date) return { __d: raw.toISOString() }; if (Buffer.isBuffer(raw)) return { __b: raw.toString('base64') }; return v; };
const reviver = (k, v) => (v && typeof v === 'object' && v.__d ? new Date(v.__d) : v && typeof v === 'object' && v.__b ? Buffer.from(v.__b, 'base64') : v);

async function put(ctx, Model, rows, transaction, depth = 0) {
  if (!rows.length || SKIP.has(Model.name)) return;
  const fresh = [];
  for (const r of rows) { const k = `${Model.name}:${r[Model.primaryKeyAttribute || 'id']}`; if (!ctx.seen.has(k)) { ctx.seen.add(k); fresh.push(r); } }
  if (!fresh.length) return;
  const by = ctx.req?.user;
  await M().TrashItem.bulkCreate(fresh.map((r) => ({
    batch: ctx.batch, entity: Model.name, table_name: Model.getTableName().toString(), row_id: String(r[Model.primaryKeyAttribute || 'id']), label: labelOf(Model.name, r).slice(0, 250), seq: ctx.seq++,
    data: JSON.stringify(r, replacer), deleted_by: by?.id || null, deleted_by_name: by ? `${by.first_name} ${by.last_name || ''}`.trim() : null,
  })), { transaction, hooks: false });
  if (depth < 3) {
    const pk = Model.primaryKeyAttribute || 'id';
    for (const c of cascadeOf(Model)) {
      const kids = await c.Model.unscoped().findAll({ where: { [c.fk]: fresh.map((r) => r[pk]) }, raw: true, limit: MAX_ROWS, transaction });
      await put(ctx, c.Model, kids, transaction, depth + 1);
    }
    if (Model.name === 'plan') { // the many-to-many with templates
      const rows2 = await M().sequelize.query('SELECT * FROM plan_templates WHERE plan_id IN (:ids)', { replacements: { ids: fresh.map((r) => r.id) }, type: 'SELECT', transaction });
      if (rows2.length) await M().TrashItem.bulkCreate(rows2.map((r) => ({ batch: ctx.batch, entity: '_plan_templates', table_name: 'plan_templates', row_id: `${r.plan_id}-${r.template_id}`, label: 'Plan templates', seq: ctx.seq++, data: JSON.stringify(r, replacer), deleted_by: by?.id || null, deleted_by_name: by ? `${by.first_name} ${by.last_name || ''}`.trim() : null })), { transaction, hooks: false });
    }
  }
}

/** attach to every model: rows destroyed while an admin delete request runs are kept */
function attach(models) {
  for (const Model of Object.values(models)) {
    if (SKIP.has(Model.name)) continue;
    Model.addHook('beforeBulkDestroy', async (options) => {
      const ctx = als.getStore(); if (!ctx?.batch || options.force === 'noTrash') return;
      try { const rows = await Model.unscoped().findAll({ where: options.where, raw: true, limit: MAX_ROWS, transaction: options.transaction }); await put(ctx, Model, rows, options.transaction); } catch (e) { console.error('[trash]', Model.name, e.message); }
    });
    Model.addHook('beforeDestroy', async (instance, options) => {
      const ctx = als.getStore(); if (!ctx?.batch) return;
      try {
        const pk = Model.primaryKeyAttribute || 'id';
        const row = await Model.unscoped().findOne({ where: { [pk]: instance.get(pk) }, raw: true, transaction: options.transaction });
        if (row) await put(ctx, Model, [row], options.transaction);
      } catch (e) { console.error('[trash]', Model.name, e.message); }
    });
  }
}
/** a file of a deleted row stays until the entry is purged (called by removeFile) */
function keepFile(url) { const ctx = als.getStore(); if (!ctx?.batch) return false; ctx.files.push(url); return true; }
/** write down the files kept by this request; called when the response is done */
async function finish(ctx) {
  if (!ctx?.batch || !ctx.files.length) return;
  const head = await M().TrashItem.findOne({ where: { batch: ctx.batch }, order: [['seq', 'ASC']] });
  if (head) await head.update({ files: JSON.stringify([...new Set(ctx.files)]) });
}

/* ------------------------------------------------------------------ a custom entry: an organisation that was dissolved */
async function recordDissolved(owner, req) {
  const X = M(); const o = await X.Organisation.findOne({ where: { owner_id: owner.id }, raw: true });
  const pick = (u) => ({ id: u.id, organisation_id: u.organisation_id, company_role: u.company_role, permissions: u.permissions, org_status: u.org_status, locked_fields: u.locked_fields, org_group: u.org_group, org_suspended: u.org_suspended, is_organisation: u.is_organisation });
  const users = (await X.User.unscoped().findAll({ where: { [Op.or]: [{ id: owner.id }, { organisation_id: owner.id }] }, raw: true })).map(pick);
  const vcards = (await X.Vcard.findAll({ where: { organisation_id: owner.id }, attributes: ['id'], raw: true })).map((v) => v.id);
  const links = (await X.ShortLink.findAll({ where: { organisation_id: owner.id }, attributes: ['id'], raw: true })).map((l) => l.id);
  const by = req.user;
  await X.TrashItem.create({ batch: crypto.randomBytes(10).toString('hex'), entity: '_org_dissolve', table_name: '-', row_id: String(owner.id), label: `${o?.name || owner.first_name} (${users.length - 1} users)`, seq: 0,
    data: JSON.stringify({ org: o, users, vcards, links }, replacer), deleted_by: by?.id || null, deleted_by_name: by ? `${by.first_name} ${by.last_name || ''}`.trim() : null });
}

/* ------------------------------------------------------------------ list, restore, purge */
async function list({ q, type } = {}) {
  const X = M();
  const rows = await X.TrashItem.findAll({ attributes: ['id', 'batch', 'entity', 'label', 'seq', 'deleted_by_name', 'created_at'], order: [['id', 'DESC']], limit: 6000, raw: true });
  const groups = new Map();
  for (const r of rows) { if (!groups.has(r.batch)) groups.set(r.batch, []); groups.get(r.batch).push(r); }
  const out = [];
  for (const [batch, items] of groups) {
    const rank = (e) => { const i = PRIORITY.indexOf(e); return i < 0 ? 99 : i; };
    const head = [...items].sort((a, b) => rank(a.entity) - rank(b.entity) || a.seq - b.seq)[0];
    const heads = items.filter((i) => i.entity === head.entity);
    const counts = {}; for (const i of items) if (i.id !== head.id && !i.entity.startsWith('_plan')) counts[typeLabel(i.entity)] = (counts[typeLabel(i.entity)] || 0) + 1;
    out.push({ batch, entity: head.entity, type: typeLabel(head.entity), label: heads.length > 1 ? `${head.label} and ${heads.length - 1} more` : head.label, related: counts, items: items.length, deleted_by: head.deleted_by_name, deleted_at: head.created_at, expires_at: dayjs(head.created_at).add(KEEP_DAYS, 'day').toDate() });
  }
  const s = String(q || '').toLowerCase().trim();
  return out.filter((g) => (!type || g.entity === type) && (!s || `${g.label} ${g.type}`.toLowerCase().includes(s))).sort((a, b) => new Date(b.deleted_at) - new Date(a.deleted_at));
}

async function restore(batch, actor) {
  const X = M(); const qi = X.sequelize.getQueryInterface();
  const items = await X.TrashItem.findAll({ where: { batch }, order: [['seq', 'ASC']] });
  if (!items.length) return null;
  const rank = order();
  const done = await X.sequelize.transaction(async (transaction) => {
    if (items[0].entity === '_org_dissolve') return restoreDissolved(items[0], transaction);
    const groups = new Map();
    for (const it of items) { if (!groups.has(it.entity)) groups.set(it.entity, []); groups.get(it.entity).push(JSON.parse(it.data, reviver)); }
    const tables = new Map(items.map((i) => [i.entity, i.table_name]));
    const names = [...groups.keys()].sort((a, b) => (rank[a] ?? 1e6) - (rank[b] ?? 1e6));
    let n = 0;
    for (const name of names) {
      const rows = groups.get(name); const table = tables.get(name);
      const Model = X.sequelize.models[name]; const pk = Model?.primaryKeyAttribute || 'id';
      if (Model) { const have = await Model.unscoped().count({ where: { [pk]: rows.map((r) => r[pk]) }, transaction }); if (have) { const e = new Error(`${typeLabel(name)} already exists again, so this cannot be restored`); e.status = 409; throw e; } }
      await qi.bulkInsert(table, rows, { transaction }); n += rows.length;
    }
    return n;
  }).catch((e) => { if (e.status) throw e; const err = new Error(/duplicate|unique|constraint/i.test(e.message) ? 'Something with the same e-mail, link or number exists again, so this cannot be restored. Remove or rename that one first.' : `Could not restore: ${e.original?.sqlMessage || e.message}`); err.status = 409; throw err; });
  await X.TrashItem.destroy({ where: { batch } });
  return { restored: done };
}
async function restoreDissolved(item, transaction) {
  const X = M(); const d = JSON.parse(item.data, reviver);
  if (d.org) { if (await X.Organisation.count({ where: { owner_id: d.org.owner_id }, transaction })) { const e = new Error('This user is an organisation again'); e.status = 409; throw e; } await X.sequelize.getQueryInterface().bulkInsert('organisations', [d.org], { transaction }); }
  for (const u of d.users) { const { id, ...flags } = u; await X.sequelize.query('UPDATE users SET organisation_id = :o, company_role = :cr, permissions = :p, org_status = :os, locked_fields = :lf, org_group = :og, org_suspended = :osu, is_organisation = :io WHERE id = :id', { replacements: { o: flags.organisation_id ?? null, cr: flags.company_role ?? null, p: flags.permissions ?? null, os: flags.org_status ?? 'active', lf: flags.locked_fields ?? null, og: flags.org_group ?? null, osu: flags.org_suspended ? 1 : 0, io: flags.is_organisation ? 1 : 0, id }, transaction }); }
  if (d.vcards.length) await X.Vcard.update({ organisation_id: d.org.owner_id }, { where: { id: d.vcards }, transaction, hooks: false });
  if (d.links.length) await X.ShortLink.update({ organisation_id: d.org.owner_id }, { where: { id: d.links }, transaction, hooks: false });
  return d.users.length;
}

/** forget an entry for good; its kept files are removed now */
async function purge(batch) {
  const X = M(); const { removeFile } = require('../middleware/upload');
  const head = await X.TrashItem.findOne({ where: { batch, files: { [Op.ne]: null } } });
  if (head) { let files = []; try { files = JSON.parse(head.files); } catch { /* none */ } for (const f of files) removeFile(f, true); }
  return X.TrashItem.destroy({ where: { batch } });
}
async function purgeOld() {
  const X = M();
  const old = await X.TrashItem.findAll({ where: { created_at: { [Op.lt]: dayjs().subtract(KEEP_DAYS, 'day').toDate() } }, attributes: ['batch'], group: ['batch'], raw: true });
  for (const b of old) await purge(b.batch);
  return old.length;
}

module.exports = { middleware, attach, keepFile, finish, active, recordDissolved, list, restore, purge, purgeOld, typeLabel, KEEP_DAYS };
