/* Organisation control: groups, bulk actions, hand-over, approval, join link, leaderboard, activity, message, suspend, allowances. */
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { boot, client, makeUser, settings, M } = require('./helpers');

let ctx; let seq = 0;
before(async () => { ctx = await boot(); await settings.set({ login_otp_enable: '0', enforce_2fa_staff: '0' }); });
after(async () => { ctx.server.close(); await M.sequelize.close(); });

const tpl = async () => (await M.Template.findOne()) || M.Template.create({ slug: `oc${Date.now()}`, name: 'T', status: true, defaults: {} });
const card = async (uid, extra = {}) => M.Vcard.create({ user_id: uid, template_id: (await tpl()).id, name: `Card ${++seq}`, url_alias: `oc${Date.now()}${seq}`, status: true, ...extra });
async function setup() {
  const admin = await makeUser({ role: 'super_admin' }); const boss = await makeUser({}); const a = await makeUser({}); const b = await makeUser({});
  const ac = client(ctx.base); await ac.post('/api/auth/login', { email: admin.email, password: 'Passw0rd!x' });
  await ac.post(`/api/admin/users/${boss.id}/organisation/promote`, { org_name: `Ctl Co ${++seq}` });
  await ac.post(`/api/admin/users/${boss.id}/organisation/assign`, { user_ids: [a.id, b.id] });
  const c = client(ctx.base); assert.equal((await c.post('/api/auth/login', { email: boss.email, password: 'Passw0rd!x' })).status, 200);
  return { admin, ac, boss, a, b, c };
}

test('bulk actions, groups and a group filter for messages', async () => {
  const { boss, a, b, c } = await setup();
  assert.equal((await c.post('/api/user/organisation/members/bulk', { action: 'group', ids: [a.id, b.id], value: 'Sales' })).status, 200);
  assert.equal((await M.User.findByPk(a.id)).org_group, 'Sales');
  assert.deepEqual((await c.get('/api/user/organisation/groups')).body.data, ['Sales']);
  assert.equal((await c.post('/api/user/organisation/members/bulk', { action: 'lock', ids: [a.id, b.id] })).status, 200);
  assert.equal((await M.User.findByPk(b.id)).org_status, 'locked');
  assert.equal((await c.post('/api/user/organisation/members/bulk', { action: 'unlock', ids: [a.id, b.id] })).status, 200);
  assert.equal((await c.post('/api/user/organisation/members/bulk', { action: 'deactivate', ids: [a.id] })).status, 200);
  assert.equal((await M.User.findByPk(a.id)).is_active, false);
  assert.equal((await c.post('/api/user/organisation/members/bulk', { action: 'nonsense', ids: [a.id] })).status, 422);
  assert.equal((await c.post('/api/user/organisation/members/bulk', { action: 'lock', ids: [boss.id] })).status, 422, 'the owner is not a member');
  const m = await c.post('/api/user/organisation/message', { group: 'Sales', subject: 'Hello team', body: '<p>Meeting at 5</p>' });
  assert.equal(m.status, 200, m.text); assert.equal(m.body.data.sent, 1, 'only the active user of the group');
  assert.equal((await c.post('/api/user/organisation/members/bulk', { action: 'remove', ids: [b.id] })).status, 200);
  assert.equal(await M.User.findByPk(b.id), null);
});

test('hand over cards and links to a colleague', async () => {
  const { a, b, c } = await setup();
  const v = await card(a.id); const l = await M.ShortLink.create({ code: `ho${Date.now()}${seq}`, kind: 'vcard', target_type: 'unassigned', user_id: a.id });
  assert.equal((await c.post(`/api/user/organisation/members/${a.id}/handover`, { to_user_id: a.id })).status, 422);
  const r = await c.post(`/api/user/organisation/members/${a.id}/handover`, { to_user_id: b.id, deactivate: true }); assert.equal(r.status, 200, r.text);
  assert.equal(r.body.data.cards, 1); assert.equal((await M.Vcard.findByPk(v.id)).user_id, b.id); assert.equal((await M.ShortLink.findByPk(l.id)).user_id, b.id);
  assert.equal((await M.User.findByPk(a.id)).is_active, false);
});

test('card status, reminder, leaderboard and activity log', async () => {
  const { a, b, c } = await setup();
  await card(a.id, { profile_image: '/x.jpg', occupation: 'Dev', phone: '1', description: 'hi', views: 3 });
  const st = (await c.get('/api/user/organisation/card-status')).body.data;
  assert.equal(st[a.id].status, 'ok'); assert.equal(st[b.id].status, 'none');
  const n = await c.post('/api/user/organisation/nudge', { ids: [a.id, b.id] }); assert.equal(n.body.data.sent, 1, 'only the user without a card is reminded');
  const lb = await c.get('/api/user/organisation/leaderboard?days=30'); assert.equal(lb.status, 200); assert.ok(lb.body.data.rows.some((r) => r.id === a.id));
  const act = await c.get('/api/user/organisation/activity'); assert.equal(act.status, 200); assert.ok(act.body.data.some((e) => e.type === 'nudge_sent'));
  assert.equal((await c.get('/api/user/organisation/activity?kind=users')).status, 200);
});

test('approval of new cards, card limit per user, and default links on new cards', async () => {
  const { ac, boss, a, c } = await setup();
  const plan = await M.Plan.create({ name: `OC plan ${++seq}`, price: 1, frequency: 'yearly', no_of_vcards: 5, custom_duration_days: 365, features: {} });
  await require('../src/services/subscription').activate(a.id, plan);
  await plan.setTemplates([await tpl()]);
  assert.equal((await c.put('/api/user/organisation/settings', { require_approval: true, card_defaults: { custom_links: [{ label: 'Company site', url: 'https://acme.test' }, { label: 'bad', url: 'javascript:alert(1)' }] } })).status, 200);
  const u = client(ctx.base); await u.post('/api/auth/login', { email: a.email, password: 'Passw0rd!x' });
  const mk = await u.post('/api/user/vcards', { name: 'My card', template_id: (await tpl()).id }); assert.equal(mk.status, 201, mk.text);
  const v = await M.Vcard.findByPk(mk.body.data.id);
  assert.equal(v.approval, 'pending'); assert.equal(v.status, false); assert.deepEqual(v.custom_links.map((x) => x.url), ['https://acme.test']);
  await u.put(`/api/user/vcards/${v.id}`, { status: true }); assert.equal((await M.Vcard.findByPk(v.id)).status, false, 'cannot publish itself');
  const ap = (await c.get('/api/user/organisation/approvals')).body.data; assert.equal(ap.cards.length, 1);
  assert.equal((await c.post(`/api/user/organisation/approvals/cards/${v.id}`, { action: 'approve' })).status, 200);
  assert.equal((await M.Vcard.findByPk(v.id)).status, true);
  // card limit per user (set by staff)
  assert.equal((await ac.patch(`/api/admin/users/${boss.id}/organisation/control`, { max_cards: 1 })).status, 200);
  const two = await u.post('/api/user/vcards', { name: 'Second', template_id: (await tpl()).id }); assert.equal(two.status, 422, two.text);
});

test('join link: a person asks to join, signs in only after approval', async () => {
  const { boss, c } = await setup();
  const j = await c.post('/api/user/organisation/join-link', {}); assert.equal(j.status, 200); const code = j.body.data.join_url.split('/join/')[1]; assert.ok(code);
  const pub = client(ctx.base); assert.equal((await pub.get(`/api/auth/join/${code}`)).status, 200); assert.equal((await pub.get('/api/auth/join/nothing-valid')).status, 404);
  const email = `joiner${Date.now()}@join.test`;
  const r = await pub.post(`/api/auth/join/${code}`, { first_name: 'Joe', last_name: 'Iner', email, password: 'Secret123!', password_confirmation: 'Secret123!' }); assert.equal(r.status, 201, r.text);
  const joe = await M.User.findOne({ where: { email } }); assert.equal(joe.organisation_id, boss.id); assert.equal(joe.org_status, 'pending');
  assert.equal((await client(ctx.base).post('/api/auth/login', { email, password: 'Secret123!' })).status, 403, 'cannot sign in yet');
  assert.equal((await c.get('/api/user/organisation/approvals')).body.data.people.length, 1);
  assert.equal((await c.post(`/api/user/organisation/approvals/people/${joe.id}`, { action: 'approve' })).status, 200);
  assert.equal((await client(ctx.base).post('/api/auth/login', { email, password: 'Secret123!' })).status, 200);
  await c.post('/api/user/organisation/join-link', { off: true }); assert.equal((await pub.get(`/api/auth/join/${code}`)).status, 404, 'switched off');
});

test('staff: suspend an organisation (cards offline), user limit, notes; report e-mail and read receipts', async () => {
  const { ac, boss, a, b, c } = await setup();
  const v = await card(a.id);
  assert.equal((await ac.patch(`/api/admin/users/${boss.id}/organisation/control`, { suspended: true, notes: 'Contract until 2027', contract_renewal: '2027-01-31', contact_person: 'Sara' })).status, 200);
  assert.equal((await M.User.findByPk(a.id)).org_suspended, true);
  assert.equal(require('../src/services/organisation').isLive(await M.User.findByPk(a.id)), false);
  const list = (await ac.get('/api/admin/users?type=organisation')).body.data.find((u) => u.id === boss.id); assert.equal(list.org_stats.suspended, true); assert.equal(list.org_stats.cards, 1);
  assert.equal((await ac.patch(`/api/admin/users/${boss.id}/organisation/control`, { suspended: false })).status, 200);
  assert.equal((await M.User.findByPk(a.id)).org_suspended, false);
  assert.equal((await ac.patch(`/api/admin/users/${boss.id}/organisation/control`, { contract_renewal: 'soon' })).status, 422);
  // user limit: two users already, limit 2 => no room
  await ac.patch(`/api/admin/users/${boss.id}/organisation/control`, { max_users: 2 });
  const extra = await makeUser({}); assert.equal((await ac.post(`/api/admin/users/${boss.id}/organisation/assign`, { user_ids: [extra.id] })).status, 422);
  await ac.patch(`/api/admin/users/${boss.id}/organisation/control`, { max_users: 0 });
  assert.equal((await ac.post(`/api/admin/users/${boss.id}/organisation/assign`, { user_ids: [extra.id] })).status, 200);
  // report
  assert.equal((await c.put('/api/user/organisation/settings', { report_frequency: 'weekly' })).status, 200);
  assert.equal((await c.post('/api/user/organisation/report/send', {})).status, 200);
  await require('../src/services/orgcontrol').sendDueReports();
  // read receipts
  const an = await c.post('/api/user/organisation/announcements', { title: 'Hi', body: '<p>Hello all</p>' }); assert.equal(an.status, 201, an.text);
  const rr = await c.get(`/api/user/organisation/announcements/${an.body.data.id}/reads`); assert.equal(rr.status, 200); assert.ok(rr.body.data.every((x) => x.seen_at === null));
  // a user cannot use the admin endpoints
  const u = client(ctx.base); await u.post('/api/auth/login', { email: b.email, password: 'Passw0rd!x' });
  assert.equal((await u.post('/api/user/organisation/members/bulk', { action: 'lock', ids: [a.id] })).status, 403);
});
