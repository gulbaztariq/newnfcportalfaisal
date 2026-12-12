/* Adding a person with only a name and an e-mail: they get a link, choose their password, then sign in. */
const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { boot, client, makeUser, outbox, settings, M, setMail } = require('./helpers');
const subs = require('../src/services/subscription');

let ctx; let seq = 0;
before(async () => { ctx = await boot(); });
after(async () => { ctx.server.close(); await M.sequelize.close(); });
beforeEach(async () => { outbox.length = 0; setMail({ configured: true, fails: false }); await settings.set({ login_otp_enable: '0', enforce_2fa_staff: '0' }); });

const tokenOf = (url) => new URL(url).searchParams.get('token');
const login = (email, password) => client(ctx.base).post('/api/auth/login', { email, password });

async function setPassword(inviteUrl, password) {
  const u = new URL(inviteUrl);
  assert.equal(u.searchParams.get('invite'), '1');
  return client(ctx.base).post('/api/auth/reset-password', { email: u.searchParams.get('email'), token: tokenOf(inviteUrl), password, password_confirmation: password });
}

test('admin adds a user with only a name and an e-mail: invitation mailed, user sets a password and signs in', async () => {
  const admin = await makeUser({ role: 'super_admin' }); const c = client(ctx.base);
  assert.equal((await c.post('/api/auth/login', { email: admin.email, password: 'Passw0rd!x' })).status, 200);
  const email = `invitee_${++seq}@example.test`;
  const r = await c.post('/api/admin/users', { first_name: 'Sarah', email });
  assert.equal(r.status, 201, r.text); assert.ok(r.body.invite_url); assert.equal(r.body.invite_sent, true);
  const mail = outbox.find((m) => m.key === 'invite'); assert.ok(mail, 'invitation e-mail'); assert.equal(mail.to, email); assert.equal(mail.values.invite_url, r.body.invite_url);
  assert.ok(!outbox.some((m) => m.key === 'welcome'), 'no password e-mail');
  assert.equal((await login(email, 'anything')).status, 422, 'cannot sign in before choosing a password');
  assert.equal((await setPassword(r.body.invite_url, 'short')).status, 422, 'weak password refused');
  assert.equal((await setPassword(r.body.invite_url, 'My-Own-Pass-77')).status, 200);
  assert.equal((await login(email, 'My-Own-Pass-77')).status, 200, 'signs in with the chosen password');
  assert.equal((await setPassword(r.body.invite_url, 'Another-Pass-88')).status, 422, 'the link works once');
  const u = await M.User.findOne({ where: { email } }); assert.ok(u.email_verified_at); assert.ok(u.is_active);
});

test('invitation links expire, and "resend invite" issues a fresh one that replaces the old', async () => {
  const admin = await makeUser({ role: 'super_admin' }); const c = client(ctx.base);
  await c.post('/api/auth/login', { email: admin.email, password: 'Passw0rd!x' });
  const email = `invitee_${++seq}@example.test`;
  const first = (await c.post('/api/admin/users', { first_name: 'Ana', email })).body;
  await M.User.update({ reset_expires_at: new Date(Date.now() - 1000) }, { where: { email } });
  assert.equal((await setPassword(first.invite_url, 'My-Own-Pass-77')).status, 422, 'expired');
  const u = await M.User.findOne({ where: { email } });
  const again = await c.post(`/api/admin/users/${u.id}/resend-invite`);
  assert.equal(again.status, 200); assert.ok(again.body.invite_url); assert.notEqual(tokenOf(again.body.invite_url), tokenOf(first.invite_url));
  assert.equal((await setPassword(first.invite_url, 'My-Own-Pass-77')).status, 422, 'old link is dead');
  assert.equal((await setPassword(again.body.invite_url, 'My-Own-Pass-77')).status, 200);
});

test('when e-mail is not configured the invitation link still comes back so it can be shared', async () => {
  const admin = await makeUser({ role: 'super_admin' }); const c = client(ctx.base);
  await c.post('/api/auth/login', { email: admin.email, password: 'Passw0rd!x' });
  setMail({ fails: true });
  const r = await c.post('/api/admin/users', { first_name: 'Noor', email: `invitee_${++seq}@example.test` });
  assert.equal(r.status, 201); assert.equal(r.body.invite_sent, false); assert.ok(r.body.invite_url); assert.match(r.body.message, /share/i);
});

test('an admin can still set a password by hand (no invitation then)', async () => {
  const admin = await makeUser({ role: 'super_admin' }); const c = client(ctx.base);
  await c.post('/api/auth/login', { email: admin.email, password: 'Passw0rd!x' });
  const email = `invitee_${++seq}@example.test`;
  const r = await c.post('/api/admin/users', { first_name: 'Ben', last_name: 'Ali', email, password: 'Typed-Pass-99', password_confirmation: 'Typed-Pass-99' });
  assert.equal(r.status, 201); assert.equal(r.body.invite_url, undefined); assert.ok(outbox.some((m) => m.key === 'welcome'));
  assert.equal((await login(email, 'Typed-Pass-99')).status, 200);
});

test('company owner adds a member with a name and e-mail: member gets an invitation, owner can copy the link and resend it', async () => {
  const owner = await makeUser({ is_organisation: true, company_role: 'owner' });
  const plan = await M.Plan.create({ name: `Inv plan ${++seq}`, price: 1, frequency: 'yearly', no_of_vcards: 10, no_of_organization_users: 5, custom_duration_days: 365, features: { organisation: true } });
  await subs.activate(owner.id, plan); await M.Organisation.create({ owner_id: owner.id, name: 'Acme Co', seats: 5 });
  const c = client(ctx.base); assert.equal((await c.post('/api/auth/login', { email: owner.email, password: 'Passw0rd!x' })).status, 200);
  const email = `member_${++seq}@example.test`;
  const r = await c.post('/api/user/organisation/members', { first_name: 'Maya', email });
  assert.equal(r.status, 201, r.text); assert.ok(r.body.invite_url); assert.equal(r.body.password, null); assert.equal(r.body.invite_sent, true);
  const mail = outbox.find((m) => m.key === 'invite'); assert.equal(mail.values.inviter, 'Acme Co');
  assert.equal((await setPassword(r.body.invite_url, 'Member-Pass-55')).status, 200);
  assert.equal((await login(email, 'Member-Pass-55')).status, 200);
  const m = await M.User.findOne({ where: { email } }); assert.equal(m.organisation_id, owner.id);
  const quiet = await c.post('/api/user/organisation/members', { first_name: 'Quinn', email: `member_${++seq}@example.test`, notify: false });
  assert.ok(quiet.body.invite_url); assert.ok(!outbox.some((x) => x.to === quiet.body.data.email), 'notify off: nothing mailed');
  const again = await c.post(`/api/user/organisation/members/${quiet.body.data.id}/resend-invite`);
  assert.equal(again.status, 200); assert.equal(again.body.invite_sent, true);
  const outsider = await makeUser(); const oc = client(ctx.base); await oc.post('/api/auth/login', { email: outsider.email, password: 'Passw0rd!x' });
  assert.notEqual((await oc.post(`/api/user/organisation/members/${quiet.body.data.id}/resend-invite`)).status, 200, 'only the owner');
});

test('super admin promotes an existing user to an organisation and assigns existing users: no e-mail, own plans kept, impersonation works', async () => {
  const admin = await makeUser({ role: 'super_admin' });
  const boss = await makeUser({}); const a = await makeUser({}); const b = await makeUser({});
  const plan = await M.Plan.create({ name: `Own plan ${++seq}`, price: 1, frequency: 'yearly', no_of_vcards: 3, custom_duration_days: 365, features: {} });
  await subs.activate(a.id, plan);
  const c = client(ctx.base); assert.equal((await c.post('/api/auth/login', { email: admin.email, password: 'Passw0rd!x' })).status, 200);
  outbox.length = 0;
  assert.equal((await c.post(`/api/admin/users/${boss.id}/organisation/promote`, { org_name: 'Seat Co' })).status, 201, 'no number of users needed');
  assert.equal(outbox.length, 0, 'no e-mail');
  assert.equal((await c.post(`/api/admin/users/${boss.id}/organisation/promote`, { org_name: 'Again', seats: 1 })).status, 422, 'already one');
  assert.equal((await c.post(`/api/admin/users/${boss.id}/organisation/assign`, { user_ids: [a.id], company_role: 'manager' })).status, 200);
  assert.equal((await c.post(`/api/admin/users/${boss.id}/organisation/assign`, { user_ids: [b.id] })).status, 200, 'no user limit');
  const m = await M.User.findByPk(a.id); assert.equal(m.organisation_id, boss.id); assert.equal(m.company_role, 'manager');
  assert.equal((await subs.current(a.id)).plan_id, plan.id, 'keeps their own plan');
  assert.equal((await c.post(`/api/admin/users/${boss.id}/organisation/assign`, { user_ids: [boss.id] })).status, 422, 'owner cannot be assigned');
  assert.equal((await c.post(`/api/admin/users/${a.id}/impersonate`)).status, 200, 'impersonate an organisation user');
});

test('an organisation owner can open plans and billing like any user; the member list shows each user\'s own plan', async () => {
  const admin = await makeUser({ role: 'super_admin' }); const boss = await makeUser({}); const a = await makeUser({});
  const plan = await M.Plan.create({ name: `Mine ${++seq}`, price: 1, frequency: 'yearly', no_of_vcards: 3, custom_duration_days: 365, features: {} });
  await subs.activate(a.id, plan);
  const ac = client(ctx.base); await ac.post('/api/auth/login', { email: admin.email, password: 'Passw0rd!x' });
  await ac.post(`/api/admin/users/${boss.id}/organisation/promote`, { org_name: 'Plan Co', seats: 3 });
  await ac.post(`/api/admin/users/${boss.id}/organisation/assign`, { user_ids: [a.id] });
  const c = client(ctx.base); assert.equal((await c.post('/api/auth/login', { email: boss.email, password: 'Passw0rd!x' })).status, 200);
  assert.equal((await c.get('/api/user/plans')).status, 200);
  assert.equal((await c.get('/api/user/affiliation')).status, 403, 'no affiliate money for organisations');
  const l = await c.get('/api/user/organisation/members'); assert.equal(l.status, 200);
  assert.equal(l.body.data.find((m) => m.id === a.id).plan.name, plan.name);
});

test('an organisation owner edits a member\'s card (member locks do not apply); other people\'s cards stay out of reach', async () => {
  const admin = await makeUser({ role: 'super_admin' }); const boss = await makeUser({}); const a = await makeUser({}); const stranger = await makeUser({});
  const ac = client(ctx.base); await ac.post('/api/auth/login', { email: admin.email, password: 'Passw0rd!x' });
  await ac.post(`/api/admin/users/${boss.id}/organisation/promote`, { org_name: 'Edit Co', seats: 3 });
  await ac.post(`/api/admin/users/${boss.id}/organisation/assign`, { user_ids: [a.id] });
  await M.User.update({ locked_fields: ['job_title'] }, { where: { id: a.id } });
  const tpl = await M.Template.create({ name: 'Edit tpl', slug: 'vcard1', status: true, defaults: {} });
  const plan = await M.Plan.create({ name: `Ed ${++seq}`, price: 1, frequency: 'yearly', no_of_vcards: 5, custom_duration_days: 365, features: {} }); await plan.setTemplates([tpl]); await subs.activate(a.id, plan);
  const mine = await M.Vcard.create({ user_id: a.id, name: 'Member card', url_alias: `mc${++seq}x`, status: true, job_title: 'Old', template_id: tpl.id });
  const theirs = await M.Vcard.create({ user_id: stranger.id, name: 'Other', url_alias: `st${++seq}x`, status: true, template_id: tpl.id });
  const c = client(ctx.base); assert.equal((await c.post('/api/auth/login', { email: boss.email, password: 'Passw0rd!x' })).status, 200);
  assert.equal((await c.get(`/api/user/vcards/${mine.id}`)).status, 200);
  assert.equal((await c.get(`/api/user/vcards/${theirs.id}`)).status, 404);
  const r = await c.put(`/api/user/vcards/${mine.id}`, { name: 'Member card', job_title: 'Director' });
  assert.equal(r.status, 200, r.text);
  assert.equal((await M.Vcard.findByPk(mine.id)).job_title, 'Director', 'locked field changed by the organisation');
  assert.equal((await c.del(`/api/user/vcards/${mine.id}`)).status, 403, 'not deleted by the organisation');
});

test('an organisation owner signs in as one of their users and comes back; locked users and strangers are refused', async () => {
  const admin = await makeUser({ role: 'super_admin' }); const boss = await makeUser({}); const a = await makeUser({}); const b = await makeUser({}); const stranger = await makeUser({});
  const ac = client(ctx.base); await ac.post('/api/auth/login', { email: admin.email, password: 'Passw0rd!x' });
  await ac.post(`/api/admin/users/${boss.id}/organisation/promote`, { org_name: 'Imp Co', seats: 3 });
  await ac.post(`/api/admin/users/${boss.id}/organisation/assign`, { user_ids: [a.id, b.id] });
  await M.User.update({ org_status: 'locked' }, { where: { id: b.id } });
  const c = client(ctx.base); await c.post('/api/auth/login', { email: boss.email, password: 'Passw0rd!x' });
  assert.equal((await c.post(`/api/user/organisation/members/${stranger.id}/impersonate`)).status, 404);
  assert.equal((await c.post(`/api/user/organisation/members/${b.id}/impersonate`)).status, 422, 'locked');
  assert.equal((await c.post(`/api/user/organisation/members/${a.id}/impersonate`)).status, 200);
  const me = await c.get('/api/auth/me'); assert.equal(me.body.user.id, a.id); assert.equal(me.body.user.impersonating, true); assert.equal(me.body.user.impersonator.org, true);
  assert.equal((await c.post('/api/auth/leave-impersonation')).status, 200);
  assert.equal((await c.get('/api/auth/me')).body.user.id, boss.id);
});

test('an organisation owner sees the analytics of every user, or of one user', async () => {
  const admin = await makeUser({ role: 'super_admin' }); const boss = await makeUser({}); const a = await makeUser({}); const stranger = await makeUser({});
  const tpl = (await M.Template.findOne({ where: { slug: 'vcard1' } })) || (await M.Template.create({ name: 'An tpl', slug: 'vcard1', status: true, defaults: {} }));
  const ac = client(ctx.base); await ac.post('/api/auth/login', { email: admin.email, password: 'Passw0rd!x' });
  await ac.post(`/api/admin/users/${boss.id}/organisation/promote`, { org_name: 'An Co', seats: 3 });
  await ac.post(`/api/admin/users/${boss.id}/organisation/assign`, { user_ids: [a.id] });
  const mine = await M.Vcard.create({ user_id: a.id, name: 'Member card', url_alias: `an${++seq}x`, status: true, template_id: tpl.id });
  await M.VcardView.create({ vcard_id: mine.id, ip_hash: 'h1', user_agent: 'iPhone', referrer: '', device: 'mobile' });
  const c = client(ctx.base); await c.post('/api/auth/login', { email: boss.email, password: 'Passw0rd!x' });
  const all = await c.get('/api/user/analytics/company'); assert.equal(all.status, 200, all.text);
  assert.ok(all.body.people.some((p) => p.id === a.id)); assert.ok(all.body.cards.some((x) => x.id === mine.id));
  assert.equal((await c.get(`/api/user/analytics/company?member=${a.id}`)).status, 200);
  assert.equal((await c.get(`/api/user/analytics/company?member=${stranger.id}`)).status, 404);
});

test('an organisation owner sees and follows up the leads of their users, not of strangers', async () => {
  const admin = await makeUser({ role: 'super_admin' }); const boss = await makeUser({}); const a = await makeUser({}); const stranger = await makeUser({});
  const tpl = (await M.Template.findOne({ where: { slug: 'vcard1' } })) || (await M.Template.create({ name: 'Ld tpl', slug: 'vcard1', status: true, defaults: {} }));
  const ac = client(ctx.base); await ac.post('/api/auth/login', { email: admin.email, password: 'Passw0rd!x' });
  await ac.post(`/api/admin/users/${boss.id}/organisation/promote`, { org_name: 'Lead Co', seats: 3 });
  await ac.post(`/api/admin/users/${boss.id}/organisation/assign`, { user_ids: [a.id] });
  const mine = await M.Vcard.create({ user_id: a.id, name: 'Member card', url_alias: `ld${++seq}x`, status: true, template_id: tpl.id });
  const theirs = await M.Vcard.create({ user_id: stranger.id, name: 'Other', url_alias: `lo${++seq}x`, status: true, template_id: tpl.id });
  const e1 = await M.VcardEnquiry.create({ vcard_id: mine.id, name: 'Lead One', email: 'l1@example.test', message: 'hi' });
  const e2 = await M.VcardEnquiry.create({ vcard_id: theirs.id, name: 'Lead Two', email: 'l2@example.test', message: 'hi' });
  const c = client(ctx.base); await c.post('/api/auth/login', { email: boss.email, password: 'Passw0rd!x' });
  const l = await c.get('/api/user/enquiries'); assert.equal(l.status, 200, l.text);
  assert.ok(l.body.data.some((x) => x.id === e1.id)); assert.ok(!l.body.data.some((x) => x.id === e2.id));
  assert.equal((await c.patch(`/api/user/enquiries/${e1.id}`, { status: 'contacted' })).status, 200);
  assert.equal((await c.patch(`/api/user/enquiries/${e2.id}`, { status: 'contacted' })).status, 404);
});

test('an organisation owner sees the links of their users, not of strangers', async () => {
  const admin = await makeUser({ role: 'super_admin' }); const boss = await makeUser({}); const a = await makeUser({}); const stranger = await makeUser({});
  const ac = client(ctx.base); await ac.post('/api/auth/login', { email: admin.email, password: 'Passw0rd!x' });
  await ac.post(`/api/admin/users/${boss.id}/organisation/promote`, { org_name: 'Link Co', seats: 3 });
  await ac.post(`/api/admin/users/${boss.id}/organisation/assign`, { user_ids: [a.id] });
  const mk = (uid, t) => M.ShortLink.create({ code: `lk${++seq}${Math.random().toString(36).slice(2, 6)}`, title: t, user_id: uid, kind: 'redirect', target_type: 'url', target_url: 'https://example.com' });
  const l1 = await mk(a.id, 'Member link'); const l2 = await mk(stranger.id, 'Stranger link');
  const c = client(ctx.base); await c.post('/api/auth/login', { email: boss.email, password: 'Passw0rd!x' });
  const s = await c.get('/api/user/short-links'); assert.equal(s.status, 200, s.text);
  assert.ok(s.body.data.some((x) => x.id === l1.id && x.owner_name)); assert.ok(!s.body.data.some((x) => x.id === l2.id));
  const l = await c.get('/api/user/links'); assert.ok(l.body.data.some((x) => x.id === l1.id)); assert.ok(!l.body.data.some((x) => x.id === l2.id));
  assert.equal((await c.get(`/api/user/short-links/${l1.id}/stats`)).status, 200);
  assert.equal((await c.get(`/api/user/short-links/${l2.id}/stats`)).status, 404);
});

test('super admin changes organisation roles and picks the organisation links; the organisation admin sees them in a table', async () => {
  const admin = await makeUser({ role: 'super_admin' }); const boss = await makeUser({}); const a = await makeUser({}); const other = await makeUser({});
  const ac = client(ctx.base); await ac.post('/api/auth/login', { email: admin.email, password: 'Passw0rd!x' });
  await ac.post(`/api/admin/users/${boss.id}/organisation/promote`, { org_name: 'Pick Co' });
  await ac.post(`/api/admin/users/${boss.id}/organisation/assign`, { user_ids: [a.id] });
  // roles: make the user an admin (manager), then a user again; nonsense is refused
  assert.equal((await ac.patch(`/api/admin/users/${boss.id}/organisation/members/${a.id}`, { company_role: 'manager' })).status, 200);
  assert.equal((await M.User.findByPk(a.id)).company_role, 'manager');
  assert.equal((await ac.patch(`/api/admin/users/${boss.id}/organisation/members/${a.id}`, { company_role: 'owner' })).status, 422);
  assert.equal((await ac.patch(`/api/admin/users/${boss.id}/organisation/members/${other.id}`, { company_role: 'member' })).status, 404, 'not in this organisation');
  // links: generated links can be picked; one claimed by someone shows who claimed it
  const mk = (t, extra = {}) => M.ShortLink.create({ code: `pk${++seq}${Math.random().toString(36).slice(2, 6)}`, title: t, kind: 'vcard', target_type: 'unassigned', ...extra });
  const free = await mk('Free link'); const claimed = await mk('Claimed link', { claimed_at: new Date(), claimed_email: 'sara@pick.test', user_id: other.id });
  const elsewhere = await mk('Other org link', { organisation_id: other.id });
  const list = await ac.get(`/api/admin/users/${boss.id}/organisation/links`); assert.equal(list.status, 200, list.text);
  const ids = list.body.data.map((l) => l.id); assert.ok(ids.includes(free.id) && ids.includes(claimed.id)); assert.ok(!ids.includes(elsewhere.id), 'another organisation\'s link is not offered');
  assert.equal(list.body.data.find((l) => l.id === claimed.id).claimed_email, 'sara@pick.test');
  assert.equal((await ac.put(`/api/admin/users/${boss.id}/organisation/links`, { link_ids: [free.id, claimed.id] })).status, 200);
  assert.equal((await M.ShortLink.findByPk(free.id)).organisation_id, boss.id);
  assert.equal((await ac.put(`/api/admin/users/${boss.id}/organisation/links`, { link_ids: [elsewhere.id] })).status, 422, 'cannot take another organisation\'s link');
  // the organisation admin's table
  const c = client(ctx.base); await c.post('/api/auth/login', { email: boss.email, password: 'Passw0rd!x' });
  const t = await c.get('/api/user/organisation/links'); assert.equal(t.status, 200, t.text);
  const row = t.body.data.find((l) => l.id === claimed.id); assert.ok(row && row.claimed_email === 'sara@pick.test' && row.owner_name && row.given);
  assert.ok(t.body.data.some((l) => l.id === free.id && l.state === 'unclaimed'));
  // deselect: saving without a link takes it away again
  await ac.put(`/api/admin/users/${boss.id}/organisation/links`, { link_ids: [claimed.id] });
  assert.equal((await M.ShortLink.findByPk(free.id)).organisation_id, null);
  // an individual user has no organisation links table
  const u = client(ctx.base); await u.post('/api/auth/login', { email: other.email, password: 'Passw0rd!x' });
  assert.equal((await u.get('/api/user/organisation/links')).status, 403);
});

test('super admin can change the organisation admin, and delete an organisation (everyone becomes an individual user again)', async () => {
  const admin = await makeUser({ role: 'super_admin' }); const boss = await makeUser({}); const a = await makeUser({}); const b = await makeUser({});
  const ac = client(ctx.base); await ac.post('/api/auth/login', { email: admin.email, password: 'Passw0rd!x' });
  await ac.post(`/api/admin/users/${boss.id}/organisation/promote`, { org_name: 'Undo Co' });
  await ac.post(`/api/admin/users/${boss.id}/organisation/assign`, { user_ids: [a.id, b.id] });
  const link = await M.ShortLink.create({ code: `ud${++seq}${Math.random().toString(36).slice(2, 6)}`, kind: 'vcard', target_type: 'unassigned', organisation_id: boss.id });
  // change the admin: a takes over, boss stays as a user, b follows to the new admin, the link moves too
  assert.equal((await ac.post(`/api/admin/users/${boss.id}/organisation/transfer`, { user_id: 999999 })).status, 422);
  const t = await ac.post(`/api/admin/users/${boss.id}/organisation/transfer`, { user_id: a.id }); assert.equal(t.status, 200, t.text);
  const [A, B, Boss] = await Promise.all([M.User.findByPk(a.id), M.User.findByPk(b.id), M.User.findByPk(boss.id)]);
  assert.equal(A.is_organisation, true); assert.equal(A.company_role, 'owner'); assert.equal(A.organisation_id, null);
  assert.equal(B.organisation_id, a.id); assert.equal(Boss.is_organisation, false); assert.equal(Boss.organisation_id, a.id); assert.equal(Boss.company_role, 'member');
  assert.equal((await M.Organisation.findOne({ where: { owner_id: a.id } })).name, 'Undo Co');
  assert.equal((await M.ShortLink.findByPk(link.id)).organisation_id, a.id);
  // delete the organisation: nobody is left in it, accounts stay, the user can be made an organisation again later
  const d = await ac.del(`/api/admin/users/${a.id}/organisation`); assert.equal(d.status, 200, d.text);
  for (const id of [a.id, b.id, boss.id]) { const u = await M.User.findByPk(id); assert.ok(u, 'account kept'); assert.equal(u.organisation_id, null); assert.equal(u.is_organisation, false); }
  assert.equal(await M.Organisation.count({ where: { owner_id: a.id } }), 0);
  assert.equal((await M.ShortLink.findByPk(link.id)).organisation_id, null);
  assert.equal((await ac.del(`/api/admin/users/${a.id}/organisation`)).status, 404, 'no organisation any more');
  assert.equal((await ac.post(`/api/admin/users/${a.id}/organisation/promote`, { org_name: 'Again Co' })).status, 201, 'can be promoted again');
});
