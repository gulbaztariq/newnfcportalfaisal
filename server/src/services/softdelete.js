/*
 * Nothing is deleted from the database. "Delete" deactivates: the row keeps its data and gets a `deactivated_at` time
 * (Sequelize "paranoid" mode, the column is created by Settings > General > Upgrade database).
 *  - Every normal query skips deactivated rows, so the rest of the app behaves as if they were gone.
 *  - Children that depend on a row (cascade links in the model graph) are deactivated with it and come back with it.
 *  - Admin lists accept ?deactivated=1: the first paginated query of the request then returns the deactivated rows only,
 *    and the answer names the entity (`entity`) so the screen can call POST /admin/reactivate/:entity.
 *  - The "wipe test data" tools (/admin/tools) still remove rows for good.
 * Models that hold noise (logs, codes, analytics, settings) are not paranoid: see KEEP_HARD.
 */
const { AsyncLocalStorage } = require('async_hooks');
const { Op } = require('sequelize');

const als = new AsyncLocalStorage();

/** tables that are real deletes: noise, codes, logs, analytics, key-value settings, join tables */
const KEEP_HARD = new Set(['trash_item', 'organisation_event', 'link_otp', 'short_link_click', 'vcard_view', 'vcard_event', 'message_log', 'announcement_read', 'activity_log', 'webhook_delivery',
  'sent_email', 'stock_movement', 'product_stock_log', 'stamp_event', 'stamp_otp', 'contact_tag_message', 'whatsapp_message', 'setting', 'user_setting', 'plan_templates', 'wa_lease', 'login_otp', 'session',
  'organisation']); // an organisation is dissolved for good: its people become individual users (the user accounts are only deactivated)

/** call on the Sequelize instance before any model is defined */
function patchDefine(sequelize) {
  const original = sequelize.define.bind(sequelize);
  sequelize.define = (name, attrs, options = {}) => {
    const soft = !KEEP_HARD.has(name) && options.timestamps !== false && options.paranoid === undefined;
    return original(name, attrs, soft ? { ...options, paranoid: true, deletedAt: 'deactivated_at' } : options);
  };
}

const pkOf = (Model) => Model.primaryKeyAttribute || 'id';
/** children of a row: those the database used to remove with it (CASCADE); when bringing back, every child deactivated at the same moment (routes delete some explicitly) */
const cascadeOf = (Model, restore) => Object.values(Model.associations || {})
  .filter((a) => ['HasMany', 'HasOne'].includes(a.associationType) && (restore || String(a.options.onDelete || '').toUpperCase() === 'CASCADE') && a.target.options.paranoid && a.target !== Model)
  .map((a) => ({ Child: a.target, fk: a.foreignKey }));

/** deactivate (or bring back) the children of the given rows, and theirs in turn */
async function cascade(Model, ids, ts, transaction, restore) {
  for (const { Child, fk } of cascadeOf(Model, restore)) {
    const where = restore
      ? { [fk]: ids, deactivated_at: { [Op.between]: [new Date(ts.getTime() - 3000), new Date(ts.getTime() + 3000)] } }
      : { [fk]: ids, deactivated_at: null };
    const rows = await Child.findAll({ where, paranoid: false, attributes: [pkOf(Child)], raw: true, transaction });
    if (!rows.length) continue;
    const cids = rows.map((r) => r[pkOf(Child)]);
    await Child.update({ deactivated_at: restore ? null : ts }, { where: { [pkOf(Child)]: cids }, paranoid: false, hooks: false, silent: true, transaction });
    await cascade(Child, cids, ts, transaction, restore);
  }
}

const listing = () => als.getStore()?.deact;
/** admin list with ?deactivated=1: the first paginated query of the request shows deactivated rows only */
function showDeactivated(Model, options, isCount) {
  const ctx = listing(); if (!ctx || !Model.options.paranoid) return;
  if (!ctx.model) {
    if (!isCount && !(options.limit > 1)) return; // single-row lookups (sign-in, findByPk) are never the list
    ctx.model = Model;
  }
  if (ctx.model !== Model) return;
  options.paranoid = false;
  options.where = { [Op.and]: [options.where || {}, { deactivated_at: { [Op.ne]: null } }] };
}

function attach(models) {
  for (const Model of Object.values(models)) {
    if (!Model.options.paranoid) continue;
    Model.addHook('beforeBulkDestroy', (options) => { if (als.getStore()?.hard) options.force = true; else options.individualHooks = true; });
    Model.addHook('beforeDestroy', (_row, options) => { if (als.getStore()?.hard) options.force = true; });
    Model.addHook('afterDestroy', async (row, options) => {
      if (options.force) return;
      const ts = row.getDataValue('deactivated_at') || new Date();
      await cascade(Model, [row.get(pkOf(Model))], ts, options.transaction, false);
    });
    Model.addHook('beforeRestore', (row) => { row._was = row.getDataValue('deactivated_at'); });
    Model.addHook('afterRestore', async (row, options) => {
      if (row._was) await cascade(Model, [row.get(pkOf(Model))], new Date(row._was), options.transaction, true);
    });
    Model.addHook('beforeFind', (options) => showDeactivated(Model, options, false));
    Model.addHook('beforeCount', (options) => showDeactivated(Model, options, true));
  }
}

/** admin router: GET ...?deactivated=1 lists deactivated rows; /admin/tools removes for good */
function middleware(req, res, next) {
  const p = req.originalUrl.split('?')[0];
  if (/\/api\/admin\/tools\b/.test(p)) return als.run({ hard: true }, next);
  if (req.method === 'GET' && req.query.deactivated === '1') {
    const ctx = { deact: { model: null } };
    const json = res.json.bind(res);
    res.json = (body) => json(ctx.deact.model && body && typeof body === 'object' && !Array.isArray(body) ? { ...body, entity: ctx.deact.model.name } : body);
    return als.run(ctx, next);
  }
  next();
}

/** the entity (model name) -> admin module that may bring it back */
const ENTITY_MODULE = {
  user: 'users', organisation: 'organisations', vcard: 'vcards', template: 'templates', short_link: 'shortlinks', whatsapp_store: 'stores', store_category: 'stores', store_product: 'stores', store_order: 'stores',
  nfc_card: 'products', product_category: 'products', nfc_order: 'orders', order_source: 'orders', guest_customer: 'customers', contact_tag: 'customers', invoice: 'invoices', finance_entry: 'finance',
  vendor: 'inventory', inventory_item: 'inventory', purchase: 'inventory', plan: 'plans', subscription: 'subscriptions', transaction: 'transactions', coupon_code: 'coupons', affiliate_user: 'affiliations',
  withdrawal: 'affiliations', currency: 'masters', country: 'masters', state: 'masters', city: 'masters', language: 'masters', announcement: 'announcements', feature: 'cms', about_us: 'cms',
  front_testimonial: 'cms', front_faq: 'cms', enquiry: 'cms', email_subscription: 'cms', front_blog: 'cms', staff_role: null,
};

/** bring rows back (with the children that were deactivated with them) */
async function reactivate(models, entity, ids) {
  const Model = models[entity];
  if (!Model || !Model.options.paranoid) return 0;
  const rows = await Model.findAll({ where: { [pkOf(Model)]: ids, deactivated_at: { [Op.ne]: null } }, paranoid: false });
  for (const row of rows) await row.restore();
  return rows.length;
}

module.exports = { KEEP_HARD, patchDefine, attach, middleware, reactivate, ENTITY_MODULE, als };
