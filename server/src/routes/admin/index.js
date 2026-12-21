const express = require('express');
const crypto = require('crypto');
const { Op, fn, col } = require('sequelize');
const dayjs = require('dayjs');
const sanitizeHtml = require('sanitize-html');
const M = require('../../models');
const crud = require('../../utils/crud');
const { wrap, fail, validate, pick, toBool, paginate, paged } = require('../../utils/http');
const { isAdmin, isSuperAdmin, adminPermissions } = require('../../middleware/auth');
const { makeUpload, fileUrl } = require('../../middleware/upload');
const usersRouter = require('./users');
const settings = require('../../services/settings');
const subs = require('../../services/subscription');
const mail = require('../../services/mail');
const docs = require('../../services/documents');
const extras = require('../../services/extras');
const { FEATURE_LABELS } = require('../../utils/labels');
const availability = require('../../services/availability');

const r = express.Router();
r.use(isAdmin, adminPermissions);
r.use(require('../../services/security').adminAuditLogger); // M4 / M27: every create, update, delete and status change is written to Logs

const richText = (html) => sanitizeHtml(html || '', {
  allowedTags: sanitizeHtml.defaults.allowedTags.concat(['img', 'h1', 'h2', 'span', 'u', 's']),
  allowedAttributes: { ...sanitizeHtml.defaults.allowedAttributes, '*': ['class', 'style'], img: ['src', 'alt', 'width', 'height'] },
  allowedSchemes: ['http', 'https', 'mailto', 'tel'],
});

/* =============================================================== dashboard */
r.get('/dashboard', wrap(async (req, res) => {
  const perms = require('../../services/permissions'); const may = (m) => perms.can(req.user, `${m}.view`);
  const [organisations, stores] = await Promise.all([M.User.count({ where: { is_organisation: true } }), M.WhatsappStore.count()]);
  const [activeUsers, inactiveUsers, activeVcards, inactiveVcards, income] = await Promise.all([
    M.User.count({ where: { role: 'user', is_active: true } }),
    M.User.count({ where: { role: 'user', is_active: false } }),
    availability.countLive(),
    availability.countNotLive(),
    M.Transaction.sum('amount', { where: { status: 'paid' } }),
  ]);

  const plans = await M.Plan.findAll({ attributes: ['id', 'name'] });
  const byPlan = await require('../../services/subscription').holderCounts();

  // income of the last 12 months
  const since = dayjs().subtract(11, 'month').startOf('month').toDate();
  const tx = await M.Transaction.findAll({ where: { status: 'paid', created_at: { [Op.gte]: since } }, attributes: ['amount', 'created_at'], raw: true });
  const months = Array.from({ length: 12 }, (_, i) => dayjs(since).add(i, 'month'));
  const incomeByMonth = months.map((m) => tx.filter((t) => dayjs(t.created_at).isSame(m, 'month')).reduce((s, t) => s + Number(t.amount), 0));

  const recent = {};
  for (const [key, from] of [['day', dayjs().startOf('day')], ['week', dayjs().startOf('week')], ['month', dayjs().startOf('month')]]) {
    recent[key] = await M.User.findAll({ where: { role: 'user', created_at: { [Op.gte]: from.toDate() } }, order: [['id', 'DESC']], limit: 10, attributes: ['id', 'first_name', 'last_name', 'email', 'avatar', 'created_at', 'is_active'] });
  }
  const currency = await defaultCurrency();
  // business snapshot (orders, COD, stock, invoices)
  const monthStart = dayjs().startOf('month').toDate();
  const [openOrders, todayOrders, monthOrders, codPending, unpaid, low] = await Promise.all([
    M.NfcOrder.count({ where: { order_status: ['pending', 'confirmed', 'designing', 'printing', 'ready', 'processing'] } }),
    M.NfcOrder.count({ where: { created_at: { [Op.gte]: dayjs().startOf('day').toDate() }, order_status: { [Op.notIn]: ['cancelled', 'returned'] } } }),
    M.NfcOrder.findAll({ where: { created_at: { [Op.gte]: monthStart }, order_status: { [Op.notIn]: ['cancelled', 'returned'] } }, attributes: ['amount'], raw: true }),
    M.NfcOrder.sum('amount', { where: { is_cod: true, cod_settled: false, order_status: ['shipped', 'delivered'] } }),
    M.Invoice.findAll({ where: { status: ['sent', 'partial', 'overdue'] }, attributes: ['total', 'paid_amount'], raw: true }),
    require('../../services/inventory').lowStock(),
  ]);
  const business = {
    open_orders: openOrders, today_orders: todayOrders, month_sales: monthOrders.reduce((a, o) => a + Number(o.amount), 0), month_orders: monthOrders.length,
    cod_pending: Number(codPending || 0), unpaid_invoices: unpaid.reduce((a, i) => a + Number(i.total) - Number(i.paid_amount), 0), low_stock: low,
  };
  // money and plan figures only for staff who may see them (Finance, Invoices, Plans); the rest see the operational numbers
  if (!may('finance')) { business.month_sales = null; business.month_orders = null; business.cod_pending = null; }
  if (!may('invoices')) business.unpaid_invoices = null;
  res.json({
    business,
    stats: { activeUsers, inactiveUsers, activeVcards, inactiveVcards, income: may('finance') ? Number(income || 0) : null, organisations, stores },
    plans: may('plans') ? plans.map((p) => ({ name: p.name, total: byPlan[p.id] || 0 })) : null,
    income: may('finance') ? { labels: months.map((m) => m.format('MMM YY')), data: incomeByMonth } : null,
    recent: may('users') ? recent : { day: [], week: [], month: [] }, currency,
    allowed: { finance: may('finance'), plans: may('plans'), invoices: may('invoices'), users: may('users') },
  });
}));
async function defaultCurrency() {
  const id = await settings.get('default_currency_id');
  return (id && (await M.Currency.findByPk(id))) || (await M.Currency.findOne({ where: { currency_code: 'USD' } }));
}

/* ======================================================= users and admins */
/* bring deactivated rows back (with what was deactivated together with them) */
r.post('/reactivate/:entity', wrap(async (req, res) => {
  const softdelete = require('../../services/softdelete');
  const ids = (Array.isArray(req.body.ids) ? req.body.ids : [req.body.id]).map(Number).filter(Boolean).slice(0, 500);
  if (!ids.length) fail(422, 'Choose what to reactivate');
  const n = await softdelete.reactivate(M.sequelize.models, req.params.entity, ids);
  res.json({ message: n === 1 ? 'Reactivated' : `${n} reactivated` });
}));
r.use(require('./tools')); // before the generic resources: it has its own /custom-domains/guide
r.use(require('./business'));
r.use('/trash', isSuperAdmin, require('./trash')); // Recently deleted: restore or remove for good
r.use('/whatsapp-lines', isSuperAdmin, require('./whatsapp')); // tokens: super admin only
r.use('/users', usersRouter('user'));
r.use('/admins', usersRouter('admin'));

/* ================================================================ templates */
r.get('/templates', wrap(async (_req, res) => {
  const rows = await M.Template.findAll({ order: [['id', 'ASC']] });
  const used = await M.Vcard.findAll({ attributes: ['template_id', [fn('COUNT', col('id')), 'total']], group: ['template_id'], raw: true });
  const byTpl = Object.fromEntries(used.map((u) => [u.template_id, Number(u.total)]));
  res.json({ data: rows.map((t) => ({ ...t.toJSON(), vcards_count: byTpl[t.id] || 0 })) });
}));
r.patch('/templates/:id', wrap(async (req, res) => {
  const t = await M.Template.findByPk(req.params.id);
  if (!t) fail(404, 'Not found');
  if (req.body.name !== undefined) {
    const name = String(req.body.name).trim();
    if (!name) fail(422, 'Validation failed', { name: 'Name is required' });
    if ((await M.Template.findAll({ where: { id: { [Op.ne]: t.id } }, attributes: ['name'], raw: true })).some((x) => String(x.name).toLowerCase() === name.toLowerCase())) fail(422, 'Validation failed', { name: 'Another template already has this name' });
    req.body.name = name;
  }
  await t.update(pick({ ...req.body, status: req.body.status === undefined ? undefined : toBool(req.body.status) }, ['name', 'profession', 'status']));
  res.json({ data: t, message: 'Template updated' });
}));

/* =================================================================== vcards */
/* platform-wide card analytics (dashboard permission): all cards, one user's cards (?user=id) or one card (?vcard=id) */
r.get('/dashboard/card-analytics', wrap(async (req, res) => {
  const where = {};
  const int = (x) => (/^\d+$/.test(String(x)) ? Number(x) : 0); // anything that is not a whole number matches nothing
  if (req.query.user) where.user_id = int(req.query.user);
  if (req.query.vcard && req.query.vcard !== 'all') where.id = int(req.query.vcard);
  const filtered = Object.keys(where).length > 0;
  const ids = filtered ? (await M.Vcard.findAll({ where, attributes: ['id'], raw: true })).map((c) => c.id) : null;
  const data = await require('../../services/analytics').report(ids, require('../../services/analytics').optionsFrom(req.query));
  const totals = { cards: await M.Vcard.count(), live: await M.Vcard.count({ where: { status: true } }) };
  res.json({ data, totals });
}));

r.get('/vcards', wrap(async (req, res) => {
  const p = paginate(req);
  const where = {};
  const q = (req.query.search || '').trim();
  if (q) where[Op.or] = ['name', 'url_alias', 'occupation'].map((f) => ({ [f]: { [Op.like]: `%${q}%` } }));
  if (req.query.template_id) where.template_id = req.query.template_id;
  if (req.query.status !== undefined && req.query.status !== '') where.status = toBool(req.query.status);
  const { rows, count } = await M.Vcard.findAndCountAll({
    where, order: [['id', 'DESC']], limit: p.limit, offset: p.offset,
    attributes: ['id', 'name', 'url_alias', 'occupation', 'profile_image', 'status', 'is_verified', 'views', 'created_at', 'template_id', 'user_id'],
    include: [{ model: M.User, attributes: ['id', 'first_name', 'last_name', 'email', 'is_active', 'org_status'] }, { model: M.Template, attributes: ['id', 'name'] }],
  });
  const avail = await availability.forCards(rows);
  res.json(paged(rows.map((v) => ({ ...v.toJSON(), availability: avail[v.id] })), count, p));
}));
/* a super admin or staff member creates a card and assigns it to a user: one person can own several cards under one e-mail (e.g. 5 ordered NFC cards).
   The card link is generated; the owner's plan limit is not applied because the admin is explicitly assigning it. */
r.post('/vcards', wrap(async (req, res) => {
  validate(req.body, { user_id: 'required', name: 'max:120' }, { name: 'Profile name' });
  const user = await M.User.findOne({ where: { id: req.body.user_id, role: 'user' } });
  if (!user) fail(422, 'Validation failed', { user_id: 'User not found' });
  const s = await settings.all();
  const tpl = (req.body.template_id && (await M.Template.findOne({ where: { id: req.body.template_id, status: true } })))
    || (await M.Template.findOne({ where: { slug: s.default_vcard_template || 'vcard1', status: true } })) || (await M.Template.findOne({ where: { status: true }, order: [['id', 'ASC']] }));
  if (!tpl) fail(422, 'Validation failed', { template_id: 'No template is available' });
  const fullName = `${user.first_name} ${user.last_name}`.trim();
  const name = String(req.body.name || '').trim().slice(0, 120) || fullName;
  const v = await M.Vcard.create({
    name, url_alias: await require('../../services/onboarding').freeAlias(name), template_id: tpl.id, user_id: user.id,
    first_name: user.first_name, last_name: user.last_name, email: user.email, phone: user.contact || null, region_code: user.region_code || null,
    theme: tpl.defaults || {}, sections: { contact: true, social: true, services: true, gallery: true, testimonials: true, hours: true, qr: true, enquiry: true },
  });
  await require('../../services/shortlinks').forVcard(v);
  res.status(201).json({ data: v, message: `Profile created and assigned to ${fullName}` });
}));
r.patch('/vcards/:id', wrap(async (req, res) => {
  const v = await M.Vcard.findByPk(req.params.id);
  if (!v) fail(404, 'Not found');
  const data = {};
  if (req.body.is_verified !== undefined) data.is_verified = toBool(req.body.is_verified);
  if (req.body.status !== undefined) data.status = toBool(req.body.status);
  await v.update(data);
  res.json({ message: 'Profile updated' });
}));
r.delete('/vcards/:id', wrap(async (req, res) => {
  const v = await M.Vcard.findByPk(req.params.id);
  if (!v) fail(404, 'Not found');
  await v.destroy();
  res.json({ message: 'Deleted successfully' });
}));

/* ==================================================================== plans */
const planBody = (b) => {
  const d = pick(b, ['name', 'kind', 'max_customers', 'max_campaigns', 'max_branches', 'max_staff', 'currency_id', 'price', 'frequency', 'trial_days', 'no_of_vcards', 'storage_limit', 'tax_name', 'tax_rate', 'no_of_visitors', 'no_of_organization_users', 'no_of_whatsapp_stores', 'no_of_short_links', 'custom_duration_days']);
  for (const k of ['tax_rate', 'no_of_visitors', 'no_of_organization_users', 'no_of_whatsapp_stores', 'no_of_short_links']) d[k] = Number(d[k] || 0);
  d.custom_duration_days = d.custom_duration_days ? Number(d.custom_duration_days) : null;
  d.tax_name = d.tax_name || null;
  d.status = b.status === undefined ? true : toBool(b.status);
  d.custom_select = toBool(b.custom_select);
  const LOYALTY_ONLY = ['stamp_cards', 'google_reviews', 'stamp_branding']; // these belong to loyalty plans, not business card plans
  d.features = Object.fromEntries(M.PLAN_FEATURES.map((f) => [f, !LOYALTY_ONLY.includes(f) && toBool(b.features?.[f])]));
  d.kind = d.kind === 'loyalty' ? 'loyalty' : 'cards';
  d.max_customers = Math.max(0, parseInt(d.max_customers, 10) || 0);
  { const mc = parseInt(d.max_campaigns, 10); d.max_campaigns = Number.isNaN(mc) ? 1 : Math.max(0, mc); }
  for (const k of ['max_branches', 'max_staff']) d[k] = Math.max(0, parseInt(d[k], 10) || 0);
  { // the card designs a loyalty plan allows (all of them = no restriction)
    const keys = Object.keys(require('../../services/stamps').DESIGNS);
    const picked = Array.isArray(b.stamp_designs) ? [...new Set(b.stamp_designs.filter((x) => keys.includes(x)))] : null;
    d.stamp_designs = d.kind === 'loyalty' && picked && picked.length && picked.length < keys.length ? picked : null;
  }
  if (d.kind === 'loyalty') { // a loyalty plan is stamp cards and nothing else: no profiles, templates or other features
    const LOYALTY_OPTIONS = [...LOYALTY_ONLY, 'analytics', 'social_links', 'wifi']; // what a loyalty plan can switch on; analytics and social links are shared with card plans
    d.features = Object.fromEntries(M.PLAN_FEATURES.map((f) => [f, f === 'stamp_cards' || (LOYALTY_OPTIONS.includes(f) && (b.features?.[f] === undefined || toBool(b.features[f])))])); // stamp cards are always on; the others default on
    d.no_of_vcards = 0; d.is_default = false; d.custom_select = false;
  }
  return d;
};
const planRules = { name: 'required|max:100', kind: 'in:cards,loyalty', max_customers: 'integer|minv:0', max_campaigns: 'integer|minv:0', max_branches: 'integer|minv:0', max_staff: 'integer|minv:0', currency_id: 'required', price: 'required|numeric|minv:0', frequency: 'required|in:monthly,yearly,unlimited', no_of_vcards: 'integer|minv:0', trial_days: 'integer|minv:0', storage_limit: 'numeric|minv:0' };
r.get('/plans', wrap(async (_req, res) => {
  const rows = await M.Plan.findAll({ include: [M.Currency, { model: M.Template, attributes: ['id', 'name'] }], order: [['id', 'ASC']] });
  const byPlan = await require('../../services/subscription').holderCounts();
  res.json({ data: rows.map((p) => ({ ...p.toJSON(), subscribers: byPlan[p.id] || 0 })), features: M.PLAN_FEATURES });
}));
r.get('/plans/:id', wrap(async (req, res) => {
  const p = await M.Plan.findByPk(req.params.id, { include: [M.Currency, { model: M.Template, attributes: ['id'] }] });
  if (!p) fail(404, 'Not found');
  res.json({ data: p, features: M.PLAN_FEATURES });
}));
/* a plan that gives profiles needs templates to build them from; a plan with no profiles (for example loyalty stamp cards only) does not */
const needTemplates = (b) => {
  if (b.kind === 'loyalty') { // loyalty plans: a customer limit is needed instead
    if (!(parseInt(b.max_customers, 10) >= 1)) fail(422, 'Validation failed', { max_customers: 'Enter how many customers can register (1 or more)' });
    return;
  }
  if (b.no_of_vcards === undefined || b.no_of_vcards === '') fail(422, 'Validation failed', { no_of_vcards: 'Number of profiles is required' });
  const ids = Array.isArray(b.template_ids) ? b.template_ids : [];
  if (!ids.length && Number(b.no_of_vcards) > 0) fail(422, 'Validation failed', { template_ids: 'Select at least one template' });
};
r.post('/plans', wrap(async (req, res) => {
  validate(req.body, planRules);
  needTemplates(req.body);
  const plan = await M.Plan.create(planBody(req.body));
  await plan.setTemplates(Array.isArray(req.body.template_ids) ? req.body.template_ids : []);
  res.status(201).json({ data: plan, message: 'Plan created successfully' });
}));
r.put('/plans/:id', wrap(async (req, res) => {
  const plan = await M.Plan.findByPk(req.params.id);
  if (!plan) fail(404, 'Not found');
  if (req.body.kind === undefined) req.body.kind = plan.kind; // callers that do not know about kinds keep the plan as it is
  if (req.body.max_customers === undefined) req.body.max_customers = plan.max_customers;
  if (req.body.max_campaigns === undefined) req.body.max_campaigns = plan.max_campaigns;
  for (const k of ['max_branches', 'max_staff']) if (req.body[k] === undefined) req.body[k] = plan[k];
  if (req.body.stamp_designs === undefined) req.body.stamp_designs = plan.stamp_designs;
  validate(req.body, planRules);
  if (req.body.kind !== plan.kind && await M.Subscription.count({ where: { plan_id: plan.id, status: 'active' } })) fail(422, 'Validation failed', { kind: 'This plan has active subscribers, so its type cannot be changed' });
  needTemplates(req.body);
  await plan.update(planBody(req.body));
  await plan.setTemplates(Array.isArray(req.body.template_ids) ? req.body.template_ids : []);
  res.json({ data: plan, message: 'Plan updated successfully' });
}));
r.patch('/plans/:id/default', wrap(async (req, res) => {
  const plan = await M.Plan.findByPk(req.params.id);
  if (!plan) fail(404, 'Not found');
  if (plan.kind === 'loyalty') fail(422, 'A loyalty plan cannot be the default plan for new sign-ups');
  await M.Plan.update({ is_default: false }, { where: {} });
  await plan.update({ is_default: true, status: true });
  res.json({ message: `${plan.name} is now the default plan` });
}));
r.patch('/plans/:id/status', wrap(async (req, res) => {
  const plan = await M.Plan.findByPk(req.params.id);
  if (!plan) fail(404, 'Not found');
  if (plan.is_default && !toBool(req.body.status)) fail(422, 'The default plan cannot be deactivated');
  await plan.update({ status: toBool(req.body.status) });
  res.json({ message: 'Status updated' });
}));
r.delete('/plans/:id', wrap(async (req, res) => {
  const plan = await M.Plan.findByPk(req.params.id);
  if (!plan) fail(404, 'Not found');
  if (plan.is_default) fail(422, 'The default plan cannot be deleted');
  if (await M.Subscription.count({ where: { plan_id: plan.id, status: 'active' } })) fail(422, 'This plan has active subscribers and cannot be deleted');
  await plan.destroy();
  res.json({ message: 'Deleted successfully' });
}));

/* ======================================================= subscriptions */
r.get('/subscriptions', wrap(async (req, res) => {
  const p = paginate(req);
  const where = {};
  if (req.query.status) where.status = req.query.status;
  if (req.query.plan_id) where.plan_id = req.query.plan_id;
  const q = (req.query.search || '').trim();
  const userWhere = q ? { [Op.or]: ['first_name', 'last_name', 'email'].map((f) => ({ [f]: { [Op.like]: `%${q}%` } })) } : undefined;
  const { rows, count } = await M.Subscription.findAndCountAll({
    where, order: [['id', 'DESC']], limit: p.limit, offset: p.offset,
    include: [{ model: M.User, where: userWhere, required: true, attributes: ['id', 'first_name', 'last_name', 'email', 'avatar'] }, { model: M.Plan, attributes: ['id', 'name', 'price'], include: [M.Currency] }],
  });
  res.json(paged(rows, count, p));
}));
r.put('/subscriptions/:id', wrap(async (req, res) => {
  const s = await M.Subscription.findByPk(req.params.id);
  if (!s) fail(404, 'Not found');
  validate(req.body, { ends_at: 'required|date' });
  const day = String(req.body.ends_at).slice(0, 10);
  const ends = /^\d{4}-\d{2}-\d{2}$/.test(day) ? dayjs(`${day}T12:00:00.000Z`) : null;
  if (!ends || !ends.isValid() || ends.format('YYYY-MM-DD') !== day) fail(422, 'Validation failed', { ends_at: 'Enter a valid date' });
  const today = dayjs().format('YYYY-MM-DD');
  if (day < today) fail(422, 'Validation failed', { ends_at: 'The end date cannot be in the past. To end a plan today, pick today\'s date.' });
  if (dayjs(day).diff(dayjs(today), 'year', true) > 10) fail(422, 'Validation failed', { ends_at: 'The end date cannot be more than 10 years away' });
  // noon UTC keeps the same calendar day in every time zone (end of day shifted it by one in the browser)
  await s.update({ ends_at: ends.toDate(), notes: req.body.notes ?? s.notes });
  res.json({ message: 'Subscription end date updated' });
}));

/* ==================================================== transactions / cash */
r.get('/transactions', wrap(async (req, res) => {
  const p = paginate(req);
  const where = {};
  if (req.query.type) where.type = req.query.type;
  if (req.query.status) where.status = req.query.status;
  if (req.query.purpose) where.purpose = req.query.purpose;
  const { rows, count } = await M.Transaction.findAndCountAll({
    where, order: [['id', 'DESC']], limit: p.limit, offset: p.offset,
    include: [{ model: M.User, attributes: ['id', 'first_name', 'last_name', 'email', 'avatar'] }, { model: M.Subscription, include: [{ model: M.Plan, attributes: ['id', 'name', 'currency_id'], include: [{ model: M.Currency, attributes: ['currency_icon', 'currency_code'] }] }] }],
  });
  res.json(paged(rows, count, p));
}));
// the invoice for a subscription payment, made on first view (also for pending payments, so the manual-payment paperwork exists)
r.post('/transactions/:id/invoice-link', wrap(async (req, res) => {
  const t = await M.Transaction.findByPk(req.params.id);
  if (!t) fail(404, 'Not found');
  const inv = await require('../../services/invoices').fromTransaction(t.id);
  res.json({ url: `${require('../../config').appUrl}/invoice/${inv.token}`, number: inv.number });
}));
r.patch('/transactions/:id/status', wrap(async (req, res) => {
  validate(req.body, { status: 'required|in:paid,rejected' });
  const t = await M.Transaction.findByPk(req.params.id);
  if (!t) fail(404, 'Not found');
  if (t.type !== 'manual') fail(422, 'Only manual (cash) payments can be approved or rejected');
  if (t.status !== 'pending') fail(422, 'This payment was already processed');
  await t.update({ status: req.body.status, notes: req.body.notes || t.notes });
  if (t.purpose === 'subscription') {
    const pending = await M.Subscription.findOne({ where: { transaction_id: t.id } });
    if (pending) {
      if (req.body.status === 'paid') {
        const plan = await M.Plan.findByPk(pending.plan_id);
        await M.Subscription.update({ status: 'inactive' }, { where: { user_id: t.user_id, status: 'active', kind: subs.kindOf(plan) } });
        await pending.update({ status: 'active', starts_at: new Date(), ends_at: subs.endDate(plan) });
        await subs.consumeCoupon(pending.coupon_code_meta);
      } else await pending.update({ status: 'inactive' });
    }
  } else {
    await M.NfcOrder.update({ payment_status: req.body.status }, { where: { transaction_id: t.id } });
  }
  const user = await M.User.findByPk(t.user_id);
  if (user) mail.sendTemplate('payment_status', user.email, { amount: t.amount, status: req.body.status === 'paid' ? 'approved' : 'rejected' }).catch(() => {});
  if (req.body.status === 'paid') extras.slack('payment', `Manual payment of ${t.amount} approved for ${user?.email}`);
  if (req.body.status === 'paid') {
    const inv = require('../../services/invoices');
    // an invoice already tied to this payment is marked paid whatever the setting; a new one is only made when plan invoices are automatic
    const linked = await M.Invoice.findOne({ where: { transaction_id: t.id } });
    if (linked) await inv.settleFromTransaction(linked, t.id).catch((e) => console.error('[invoice]', e.message));
    else if (t.purpose === 'subscription' && (await settings.get('invoice_auto_subscriptions')) !== '0') inv.fromTransaction(t.id).catch((e) => console.error('[invoice]', e.message));
  }
  res.json({ message: req.body.status === 'paid' ? 'Payment approved' : 'Payment rejected' });
}));

/* ============================================================ NFC cards */
// NFC products + orders live in ./business.js

/* ============================================ affiliations / withdrawals */
r.get('/affiliations', wrap(async (req, res) => {
  const p = paginate(req);
  const where = req.query.status ? { status: req.query.status } : {};
  const { rows, count } = await M.AffiliateUser.findAndCountAll({
    where, order: [['id', 'DESC']], limit: p.limit, offset: p.offset,
    include: [{ model: M.User, as: 'affiliator', attributes: ['id', 'first_name', 'last_name', 'email'] }, { model: M.User, as: 'referred', attributes: ['id', 'first_name', 'last_name', 'email'] }],
  });
  res.json(paged(rows, count, p));
}));
r.patch('/affiliations/:id', wrap(async (req, res) => {
  validate(req.body, { status: 'required|in:approved,rejected,pending' });
  const a = await M.AffiliateUser.findByPk(req.params.id);
  if (!a) fail(404, 'Not found');
  await a.update({ status: req.body.status, is_verified: req.body.status === 'approved' });
  res.json({ message: 'Affiliation updated' });
}));
r.get('/withdrawals', wrap(async (req, res) => {
  const p = paginate(req);
  const where = req.query.status ? { status: req.query.status } : {};
  const { rows, count } = await M.Withdrawal.findAndCountAll({ where, order: [['id', 'DESC']], limit: p.limit, offset: p.offset, include: [{ model: M.User, attributes: ['id', 'first_name', 'last_name', 'email'] }] });
  res.json(paged(rows, count, p));
}));
r.patch('/withdrawals/:id', wrap(async (req, res) => {
  validate(req.body, { status: 'required|in:approved,rejected' });
  const w = await M.Withdrawal.findByPk(req.params.id);
  if (!w) fail(404, 'Not found');
  if (w.status !== 'pending') fail(422, 'This withdrawal was already processed');
  if (req.body.status === 'rejected' && !req.body.rejection_note) fail(422, 'Validation failed', { rejection_note: 'Please give a reason' });
  await w.update({ status: req.body.status, rejection_note: req.body.rejection_note || null, paid_by: req.body.paid_by || null });
  res.json({ message: `Withdrawal ${req.body.status}` });
}));

/* ============================================================ masters */
r.use('/currencies', crud(M.Currency, { fields: ['currency_name', 'currency_icon', 'currency_code'], rules: { currency_name: 'required|max:100', currency_icon: 'required|max:10', currency_code: 'required|max:10' }, search: ['currency_name', 'currency_code'], order: [['currency_name', 'ASC']],
  beforeSave: (data) => {
    if (data.currency_code !== undefined) { data.currency_code = String(data.currency_code || '').trim().toUpperCase(); if (!/^[A-Z]{3}$/.test(data.currency_code)) fail(422, 'Validation failed', { currency_code: 'ISO code must be exactly 3 letters, like PKR' }); }
    return data;
  },
  canDelete: async (row) => ((await M.Plan.count({ where: { currency_id: row.id } })) ? 'This currency is used by a plan' : null) }));
r.use('/countries', crud(M.Country, { fields: ['name', 'short_code', 'phone_code'], rules: { name: 'required|max:120', short_code: 'required|max:5' }, search: ['name', 'short_code'], order: [['name', 'ASC']],
  beforeSave: (data) => {
    if (data.short_code !== undefined) { data.short_code = String(data.short_code || '').trim().toUpperCase(); if (!/^[A-Z]{2,3}$/.test(data.short_code)) fail(422, 'Validation failed', { short_code: 'Short code must be 2 or 3 letters, like PK' }); }
    if (data.phone_code !== undefined && data.phone_code !== null && data.phone_code !== '') { data.phone_code = String(data.phone_code).trim().replace(/^\+/, ''); if (!/^\d{1,4}$/.test(data.phone_code)) fail(422, 'Validation failed', { phone_code: 'Phone code must be digits only, like 92' }); }
    return data;
  } }));
r.use('/states', crud(M.State, { fields: ['name', 'country_id'], rules: { name: 'required|max:120', country_id: 'required' }, search: ['name'], filters: ['country_id'], include: [M.Country], order: [['name', 'ASC']] }));
r.use('/cities', crud(M.City, { fields: ['name', 'state_id'], rules: { name: 'required|max:120', state_id: 'required' }, search: ['name'], filters: ['state_id'], include: [{ model: M.State, include: [M.Country] }], order: [['name', 'ASC']] }));
r.use('/languages', crud(M.Language, { fields: ['name', 'iso_code', 'status'], booleans: ['status'], rules: { name: 'required|max:60', iso_code: 'required|max:10' }, search: ['name', 'iso_code'], order: [['name', 'ASC']],
  beforeSave: (data, _req, row) => {
    if (data.iso_code !== undefined) {
      data.iso_code = String(data.iso_code || '').trim().toLowerCase();
      // two-letter ISO 639-1 codes (en, ur), optionally with a region (pt-br); a code already stored is left alone
      if (!/^[a-z]{2}(-[a-z]{2,4})?$/.test(data.iso_code) && !(row && row.iso_code === data.iso_code)) fail(422, 'Validation failed', { iso_code: 'Language code must be 2 letters, like en or ur (optionally with a region, like pt-br)' });
    }
    return data;
  },
  canDelete: async (row) => (row.is_default ? 'The default language cannot be deleted' : null) }));
r.use('/coupon-codes', crud(M.CouponCode, {
  fields: ['coupon_name', 'type', 'discount', 'expire_at', 'coupon_limit', 'min_purchase', 'max_purchase', 'status'], booleans: ['status'], search: ['coupon_name'],
  labels: { coupon_name: 'Coupon code' }, rules: { coupon_name: 'required|max:60', type: 'required|in:percentage,fixed', discount: 'required|numeric|minv:0', coupon_limit: 'integer|minv:0', min_purchase: 'numeric|minv:0', max_purchase: 'numeric|minv:0' },
  beforeSave: (data, _req, row) => {
    if (data.min_purchase === '' ) data.min_purchase = null;
    if (data.max_purchase === '') data.max_purchase = null;
    if (data.min_purchase && data.max_purchase && Number(data.min_purchase) > Number(data.max_purchase)) fail(422, 'Validation failed', { max_purchase: 'Maximum purchase must be at least the minimum purchase' });
    data.coupon_name = String(data.coupon_name || row?.coupon_name).toUpperCase().replace(/\s+/g, '');
    if (data.type === 'percentage' && Number(data.discount) > 100) fail(422, 'Validation failed', { discount: 'Percentage cannot exceed 100' });
    if (data.expire_at && dayjs(data.expire_at).endOf('day').isBefore(dayjs()) && (data.status === undefined ? row?.status : data.status)) fail(422, 'Validation failed', { expire_at: 'Expiry date must be today or later. Switch the coupon off if it has ended.' });
    if (!row || Number(row.coupon_limit) !== Number(data.coupon_limit)) data.coupon_limit_left = data.coupon_limit || null;
    return data;
  },
}));

/* ============================================================ front CMS */
r.use('/features', crud(M.Feature, { fields: ['title', 'description'], files: ['image'], folder: 'cms', rules: { title: 'required|max:150', description: 'required' }, order: [['id', 'ASC']] }));
r.use('/about-us', crud(M.AboutUs, { fields: ['title', 'description'], files: ['image'], folder: 'cms', rules: { title: 'required|max:150', description: 'required' }, order: [['id', 'ASC']] }));
r.use('/front-testimonials', crud(M.FrontTestimonial, { fields: ['name', 'designation', 'description'], files: ['image'], folder: 'cms', rules: { name: 'required|max:120', description: 'required' }, search: ['name'] }));
r.use('/front-faqs', crud(M.FrontFaq, { fields: ['title', 'description'], rules: { title: 'required|max:150', description: 'required' }, labels: { title: 'Question', description: 'Answer' }, search: ['title'] }));
r.use('/enquiries', crud(M.Enquiry, { fields: [], search: ['name', 'email', 'subject'] }));
r.use('/email-subscribers', crud(M.EmailSubscription, { fields: [], search: ['email'] }));

/* ============================================================ send email */
r.get('/sent-emails', wrap(async (req, res) => {
  const p = paginate(req);
  const { rows, count } = await M.SentEmail.findAndCountAll({ order: [['id', 'DESC']], limit: p.limit, offset: p.offset, include: [{ model: M.User, as: 'sender', attributes: ['id', 'first_name', 'last_name'] }] });
  res.json(paged(rows, count, p));
}));
r.post('/send-email', wrap(async (req, res) => {
  validate(req.body, { subject: 'required|max:255', description: 'required', audience: 'required|in:all_users,subscribers,enquiries,custom' }, { description: 'Message' });
  let recipients = [];
  if (req.body.audience === 'all_users') recipients = (await M.User.findAll({ where: { role: 'user', is_active: true }, attributes: ['email'] })).map((u) => u.email);
  if (req.body.audience === 'subscribers') recipients = (await M.EmailSubscription.findAll({ attributes: ['email'] })).map((u) => u.email);
  if (req.body.audience === 'enquiries') recipients = (await M.Enquiry.findAll({ attributes: ['email'] })).map((u) => u.email);
  if (req.body.audience === 'custom') {
    const typed = String(req.body.emails || '').split(/[\s,;]+/).map((e) => e.trim().toLowerCase()).filter(Boolean);
    const bad = typed.filter((e) => !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e));
    if (bad.length) fail(422, 'Validation failed', { emails: `Not a valid e-mail address: ${bad.slice(0, 3).join(', ')}` });
    recipients = typed;
  }
  recipients = [...new Set(recipients)];
  if (!recipients.length) fail(422, 'Validation failed', { emails: 'No valid recipients found' });
  const html = richText(req.body.description);
  // send in bcc batches of 50 so recipients never see each other
  for (let i = 0; i < recipients.length; i += 50) await mail.send({ to: undefined, bcc: recipients.slice(i, i + 50), subject: req.body.subject, html });
  await M.SentEmail.create({ subject: req.body.subject, description: html, recipients, sender_id: req.user.id });
  res.json({ message: `E-mail sent to ${recipients.length} recipient(s)` });
}));

/* ============================================================== settings */
const settingsUpload = makeUpload('settings', { maxMb: 2 }).fields([{ name: 'app_logo' }, { name: 'dashboard_logo' }, { name: 'favicon' }, { name: 'home_image' }, { name: 'invoice_logo' }]);
r.get('/settings', wrap(async (_req, res) => {
  res.json({ data: await settings.adminSettings(), currencies: await M.Currency.findAll({ order: [['currency_name', 'ASC']] }) });
}));
/** number settings: every value needs a sane range, checked here and not only in the form (H7, M23) */
const NUMBER_RULES = {
  shop_min_order: { label: 'Minimum order', min: 0, max: 10000000 }, nfc_tax_rate: { label: 'Tax rate', min: 0, max: 100 }, cod_charges: { label: 'COD charges', min: 0, max: 1000000 },
  delivery_charges: { label: 'Delivery charges', min: 0, max: 1000000 }, free_delivery_over: { label: 'Free delivery over', min: 0, max: 100000000 },
  sample_markup_percent: { label: 'Sample markup', min: 0, max: 1000 }, sample_max_qty: { label: 'Sample quantity limit', min: 1, max: 1000, int: true },
  invoice_next_number: { label: 'Next invoice number', min: 1, max: 99999999, int: true }, invoice_number_padding: { label: 'Invoice number digits', min: 1, max: 10, int: true },
  invoice_due_days: { label: 'Invoice due days', min: 0, max: 365, int: true }, expiry_reminder_days: { label: 'Reminder days before expiry', min: 0, max: 365, int: true },
  expiry_reminder_every_days: { label: 'Reminder repeat days', min: 1, max: 365, int: true }, min_withdrawal_amount: { label: 'Minimum withdrawal', min: 0, max: 100000000 },
  affiliation_amount: { label: 'Affiliation amount', min: 0, max: 100000000 }, max_login_attempts: { label: 'Login attempts before lockout', min: 1, max: 100, int: true },
};
async function validateNumbers(values) {
  const errors = {};
  for (const [k, rule] of Object.entries(NUMBER_RULES)) {
    if (values[k] === undefined || values[k] === '') continue;
    const n = Number(values[k]);
    if (Number.isNaN(n)) errors[k] = `${rule.label} must be a number`;
    else if (rule.int && !Number.isInteger(n)) errors[k] = `${rule.label} must be a whole number`;
    else if (n < rule.min) errors[k] = `${rule.label} must be ${rule.min} or more`;
    else if (n > rule.max) errors[k] = `${rule.label} must be ${rule.max} or less`;
  }
  if (values.affiliation_amount !== undefined && (values.affiliation_amount_type || await settings.get('affiliation_amount_type')) === 'percent' && Number(values.affiliation_amount) > 100) errors.affiliation_amount = 'A percentage cannot be more than 100';
  if (values.wholesale_tiers !== undefined && values.wholesale_tiers !== '') {
    let tiers; try { tiers = JSON.parse(values.wholesale_tiers); } catch { tiers = null; }
    if (!Array.isArray(tiers)) errors.wholesale_tiers = 'Quantity discount tiers are not valid';
    else {
      let last = 0;
      for (const [i, t] of tiers.entries()) {
        if (!Number.isInteger(Number(t.min)) || Number(t.min) < 1) { errors.wholesale_tiers = `Tier ${i + 1}: quantity must be a whole number, 1 or more`; break; }
        if (!(Number(t.percent) >= 0 && Number(t.percent) <= 100)) { errors.wholesale_tiers = `Tier ${i + 1}: discount must be between 0 and 100`; break; }
        if (Number(t.min) <= last) { errors.wholesale_tiers = `Tier ${i + 1}: quantities must go up from one tier to the next`; break; }
        last = Number(t.min);
      }
    }
  }
  // the next invoice number can never sit at or below one that was already issued
  if (values.invoice_next_number !== undefined && values.invoice_next_number !== '' && !errors.invoice_next_number) {
    const highest = (await M.Invoice.findAll({ attributes: ['number'], raw: true })).map((i) => parseInt(String(i.number).replace(/\D/g, ''), 10) || 0).reduce((a, b) => Math.max(a, b), 0);
    if (Number(values.invoice_next_number) <= highest) errors.invoice_next_number = `Next invoice number must be higher than the last one issued (${highest})`;
  }
  if (Object.keys(errors).length) fail(422, Object.values(errors)[0], errors);
}
/** format checks for the text settings: e-mail, phone, URL, colour, ranges (report items 54-62) */
function validateFormats(values) {
  const errors = {};
  const has = (k) => values[k] !== undefined && String(values[k]).trim() !== '';
  const v = (k) => String(values[k]).trim();
  const email = (k, label) => { if (has(k) && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v(k))) errors[k] = `${label} must be a valid e-mail address`; };
  const phone = (k, label) => { if (has(k) && !/^\+?[0-9][0-9\s()-]{5,18}$/.test(v(k))) errors[k] = `${label} must be a valid phone number (digits, optional +)`; };
  const url = (k, label, { httpsOnly = false } = {}) => { if (has(k) && !new RegExp(`^${httpsOnly ? 'https' : 'https?'}://[^\\s/]+\\.[^\\s/]+`, 'i').test(v(k))) errors[k] = `${label} must be a full web address starting with ${httpsOnly ? 'https://' : 'http:// or https://'}`; };
  const range = (k, label, min, max, int) => {
    if (!has(k)) return;
    const n = Number(v(k));
    if (Number.isNaN(n)) errors[k] = `${label} must be a number`;
    else if (int && !Number.isInteger(n)) errors[k] = `${label} must be a whole number`;
    else if (n < min || n > max) errors[k] = `${label} must be between ${min} and ${max}`;
  };
  const json = (k, label) => { if (has(k)) { try { const j = JSON.parse(v(k)); if (!j || typeof j !== 'object') throw new Error(); } catch { errors[k] = `${label} must be valid JSON`; } } };
  email('email', 'Support e-mail'); email('invoice_company_email', 'Invoice e-mail'); email('mail_from_address', 'From address'); email('leopards_shipper_email', 'Shipper e-mail');
  phone('phone', 'Support phone'); phone('invoice_company_phone', 'Invoice phone'); phone('leopards_shipper_phone', 'Shipper phone'); phone('home_whatsapp_number', 'WhatsApp chat number');
  phone('twilio_sms_from', 'SMS sender number'); phone('twilio_whatsapp_from', 'WhatsApp sender number');
  if (has('default_country_code') && !/^[a-z]{2}$/i.test(v('default_country_code'))) errors.default_country_code = 'Default country must be a 2-letter country code, e.g. pk';
  if (has('phone_default_region') && !/^\+?[0-9]{1,4}$/.test(v('phone_default_region'))) errors.phone_default_region = 'Default calling code must be digits only, e.g. 92';
  if (has('banner_url') && v('banner_url') && !v('banner_url').startsWith('/') && !/^https?:\/\/[^\s/]+\.[^\s/]+/i.test(v('banner_url'))) errors.banner_url = 'Banner link must be a full web address starting with http:// or https://, or a page on this site like /register';
  url('leopards_base_url', 'Courier API address', { httpsOnly: true }); url('sms_http_url', 'SMS gateway address'); url('whatsapp_http_url', 'WhatsApp gateway address');
  range('mail_port', 'SMTP port', 1, 65535, true); range('recaptcha_min_score', 'reCAPTCHA minimum score', 0, 1); range('leopards_default_weight', 'Default parcel weight', 0, 100000);
  if (has('mail_encryption') && !['', 'none', 'tls', 'ssl', 'starttls'].includes(v('mail_encryption').toLowerCase())) errors.mail_encryption = 'Choose an encryption type from the list';
  if (has('mail_host') && !(/^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/i.test(v('mail_host')) || v('mail_host').toLowerCase() === 'localhost')) errors.mail_host = 'SMTP host must be a host name such as smtp.example.com';
  if (has('leopards_api_key') && !/^[A-Za-z0-9_.:-]{8,120}$/.test(v('leopards_api_key'))) errors.leopards_api_key = 'Courier API key must be 8 or more letters and digits, with no spaces';
  if (has('leopards_origin_city') && !/^(self|[0-9]{1,6})$/i.test(v('leopards_origin_city'))) errors.leopards_origin_city = 'Origin city ID must be a number, or "self"';
  if (has('whatsapp_phone_number_id') && !/^[0-9]{5,20}$/.test(v('whatsapp_phone_number_id'))) errors.whatsapp_phone_number_id = 'Phone number ID must be 5 to 20 digits (copy it from Meta WhatsApp Manager)';
  if (has('whatsapp_api_version') && !/^v[0-9]{1,2}\.[0-9]{1,2}$/.test(v('whatsapp_api_version'))) errors.whatsapp_api_version = 'Graph API version must look like v21.0';
  if (has('whatsapp_template_language') && !/^[a-z]{2,3}(_[A-Z]{2})?$/.test(v('whatsapp_template_language'))) errors.whatsapp_template_language = 'Template language must be a code such as en or en_US';
  if (has('notify_admin_numbers') && !v('notify_admin_numbers').split(/[\s,;]+/).filter(Boolean).every((n) => /^\+?[0-9]{6,15}$/.test(n))) errors.notify_admin_numbers = 'Admin numbers must be phone numbers with country code, separated by commas';
  for (const k of Object.keys(values)) if (/^mail_tpl_\w+_subject$/.test(k) && String(values[k]).trim() === '') errors[k] = 'The e-mail subject cannot be empty';
  if (has('site_title') && v('site_title').length > 70) errors.site_title = 'Page title: 70 characters at most (search engines cut longer titles)';
  if (has('invoice_accent') && !/^#[0-9a-f]{6}$/i.test(v('invoice_accent'))) errors.invoice_accent = 'Invoice accent colour must look like #2563eb';
  if (has('shop_currency_code') && !/^[A-Za-z]{3}$/.test(v('shop_currency_code'))) errors.shop_currency_code = 'Currency code must be 3 letters, e.g. PKR';
  json('sms_http_headers', 'SMS headers'); json('whatsapp_http_headers', 'WhatsApp headers');
  for (const k of ['sms_http_body', 'whatsapp_http_body']) if (has(k) && v(k).length > 5000) errors[k] = 'Request body is too long';
  if (Object.keys(errors).length) fail(422, Object.values(errors)[0], errors);
}
r.put('/settings', settingsUpload, wrap(async (req, res) => {
  const values = { ...req.body };
  for (const k of settings.SECRET_KEYS) if (values[k] === '********') delete values[k]; // unchanged secret
  for (const k of ['terms_conditions', 'privacy_policy', 'manual_payment_guide']) if (values[k] !== undefined) values[k] = richText(values[k]);
  for (const k of Object.keys(values)) if (/^mail_tpl_\w+_body$/.test(k)) values[k] = richText(values[k]);
  if (values.home_custom_css !== undefined) values.home_custom_css = String(values.home_custom_css).replace(/<[^>]*>/g, '').slice(0, 20000);
  await validateNumbers(values);
  validateFormats(values);
  if (values.panel_color !== undefined && values.panel_color !== '' && !/^#[0-9a-f]{6}$/i.test(values.panel_color)) fail(422, 'Validation failed', { panel_color: 'Panel colour must look like #2563eb' });
  if (values.auth_theme !== undefined && !['split', 'centered', 'minimal'].includes(values.auth_theme)) fail(422, 'Validation failed', { auth_theme: 'Choose a sign-in page design from the list' });
  if (values.front_extra_scripts !== undefined) {
    const lines = String(values.front_extra_scripts).split(/\s+/).filter(Boolean);
    if (lines.length > 10) fail(422, 'Validation failed', { front_extra_scripts: 'Extra scripts: 10 addresses at most' });
    if (lines.length !== settings.extraScripts({ front_extra_scripts: lines.join('\n') }).length) fail(422, 'Validation failed', { front_extra_scripts: 'Every line must be a full https address, e.g. https://cdn.example.com/widget.js' });
    values.front_extra_scripts = lines.join('\n');
  }
  if (values.cookie_consent_text !== undefined) values.cookie_consent_text = String(values.cookie_consent_text).replace(/<[^>]*>/g, '').slice(0, 300);
  delete values.i18n_overrides; // only through Admin > Translations
  if (values.slack_webhook_url && values.slack_webhook_url !== '********' && !/^https:\/\/hooks\.slack\.com\//.test(values.slack_webhook_url)) fail(422, 'Validation failed', { slack_webhook_url: 'Use a https://hooks.slack.com/... incoming webhook URL' });
  for (const k of ['app_logo', 'dashboard_logo', 'favicon', 'home_image', 'invoice_logo']) if (req.files?.[k]?.[0]) values[k] = fileUrl('settings', req.files[k][0]);
  if (values.google_analytics !== undefined && values.google_analytics && !/^(G|UA|GT|AW)-[A-Z0-9-]+$/i.test(values.google_analytics.trim())) {
    fail(422, 'Validation failed', { google_analytics: 'Enter the measurement ID only, e.g. G-XXXXXXX' });
  }
  await settings.set(values);
  res.json({ data: await settings.adminSettings(), message: 'Settings updated successfully' });
}));

/* ================================================ extra admin tools */
// bulk delete users / profiles
r.post('/users/bulk-delete', wrap(async (req, res) => {
  const ids = (Array.isArray(req.body.ids) ? req.body.ids : []).map(Number).filter(Boolean);
  if (!ids.length) fail(422, 'Select at least one user');
  await M.Vcard.destroy({ where: { user_id: ids } });
  // members of a deleted organisation become individual users
  await M.User.update({ organisation_id: null, company_role: null, permissions: null, org_status: 'active', locked_fields: null }, { where: { organisation_id: ids } });
  await M.Organisation.destroy({ where: { owner_id: ids } });
  const n = await M.User.destroy({ where: { id: ids, role: 'user' } });
  res.json({ message: `${n} user(s) deleted` });
}));
r.post('/vcards/bulk-delete', wrap(async (req, res) => {
  const ids = (Array.isArray(req.body.ids) ? req.body.ids : []).map(Number).filter(Boolean);
  if (!ids.length) fail(422, 'Select at least one profile');
  const n = await M.Vcard.destroy({ where: { id: ids } });
  res.json({ message: `${n} vCard(s) deleted` });
}));
r.post('/users/:id/resend-verification', wrap(async (req, res) => {
  const user = await M.User.scope('withSecrets').findOne({ where: { id: req.params.id } });
  if (!user) fail(404, 'Not found');
  if (user.email_verified_at) fail(422, 'This e-mail is already verified');
  await require('../auth').sendVerification(user);
  res.json({ message: 'Verification e-mail sent' });
}));

// clone a profile (optionally to another user)
r.post('/vcards/:id/clone', wrap(async (req, res) => {
  const v = await M.Vcard.findByPk(req.params.id);
  if (!v) fail(404, 'Not found');
  const target = req.body.user_id ? await M.User.findOne({ where: { id: req.body.user_id, role: 'user' } }) : await M.User.findByPk(v.user_id);
  if (!target) fail(422, 'Validation failed', { user_id: 'User not found' });
  const j = { ...v.get() };
  delete j.id; delete j.created_at; delete j.updated_at;
  const copy = await M.Vcard.create({ ...j, user_id: target.id, url_alias: `${v.url_alias}-${crypto.randomBytes(2).toString('hex')}`.slice(0, 80), name: `${v.name} (copy)`, views: 0, is_verified: false, custom_domain: null, custom_domain_status: null });
  for (const Model of [M.VcardService, M.VcardTestimonial, M.VcardProduct, M.VcardGallery, M.VcardBlog, M.VcardPage]) {
    for (const it of await Model.findAll({ where: { vcard_id: v.id }, raw: true })) { delete it.id; await Model.create({ ...it, vcard_id: copy.id }); }
  }
  res.status(201).json({ data: copy, message: `Profile cloned to ${target.first_name} ${target.last_name}` });
}));

// custom domain requests
r.get('/custom-domains', wrap(async (req, res) => {
  const where = { custom_domain: { [Op.ne]: null } };
  if (req.query.status) where.custom_domain_status = req.query.status;
  const rows = await M.Vcard.findAll({ where, attributes: ['id', 'name', 'url_alias', 'custom_domain', 'custom_domain_status', 'updated_at'], include: [{ model: M.User, attributes: ['id', 'first_name', 'last_name', 'email'] }], order: [['updated_at', 'DESC']] });
  res.json({ data: rows, target: require('../../config').appUrl.replace(/^https?:\/\//, '') });
}));
r.patch('/custom-domains/:id', wrap(async (req, res) => {
  validate(req.body, { status: 'required|in:approved,rejected' });
  const v = await M.Vcard.findByPk(req.params.id);
  if (!v || !v.custom_domain) fail(404, 'Not found');
  await v.update({ custom_domain_status: req.body.status });
  res.json({ message: `Domain ${req.body.status}` });
}));

// PDFs
r.get('/plans/:id/pdf', wrap(async (req, res) => {
  const plan = await M.Plan.findByPk(req.params.id, { include: [M.Currency] });
  if (!plan) fail(404, 'Not found');
  res.type('application/pdf').set('Content-Disposition', `attachment; filename="${plan.name}-plan.pdf"`).send(await docs.planPdf(plan, FEATURE_LABELS));
}));
r.get('/transactions/:id/invoice', wrap(async (req, res) => {
  const t = await M.Transaction.findByPk(req.params.id, { include: [M.User, { model: M.Subscription, include: [{ model: M.Plan, include: [M.Currency] }] }] });
  if (!t) fail(404, 'Not found');
  res.type('application/pdf').set('Content-Disposition', `attachment; filename="invoice-${t.id}.pdf"`).send(await docs.invoicePdf(require('../../utils/labels').transactionInvoice(t)));
}));
r.get('/nfc-orders/:id/invoice', wrap(async (req, res) => {
  const o = await M.NfcOrder.findByPk(req.params.id, { include: [M.NfcCard, M.Transaction] });
  if (!o) fail(404, 'Not found');
  res.type('application/pdf').set('Content-Disposition', `attachment; filename="${o.order_number}.pdf"`).send(await docs.invoicePdf(require('../../utils/labels').nfcInvoice(o)));
}));

// exports (csv / xlsx / pdf)
const EXPORTS = {
  enquiries: { model: 'Enquiry', title: 'Enquiries', cols: [['name', 'Name'], ['email', 'E-mail'], ['subject', 'Subject'], ['message', 'Message'], ['created_at', 'Date']] },
  subscribers: { model: 'EmailSubscription', title: 'Subscribers', cols: [['email', 'E-mail'], ['created_at', 'Subscribed']] },
  users: { model: 'User', title: 'Users', where: { role: 'user' }, cols: [['first_name', 'First name'], ['last_name', 'Last name'], ['email', 'E-mail'], ['contact', 'Phone'], ['is_active', 'Active'], ['created_at', 'Joined']] },
};
r.get('/export/:what', wrap(async (req, res) => {
  const e = EXPORTS[req.params.what];
  if (!e) fail(404, 'Not found');
  const rows = (await M[e.model].findAll({ where: e.where || {}, order: [['id', 'DESC']], raw: true })).map((x) => ({ ...x, created_at: dayjs(x.created_at).format('YYYY-MM-DD HH:mm') }));
  const out = await docs.exportRows(String(req.query.format || 'csv'), e.title, e.cols.map(([key, label]) => ({ key, label })), rows);
  res.type(out.type).set('Content-Disposition', `attachment; filename="${req.params.what}.${out.ext}"`).send(out.body);
}));

// front blog
r.use('/front-blogs', crud(M.FrontBlog, {
  fields: ['title', 'slug', 'excerpt', 'content', 'status'], booleans: ['status'], files: ['image'], folder: 'cms', search: ['title'],
  rules: { title: 'required|max:200', content: 'required' },
  beforeSave: async (data, _req, row) => {
    if (data.content !== undefined) data.content = richText(data.content);
    const base = String(data.slug || data.title || row?.title || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 180) || `post-${Date.now()}`;
    if (!row || (data.slug !== undefined && data.slug !== row.slug)) {
      let slug = base; let i = 1;
      while (await M.FrontBlog.findOne({ where: { slug, id: { [Op.ne]: row?.id || 0 } } })) slug = `${base}-${++i}`;
      data.slug = slug;
    }
    return data;
  },
}));

// e-mail templates
r.get('/email-templates', wrap(async (_req, res) => {
  const s = await settings.all();
  res.json({ data: Object.entries(mail.TEMPLATES).map(([key, t]) => ({ key, subject: s[`mail_tpl_${key}_subject`] || t.subject, body: s[`mail_tpl_${key}_body`] || t.body, default_subject: t.subject, default_body: t.body, placeholders: [...new Set((t.subject + t.body).match(/\{\{\s*\w+\s*\}\}/g) || [])] })) });
}));
r.post('/settings/test-mail', wrap(async (req, res) => {
  validate(req.body, { email: 'required|email' });
  try { await mail.send({ to: req.body.email, subject: 'Test e-mail', html: '<p>Your mail settings work.</p>' }); } catch (e) { fail(422, `Could not send: ${e.message}`); }
  res.json({ message: `Test e-mail sent to ${req.body.email}` });
}));
r.post('/settings/test-slack', wrap(async (_req, res) => {
  const s = await settings.all();
  if (!s.slack_webhook_url) fail(422, 'Save a webhook URL first');
  const resp = await fetch(s.slack_webhook_url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text: `*${s.app_name}* · Slack integration works :tada:` }) }).catch(() => null);
  if (!resp || !resp.ok) fail(422, 'Slack rejected the message, check the webhook URL');
  res.json({ message: 'Test message sent to Slack' });
}));

// WhatsApp stores (all users)
r.get('/whatsapp-stores', wrap(async (req, res) => {
  const p = paginate(req);
  const q = (req.query.search || '').trim();
  const where = q ? { [Op.or]: [{ name: { [Op.like]: `%${q}%` } }, { url_alias: { [Op.like]: `%${q}%` } }] } : {};
  const { rows, count } = await M.WhatsappStore.findAndCountAll({ where, order: [['id', 'DESC']], limit: p.limit, offset: p.offset, include: [{ model: M.User, attributes: ['id', 'first_name', 'last_name', 'email'] }] });
  res.json(paged(rows, count, p));
}));
r.patch('/whatsapp-stores/:id', wrap(async (req, res) => {
  const st = await M.WhatsappStore.findByPk(req.params.id);
  if (!st) fail(404, 'Not found');
  await st.update({ status: toBool(req.body.status) });
  res.json({ message: 'Store updated' });
}));
r.delete('/whatsapp-stores/:id', wrap(async (req, res) => {
  const st = await M.WhatsappStore.findByPk(req.params.id);
  if (!st) fail(404, 'Not found');
  await st.destroy();
  res.json({ message: 'Store deleted' });
}));

/* ============================================ lookups used by admin forms */
r.get('/lookups', wrap(async (_req, res) => {
  const [currencies, templates, plans] = await Promise.all([
    M.Currency.findAll({ order: [['currency_name', 'ASC']] }),
    M.Template.findAll({ attributes: ['id', 'name', 'slug', 'profession'], order: [['id', 'ASC']] }),
    M.Plan.findAll({ where: { status: true }, attributes: ['id', 'name', 'price', 'frequency', 'kind'] }),
  ]);
  res.json({ currencies, templates, plans });
}));

module.exports = r;
