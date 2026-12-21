/*
 * Safe database upgrade: creates tables that do not exist yet, adds missing columns and applies the known column changes.
 * Never drops a table, a column or a row. Used by `npm run db:update` and by the "Upgrade database" button in Settings.
 */
const { sequelize } = require('../models');

// columns whose definition changed after the first release (applied idempotently)
const CHANGES = [
  ['transactions', 'purpose'],
  ['vcard_galleries', 'image'],
  ['users', 'role'],
  ['nfc_orders', 'order_status'],
];

async function safeSync(log = () => {}) {
  const qi = sequelize.getQueryInterface();
  const added = [];
  // columns first: sync() also creates the model's indexes on existing tables, and an index on a column that is not there yet fails
  const addMissing = async () => {
    for (const model of Object.values(sequelize.models)) {
      const table = model.getTableName();
      const name = typeof table === 'string' ? table : table.tableName;
      let existing;
      try { existing = await qi.describeTable(name); } catch { continue; } // the table does not exist yet: sync() creates it whole
      for (const [attr, def] of Object.entries(model.rawAttributes)) {
        const field = def.field || attr;
        if (existing[field]) continue;
        const { type, allowNull, defaultValue } = def;
        await qi.addColumn(name, field, { type, allowNull: allowNull !== false, defaultValue });
        added.push(`${name}.${field}`); log(`+ ${name}.${field}`);
      }
    }
  };
  await addMissing();
  await sequelize.sync(); // creates tables (and indexes) that don't exist yet
  await addMissing();
  for (const [table, field] of CHANGES) {
    const model = Object.values(sequelize.models).find((m) => { const t = m.getTableName(); return (typeof t === 'string' ? t : t.tableName) === table; });
    const attr = Object.values(model.rawAttributes).find((a) => (a.field || a.fieldName) === field);
    if (sequelize.getDialect() === 'sqlite') continue; // sqlite cannot alter column types; dev databases are re-created instead
    await qi.changeColumn(table, field, { type: attr.type, allowNull: attr.allowNull !== false, defaultValue: attr.defaultValue });
  }
  if (await dropOldStampUnique(log)) added.push('stamp_programs: one-campaign limit removed');
  const tpl = await syncTemplates(log);
  if (tpl) added.push(`${tpl} new template(s)`);
  const retired = await retireTemplates(log);
  if (retired) added.push(`${retired} template(s) removed`);
  const moved = await alignSubscriptionKinds();
  if (moved) added.push(`${moved} subscription(s) moved to their plan's slot`);
  if (await splitPermissions()) added.push('staff permissions: templates, products, subscriptions and transactions separated');
  if (await contactFeature()) added.push('card plans: Contact details switched on');
  if (await splitCardFeatures()) added.push('card plans: contact details and card options split into separate features');
  if (await moreModulePermissions()) added.push('staff roles: Organisations and Customers became their own permissions');
  if (await loyaltyWifiFeature()) added.push('loyalty plans: Wi-Fi switched on');
  if (await cardTabFeatures()) added.push('card plans: Business hours, QR code, Terms & Media switched on');
  if (await menuFeature()) added.push('card plans: Menu / catalogue switched on');
  if (await loyaltyBasics()) added.push('loyalty plans: analytics and social links switched on');
  return added;
}

/** staff roles made before had one switch for Profiles+templates, Orders+products, Plans+subscriptions and Payments+transactions: they keep both halves, once */
async function splitPermissions() {
  const settings = require('./settings');
  if ((await settings.get('perms_split_done')) === '1') return 0;
  const { User } = require('../models');
  const PAIRS = [['vcards', 'templates'], ['orders', 'products'], ['plans', 'subscriptions'], ['payments', 'transactions']];
  let n = 0;
  for (const u of await User.findAll({ where: { role: ['manager', 'supervisor'] } })) {
    if (!Array.isArray(u.permissions)) continue;
    const next = new Set(u.permissions);
    for (const [from, to] of PAIRS) for (const act of ['view', 'manage']) if (next.has(`${from}.${act}`)) next.add(`${to}.${act}`);
    if (next.size !== u.permissions.length) { await u.update({ permissions: [...next] }); n += 1; }
  }
  await settings.set({ perms_split_done: '1' });
  return n;
}

/** Organisations (was under Users) and Customers (was under Orders) became their own permissions: roles that had the old one keep access, once */
async function moreModulePermissions() {
  const settings = require('./settings');
  if ((await settings.get('perms_more_done')) === '1') return 0;
  const { User, StaffRole } = require('../models');
  const PAIRS = [['users', 'organisations'], ['orders', 'customers']];
  const ACTS = ['view', 'add', 'edit', 'delete', 'manage'];
  let n = 0;
  const widen = (list) => { const next = new Set(list); for (const [from, to] of PAIRS) for (const a of ACTS) if (next.has(`${from}.${a}`)) next.add(`${to}.${a}`); return next; };
  for (const row of [...(await User.findAll({ where: { role: ['manager', 'supervisor'] } })), ...(await StaffRole.findAll())]) {
    if (!Array.isArray(row.permissions)) continue;
    const next = widen(row.permissions);
    if (next.size !== row.permissions.length) { await row.update({ permissions: [...next] }); n += 1; }
  }
  await settings.set({ perms_more_done: '1' });
  return n;
}

/** contact details became their own plan feature: existing card plans keep them, once (later choices are kept) */
async function contactFeature() {
  const settings = require('./settings');
  if ((await settings.get('contact_feature_done')) === '1') return 0;
  const { Plan } = require('../models');
  let n = 0;
  for (const plan of await Plan.findAll({ where: { kind: 'cards' } })) { await plan.update({ features: { ...(plan.features || {}), contact_details: true } }); n += 1; }
  await settings.set({ contact_feature_done: '1' });
  return n;
}

/**
 * Business hours, QR code, Terms & privacy and Media & embeds became plan features (so a plan like "Wi-Fi only" can leave them out).
 * Existing card plans that look like normal business plans keep them, once; a plan with only a few features (a Wi-Fi-only plan) does not.
 */
async function cardTabFeatures() {
  const settings = require('./settings');
  if ((await settings.get('card_tabs_done')) === '1') return 0;
  const { Plan } = require('../models');
  const BUSINESS = ['social_links', 'custom_links', 'products_services', 'gallery', 'testimonials', 'enquiry_form', 'products', 'appointments', 'blog', 'seo', 'custom_pages'];
  let n = 0;
  for (const plan of await Plan.findAll({ where: { kind: 'cards' } })) {
    const f = plan.features || {};
    if (!BUSINESS.some((k) => f[k])) continue;
    await plan.update({ features: { ...f, business_hours: f.business_hours ?? true, qr_code: f.qr_code ?? true, terms_privacy: f.terms_privacy ?? true, media_embeds: f.media_embeds ?? true } }); n += 1;
  }
  await settings.set({ card_tabs_done: '1' });
  return n;
}

/**
 * Contact details split into phone / e-mail / location / website, and the cover video, sticky bar, lead capture and enquiry attachments became
 * their own plan features. Existing business plans keep all of them, once; a plan with only a few features (a Wi-Fi-only plan) does not.
 */
async function splitCardFeatures() {
  const settings = require('./settings');
  if ((await settings.get('card_split_done')) === '1') return 0;
  const { Plan } = require('../models');
  const BUSINESS = ['social_links', 'custom_links', 'products_services', 'gallery', 'testimonials', 'enquiry_form', 'products', 'appointments', 'blog', 'seo', 'custom_pages'];
  let n = 0;
  for (const plan of await Plan.findAll({ where: { kind: 'cards' } })) {
    const f = { ...(plan.features || {}) };
    const next = { ...f };
    delete next.media_embeds;
    if (BUSINESS.some((k) => f[k])) for (const k of ['cover_video', 'sticky_bar', 'lead_capture', 'enquiry_attachments']) if (next[k] === undefined) next[k] = true;
    for (const k of ['contact_phone', 'contact_email', 'contact_location', 'contact_website']) if (next[k] === undefined) next[k] = !!f.contact_details; // f is read through the getter, so legacy plans are already expanded
    if (JSON.stringify(next) !== JSON.stringify(f)) { await plan.update({ features: next }); n += 1; }
  }
  await settings.set({ card_split_done: '1' });
  return n;
}

/** Wi-Fi became a loyalty plan feature: existing loyalty plans keep the Wi-Fi button their owners already use, once (later choices are kept) */
async function loyaltyWifiFeature() {
  const settings = require('./settings');
  if ((await settings.get('loyalty_wifi_done')) === '1') return 0;
  const { Plan } = require('../models');
  let n = 0;
  for (const plan of await Plan.findAll({ where: { kind: 'loyalty' } })) { await plan.update({ features: { ...(plan.features || {}), wifi: true } }); n += 1; }
  await settings.set({ loyalty_wifi_done: '1' });
  return n;
}

/** the menu / catalogue became a plan feature: existing card plans keep it, once (later choices are kept) */
async function menuFeature() {
  const settings = require('./settings');
  if ((await settings.get('menu_feature_done')) === '1') return 0;
  const { Plan } = require('../models');
  let n = 0;
  for (const plan of await Plan.findAll({ where: { kind: 'cards' } })) { await plan.update({ features: { ...(plan.features || {}), menu: true } }); n += 1; }
  await settings.set({ menu_feature_done: '1' });
  return n;
}

/** loyalty plans gained analytics and social links as options: plans made before get them on, once (later choices are kept) */
async function loyaltyBasics() {
  const settings = require('./settings');
  if ((await settings.get('loyalty_basics_done')) === '1') return 0;
  const { Plan } = require('../models');
  let n = 0;
  for (const plan of await Plan.findAll({ where: { kind: 'loyalty' } })) {
    await plan.update({ features: { ...(plan.features || {}), analytics: true, social_links: true } }); n += 1;
  }
  await settings.set({ loyalty_basics_done: '1' });
  return n;
}

/** stamp_programs.user_id used to be unique (one programme per account); campaigns need several. Drops only that old index, once. */
async function dropOldStampUnique(log = () => {}) {
  if (sequelize.getDialect() !== 'mysql') return false;
  const [rows] = await sequelize.query("SHOW INDEX FROM `stamp_programs` WHERE Column_name = 'user_id' AND Non_unique = 0");
  let dropped = false;
  for (const r of rows) {
    if (r.Key_name === 'PRIMARY') continue;
    const [cols] = await sequelize.query(`SHOW INDEX FROM \`stamp_programs\` WHERE Key_name = '${String(r.Key_name).replace(/[^\w$-]/g, '')}'`);
    if (cols.length !== 1) continue; // a composite index is not the old one-per-account rule
    // the foreign key on user_id leans on this index: a plain index must exist before the unique one can go
    await sequelize.query('CREATE INDEX `stamp_programs_user_id` ON `stamp_programs` (`user_id`)').catch((e) => { if (!/Duplicate key name/i.test(String(e.original?.message || e.message))) throw e; });
    await sequelize.query(`ALTER TABLE \`stamp_programs\` DROP INDEX \`${String(r.Key_name).replace(/[^\w$-]/g, '')}\``);
    log('- stamp_programs: unique user_id removed'); dropped = true;
  }
  return dropped;
}

/** Every template of the catalogue gets its database row (the one cards, plans and the picker use). Existing rows are left alone. Returns how many were added. */
async function syncTemplates(log = () => {}) {
  const { Template } = require('../models');
  const { TEMPLATES, RETIRED } = require('../views/templates/catalog');
  const fresh = [];
  for (const t of TEMPLATES.filter((x) => !RETIRED.includes(x.slug))) {
    const [row, made] = await Template.findOrCreate({ where: { slug: t.slug }, defaults: { name: t.name, profession: t.profession, defaults: t.defaults }, paranoid: false });
    let created = made;
    if (!made && row.deactivated_at) { await row.restore(); created = true; } // a catalogue design someone deactivated comes back with the upgrade
    if (!row.defaults || !Object.keys(row.defaults).length) await row.update({ defaults: t.defaults });
    if (created) { fresh.push(row); log(`+ template ${t.slug} ${t.name}`); }
  }
  // two templates sharing one name (an older catalogue name) are told apart again by taking the catalogue name
  const rows = await Template.findAll({ attributes: ['id', 'slug', 'name'] });
  const count = {}; rows.forEach((r) => { count[r.name] = (count[r.name] || 0) + 1; });
  for (const r of rows) {
    const cat = TEMPLATES.find((t) => t.slug === r.slug);
    if (cat && count[r.name] > 1 && cat.name !== r.name) { await r.update({ name: cat.name }); log(`~ template ${r.slug} renamed to ${cat.name}`); }
  }
  // new signature designs are offered on every plan that already includes the premium designs (vcard93 marks those)
  const sig = fresh.filter((r) => /^Signature:/.test(r.profession || ''));
  if (sig.length) {
    const marker = await Template.findOne({ where: { slug: 'vcard93' } });
    for (const plan of marker ? await marker.getPlans() : []) await plan.addTemplates(sig);
  }
  return fresh.length;
}

/** designs taken out of the offer: removed when no profile or link uses them, otherwise only switched off so nobody can pick them */
async function retireTemplates(log = () => {}) {
  const { Template, Vcard, ShortLink } = require('../models');
  const { RETIRED } = require('../views/templates/catalog');
  let gone = 0;
  for (const row of await Template.findAll({ where: { slug: RETIRED } })) {
    const used = (await Vcard.count({ where: { template_id: row.id } })) + (await ShortLink.count({ where: { template_id: row.id } }));
    if (used) { if (row.status) { await row.update({ status: false }); log(`~ template ${row.slug} switched off (still used by ${used})`); } continue; }
    await row.setPlans([]); await row.destroy(); gone += 1; log(`- template ${row.slug} ${row.name} removed`);
  }
  return gone;
}

/** a subscription keeps a copy of its plan's kind; when a plan was switched to Loyalty, subscriptions made earlier still sit in the card-plan slot */
async function alignSubscriptionKinds() {
  const { Subscription, Plan } = require('../models');
  let n = 0;
  for (const kind of ['loyalty', 'cards']) {
    const ids = (await Plan.findAll({ where: { kind }, attributes: ['id'] })).map((p) => p.id);
    if (!ids.length) continue;
    const { Op } = require('sequelize');
    const [c] = await Subscription.update({ kind }, { where: { plan_id: ids, kind: { [Op.ne]: kind } } });
    n += c || 0;
  }
  return n;
}

module.exports = { safeSync, syncTemplates, retireTemplates, alignSubscriptionKinds };
