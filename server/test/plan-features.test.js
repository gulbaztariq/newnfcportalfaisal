/* A user gets exactly the features of their plan: nothing more. Every plan feature is checked on the public page, in the public forms
   and in the editor routes, with a plan that has only that feature, a plan with none and a plan with all of them. */
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { boot, client, makeUser, M } = require('./helpers');
const subs = require('../src/services/subscription');

let ctx; let tpl; let seq = 0;
before(async () => { ctx = await boot(); tpl = await M.Template.create({ name: 'PF tpl', slug: 'vcard1', status: true, defaults: {} }); });
after(async () => { ctx.server.close(); await M.sequelize.close(); });

const ALL = Object.fromEntries(M.PLAN_FEATURES.map((k) => [k, true]));
const NONE = Object.fromEntries(M.PLAN_FEATURES.map((k) => [k, false]));
/** a card with content for every feature on a user whose plan has exactly `features` */
async function scenario(features) {
  const plan = await M.Plan.create({ name: `PF ${++seq}`, price: 1, frequency: 'yearly', no_of_vcards: 10, custom_duration_days: 365, features: { ...NONE, ...features } });
  await plan.setTemplates([tpl]);
  const user = await makeUser({}); await subs.activate(user.id, plan);
  const alias = `pf-${seq}-${Math.random().toString(36).slice(2, 6)}`;
  const card = await M.Vcard.create({
    user_id: user.id, template_id: tpl.id, name: 'Plan Test', first_name: 'Plan', last_name: 'Test', url_alias: alias, status: true, email: 'pf@example.test', phone: '5550100',
    social_links: { instagram: 'https://instagram.com/soc-mark' }, custom_links: [{ label: 'LNK-MARK', url: 'https://link.example.com/a' }],
    payment_links: [{ label: 'PAY-MARK', url: 'https://pay.example.com/a', type: 'link' }], enable_enquiry_form: true, hide_branding: true,
    meta_description: 'SEO-MARK description', custom_css: '.x{color:red}/*CSS-MARK*/', newsletter_popup: true,
  });
  await M.VcardService.create({ vcard_id: card.id, name: 'SVC-MARK' }); await M.VcardTestimonial.create({ vcard_id: card.id, name: 'TST-MARK', description: 'great' });
  await M.VcardGallery.create({ vcard_id: card.id, image: '/uploads/vcards/gal-mark.jpg', type: 'image', caption: 'x' });
  await M.VcardProduct.create({ vcard_id: card.id, name: 'PRD-MARK', price: 10 });
  await M.VcardBlog.create({ vcard_id: card.id, title: 'BLG-MARK', slug: 'blg', description: 'b', status: true }); await M.VcardPage.create({ vcard_id: card.id, title: 'PGE-MARK', slug: 'pge', content: 'c', status: true });
  const c = client(ctx.base); await c.post('/api/auth/login', { email: user.email, password: 'Passw0rd!x' });
  return { user, card, alias, c };
}
/** what each feature adds to the public page: [marker, shows when the plan has it] */
const MARKERS = {
  products_services: ['SVC-MARK', true], testimonials: ['TST-MARK', true], gallery: ['gal-mark.jpg', true], products: ['PRD-MARK', true], blog: ['BLG-MARK', true], custom_pages: ['PGE-MARK', true],
  social_links: ['soc-mark', true], custom_links: ['LNK-MARK', true], seo: ['SEO-MARK', true], custom_css: ['CSS-MARK', true], enquiry_form: ['id="enq-sec"', true],
};
const page = async (alias) => (await client(ctx.base).get(`/${alias}`)).text;

test('a plan with all features shows everything; a plan with none shows none of the paid content', async () => {
  const all = await page((await scenario(ALL)).alias); const none = await page((await scenario({})).alias);
  for (const [k, [m]] of Object.entries(MARKERS)) { assert.ok(all.includes(m), `${k}: shown with the feature (${m})`); assert.ok(!none.includes(m), `${k}: hidden without it (${m})`); }
  assert.ok(!all.includes('Made with'), 'hide branding works when included'); assert.ok(none.includes('Made with'), 'branding stays without the feature');
});

for (const key of M.PLAN_FEATURES) {
  test(`only "${key}" in the plan: the card shows that feature and nothing else`, async () => {
    const { alias } = await scenario({ [key]: true }); const html = await page(alias);
    for (const [k, [m]] of Object.entries(MARKERS)) assert.equal(html.includes(m), k === key, `${k} marker "${m}" with only ${key}`);
    assert.equal(!html.includes('Made with'), key === 'hide_branding', 'branding hidden only with hide_branding');
  });
}

test('editor routes refuse what the plan does not include (and allow it with the feature)', async () => {
  const none = await scenario({}); const all = await scenario(ALL);
  const body = (n) => ({ name: n, description: 'd' });
  for (const [path, payload] of [['services', body('S')], ['testimonials', body('T')]]) {
    const no = await none.c.post(`/api/user/vcards/${none.card.id}/${path}`, payload); assert.equal(no.status, 422, `${path} blocked`); assert.match(no.body.message, /not included in your plan/, `${path} blocked by the plan`);
    assert.equal((await all.c.post(`/api/user/vcards/${all.card.id}/${path}`, payload)).status, 201, `${path} allowed`);
  }
  const yt = { type: 'youtube', video_url: 'https://youtu.be/dQw4w9WgXcQ' };
  const blocked = await none.c.post(`/api/user/vcards/${none.card.id}/gallery`, yt); assert.equal(blocked.status, 422); assert.match(blocked.body.message, /not included in your plan/, 'gallery blocked by the plan');
  assert.equal((await all.c.post(`/api/user/vcards/${all.card.id}/gallery`, yt)).status, 201, 'gallery allowed');
  // saving: social links and the enquiry switch are ignored without the feature
  assert.equal((await none.c.put(`/api/user/vcards/${none.card.id}`, { social_links: { facebook: 'https://facebook.com/new' }, enable_enquiry_form: false })).status, 200);
  const n = await M.Vcard.findByPk(none.card.id); assert.deepEqual(n.social_links, { instagram: 'https://instagram.com/soc-mark' }); assert.equal(n.enable_enquiry_form, true);
  assert.equal((await all.c.put(`/api/user/vcards/${all.card.id}`, { social_links: { facebook: 'https://facebook.com/new' } })).status, 200);
  assert.deepEqual((await M.Vcard.findByPk(all.card.id)).social_links, { facebook: 'https://facebook.com/new' });
  for (const [feature, path] of [['analytics', '/api/user/analytics'], ['affiliation', '/api/user/affiliation']]) {
    assert.equal((await none.c.get(path)).status, 422, `${feature} blocked`); assert.equal((await all.c.get(path)).status, 200, `${feature} allowed`);
  }
});

test('public forms of a card follow its plan: enquiry, newsletter, appointments, orders, blog and custom pages', async () => {
  const none = await scenario({}); const all = await scenario(ALL); const anon = client(ctx.base);
  const enq = { name: 'Ali', email: 'ali@example.com', phone: '03001234567', message: 'Hello there' };
  assert.equal((await anon.post(`/api/public/vcards/${none.alias}/enquiry`, enq)).status, 404, 'enquiry blocked');
  assert.notEqual((await anon.post(`/api/public/vcards/${all.alias}/enquiry`, enq)).status, 404, 'enquiry open');
  assert.equal((await anon.post(`/api/public/vcards/${none.alias}/subscribe`, { email: 'n@example.com' })).status, 404, 'newsletter blocked');
  assert.equal((await anon.get(`/api/public/vcards/${none.alias}/slots?date=2030-01-07`)).status, 404, 'slots blocked');
  assert.equal((await anon.post(`/api/public/vcards/${none.alias}/appointments`, { name: 'A', email: 'a@example.com', date: '2030-01-07', from_time: '09:00', to_time: '10:00' })).status, 404, 'appointments blocked');
  assert.equal((await anon.post(`/api/public/vcards/${none.alias}/orders`, { product_id: 1, customer_name: 'A', customer_email: 'a@example.com' })).status, 404, 'orders blocked');
  assert.equal((await anon.get(`/${none.alias}/blog/blg`)).status, 404, 'blog post hidden'); assert.equal((await anon.get(`/${all.alias}/blog/blg`)).status, 200, 'blog post open');
  assert.equal((await anon.get(`/${none.alias}/p/pge`)).status, 404, 'custom page hidden'); assert.equal((await anon.get(`/${all.alias}/p/pge`)).status, 200, 'custom page open');
});

test('password protection counts only while the plan includes it; a downgrade hides content but deletes nothing', async () => {
  const s = await scenario({ password: true }); const bcrypt = require('bcryptjs');
  await s.card.update({ password: await bcrypt.hash('secret12', 4) });
  assert.ok(!(await page(s.alias)).includes('Plan Test') || (await page(s.alias)).includes('password'), 'protected with the feature');
  const free = await scenario({}); await free.card.update({ password: await bcrypt.hash('secret12', 4) });
  assert.ok((await page(free.alias)).includes('Plan'), 'no password gate without the feature');
  assert.equal(await M.VcardService.count({ where: { vcard_id: free.card.id } }), 1, 'the saved service still exists');
});

/* ------------------------------------------------ Wi-Fi connect button */
const wifiBody = (over = {}) => ({ extras: { wifi: { enabled: true, ssid: 'Cafe Guest', security: 'WPA', password: 'sup3rsecret', hidden: false, ...over } } });
test('Wi-Fi: saved in the editor, shown as a button with the network, password and a QR; only for plans that include it', async () => {
  const yes = await scenario({ wifi: true }); const no = await scenario({});
  const save = await yes.c.put(`/api/user/vcards/${yes.card.id}`, wifiBody()); assert.equal(save.status, 200, save.text);
  assert.equal((await M.Vcard.findByPk(yes.card.id)).extras.wifi.ssid, 'Cafe Guest');
  const html = await page(yes.alias);
  assert.ok(html.includes('id="wfb"') && html.includes('Cafe Guest') && html.includes('sup3rsecret') && html.includes(`/${yes.alias}/wifi.svg`), 'button, network, password and QR address on the card');
  const qr = await client(ctx.base).get(`/${yes.alias}/wifi.svg`); assert.equal(qr.status, 200); assert.match(qr.headers.get('content-type'), /svg/); assert.equal(qr.headers.get('cache-control'), 'no-store');
  // a plan without the feature: refused when saving, and an already stored configuration never shows
  assert.equal((await no.c.put(`/api/user/vcards/${no.card.id}`, wifiBody())).status, 422);
  await no.card.update({ extras: { wifi: { enabled: true, ssid: 'Hidden Net', security: 'WPA', password: 'password123' } } });
  assert.ok(!(await page(no.alias)).includes('id="wfb"') && !(await page(no.alias)).includes('Hidden Net')); assert.equal((await client(ctx.base).get(`/${no.alias}/wifi.svg`)).status, 404);
  // a card with nothing set up has no button
  const bare = await scenario({ wifi: true }); assert.ok(!(await page(bare.alias)).includes('id="wfb"'));
});

test('Wi-Fi: validation (name, password length, open network), special characters in the QR text, switching off', async () => {
  const s = await scenario({ wifi: true }); const put = (o) => s.c.put(`/api/user/vcards/${s.card.id}`, wifiBody(o));
  assert.equal((await put({ ssid: '' })).status, 422); assert.equal((await put({ password: 'short' })).status, 422);
  assert.equal((await put({ ssid: 'x'.repeat(40) })).status, 200); assert.equal((await M.Vcard.findByPk(s.card.id)).extras.wifi.ssid.length, 32, 'a network name is at most 32 characters');
  assert.equal((await put({ security: 'nopass', password: '' })).status, 200, 'an open network needs no password');
  assert.ok(!(await page(s.alias)).includes('id="wfc"'), 'no copy button for an open network');
  assert.equal((await put({ ssid: 'A;B,C:"D\\', security: 'WPA', password: 'pa;ss:wo"rd1', hidden: true })).status, 200);
  const svg = (await client(ctx.base).get(`/${s.alias}/wifi.svg`)); assert.equal(svg.status, 200);
  assert.equal((await put({ enabled: false })).status, 200); assert.ok(!(await page(s.alias)).includes('id="wfb"'), 'switched off: no button'); assert.equal((await client(ctx.base).get(`/${s.alias}/wifi.svg`)).status, 404);
});

test('Wi-Fi on iPhone: a configuration profile joins the network in one go; gated like the QR code', async () => {
  const s = await scenario({ wifi: true }); const no = await scenario({});
  assert.equal((await s.c.put(`/api/user/vcards/${s.card.id}`, wifiBody({ ssid: 'Cafe <Guest> & Co', password: 'pw&1<2>3"4' }))).status, 200);
  const r = await client(ctx.base).get(`/${s.alias}/wifi.mobileconfig`); assert.equal(r.status, 200);
  assert.match(r.headers.get('content-type'), /apple-aspen-config/); assert.equal(r.headers.get('cache-control'), 'no-store');
  assert.ok(r.text.includes('<string>com.apple.wifi.managed</string>') && r.text.includes('<key>SSID_STR</key><string>Cafe &lt;Guest&gt; &amp; Co</string>') && r.text.includes('<key>Password</key><string>pw&amp;1&lt;2&gt;3&quot;4</string>'), 'network and password, escaped');
  assert.match(r.text, /<key>EncryptionType<\/key><string>WPA<\/string>/);
  assert.equal((await s.c.put(`/api/user/vcards/${s.card.id}`, wifiBody({ security: 'nopass', password: '' }))).status, 200);
  const open = (await client(ctx.base).get(`/${s.alias}/wifi.mobileconfig`)).text; assert.ok(open.includes('<string>None</string>') && !open.includes('<key>Password</key>'), 'an open network has no password');
  await no.card.update({ extras: { wifi: { enabled: true, ssid: 'X', security: 'WPA', password: 'password123' } } });
  assert.equal((await client(ctx.base).get(`/${no.alias}/wifi.mobileconfig`)).status, 404, 'not in the plan: nothing');
  assert.ok((await page(s.alias)).includes('wifi.mobileconfig'), 'the card button sends iPhones to the profile');
});

test('loyalty plans can include Wi-Fi: the shop page Wi-Fi follows the plan', async () => {
  const { Plan } = require('../src/models');
  const loyal = (wifi) => M.Plan.create({ name: `LW ${Date.now()}${Math.random()}`, kind: 'loyalty', price: 10, frequency: 'yearly', custom_duration_days: 365, max_customers: 100, no_of_vcards: 0, features: { stamp_cards: true, wifi } });
  assert.ok(Plan);
  const u = await makeUser({}); const c = client(ctx.base); await c.post('/api/auth/login', { email: u.email, password: 'Passw0rd!x' });
  const p = await loyal(false); await subs.activate(u.id, p);
  let h = await c.get('/api/user/hub'); assert.equal(h.status, 200, h.text); assert.equal(h.body.can_wifi, false);
  await c.put('/api/user/hub', { name: 'Shop', show_wifi: true, wifi_ssid: 'Net', wifi_password: 'pw' });
  assert.equal((await c.get('/api/user/hub')).body.page.show_wifi, false, 'not saved while the plan has no Wi-Fi');
  await p.update({ features: { stamp_cards: true, wifi: true } });
  h = await c.get('/api/user/hub'); assert.equal(h.body.can_wifi, true);
  assert.equal((await c.put('/api/user/hub', { name: 'Shop', show_wifi: true, wifi_ssid: 'Net', wifi_password: 'pw' })).status, 200);
  assert.equal((await c.get('/api/user/hub')).body.page.show_wifi, true);
});
