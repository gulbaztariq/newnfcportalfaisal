/* QA regression pass 2: lost numeric validation, order delete, banner link message, manual-payment readiness */
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { boot, client, makeUser, M } = require('./helpers');

let ctx; let admin;
before(async () => {
  ctx = await boot();
  await require('./helpers').settings.set({ enforce_2fa_staff: '0', login_otp_enable: '0' });
  admin = client(ctx.base); const a = await makeUser({ role: 'super_admin' }); await admin.post('/api/auth/login', { email: a.email, password: 'Passw0rd!x' });
});
after(async () => { ctx.server.close(); await M.sequelize.close(); });

test('a product category cannot be saved with a negative sort order', async () => {
  const bad = await admin.post('/api/admin/product-categories', { name: 'QA Test', sort: -5 }); assert.equal(bad.status, 422);
  const ok = await admin.post('/api/admin/product-categories', { name: 'QA Test', sort: 2 }); assert.equal(ok.status, 201);
});

test('the banner link accepts a page on this site and explains what else is accepted', async () => {
  const bad = await admin.put('/api/admin/settings', { banner_url: 'not a url' }); assert.equal(bad.status, 422);
  assert.match(JSON.stringify(bad.body), /or a page on this site/);
  assert.notEqual((await admin.put('/api/admin/settings', { banner_url: '/register' })).status, 422);
});
