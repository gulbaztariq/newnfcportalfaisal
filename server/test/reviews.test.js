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

test('15 premium restaurant looks: valid stamp themes, listed for owners, and the review page wears the chosen look', async () => {
  const { LOOKS, lookOf, stampTheme } = require('../src/services/looks');
  const stamps = require('../src/services/stamps');
  await M.Plan.update({ features: { google_reviews: true } }, { where: { id: plan.id } }); await subs.activate(owner.id, await M.Plan.findByPk(plan.id)); // an earlier test may have switched the feature off
  assert.equal(LOOKS.length, 15); assert.equal(new Set(LOOKS.map((l) => l.key)).size, 15);
  for (const l of LOOKS) { const errs = {}; stamps.normTheme(stampTheme(l), errs); assert.deepEqual(errs, {}, l.key); assert.ok(stamps.DESIGNS[l.design], l.key); assert.match(l.color, /^#[0-9a-f]{6}$/i); }
  assert.equal((await o.get('/api/user/looks')).body.data.length, 15);
  let r = await o.put('/api/user/reviews', { name: 'Desi Grill', google_url: G, look: 'nope' }); assert.equal(r.status, 422);
  r = await o.put('/api/user/reviews', { name: 'Desi Grill', google_url: G, look: 'steakhouse-noir', color: '#c9a227' }); assert.equal(r.status, 200, JSON.stringify(r.body)); assert.equal(r.body.page.look, 'steakhouse-noir');
  const page = await anon.get(`/review/${slug}`);
  assert.match(page.text, new RegExp(lookOf('steakhouse-noir').bg)); assert.match(page.text, /body \.hero\{background:#000000!important/); assert.match(page.text, /\.stars button:not\(\.on\)\{color:color-mix/); // dark looks get brighter empty stars
  r = await o.put('/api/user/reviews', { name: 'Desi Grill', google_url: G, look: '' }); assert.equal(r.body.page.look, null);
  assert.ok(!(await anon.get(`/review/${slug}`)).text.includes('#000000!important'));
});

test('the owner can delete the review page with its ratings and notes', async () => {
  await M.Plan.update({ features: { google_reviews: true } }, { where: { id: plan.id } }); await subs.activate(owner.id, await M.Plan.findByPk(plan.id));
  await o.put('/api/user/reviews', { name: 'Desi Grill', google_url: G, status: true });
  const pg = await M.ReviewPage.findOne({ where: { user_id: owner.id } });
  assert.equal((await o.del('/api/user/reviews')).status, 200);
  assert.equal(await M.ReviewPage.count({ where: { user_id: owner.id } }), 0); assert.equal(await M.ReviewRating.count({ where: { page_id: pg.id } }), 0);
  assert.equal((await anon.get(`/review/${pg.slug}`)).status, 404); assert.equal((await o.del('/api/user/reviews')).status, 404);
});

test('4 and 5 stars go straight to Google; a logo replaces the star mark', async () => {
  const plan2 = await M.Plan.create({ name: 'Reviews plan 2', price: 10, frequency: 'yearly', no_of_vcards: 1, custom_duration_days: 365, features: { google_reviews: true } });
  const u = await makeUser({}); await subs.activate(u.id, plan2);
  const ou = client(ctx.base); await ou.post('/api/auth/login', { email: u.email, password: 'Passw0rd!x' });
  const sv = await ou.put('/api/user/reviews', { name: 'Logo Cafe', google_url: G }); assert.equal(sv.status, 200);
  const sl = sv.body.page.slug;
  const page = await anon.get(`/review/${sl}`);
  assert.ok(page.text.includes('if(n>=4){done(n);go();'), 'the page sends 4 and 5 stars to the Google link');
  assert.ok(page.text.includes(`GOOGLE=${JSON.stringify(G)}`));
  assert.ok(page.text.includes('ri-star-smile-fill'), 'no logo yet: the star mark');
  await M.ReviewPage.update({ logo: '/uploads/reviews/abc.png' }, { where: { slug: sl } });
  const withLogo = await anon.get(`/review/${sl}`);
  assert.ok(withLogo.text.includes('<img src="/uploads/reviews/abc.png"') && !withLogo.text.includes('ri-star-smile-fill'));
  assert.equal((await ou.get('/api/user/reviews')).body.page.logo, '/uploads/reviews/abc.png');
  const rm = await ou.del('/api/user/reviews/logo'); assert.equal(rm.status, 200); assert.equal(rm.body.page.logo, '');
  assert.equal((await anon.post('/review/' + sl + '/rate', { stars: 5 })).status, 200, 'the rating is still recorded before the redirect');
});
