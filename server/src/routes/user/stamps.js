/* User portal: stamp cards (plan feature stamp_cards): the owner's programme, customers, manual stamps and redemptions */
const express = require('express');
const dayjs = require('dayjs');
const QRCode = require('qrcode');
const { Op } = require('sequelize');
const M = require('../../models');
const { wrap, fail, validate, paginate, paged } = require('../../utils/http');
const { requireFeature, featuresOf, isLoyaltyOnly } = require('./helpers');
const stamps = require('../../services/stamps');
const { appUrl } = require('../../config');
const { makeUpload, fileUrl, removeFile } = require('../../middleware/upload');

const r = express.Router();
/* an account can run several campaigns: the one meant is named by the X-Campaign header or ?campaign=, else the oldest */
async function programOf(req) {
  const id = parseInt(req.get('x-campaign') || req.query.campaign, 10);
  if (id) { const p = await M.StampProgram.findOne({ where: { id, user_id: req.user.id } }); if (!p) fail(404, 'Campaign not found'); return p; }
  return M.StampProgram.findOne({ where: { user_id: req.user.id }, order: [['id', 'ASC']] });
}
async function mustHave(req) { const p = await programOf(req); if (!p) fail(404, 'Set up your stamp card first'); return p; }
async function customerOf(req, program) {
  const c = await M.StampCustomer.findOne({ where: { id: req.params.id, program_id: program.id } });
  if (!c) fail(404, 'Customer not found');
  return c;
}
const urls = (p) => ({ public_url: `${appUrl}/stamps/${p.slug}`, staff_url: `${appUrl}/stamps/${p.slug}/staff` });
const shape = (p) => ({ id: p.id, name: p.name, slug: p.slug, reward: p.reward, stamps_required: p.stamps_required, max_per_visit: p.max_per_visit, cooldown_minutes: p.cooldown_minutes, color: p.color, message: p.message, terms: p.terms, product: p.product || '', reward_note: p.reward_note || '', expiry_note: p.expiry_note || '', refund_note: p.refund_note || '', branches: stamps.branchesOf(p), social_links: p.social_links || {}, contact_phone: p.contact_phone || '', whatsapp: p.whatsapp || '', address: p.address || '', hours: p.hours || '', offers: p.offers || '', stamp_image: p.stamp_image || '', reward_image: p.reward_image || '', latitude: p.latitude == null ? '' : Number(p.latitude), longitude: p.longitude == null ? '' : Number(p.longitude), nearby_on: !!p.nearby_on, nearby_meters: p.nearby_meters || 300, birthday_bonus: p.birthday_bonus || 0, notify_reward: !!p.notify_reward, winback_days: p.winback_days || 0, winback_text: p.winback_text || '', status: p.status, has_pin: !!p.pin_hash, id_mode: p.id_mode || 'phone', design: stamps.designOf(p), theme: stamps.themeOf(p), ...urls(p) });
const customerRow = (p, c) => ({ id: c.id, name: c.name, phone: /^\d+$/.test(c.phone) ? c.phone : null, ident: stamps.ident(p, c), email: c.email || null, stamps: c.stamps, rewards_ready: stamps.available(p, c), rewards_redeemed: c.rewards_redeemed, total_stamps: c.total_stamps, last_stamp_at: c.last_stamp_at, created_at: c.created_at });

r.get('/stamps', wrap(async (req, res) => {
  const f = await featuresOf(req);
  const p = await programOf(req);
  const campaignLimit = await stamps.campaignLimit(req.user.id);
  if (!p) return res.json({ enabled: !!f.stamp_cards, program: null, campaigns: [], campaign_limit: campaignLimit === Infinity ? null : campaignLimit, branding: await stamps.brandingOn(req.user.id), designs: await stamps.allowedDesigns(req.user.id) });
  const campaigns = (await M.StampProgram.findAll({ where: { user_id: req.user.id }, order: [['id', 'ASC']] })).map((c) => ({ id: c.id, name: c.name, slug: c.slug, status: !!c.status }));
  const [customers, stampsTotal, redeemed, week, ready, recent] = await Promise.all([
    M.StampCustomer.count({ where: { program_id: p.id } }),
    M.StampEvent.sum('qty', { where: { program_id: p.id, type: 'stamp' } }),
    M.StampEvent.count({ where: { program_id: p.id, type: 'redeem' } }),
    M.StampCustomer.count({ where: { program_id: p.id, created_at: { [Op.gte]: dayjs().subtract(7, 'day').toDate() } } }),
    M.StampCustomer.findAll({ where: { program_id: p.id, stamps: { [Op.gte]: p.stamps_required } }, attributes: ['id'] }),
    M.StampEvent.findAll({ where: { program_id: p.id, type: { [Op.ne]: 'join' } }, order: [['id', 'DESC']], limit: 15, include: [{ model: M.StampCustomer, as: 'customer', attributes: ['name', 'phone', 'cnic_last4'] }] }),
  ]);
  res.json({
    enabled: !!f.stamp_cards, program: { ...shape(p), locked_mode: customers > 0 },
    qr: await QRCode.toDataURL(urls(p).public_url, { margin: 1, width: 360 }),
    campaigns, campaign_limit: campaignLimit === Infinity ? null : campaignLimit, branding: await stamps.brandingOn(req.user.id), designs: await stamps.allowedDesigns(req.user.id),
    can_analytics: !(await isLoyaltyOnly(req.user.id)) || !!(await featuresOf(req)).analytics, can_social: !!(await featuresOf(req)).social_links,
    branch_limit: await (async () => { const l = await stamps.branchLimit(req.user.id); return l === Infinity ? null : l; })(), staff_limit: await (async () => { const l = await stamps.staffLimit(req.user.id); return l === Infinity ? null : l; })(),
    room: await (async () => { const l = await stamps.customerLimit(req.user.id); const used = await stamps.customersOf(req.user.id); return { limit: l === Infinity ? null : l, used, full: used >= l }; })(),
    stats: { customers, stamps: Number(stampsTotal || 0), redeemed, new_this_week: week, rewards_waiting: ready.length },
    recent: recent.map((e) => ({ id: e.id, type: e.type, qty: e.qty, by: e.by, note: e.note, staff: e.staff_name, branch: e.branch, reversed: !!e.reversed, at: e.created_at, name: e.customer?.name || null, phone: e.customer ? stamps.ident(p, e.customer) : null })),
  });
}));

async function saveProgram(req, res, { create = false } = {}) {
  await requireFeature(req, 'stamp_cards', 'Stamp cards');
  const b = req.body;
  const p = create ? null : await programOf(req);
  if (!p) { // a new campaign: the plan says how many are allowed
    const limit = await stamps.campaignLimit(req.user.id);
    if (limit !== Infinity && await M.StampProgram.count({ where: { user_id: req.user.id } }) >= limit) fail(422, `Your plan allows ${limit} campaign${limit === 1 ? '' : 's'}. Upgrade your loyalty plan to run more.`);
  }
  validate(b, { name: 'required|max:120', reward: 'required|max:160', message: 'max:300', terms: 'max:500', product: 'max:160', reward_note: 'max:300', expiry_note: 'max:300', refund_note: 'max:300', address: 'max:200', hours: 'max:200', offers: 'max:500', winback_text: 'max:300' }, { name: 'Business name', reward: 'Reward', product: 'Qualifying purchase', reward_note: 'Reward details', expiry_note: 'Expiry rule', refund_note: 'Refund rule' });
  const need = parseInt(b.stamps_required, 10); const per = parseInt(b.max_per_visit, 10); const cool = parseInt(b.cooldown_minutes, 10);
  const errors = {};
  if (!(need >= 2 && need <= 30)) errors.stamps_required = 'Stamps needed must be between 2 and 30';
  if (!(per >= 1 && per <= 10)) errors.max_per_visit = 'Stamps per visit must be between 1 and 10';
  if (!(cool >= 0 && cool <= 1440)) errors.cooldown_minutes = 'Wait time must be between 0 and 1440 minutes';
  if (b.color && !/^#[0-9a-f]{6}$/i.test(b.color)) errors.color = 'Colour must look like #e11d48';
  if (b.pin !== undefined && b.pin !== '' && !stamps.validPin(b.pin)) errors.pin = 'The staff PIN must be 4 to 8 digits';
  if (!p && !stamps.validPin(b.pin)) errors.pin = 'Choose a staff PIN of 4 to 8 digits';
  const mode = b.id_mode === undefined || b.id_mode === '' ? (p?.id_mode || 'phone') : String(b.id_mode);
  const design = b.design === undefined || b.design === '' ? (p?.design || 'classic') : String(b.design);
  if (!stamps.DESIGNS[design]) errors.design = 'Choose one of the card designs';
  else if ((!p || design !== (p.design || 'classic')) && !(await stamps.allowedDesigns(req.user.id)).includes(design)) errors.design = 'This card design is not in your plan. Choose one of the designs your plan includes, or upgrade your loyalty plan.';
  if (!['phone', 'cnic'].includes(mode)) errors.id_mode = 'Choose mobile number or CNIC';
  if (p && mode !== (p.id_mode || 'phone') && await M.StampCustomer.count({ where: { program_id: p.id } })) errors.id_mode = 'The way customers are identified cannot be changed once customers have joined. Remove them first.';
  const bonus = b.birthday_bonus === undefined || b.birthday_bonus === '' ? (p?.birthday_bonus || 0) : parseInt(b.birthday_bonus, 10);
  if (!(bonus >= 0 && bonus <= 5)) errors.birthday_bonus = 'Birthday bonus must be between 0 and 5 stamps';
  const win = b.winback_days === undefined || b.winback_days === '' ? (p?.winback_days || 0) : parseInt(b.winback_days, 10);
  if (!(win === 0 || (win >= 7 && win <= 365))) errors.winback_days = 'Days without a visit must be 0 (off) or between 7 and 365';
  for (const k of ['contact_phone', 'whatsapp']) if (b[k] && !/^\+?[0-9][0-9\s()-]{5,18}$/.test(String(b[k]))) errors[k] = 'Enter a valid phone number (digits, optional +)';
  const lat = b.latitude === undefined || b.latitude === '' || b.latitude === null ? (b.latitude === undefined ? (p && p.latitude != null ? Number(p.latitude) : null) : null) : Number(b.latitude);
  const lng = b.longitude === undefined || b.longitude === '' || b.longitude === null ? (b.longitude === undefined ? (p && p.longitude != null ? Number(p.longitude) : null) : null) : Number(b.longitude);
  if (lat !== null && !(lat >= -90 && lat <= 90)) errors.latitude = 'Latitude must be between -90 and 90';
  if (lng !== null && !(lng >= -180 && lng <= 180)) errors.longitude = 'Longitude must be between -180 and 180';
  if ((lat === null) !== (lng === null)) errors.latitude = errors.latitude || 'Give both the latitude and the longitude, or neither';
  const meters = b.nearby_meters === undefined || b.nearby_meters === '' ? (p?.nearby_meters || 300) : parseInt(b.nearby_meters, 10);
  if (!(meters >= 50 && meters <= 5000)) errors.nearby_meters = 'The distance must be between 50 and 5000 metres';
  const nearbyOn = b.nearby_on === undefined ? !!p?.nearby_on : (b.nearby_on === true || b.nearby_on === 'true' || b.nearby_on === 1);
  if (nearbyOn && lat === null) errors.latitude = 'Set the shop location to turn the nearby reminder on';
  let branches;
  if (b.branches !== undefined) {
    const list = (Array.isArray(b.branches) ? b.branches : String(b.branches).split('\n')).map((x) => String(x).trim()).filter(Boolean);
    if (list.length > 10) errors.branches = 'Add at most 10 branches';
    else if (list.some((x) => x.length > 60)) errors.branches = 'A branch name can be up to 60 characters';
    else if (new Set(list.map((x) => x.toLowerCase())).size !== list.length) errors.branches = 'Branch names must be different';
    else { const cap = await stamps.branchLimit(req.user.id); if (list.length > cap) errors.branches = `Your plan allows ${cap} branch${cap === 1 ? '' : 'es'}. Upgrade your loyalty plan for more.`; else branches = list; }
  }
  let theme;
  if (b.theme !== undefined) {
    if (!(await stamps.brandingOn(req.user.id))) errors.theme = 'Custom card designs are not in your plan. Upgrade your loyalty plan to change colours, fonts and sections.';
    else { const te = {}; theme = stamps.normTheme(b.theme, te); if (Object.keys(te).length) errors.theme = Object.values(te)[0]; }
  }
  const social = b.social_links !== undefined && (await featuresOf(req)).social_links ? cleanSocials(b.social_links, errors) : null;
  if (Object.keys(errors).length) fail(422, Object.values(errors)[0], errors);
  const data = {
    id_mode: mode, design,
    name: String(b.name).trim(), reward: String(b.reward).trim(), stamps_required: need, max_per_visit: per, cooldown_minutes: cool,
    color: b.color || '#e11d48', message: b.message ? String(b.message).trim() : null, terms: b.terms ? String(b.terms).trim() : null,
  };
  for (const k of ['product', 'reward_note', 'expiry_note', 'refund_note']) if (b[k] !== undefined) data[k] = String(b[k]).trim() || null;
  for (const k of ['contact_phone', 'whatsapp', 'address', 'hours', 'offers', 'winback_text']) if (b[k] !== undefined) data[k] = String(b[k]).trim() || null;
  if (theme) data.theme = JSON.stringify(theme);
  data.birthday_bonus = bonus; data.winback_days = win;
  data.latitude = lat; data.longitude = lng; data.nearby_meters = meters; data.nearby_on = nearbyOn;
  if (b.notify_reward !== undefined) data.notify_reward = b.notify_reward === true || b.notify_reward === 'true' || b.notify_reward === 1;
  if (social) data.social_links = social;
  if (branches) data.branches = JSON.stringify(branches);
  if (b.status !== undefined) data.status = b.status === true || b.status === 'true' || b.status === 1 || b.status === '1';
  if (b.pin) data.pin_hash = stamps.hashPin(b.pin);
  if (p) {
    if (need < p.stamps_required) { // a smaller card must not strand customers: keep what they have, they simply reach it sooner
      /* balances stay as they are */
    }
    await p.update(data);
    await syncBranches(req.user.id);
    return res.json({ message: 'Stamp card saved', program: shape(p) });
  }
  const created = await M.StampProgram.create({ ...data, user_id: req.user.id, slug: await stamps.uniqueSlug(b.slug || b.name) });
  await syncBranches(req.user.id);
  res.json({ message: 'Your stamp card is ready', program: shape(created) });
}
r.put('/stamps', wrap((req, res) => saveProgram(req, res)));
r.post('/stamps/campaigns', wrap((req, res) => saveProgram(req, res, { create: true })));
r.delete('/stamps/campaigns/:id', wrap(async (req, res) => {
  const p = await M.StampProgram.findOne({ where: { id: req.params.id, user_id: req.user.id } });
  if (!p) fail(404, 'Campaign not found');
  await stamps.destroyCampaign(p);
  res.json({ message: 'Campaign deleted' });
}));

r.get('/stamps/customers', wrap(async (req, res) => {
  const p = await mustHave(req);
  const pg = paginate(req);
  const where = { program_id: p.id };
  const q = String(req.query.search || '').trim().slice(0, 60);
  if (q) where[Op.or] = [{ name: { [Op.like]: `%${q}%` } }, { email: { [Op.like]: `%${q}%` } }, { phone: { [Op.like]: `%${q.replace(/\D/g, '') || '__none__'}%` } }, { cnic_last4: q.replace(/\D/g, '') || '__none__' }];
  if (req.query.filter === 'ready') where.stamps = { [Op.gte]: p.stamps_required };
  const { rows, count } = await M.StampCustomer.findAndCountAll({ where, order: [['last_stamp_at', 'DESC'], ['id', 'DESC']], limit: pg.limit, offset: pg.offset });
  res.json(paged(rows.map((c) => customerRow(p, c)), count, pg));
}));
r.post('/stamps/customers', wrap(async (req, res) => {
  await requireFeature(req, 'stamp_cards', 'Stamp cards');
  const p = await mustHave(req);
  if (stamps.isCnicMode(p)) validate(req.body, { name: 'required', cnic: 'required', email: 'required' }, { name: 'Name', cnic: 'CNIC', email: 'E-mail' });
  else validate(req.body, { phone: 'required' }, { phone: 'Mobile number' });
  const { customer, created } = stamps.isCnicMode(p) ? await stamps.joinCnic(p, req.body) : await stamps.join(p, req.body);
  res.json({ message: created ? 'Customer added' : 'This customer already has a card', data: customerRow(p, customer) });
}));
r.post('/stamps/customers/:id/stamp', wrap(async (req, res) => {
  await requireFeature(req, 'stamp_cards', 'Stamp cards');
  const p = await mustHave(req); const c = await customerOf(req, p);
  const out = await stamps.addStamps(p, c, req.body.qty, { by: 'owner', note: req.body.note, staff: { name: 'Owner' } });
  res.json({ message: out.reward_new ? `Stamp added. ${c.name || 'This customer'} has a reward waiting` : out.reward_ready ? 'Stamp added (a reward is still waiting to be given)' : 'Stamp added', data: customerRow(p, await c.reload()) });
}));
r.post('/stamps/customers/:id/redeem', wrap(async (req, res) => {
  await requireFeature(req, 'stamp_cards', 'Stamp cards');
  const p = await mustHave(req); const c = await customerOf(req, p);
  await stamps.redeem(p, c, { by: 'owner', note: req.body.note, staff: { name: 'Owner' } });
  res.json({ message: 'Reward redeemed', data: customerRow(p, await c.reload()) });
}));
r.post('/stamps/customers/:id/adjust', wrap(async (req, res) => {
  await requireFeature(req, 'stamp_cards', 'Stamp cards');
  const p = await mustHave(req); const c = await customerOf(req, p);
  validate(req.body, { stamps: 'required|integer|minv:0' }, { stamps: 'Stamps' });
  await stamps.adjust(p, c, req.body.stamps, req.body.note);
  res.json({ message: 'Stamps updated', data: customerRow(p, await c.reload()) });
}));
r.delete('/stamps/customers/:id', wrap(async (req, res) => {
  const p = await mustHave(req); const c = await customerOf(req, p);
  await M.StampEvent.destroy({ where: { customer_id: c.id } });
  await c.destroy();
  res.json({ message: 'Customer removed' });
}));

/* undo a stamp or a reward (a refunded purchase, a wrong tap); the record keeps both lines */
r.post('/stamps/events/:id/reverse', wrap(async (req, res) => {
  await requireFeature(req, 'stamp_cards', 'Stamp cards');
  const p = await mustHave(req);
  const event = await M.StampEvent.findOne({ where: { id: req.params.id, program_id: p.id } });
  const c = await stamps.reverseEvent(p, event, { by: 'owner', staff: { name: 'Owner' }, note: req.body.note });
  res.json({ message: event.type === 'stamp' ? 'Stamp undone' : 'Reward undone', data: customerRow(p, await c.reload()) });
}));
r.get('/stamps/customers/:id/history', wrap(async (req, res) => {
  const p = await mustHave(req); const c = await customerOf(req, p);
  res.json({ customer: customerRow(p, c), ...(await stamps.history(p, c)) });
}));
r.get('/stamps/feedback', wrap(async (req, res) => {
  const p = await mustHave(req);
  const rows = await M.StampFeedback.findAll({ where: { program_id: p.id }, order: [['id', 'DESC']], limit: 30 });
  const total = await M.StampFeedback.count({ where: { program_id: p.id } });
  const avg = total ? Number(await M.StampFeedback.sum('rating', { where: { program_id: p.id } })) / total : null;
  res.json({ total, average: avg === null ? null : Math.round(avg * 10) / 10, data: rows.map((f) => ({ id: f.id, rating: f.rating, message: f.message, at: f.created_at })) });
}));
r.get('/stamps/analytics', wrap(async (req, res) => {
  if (await isLoyaltyOnly(req.user.id)) await requireFeature(req, 'analytics', 'Analytics');
  const p = await mustHave(req);
  const days = [7, 30, 90].includes(Number(req.query.days)) ? Number(req.query.days) : 30;
  res.json(await stamps.analytics(p, days));
}));

const SOCIALS = { instagram: 'Instagram', facebook: 'Facebook', tiktok: 'TikTok', youtube: 'YouTube', x: 'X', website: 'Website' };
/** the networks shown on the customer's card: empty ones are dropped, a bare address gets https://, anything else is refused */
function cleanSocials(o, errors) {
  const out = {};
  for (const [k, raw] of Object.entries(o && typeof o === 'object' && !Array.isArray(o) ? o : {})) {
    if (!SOCIALS[k] || !raw || !String(raw).trim()) continue;
    let u = String(raw).trim().slice(0, 300); if (!/^https?:\/\//i.test(u)) u = `https://${u}`;
    try { const x = new URL(u); if (!/^[^\s/]+\.[a-z]{2,}$/i.test(x.hostname)) throw new Error('bad'); out[k] = u; } catch { errors[`social_${k}`] = `${SOCIALS[k]}: enter a full web address, like https://instagram.com/yourname`; }
  }
  return out;
}

/* ---- branches: shop locations (name, city, address, phone). Campaigns list the branches they run at, staff belong to one. */
/** every branch name a campaign lists exists as a branch of the account (older campaigns typed names in Settings) */
async function syncBranches(userId) {
  const progs = await M.StampProgram.findAll({ where: { user_id: userId } });
  const have = await M.StampBranch.findAll({ where: { user_id: userId } });
  const known = new Set(have.map((b) => b.name.toLowerCase()));
  for (const p of progs) for (const n of stamps.branchesOf(p)) if (!known.has(n.toLowerCase())) { known.add(n.toLowerCase()); await M.StampBranch.create({ user_id: userId, name: n }); }
}
const branchShape = (b, progs, staff) => ({
  id: b.id, name: b.name, city: b.city || '', address: b.address || '', phone: b.phone || '',
  campaigns: progs.filter((p) => stamps.branchesOf(p).includes(b.name)).map((p) => ({ id: p.id, name: p.name })),
  staff: staff.filter((a) => a.branch === b.name).map((a) => ({ id: a.id, name: a.name, role: a.role, active: !!a.active, campaign_id: a.program_id, campaign: progs.find((p) => p.id === a.program_id)?.name || '' })),
});
async function branchList(userId) {
  await syncBranches(userId);
  const [rows, progs] = await Promise.all([M.StampBranch.findAll({ where: { user_id: userId }, order: [['id', 'ASC']] }), M.StampProgram.findAll({ where: { user_id: userId }, order: [['id', 'ASC']] })]);
  const staff = progs.length ? await M.StampStaff.findAll({ where: { program_id: { [Op.in]: progs.map((p) => p.id) } } }) : [];
  return { data: rows.map((b) => branchShape(b, progs, staff)), campaigns: progs.map((p) => ({ id: p.id, name: p.name })) };
}
async function setCampaigns(userId, name, ids, progs) { // the campaigns that run at this branch are exactly `ids`
  for (const p of progs) {
    const list = stamps.branchesOf(p); const has = list.includes(name); const want = ids.includes(p.id);
    if (want && !has) await p.update({ branches: JSON.stringify([...list, name]) });
    if (!want && has) { await p.update({ branches: JSON.stringify(list.filter((x) => x !== name)) }); await M.StampStaff.update({ branch: null }, { where: { program_id: p.id, branch: name } }); }
  }
}
function branchInput(b, ex) {
  const errors = {}; const out = {};
  const name = String(b.name ?? ex?.name ?? '').trim();
  if (!name) errors.name = 'Enter the branch name'; else if (name.length > 60) errors.name = 'The name can be up to 60 characters';
  out.name = name;
  for (const [k, max] of [['city', 80], ['address', 255], ['phone', 30]]) { const v = String(b[k] ?? ex?.[k] ?? '').trim(); if (v.length > max) errors[k] = `Up to ${max} characters`; out[k] = v || null; }
  if (Object.keys(errors).length) fail(422, Object.values(errors)[0], errors);
  return out;
}
r.get('/stamps/branches', wrap(async (req, res) => {
  const out = await branchList(req.user.id);
  const l = await stamps.branchLimit(req.user.id);
  res.json({ ...out, limit: l === Infinity ? null : l });
}));
r.post('/stamps/branches', wrap(async (req, res) => {
  await requireFeature(req, 'stamp_cards', 'Stamp cards');
  await syncBranches(req.user.id);
  const data = branchInput(req.body);
  const rows = await M.StampBranch.findAll({ where: { user_id: req.user.id } });
  if (rows.some((x) => x.name.toLowerCase() === data.name.toLowerCase())) fail(422, 'You already have a branch with this name', { name: 'You already have a branch with this name' });
  const cap = await stamps.branchLimit(req.user.id);
  if (rows.length >= cap) fail(422, `Your plan allows ${cap} branch${cap === 1 ? '' : 'es'}. Upgrade your loyalty plan for more.`);
  const b = await M.StampBranch.create({ ...data, user_id: req.user.id });
  const progs = await M.StampProgram.findAll({ where: { user_id: req.user.id } });
  const ids = (Array.isArray(req.body.campaign_ids) ? req.body.campaign_ids : []).map(Number);
  await setCampaigns(req.user.id, b.name, ids, progs);
  res.json({ message: 'Branch added', ...(await branchList(req.user.id)) });
}));
r.put('/stamps/branches/:id', wrap(async (req, res) => {
  await requireFeature(req, 'stamp_cards', 'Stamp cards');
  const b = await M.StampBranch.findOne({ where: { id: req.params.id, user_id: req.user.id } });
  if (!b) fail(404, 'Branch not found');
  const data = branchInput(req.body, b);
  const others = await M.StampBranch.findAll({ where: { user_id: req.user.id, id: { [Op.ne]: b.id } } });
  if (others.some((x) => x.name.toLowerCase() === data.name.toLowerCase())) fail(422, 'You already have a branch with this name', { name: 'You already have a branch with this name' });
  const progs = await M.StampProgram.findAll({ where: { user_id: req.user.id } });
  const old = b.name;
  if (old !== data.name) { // a rename follows the branch everywhere it is used
    for (const p of progs) { const list = stamps.branchesOf(p); if (list.includes(old)) await p.update({ branches: JSON.stringify(list.map((x) => (x === old ? data.name : x))) }); }
    const ids = progs.map((p) => p.id);
    if (ids.length) { await M.StampStaff.update({ branch: data.name }, { where: { program_id: { [Op.in]: ids }, branch: old } }); await M.StampEvent.update({ branch: data.name }, { where: { program_id: { [Op.in]: ids }, branch: old } }); }
  }
  await b.update(data);
  if (Array.isArray(req.body.campaign_ids)) await setCampaigns(req.user.id, data.name, req.body.campaign_ids.map(Number), await M.StampProgram.findAll({ where: { user_id: req.user.id } }));
  res.json({ message: 'Branch saved', ...(await branchList(req.user.id)) });
}));
r.delete('/stamps/branches/:id', wrap(async (req, res) => {
  const b = await M.StampBranch.findOne({ where: { id: req.params.id, user_id: req.user.id } });
  if (!b) fail(404, 'Branch not found');
  await setCampaigns(req.user.id, b.name, [], await M.StampProgram.findAll({ where: { user_id: req.user.id } }));
  await b.destroy(); // past stamps keep the branch name they were recorded under
  res.json({ message: 'Branch removed', ...(await branchList(req.user.id)) });
}));
/** add a staff member straight to a branch: they work on one of the campaigns that runs there */
r.post('/stamps/branches/:id/staff', wrap(async (req, res) => {
  await requireFeature(req, 'stamp_cards', 'Stamp cards');
  const b = await M.StampBranch.findOne({ where: { id: req.params.id, user_id: req.user.id } });
  if (!b) fail(404, 'Branch not found');
  const p = await M.StampProgram.findOne({ where: { id: parseInt(req.body.campaign_id, 10) || 0, user_id: req.user.id } });
  if (!p) fail(422, 'Choose the campaign this person works on', { campaign_id: 'Choose a campaign' });
  const staffCap = await stamps.staffLimit(req.user.id);
  if (await M.StampStaff.count({ where: { program_id: p.id } }) >= staffCap) fail(422, `Your plan allows ${staffCap} staff account${staffCap === 1 ? '' : 's'} per campaign. Upgrade your loyalty plan for more.`);
  const list = stamps.branchesOf(p);
  if (!list.includes(b.name)) { await p.update({ branches: JSON.stringify([...list, b.name]) }); p.branches = JSON.stringify([...list, b.name]); }
  req.body.branch = b.name;
  await M.StampStaff.create({ ...(await staffInput(req, p)), program_id: p.id });
  res.json({ message: 'Staff member added', ...(await branchList(req.user.id)) });
}));

/* ---- counter accounts: each person gets their own PIN, role and branch */
const staffShape = (a) => ({ id: a.id, name: a.name, role: a.role, branch: a.branch || '', active: !!a.active, created_at: a.created_at });
r.get('/stamps/staff', wrap(async (req, res) => {
  const p = await mustHave(req);
  await syncBranches(req.user.id);
  const names = (await M.StampBranch.findAll({ where: { user_id: req.user.id }, order: [['id', 'ASC']] })).map((b) => b.name);
  res.json({ data: (await M.StampStaff.findAll({ where: { program_id: p.id }, order: [['id', 'ASC']] })).map(staffShape), branches: names });
}));
async function staffInput(req, p, existing) {
  const b = req.body; const errors = {};
  const name = String(b.name ?? existing?.name ?? '').trim();
  if (!name) errors.name = 'Enter the staff member\'s name'; else if (name.length > 80) errors.name = 'The name can be up to 80 characters';
  const role = b.role === undefined ? (existing?.role || 'sales') : String(b.role);
  if (!['sales', 'manager'].includes(role)) errors.role = 'Choose Salesperson or Branch manager';
  const branch = b.branch === undefined ? (existing?.branch || '') : String(b.branch || '').trim();
  if (branch && !stamps.branchesOf(p).includes(branch)) { // a branch of the account joins this campaign when staff are tied to it
    const mine = await M.StampBranch.findOne({ where: { user_id: req.user.id, name: branch } });
    if (mine) { const next = JSON.stringify([...stamps.branchesOf(p), mine.name]); await p.update({ branches: next }); } else errors.branch = 'Choose one of your branches (add it in the Branches tab first)';
  }
  if (b.pin) { if (!stamps.validPin(b.pin)) errors.pin = 'The PIN must be 4 to 8 digits'; else if (await stamps.pinTaken(p, b.pin, existing?.id)) errors.pin = 'This PIN is already used by someone else. Choose another.'; }
  else if (!existing) errors.pin = 'Choose a PIN of 4 to 8 digits';
  if (Object.keys(errors).length) fail(422, Object.values(errors)[0], errors);
  return { name, role, branch: branch || null, ...(b.pin ? { pin_hash: stamps.hashPin(b.pin) } : {}) };
}
r.post('/stamps/staff', wrap(async (req, res) => {
  await requireFeature(req, 'stamp_cards', 'Stamp cards');
  const p = await mustHave(req);
  const staffCap = await stamps.staffLimit(req.user.id);
  if (await M.StampStaff.count({ where: { program_id: p.id } }) >= staffCap) fail(422, `Your plan allows ${staffCap} staff account${staffCap === 1 ? '' : 's'} per campaign. Upgrade your loyalty plan for more.`);
  const a = await M.StampStaff.create({ ...(await staffInput(req, p)), program_id: p.id });
  res.json({ message: 'Staff member added', data: staffShape(a) });
}));
r.put('/stamps/staff/:id', wrap(async (req, res) => {
  await requireFeature(req, 'stamp_cards', 'Stamp cards');
  const p = await mustHave(req);
  const a = await M.StampStaff.findOne({ where: { id: req.params.id, program_id: p.id } });
  if (!a) fail(404, 'Staff member not found');
  const data = await staffInput(req, p, a);
  if (req.body.active !== undefined) data.active = req.body.active === true || req.body.active === 'true' || req.body.active === 1;
  await a.update(data);
  res.json({ message: 'Staff member saved', data: staffShape(a) });
}));
r.delete('/stamps/staff/:id', wrap(async (req, res) => {
  const p = await mustHave(req);
  const a = await M.StampStaff.findOne({ where: { id: req.params.id, program_id: p.id } });
  if (!a) fail(404, 'Staff member not found');
  await a.destroy(); // past stamps keep the name they were given under
  res.json({ message: 'Staff member removed' });
}));

/* the owner's own stamp and reward pictures (plan feature stamp_branding) */
const imageUpload = makeUpload('stamps', { maxMb: 2 }).single('image');
r.post('/stamps/image/:kind', imageUpload, wrap(async (req, res) => {
  const kind = req.params.kind;
  if (!['stamp', 'reward'].includes(kind)) fail(404, 'Not found');
  if (!(await stamps.brandingOn(req.user.id))) { if (req.file) removeFile(fileUrl('stamps', req.file)); fail(422, 'Custom stamp designs are not in your plan. Upgrade your loyalty plan to use your own pictures.'); }
  const p = await mustHave(req);
  if (!req.file) fail(422, 'Choose a picture', { image: 'Choose a picture' });
  const field = `${kind}_image`;
  removeFile(p[field]);
  await p.update({ [field]: fileUrl('stamps', req.file) });
  res.json({ message: 'Picture saved', program: shape(p) });
}));
r.delete('/stamps/image/:kind', wrap(async (req, res) => {
  const kind = req.params.kind;
  if (!['stamp', 'reward'].includes(kind)) fail(404, 'Not found');
  const p = await mustHave(req); const field = `${kind}_image`;
  removeFile(p[field]);
  await p.update({ [field]: null });
  res.json({ message: 'Picture removed', program: shape(p) });
}));

r.get('/stamps/export', wrap(async (req, res) => {
  const p = await mustHave(req);
  const rows = await M.StampCustomer.findAll({ where: { program_id: p.id }, order: [['id', 'ASC']] });
  const q = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const csv = ['Name,Phone,CNIC,E-mail,Stamps now,Rewards waiting,Rewards used,Total stamps,Last stamp,Joined', ...rows.map((c) => [q(c.name), q(/^\d+$/.test(c.phone) ? `+${c.phone}` : ''), q(c.cnic_last4 ? `*********${c.cnic_last4}` : ''), q(c.email), c.stamps, stamps.available(p, c), c.rewards_redeemed, c.total_stamps, q(c.last_stamp_at ? dayjs(c.last_stamp_at).format('YYYY-MM-DD HH:mm') : ''), q(dayjs(c.created_at).format('YYYY-MM-DD'))].join(','))].join('\n');
  res.type('text/csv').set('Content-Disposition', 'attachment; filename="stamp-customers.csv"').send(`﻿${csv}`);
}));

module.exports = r;
