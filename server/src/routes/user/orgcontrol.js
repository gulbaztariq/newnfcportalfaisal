/* Organisation control for the organisation admin (and managers with the "members" permission): groups, bulk actions, hand-over,
 * card defaults, approvals, join link, leaderboard, activity, messages, reports. See services/orgcontrol.js. */
const express = require('express');
const bcrypt = require('bcryptjs');
const { Op } = require('sequelize');
const M = require('../../models');
const { wrap, fail, validate, toBool } = require('../../utils/http');
const org = require('../../services/organisation');
const oc = require('../../services/orgcontrol');
const perms = require('../../services/permissions');
const sanitizeHtml = require('sanitize-html');

const r = express.Router();
const ownerOf = (req) => { if (!req.user.is_organisation) fail(403, 'Only organisation accounts can manage members'); return req.user; };
const actorOf = (req) => req.actor || req.user;
const idList = (v) => [...new Set((Array.isArray(v) ? v : []).map(Number).filter(Boolean))].slice(0, 2000);
const text = (h) => sanitizeHtml(String(h || ''), { allowedTags: ['b', 'i', 'u', 'p', 'br', 'a', 'ul', 'ol', 'li', 'strong', 'em'], allowedAttributes: { a: ['href'] }, allowedSchemes: ['http', 'https', 'mailto', 'tel'] });
/** a manager may not touch the owner or other managers */
const touchable = (req, m) => !(req.actor && (m.company_role === 'manager' || m.id === req.actor.id));

/* ------------------------------------------------------------ groups */
r.get('/organisation/groups', wrap(async (req, res) => {
  const owner = ownerOf(req);
  const rows = await M.User.findAll({ where: { organisation_id: owner.id, org_group: { [Op.ne]: null } }, attributes: ['org_group'], group: ['org_group'], raw: true });
  res.json({ data: rows.map((x) => x.org_group).filter(Boolean).sort() });
}));

/* ------------------------------------------------------------ bulk actions */
r.post('/organisation/members/bulk', wrap(async (req, res) => {
  const owner = ownerOf(req);
  const action = String(req.body.action || '');
  if (!oc.BULK.includes(action)) fail(422, 'Validation failed', { action: 'Unknown action' });
  const ids = idList(req.body.ids);
  if (!ids.length) fail(422, 'Validation failed', { ids: 'Choose at least one user' });
  const all = await M.User.findAll({ where: { id: ids, organisation_id: owner.id } });
  const rows = all.filter((m) => touchable(req, m));
  if (!rows.length) fail(422, 'Validation failed', { ids: 'None of these users can be changed by you' });
  const rid = rows.map((m) => m.id);
  const value = req.body.value;
  const bump = { token_version: M.sequelize.literal('COALESCE(token_version, 0) + 1') };
  if (action === 'lock' || action === 'block') await M.User.update({ org_status: action === 'lock' ? 'locked' : 'blocked', ...bump }, { where: { id: rid } });
  else if (action === 'unlock') await M.User.update({ org_status: 'active' }, { where: { id: rid } });
  else if (action === 'deactivate') await M.User.update({ is_active: false, ...bump }, { where: { id: rid } });
  else if (action === 'activate') await M.User.update({ is_active: true }, { where: { id: rid } });
  else if (action === 'role') {
    if (!['member', 'supervisor', 'manager'].includes(value)) fail(422, 'Validation failed', { value: 'Choose a role' });
    if (req.actor && value === 'manager') fail(403, 'Only the organisation owner can make someone a manager');
    await M.User.update({ company_role: value, permissions: null, ...bump }, { where: { id: rid } });
  } else if (action === 'group') await M.User.update({ org_group: String(value || '').trim().slice(0, 60) || null }, { where: { id: rid } });
  else if (action === 'remove') {
    await M.Vcard.destroy({ where: { user_id: rid } });
    await M.User.destroy({ where: { id: rid } });
  }
  const label = { lock: 'Locked', unlock: 'Unlocked', block: 'Blocked', deactivate: 'Deactivated', activate: 'Reactivated', role: `Set the ${value} role for`, group: `Moved to group "${value || 'none'}":`, remove: 'Removed' }[action];
  await org.logEvent(owner.id, actorOf(req), `bulk_${action}`, `${label} ${rows.length} user(s)`, { member_ids: rid });
  res.json({ data: { changed: rows.length, skipped: ids.length - rows.length }, message: `${label} ${rows.length} user(s)${ids.length > rows.length ? ` (${ids.length - rows.length} skipped)` : ''}` });
}));

/* ------------------------------------------------------------ group of one user */
r.patch('/organisation/members/:mid/group', wrap(async (req, res) => {
  const owner = ownerOf(req);
  const m = await M.User.findOne({ where: { id: req.params.mid, organisation_id: owner.id } });
  if (!m || !touchable(req, m)) fail(404, 'User not found');
  await m.update({ org_group: String(req.body.group || '').trim().slice(0, 60) || null });
  res.json({ message: 'Group saved' });
}));

/* ------------------------------------------------------------ hand over cards and links to a colleague */
r.post('/organisation/members/:mid/handover', wrap(async (req, res) => {
  const owner = ownerOf(req);
  const from = await M.User.findOne({ where: { id: req.params.mid, organisation_id: owner.id } });
  if (!from || !touchable(req, from)) fail(404, 'User not found');
  const to = await M.User.findOne({ where: { id: req.body.to_user_id || 0, [Op.or]: [{ organisation_id: owner.id }, { id: owner.id }] } });
  if (!to) fail(422, 'Validation failed', { to_user_id: 'Choose a user of this organisation' });
  if (to.id === from.id) fail(422, 'Validation failed', { to_user_id: 'Choose a different user' });
  const moved = await oc.handOver(owner, from, to);
  if (toBool(req.body.deactivate)) await from.update({ is_active: false, token_version: (from.token_version || 0) + 1 });
  await org.logEvent(owner.id, actorOf(req), 'handover', `Moved ${moved.cards} card(s) and ${moved.links} link(s) from ${from.fullName()} to ${to.fullName()}${toBool(req.body.deactivate) ? ' and deactivated them' : ''}`, { from: from.id, to: to.id });
  res.json({ data: moved, message: `${moved.cards} card(s) and ${moved.links} link(s) moved to ${to.fullName()}` });
}));

/* ------------------------------------------------------------ card status of every user */
r.get('/organisation/card-status', wrap(async (req, res) => {
  const owner = ownerOf(req);
  const ids = (await M.User.findAll({ where: { organisation_id: owner.id }, attributes: ['id'], raw: true })).map((u) => u.id);
  res.json({ data: await oc.cardStatuses(ids) });
}));
r.post('/organisation/nudge', wrap(async (req, res) => {
  const owner = ownerOf(req);
  const sent = await oc.nudge(owner, actorOf(req), idList(req.body.ids));
  res.json({ data: { sent }, message: sent ? `Reminder sent to ${sent} user(s)` : 'Nobody needs a reminder' });
}));

/* ------------------------------------------------------------ team settings: defaults, approval, report, join link */
const settingsOf = async (owner) => {
  const o = await org.profileOf(owner);
  return { card_defaults: oc.cleanDefaults(o.card_defaults), require_approval: !!o.require_approval, report_frequency: o.report_frequency || 'off', join_url: o.invite_code ? oc.joinUrl(o.invite_code) : null, section_keys: oc.SECTION_KEYS };
};
r.get('/organisation/settings', wrap(async (req, res) => res.json({ data: await settingsOf(ownerOf(req)) })));
r.put('/organisation/settings', wrap(async (req, res) => {
  const owner = ownerOf(req);
  if (req.actor) fail(403, 'Only the organisation owner can change these settings');
  const row = await M.Organisation.findOne({ where: { owner_id: owner.id } });
  if (!row) fail(404, 'Organisation not found');
  const data = {};
  if (req.body.card_defaults !== undefined) data.card_defaults = oc.cleanDefaults(req.body.card_defaults);
  if (req.body.require_approval !== undefined) data.require_approval = toBool(req.body.require_approval);
  if (req.body.report_frequency !== undefined) { if (!['off', 'weekly', 'monthly'].includes(req.body.report_frequency)) fail(422, 'Validation failed', { report_frequency: 'Choose off, weekly or monthly' }); data.report_frequency = req.body.report_frequency; }
  await row.update(data);
  await org.logEvent(owner.id, actorOf(req), 'settings_changed', `Changed the team settings (${Object.keys(data).join(', ')})`);
  res.json({ data: await settingsOf(owner), message: 'Settings saved' });
}));
r.post('/organisation/defaults/apply', wrap(async (req, res) => {
  const owner = ownerOf(req);
  if (req.actor) fail(403, 'Only the organisation owner can do this');
  const n = await oc.applyDefaults(owner);
  await org.logEvent(owner.id, actorOf(req), 'defaults_applied', `Applied the default sections and links to ${n} card(s)`);
  res.json({ data: { cards: n }, message: `Applied to ${n} card(s)` });
}));
r.post('/organisation/join-link', wrap(async (req, res) => {
  const owner = ownerOf(req);
  if (req.actor) fail(403, 'Only the organisation owner can change the join link');
  const row = await M.Organisation.findOne({ where: { owner_id: owner.id } });
  if (!row) fail(404, 'Organisation not found');
  const code = req.body.off ? null : oc.newInviteCode();
  await row.update({ invite_code: code });
  await org.logEvent(owner.id, actorOf(req), 'join_link', code ? 'Created a new join link' : 'Switched the join link off');
  res.json({ data: { join_url: code ? oc.joinUrl(code) : null }, message: code ? 'Join link ready' : 'Join link switched off' });
}));
r.post('/organisation/report/send', wrap(async (req, res) => {
  const owner = ownerOf(req);
  await oc.sendReport(owner);
  res.json({ message: `Report sent to ${owner.email}` });
}));

/* ------------------------------------------------------------ approvals: new cards and people who used the join link */
r.get('/organisation/approvals', wrap(async (req, res) => {
  const owner = ownerOf(req);
  const members = await M.User.findAll({ where: { organisation_id: owner.id }, attributes: ['id', 'first_name', 'last_name', 'email', 'org_status', 'created_at'] });
  const byId = Object.fromEntries(members.map((m) => [m.id, m]));
  const cards = await M.Vcard.findAll({ where: { user_id: members.map((m) => m.id), approval: 'pending' }, attributes: ['id', 'name', 'url_alias', 'user_id', 'created_at'], order: [['id', 'DESC']] });
  res.json({
    data: {
      people: members.filter((m) => m.org_status === 'pending').map((m) => ({ id: m.id, name: oc.fullName(m), email: m.email, created_at: m.created_at })),
      cards: cards.map((c) => ({ id: c.id, name: c.name, url_alias: c.url_alias, user: byId[c.user_id] ? oc.fullName(byId[c.user_id]) : null, created_at: c.created_at })),
    },
  });
}));
r.post('/organisation/approvals/people/:mid', wrap(async (req, res) => {
  const owner = ownerOf(req);
  const m = await M.User.findOne({ where: { id: req.params.mid, organisation_id: owner.id, org_status: 'pending' } });
  if (!m) fail(404, 'Request not found');
  if (req.body.action === 'reject') { await M.Vcard.destroy({ where: { user_id: m.id } }); await m.destroy(); await org.logEvent(owner.id, actorOf(req), 'join_rejected', `Rejected the join request of ${m.email}`); return res.json({ message: 'Request rejected' }); }
  await m.update({ org_status: 'active' });
  require('../../services/mail').send({ to: m.email, subject: 'Your request was approved', html: `<p>Hello ${m.first_name}, you can now sign in with the e-mail and password you chose.</p>` }).catch(() => {});
  await org.logEvent(owner.id, actorOf(req), 'join_approved', `Approved ${m.fullName()} (${m.email})`);
  res.json({ message: `${m.fullName()} can now sign in` });
}));
r.post('/organisation/approvals/cards/:id', wrap(async (req, res) => {
  const owner = ownerOf(req);
  const ids = (await M.User.findAll({ where: { organisation_id: owner.id }, attributes: ['id'], raw: true })).map((u) => u.id);
  const c = await M.Vcard.findOne({ where: { id: req.params.id, user_id: ids, approval: 'pending' } });
  if (!c) fail(404, 'Card not found');
  if (req.body.action === 'reject') { await c.update({ approval: 'rejected', status: false }); await org.logEvent(owner.id, actorOf(req), 'card_rejected', `Rejected the card "${c.name}"`, { vcard_id: c.id }); return res.json({ message: 'Card rejected (it stays hidden)' }); }
  await c.update({ approval: null, status: true });
  await org.logEvent(owner.id, actorOf(req), 'card_approved', `Approved the card "${c.name}"`, { vcard_id: c.id });
  res.json({ message: 'Card approved and live' });
}));

/* ------------------------------------------------------------ leaderboard and activity */
r.get('/organisation/leaderboard', wrap(async (req, res) => {
  const days = [7, 30, 90, 365].includes(Number(req.query.days)) ? Number(req.query.days) : 30;
  res.json({ data: await oc.leaderboard(ownerOf(req), { days }) });
}));
r.get('/organisation/activity', wrap(async (req, res) => {
  const owner = ownerOf(req);
  const where = { owner_id: owner.id };
  if (req.query.user_id) where.actor_id = Number(req.query.user_id) || 0;
  if (req.query.kind === 'users') where.actor_kind = { [Op.in]: ['member', 'supervisor', 'manager'] };
  else if (req.query.kind === 'admin') where.actor_kind = { [Op.in]: ['owner', 'staff'] };
  const range = {};
  if (req.query.from && /^\d{4}-\d{2}-\d{2}$/.test(req.query.from)) range[Op.gte] = new Date(`${req.query.from}T00:00:00`);
  if (req.query.to && /^\d{4}-\d{2}-\d{2}$/.test(req.query.to)) range[Op.lte] = new Date(`${req.query.to}T23:59:59`);
  if (Reflect.ownKeys(range).length) where.created_at = range;
  const rows = await M.OrganisationEvent.findAll({ where, order: [['id', 'DESC']], limit: 300 });
  res.json({ data: rows.map((e) => ({ id: e.id, type: e.type, message: e.message, actor_id: e.actor_id, actor_name: e.actor_name, actor_kind: e.actor_kind, created_at: e.created_at })) });
}));

/* ------------------------------------------------------------ read receipts of an announcement */
r.get('/organisation/announcements/:aid/reads', wrap(async (req, res) => {
  const owner = ownerOf(req);
  const a = await M.Announcement.findOne({ where: { id: req.params.aid, audience: 'organisation', organisation_id: owner.id } });
  if (!a) fail(404, 'Not found');
  const [members, reads] = await Promise.all([
    M.User.findAll({ where: { organisation_id: owner.id }, attributes: ['id', 'first_name', 'last_name', 'email'] }),
    M.AnnouncementRead.findAll({ where: { announcement_id: a.id }, attributes: ['user_id', 'created_at'] }),
  ]);
  const seen = Object.fromEntries(reads.map((x) => [x.user_id, x.created_at]));
  res.json({ data: members.map((m) => ({ id: m.id, name: oc.fullName(m), email: m.email, seen_at: seen[m.id] || null })).sort((x, y) => (x.seen_at ? 1 : 0) - (y.seen_at ? 1 : 0) || x.name.localeCompare(y.name)) });
}));

/* ------------------------------------------------------------ direct message to users or a group */
r.post('/organisation/message', wrap(async (req, res) => {
  const owner = ownerOf(req);
  validate(req.body, { subject: 'required|max:200', body: 'required' });
  const body = text(req.body.body);
  if (!body.replace(/<[^>]*>/g, '').trim()) fail(422, 'Validation failed', { body: 'Write a message' });
  const where = { organisation_id: owner.id, is_active: true };
  const ids = idList(req.body.user_ids);
  if (ids.length) where.id = ids; else if (req.body.group) where.org_group = String(req.body.group); else fail(422, 'Validation failed', { user_ids: 'Choose users or a group' });
  const users = await M.User.findAll({ where });
  if (!users.length) fail(422, 'Validation failed', { user_ids: 'Nobody to send to' });
  const sent = await oc.message(owner, actorOf(req), { users, subject: String(req.body.subject).trim(), body });
  res.json({ data: { sent }, message: `Message sent to ${sent} user(s)` });
}));

module.exports = r;
