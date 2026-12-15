/* Loyalty plans: a separate kind of plan (stamp cards, a customer limit), held alongside a business card plan */
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { boot, client, makeUser, M } = require('./helpers');
const subs = require('../src/services/subscription');

let ctx; let admin; let owner; let o; let anon; let cur; let cardPlan; let small; let big; let slug;
const mkLoyalty = (extra = {}) => M.Plan.create({ name: 'Loyalty', kind: 'loyalty', price: 1000, frequency: 'monthly', no_of_vcards: 0, max_customers: 2, currency_id: cur.id, features: { stamp_cards: true }, ...extra });
before(async () => {
  ctx = await boot();
  require('../src/services/mail').sendTemplate = async () => {};
  await require('./helpers').settings.set({ enforce_2fa_staff: '0', login_otp_enable: '0' });
  cur = (await M.Currency.findOne()) || (await M.Currency.create({ currency_name: 'Rupee', currency_icon: 'Rs', currency_code: 'PKR' }));
  cardPlan = await M.Plan.create({ name: 'Cards', price: 1500, frequency: 'monthly', no_of_vcards: 1, custom_duration_days: 30, currency_id: cur.id, features: {} });
  small = await mkLoyalty({ name: 'Loyalty 2', max_customers: 2 });
  big = await mkLoyalty({ name: 'Loyalty 5', max_customers: 5, price: 2000 });
  admin = client(ctx.base); const a = await makeUser({ role: 'super_admin' }); await admin.post('/api/auth/login', { email: a.email, password: 'Passw0rd!x' });
  owner = await makeUser({}); await subs.activate(owner.id, cardPlan);
  o = client(ctx.base); await o.post('/api/auth/login', { email: owner.email, password: 'Passw0rd!x' });
  anon = client(ctx.base);
});
after(async () => { ctx.server.close(); await M.sequelize.close(); });

test('admin: a loyalty plan needs a customer limit and is stamp cards only', async () => {
  const base = { name: 'Starter', kind: 'loyalty', currency_id: cur.id, price: 500, frequency: 'monthly' };
  const bad = await admin.post('/api/admin/plans', { ...base, max_customers: 0 }); assert.equal(bad.status, 422); assert.ok(bad.body.errors.max_customers);
  const ok = await admin.post('/api/admin/plans', { ...base, max_customers: 100, no_of_vcards: 7, features: { products_services: true, stamp_cards: false } });
  assert.equal(ok.status, 201);
  const p = await M.Plan.findByPk(ok.body.data.id);
  assert.equal(p.kind, 'loyalty'); assert.equal(p.max_customers, 100); assert.equal(p.no_of_vcards, 0);
  assert.deepEqual(Object.keys(p.features).filter((k) => p.features[k]).sort(), ['analytics', 'google_reviews', 'social_links', 'stamp_branding', 'stamp_cards', 'wifi']);
  assert.equal((await admin.patch(`/api/admin/plans/${p.id}/default`)).status, 422, 'never the default for sign-ups');
  const list = await admin.get('/api/admin/plans'); assert.ok(list.body.data.find((x) => x.id === p.id && x.kind === 'loyalty'));
  const noKind = await admin.post('/api/admin/plans', { name: 'Cards 2', currency_id: cur.id, price: 5, frequency: 'monthly', no_of_vcards: 1, template_ids: [] });
  assert.equal(noKind.status, 422, 'card plans still need a template');
});

test('a loyalty plan runs alongside the card plan and never replaces it', async () => {
  assert.equal((await o.put('/api/user/stamps', { name: 'Biryani', reward: 'Free', stamps_required: 3, max_per_visit: 1, cooldown_minutes: 0, pin: '4821' })).status, 422, 'no stamp cards yet');
  await subs.activate(owner.id, small, { paymentType: 'admin' });
  assert.equal((await subs.current(owner.id)).plan_id, cardPlan.id, 'the card plan is still the card plan');
  assert.equal((await subs.current(owner.id, 'loyalty')).plan_id, small.id);
  assert.equal(await M.Subscription.count({ where: { user_id: owner.id, status: 'active' } }), 2);
  const feats = await o.get('/api/user/features'); assert.equal(feats.body.data.stamp_cards, true);
  const pl = await o.get('/api/user/plans'); assert.equal(pl.body.current.plan_id, cardPlan.id); assert.equal(pl.body.current_loyalty.plan_id, small.id);
  assert.ok(pl.body.data.some((p) => p.kind === 'loyalty') && pl.body.data.some((p) => p.kind !== 'loyalty'));
  const ok = await o.put('/api/user/stamps', { name: 'Biryani', reward: 'Free', stamps_required: 3, max_per_visit: 1, cooldown_minutes: 0, pin: '4821' });
  assert.equal(ok.status, 200); slug = ok.body.program.slug;
});

test('the customer limit stops new sign-ups, not existing customers', async () => {
  const j1 = await anon.post(`/stamps/${slug}/join`, { name: 'A', phone: '0300 1111111' }); assert.equal(j1.status, 200);
  const j2 = await anon.post(`/stamps/${slug}/join`, { name: 'B', phone: '0300 2222222' }); assert.equal(j2.status, 200);
  const j3 = await anon.post(`/stamps/${slug}/join`, { name: 'C', phone: '0300 3333333' }); assert.equal(j3.status, 422); assert.match(j3.body.message, /not taking new customers/);
  const again = await anon.post(`/stamps/${slug}/join`, { phone: '0300 1111111' }); assert.equal(again.status, 200); assert.equal(again.body.token, j1.body.token);
  const add = await o.post('/api/user/stamps/customers', { name: 'D', phone: '0300 4444444' }); assert.equal(add.status, 422);
  const dash = await o.get('/api/user/stamps'); assert.deepEqual(dash.body.room, { limit: 2, used: 2, full: true });
  const h = { 'X-Stamp-Token': (await anon.post(`/stamps/${slug}/staff/login`, { pin: '4821' })).body.token };
  const staff = await anon.post(`/stamps/${slug}/staff/stamp`, { phone: '0300 5555555', name: 'E' }, h); assert.equal(staff.status, 422, 'the counter cannot add past the limit either');
  const st = await anon.post(`/stamps/${slug}/staff/stamp`, { customer_id: j1.body.customer_id || (await M.StampCustomer.findOne()).id, qty: 1 }, h); assert.equal(st.status, 200, 'existing customers still get stamps');
});

test('upgrading the loyalty plan lifts the limit; the card plan is untouched', async () => {
  await subs.activate(owner.id, big, { paymentType: 'admin' });
  assert.equal((await subs.current(owner.id)).plan_id, cardPlan.id);
  assert.equal(await M.Subscription.count({ where: { user_id: owner.id, status: 'active' } }), 2);
  const j3 = await anon.post(`/stamps/${slug}/join`, { name: 'C', phone: '0300 3333333' }); assert.equal(j3.status, 200);
  assert.deepEqual((await o.get('/api/user/stamps')).body.room, { limit: 5, used: 3, full: false });
});

test('sign-ups, pricing and availability only know card plans', async () => {
  const cheap = await mkLoyalty({ name: 'Free loyalty', price: 0, max_customers: 10 });
  assert.notEqual((await subs.defaultPlan()).kind, 'loyalty', 'a loyalty plan is never the sign-up default');
  void cheap;
  const land = await anon.get('/api/public/landing'); assert.equal(land.status, 200, JSON.stringify(land.body).slice(0, 200)); assert.ok(land.body.plans.length && !land.body.plans.some((p) => p.kind === 'loyalty'));
  const only = await makeUser({}); await subs.activate(only.id, big, { paymentType: 'admin' });
  assert.equal(await subs.isExpired(only.id), true, 'a loyalty plan does not keep business cards online');
  assert.equal(await subs.isExpired(owner.id), false);
});

test('when the loyalty plan ends the programme goes dark, the card plan keeps working', async () => {
  await M.Subscription.update({ ends_at: new Date(Date.now() - 86400000) }, { where: { user_id: owner.id, kind: 'loyalty' } });
  assert.equal((await anon.get(`/stamps/${slug}`)).status, 404);
  assert.ok(!(await o.get('/api/user/features')).body.data.stamp_cards);
  assert.equal(await subs.isExpired(owner.id), false);
});

test('restaurant sign-up gets no default business-card plan or demo card; a normal sign-up still does', async () => {
  await require('./helpers').settings.set({ register_enable: '1', email_verification_enable: '0' });
  const body = (email, extra = {}) => ({ first_name: 'A', last_name: 'B', email, password: 'Passw0rd!x', password_confirmation: 'Passw0rd!x', terms: true, ...extra });
  const c1 = client(ctx.base); const r1 = await c1.post('/api/auth/register', body('rest1@example.com', { signup_kind: 'loyalty' }));
  assert.equal(r1.status, 201, JSON.stringify(r1.body));
  const u1 = await M.User.findOne({ where: { email: 'rest1@example.com' } });
  assert.equal(await M.Subscription.count({ where: { user_id: u1.id } }), 0);
  assert.equal(await M.Vcard.count({ where: { user_id: u1.id } }), 0);
  const c2 = client(ctx.base); const r2 = await c2.post('/api/auth/register', body('card1@example.com'));
  assert.equal(r2.status, 201, JSON.stringify(r2.body));
  const u2 = await M.User.findOne({ where: { email: 'card1@example.com' } });
  assert.ok(await M.Subscription.count({ where: { user_id: u2.id } }) >= 1);
});
