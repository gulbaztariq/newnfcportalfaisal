/* A supervisor (users view only, no finance) sees no money on the dashboard and cannot change users */
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { boot, client, makeUser, M } = require('./helpers');

let ctx; let sup; let target;
before(async () => {
  ctx = await boot();
  await require('./helpers').settings.set({ enforce_2fa_staff: '0', login_otp_enable: '0', require_totp_staff: '0' });
  const s = await makeUser({ role: 'supervisor' });
  target = await makeUser({});
  sup = client(ctx.base); await sup.post('/api/auth/login', { email: s.email, password: 'Passw0rd!x' });
});
after(async () => { ctx.server.close(); await M.sequelize.close(); });

test('the dashboard hides money and plan figures from staff without those permissions', async () => {
  const r = await sup.get('/api/admin/dashboard'); assert.equal(r.status, 200);
  const d = r.body;
  assert.equal(d.business.month_sales, null); assert.equal(d.business.cod_pending, null); assert.equal(d.business.unpaid_invoices, null);
  assert.equal(d.stats.income, null); assert.equal(d.plans, null); assert.equal(d.income, null);
  assert.equal(typeof d.business.open_orders, 'number', 'the order counts stay');
});

test('view-only staff cannot delete, edit, assign a plan to or impersonate a user', async () => {
  assert.equal((await sup.get(`/api/admin/users/${target.id}`)).status, 200);
  assert.equal((await sup.del(`/api/admin/users/${target.id}`)).status, 403);
  assert.equal((await sup.put(`/api/admin/users/${target.id}`, { first_name: 'X' })).status, 403);
  assert.equal((await sup.post(`/api/admin/users/${target.id}/plan`, { plan_id: 1 })).status, 403);
  assert.equal((await sup.post(`/api/admin/users/${target.id}/impersonate`, {})).status, 403);
  assert.ok(await M.User.findByPk(target.id), 'the user is still there');
});
