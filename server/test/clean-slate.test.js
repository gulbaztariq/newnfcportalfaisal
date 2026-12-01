const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { boot, client, makeUser, M, settings } = require('./helpers');
const subs = require('../src/services/subscription');
let ctx; let admin; let keepA; let keepB;
before(async () => {
  ctx = await boot(); await settings.set({ enforce_2fa_staff: '0' });
  keepA = await makeUser({ role: 'super_admin' }); keepB = await makeUser({ role: 'super_admin' });
  admin = client(ctx.base); assert.equal((await admin.post('/api/auth/login', { email: keepA.email, password: 'Passw0rd!x' })).status, 200);
});
after(async () => { ctx.server.close(); await M.sequelize.close(); });

test('clean slate: only the two named super admins stay; orders, guests, other users and plans are gone; refuses without the confirmation', async () => {
  const tpl = await M.Template.create({ name: 'CS', slug: 'cs-tpl', status: true, defaults: {} });
  const plan = await M.Plan.create({ name: 'CS plan', price: 1, frequency: 'yearly', no_of_vcards: 5, custom_duration_days: 365 }); await plan.setTemplates([tpl]);
  const u = await makeUser({}); await subs.activate(u.id, plan); await M.Vcard.create({ user_id: u.id, template_id: tpl.id, name: 'x', url_alias: `cs-${Date.now()}`, status: true });
  const other = await makeUser({ role: 'super_admin' });
  const card = await M.NfcCard.create({ name: 'CS product', slug: `cs-${Date.now()}`, price: 1, status: true });
  const o = await admin.post('/api/admin/orders', { name: 'Walk In', phone: '03001234567', address: 'x', city: 'k', customer_type: 'guest', order_type: 'nfc_profile', items: [{ product_id: card.id, quantity: 1 }], links: [{ kind: 'vcard', plan_id: plan.id, names: ['Ali'], title: 'Ali' }] });
  assert.equal(o.status, 201, o.text);
  assert.equal((await admin.post('/api/admin/maintenance/clean-slate', { keep: [keepA.email, keepB.email] })).status, 422, 'needs the confirmation');
  assert.equal((await admin.post('/api/admin/maintenance/clean-slate', { keep: [keepA.email, u.email], confirm: 'DELETE' })).status, 422, 'a kept account must be a super admin');
  const r = await admin.post('/api/admin/maintenance/clean-slate', { keep: [keepA.email, keepB.email], confirm: 'DELETE' }); assert.equal(r.status, 200, r.text);
  assert.deepEqual(r.body.failed, []);
  assert.deepEqual((await M.User.findAll({ attributes: ['email'], order: [['id', 'ASC']] })).map((x) => x.email).sort(), [keepA.email, keepB.email].sort());
  assert.equal(await M.NfcOrder.count(), 0); assert.equal(await M.Plan.count(), 0); assert.equal(await M.GuestCustomer.count(), 0); assert.equal(await M.Subscription.count(), 0);
  assert.equal(await M.ShortLink.count({ where: { nfc_order_id: o.body.data.id } }), 0, 'the order links are gone');
  assert.ok(await M.NfcCard.findByPk(card.id), 'products are not touched'); assert.ok(await M.Template.findByPk(tpl.id), 'templates are not touched');
  assert.equal((await admin.get('/api/admin/plans')).status, 200, 'the kept admin still works');
});
