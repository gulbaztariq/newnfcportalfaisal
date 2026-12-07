/* Stamp cards: the owner's own colours, font, corners, stamp shape and section order */
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { boot, client, makeUser, M } = require('./helpers');
const stamps = require('../src/services/stamps');

let ctx; let o; let anon; let prog;
before(async () => {
  ctx = await boot();
  const plan = await M.Plan.create({ name: 'Loyalty T', kind: 'loyalty', price: 10, frequency: 'yearly', no_of_vcards: 0, custom_duration_days: 365, max_customers: 50, features: { stamp_cards: true } });
  const owner = await makeUser({}); await require('../src/services/subscription').activate(owner.id, plan);
  o = client(ctx.base); await o.post('/api/auth/login', { email: owner.email, password: 'Passw0rd!x' });
  anon = client(ctx.base);
});
after(async () => { ctx.server.close(); await M.sequelize.close(); });
const body = (extra = {}) => ({ name: 'Cafe', reward: 'Free coffee', stamps_required: 3, max_per_visit: 1, cooldown_minutes: 0, pin: '1111', ...extra });
const pageOf = async (slug, token) => { const r = await anon.get(`/stamps/${slug}/c/${token}`); return typeof r.body === 'string' ? r.body : r.text || ''; };

test('the theme is normalised: unknown choices are refused, every section is kept once, the stamp grid cannot be hidden', () => {
  const e = {}; const t = stamps.normTheme({ bg: '#FFF8E7', font: 'comic', sections: [{ id: 'terms', show: true }, { id: 'stamps', show: false }, { id: 'terms' }, { id: 'nope' }] }, e);
  assert.equal(t.bg, '#fff8e7'); assert.equal(t.font, 'default'); assert.ok(e.font && e.sections);
  assert.equal(t.sections.length, Object.keys(stamps.SECTIONS).length);
  assert.equal(t.sections[0].id, 'terms'); assert.equal(t.sections.find((x) => x.id === 'stamps').show, true);
});

test('bad colours and fonts are rejected when saving', async () => {
  assert.equal((await o.put('/api/user/stamps', body({ theme: { bg: 'red' } }))).status, 422);
  assert.equal((await o.put('/api/user/stamps', body({ theme: { font: 'comic' } }))).status, 422);
  assert.equal((await o.put('/api/user/stamps', body({ theme: { bg: '#123456;}</style><script>' } }))).status, 422);
});

test('a saved theme changes the customer card: colours, font, shape and section order', async () => {
  const theme = { bg: '#fff8e7', card: '#ffffff', text: '#3b2a1a', hero: '#3b2a1a', hero_text: '#fde68a', font: 'serif', corners: 'sharp', stamp: 'square',
    sections: [{ id: 'terms', show: true }, { id: 'stamps', show: true }, { id: 'reward', show: true }, { id: 'who', show: false }, { id: 'rules', show: true }, { id: 'nearby', show: true }, { id: 'info', show: false }] };
  const r = await o.put('/api/user/stamps', body({ theme })); assert.equal(r.status, 200); prog = r.body.program;
  assert.equal(prog.theme.font, 'serif'); assert.equal(prog.theme.sections[0].id, 'terms');
  const j = await anon.post(`/stamps/${prog.slug}/join`, { name: 'Zed', phone: '0300 7777777' });
  const html = await pageOf(prog.slug, j.body.token);
  assert.match(html, /--bg:#fff8e7/); assert.match(html, /Georgia/); assert.match(html, /--r:8%/); assert.match(html, /body \.hero\{background:#3b2a1a!important\}/);
  assert.ok(html.indexOf('class="terms"') < html.indexOf('id="grid"') && html.indexOf('id="grid"') < html.indexOf('Your reward'));
  assert.doesNotMatch(html, /Rewards used/); assert.doesNotMatch(html, /id="fb"/);
  const script = [...html.matchAll(/<script nonce="[^"]+">([\s\S]*?)<\/script>/g)].map((m) => m[1]).join('\n');
  assert.doesNotThrow(() => new Function(script));
});

test('without the branding feature the standard look is kept and a theme cannot be saved', async () => {
  const plain = await makeUser({}); const plan = await M.Plan.create({ name: 'Cards T', kind: 'cards', price: 5, frequency: 'monthly', no_of_vcards: 1, features: { stamp_cards: true } });
  await require('../src/services/subscription').activate(plain.id, plan);
  const p = client(ctx.base); await p.post('/api/auth/login', { email: plain.email, password: 'Passw0rd!x' });
  assert.equal((await p.put('/api/user/stamps', body({ theme: { bg: '#000000' } }))).status, 422);
  const view = stamps.programView(await M.StampProgram.findByPk(prog.id)); assert.equal(view.theme, null);
});

test('a theme read back from the server (unset choices come back as "default") can be saved again', async () => {
  assert.equal((await o.put('/api/user/stamps', body({ theme: { bg: '#111111' } }))).status, 200);
  const th = stamps.normTheme({ bg: '#111111' });
  assert.equal(th.corners, 'default');
  assert.equal((await o.put('/api/user/stamps', body({ theme: th }))).status, 200);
});
