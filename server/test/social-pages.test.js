/* Social-only pages through the real editor routes: saving, validating, switching off and ordering social accounts, switching template, public page */
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { boot, client, makeUser, M } = require('./helpers');
const subs = require('../src/services/subscription');
const { TEMPLATES } = require('../src/views/templates/catalog');

let ctx; let oc; let owner; let classic; let socialTpl; let card;
before(async () => {
  ctx = await boot();
  const rows = {};
  for (const t of TEMPLATES.filter((x) => ['vcard1', 'vcard186', 'vcard187', 'vcard188', 'vcard189', 'vcard190'].includes(x.slug))) rows[t.slug] = await M.Template.create({ name: t.name, slug: t.slug, status: true, defaults: t.defaults });
  classic = rows.vcard1; socialTpl = rows;
  const plan = await M.Plan.create({ name: 'Social plan', price: 1, frequency: 'yearly', no_of_vcards: 10, custom_duration_days: 365, features: { social_links: true } });
  await plan.setTemplates(Object.values(rows));
  owner = await makeUser({}); await subs.activate(owner.id, plan);
  oc = client(ctx.base); await oc.post('/api/auth/login', { email: owner.email, password: 'Passw0rd!x' });
  card = await M.Vcard.create({ user_id: owner.id, template_id: classic.id, name: 'Sarah Morgan', first_name: 'Sarah', last_name: 'Morgan', url_alias: 'sarah-social', status: true, email: 'sarah@example.com', phone: '5550100', company: 'Acme', occupation: 'Designer', description: 'Creator.' });
});
after(async () => { ctx.server.close(); await M.sequelize.close(); });

test('social links: bad addresses are refused with a clear message, a bare address gets https://, empty ones are dropped', async () => {
  const bad = await oc.put(`/api/user/vcards/${card.id}`, { social_links: { instagram: 'javascript:alert(1)' } });
  assert.equal(bad.status, 422); assert.match(JSON.stringify(bad.body.errors), /Instagram/);
  assert.equal((await oc.put(`/api/user/vcards/${card.id}`, { social_links: { tiktok: 'not a link' } })).status, 422);
  const ok = await oc.put(`/api/user/vcards/${card.id}`, { social_links: { instagram: 'instagram.com/sarah', threads: 'https://threads.net/@sarah', youtube: '', x: '' } });
  assert.equal(ok.status, 200, ok.text);
  const links = (await M.Vcard.findByPk(card.id)).social_links;
  assert.deepEqual(links, { instagram: 'https://instagram.com/sarah', threads: 'https://threads.net/@sarah' });
});

test('order and off switches are saved with the card, junk keys are cleaned, and an existing card keeps working', async () => {
  const save = await oc.put(`/api/user/vcards/${card.id}`, { social_links: { instagram: 'https://instagram.com/sarah', youtube: 'https://youtube.com/@sarah', tiktok: 'https://tiktok.com/@sarah' }, extras: { social_order: ['tiktok', 'instagram', '<b>x</b>', 'tiktok'], social_off: ['youtube', 'x y'] } });
  assert.equal(save.status, 200, save.text);
  const x = (await M.Vcard.findByPk(card.id)).extras;
  assert.deepEqual(x.social_order, ['tiktok', 'instagram']); assert.deepEqual(x.social_off, ['youtube']);
  // a classic card shows the same accounts in the owner's order, minus the one switched off
  const html = (await client(ctx.base).get('/sarah-social')).text;
  assert.ok(html.indexOf('tiktok.com') > 0 && html.indexOf('tiktok.com') < html.indexOf('instagram.com/sarah')); assert.ok(!html.includes('youtube.com/@sarah'));
});

test('switching the card to each social-only template publishes it with only the social content; switching back restores the business card', async () => {
  for (const slug of ['vcard186', 'vcard187', 'vcard188', 'vcard189', 'vcard190']) {
    const sw = await oc.put(`/api/user/vcards/${card.id}`, { template_id: socialTpl[slug].id }); assert.equal(sw.status, 200, `${slug}: ${sw.text}`);
    const r = await client(ctx.base).get('/sarah-social'); assert.equal(r.status, 200, slug);
    const t = TEMPLATES.find((x) => x.slug === slug);
    assert.ok(r.text.includes(`l-${t.layout}`), `${slug}: the selected template is the one published`);
    assert.ok(r.text.includes('Sarah Morgan') && r.text.includes('instagram.com/sarah'));
    const body = r.text.split('</style>').pop().split('<script')[0];
    for (const no of ['sarah@example.com', 'Acme', 'Designer', 'contact.vcf', 'tel:', 'mailto:']) assert.ok(!body.includes(no), `${slug}: no ${no}`);
  }
  assert.equal((await oc.put(`/api/user/vcards/${card.id}`, { template_id: classic.id })).status, 200);
  const back = await client(ctx.base).get('/sarah-social');
  assert.ok(/<a[^>]*contact\.vcf/.test(back.text) && back.text.includes('Acme'), 'the business card is back, nothing was lost');
  assert.equal((await M.Vcard.findByPk(card.id)).company, 'Acme', 'the business data was never touched');
});

test('the database upgrade adds the catalogue templates that have no row yet (and leaves the others alone)', async () => {
  const { syncTemplates } = require('../src/services/dbsync');
  const gone = await M.Template.findOne({ where: { slug: 'vcard189' } });
  const kept = await M.Template.findOne({ where: { slug: 'vcard186' } });
  await gone.destroy();
  const n = await syncTemplates();
  assert.ok(n >= 1); assert.ok(await M.Template.findOne({ where: { slug: 'vcard189' } }), 'the missing one is back');
  assert.equal((await M.Template.findByPk(kept.id)).slug, 'vcard186', 'existing rows are untouched');
  assert.equal(await syncTemplates() >= 0, true);
});
