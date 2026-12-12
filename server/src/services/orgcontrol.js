/*
 * Organisation control: groups, bulk actions, handing a user's work to a colleague, card defaults and approval, a team leaderboard,
 * an activity log, e-mailed reports, direct messages, a join link, and the staff controls (suspend, allowances, notes).
 * Routes: routes/user/orgcontrol.js (the organisation admin) and routes/admin/users.js (staff).
 */
const crypto = require('crypto');
const dayjs = require('dayjs');
const { Op } = require('sequelize');
const { clientUrl } = require('../config');
const mail = require('./mail');
const org = require('./organisation');

const M = () => require('../models');
const fullName = (u) => `${u.first_name} ${u.last_name || ''}`.trim() || u.email;
const esc = mail.esc;

/* ----------------------------------------------------------- limits */
/** how many more users the organisation may add (Infinity = no limit) */
async function usersLeft(owner) {
  const limit = await org.seatLimit(owner);
  return limit === Infinity ? Infinity : Math.max(0, limit - (await org.seatsUsed(owner)));
}
/** cards one user of the organisation may still create under the organisation's own card allowance (Infinity = the plan decides) */
async function cardsLeft(user) {
  if (!user.organisation_id) return Infinity;
  const o = await M().Organisation.findOne({ where: { owner_id: user.organisation_id }, attributes: ['max_cards'] });
  if (!o || !(o.max_cards > 0)) return Infinity;
  return Math.max(0, o.max_cards - (await M().Vcard.count({ where: { user_id: user.id } })));
}

/* ----------------------------------------------------------- card defaults */
const SECTION_KEYS = ['contact', 'social', 'services', 'gallery', 'testimonials', 'hours', 'qr', 'enquiry', 'about', 'links', 'products', 'appointments', 'blog', 'embeds', 'payments', 'map'];
function cleanDefaults(d = {}) {
  const out = { sections: {}, custom_links: [] };
  for (const k of SECTION_KEYS) if (d.sections && typeof d.sections[k] === 'boolean') out.sections[k] = d.sections[k];
  for (const l of (Array.isArray(d.custom_links) ? d.custom_links : []).slice(0, 12)) {
    const label = String(l?.label || '').trim().slice(0, 60); const url = String(l?.url || '').trim().slice(0, 500);
    if (label && /^https?:\/\//i.test(url)) out.custom_links.push({ label, url });
  }
  return out;
}
/** write the team's default sections and links onto one card (links already on the card are kept, not duplicated) */
async function defaultsToCard(card, o) {
  const d = cleanDefaults(o?.card_defaults); const data = {};
  if (Object.keys(d.sections).length) data.sections = { ...(card.sections || {}), ...d.sections };
  if (d.custom_links.length) {
    const have = new Set((Array.isArray(card.custom_links) ? card.custom_links : []).map((l) => l.url));
    data.custom_links = [...(Array.isArray(card.custom_links) ? card.custom_links : []), ...d.custom_links.filter((l) => !have.has(l.url))];
  }
  if (!Object.keys(data).length) return false;
  await card.update(data); return true;
}
async function applyDefaults(owner) {
  const o = await M().Organisation.findOne({ where: { owner_id: owner.id } });
  if (!o) return 0;
  const ids = (await M().User.findAll({ where: { organisation_id: owner.id }, attributes: ['id'], raw: true })).map((u) => u.id);
  let n = 0;
  if (ids.length) for (const c of await M().Vcard.findAll({ where: { user_id: ids } })) if (await defaultsToCard(c, o)) n += 1;
  return n;
}

/* ----------------------------------------------------------- hand over */
/** move cards (with their leads), links and short links of one user to another user of the same organisation */
async function handOver(owner, from, to) {
  const X = M();
  const [cards, links] = await X.sequelize.transaction(async (transaction) => {
    const c = await X.Vcard.update({ user_id: to.id }, { where: { user_id: from.id }, transaction });
    const l = await X.ShortLink.update({ user_id: to.id }, { where: { user_id: from.id }, transaction });
    return [c[0], l[0]];
  });
  return { cards, links };
}

/* ----------------------------------------------------------- bulk */
const BULK = ['lock', 'unlock', 'block', 'activate', 'deactivate', 'role', 'group', 'remove'];

/* ----------------------------------------------------------- status of cards */
function cardStatus(cards) {
  if (!cards.length) return 'none';
  if (cards.some((c) => c.approval === 'pending')) return 'pending';
  const live = cards.filter((c) => c.status);
  if (!live.length) return 'unpublished';
  const thin = (c) => !c.profile_image || !(c.occupation || c.job_title) || !(c.phone || c.email) || !c.description;
  return live.every(thin) ? 'incomplete' : 'ok';
}
async function cardStatuses(memberIds) {
  const rows = memberIds.length ? await M().Vcard.findAll({ where: { user_id: memberIds }, attributes: ['id', 'user_id', 'status', 'approval', 'profile_image', 'occupation', 'job_title', 'phone', 'email', 'description', 'views'] }) : [];
  const by = {}; for (const c of rows) (by[c.user_id] ||= []).push(c);
  return Object.fromEntries(memberIds.map((id) => [id, { status: cardStatus(by[id] || []), cards: (by[id] || []).length, views: (by[id] || []).reduce((a, c) => a + (c.views || 0), 0) }]));
}

/* ----------------------------------------------------------- leaderboard */
async function leaderboard(owner, { days = 30 } = {}) {
  const X = M();
  const members = await X.User.findAll({ where: { [Op.or]: [{ organisation_id: owner.id }, { id: owner.id }] }, attributes: ['id', 'first_name', 'last_name', 'email', 'org_group', 'is_active', 'org_status', 'last_login_at'] });
  const ids = members.map((m) => m.id);
  const cards = ids.length ? await X.Vcard.findAll({ where: { user_id: ids }, attributes: ['id', 'user_id', 'views'] }) : [];
  const owns = {}; const cardIds = [];
  for (const c of cards) { (owns[c.user_id] ||= []).push(c); cardIds.push(c.id); }
  const since = dayjs().subtract(days, 'day').toDate();
  const [viewRows, leadRows] = cardIds.length ? await Promise.all([
    X.VcardView.count({ where: { vcard_id: cardIds, created_at: { [Op.gte]: since } }, group: ['vcard_id'] }),
    X.VcardEnquiry.count({ where: { vcard_id: cardIds, created_at: { [Op.gte]: since } }, group: ['vcard_id'] }),
  ]) : [[], []];
  const v = Object.fromEntries(viewRows.map((r) => [r.vcard_id, r.count])); const l = Object.fromEntries(leadRows.map((r) => [r.vcard_id, r.count]));
  const rows = members.map((m) => {
    const mine = owns[m.id] || [];
    return { id: m.id, name: fullName(m), email: m.email, group: m.org_group || null, is_owner: m.id === owner.id, cards: mine.length, views: mine.reduce((a, c) => a + (v[c.id] || 0), 0), leads: mine.reduce((a, c) => a + (l[c.id] || 0), 0), total_views: mine.reduce((a, c) => a + (c.views || 0), 0), last_login_at: m.last_login_at };
  });
  rows.sort((a, b) => (b.views + b.leads * 5) - (a.views + a.leads * 5) || a.name.localeCompare(b.name));
  return { days, rows: rows.map((r, i) => ({ rank: i + 1, ...r })) };
}

/* ----------------------------------------------------------- messages */
async function message(owner, actor, { users, subject, body }) {
  const o = await org.profileOf(owner);
  let sent = 0;
  for (const u of users) {
    try { await mail.send({ to: u.email, subject, html: `<p>Hello ${esc(u.first_name)},</p><div>${body}</div><p style="color:#777;font-size:12px">Message from ${esc(o.name)}</p>` }); sent += 1; } catch (e) { console.error('[org message]', e.message); }
  }
  await org.logEvent(owner.id, actor, 'message_sent', `Sent "${subject}" to ${users.length} user(s)`, { user_ids: users.map((u) => u.id) });
  return sent;
}
/** ask users whose card is missing or incomplete to finish it */
async function nudge(owner, actor, userIds) {
  const o = await org.profileOf(owner);
  const members = await M().User.findAll({ where: { id: userIds, organisation_id: owner.id } });
  const st = await cardStatuses(members.map((m) => m.id));
  let sent = 0;
  for (const m of members) {
    if (!['none', 'incomplete', 'unpublished'].includes(st[m.id].status)) continue;
    const what = { none: 'You do not have a digital card yet', incomplete: 'Your digital card is not complete yet', unpublished: 'Your digital card is not published yet' }[st[m.id].status];
    try { await mail.send({ to: m.email, subject: `Please finish your digital card (${o.name})`, html: `<p>Hello ${esc(m.first_name)},</p><p>${what}. Please sign in and add your photo, job title, contact details and a short description.</p><p><a href="${esc(clientUrl)}/login">Sign in</a></p>` }); sent += 1; } catch (e) { console.error('[org nudge]', e.message); }
  }
  await org.logEvent(owner.id, actor, 'nudge_sent', `Reminded ${sent} user(s) to finish their card`);
  return sent;
}

/* ----------------------------------------------------------- reports */
async function reportHtml(owner, days) {
  const o = await org.profileOf(owner); const lb = await leaderboard(owner, { days });
  const total = (k) => lb.rows.reduce((a, r) => a + r[k], 0);
  const top = lb.rows.slice(0, 5).map((r) => `<tr><td style="padding:6px 10px">${r.rank}. ${esc(r.name)}</td><td style="padding:6px 10px;text-align:right">${r.views}</td><td style="padding:6px 10px;text-align:right">${r.leads}</td></tr>`).join('');
  return `<p>Here is the summary of <b>${esc(o.name)}</b> for the last ${days} days.</p>
<p><b>${lb.rows.length}</b> people · <b>${total('cards')}</b> cards · <b>${total('views')}</b> views · <b>${total('leads')}</b> leads</p>
<table style="border-collapse:collapse;width:100%"><tr style="background:#f3f3fb"><th align="left" style="padding:6px 10px">Top people</th><th style="padding:6px 10px">Views</th><th style="padding:6px 10px">Leads</th></tr>${top}</table>
<p><a href="${esc(clientUrl)}/user/organisation">Open the organisation</a></p>`;
}
async function sendReport(owner) {
  const o = await org.profileOf(owner);
  const days = o.report_frequency === 'monthly' ? 30 : 7;
  await mail.send({ to: owner.email, subject: `${o.name}: ${days === 7 ? 'weekly' : 'monthly'} report`, html: await reportHtml(owner, days) });
  await M().Organisation.update({ last_report_at: new Date() }, { where: { owner_id: owner.id } });
}
/** the hourly job: send the reports that are due */
async function sendDueReports() {
  const X = M(); const now = dayjs();
  const rows = await X.Organisation.findAll({ where: { report_frequency: { [Op.in]: ['weekly', 'monthly'] }, suspended: false } });
  for (const o of rows) {
    const gap = o.report_frequency === 'monthly' ? 30 : 7;
    if (o.last_report_at && now.diff(dayjs(o.last_report_at), 'day', true) < gap - 0.04) continue;
    const owner = await X.User.findByPk(o.owner_id);
    if (owner && owner.is_active) { try { await sendReport(owner); } catch (e) { console.error('[org report]', e.message); } }
  }
}

/* ----------------------------------------------------------- join link */
const newInviteCode = () => crypto.randomBytes(9).toString('base64url');
const joinUrl = (code) => `${clientUrl}/join/${code}`;

/* ----------------------------------------------------------- suspend */
/** staff switch: every card of the organisation (owner's and users') goes offline, or comes back */
async function setSuspended(owner, on) {
  const X = M();
  await X.sequelize.transaction(async (transaction) => {
    await X.Organisation.update({ suspended: !!on }, { where: { owner_id: owner.id }, transaction });
    await X.User.update({ org_suspended: !!on }, { where: { [Op.or]: [{ id: owner.id }, { organisation_id: owner.id }] }, transaction });
  });
}

module.exports = { usersLeft, cardsLeft, SECTION_KEYS, cleanDefaults, defaultsToCard, applyDefaults, handOver, BULK, cardStatus, cardStatuses, leaderboard, message, nudge, reportHtml, sendReport, sendDueReports, newInviteCode, joinUrl, setSuspended, fullName };
