/* Stamp cards: several campaigns per account, limited by the plan; each has its own customers, staff, PIN and link */
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { boot, client, makeUser, M } = require('./helpers');

let ctx; let o; let anon; let plan; let owner; let first; let second;
before(async () => {
  ctx = await boot();
  plan = await M.Plan.create({ name: 'Loyalty 3', kind: 'loyalty', price: 10, frequency: 'yearly', no_of_vcards: 0, custom_duration_days: 365, max_customers: 3, max_campaigns: 2, features: { stamp_cards: true } });
  owner = await makeUser({}); await require('../src/services/subscription').activate(owner.id, plan);
  o = client(ctx.base); await o.post('/api/auth/login', { email: owner.email, password: 'Passw0rd!x' });
  anon = client(ctx.base);
});
after(async () => { ctx.server.close(); await M.sequelize.close(); });

const body = (name, pin) => ({ name, reward: 'Free item', stamps_required: 3, max_per_visit: 2, cooldown_minutes: 0, pin });
const asCampaign = (id) => ({ 'X-Campaign': String(id) });

test('the first campaign is created as before; the account then lists it', async () => {
  const r = await o.put('/api/user/stamps', body('Coffee card', '1111')); assert.equal(r.status, 200); first = r.body.program;
  const g = await o.get('/api/user/stamps'); assert.equal(g.body.campaigns.length, 1); assert.equal(g.body.campaign_limit, 2);
});

test('a second campaign needs its own PIN and is created within the plan limit; a third is refused', async () => {
  assert.equal((await o.post('/api/user/stamps/campaigns', { ...body('Pastry card', '') })).status, 422);
  const r = await o.post('/api/user/stamps/campaigns', body('Pastry card', '2222')); assert.equal(r.status, 200); second = r.body.program;
  assert.notEqual(second.id, first.id); assert.notEqual(second.slug, first.slug);
  const third = await o.post('/api/user/stamps/campaigns', body('Juice card', '3333')); assert.equal(third.status, 422); assert.match(third.body.message, /allows 2 campaigns/);
  const g = await o.get('/api/user/stamps'); assert.equal(g.body.campaigns.length, 2); assert.equal(g.body.program.id, first.id); // default: the oldest
});

test('each campaign has its own settings, customers, link and counter PIN', async () => {
  const sv = await o.put('/api/user/stamps', { ...body('Pastry card v2', ''), reward: 'Free pastry' }, asCampaign(second.id));
  assert.equal(sv.status, 200); assert.equal(sv.body.program.id, second.id); assert.equal((await o.get('/api/user/stamps')).body.program.reward, 'Free item');
  const view = await o.get('/api/user/stamps', asCampaign(second.id)); assert.equal(view.body.program.id, second.id);
  const j1 = await anon.post(`/stamps/${first.slug}/join`, { name: 'A', phone: '0300 1111111' }); assert.equal(j1.status, 200);
  const j2 = await anon.post(`/stamps/${second.slug}/join`, { name: 'A', phone: '0300 1111111' }); assert.equal(j2.status, 200); assert.notEqual(j1.body.token, j2.body.token); // same number, separate cards
  assert.equal((await anon.post(`/stamps/${first.slug}/staff/login`, { pin: '2222' })).status, 401);
  assert.equal((await anon.post(`/stamps/${second.slug}/staff/login`, { pin: '2222' })).status, 200);
  const list = await o.get('/api/user/stamps/customers', asCampaign(second.id)); assert.equal(list.body.data.length, 1);
  assert.equal((await o.get('/api/user/stamps/customers')).body.data.length, 1);
  assert.equal((await o.get('/api/user/stamps/customers', asCampaign(999999))).status, 404);
});

test('the customer limit counts customers across all campaigns', async () => {
  assert.equal((await anon.post(`/stamps/${first.slug}/join`, { phone: '0300 2222222' })).status, 200); // 3 customers in total
  const full = await anon.post(`/stamps/${second.slug}/join`, { phone: '0300 3333333' }); assert.equal(full.status, 422); assert.match(full.body.message, /not taking new customers/);
  const g = await o.get('/api/user/stamps', asCampaign(second.id)); assert.equal(g.body.room.used, 3); assert.equal(g.body.room.full, true);
});

test('another account cannot see or delete a campaign; deleting removes its customers and frees a place', async () => {
  const other = await makeUser({}); await require('../src/services/subscription').activate(other.id, plan);
  const x = client(ctx.base); await x.post('/api/auth/login', { email: other.email, password: 'Passw0rd!x' });
  assert.equal((await x.get('/api/user/stamps', asCampaign(second.id))).status, 404);
  assert.equal((await x.del(`/api/user/stamps/campaigns/${second.id}`)).status, 404);
  assert.equal((await o.del(`/api/user/stamps/campaigns/${second.id}`)).status, 200);
  assert.equal(await M.StampCustomer.count({ where: { program_id: second.id } }), 0);
  assert.equal((await anon.get(`/stamps/${second.slug}`)).status, 404);
  const g = await o.get('/api/user/stamps'); assert.equal(g.body.campaigns.length, 1); assert.equal(g.body.room.used, 2);
  assert.equal((await o.post('/api/user/stamps/campaigns', body('Juice card', '3333'))).status, 200); // room again
});

test('admin plan form: campaigns allowed saves; 0 means no limit', async () => {
  const admin = await makeUser({ role: 'super_admin' });
  const s = require('../src/services/settings'); await s.set({ enforce_2fa_staff: '0', login_otp_enable: '0' });
  const a = client(ctx.base); const login = await a.post('/api/auth/login', { email: admin.email, password: 'Passw0rd!x' }); assert.equal(login.status, 200);
  const cur = (await M.Currency.findOne()) || await M.Currency.create({ currency_name: 'Rupee', currency_icon: 'Rs', currency_code: 'PKR' });
  const r = await a.post('/api/admin/plans', { name: 'Loyalty unlimited', kind: 'loyalty', max_customers: 100, max_campaigns: 0, currency_id: cur.id, price: 5, frequency: 'monthly', trial_days: 0, no_of_vcards: 0 });
  assert.ok([200, 201].includes(r.status), JSON.stringify(r.body));
  const unl = await M.Plan.findOne({ where: { name: 'Loyalty unlimited' } }); assert.equal(unl.max_campaigns, 0);
  const u2 = await makeUser({}); await require('../src/services/subscription').activate(u2.id, unl);
  assert.equal(await require('../src/services/stamps').campaignLimit(u2.id), Infinity);
});
