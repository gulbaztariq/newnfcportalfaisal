const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { boot, client, makeUser, M } = require('./helpers');

let ctx; let a; let user; let cards; let loy;
before(async () => {
  ctx = await boot();
  await require('./helpers').settings.set({ enforce_2fa_staff: '0', login_otp_enable: '0' });
  const admin = await makeUser({ role: 'super_admin' });
  a = client(ctx.base); await a.post('/api/auth/login', { email: admin.email, password: 'Passw0rd!x' });
  user = await makeUser({});
  cards = await M.Plan.create({ name: 'Cards A', kind: 'cards', price: 10, frequency: 'yearly', no_of_vcards: 1 });
  loy = await M.Plan.create({ name: 'Loyalty A', kind: 'loyalty', price: 10, frequency: 'yearly', max_customers: 10 });
});
after(async () => { ctx.server.close(); await M.sequelize.close(); });

test('admin gives a user a loyalty plan without touching their card plan', async () => {
  assert.equal((await a.post(`/api/admin/users/${user.id}/plan`, { plan_id: cards.id })).status, 200);
  const r = await a.post(`/api/admin/users/${user.id}/plan`, { plan_id: loy.id });
  assert.equal(r.status, 200);
  const subs = await M.Subscription.findAll({ where: { user_id: user.id, status: 'active' } });
  assert.deepEqual(subs.map((s) => s.kind).sort(), ['cards', 'loyalty']);
  assert.equal((await a.post(`/api/admin/users/${user.id}/plan`, { plan_id: 99999 })).status, 422);
});

test('an activation link can be re-pointed to a card plan but not a loyalty plan', async () => {
  const link = await M.ShortLink.create({ code: 'zz-repoint', target_type: 'unassigned', plan_id: loy.id });
  assert.equal((await a.put(`/api/admin/short-links/${link.id}`, { plan_id: loy.id })).status, 422);
  assert.equal((await a.put(`/api/admin/short-links/${link.id}`, { plan_id: cards.id })).status, 200);
  assert.equal((await link.reload()).plan_id, cards.id);
});
