/* Stamp cards: plan limits for branches and staff, custom images, nearby reminder */
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { boot, client, makeUser, M } = require('./helpers');
const stamps = require('../src/services/stamps');

let ctx; let o; let anon; let owner; let prog;
before(async () => {
  ctx = await boot();
  const plan = await M.Plan.create({ name: 'Loyalty L', kind: 'loyalty', price: 10, frequency: 'yearly', no_of_vcards: 0, custom_duration_days: 365, max_customers: 50, max_campaigns: 1, max_branches: 2, max_staff: 1, features: { stamp_cards: true } });
  owner = await makeUser({}); await require('../src/services/subscription').activate(owner.id, plan);
  o = client(ctx.base); await o.post('/api/auth/login', { email: owner.email, password: 'Passw0rd!x' });
  anon = client(ctx.base);
});
after(async () => { ctx.server.close(); await M.sequelize.close(); });

const body = (extra = {}) => ({ name: 'Cafe', reward: 'Free coffee', stamps_required: 3, max_per_visit: 2, cooldown_minutes: 0, pin: '1111', ...extra });

test('the plan limits how many branches a campaign can list', async () => {
  const bad = await o.put('/api/user/stamps', body({ branches: ['A', 'B', 'C'] })); assert.equal(bad.status, 422);
  const ok = await o.put('/api/user/stamps', body({ branches: ['A', 'B'] })); assert.equal(ok.status, 200); prog = ok.body.program;
  const g = await o.get('/api/user/stamps'); assert.equal(g.body.branch_limit, 2); assert.equal(g.body.staff_limit, 1); assert.equal(g.body.branding, true);
});

test('the plan limits named staff accounts per campaign', async () => {
  assert.equal((await o.post('/api/user/stamps/staff', { name: 'Ali', role: 'sales', pin: '2222' })).status, 200);
  const r = await o.post('/api/user/stamps/staff', { name: 'Sara', role: 'sales', pin: '3333' }); assert.equal(r.status, 422); assert.match(r.body.message, /allows 1 staff/);
});

test('nearby reminder: location is checked and required to switch it on', async () => {
  assert.equal((await o.put('/api/user/stamps', body({ nearby_on: true }))).status, 422);
  assert.equal((await o.put('/api/user/stamps', body({ latitude: 95, longitude: 10 }))).status, 422);
  assert.equal((await o.put('/api/user/stamps', body({ latitude: 31.5, longitude: '' }))).status, 422);
  assert.equal((await o.put('/api/user/stamps', body({ latitude: 31.5, longitude: 74.3, nearby_on: true, nearby_meters: 10 }))).status, 422);
  const ok = await o.put('/api/user/stamps', body({ latitude: 31.52, longitude: 74.35, nearby_on: true, nearby_meters: 400 })); assert.equal(ok.status, 200);
  assert.equal(ok.body.program.nearby_on, true); assert.equal(ok.body.program.nearby_meters, 400);
});

test('image upload needs a file; the customer card shows images, celebration and the nearby button', async () => {
  assert.equal((await o.post('/api/user/stamps/image/stamp', {})).status >= 400, true);
  assert.equal((await o.post('/api/user/stamps/image/bogus', {})).status >= 400, true);
  await M.StampProgram.update({ stamp_image: '/uploads/stamps/logo.png', reward_image: '/uploads/stamps/gift.png' }, { where: { id: prog.id } });
  const j = await anon.post(`/stamps/${prog.slug}/join`, { name: 'Zed', phone: '0300 5555555' }); assert.equal(j.status, 200);
  const page = await anon.get(`/stamps/${prog.slug}/c/${j.body.token}`);
  assert.equal(page.status, 200);
  const html = typeof page.body === 'string' ? page.body : page.text || '';
  assert.match(html, /\/uploads\/stamps\/gift\.png/); assert.match(html, /nearBtn/); assert.match(html, /PARTY=true/);
  const script = [...html.matchAll(/<script nonce="[^"]+">([\s\S]*?)<\/script>/g)].map((m) => m[1]).join('\n');
  assert.doesNotThrow(() => new Function(script));
});

test('branding is on for loyalty plans and for card plans that include the feature, off otherwise', async () => {
  assert.equal(await stamps.brandingOn(owner.id), true);
  const plain = await makeUser({}); assert.equal(await stamps.brandingOn(plain.id), false);
  const cardPlan = await M.Plan.create({ name: 'Cards S', kind: 'cards', price: 5, frequency: 'monthly', no_of_vcards: 1, features: { stamp_cards: true, stamp_branding: true } });
  const u = await makeUser({}); await require('../src/services/subscription').activate(u.id, cardPlan);
  assert.equal(await stamps.brandingOn(u.id), true);
});
