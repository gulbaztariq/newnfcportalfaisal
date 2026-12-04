/* Stamp cards: owner setup (plan feature), customer join, counter stamping with PIN, rewards, cool-down, gating */
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { boot, client, makeUser, M } = require('./helpers');

let ctx; let owner; let o; let anon; let plain; let slug; let staffToken;
before(async () => {
  ctx = await boot();
  const plan = await M.Plan.create({ name: 'Stamp plan', price: 10, frequency: 'yearly', no_of_vcards: 1, custom_duration_days: 365, features: { stamp_cards: true } });
  const noPlan = await M.Plan.create({ name: 'No stamps', price: 5, frequency: 'yearly', no_of_vcards: 1, custom_duration_days: 365, features: {} });
  owner = await makeUser({}); await require('../src/services/subscription').activate(owner.id, plan);
  const other = await makeUser({}); await require('../src/services/subscription').activate(other.id, noPlan);
  o = client(ctx.base); await o.post('/api/auth/login', { email: owner.email, password: 'Passw0rd!x' });
  plain = client(ctx.base); await plain.post('/api/auth/login', { email: other.email, password: 'Passw0rd!x' });
  anon = client(ctx.base);
});
after(async () => { ctx.server.close(); await M.sequelize.close(); });

test('a plan without the feature cannot set up a stamp card', async () => {
  const r = await plain.put('/api/user/stamps', { name: 'Cafe', reward: 'Free tea', stamps_required: 5, max_per_visit: 1, cooldown_minutes: 0, pin: '1234' });
  assert.equal(r.status, 422); assert.match(r.body.message, /not included/);
});

test('owner sets up the programme; bad values are refused', async () => {
  const bad = await o.put('/api/user/stamps', { name: 'Grill', reward: 'Free dessert', stamps_required: 1, max_per_visit: 1, cooldown_minutes: 0, pin: '12' });
  assert.equal(bad.status, 422); assert.ok(bad.body.errors.stamps_required); assert.ok(bad.body.errors.pin);
  const ok = await o.put('/api/user/stamps', { name: 'Grill House', reward: 'Free dessert', stamps_required: 3, max_per_visit: 2, cooldown_minutes: 0, pin: '4821', color: '#e11d48' });
  assert.equal(ok.status, 200); slug = ok.body.program.slug; assert.ok(slug);
  const get = await o.get('/api/user/stamps'); assert.equal(get.body.program.has_pin, true); assert.ok(get.body.qr.startsWith('data:image'));
});

test('public pages render and a customer can join; the same number gets the same card', async () => {
  const page = await anon.get(`/stamps/${slug}`); assert.equal(page.status, 200); assert.match(String(page.text ?? page.body), /Grill House/);
  const bad = await anon.post(`/stamps/${slug}/join`, { phone: '12' }); assert.equal(bad.status, 422);
  const j = await anon.post(`/stamps/${slug}/join`, { name: 'Ali', phone: '0300 1234567' }); assert.equal(j.status, 200); assert.ok(j.body.token);
  const again = await anon.post(`/stamps/${slug}/join`, { phone: '+92 300 1234567' }); assert.equal(again.body.token, j.body.token);
  const card = await anon.get(`/stamps/${slug}/c/${j.body.token}`); assert.equal(card.status, 200);
  const state = await anon.get(`/stamps/${slug}/c/${j.body.token}?json=1`); assert.equal(state.body.card.stamps, 0);
  assert.equal((await anon.get('/stamps/nope')).status, 404);
});

test('the counter needs the right PIN, then stamps and redeems', async () => {
  assert.equal((await anon.post(`/stamps/${slug}/staff/login`, { pin: '0000' })).status, 401);
  const login = await anon.post(`/stamps/${slug}/staff/login`, { pin: '4821' }); assert.equal(login.status, 200); staffToken = login.body.token;
  const h = { 'X-Stamp-Token': staffToken };
  assert.equal((await anon.post(`/stamps/${slug}/staff/stamp`, { phone: '03001234567' })).status, 401);
  const look = await anon.post(`/stamps/${slug}/staff/lookup`, { phone: '4567' }, h); assert.equal(look.body.customer.name, 'Ali');
  const id = look.body.customer.id;
  const s1 = await anon.post(`/stamps/${slug}/staff/stamp`, { customer_id: id, qty: 2 }, h); assert.equal(s1.status, 200); assert.equal(s1.body.customer.stamps, 2);
  const s2 = await anon.post(`/stamps/${slug}/staff/stamp`, { customer_id: id, qty: 5 }, h); assert.equal(s2.body.customer.rewards_ready, 1); // capped at 2 per visit: 2 + 2 = 4 stamps, one reward of 3
  const red = await anon.post(`/stamps/${slug}/staff/redeem`, { customer_id: id }, h); assert.equal(red.status, 200); assert.equal(red.body.customer.stamps, 1);
  const none = await anon.post(`/stamps/${slug}/staff/redeem`, { customer_id: id }, h); assert.equal(none.status, 422);
});

test('a new customer is created at the counter; the cool-down stops double stamping', async () => {
  await o.put('/api/user/stamps', { name: 'Grill House', reward: 'Free dessert', stamps_required: 3, max_per_visit: 2, cooldown_minutes: 30 });
  const h = { 'X-Stamp-Token': staffToken };
  const n = await anon.post(`/stamps/${slug}/staff/stamp`, { phone: '0333 9998888', name: 'Sara', qty: 1 }, h); assert.equal(n.status, 200); assert.equal(n.body.created, true);
  const twice = await anon.post(`/stamps/${slug}/staff/stamp`, { phone: '03339998888', qty: 1 }, h); assert.equal(twice.status, 422); assert.match(twice.body.message, /wait/);
});

test('owner dashboard: stats, customers, manual stamp and export; changing the PIN ends the counter session', async () => {
  const d = await o.get('/api/user/stamps'); assert.equal(d.body.stats.customers, 2); assert.ok(d.body.stats.stamps >= 4);
  const list = await o.get('/api/user/stamps/customers?search=Sara'); assert.equal(list.body.data.length, 1);
  const id = list.body.data[0].id;
  const st = await o.post(`/api/user/stamps/customers/${id}/stamp`, { qty: 2 }); assert.equal(st.status, 200); assert.equal(st.body.data.rewards_ready, 1);
  const exp = await o.get('/api/user/stamps/export'); assert.equal(exp.status, 200);
  await o.put('/api/user/stamps', { name: 'Grill House', reward: 'Free dessert', stamps_required: 3, max_per_visit: 2, cooldown_minutes: 30, pin: '9999' });
  const h = { 'X-Stamp-Token': staffToken };
  assert.equal((await anon.post(`/stamps/${slug}/staff/lookup`, { phone: '4567' }, h)).status, 401);
  assert.equal((await o.del(`/api/user/stamps/customers/${id}`)).status, 200);
});

test('card designs: five ready-made looks, bad one refused, the public pages follow the choice', async () => {
  const base = { name: 'Grill House', reward: 'Free dessert', stamps_required: 3, max_per_visit: 2, cooldown_minutes: 0 };
  const g0 = await o.get('/api/user/stamps'); assert.equal(g0.body.program?.design, 'classic', JSON.stringify(g0.body).slice(0, 200));
  const bad = await o.put('/api/user/stamps', { ...base, design: 'neon' }); assert.equal(bad.status, 422); assert.ok(bad.body.errors.design);
  for (const [d, icon] of [['cafe', 'ri-cup-fill'], ['grill', 'ri-fire-fill'], ['sweet', 'ri-heart-3-fill'], ['fresh', 'ri-leaf-fill'], ['classic', 'ri-check-line']]) {
    const ok = await o.put('/api/user/stamps', { ...base, design: d, color: '#112233' }); assert.equal(ok.status, 200, JSON.stringify(ok.body)); assert.equal(ok.body.program.design, d);
    const j = await anon.post(`/stamps/${slug}/join`, { phone: '0300 1234567' });
    const html = String((await anon.get(`/stamps/${slug}/c/${j.body.token}`)).text);
    assert.match(html, new RegExp(`class="d-${d}"`)); assert.ok(html.includes(icon), `${d} uses ${icon}`);
  }
  const keep = await o.put('/api/user/stamps', base); assert.equal(keep.body.program.design, 'classic', 'leaving the design out keeps the current one');
});

test('when the plan loses the feature the public card goes dark', async () => {
  await M.Subscription.update({ status: 'inactive' }, { where: { user_id: owner.id } });
  assert.equal((await anon.get(`/stamps/${slug}`)).status, 404);
});
