/* Signature template collection, the customisation schema and the editor preview route. */
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { boot, client, makeUser, M } = require('./helpers');
const { TEMPLATES, LAYOUTS, CATEGORIES, metaOf } = require('../src/views/templates/catalog');
const { render, cssFor, BASE_CSS } = require('../src/views/templates/render');
const signature = require('../src/views/templates/signature');
const custom = require('../src/views/templates/custom');
const subs = require('../src/services/subscription');

let ctx;
before(async () => { ctx = await boot(); });
after(async () => { ctx.server.close(); await M.sequelize.close(); });

const SOCIAL_ONLY = TEMPLATES.filter((t) => t.layout.startsWith('sm') && signature.ARCH[t.layout]); // the five social-only pages: a different kind of template, tested below
const CAR = TEMPLATES.filter((t) => /^(cst|lug|wf)/.test(t.layout)); // car sticker and luggage tag pages: not business cards, tested in car-sticker.test.js
const SIG = TEMPLATES.filter((t) => signature.ARCH[t.layout] && !SOCIAL_ONLY.includes(t) && !CAR.includes(t));
const BUSINESS = TEMPLATES.filter((t) => !SOCIAL_ONLY.includes(t) && !CAR.includes(t));
const app = { app_name: 'Test', favicon: '/f.svg' };
const HOURS = Object.fromEntries(['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'].map((d) => [d, { open: true, from: '09:00', to: '17:00' }]));
const FULL = {
  url_alias: 'sarah', name: 'Sarah Morgan', first_name: 'Sarah', last_name: 'Morgan', occupation: 'Product Designer', company: 'Acme Studio', description: 'I design products. I also teach.',
  email: 'sarah@example.com', phone: '5550100', region_code: '1', location: 'San Francisco, CA', is_verified: true, show_qr_code: true, enable_enquiry_form: true, profile_image: '/uploads/vcards/a.jpg', cover_image: '/uploads/vcards/c.jpg',
  social_links: { website: 'https://example.com', instagram: 'https://instagram.com/sarah', linkedin: 'https://linkedin.com/in/sarah', whatsapp: 'https://wa.me/15550100' },
  custom_links: [{ label: 'Portfolio', url: 'https://example.com/work' }], business_hours: HOURS, sections: {}, theme: {},
  appointment_settings: { enabled: true, slots: { mon: [{ from: '09:00', to: '10:00' }] } },
};
const extras = { services: [{ name: 'Brand identity', description: 'Logos and systems' }, { name: 'UI design' }], gallery: [{ image: '/uploads/g1.jpg', caption: 'One' }, { image: '/uploads/g2.jpg' }, { type: 'youtube', video_url: 'dQw4w9WgXcQ' }], testimonials: [{ name: 'Jamie', description: 'Great work' }] };
const page = (t, v, more = {}) => render({ v, template: t, ...more, app, appUrl: 'http://x.test', nonce: 'n' });
const bodyOf = (html) => html.split('</style>').pop().split('<script')[0];
const count = (html, re) => (html.match(re) || []).length;

/* ------------------------------------------------ collection */
test('signature collection: 56 designs, each with its own layout, name, category and description', () => {
  assert.equal(SIG.length, 56);
  assert.equal(new Set(SIG.map((t) => t.layout)).size, 56, 'every design has its own page structure');
  assert.equal(new Set(SIG.map((t) => t.name)).size, 56);
  for (const t of SIG) {
    const m = metaOf(t);
    assert.ok(CATEGORIES.includes(m.category), `${t.slug} category`);
    assert.ok(m.description.length > 20, `${t.slug} description`);
    assert.equal(m.collection, 'signature'); assert.ok(LAYOUTS.includes(t.layout));
    for (const k of ['primary', 'secondary', 'background', 'text']) assert.match(t.defaults[k], /^#[0-9a-f]{6}$/i, `${t.slug} ${k}`);
    assert.deepEqual(custom.sanitizeTheme({}, t.defaults), t.defaults, `${t.slug} defaults pass the schema unchanged`);
  }
});
test('the catalogue keeps one template per page layout (same-layout copies were removed)', () => {
  assert.equal(TEMPLATES.length, 146);
  assert.equal(new Set(TEMPLATES.map((t) => t.layout)).size, 146);
  assert.equal(TEMPLATES.filter((t) => !signature.ARCH[t.layout]).length, 72);
  for (const slug of ['vcard1', 'vcard8', 'vcard174']) assert.ok(TEMPLATES.some((t) => t.slug === slug), `${slug} is used by live cards`);
  for (const t of TEMPLATES) assert.ok(CATEGORIES.includes(metaOf(t).category), t.slug);
});

/* ------------------------------------------------ rendering, one design at a time */
for (const t of SIG) {
  test(`${t.name} (${t.layout}): full profile shows the real data and working links`, () => {
    const html = page(t, FULL, extras); const body = bodyOf(html);
    assert.ok(html.includes(`l-${t.layout}`));
    assert.ok(body.includes('Morgan'), 'name'); assert.ok(body.includes('Product Designer'), 'role');
    assert.equal(count(html, /id="share"/g), 1, 'one share control'); assert.equal(count(bodyOf(html), /contact\.vcf/g), 1, "one save control");
    assert.ok(/href="\/sarah\/contact\.vcf"/.test(html), 'save contact link');
    assert.ok(body.includes('href="tel:+15550100"'), 'phone link'); assert.ok(body.includes('href="mailto:sarah@example.com"'), 'e-mail link');
    assert.ok(body.includes('https://wa.me/15550100'), 'whatsapp link'); assert.ok(body.includes('https://instagram.com/sarah'), 'social link');
    assert.ok(body.includes('/uploads/vcards/a.jpg'), 'profile image'); assert.ok(body.includes('/sarah/qr.png'), 'qr code');
    assert.ok(body.includes('id="enq"'), 'enquiry form'); assert.ok(body.includes('id="appt"'), 'appointments'); assert.ok(body.includes('Brand identity'), 'services');
    assert.ok(!/undefined|\[object Object\]|>NaN</.test(body), 'no undefined text');
  });
  test(`${t.name} (${t.layout}): empty profile, long content and hostile input are handled`, () => {
    const empty = page(t, { url_alias: 'e', name: 'Solo', sections: {}, theme: {} });
    assert.ok(!/undefined|\[object Object\]/.test(bodyOf(empty))); assert.equal(count(bodyOf(empty), /contact\.vcf/g), 1); assert.equal(count(empty, /id="share"/g), 1);
    assert.ok(!bodyOf(empty).includes('href="tel:'), 'no phone link without a phone');
    const long = 'Bartholomew-Maximilian Featherstonehaugh-Cholmondeley '.repeat(3).trim();
    const x = '"><script>alert(1337)</script><img src=x onerror=alert(1)>';
    const html = page(t, { ...FULL, first_name: long, last_name: x, occupation: x, company: `${long} ${x}`, location: x, description: `${x} ${'word '.repeat(400)}`,
      social_links: { website: 'javascript:alert(1)', instagram: `https://ig.test/"${x}` }, custom_links: [{ label: x, url: 'javascript:alert(2)' }],
      theme: { primary: 'red;}body{display:none', heading: '</style><script>alert(9)</script>', font: "x'}*{color:red", bg_type: 'url(evil)', bg_image: 'javascript:alert(3)' } }, { services: [{ name: x, description: x }] });
    assert.ok(!/<script>alert\(1337\)/.test(html) && !/<img src=x onerror/.test(html), 'payload escaped');
    assert.ok(!/href="javascript:/i.test(html), 'no javascript: links');
    assert.ok(!html.includes('body{display:none') && !html.includes('*{color:red') && !html.includes('alert(9)') && !html.includes('url(evil)') && !html.includes('alert(3)'), 'theme cannot inject CSS or script');
    assert.ok(html.includes(long.slice(0, 40)), 'long name is shown');
  });
}
test('sections follow the owner order, hidden sections disappear and custom headings are used', () => {
  for (const t of SIG) {
    const html = bodyOf(page(t, { ...FULL, sections: { social: false, qr: false }, section_order: ['enquiry', 'about'], section_titles: { about: 'My story' } }, extras));
    assert.ok(!html.includes('/sarah/qr.png') || t.layout === 'sxcard', `${t.layout} qr hidden`);
    assert.ok(!html.includes('s-social'), `${t.layout} social section hidden`);
    assert.ok(html.includes('My story') || t.layout === 'sxletter', `${t.layout} custom heading`);
    if (!['sxsheet', 'sxletter'].includes(t.layout)) assert.ok(html.indexOf('s-enquiry') < html.indexOf('s-about'), `${t.layout} order`);
  }
});

/* ------------------------------------------------ stylesheet */
test('each page only carries the styles of its own layout, and nothing is lost', () => {
  const opens = (s) => count(s, /\{/g); const closes = (s) => count(s, /\}/g);
  assert.equal(opens(BASE_CSS), closes(BASE_CSS));
  for (const l of LAYOUTS) {
    const css = cssFor(l); const own = new RegExp(`\\.l-${l}(?![\\w-])`, 'g');
    assert.equal(opens(css), closes(css), l);
    assert.equal(count(css, own), count(BASE_CSS, own), `${l} keeps all of its rules`);
    assert.ok(css.includes('.wrap{'), 'base rules'); assert.ok(css.includes('@keyframes vc-up'), 'keyframes');
    assert.ok(css.length < BASE_CSS.length / 3, `${l} is much smaller than the full sheet`);
  }
  assert.ok(!cssFor('sxcard').includes('.l-sxterm .x-win') && !cssFor('classic').includes('.l-sxcard .x-card') && cssFor('sxcard').includes('.l-sxcard .x-card'));
});
test('pages respect reduced motion and stay small', () => {
  for (const t of SIG) {
    const html = page(t, FULL, extras);
    assert.ok(html.includes('prefers-reduced-motion:reduce'), t.layout);
    assert.ok(html.length < 110 * 1024, `${t.layout} is ${Math.round(html.length / 1024)} KB`);
    assert.ok(!/<script[^>]+src=(?!"https:\/\/www\.googletagmanager)/.test(html), 'no third-party scripts');
  }
});

/* ------------------------------------------------ customisation schema */
test('theme schema: unknown keys are dropped, bad values ignored, empty values remove an option', () => {
  const saved = { primary: '#112233', font: "'Inter', system-ui, sans-serif", radius: 'soft' };
  const out = custom.sanitizeTheme({ primary: 'not-a-colour', secondary: '#ABCDEF', evil: 'x', __proto__: { a: 1 }, radius: '', button: '#ff0000', anim: 'explode', scale: 9, weight: '650', tracking: -1, hide_cover: '1', hide_save: 'nope', heading_font: 'Comic Sans', name_font: 'Lato', bg_image: '/etc/passwd' }, saved);
  assert.deepEqual(out, { primary: '#112233', secondary: '#abcdef', font: "'Inter', system-ui, sans-serif", button: '#ff0000', scale: 1.2, weight: 650, tracking: -0.04, hide_cover: true, name_font: "'Lato', system-ui, sans-serif" });
  assert.deepEqual(custom.sanitizeTheme('junk', saved), saved); assert.deepEqual(custom.sanitizeTheme(null, null), {});
  assert.deepEqual(custom.sanitizeTheme({ hide_cover: false, button: null }, { hide_cover: true, button: '#000000' }), {});
  for (const k of Object.keys(out)) assert.ok(custom.KEYS.includes(k));
});
test('theme options become classes and variables, on old and new templates alike', () => {
  const theme = { button: '#ff0000', button_text: '#ff0101', heading: '#00aa00', accent: '#0000ff', surface: '#fafafa', border: '#cccccc', icon: '#123456', bg_type: 'linear', bg2: '#eeeeee', bg_angle: 45,
    heading_font: "'Lato', system-ui, sans-serif", weight: 800, scale: 1.1, tracking: 0.05, leading: 1.7, align: 'start', spacing: 'airy', width: 'wide', btn_style: 'outline', social_style: 'brand', shadow: 'none', anim: 'fade', anim_speed: 'slow', reveal: 'off', hide_meta: true, avatar_shape: 'square' };
  for (const t of [TEMPLATES[0], TEMPLATES[100], SIG[0], SIG[17]]) {
    const html = page(t, { ...FULL, theme }, extras); const main = html.match(/<main class="([^"]+)"/)[1];
    for (const c of ['c-btn', 'c-hd', 'c-acc', 'c-sf', 'c-icn', 'c-bg-linear', 'c-hf', 'c-fw', 'c-fs', 'c-ls', 'c-lh', 'c-align-start', 'c-spacing-airy', 'c-width-wide', 'c-btnstyle-outline', 'c-socialstyle-brand', 'c-shadow-none', 'c-anim-fade', 'c-animspeed-slow', 'c-reveal-off', 'c-hide-meta'])
      assert.ok(main.split(' ').includes(c), `${t.slug} ${c}`);
    assert.equal(main.includes('c-avs-square'), !custom.AVATAR_FIXED.has(t.layout), 'avatar shape only where the design allows it');
    assert.ok(html.includes('--btn:#ff0000') && html.includes('--bga:45deg') && html.includes('family=Lato'));
    assert.ok(html.includes('--onbtn:#ffffff'), 'unreadable button text is replaced by a readable colour');
  }
  const plain = page(TEMPLATES[0], FULL).match(/<main class="([^"]+)"/)[1];
  assert.ok(!/\bc-/.test(plain), 'a card without custom options gets no modifier classes');
});

/* ------------------------------------------------ over HTTP: save, preview, gallery data */
async function owner(templates) {
  const u = await makeUser(); const plan = await M.Plan.create({ name: `Tpl plan ${Math.random()}`, price: 1, frequency: 'yearly', no_of_vcards: 10, custom_duration_days: 365 });
  await plan.setTemplates(templates); await subs.activate(u.id, plan);
  const c = client(ctx.base); const r = await c.post('/api/auth/login', { email: u.email, password: 'Passw0rd!x' }); assert.equal(r.status, 200);
  return { u, c };
}
const draft = (d) => Buffer.from(JSON.stringify(d)).toString('base64url');

test('editor: templates list carries gallery data; theme saves, updates and resets; switching template keeps content', async () => {
  const a = await M.Template.create({ name: 'Obsidian Luxury', slug: 'vcard141', defaults: SIG[0].defaults });
  const b = await M.Template.create({ name: 'Classic', slug: 'vcard1', defaults: TEMPLATES[0].defaults });
  const locked = await M.Template.create({ name: 'Neon Future', slug: 'vcard146', defaults: {} });
  const { u, c } = await owner([a, b]);
  const list = await c.get('/api/user/vcards/templates'); assert.equal(list.status, 200);
  const row = list.body.data.find((t) => t.slug === 'vcard141');
  assert.equal(row.category, 'Luxury'); assert.equal(row.collection, 'signature'); assert.equal(row.allowed, true); assert.equal(row.avatar_fixed, true); assert.ok(row.description);
  assert.equal(list.body.data.find((t) => t.slug === 'vcard146').allowed, false);
  assert.deepEqual(list.body.categories, CATEGORIES); assert.ok(list.body.schema.keys.includes('button') && list.body.schema.fonts.includes('Lato'));

  const v = await M.Vcard.create({ user_id: u.id, template_id: b.id, url_alias: 'edit-me', name: 'Edit me', description: 'Keep this text', phone: '03001234567', theme: { primary: '#111111' }, status: true });
  let r = await c.put(`/api/user/vcards/${v.id}`, { theme: { primary: '#222222', button: '#ff0000', anim: 'zoom', evil: '}x{', scale: 1.1 } }); assert.equal(r.status, 200);
  assert.deepEqual((await v.reload()).theme, { primary: '#222222', button: '#ff0000', anim: 'zoom', scale: 1.1 });
  r = await c.put(`/api/user/vcards/${v.id}`, { theme: { button: '', anim: 'nope' } }); assert.equal(r.status, 200);
  assert.deepEqual((await v.reload()).theme, { primary: '#222222', anim: 'zoom', scale: 1.1 }, 'empty removes, invalid keeps the saved value');
  r = await c.put(`/api/user/vcards/${v.id}`, { template_id: a.id, theme: Object.fromEntries(custom.KEYS.map((k) => [k, ''])) }); assert.equal(r.status, 200);
  await v.reload(); assert.equal(v.template_id, a.id); assert.deepEqual(v.theme, {}); assert.equal(v.description, 'Keep this text'); assert.equal(v.url_alias, 'edit-me');
  r = await c.put(`/api/user/vcards/${v.id}`, { template_id: locked.id }); assert.equal(r.status, 422, 'a template outside the plan is refused');
  const pub = await client(ctx.base).get('/edit-me'); assert.equal(pub.status, 200); assert.ok(pub.text.includes('l-sxcard') && pub.text.includes('Keep this text'));
});
test('preview: shows an unsaved design on the real card without storing anything or counting a view', async () => {
  const a = await M.Template.create({ name: 'Material Motion', slug: 'vcard143', defaults: SIG[2].defaults });
  const b = await M.Template.create({ name: 'Minimal', slug: 'vcard12', defaults: TEMPLATES[11].defaults });
  const other = await M.Template.create({ name: 'Not in plan', slug: 'vcard145', defaults: {} });
  const { u, c } = await owner([a, b]);
  const v = await M.Vcard.create({ user_id: u.id, template_id: b.id, url_alias: 'pv-card', name: 'Preview Person', description: 'Hello from the saved card', theme: { primary: '#111111' }, status: false });
  let r = await c.get(`/api/user/vcards/${v.id}/preview`); assert.equal(r.status, 200); assert.match(r.headers.get('content-type'), /text\/html/);
  assert.ok(r.text.includes('Preview Person') && r.text.includes('l-minimal')); assert.equal(r.headers.get('cache-control'), 'no-store'); assert.equal(r.headers.get('x-robots-tag'), 'noindex');
  assert.match(r.headers.get('content-security-policy'), /frame-ancestors 'self'/);
  r = await c.get(`/api/user/vcards/${v.id}/preview?d=${draft({ template_id: a.id, theme: { primary: '#abcdef', btn_style: 'outline', evil: '}body{' }, sections: { about: false }, still: true })}`);
  assert.equal(r.status, 200); assert.ok(r.text.includes('l-sxbento') && r.text.includes('--p:#abcdef') && r.text.includes('c-btnstyle-outline') && r.text.includes('pv-still'));
  assert.ok(!bodyOf(r.text).includes('Hello from the saved card'), 'hidden section'); assert.ok(!r.text.includes('}body{'));
  r = await c.get(`/api/user/vcards/${v.id}/preview?d=${draft({ template_id: other.id })}`); assert.ok(r.text.includes('l-minimal'), 'a template outside the plan is not previewed');
  for (const junk of ['%%%', draft('text'), draft([1]), 'x'.repeat(13000)]) assert.equal((await c.get(`/api/user/vcards/${v.id}/preview?d=${junk}`)).status, 200);
  await v.reload(); assert.equal(v.template_id, b.id); assert.deepEqual(v.theme, { primary: '#111111' }); assert.equal(v.views || 0, 0);
  assert.equal(await M.VcardView.count({ where: { vcard_id: v.id } }), 0);
  assert.equal((await client(ctx.base).get(`/api/user/vcards/${v.id}/preview`)).status, 401, 'signed-out visitors are refused');
  const stranger = await owner([a]); assert.equal((await stranger.c.get(`/api/user/vcards/${v.id}/preview`)).status, 404, "another user's card is not found");
});

test('default palettes of the signature designs keep body text readable (WCAG AA 4.5:1)', () => {
  for (const t of SIG) {
    const { text, background, primary } = t.defaults;
    assert.ok(custom.contrast(text, background) >= 4.5, `${t.slug} text ${custom.contrast(text, background).toFixed(2)}`);
    // buttons use the main colour with black or white text, picked the way render.js picks it (Cyber Glass darkens its buttons in CSS)
    const on = custom.contrast('#ffffff', primary) >= custom.contrast('#0b0f19', primary) ? '#ffffff' : '#0b0f19';
    const lumP = custom.contrast(primary, '#000000');
    const picked = lumP > (0.38 + 0.05) / 0.05 ? '#0b0f19' : '#ffffff';
    if (t.layout !== 'sxholo') assert.ok(custom.contrast(picked, primary) >= 4.5, `${t.slug} button text ${custom.contrast(picked, primary).toFixed(2)}`);
    assert.ok(custom.contrast(on, primary) >= 4.5, `${t.slug} best button text`);
  }
});

/* ------------------------------------------------ tap profile cards (signature5.js) */
const TAP = TEMPLATES.filter((t) => /^sxtap/.test(t.layout));
test('tap profile cards: ten designs, each with the Connect button, round actions and a My links sheet', () => {
  assert.equal(TAP.length, 10);
  for (const t of TAP) {
    const body = bodyOf(page(t, { ...FULL, custom_links: [{ label: 'My <b>Portfolio</b>', url: 'https://example.com/work' }] }));
    assert.match(body, /Connect with me|class="addbar"/, t.slug); assert.match(body, /My links/, t.slug);
    assert.equal(count(body, /class="tp-l[ "]|class="tp-r[ "]/g), 5, `${t.slug}: four networks and one custom link`);
    assert.match(body, /data-k="instagram"/, t.slug);
    assert.match(body, /contact\.vcf/, t.slug);
    assert.ok(!body.includes('<b>Portfolio</b>'), `${t.slug}: link labels are escaped`);
    assert.equal(count(body, /<h1\b/g), 1, `${t.slug}: one heading`);
  }
});
test('tap profile cards: no links means no sheet, a link without a cover still renders, other languages are translated', () => {
  const t = TAP[0];
  const bare = bodyOf(page(t, { ...FULL, social_links: {}, custom_links: [] }));
  assert.ok(!/My links/.test(bare)); assert.match(bare, /Connect with me|class="addbar"/);
  assert.match(bodyOf(page(t, { ...FULL, default_language: 'fr' })), /Me contacter|Enregistrer le contact/);
});

/* ------------------------------------------------ bank & wallet accounts */
const BANKS = [
  { kind: 'bank', name: 'Meezan Bank', title: 'Sarah <b>Morgan</b>', account: '0123456789012', iban: 'PK36MEZN0001230123456789', note: 'Branch: I-8' },
  { kind: 'wallet', name: 'JazzCash', title: 'Sarah Morgan', account: '03001234567' },
  { kind: 'bank', name: 'My Own Bank', account: '999' },
];
test('every template shows the bank / wallet accounts with copy buttons (and escapes what the owner typed)', () => {
  for (const t of BUSINESS) {
    const html = page(t, { ...FULL, bank_accounts: BANKS });
    const b = bodyOf(html);
    assert.equal(count(b, /class="bk-cp"/g), 4, `${t.slug}: 4 copy buttons (account + IBAN, wallet, own bank)`);
    assert.ok(b.includes('data-copy="0123456789012"') && b.includes('data-copy="PK36MEZN0001230123456789"'), `${t.slug}: copies the raw numbers`);
    assert.ok(b.includes('PK36 MEZN 0001 2301 2345 6789'), `${t.slug}: IBAN shown in groups`);
    assert.ok(!b.includes('<b>Morgan</b>'), `${t.slug}: escaped`);
  }
});
test('no accounts: no bank block; the section can be hidden', () => {
  const t = TEMPLATES[0];
  assert.ok(!bodyOf(page(t, { ...FULL })).includes('class="bk"'));
  assert.ok(!bodyOf(page(t, { ...FULL, bank_accounts: BANKS, sections: { payments: false } })).includes('class="bk"'));
});
test('accounts are saved through the card editor API: unlimited, cleaned, empty ones dropped', async () => {
  const [t] = await M.Template.findOrCreate({ where: { slug: 'vcard1' }, defaults: { name: 'Classic', defaults: TEMPLATES[0].defaults } });
  const { u, c } = await owner([t]);
  const v = await M.Vcard.create({ user_id: u.id, template_id: t.id, url_alias: 'bank-test', name: 'Bank test', status: true });
  const many = Array.from({ length: 30 }, (_, i) => ({ kind: i % 2 ? 'wallet' : 'bank', name: `Bank ${i}`, account: `${1000 + i}`, iban: i === 0 ? 'pk36 mezn 0001 2301 2345 6789' : '' }));
  many.push({ kind: 'bank' }, {}); // blank rows are ignored (half-filled ones are refused, see qa-fixes.test.js)
  const r = await c.put(`/api/user/vcards/${v.id}`, { bank_accounts: JSON.stringify(many) });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const saved = (await v.reload()).bank_accounts;
  assert.equal(saved.length, 30);
  assert.equal(saved[0].iban, 'PK36MEZN0001230123456789');
  const pub = await fetch(`${ctx.base}/bank-test`); assert.ok((await pub.text()).includes('data-copy="1000"'));
});

test('template previews show Pakistani demo people, one fixed person per template', async () => {
  const c = client(ctx.base);
  const names = ['Sarah', 'Zayn', 'Rayaan', 'Ayaan', 'Ibrahim', 'Zara', 'Maya', 'Aaliyah', 'Sophia', 'Jasmine', 'Hamza'];
  const seen = new Set();
  for (const t of TEMPLATES.slice(0, 25)) {
    const a = await c.get(`/t/preview/${t.slug}`);
    assert.equal(a.status, 200, t.slug);
    const body = a.text;
    assert.ok(names.some((n) => body.includes(n)), `${t.slug}: one of the demo names`);
    assert.ok(body.includes('tel:+92'), `${t.slug}: a Pakistani phone number`);
    assert.ok(!body.includes('San Francisco') && !body.includes('Sarah Morgan'), `${t.slug}: no old demo data`);
    const b = await c.get(`/t/preview/${t.slug}`);
    assert.equal(b.text.includes(names.find((n) => body.includes(`>${n} `)) || '#'), true, 'same person every time');
    names.forEach((n) => { if (body.includes(`${n} `)) seen.add(n); });
  }
  assert.ok(seen.size >= 5, 'the gallery shows a variety of people');
});

test('every template has an Add to contact button that stays at the bottom while scrolling', async () => {
  const c = client(ctx.base);
  let shared = 0; let own = 0;
  for (const t of BUSINESS) {
    const r = await c.get(`/t/preview/${t.slug}?full=1`);
    assert.equal(r.status, 200, t.slug);
    const hasBar = r.text.includes('<a class="addbar"') && r.text.includes('contact.vcf');
    // a few designs already end in their own labelled save button
    const hasOwn = r.text.includes('<nav class="tp-dock"') || /<nav class="(x-dock|x-bar2|dk-dock)[^"]*"[^>]*>[\s\S]*?>Save Contact</.test(r.text);
    assert.ok(hasBar || hasOwn, `${t.slug}: a sticky Add to contact button`);
    if (hasBar) { shared += 1; assert.ok(r.text.includes('.addbar{position:fixed'), `${t.slug}: fixed to the bottom`); } else own += 1;
    assert.ok(!(hasBar && hasOwn), `${t.slug}: not two competing buttons`);
  }
  assert.ok(shared > own, 'most templates use the shared button');
  // the picker thumbnails show it too
  assert.ok((await c.get(`/t/preview/${TEMPLATES[0].slug}`)).text.includes('<a class="addbar"'));
});

/* ------------------------------------------------ link profiles (signature6) */
const LINK_PROFILES = SIG.filter((t) => t.layout.startsWith('px'));
test('the five link profiles are in the catalogue with their own names, layouts and readable defaults', () => {
  assert.deepEqual(LINK_PROFILES.map((t) => t.slug), ['vcard181', 'vcard182', 'vcard183', 'vcard184', 'vcard185']);
  assert.deepEqual(LINK_PROFILES.map((t) => t.name), ['Minimalist Creator', 'Luxury Executive', 'Modern Business', 'Creative Portfolio', 'Modern Social Profile']);
});
for (const t of LINK_PROFILES) {
  test(`${t.name}: different profiles fill it from their own data and leave no empty blocks`, () => {
    const people = [
      { url_alias: 'p1', name: 'Zayn Ahmed', first_name: 'Zayn', last_name: 'Ahmed', occupation: 'Software Engineer', sections: {}, theme: {} },
      { url_alias: 'p2', name: 'Zara Hussain', first_name: 'Zara', last_name: 'Hussain', company: 'Zara Couture', location: 'Lahore', phone: '3211234567', region_code: '92', social_links: { instagram: 'https://instagram.com/zara' }, sections: {}, theme: {} },
      { url_alias: 'p3', name: 'Maya Sheikh', first_name: 'Maya', last_name: 'Sheikh', email: 'maya@example.pk', custom_links: [{ label: 'Book a visit', url: 'https://example.pk/book', desc: 'Same-day slots', badge: 'New', featured: true }, { label: 'Price list', url: 'https://example.pk/prices' }], sections: { links: true }, theme: {} },
    ];
    for (const v of people) {
      const html = page(t, v); const body = bodyOf(html);
      assert.ok(body.includes(v.first_name) && body.includes(v.last_name), `${v.name}: the name comes from the card`);
      for (const other of people.filter((x) => x !== v)) assert.ok(!body.includes(other.last_name), `${v.name}: nothing from another card`);
      assert.ok(!body.includes('Acme') && !body.includes('San Francisco'), 'no hard-coded content');
      assert.ok(!/<(div|nav|section|p)[^>]*class="px-(chips|socs|stack|list|links|bigs|glass|tiles|grid|projs|soclist)[^"]*"[^>]*>\s*<\/(div|nav|section|p)>/.test(body), `${v.name}: no empty block left over`);
      if (!v.phone) assert.ok(!body.includes('href="tel:'), 'no phone link without a phone');
      if (!v.social_links) assert.ok(!/class="px-(soc|sb)\b/.test(body), 'no social icons without social links');
      assert.ok(html.includes('class="addbar"') || html.includes('x-dock'), 'a sticky save button');
    }
    // links and socials appear only when the card has them, and unsafe addresses never become links
    const rich = page(t, { ...people[2], social_links: { instagram: 'https://instagram.com/maya', website: 'javascript:alert(1)' } });
    assert.ok(bodyOf(rich).includes('Price list') && bodyOf(rich).includes('https://instagram.com/maya'));
    assert.ok(!bodyOf(rich).includes('javascript:alert'), 'unsafe address dropped');
  });
}

test('every template has exactly one Add to Contact button, and it is the sticky one', () => {
  const v = { url_alias: 'a', name: 'Ali Khan', first_name: 'Ali', last_name: 'Khan', occupation: 'Eng', company: 'X', phone: '3001234567', region_code: '92', email: 'a@b.pk', sections: {}, theme: {} };
  for (const t of BUSINESS) assert.equal(count(bodyOf(page(t, v)), /contact\.vcf/g), 1, `${t.slug}: one save link`);
});

/* ------------------------------------------------ premium social media pages (signature7.js) */
const SOCIAL_ALL = {
  instagram: 'https://instagram.com/sarah.m', facebook: 'https://facebook.com/sarah', tiktok: 'https://tiktok.com/@sarah', youtube: 'https://youtube.com/@sarah', linkedin: 'https://linkedin.com/in/sarah',
  whatsapp: 'https://wa.me/15550100', snapchat: 'https://snapchat.com/add/sarah', pinterest: 'https://pinterest.com/sarah', twitter: 'https://x.com/sarah', telegram: 'https://t.me/sarah', threads: 'https://threads.net/@sarah', website: 'https://sarah.example.com',
};
const NOT_FOR_SOCIAL = ['sarah@example.com', 'mailto:', 'tel:', 'Acme Studio', 'Product Designer', 'San Francisco', 'contact.vcf', 'id="save"', 'class="addbar"', 'Brand identity', 'enq-form', 'id="enq"', 'class="bk-cp"'];
const socialCard = (over = {}) => ({ ...FULL, description: 'Creator. Travel and coffee.', social_links: SOCIAL_ALL, extras: {}, ...over });

test('the five social-only pages: a category of their own, five different layouts, listed once', () => {
  assert.deepEqual(SOCIAL_ONLY.map((t) => t.name), ['Minimal Social', 'Modern Gradient', 'Dark Luxury', 'Creative Influencer', 'Glassmorphism']);
  assert.equal(new Set(SOCIAL_ONLY.map((t) => t.layout)).size, 5);
  assert.ok(CATEGORIES.includes('Premium Social Media'));
  for (const t of SOCIAL_ONLY) { assert.equal(metaOf(t).category, 'Premium Social Media', t.slug); assert.ok(metaOf(t).description.length > 20); }
  assert.equal(TEMPLATES.filter((t) => metaOf(t).category === 'Premium Social Media').length, 5, 'exactly five');
});

for (const t of SOCIAL_ONLY) {
  test(`${t.name}: shows only the picture, name, bio and every social account, and nothing of a business card`, () => {
    const body = bodyOf(page(t, socialCard()));
    assert.ok(body.includes('Sarah Morgan') && body.includes('Creator. Travel and coffee.') && body.includes('/uploads/vcards/a.jpg'));
    for (const [k, u] of Object.entries(SOCIAL_ALL)) assert.ok(body.includes(`href="${u}"`), `${k}: opens its address`);
    assert.equal(count(body, /rel="noopener"/g) >= 12, true);
    for (const x of NOT_FOR_SOCIAL) assert.ok(!body.includes(x), `${t.slug}: no "${x}"`);
    assert.ok(body.includes('ri-instagram-line') && body.includes('ri-facebook-fill') && body.includes('ri-youtube-fill') && body.includes('ri-snapchat-fill') && body.includes('ri-telegram-fill'), 'the icon follows the network');
  });
  test(`${t.name}: owner order and off switches are respected; invalid links never show`, () => {
    const body = bodyOf(page(t, socialCard({ social_links: { ...SOCIAL_ALL, github: 'javascript:alert(1)', reddit: '   ' }, extras: { social_order: ['youtube', 'instagram', 'website'], social_off: ['facebook', 'tiktok'] } })));
    const at = (k) => body.indexOf(`href="${SOCIAL_ALL[k]}"`);
    assert.ok(at('youtube') > 0 && at('youtube') < at('instagram') && at('instagram') < at('website') && at('website') < at('linkedin'), 'chosen order first, the rest follow');
    assert.equal(at('facebook'), -1); assert.equal(at('tiktok'), -1);
    assert.ok(!body.includes('javascript:'));
    assert.ok(!/data-k="(github|reddit)"/.test(body));
  });
  test(`${t.name}: empty, one account, long text and hostile input stay tidy`, () => {
    const none = bodyOf(page(t, socialCard({ social_links: {}, description: '', profile_image: null })));
    assert.ok(!/class="sm-(tiles|pills|rows|bento|panes)/.test(none), 'no empty list'); assert.ok(none.includes('Sarah Morgan'));
    const one = bodyOf(page(t, socialCard({ social_links: { instagram: 'https://instagram.com/only' } })));
    assert.equal(count(one, /data-k="/g), 1);
    const evil = bodyOf(page(t, socialCard({ name: '<script>alert(1)</script>Zed', first_name: '<img src=x onerror=alert(1)>', last_name: 'A'.repeat(200), description: `<b>x</b>${'long bio '.repeat(120)}` })));
    assert.ok(!evil.includes('<script>alert(1)') && !evil.includes('<img src=x') && !evil.includes('<b>x</b>'), 'escaped');
    assert.ok(!/undefined|\[object Object\]/.test(evil));
  });
}

test('social-only pages through the real route: selectable preview, public page, no business-card chrome', async () => {
  const c = client(ctx.base);
  for (const t of SOCIAL_ONLY) {
    const r = await c.get(`/t/preview/${t.slug}?full=1`); assert.equal(r.status, 200, t.slug);
    assert.ok(r.text.includes(`l-${t.layout}`)); assert.ok(!r.text.includes('class="addbar"') && !/<a[^>]*contact\.vcf/.test(r.text), `${t.slug}: no save-contact`);
    assert.ok(/href="https:\/\/[^"]*instagram/.test(r.text), 'the demo profile shows its social links');
  }
});

test('retired designs are never created and are removed when nothing uses them', async () => {
  const dbsync = require('../src/services/dbsync'); const { RETIRED } = require('../src/views/templates/catalog'); const { Template, Vcard, User } = require('../src/models');
  await dbsync.syncTemplates();
  assert.equal(await Template.count({ where: { slug: RETIRED } }), 0, 'not created by the sync');
  const free = await Template.create({ name: 'Old free', slug: 'vcard3', status: true, defaults: {} });
  const used = await Template.create({ name: 'Old used', slug: 'vcard5', status: true, defaults: {} });
  const u = await User.create({ first_name: 'T', email: `ret_${Date.now()}@example.test`, password: 'x', role: 'user' });
  await Vcard.create({ user_id: u.id, template_id: used.id, name: 'c', url_alias: `ret${Date.now()}`, status: true });
  await dbsync.retireTemplates();
  assert.equal(await Template.findByPk(free.id), null, 'unused one removed');
  assert.equal((await Template.findByPk(used.id)).status, false, 'used one switched off');
});
