/*
 * Organisations: company profile, seats, members (single + CSV import), member lock / block,
 * per-field locks on member cards, and announcements e-mailed to every member.
 * An organisation is owned by a user (users.is_organisation); members have users.organisation_id = owner id.
 */
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const { clientUrl } = require('../config');
const mail = require('./mail');
const subs = require('./subscription');
const onboarding = require('./onboarding');
const perms = require('./permissions');
const invite = require('./invite');

const M = () => require('../models');

const LOCKED_MESSAGE = 'Your account has been locked by your organisation. Please contact your organisation administrator.';
const ORG_STATUSES = ['active', 'locked', 'blocked', 'pending'];
const ROLES = ['member', 'supervisor', 'manager'];

/* Fields an organisation can lock on a member. Card fields map to profile columns, account fields to the user profile. */
const LOCKABLE = {
  first_name: 'First name', last_name: 'Last name', occupation: 'Occupation', job_title: 'Job title', company: 'Company',
  description: 'About', email: 'E-mail', phone: 'Phone', alternative_email: 'Alternative e-mail', alternative_phone: 'Alternative phone',
  location: 'Address / location', location_url: 'Google Maps link', profile_image: 'Profile photo', cover_image: 'Cover image',
  social_links: 'Social links', custom_links: 'Custom links', name: 'Card name', url_alias: 'Card link', template_id: 'Template', theme: 'Colours & font',
  manage_cards: 'Create, duplicate & delete cards',
};
// request keys that travel with a locked field
const LINKED = { phone: ['phone', 'region_code'], location_url: ['location_url', 'location_embed'], cover_image: ['cover_image', 'remove_cover_image'] };
// account profile keys covered by a lock
const PROFILE_KEYS = { first_name: ['first_name'], last_name: ['last_name'], email: ['email'], phone: ['contact', 'region_code'], profile_image: ['avatar'] };
// card fields the organisation can edit for a member
const CARD_FIELDS = ['name', 'first_name', 'last_name', 'occupation', 'job_title', 'company', 'description', 'email', 'region_code', 'phone', 'alternative_email', 'alternative_phone', 'location', 'location_url'];

const cleanLocks = (list) => [...new Set((Array.isArray(list) ? list : []).map(String))].filter((k) => LOCKABLE[k]);
const lockedOf = (user) => (user?.organisation_id ? cleanLocks(user.locked_fields) : []);
const isLocked = (user, key) => lockedOf(user).includes(key);
const canSignIn = (user) => !user.organisation_id || !user.org_status || user.org_status === 'active';
/** public pages (Profiles, stores) of blocked members are hidden */
const isLive = (user) => !!user && user.is_active && user.org_status !== 'blocked' && user.org_status !== 'pending' && !user.org_suspended;

/** Drop locked fields from a member's own profile update (body + uploaded files) */
function stripCardLocks(user, body, files) {
  for (const k of lockedOf(user)) for (const key of LINKED[k] || [k]) { delete body[key]; if (files) delete files[key]; }
}
/** Drop locked fields from a member's own account profile update */
function stripProfileLocks(user, data) {
  for (const k of lockedOf(user)) for (const key of PROFILE_KEYS[k] || []) delete data[key];
}

async function profileOf(owner) {
  const org = await M().Organisation.findOne({ where: { owner_id: owner.id } });
  return org || { owner_id: owner.id, name: `${owner.first_name} ${owner.last_name}`.trim(), seats: 0 };
}


/* ------------------------------------------------------------ team brand */
const HEX = /^#[0-9a-f]{6}$/i;
/** the organisation's card design, cleaned: a template slug plus optional colours and font */
function cleanBrand(b = {}) {
  const out = {};
  if (b.template) out.template = String(b.template).slice(0, 60);
  for (const k of ['primary', 'secondary', 'background', 'text']) if (HEX.test(String(b[k] || ''))) out[k] = String(b[k]).toLowerCase();
  if (b.font) out.font = String(b.font).replace(/[^\w ,'-]/g, '').slice(0, 60);
  return out;
}
/** write the team design / company details onto one card; `what` picks template, colours and/or company details */
async function styleCard(card, org, what = { template: true, colours: true, company: true }) {
  const brand = org?.brand || {}; const data = {};
  if (what.template && brand.template) { const t = await M().Template.findOne({ where: { slug: brand.template, status: true }, attributes: ['id'] }); if (t) data.template_id = t.id; }
  if (what.colours) { const { template, ...theme } = brand; if (Object.keys(theme).length) data.theme = { ...(card.theme || {}), ...theme }; }
  if (what.company && org) {
    data.company = org.name;
    const loc = [org.address, org.city, org.country].filter(Boolean).join(', '); if (loc) data.location = loc;
    if (org.website) data.social_links = { ...(card.social_links || {}), website: org.website };
  }
  if (Object.keys(data).length) await card.update(data);
  return Object.keys(data).length > 0;
}
/** apply the team design to every member card (never the owner's own cards); returns how many cards changed */
async function applyBrand(owner, what) {
  const org = await M().Organisation.findOne({ where: { owner_id: owner.id } });
  if (!org) return 0;
  const ids = (await M().User.findAll({ where: { organisation_id: owner.id }, attributes: ['id'], raw: true })).map((u) => u.id);
  if (!ids.length) return 0;
  let n = 0;
  for (const card of await M().Vcard.findAll({ where: { user_id: ids } })) if (await styleCard(card, org, what)) n += 1;
  return n;
}

/** organisations have no user limit (the admin adds as many users as needed); kept as a function so callers stay simple */
async function seatLimit(owner) {
  const o = owner ? await M().Organisation.findOne({ where: { owner_id: owner.id }, attributes: ['max_users'] }) : null;
  return o && o.max_users > 0 ? o.max_users : Infinity;
}
const seatsUsed = (owner) => M().User.count({ where: { organisation_id: owner.id } });

const randomPassword = () => `${crypto.randomBytes(6).toString('base64url')}${crypto.randomInt(10, 99)}`;
const credentialsMail = (user, password) => mail.sendTemplate('welcome', user.email, { name: user.first_name, email: user.email, password, login_url: `${clientUrl}/login` })
  .catch((e) => console.error('[organisation mail]', e.message));

/**
 * Create one member inside the organisation. Members share the organisation's plan.
 * Returns { member, password } (password = the plain one, generated when not given).
 */
async function createMember(owner, input, { notify = true, company } = {}) {
  const email = String(input.email || '').toLowerCase().trim();
  const chosen = !!input.password; // no password given: the person gets an invitation link and chooses their own
  const password = chosen ? String(input.password) : randomPassword();
  const role = ROLES.includes(input.company_role) ? input.company_role : 'member';
  const member = await M().User.create({
    first_name: String(input.first_name).trim().slice(0, 100), last_name: String(input.last_name || '').trim().slice(0, 100), email,
    contact: input.contact ? String(input.contact).slice(0, 30) : null, region_code: input.region_code ? String(input.region_code).replace(/\D/g, '').slice(0, 8) : null,
    role: 'user', organisation_id: owner.id, company_role: role, org_status: 'active',
    permissions: role !== 'member' && input.permissions !== undefined ? perms.clean(input.permissions, true) : null,
    password: await bcrypt.hash(password, 12), email_verified_at: new Date(), affiliate_code: crypto.randomBytes(5).toString('hex'),
  });
  await subs.assignDefaultPlan(member.id); // an organisation has no plan: each user holds their own (staff change it from Users)
  if (role === 'member') {
    const v = await onboarding.defaultVcard(member);
    // company details on the member's starter card
    const org = company || (await M().Organisation.findOne({ where: { owner_id: owner.id } }));
    if (v && org) {
      const social = { ...(v.social_links || {}) };
      if (org.website) social.website = org.website;
      const own = {};
      if (input.alt_email) own.alternative_email = String(input.alt_email).slice(0, 191);
      if (input.location) own.location = String(input.location).slice(0, 255);
      for (const k of ['whatsapp', 'linkedin', 'instagram']) if (/^https?:\/\//i.test(String(input[k] || ''))) social[k] = String(input[k]).slice(0, 255);
      await v.update({ company: org.name, job_title: input.job_title ? String(input.job_title).slice(0, 150) : v.job_title, location: [org.address, org.city, org.country].filter(Boolean).join(', ') || null, social_links: social, ...own });
      await require('./orgcontrol').defaultsToCard(v, org).catch(() => {});
      await styleCard(v, org, { template: true, colours: true, company: false });
    }
  }
  if (chosen) {
    if (notify) credentialsMail(member, password);
    return { member, password, invite_url: null };
  }
  const inviter = company?.name || (await M().Organisation.findOne({ where: { owner_id: owner.id } }))?.name || owner.fullName();
  const link = notify ? await invite.send(member, { inviter }) : { ...(await invite.issue(member)), sent: false }; // notify off: the owner shares the link themselves
  return { member, password: null, invite_url: link.url, invite_sent: link.sent };
}

/* ------------------------------------------------------------------ CSV */
/** Minimal RFC 4180 parser (quoted fields, escaped quotes, CRLF) */
function parseCsv(text) {
  const rows = []; let row = []; let cell = ''; let quoted = false;
  const src = String(text || '').replace(/^﻿/, '');
  for (let i = 0; i < src.length; i += 1) {
    const c = src[i];
    if (quoted) {
      if (c === '"' && src[i + 1] === '"') { cell += '"'; i += 1; } else if (c === '"') quoted = false; else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === ',' || c === ';') { row.push(cell); cell = ''; } else if (c === '\n' || c === '\r') {
      if (c === '\r' && src[i + 1] === '\n') i += 1;
      row.push(cell); rows.push(row); row = []; cell = '';
    } else cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((x) => String(x).trim()));
}

const HEADER_ALIASES = {
  first_name: ['first_name', 'firstname', 'first name', 'name'], last_name: ['last_name', 'lastname', 'last name', 'surname'],
  email: ['email', 'e-mail', 'email address'], contact: ['phone', 'contact', 'mobile'], region_code: ['country_code', 'region_code', 'code'],
  password: ['password'], company_role: ['role', 'company_role'], job_title: ['job_title', 'job title', 'designation', 'title'],
  alt_email: ['alt_email', 'alternative_email', 'work_email'], location: ['location', 'office', 'address'], whatsapp: ['whatsapp'], linkedin: ['linkedin'], instagram: ['instagram'],
};
function csvRecords(text) {
  const [head, ...rows] = parseCsv(text);
  if (!head) return [];
  const cols = head.map((h) => String(h).trim().toLowerCase());
  const idx = Object.fromEntries(Object.entries(HEADER_ALIASES).map(([k, names]) => [k, cols.findIndex((c) => names.includes(c))]));
  return rows.map((r, i) => ({ line: i + 2, ...Object.fromEntries(Object.entries(idx).filter(([, n]) => n >= 0).map(([k, n]) => [k, String(r[n] ?? '').trim()])) }));
}

/** Bulk import members from CSV text. Valid rows are created until the seats run out; the rest are reported. */
async function importMembers(owner, text, { notify = true, defaultRole = 'member', dryRun = false } = {}) {
  const records = csvRecords(text);
  if (!records.length) return { created: [], errors: [{ line: 1, message: 'The file has no rows. Use the sample file as a template.' }] };
  if (records.length > 1000) return { created: [], errors: [{ line: 1, message: 'Import at most 1000 users at a time' }] };
  const limit = await seatLimit(owner);
  let used = await seatsUsed(owner);
  const company = await M().Organisation.findOne({ where: { owner_id: owner.id } });
  const seen = new Set();
  const created = []; const errors = [];
  for (const r of records) {
    const email = String(r.email || '').toLowerCase();
    const fail = (message) => errors.push({ line: r.line, email, message });
    if (!r.first_name) { fail('First name is missing'); continue; }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { fail('E-mail is missing or invalid'); continue; }
    if (seen.has(email)) { fail('Duplicate e-mail in the file'); continue; }
    seen.add(email);
    if (r.password && r.password.length < 8) { fail('Password must be at least 8 characters'); continue; }
    if (used >= limit) { fail(`No seats left (${limit} allowed)`); continue; }
    if (await M().User.findOne({ where: { email }, attributes: ['id'] })) { fail('This e-mail is already registered'); continue; }
    const role = ROLES.includes(String(r.company_role || '').toLowerCase()) ? String(r.company_role).toLowerCase() : defaultRole;
    if (dryRun) { used += 1; created.push({ name: `${r.first_name} ${r.last_name || ''}`.trim(), email, role, job_title: r.job_title || '' }); continue; }
    try {
      const { member, password, invite_url: inviteUrl } = await createMember(owner, { ...r, email, company_role: role }, { notify, company });
      used += 1;
      created.push({ id: member.id, name: `${member.first_name} ${member.last_name}`.trim(), email, password, invite_url: inviteUrl, role });
    } catch (e) { fail(e.message); }
  }
  return { created, errors };
}

/* --------------------------------------------------------- announcements */
async function announce(owner, actor, { title, body, type }) {
  const a = await M().Announcement.create({
    title, body, type: ['info', 'success', 'warning', 'danger', 'promo'].includes(type) ? type : 'info', audience: 'organisation', organisation_id: owner.id,
    send_email: true, status: true, created_by: actor.id,
  });
  const members = await M().User.findAll({ where: { organisation_id: owner.id, is_active: true }, attributes: ['id', 'email', 'first_name'] });
  await a.update({ emailed_at: new Date() });
  // e-mail in the background; the announcement also shows in each member's portal
  (async () => {
    for (const u of members) await mail.sendTemplate('announcement', u.email, { name: u.first_name, title, body_html: body || '' }).catch((e) => console.error('[org announcement]', e.message));
  })();
  return { announcement: a, recipients: members.length };
}

/* --------------------------------------------------------------- journey */
const fullName = (u) => `${u?.first_name || ''} ${u?.last_name || ''}`.trim();
function actorKind(ownerId, actor) {
  if (!actor) return 'system';
  if (M().STAFF_ROLES.includes(actor.role)) return 'staff';
  if (actor.id === ownerId) return 'owner';
  return actor.company_role || 'member';
}
/** Record a step in the organisation's journey (never throws) */
async function logEvent(ownerId, actor, type, message, meta = {}) {
  try {
    await M().OrganisationEvent.create({ owner_id: ownerId, actor_id: actor?.id || null, actor_name: actor ? fullName(actor) : 'System', actor_kind: actorKind(ownerId, actor), type, message: String(message).slice(0, 500), meta });
  } catch (e) { console.error('[organisation event]', e.message); }
}

const CHANNEL = { shop: 'the website shop', portal: 'the user portal', admin: 'staff' };
/** Full journey: logged events + every order + members / creation from before the log existed. Newest first. */
async function timeline(owner) {
  const X = M();
  const [events, members] = await Promise.all([
    X.OrganisationEvent.findAll({ where: { owner_id: owner.id }, order: [['id', 'DESC']], limit: 1000 }),
    X.User.findAll({ where: { organisation_id: owner.id }, attributes: ['id', 'first_name', 'last_name', 'email', 'company_role', 'created_at'] }),
  ]);
  const people = Object.fromEntries([owner, ...members].map((u) => [u.id, u]));
  const { Op } = require('sequelize');
  const orders = await X.NfcOrder.findAll({
    where: { [Op.or]: [{ organisation_id: owner.id }, { user_id: Object.keys(people).map(Number) }] },
    attributes: ['id', 'order_number', 'amount', 'source', 'user_id', 'organisation_id', 'order_status', 'created_at', 'name'],
    include: [{ model: X.User, as: 'creator', attributes: ['id', 'first_name', 'last_name'] }, { model: X.NfcOrderItem, as: 'items', attributes: ['name', 'quantity'] }],
    order: [['id', 'DESC']], limit: 500,
  });
  const items = events.map((e) => ({ id: `e${e.id}`, at: e.created_at, type: e.type, message: e.message, actor_name: e.actor_name, actor_kind: e.actor_kind, meta: e.meta }));
  for (const o of orders) {
    const contact = people[o.user_id];
    const what = (o.items || []).map((i) => `${i.quantity}x ${i.name}`).join(', ');
    const by = o.creator ? fullName(o.creator) : contact ? fullName(contact) : o.name;
    items.push({
      id: `o${o.id}`, at: o.created_at, type: 'order',
      message: o.creator
        ? `${contact ? `${fullName(contact)} contacted us and ` : ''}${fullName(o.creator)} placed order ${o.order_number}${what ? `: ${what}` : ''}`
        : `Order ${o.order_number} placed${contact ? ` by ${fullName(contact)}` : ''} via ${CHANNEL[o.source] || o.source}${what ? `: ${what}` : ''}`,
      actor_name: by, actor_kind: o.creator ? 'staff' : contact ? actorKind(owner.id, contact) : 'system',
      meta: { order_id: o.id, order_number: o.order_number, amount: Number(o.amount), status: o.order_status },
    });
  }
  // history from before the journey log: creation + members that joined
  if (!events.some((e) => e.type === 'organisation_created')) items.push({ id: 'created', at: owner.created_at, type: 'organisation_created', message: `${fullName(owner)} became the organisation owner`, actor_name: fullName(owner), actor_kind: 'owner', meta: {} });
  const logged = new Set(events.flatMap((e) => (e.type === 'member_added' ? [e.meta?.member_id] : e.type === 'members_imported' ? e.meta?.member_ids || [] : [])));
  for (const m of members) if (!logged.has(m.id)) items.push({ id: `m${m.id}`, at: m.created_at, type: 'member_added', message: `${fullName(m)} (${m.company_role || 'member'}) joined`, actor_name: null, actor_kind: 'system', meta: { member_id: m.id } });
  return items.sort((a, b) => new Date(b.at) - new Date(a.at));
}

/** ids of the user's own cards and, for an organisation owner, the cards of every user in the organisation (for viewing leads) */
async function teamCardIds(user) {
  const owners = [user.id];
  if (user.is_organisation) owners.push(...(await M().User.findAll({ where: { organisation_id: user.id }, attributes: ['id'], raw: true })).map((u) => u.id));
  return (await M().Vcard.findAll({ where: { user_id: owners }, attributes: ['id'], raw: true })).map((v) => v.id);
}
/** the user's own id and, for an organisation owner, the ids of every user in the organisation (for viewing) */
async function teamUserIds(user) {
  if (!user.is_organisation) return [user.id];
  return [user.id, ...(await M().User.findAll({ where: { organisation_id: user.id }, attributes: ['id'], raw: true })).map((u) => u.id)];
}
const nameMap = async (ids) => Object.fromEntries((await M().User.findAll({ where: { id: ids }, attributes: ['id', 'first_name', 'last_name', 'email'] })).map((u) => [u.id, `${u.first_name} ${u.last_name || ''}`.trim() || u.email]));
const ownerInclude = () => ({ model: M().User, attributes: ['id', 'first_name', 'last_name'] });

/**
 * Undo an organisation: the owner and every user become individual users again; they keep their accounts, plans and cards.
 * The company profile is deleted and the links and cards are no longer the organisation's. Orders and the journey stay as history.
 */
async function dissolve(owner) {
  const X = M();
  await X.sequelize.transaction(async (transaction) => {
    await X.User.update({ organisation_id: null, company_role: null, permissions: null, org_status: 'active', locked_fields: null, org_group: null, org_suspended: false }, { where: { organisation_id: owner.id }, transaction });
    await X.Vcard.update({ organisation_id: null }, { where: { organisation_id: owner.id }, transaction });
    await X.ShortLink.update({ organisation_id: null }, { where: { organisation_id: owner.id }, transaction });
    await X.Announcement.update({ ends_at: new Date() }, { where: { audience: 'organisation', organisation_id: owner.id }, transaction });
    await X.Organisation.destroy({ where: { owner_id: owner.id }, transaction });
    await X.User.update({ is_organisation: false, company_role: null, organisation_id: null, org_suspended: false }, { where: { id: owner.id }, transaction });
  });
}

/**
 * Make another user of the organisation its admin (owner). Everything that pointed at the old owner moves to the new one;
 * the old owner stays in the organisation as a user (keepOld) or becomes an individual user again.
 */
async function transfer(owner, next, { keepOld = true } = {}) {
  const X = M(); const { Op } = require('sequelize');
  await X.sequelize.transaction(async (transaction) => {
    const move = (model, field) => X[model].update({ [field]: next.id }, { where: { [field]: owner.id }, transaction });
    await X.User.update({ organisation_id: next.id }, { where: { organisation_id: owner.id, id: { [Op.ne]: next.id } }, transaction });
    for (const [model, field] of [['Vcard', 'organisation_id'], ['ShortLink', 'organisation_id'], ['NfcOrder', 'organisation_id'], ['Announcement', 'organisation_id'], ['OrganisationEvent', 'owner_id'], ['Organisation', 'owner_id']]) await move(model, field);
    await X.User.update({ is_organisation: true, company_role: 'owner', organisation_id: null, permissions: null, org_status: 'active', locked_fields: null }, { where: { id: next.id }, transaction });
    await X.User.update(keepOld ? { is_organisation: false, company_role: 'member', organisation_id: next.id, permissions: null } : { is_organisation: false, company_role: null, organisation_id: null, permissions: null }, { where: { id: owner.id }, transaction });
  });
}

module.exports = {
  dissolve, transfer,
  teamCardIds, ownerInclude, teamUserIds, nameMap,
  LOCKED_MESSAGE, ORG_STATUSES, ROLES, LOCKABLE, CARD_FIELDS, cleanLocks, lockedOf, isLocked, canSignIn, isLive, stripCardLocks, stripProfileLocks,
  cleanBrand, styleCard, applyBrand, profileOf, seatLimit, seatsUsed, randomPassword, credentialsMail, createMember, parseCsv, importMembers, announce, logEvent, timeline, fullName,
};
