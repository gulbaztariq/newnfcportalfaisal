const express = require('express');
const bcrypt = require('bcryptjs');
const crypto = require('crypto');
const { Op } = require('sequelize');
const { User, Vcard, Subscription, Plan, Organisation, StaffRole } = require('../../models');
const { wrap, fail, validate, pick, toBool, paginate, paged } = require('../../utils/http');
const { makeUpload, fileUrl, removeFile } = require('../../middleware/upload');
const { issueToken, isSuperAdmin, COOKIE, IMP_COOKIE, cookieOpts } = require('../../middleware/auth');
const subs = require('../../services/subscription');
const mail = require('../../services/mail');
const settings = require('../../services/settings');
const { clientUrl } = require('../../config');
const perms = require('../../services/permissions');
const onboarding = require('../../services/onboarding');
const { audit } = require('../../services/security');
const org = require('../../services/organisation');
const shortlinks = require('../../services/shortlinks');
const M = require('../../models');

const STAFF = ['admin', 'manager', 'supervisor'];

/** role = 'user' | 'admin' — the same controller serves "Users" and "Staff" (admins, managers, supervisors) menus */
const parseList = (v) => { if (Array.isArray(v)) return v; try { return JSON.parse(v); } catch { return String(v || '').split(',').filter(Boolean); } };

/* organisation accounts: company details sent as org_* fields next to the owner's user fields */
const ORG_RULES = { org_name: 'required|max:150', org_email: 'email|max:191', org_phone: 'phone', org_address: 'max:500', org_city: 'max:120', org_country: 'max:120' }; // no number of users: an organisation has as many users as it needs
function orgData(b) {
  const w = String(b.org_website || '').trim();
  const d = {
    name: b.org_name, website: !w ? null : /^https?:\/\//i.test(w) ? w.slice(0, 255) : `https://${w}`.slice(0, 255),
    email: b.org_email, phone: b.org_phone, address: b.org_address, city: b.org_city, country: b.org_country,
  };
  for (const [k, v] of Object.entries(d)) if (v === '' || v === undefined) d[k] = null;
  d.seats = 0;
  return d;
}
const fileOf = (req, name) => req.files?.[name]?.[0];

module.exports = function usersRouter(role) {
  const r = express.Router();
  if (role === 'admin') r.use(isSuperAdmin); // only the super admin manages admins
  const upload = makeUpload('avatars', { maxMb: 2 }).fields([{ name: 'avatar', maxCount: 1 }, { name: 'logo', maxCount: 1 }]);
  const roleWhere = role === 'admin' ? STAFF : 'user';
  /** "0300 1234567" with no country -> region 92 and 3001234567, so it never shows as "+ 3001234567" */
  async function normalisePhone(d) {
    if (d.contact === undefined || d.contact === null || d.contact === '') return d;
    let digits = String(d.contact).replace(/[^\d+]/g, ''); let region = String(d.region_code || '').replace(/\D/g, '');
    if (digits.startsWith('+')) { digits = digits.slice(1); if (!region) { const cc = String(await settings.get('phone_default_region') || '92'); region = digits.startsWith(cc) ? cc : ''; if (region) digits = digits.slice(cc.length); } }
    else if (digits.startsWith('00')) digits = digits.slice(2);
    if (!region) region = String(await settings.get('phone_default_region') || '92').replace(/\D/g, '');
    digits = digits.replace(/^0+/, '');
    return { ...d, region_code: region, contact: digits };
  }
  const staffRole = (b) => (STAFF.includes(b.role) ? b.role : 'manager');
  /** staff access from the form: a named role (its permissions are copied to the person), full-access admin, or hand-picked modules */
  async function staffAccess(b) {
    if (b.staff_role_id !== undefined && b.staff_role_id !== '' && b.staff_role_id !== null && b.staff_role_id !== 'null') {
      const sr = await StaffRole.findByPk(b.staff_role_id);
      if (!sr) fail(422, 'Validation failed', { staff_role_id: 'Choose a role from the list' });
      return { role: 'manager', staff_role_id: sr.id, permissions: perms.clean(sr.permissions) };
    }
    const out = { staff_role_id: null };
    if (b.role !== undefined) out.role = staffRole(b);
    if (out.role === 'admin') out.permissions = null; else if (b.permissions !== undefined) out.permissions = perms.clean(parseList(b.permissions));
    return out;
  }

  if (role === 'admin') {
    /* ------------------------------------------------------------ roles */
    const roleRules = { name: 'required|max:60', description: 'max:255' };
    const roleLabels = { name: 'Role name', description: 'Description' };
    const seedRoles = async () => {
      if (await StaffRole.count()) return;
      await StaffRole.bulkCreate([
        { name: 'Manager', description: 'Runs daily operations: users, cards, orders, invoices', permissions: perms.DEFAULTS.manager },
        { name: 'Supervisor', description: 'Handles orders and looks things up', permissions: perms.DEFAULTS.supervisor },
      ]);
    };
    r.get('/roles', wrap(async (_req, res) => {
      await seedRoles();
      const roles = await StaffRole.findAll({ order: [['name', 'ASC']] });
      const counts = await User.count({ where: { role: STAFF, staff_role_id: roles.map((x) => x.id) }, group: ['staff_role_id'] });
      const by = Object.fromEntries(counts.map((c) => [c.staff_role_id, c.count]));
      res.json({ data: roles.map((x) => ({ ...x.toJSON(), permissions: perms.clean(x.permissions), users_count: by[x.id] || 0 })), modules: perms.ADMIN_MODULES });
    }));
    const rolePerms = (b) => { const list = perms.clean(parseList(b.permissions)); if (!list.length) fail(422, 'Validation failed', { permissions: 'Give the role access to at least one module' }); return list; };
    r.post('/roles', wrap(async (req, res) => {
      validate(req.body, roleRules, roleLabels);
      const name = String(req.body.name).trim();
      if (await StaffRole.findOne({ where: { name } })) fail(422, 'Validation failed', { name: 'A role with this name already exists' });
      const sr = await StaffRole.create({ name, description: req.body.description || null, permissions: rolePerms(req.body) });
      audit(req, 'role.create', 'staff_role', sr.id, { name });
      res.status(201).json({ data: sr, message: 'Role created' });
    }));
    r.put('/roles/:rid', wrap(async (req, res) => {
      const sr = await StaffRole.findByPk(req.params.rid);
      if (!sr) fail(404, 'Not found');
      validate(req.body, roleRules, roleLabels);
      const name = String(req.body.name).trim();
      const dup = await StaffRole.findOne({ where: { name } });
      if (dup && dup.id !== sr.id) fail(422, 'Validation failed', { name: 'A role with this name already exists' });
      const list = rolePerms(req.body);
      const changed = JSON.stringify([...list].sort()) !== JSON.stringify([...perms.clean(sr.permissions)].sort());
      await sr.update({ name, description: req.body.description || null, permissions: list });
      // everyone with this role gets the new access at once (their open sessions are refreshed on the next request)
      if (changed) await User.update({ permissions: list }, { where: { role: STAFF, staff_role_id: sr.id } });
      audit(req, 'role.update', 'staff_role', sr.id, { name, changed });
      res.json({ data: sr, message: changed ? 'Role saved. Everyone with this role now has the new access.' : 'Role saved' });
    }));
    r.delete('/roles/:rid', wrap(async (req, res) => {
      const sr = await StaffRole.findByPk(req.params.rid);
      if (!sr) fail(404, 'Not found');
      const n = await User.count({ where: { role: STAFF, staff_role_id: sr.id } });
      if (n) fail(422, `${n} staff member${n > 1 ? 's have' : ' has'} this role. Give them another role first.`);
      await sr.destroy();
      audit(req, 'role.delete', 'staff_role', sr.id, { name: sr.name });
      res.json({ message: 'Role deleted' });
    }));
  }

  r.get('/', wrap(async (req, res) => {
    const p = paginate(req);
    // the staff list also shows the super admin(s), read-only, so the list is never empty while one is signed in
    const where = { role: role === 'admin' ? [...STAFF, 'super_admin'] : roleWhere };
    if (role === 'admin' && [...STAFF, 'super_admin'].includes(req.query.role)) where.role = req.query.role;
    const q = (req.query.search || '').trim();
    if (q) where[Op.or] = ['first_name', 'last_name', 'email'].map((f) => ({ [f]: { [Op.like]: `%${q}%` } }));
    if (req.query.status === 'active') where.is_active = true;
    if (req.query.status === 'inactive') where.is_active = false;
    if (role === 'user' && req.query.type === 'organisation') where.is_organisation = true;
    if (role === 'user' && req.query.type === 'member') where.organisation_id = { [Op.ne]: null };
    if (role === 'user' && req.query.type === 'individual') Object.assign(where, { is_organisation: false, organisation_id: null });
    if (role === 'user' && req.query.organisation_id) where.organisation_id = req.query.organisation_id;
    const include = role === 'user' ? [{ model: Subscription, where: { status: 'active' }, required: false, include: [{ model: Plan, attributes: ['id', 'name'] }] }, { model: Organisation, required: false }] : [];
    const { rows, count } = await User.findAndCountAll({ where, include, order: [['id', 'DESC']], limit: p.limit, offset: p.offset, distinct: true });
    const counts = role === 'user' ? await Vcard.count({ where: { user_id: rows.map((u) => u.id) }, group: ['user_id'] }) : [];
    const byUser = Object.fromEntries(counts.map((c) => [c.user_id, c.count]));
    // organisations: members count; members: their organisation's name
    const ownerIds = rows.filter((u) => u.is_organisation).map((u) => u.id);
    const memberCounts = ownerIds.length ? await User.count({ where: { organisation_id: ownerIds }, group: ['organisation_id'] }) : [];
    const membersOf = Object.fromEntries(memberCounts.map((c) => [c.organisation_id, c.count]));
    const orgIds = [...new Set(rows.map((u) => u.organisation_id).filter(Boolean))];
    const orgNames = orgIds.length ? Object.fromEntries((await Organisation.findAll({ where: { owner_id: orgIds }, attributes: ['owner_id', 'name'] })).map((o) => [o.owner_id, o.name])) : {};
    // an owner whose cards run on activated link plans has no subscription of their own: show the plan their link gives them
    const cardSub = (u) => (u.subscriptions || []).find((x) => x.kind !== 'loyalty');
    const loySub = (u) => (u.subscriptions || []).find((x) => x.kind === 'loyalty');
    const noOwn = role === 'user' ? rows.filter((u) => !cardSub(u)).map((u) => u.id) : [];
    const viaLink = {}; const viaLoyalty = {};
    if (noOwn.length) {
      const ls = await require('../../models').ShortLink.findAll({ where: { user_id: noOwn, kind: 'vcard', plan_id: { [Op.ne]: null }, claimed_at: { [Op.ne]: null } }, include: [{ model: Plan, attributes: ['id', 'name', 'kind'] }], order: [['id', 'ASC']] });
      for (const l of ls) { // a loyalty plan on a link is the customer's loyalty plan, not their business-card plan
        if (!l.plan || (l.expires_at && new Date(l.expires_at) < new Date())) continue;
        const into = l.plan.kind === 'loyalty' ? viaLoyalty : viaLink;
        if (!into[l.user_id]) into[l.user_id] = l.plan;
      }
    }
    // organisation overview: users, cards, links, views and state of each organisation on the page
    const statOrgs = rows.filter((x) => x.is_organisation).map((x) => x.id); const ostat = {};
    if (statOrgs.length) {
      const X = require('../../models');
      const [mem, orgRows] = await Promise.all([User.findAll({ where: { organisation_id: statOrgs }, attributes: ['id', 'organisation_id'], raw: true }), Organisation.findAll({ where: { owner_id: statOrgs } })]);
      const ownerOf = {}; for (const m of mem) ownerOf[m.id] = m.organisation_id; for (const id of statOrgs) ownerOf[id] = id;
      const people = Object.keys(ownerOf).map(Number);
      const [cards, lks] = await Promise.all([X.Vcard.findAll({ where: { user_id: people }, attributes: ['user_id', 'views', 'status'] }), X.ShortLink.count({ where: { [Op.or]: [{ user_id: people }, { organisation_id: statOrgs }], kind: { [Op.ne]: null } }, group: ['user_id'] })]);
      for (const id of statOrgs) ostat[id] = { cards: 0, live_cards: 0, views: 0, links: 0 };
      for (const c of cards) { const s = ostat[ownerOf[c.user_id]]; if (s) { s.cards += 1; s.views += c.views || 0; if (c.status) s.live_cards += 1; } }
      for (const l of lks) { const s = ostat[ownerOf[l.user_id]]; if (s) s.links += l.count; }
      for (const o of orgRows) Object.assign(ostat[o.owner_id] || {}, { suspended: !!o.suspended, max_users: o.max_users || 0, max_cards: o.max_cards || 0, contract_renewal: o.contract_renewal, contact_person: o.contact_person });
    }
    const roleIds = role === 'admin' ? [...new Set(rows.map((u) => u.staff_role_id).filter(Boolean))] : [];
    const roleNames = roleIds.length ? Object.fromEntries((await StaffRole.findAll({ where: { id: roleIds }, attributes: ['id', 'name'] })).map((x) => [x.id, x.name])) : {};
    res.json(paged(rows.map((u) => ({
      ...u.toJSON(), vcards_count: byUser[u.id] || 0, ...(role === 'admin' ? { staff_role_name: u.staff_role_id ? roleNames[u.staff_role_id] || null : null } : { plan: cardSub(u)?.plan || viaLink[u.id] || null, plan_via_link: !cardSub(u) && !!viaLink[u.id], loyalty_plan: loySub(u)?.plan || viaLoyalty[u.id] || null }),
      members_count: u.is_organisation ? membersOf[u.id] || 0 : undefined, org_stats: u.is_organisation ? ostat[u.id] : undefined,
      organisation_name: u.organisation_id ? orgNames[u.organisation_id] || null : undefined,
    })), count, p));
  }));

  r.get('/:id', wrap(async (req, res) => {
    const user = await User.findOne({ where: { id: req.params.id, role: roleWhere } });
    if (!user) fail(404, 'Not found');
    const [vcards, subscription] = await Promise.all([
      Vcard.findAll({ where: { user_id: user.id }, attributes: ['id', 'name', 'url_alias', 'occupation', 'status', 'views', 'created_at'] }),
      subs.current(user.id),
    ]);
    const link_plans = (await require('../../models').ShortLink.findAll({ where: { user_id: user.id, kind: 'vcard', plan_id: { [Op.ne]: null }, claimed_at: { [Op.ne]: null } }, include: [{ model: Plan, attributes: ['id', 'name'] }], order: [['id', 'ASC']] }))
      .map((l) => ({ code: l.code, plan: l.plan?.name || null, expires_at: l.expires_at, expired: !!l.expires_at && new Date(l.expires_at) < new Date() }));
    let organisation = null;
    if (user.is_organisation) {
      const members = await User.findAll({ where: { organisation_id: user.id }, order: [['id', 'DESC']] });
      const profile = await org.profileOf(user);
      organisation = { ...(profile.toJSON ? profile.toJSON() : profile), members };
    } else if (user.organisation_id) {
      const owner = await User.findByPk(user.organisation_id, { attributes: ['id', 'first_name', 'last_name', 'email'] });
      organisation = { member_of: owner, name: (await Organisation.findOne({ where: { owner_id: user.organisation_id }, attributes: ['name'] }))?.name || owner?.fullName() };
    }
    const loyalty_subscription = await require('../../models').Subscription.findOne({ where: { user_id: user.id, kind: 'loyalty', status: 'active' }, order: [['id', 'DESC']] });
    const loyaltyPlan = loyalty_subscription ? await Plan.findByPk(loyalty_subscription.plan_id, { attributes: ['id', 'name'] }) : null;
    res.json({ data: { ...user.toJSON(), vcards, subscription, loyalty_subscription: loyalty_subscription ? { ...loyalty_subscription.toJSON(), plan: loyaltyPlan } : null, link_plans, organisation_profile: organisation } });
  }));

  r.post('/', upload, wrap(async (req, res) => {
    const isOrg = role === 'user' && toBool(req.body.is_organisation);
    validate(req.body, { first_name: 'required|max:100', last_name: 'max:100', email: 'required|email|max:191', password: 'min:6|max:100', ...(isOrg ? ORG_RULES : {}) });
    const invited = !req.body.password; // name + e-mail only: the person chooses their own password from an e-mailed link
    if (!invited && req.body.password !== req.body.password_confirmation) fail(422, 'Validation failed', { password_confirmation: 'Passwords do not match' });
    const email = String(req.body.email).toLowerCase().trim();
    if (await User.findOne({ where: { email } })) fail(422, 'Validation failed', { email: 'This e-mail is already registered' });
    const access = role === 'admin' ? await staffAccess(req.body) : {};
    const user = await User.create({
      ...(await normalisePhone(pick(req.body, ['first_name', 'last_name', 'contact', 'region_code']))), email, role: role === 'admin' ? (access.role || staffRole(req.body)) : 'user',
      permissions: role === 'admin' ? access.permissions ?? null : null, staff_role_id: role === 'admin' ? access.staff_role_id : null,
      is_active: req.body.is_active === undefined ? true : toBool(req.body.is_active),
      password: await bcrypt.hash(invited ? crypto.randomBytes(24).toString('hex') : String(req.body.password), 12), email_verified_at: invited ? null : new Date(), // an invited person verifies the address by opening the e-mailed link
      affiliate_code: crypto.randomBytes(5).toString('hex'), avatar: fileUrl('avatars', fileOf(req, 'avatar')),
      is_organisation: isOrg, company_role: isOrg ? 'owner' : null,
    });
    if (isOrg) {
      const o = await Organisation.create({ ...orgData(req.body), owner_id: user.id, logo: fileUrl('avatars', fileOf(req, 'logo')) || null });
      org.logEvent(user.id, req.user, 'organisation_created', `Organisation ${o.name} created with ${user.fullName()} as owner`);
    }
    if (role === 'user') {
      const plan = req.body.plan_id ? await Plan.findByPk(req.body.plan_id) : null;
      if (plan) await subs.activate(user.id, plan, { paymentType: 'admin' }); else await subs.assignDefaultPlan(user.id);
      await onboarding.defaultVcard(user, { force: true }); // every new user gets a card with a generated link, whatever the default-card setting says
    }
    audit(req, 'user.create', 'user', user.id, { role: user.role, organisation: isOrg || undefined });
    if (invited) {
      const link = await require('../../services/invite').send(user, { inviter: (await settings.get('app_name')) || 'Your administrator' });
      return res.status(201).json({ data: user, invite_url: link.url, invite_sent: link.sent, message: `${role === 'admin' ? 'Staff member' : isOrg ? 'Organisation' : 'User'} created. ${link.sent ? 'An e-mail invitation to choose a password was sent.' : 'E-mail is not set up, so share the invitation link with them.'}` });
    }
    // credentials e-mail (the password is only in the e-mail, never logged)
    mail.sendTemplate('welcome', email, { name: user.first_name, email, password: req.body.password, login_url: `${clientUrl}/login` })
      .catch((e) => console.error('mail error', e.message));
    res.status(201).json({ data: user, message: `${role === 'admin' ? 'Staff member' : isOrg ? 'Organisation' : 'User'} created successfully. Login details were e-mailed.` });
  }));

  /* sub admins only: the super admin can reset a lost authenticator (the person sets a new one at their next sign-in) or sign them out everywhere */
  if (role === 'admin') {
    r.post('/:id/reset-authenticator', wrap(async (req, res) => {
      const user = await User.scope('withSecrets').findOne({ where: { id: req.params.id, role: roleWhere } });
      if (!user) fail(404, 'Not found');
      await user.update({ two_factor_enabled: false, two_factor_secret: null, two_factor_recovery: [], token_version: (user.token_version || 0) + 1 });
      audit(req, 'user.reset_authenticator', 'user', user.id, {});
      mail.sendTemplate('security_notice', user.email, { name: user.first_name, what: 'Your authenticator app was reset by the super administrator. You will be asked to set up a new one the next time you sign in.' }).catch(() => {});
      res.json({ message: `${user.first_name}'s authenticator was reset and they were signed out. They set up a new one at their next sign-in.` });
    }));
    r.post('/:id/sign-out', wrap(async (req, res) => {
      const user = await User.scope('withSecrets').findOne({ where: { id: req.params.id, role: roleWhere } });
      if (!user) fail(404, 'Not found');
      await user.update({ token_version: (user.token_version || 0) + 1 });
      audit(req, 'user.force_sign_out', 'user', user.id, {});
      res.json({ message: `${user.first_name} was signed out of every device.` });
    }));
  }

  r.post('/:id/resend-invite', wrap(async (req, res) => {
    const user = await User.findOne({ where: { id: req.params.id, role: roleWhere } });
    if (!user) fail(404, 'Not found');
    const link = await require('../../services/invite').send(user, { inviter: (await settings.get('app_name')) || 'Your administrator' });
    audit(req, 'user.invite', 'user', user.id, {});
    res.json({ invite_url: link.url, invite_sent: link.sent, message: link.sent ? 'A new invitation was e-mailed' : 'Invitation link created. Share it with them.' });
  }));

  r.put('/:id', upload, wrap(async (req, res) => {
    const user = await User.findOne({ where: { id: req.params.id, role: roleWhere } });
    if (!user) fail(404, 'Not found');
    // an individual can be turned into an organisation (never a member of another one)
    const isOrg = role === 'user' && (user.is_organisation || (toBool(req.body.is_organisation) && !user.organisation_id));
    validate(req.body, { first_name: 'required|max:100', last_name: 'max:100', email: 'required|email|max:191', password: 'min:6|max:100', ...(isOrg && req.body.org_name !== undefined ? ORG_RULES : {}) });
    const email = String(req.body.email).toLowerCase().trim();
    if (email !== user.email && (await User.findOne({ where: { email } }))) fail(422, 'Validation failed', { email: 'This e-mail is already registered' });
    const data = { ...(await normalisePhone(pick(req.body, ['first_name', 'last_name', 'contact', 'region_code']))), email };
    if (req.body.is_active !== undefined) data.is_active = toBool(req.body.is_active);
    if (role === 'admin') {
      if (req.body.role !== undefined || req.body.permissions !== undefined || req.body.staff_role_id !== undefined) Object.assign(data, await staffAccess(req.body));
      if (data.role && data.role !== user.role) data.token_version = (user.token_version || 0) + 1;
    }
    if (req.body.password) {
      if (req.body.password !== req.body.password_confirmation) fail(422, 'Validation failed', { password_confirmation: 'Passwords do not match' });
      data.password = await bcrypt.hash(String(req.body.password), 12);
      data.token_version = (user.token_version || 0) + 1;
    }
    if (fileOf(req, 'avatar')) { removeFile(user.avatar); data.avatar = fileUrl('avatars', fileOf(req, 'avatar')); }
    if (isOrg && !user.is_organisation) Object.assign(data, { is_organisation: true, company_role: 'owner' });
    if (isOrg && req.body.org_name !== undefined) {
      const o = orgData(req.body);
      const row = await Organisation.findOne({ where: { owner_id: user.id } });
      if (fileOf(req, 'logo')) { if (row?.logo) removeFile(row.logo); o.logo = fileUrl('avatars', fileOf(req, 'logo')); }
      if (row) await row.update(o); else await Organisation.create({ ...o, owner_id: user.id });
      if (!user.is_organisation) org.logEvent(user.id, req.user, 'organisation_created', `${user.fullName()}'s account was turned into the organisation ${o.name}`);
      else org.logEvent(user.id, req.user, 'profile_updated', 'Company details updated by staff');
    }
    await user.update(data);
    audit(req, 'user.update', 'user', user.id, { fields: Object.keys(data).filter((k) => k !== 'password') });
    res.json({ data: user, message: 'Updated successfully' });
  }));

  r.patch('/:id/status', wrap(async (req, res) => {
    const user = await User.scope('withSecrets').findOne({ where: { id: req.params.id, role: roleWhere } });
    if (!user) fail(404, 'Not found');
    const active = toBool(req.body.is_active);
    // deactivation also kills existing sessions
    await user.update({ is_active: active, token_version: active ? user.token_version : (user.token_version || 0) + 1 });
    res.json({ message: active ? 'Activated successfully' : 'Deactivated successfully' });
  }));

  r.patch('/:id/verify-email', wrap(async (req, res) => {
    const user = await User.findOne({ where: { id: req.params.id, role: roleWhere } });
    if (!user) fail(404, 'Not found');
    await user.update({ email_verified_at: new Date() });
    res.json({ message: 'E-mail verified successfully' });
  }));

  r.delete('/:id', wrap(async (req, res) => {
    const user = await User.findOne({ where: { id: req.params.id, role: roleWhere } });
    if (!user) fail(404, 'Not found');
    if (user.id === req.user.id) fail(422, 'You cannot delete yourself');
    await Vcard.destroy({ where: { user_id: user.id } });
    if (user.is_organisation) {
      await User.update({ organisation_id: null, company_role: null, permissions: null, org_status: 'active', locked_fields: null }, { where: { organisation_id: user.id } });
      await Organisation.destroy({ where: { owner_id: user.id } });
    }
    await user.destroy();
    audit(req, 'user.delete', 'user', user.id, { email: user.email });
    res.json({ message: 'Deleted successfully' });
  }));

  if (role === 'user') {
    /* organisation journey + bulk import (super admin) */
    const ownerOf = async (id) => {
      const owner = await User.findOne({ where: { id, role: 'user', is_organisation: true } });
      if (!owner) fail(404, 'Organisation not found');
      return owner;
    };
    r.get('/:id/timeline', wrap(async (req, res) => res.json({ data: await org.timeline(await ownerOf(req.params.id)) })));
    /* promote an existing user to an organisation owner: no new account, no e-mail, no password, no plan */
    r.post('/:id/organisation/promote', wrap(async (req, res) => {
      const user = await User.findOne({ where: { id: req.params.id, role: 'user' } });
      if (!user) fail(404, 'User not found');
      if (user.is_organisation) fail(422, 'This user is already an organisation');
      if (user.organisation_id) fail(422, 'This user belongs to another organisation. Remove them from it first.');
      validate(req.body, { org_name: 'required|max:150' });
      await user.update({ is_organisation: true, company_role: 'owner' });
      await Organisation.create({ owner_id: user.id, name: String(req.body.org_name).trim().slice(0, 150), seats: 0 });
      org.logEvent(user.id, req.user, 'organisation_created', `${user.fullName()} was made the organisation ${String(req.body.org_name).trim()}`);
      audit(req, 'organisation.promote', 'user', user.id, {});
      res.status(201).json({ data: { id: user.id }, message: `${user.fullName()} is now the admin of ${String(req.body.org_name).trim()}` });
    }));
    /* put existing users into the organisation; they keep their own plan */
    r.post('/:id/organisation/assign', wrap(async (req, res) => {
      const owner = await ownerOf(req.params.id);
      const ids = [...new Set((Array.isArray(req.body.user_ids) ? req.body.user_ids : []).map(Number).filter(Boolean))];
      if (!ids.length) fail(422, 'Validation failed', { user_ids: 'Choose at least one user' });
      const room = await require('../../services/orgcontrol').usersLeft(owner);
      if (ids.length > room) fail(422, `This organisation can take ${room} more user(s). Raise its user limit first.`);
      const users = await User.findAll({ where: { id: ids, role: 'user', is_organisation: false, organisation_id: null } });
      if (users.length !== ids.length) fail(422, 'Validation failed', { user_ids: 'Only individual users can be assigned (not organisations, staff or members of another organisation)' });
      const company_role = org.ROLES.includes(req.body.company_role) ? req.body.company_role : 'member';
      await User.update({ organisation_id: owner.id, company_role, org_status: 'active', permissions: null }, { where: { id: ids } });
      org.logEvent(owner.id, req.user, 'member_added', `Assigned ${users.map((u) => u.fullName()).join(', ')} as ${company_role}`, { member_ids: ids });
      audit(req, 'organisation.assign', 'user', owner.id, { users: ids });
      res.json({ message: `${users.length} user(s) assigned to the organisation` });
    }));
    r.delete('/:id/organisation/members/:mid', wrap(async (req, res) => {
      const owner = await ownerOf(req.params.id);
      const m = await User.findOne({ where: { id: req.params.mid, organisation_id: owner.id } });
      if (!m) fail(404, 'User not found in this organisation');
      await m.update({ organisation_id: null, company_role: null, permissions: null, org_status: 'active', locked_fields: null });
      org.logEvent(owner.id, req.user, 'member_removed', `Removed ${m.fullName()} from the organisation`, { member_id: m.id });
      res.json({ message: 'User removed from the organisation' });
    }));
    /* delete the organisation: the admin and all its users become individual users again (accounts, plans and cards are kept) */
    /* staff controls: suspend, allowances, notes and contract (never shown to the organisation) */
    r.patch('/:id/organisation/control', wrap(async (req, res) => {
      const owner = await ownerOf(req.params.id);
      const row = await Organisation.findOne({ where: { owner_id: owner.id } });
      if (!row) fail(404, 'Organisation not found');
      const b = req.body; const data = {}; const oc = require('../../services/orgcontrol');
      const whole = (v, max) => { const n = parseInt(v, 10); return Number.isFinite(n) ? Math.max(0, Math.min(max, n)) : 0; };
      if (b.max_users !== undefined) data.max_users = whole(b.max_users, 100000);
      if (b.max_cards !== undefined) data.max_cards = whole(b.max_cards, 1000);
      if (b.notes !== undefined) data.notes = String(b.notes || '').slice(0, 5000) || null;
      if (b.contact_person !== undefined) data.contact_person = String(b.contact_person || '').slice(0, 150) || null;
      if (b.contract_renewal !== undefined) { const d = String(b.contract_renewal || ''); if (d && !/^\d{4}-\d{2}-\d{2}$/.test(d)) fail(422, 'Validation failed', { contract_renewal: 'Use a date like 2027-01-31' }); data.contract_renewal = d || null; }
      await row.update(data);
      if (b.suspended !== undefined && toBool(b.suspended) !== !!row.suspended) {
        await oc.setSuspended(owner, toBool(b.suspended));
        org.logEvent(owner.id, req.user, toBool(b.suspended) ? 'org_suspended' : 'org_reactivated', toBool(b.suspended) ? 'Organisation suspended: all its cards are offline' : 'Organisation reactivated: its cards are live again');
        audit(req, toBool(b.suspended) ? 'organisation.suspend' : 'organisation.reactivate', 'user', owner.id, {});
      }
      if (Object.keys(data).length) audit(req, 'organisation.control', 'user', owner.id, { fields: Object.keys(data) });
      res.json({ data: await row.reload(), message: 'Saved' });
    }));
    r.delete('/:id/organisation', wrap(async (req, res) => {
      const owner = await ownerOf(req.params.id);
      const name = (await Organisation.findOne({ where: { owner_id: owner.id } }))?.name || owner.fullName();
      await require('../../services/trash').recordDissolved(owner, req); // undoable from Recently deleted
      await org.dissolve(owner);
      org.logEvent(owner.id, req.user, 'organisation_deleted', `Organisation ${name} deleted; ${owner.fullName()} and its users are individual users again`);
      audit(req, 'organisation.delete', 'user', owner.id, { name });
      res.json({ message: `Organisation ${name} deleted. Its admin and users are individual users again.` });
    }));
    /* make another user of the organisation its admin; the old admin stays as a user (or leaves with keep_old=false) */
    r.post('/:id/organisation/transfer', wrap(async (req, res) => {
      const owner = await ownerOf(req.params.id);
      const next = await User.findOne({ where: { id: req.body.user_id || 0, organisation_id: owner.id } });
      if (!next) fail(422, 'Validation failed', { user_id: 'Choose a user of this organisation' });
      await org.transfer(owner, next, { keepOld: req.body.keep_old !== false && req.body.keep_old !== 'false' });
      org.logEvent(next.id, req.user, 'owner_changed', `${next.fullName()} is now the organisation admin (was ${owner.fullName()})`);
      audit(req, 'organisation.transfer', 'user', next.id, { from: owner.id });
      res.json({ data: { id: next.id }, message: `${next.fullName()} is now the organisation admin` });
    }));
    /* change a user's role in the organisation: member, supervisor, or manager (an admin of the organisation) */
    r.patch('/:id/organisation/members/:mid', wrap(async (req, res) => {
      const owner = await ownerOf(req.params.id);
      const m = await User.findOne({ where: { id: req.params.mid, organisation_id: owner.id } });
      if (!m) fail(404, 'User not found in this organisation');
      const company_role = org.ROLES.includes(req.body.company_role) ? req.body.company_role : fail(422, 'Validation failed', { company_role: 'Choose member, supervisor or admin' });
      await m.update({ company_role, permissions: null });
      org.logEvent(owner.id, req.user, 'role_changed', `${m.fullName()} is now ${company_role === 'manager' ? 'an admin (manager)' : `a ${company_role}`}`, { member_id: m.id });
      res.json({ message: 'Role changed' });
    }));
    /* links of the organisation: the super admin picks them from the generated links (those not given to another organisation) */
    const linkRow = (l, names) => ({ id: l.id, code: l.code, short_url: shortlinks.shortUrl(l.code), title: l.title, kind: l.kind, claimed_email: l.claimed_email || null, owner_name: l.user_id ? names[l.user_id] || null : null, selected: !!l.organisation_id });
    r.get('/:id/organisation/links', wrap(async (req, res) => {
      const owner = await ownerOf(req.params.id);
      const q = String(req.query.q || '').replace(/[%_\\]/g, '').trim().slice(0, 80);
      const where = { kind: { [Op.ne]: null }, [Op.and]: [{ [Op.or]: [{ organisation_id: null }, { organisation_id: owner.id }] }] };
      if (q) where[Op.and].push({ [Op.or]: ['code', 'title', 'claimed_email'].map((f) => ({ [f]: { [Op.like]: `%${q}%` } })) });
      const rows = await M.ShortLink.findAll({ where, order: [['organisation_id', 'DESC'], ['id', 'DESC']], limit: 300 });
      const names = await org.nameMap([...new Set(rows.map((l) => l.user_id).filter(Boolean))]);
      res.json({ data: rows.map((l) => linkRow(l, names)) });
    }));
    r.put('/:id/organisation/links', wrap(async (req, res) => {
      const owner = await ownerOf(req.params.id);
      const ids = [...new Set((Array.isArray(req.body.link_ids) ? req.body.link_ids : []).map(Number).filter(Boolean))].slice(0, 2000);
      const taken = ids.length ? await M.ShortLink.count({ where: { id: ids, organisation_id: { [Op.and]: [{ [Op.ne]: null }, { [Op.ne]: owner.id }] } } }) : 0;
      if (taken) fail(422, 'Validation failed', { link_ids: 'Some of these links already belong to another organisation' });
      await M.ShortLink.update({ organisation_id: null }, { where: { organisation_id: owner.id, ...(ids.length ? { id: { [Op.notIn]: ids } } : {}) } });
      if (ids.length) await M.ShortLink.update({ organisation_id: owner.id }, { where: { id: ids, kind: { [Op.ne]: null } } });
      org.logEvent(owner.id, req.user, 'links_changed', `The organisation now has ${ids.length} link(s)`, { link_ids: ids });
      audit(req, 'organisation.links', 'user', owner.id, { links: ids.length });
      res.json({ message: `${ids.length} link(s) belong to the organisation` });
    }));
    r.post('/:id/organisation/import', wrap(async (req, res) => {
      const owner = await ownerOf(req.params.id);
      const csv = String(req.body.csv || '');
      if (!csv.trim()) fail(422, 'Choose a CSV file');
      if (csv.length > 900 * 1024) fail(422, 'The file is too large (max 900 KB, about 10,000 rows)');
      const result = await org.importMembers(owner, csv, { notify: toBool(req.body.notify), defaultRole: org.ROLES.includes(req.body.default_role) ? req.body.default_role : 'member' });
      if (result.created.length) org.logEvent(owner.id, req.user, 'members_imported', `Imported ${result.created.length} user(s) from a CSV file: ${result.created.slice(0, 5).map((c) => c.name).join(', ')}${result.created.length > 5 ? '...' : ''}`, { member_ids: result.created.map((c) => c.id) });
      audit(req, 'organisation.import', 'user', owner.id, { created: result.created.length });
      res.json({ ...result, message: `${result.created.length} user(s) imported${result.errors.length ? `, ${result.errors.length} row(s) skipped` : ''}` });
    }));
  }
  /** the super admin sees the panel as this user (role 'user') or this staff member (admin role) does; the banner brings them back */
  if (role === 'user') {
    // give a user a plan (a business-card plan or a loyalty plan); only the same kind of plan they hold is replaced
    r.post('/:id/plan', wrap(async (req, res) => {
      const user = await User.findOne({ where: { id: req.params.id, role: 'user' } });
      if (!user) fail(404, 'Not found');
      const plan = await Plan.findByPk(req.body.plan_id);
      if (!plan) fail(422, 'Validation failed', { plan_id: 'Select a plan' });
      const sub = await subs.activate(user.id, plan, { paymentType: 'admin' });
      audit(req, 'user.plan', 'user', user.id, { plan: plan.name, kind: plan.kind });
      res.json({ message: `${plan.name} is now active for ${user.fullName()}`, data: sub });
    }));
  }
  r.post('/:id/impersonate', wrap(async (req, res) => {
    if (req.impersonator) fail(422, 'Go back to your own account first');
    const user = await User.scope('withSecrets').findOne({ where: { id: req.params.id, role: roleWhere } });
    if (!user) fail(404, 'Not found');
    if (!user.is_active) fail(422, role === 'admin' ? 'This staff member is deactivated' : 'This user is deactivated');
    if (role === 'user' && !org.canSignIn(user)) fail(422, `This user is ${user.org_status} by their organisation`);
    audit(req, role === 'admin' ? 'staff.impersonate' : 'user.impersonate', 'user', user.id, { name: user.fullName() });
    issueToken(res, req.user, IMP_COOKIE); // keep a fresh admin session to come back to: the old one may be nearly used up after a long stay as someone else
    issueToken(res, user);
    res.json({ message: `You are now logged in as ${user.fullName()}` });
  }));
  return r;
};
