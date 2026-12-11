/* Luggage Tag: Luggage details feature, five luggage templates, the page shows plate / owner buttons / emergency info only when the plan allows */
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { boot, client, makeUser, M } = require('./helpers');
const subs = require('../src/services/subscription');
const { TEMPLATES } = require('../src/views/templates/catalog');

let ctx;
before(async () => { ctx = await boot(); await require('../src/services/dbsync').syncTemplates(); });
after(async () => { ctx.server.close(); await M.sequelize.close(); });

const bag = { enabled: true, tag: 'NFC-1042', brand: 'Samsonite', kind: 'Suitcase', color: 'Blue', trip: 'Lahore to Dubai', reward: 'Reward offered', note: 'Please call me', contact_name: 'Sara', contact_phone: '+92 300 1112223' };

async function setup(features) {
  const slugs = TEMPLATES.filter((t) => /^lug/.test(t.layout)).map((t) => t.slug);
  const tpls = await M.Template.findAll({ where: { slug: slugs } });
  const plan = await M.Plan.create({ name: `Car${Math.random()}`, price: 1, frequency: 'yearly', no_of_vcards: 3, custom_duration_days: 365, features });
  await plan.setTemplates(tpls);
  const u = await makeUser({}); await subs.activate(u.id, plan);
  const c = client(ctx.base); await c.post('/api/auth/login', { email: u.email, password: 'Passw0rd!x' });
  return { u, c, tpls };
}

test('there are five luggage sticker templates in their own category', () => {
  const list = TEMPLATES.filter((t) => /^lug/.test(t.layout));
  assert.equal(list.length, 5);
  assert.equal(require('../src/views/templates/catalog').CATEGORIES.includes('Luggage Tag'), true);
});

test('each luggage template shows plate, call buttons and emergency info; car details can be saved with a plan that has them', async () => {
  const { u, c, tpls } = await setup({ contact_details: true, bag_details: true });
  assert.equal(tpls.length, 5);
  for (const t of tpls) {
    const v = await M.Vcard.create({ user_id: u.id, template_id: t.id, name: 'Owner Ali', first_name: 'Ali', url_alias: `car-${Math.random().toString(36).slice(2, 9)}`, status: true, region_code: '92', phone: '3001234567', extras: { bag } });
    const page = (await client(ctx.base).get(`/${v.url_alias}`)).text;
    for (const x of ['NFC-1042', 'Samsonite', 'tel:', 'sms:', 'Other people to call', 'Please call me', 'Lahore to Dubai']) assert.ok(page.includes(x), `${t.slug}: ${x}`);
  }
  const v = await M.Vcard.create({ user_id: u.id, template_id: tpls[0].id, name: 'Saved', url_alias: `car-${Math.random().toString(36).slice(2, 9)}`, status: true });
  const r = await c.put(`/api/user/vcards/${v.id}`, { name: 'Saved', extras: { bag: { ...bag, tag: ' nfc 9 ', photo: '/evil.png' } } });
  assert.equal(r.status, 200, r.text);
  const saved = (await M.Vcard.findByPk(v.id)).extras.bag;
  assert.equal(saved.tag, 'NFC 9'); assert.equal(saved.photo, '');
});

test('without Luggage details nothing of the car is saved or shown', async () => {
  const { u, c, tpls } = await setup({ contact_details: true });
  const v = await M.Vcard.create({ user_id: u.id, template_id: tpls[0].id, name: 'No car', url_alias: `car-${Math.random().toString(36).slice(2, 9)}`, status: true, phone: '3001234567', extras: { bag } });
  const page = (await client(ctx.base).get(`/${v.url_alias}`)).text;
  assert.ok(!page.includes('Samsonite') && !page.includes('Please call me'));
  const r = await c.put(`/api/user/vcards/${v.id}`, { name: 'No car', extras: { bag } });
  assert.equal(r.status, 200, r.text);
  assert.equal((await M.Vcard.findByPk(v.id)).extras.bag, null);
});

test('bag photo upload needs the feature and is kept when the card is saved', async () => {
  const { u, c, tpls } = await setup({ contact_details: true, bag_details: true });
  const v = await M.Vcard.create({ user_id: u.id, template_id: tpls[0].id, name: 'Pic', url_alias: `car-${Math.random().toString(36).slice(2, 9)}`, status: true });
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
  const fd = new FormData(); fd.append('photo', new Blob([png], { type: 'image/png' }), 'car.png');
  const up = await c.post(`/api/user/vcards/${v.id}/bag-photo`, fd);
  assert.equal(up.status, 200, up.text);
  assert.match(up.body.data.photo, /^\/uploads\//);
  await c.put(`/api/user/vcards/${v.id}`, { name: 'Pic', extras: { bag: { ...bag, photo: '/other.png' } } });
  assert.equal((await M.Vcard.findByPk(v.id)).extras.bag.photo, up.body.data.photo);
  const del = await c.del(`/api/user/vcards/${v.id}/bag-photo`);
  assert.equal(del.status, 200); assert.equal((await M.Vcard.findByPk(v.id)).extras.bag.photo, '');
  const other = await setup({ contact_details: true });
  const w = await M.Vcard.create({ user_id: other.u.id, template_id: other.tpls[0].id, name: 'X', url_alias: `car-${Math.random().toString(36).slice(2, 9)}`, status: true });
  const fd2 = new FormData(); fd2.append('photo', new Blob([png], { type: 'image/png' }), 'car.png');
  assert.equal((await other.c.post(`/api/user/vcards/${w.id}/bag-photo`, fd2)).status, 422);
});
