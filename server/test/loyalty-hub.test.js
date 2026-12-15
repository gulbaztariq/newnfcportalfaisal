/* The shop page of a loyalty owner: owner editor, public hub and menu, Wi-Fi, social links gated by plan, stars hand over to the review flow */
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { boot, client, makeUser, M } = require('./helpers');
const subs = require('../src/services/subscription');

let ctx; let o; let anon; let owner; let plain; let op;
const G = 'https://g.page/r/CabcDEF123/review';
before(async () => {
  ctx = await boot();
  const mk = (n, f) => M.Plan.create({ name: n, kind: 'loyalty', price: 5, frequency: 'yearly', no_of_vcards: 0, custom_duration_days: 365, max_customers: 10, max_campaigns: 2, features: { stamp_cards: true, google_reviews: true, wifi: true, ...f } });
  const withSocial = await mk('Hub with social', { social_links: true }); const without = await mk('Hub without', {});
  owner = await makeUser({}); await subs.activate(owner.id, withSocial);
  plain = await makeUser({}); await subs.activate(plain.id, without);
  o = client(ctx.base); await o.post('/api/auth/login', { email: owner.email, password: 'Passw0rd!x' });
  op = client(ctx.base); await op.post('/api/auth/login', { email: plain.email, password: 'Passw0rd!x' });
  anon = client(ctx.base);
});
after(async () => { ctx.server.close(); await M.sequelize.close(); });

test('the owner gets a shop page from their stamp card and edits menu, Wi-Fi and socials; the public hub and menu show them', async () => {
  const sc = await o.put('/api/user/stamps', { name: 'Fun Bun', reward: 'Free', stamps_required: 3, max_per_visit: 1, cooldown_minutes: 0, pin: '1357', design: 'classic' }); assert.equal(sc.status, 200);
  const rv = await o.put('/api/user/reviews', { name: 'Fun Bun', google_url: G }); assert.equal(rv.status, 200);
  const g = await o.get('/api/user/hub'); assert.equal(g.status, 200); assert.equal(g.body.page.name, 'Fun Bun'); assert.ok(g.body.qr.startsWith('data:image/png'));
  const slug = g.body.page.slug; assert.equal(slug, 'fun-bun');
  const bad = await o.put('/api/user/hub', { show_wifi: true, wifi_ssid: '' }); assert.equal(bad.status, 422);
  const ok = await o.put('/api/user/hub', {
    tagline: 'Burgers and more', show_wifi: true, wifi_ssid: 'FunBun-WiFi', wifi_password: 'burger123',
    social_links: { instagram: 'instagram.com/funbun', bogus: 'x' },
    menu: [{ name: 'Burgers', items: [{ name: 'Zinger', price: 'Rs. 550', desc: 'Crispy', tags: ['Halal', 'Nope'] }, { name: '' }] }, { name: 'Empty', items: [] }],
  });
  assert.equal(ok.status, 200, ok.text.slice(0, 200));
  assert.deepEqual(ok.body.page.menu, [{ name: 'Burgers', items: [{ name: 'Zinger', price: 'Rs. 550', desc: 'Crispy', tags: ['Halal'] }] }]);
  assert.deepEqual(ok.body.page.social_links, { instagram: 'https://instagram.com/funbun' });
  const page = await anon.get(`/hub/${slug}`);
  assert.equal(page.status, 200);
  for (const t of ['Fun Bun', 'Burgers and more', `/review/fun-bun?s=5`, '/stamps/fun-bun', `/hub/${slug}/menu`, 'FunBun-WiFi', 'burger123', 'https://instagram.com/funbun']) assert.ok(page.text.includes(t), t);
  const menu = await anon.get(`/hub/${slug}/menu`); assert.equal(menu.status, 200); assert.ok(menu.text.includes('Zinger') && menu.text.includes('Rs. 550') && menu.text.includes('Halal'));
  await o.put('/api/user/hub', { show_menu: false });
  assert.equal((await anon.get(`/hub/${slug}/menu`)).status, 404, 'menu hidden');
  assert.ok(!(await anon.get(`/hub/${slug}`)).text.includes('/menu"'));
  assert.equal((await anon.get('/hub/nope')).status, 404);
});

test('without the social links feature the owner cannot add them; the review page auto-rates from the hub link', async () => {
  await op.put('/api/user/stamps', { name: 'Plain Cafe', reward: 'Free', stamps_required: 3, max_per_visit: 1, cooldown_minutes: 0, pin: '2468', design: 'classic' });
  const g = await op.get('/api/user/hub'); assert.equal(g.body.can_social, false);
  const s = await op.put('/api/user/hub', { social_links: { instagram: 'instagram.com/x' } }); assert.equal(s.status, 200); assert.deepEqual(s.body.page.social_links, {});
  await op.put('/api/user/reviews', { name: 'Plain Cafe', google_url: G });
  const rp = await anon.get('/review/plain-cafe'); assert.ok(rp.text.includes("new URLSearchParams(location.search).get('s')"));
});

test('an owner without stamp cards has no shop page', async () => {
  const u = await makeUser({}); const c = client(ctx.base); await c.post('/api/auth/login', { email: u.email, password: 'Passw0rd!x' });
  assert.equal((await c.get('/api/user/hub')).body.enabled, false);
  assert.equal((await c.put('/api/user/hub', { name: 'X' })).status, 422);
});

test('a PDF menu is read by the AI into the editor format; non-PDFs and empty results are refused', async () => {
  const ai = require('../src/services/ai'); const real = ai.menuFromPdf;
  const send = (bytes, name = 'menu.pdf') => { const fd = new FormData(); fd.append('pdf', new Blob([bytes], { type: 'application/pdf' }), name); return o.post('/api/user/hub/menu/import', fd); };
  try {
    ai.menuFromPdf = async () => ({ categories: [{ name: 'Burgers', items: [{ name: 'Zinger', price: 'Rs. 550', desc: 'Crispy', tags: ['Halal', 'Bogus'] }, { name: '', price: '', desc: '', tags: [] }] }, { name: 'Empty', items: [] }] });
    const ok = await send('%PDF-1.4 fake'); assert.equal(ok.status, 200, ok.text.slice(0, 200));
    assert.deepEqual(ok.body.menu, [{ name: 'Burgers', items: [{ name: 'Zinger', price: 'Rs. 550', desc: 'Crispy', tags: ['Halal'] }] }]);
    assert.equal((await send('hello, not a pdf')).status, 422);
    ai.menuFromPdf = async () => ({ categories: [] });
    assert.equal((await send('%PDF-1.4 fake')).status, 422);
    assert.equal((await o.post('/api/user/hub/menu/import', new FormData())).status, 422);
  } finally { ai.menuFromPdf = real; }
  assert.equal((await op.get('/api/user/hub')).status, 200);
});
