/* The super admin can log in as a staff member to check what their role allows, and come back */
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { boot, client, makeUser, M } = require('./helpers');

let ctx; let sa; let staff;
before(async () => {
  ctx = await boot();
  await require('./helpers').settings.set({ enforce_2fa_staff: '0', login_otp_enable: '0' });
  const a = await makeUser({ role: 'super_admin' });
  staff = await makeUser({ role: 'supervisor' });
  sa = client(ctx.base); await sa.post('/api/auth/login', { email: a.email, password: 'Passw0rd!x' });
});
after(async () => { ctx.server.close(); await M.sequelize.close(); });

test('impersonating staff shows their session, then leaving returns to the super admin', async () => {
  const r = await sa.post(`/api/admin/admins/${staff.id}/impersonate`, {}); assert.equal(r.status, 200);
  const me = await sa.get('/api/auth/me'); assert.equal(me.body.user.email, staff.email); assert.equal(me.body.user.impersonating, true);
  assert.equal((await sa.post(`/api/admin/admins/${staff.id}/impersonate`, {})).status, 403); // a supervisor cannot manage staff, and no chaining
  const back = await sa.post('/api/auth/leave-impersonation', {}); assert.equal(back.status, 200);
  assert.equal((await sa.get('/api/auth/me')).body.user.role, 'super_admin');
});

test('only active staff can be impersonated; plain users are not reachable through the staff route', async () => {
  const u = await makeUser({});
  assert.equal((await sa.post(`/api/admin/admins/${u.id}/impersonate`, {})).status, 404);
  await M.User.update({ is_active: false }, { where: { id: staff.id } });
  assert.equal((await sa.post(`/api/admin/admins/${staff.id}/impersonate`, {})).status, 422);
});

test('the saved admin session is renewed when impersonation starts, so coming back works after a long stay', async () => {
  await M.User.update({ is_active: true }, { where: { id: staff.id } });
  const jwt = require('jsonwebtoken'); const cfg = require('../src/config');
  const before = Math.floor(Date.now() / 1000);
  assert.equal((await sa.post(`/api/admin/admins/${staff.id}/impersonate`, {})).status, 200);
  const saved = sa.cookies().vc_admin_session; assert.ok(saved);
  const { exp, iat } = jwt.verify(saved, cfg.jwtSecret);
  assert.ok(iat >= before - 2 && exp - iat === 8 * 3600, 'a new 8 hour token');
  assert.equal((await sa.post('/api/auth/leave-impersonation', {})).status, 200);
  assert.equal((await sa.get('/api/auth/me')).body.user.role, 'super_admin');
});

test('staff below super admin cannot read or clear the banned IP list', async () => {
  await M.User.update({ is_active: true }, { where: { id: staff.id } });
  assert.equal((await sa.get('/api/admin/security/bans')).status, 200);
  assert.equal((await sa.post(`/api/admin/admins/${staff.id}/impersonate`, {})).status, 200);
  assert.equal((await sa.get('/api/admin/security/bans')).status, 403);
  assert.equal((await sa.del('/api/admin/security/bans/1.2.3.4')).status, 403);
  assert.equal((await sa.post('/api/auth/leave-impersonation', {})).status, 200);
});
