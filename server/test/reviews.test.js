/* Google Review page: owner setup, the public tap-a-star flow (Google offered for every rating), private notes, stats, plan gating */
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { boot, client, makeUser, M } = require('./helpers');
const subs = require('../src/services/subscription');

let ctx; let o; let anon; let owner; let plan; let slug;
const G = 'https://g.page/r/CabcDEF123/review';
before(async () => {
  ctx = await boot();
  plan = await M.Plan.create({ name: 'Reviews plan', price: 10, frequency: 'yearly', no_of_vcards: 1, custom_duration_days: 365, features: { google_reviews: true } });
  owner = await makeUser({}); await subs.activate(owner.id, plan);
  o = client(ctx.base); await o.post('/api/auth/login', { email: owner.email, password: 'Passw0rd!x' });
  anon = client(ctx.base);
});
after(async () => { ctx.server.close(); await M.sequelize.close(); });

test('setup: needs a real Google link, then the page is live', async () => {
  assert.equal((await o.get('/api/user/reviews')).body.page, null);
  let r = await o.put('/api/user/reviews', { name: 'Desi Grill', google_url: 'https://evil.example.com/review' }); assert.equal(r.status, 422);
  r = await o.put('/api/user/reviews', { name: 'Desi Grill', google_url: 'http://g.page/r/x/review' }); assert.equal(r.status, 422);
  r = await o.put('/api/user/reviews', { name: 'Desi Grill', google_url: 'https://g.page.evil.com/r/x' }); assert.equal(r.status, 422);
  r = await o.put('/api/user/reviews', { name: 'Desi Grill', google_url: G, color: '#f59e0b' }); assert.equal(r.status, 200, JSON.stringify(r.body));
  slug = r.body.page.slug; assert.equal(slug, 'desi-grill');
  const page = await anon.get(`/review/${slug}?t=Table%204`);
  assert.equal(page.status, 200); assert.match(page.text, /No, skip to Google review/); assert.ok(page.text.includes(G)); assert.match(page.text, /table-4/);
});

test('every rating can reach Google; low ratings may also leave a private note', async () => {
  let r = await anon.post(`/review/${slug}/rate`, { stars: 9 }); assert.equal(r.status, 422);
  r = await anon.post(`/review/${slug}/rate`, { stars: 2, tag: 'table-4' }); assert.equal(r.status, 200); const low = r.body.id;
  r = await anon.post(`/review/${slug}/rate`, { stars: 5 }); const high = r.body.id;
  assert.equal((await anon.post(`/review/${slug}/go`, { id: high })).status, 200);
  assert.equal((await anon.post(`/review/${slug}/feedback`, { id: low, message: '' })).status, 422);
  assert.equal((await anon.post(`/review/${slug}/feedback`, { id: low, message: 'Order was slow', name: 'Ali', contact: '0300' })).status, 200);
  assert.equal((await anon.post(`/review/${slug}/feedback`, { id: low, message: 'again' })).status, 422, 'one note per rating');
  assert.equal((await anon.post(`/review/${slug}/feedback`, { id: 999999, message: 'x' })).status, 404);
  assert.equal((await anon.post(`/review/${slug}/rate`, { stars: 3, website: 'spam' })).body.id, 0, 'honeypot');
  const d = (await o.get('/api/user/reviews')).body;
  assert.equal(d.stats.ratings, 2); assert.equal(d.stats.average, 3.5); assert.equal(d.stats.google_clicks, 1); assert.equal(d.stats.messages, 1); assert.deepEqual(d.stats.distribution, [0, 1, 0, 0, 1]);
  assert.equal(d.tags[0].tag, 'table-4'); assert.ok(d.qr.startsWith('data:image/png'));
});

test('owner reads and resolves private messages', async () => {
  const l = await o.get('/api/user/reviews/messages?filter=new'); assert.equal(l.body.data.length, 1); assert.equal(l.body.data[0].message, 'Order was slow');
  const id = l.body.data[0].id;
  assert.equal((await o.patch(`/api/user/reviews/messages/${id}`, { status: 'done' })).status, 200);
  assert.equal((await o.get('/api/user/reviews/messages?filter=new')).body.data.length, 0);
  const other = client(ctx.base); const u2 = await makeUser({}); await subs.activate(u2.id, plan); await other.post('/api/auth/login', { email: u2.email, password: 'Passw0rd!x' });
  assert.equal((await other.patch(`/api/user/reviews/messages/${id}`, { status: 'new' })).status, 404, 'another account cannot touch it');
  assert.equal((await o.del(`/api/user/reviews/messages/${id}`)).status, 200);
});

test('private notes can be switched off, and the page goes dark without the plan feature', async () => {
  await o.put('/api/user/reviews', { name: 'Desi Grill', google_url: G, private_enabled: false });
  const id = (await anon.post(`/review/${slug}/rate`, { stars: 1 })).body.id;
  assert.equal((await anon.post(`/review/${slug}/feedback`, { id, message: 'bad' })).status, 422);
  await M.Subscription.update({ ends_at: new Date(Date.now() - 86400000), status: 'expired' }, { where: { user_id: owner.id } }).catch(() => {});
  await M.Plan.update({ features: { google_reviews: false } }, { where: { id: plan.id } });
  assert.equal((await anon.get(`/review/${slug}`)).status, 404);
  assert.equal((await o.put('/api/user/reviews', { name: 'X', google_url: G })).status, 422);
});
