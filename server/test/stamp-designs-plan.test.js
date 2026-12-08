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

test('plan features: loyalty plans choose their own (stamp cards always on); business card plans cannot carry them', async () => {
  const cur = (await M.Currency.findOne()) || (await M.Currency.create({ currency_name: 'Rupee', currency_icon: 'Rs', currency_code: 'PKR' }));
  const loy = { name: 'Feat loyalty', kind: 'loyalty', currency_id: cur.id, price: 500, frequency: 'monthly', max_customers: 10 };
  assert.ok([200, 201].includes((await admin.post('/api/admin/plans', { ...loy, features: { google_reviews: false, stamp_branding: true } })).status));
  const lp = await M.Plan.findOne({ where: { name: 'Feat loyalty' } });
  assert.equal(lp.features.stamp_cards, true); assert.equal(lp.features.google_reviews, false); assert.equal(lp.features.stamp_branding, true);
  const tpl = (await M.Template.findOne()) || (await M.Template.create({ name: 'T', slug: `t-${Date.now()}`, status: true }));
  const cards = { name: 'Feat cards', kind: 'cards', currency_id: cur.id, price: 900, frequency: 'monthly', no_of_vcards: 1, template_ids: [tpl.id] };
  assert.ok([200, 201].includes((await admin.post('/api/admin/plans', { ...cards, features: { analytics: true, stamp_cards: true, google_reviews: true, stamp_branding: true } })).status));
  const cp = await M.Plan.findOne({ where: { name: 'Feat cards' } });
  assert.equal(cp.features.analytics, true); assert.equal(cp.features.stamp_cards, false); assert.equal(cp.features.google_reviews, false); assert.equal(cp.features.stamp_branding, false);
});

test('a loyalty plan held through an activated link restricts designs too', async () => {
  const st = require('../src/services/stamps');
  const u = await makeUser({});
  assert.equal((await st.allowedDesigns(u.id)).length, Object.keys(st.DESIGNS).length, 'no plan: everything');
  await M.ShortLink.create({ code: `ld${Date.now()}`, kind: 'vcard', user_id: u.id, plan_id: plan.id, claimed_at: new Date(), status: true });
  assert.deepEqual(await st.allowedDesigns(u.id), ['cafe', 'grill']);
});

test('customer, campaign, branch and staff limits come from a loyalty plan held through a link', async () => {
  const st = require('../src/services/stamps');
  const u = await makeUser({});
  assert.equal(await st.customerLimit(u.id), Infinity, 'no plan at all: no cap');
  await M.ShortLink.create({ code: `lm${Date.now()}`, kind: 'vcard', user_id: u.id, plan_id: plan.id, claimed_at: new Date(), status: true });
  assert.equal(await st.customerLimit(u.id), 3);
  assert.equal(await st.campaignLimit(u.id), 3);
  const roomy = await M.Plan.create({ name: 'Loyalty Roomy', kind: 'loyalty', price: 20, frequency: 'yearly', no_of_vcards: 0, custom_duration_days: 365, max_customers: 0, max_campaigns: 5, features: { stamp_cards: true } });
  await M.ShortLink.create({ code: `lr${Date.now()}`, kind: 'vcard', user_id: u.id, plan_id: roomy.id, claimed_at: new Date(), status: true });
  assert.equal(await st.customerLimit(u.id), Infinity, 'the roomier plan wins, 0 = no limit');
  assert.equal(await st.campaignLimit(u.id), 5);
});
