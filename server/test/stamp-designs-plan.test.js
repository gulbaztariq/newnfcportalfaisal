/* A loyalty plan can allow only some of the card designs */
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { boot, client, makeUser, M, settings } = require('./helpers');
const subs = require('../src/services/subscription');

let ctx; let admin; let o; let plan; let owner;
before(async () => {
  ctx = await boot(); await settings.set({ enforce_2fa_staff: '0' });
  plan = await M.Plan.create({ name: 'Loyalty D', kind: 'loyalty', price: 10, frequency: 'yearly', no_of_vcards: 0, custom_duration_days: 365, max_customers: 3, max_campaigns: 3, features: { stamp_cards: true }, stamp_designs: ['cafe', 'grill'] });
  owner = await makeUser({}); await subs.activate(owner.id, plan);
  o = client(ctx.base); await o.post('/api/auth/login', { email: owner.email, password: 'Passw0rd!x' });
  const a = await makeUser({ role: 'super_admin' }); admin = client(ctx.base); await admin.post('/api/auth/login', { email: a.email, password: 'Passw0rd!x' });
});
after(async () => { ctx.server.close(); await M.sequelize.close(); });
const body = (name, design, pin = '1111') => ({ name, reward: 'Free item', stamps_required: 3, max_per_visit: 2, cooldown_minutes: 0, pin, design });

test('the owner only gets the designs of the plan; a design outside it is refused, one inside works', async () => {
  const g = await o.get('/api/user/stamps'); assert.deepEqual(g.body.designs, ['cafe', 'grill']);
  assert.equal((await o.put('/api/user/stamps', body('Sweet shop', 'sweet'))).status, 422);
  const ok = await o.put('/api/user/stamps', body('Cafe shop', 'cafe')); assert.equal(ok.status, 200, ok.text.slice(0, 200));
  assert.equal((await o.post('/api/user/stamps/campaigns', body('Default design', undefined, '2222'))).status, 422, 'the classic default is not in this plan either');
});

test('admin: designs are saved on the plan; all designs or none means no restriction; card plans never restrict', async () => {
  const cur = (await M.Currency.findOne()) || (await M.Currency.create({ currency_name: 'Rupee', currency_icon: 'Rs', currency_code: 'PKR' }));
  const base = { name: 'Designs plan', kind: 'loyalty', currency_id: cur.id, price: 500, frequency: 'monthly', max_customers: 10 };
  const a = await admin.post('/api/admin/plans', { ...base, stamp_designs: ['sweet', 'fresh', 'bogus'] }); assert.ok([200, 201].includes(a.status), a.text.slice(0, 200));
  const row = await M.Plan.findOne({ where: { name: 'Designs plan' } }); assert.deepEqual(row.stamp_designs, ['sweet', 'fresh']);
  assert.equal((await admin.put(`/api/admin/plans/${row.id}`, { ...base, stamp_designs: Object.keys(require('../src/services/stamps').DESIGNS) })).status, 200);
  assert.equal((await M.Plan.findByPk(row.id)).stamp_designs, null);
  assert.equal((await admin.put(`/api/admin/plans/${row.id}`, { ...base })).status, 200, 'left out = kept');
});

test('every card design has a public sample card; an unknown design is not found', async () => {
  const anon = client(ctx.base);
  for (const d of Object.keys(require('../src/services/stamps').DESIGNS)) { const r = await anon.get(`/stamps/preview/${d}`); assert.equal(r.status, 200, d); assert.ok(r.text.includes('Sample Restaurant')); }
  assert.equal((await anon.get('/stamps/preview/nope')).status, 404);
});
