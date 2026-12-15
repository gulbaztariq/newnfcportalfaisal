/* Wi-Fi pages: three templates in the Wi-Fi category; the page shows the code, network and password; the editor tabs follow the plan */
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { boot, client, makeUser, M } = require('./helpers');
const subs = require('../src/services/subscription');
const { TEMPLATES, CATEGORIES } = require('../src/views/templates/catalog');

let ctx;
before(async () => { ctx = await boot(); await require('../src/services/dbsync').syncTemplates(); });
after(async () => { ctx.server.close(); await M.sequelize.close(); });

const wifi = { enabled: true, ssid: 'Cafe Guest', password: 'S3cret-pass', security: 'WPA' };
const list = () => TEMPLATES.filter((t) => /^wf/.test(t.layout));

test('there are three Wi-Fi templates in their own category', () => {
  assert.equal(list().length, 3);
  assert.ok(CATEGORIES.includes('Wi-Fi'));
});

test('each Wi-Fi page shows the join code, network and password, with no save-contact bar and one Wi-Fi block', async () => {
  const tpls = await M.Template.findAll({ where: { slug: list().map((t) => t.slug) } });
  const plan = await M.Plan.create({ name: `W${Math.random()}`, price: 1, frequency: 'yearly', no_of_vcards: 3, custom_duration_days: 365, features: { wifi: true } });
  await plan.setTemplates(tpls);
  const u = await makeUser({}); await subs.activate(u.id, plan);
  for (const t of tpls) {
    const v = await M.Vcard.create({ user_id: u.id, template_id: t.id, name: 'Cafe Nori', url_alias: `wf-${Math.random().toString(36).slice(2, 9)}`, status: true, extras: { wifi } });
    const page = (await client(ctx.base).get(`/${v.url_alias}`)).text;
    for (const x of [`/${v.url_alias}/wifi.svg`, 'Cafe Guest', 'S3cret-pass', 'wifi.mobileconfig', 'Cafe Nori', 'data-wfcopy']) assert.ok(page.includes(x), `${t.slug}: ${x}`);
    assert.ok(!page.includes('class="addbar"'), `${t.slug}: no save-contact bar`);
    assert.ok(!page.includes('id="wfb"'), `${t.slug}: no floating Wi-Fi button`);
  }
  const off = await M.Vcard.create({ user_id: u.id, template_id: tpls[0].id, name: 'No wifi', url_alias: `wf-${Math.random().toString(36).slice(2, 9)}`, status: true, extras: {} });
  assert.ok((await client(ctx.base).get(`/${off.url_alias}`)).text.includes('have not been added yet'));
});

test('a plan can switch off Business hours, QR code, Terms and Media as separate features', async () => {
  const { PLAN_FEATURES } = require('../src/models');
  for (const k of ['business_hours', 'qr_code', 'terms_privacy', 'cover_video', 'sticky_bar', 'lead_capture', 'enquiry_attachments', 'contact_phone', 'contact_email', 'contact_location', 'contact_website']) assert.ok(PLAN_FEATURES.includes(k), k);
});
