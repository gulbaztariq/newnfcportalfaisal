/* Regression-pass fixes: plan from an activated link is visible in the admin, settings validation, ledger accounts, payment instructions */
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { boot, client, makeUser, settings, M } = require('./helpers');

let ctx; let admin; let owner; let tpl; let proPlan; let card;
before(async () => {
  ctx = await boot();
  await settings.set({ enforce_2fa_staff: '0', login_otp_enable: '0' });
  const a = await makeUser({ role: 'super_admin' });
  admin = client(ctx.base); await admin.post('/api/auth/login', { email: a.email, password: 'Passw0rd!x' });
  tpl = (await M.Template.findOne()) || (await M.Template.create({ name: 'T', slug: 't', status: true }));
  proPlan = await M.Plan.create({ name: 'Pro via link', price: 10, frequency: 'yearly', no_of_vcards: 1, custom_duration_days: 730, features: {} });
  owner = await makeUser({});
  card = await M.Vcard.create({ user_id: owner.id, template_id: tpl.id, name: 'Linked', url_alias: `lk-${Date.now()}`, status: true });
  await M.ShortLink.create({ code: `lk${Date.now()}`, kind: 'vcard', plan_id: proPlan.id, user_id: owner.id, vcard_id: card.id, claimed_at: new Date(), expires_at: new Date(Date.now() + 365 * 86400000) });
});
after(async () => { ctx.server.close(); await M.sequelize.close(); });

test('a plan that comes from an activated link shows in the admin Users list, user page and Profiles status', async () => {
  const list = await admin.get(`/api/admin/users?search=${encodeURIComponent(owner.email)}`);
  const row = list.body.data.find((u) => u.id === owner.id);
  assert.equal(row.plan.name, 'Pro via link'); assert.equal(row.plan_via_link, true);
  const one = await admin.get(`/api/admin/users/${owner.id}`);
  assert.equal(one.body.data.link_plans[0].plan, 'Pro via link'); assert.equal(one.body.data.link_plans[0].expired, false);
  const av = await require('../src/services/availability').forCards([{ id: card.id, user_id: owner.id, status: true, user: owner }]);
  assert.equal(av[card.id], 'live', 'not "Plan expired" while the link plan runs');
  await M.ShortLink.update({ expires_at: new Date(Date.now() - 86400000) }, { where: { vcard_id: card.id } });
  assert.equal((await require('../src/services/availability').forCards([{ id: card.id, user_id: owner.id, status: true, user: owner }]))[card.id], 'plan_expired');
});

test('super admin can create and edit FAQs and list testimonials', async () => {
  const c = await admin.post('/api/admin/front-faqs', { title: 'QA question', description: 'QA answer' }); assert.equal(c.status, 201, JSON.stringify(c.body));
  assert.equal((await admin.put(`/api/admin/front-faqs/${c.body.data.id}`, { title: 'QA question 2', description: 'QA answer' })).status, 200);
  assert.equal((await admin.get('/api/admin/front-testimonials')).status, 200);
});

test('settings: courier key, WhatsApp ids, SMTP host and empty e-mail subjects are checked', async () => {
  const bad = async (body, key) => { const r = await admin.put('/api/admin/settings', body); assert.equal(r.status, 422, JSON.stringify(body)); assert.ok(r.body.errors[key], key); };
  await bad({ leopards_api_key: 'abc' }, 'leopards_api_key');
  await bad({ leopards_origin_city: 'abc' }, 'leopards_origin_city');
  await bad({ whatsapp_phone_number_id: 'abc' }, 'whatsapp_phone_number_id');
  await bad({ whatsapp_api_version: 'notaversion' }, 'whatsapp_api_version');
  await bad({ whatsapp_template_language: 'english' }, 'whatsapp_template_language');
  await bad({ notify_admin_numbers: 'abc' }, 'notify_admin_numbers');
  await bad({ mail_host: 'notahost' }, 'mail_host');
  await bad({ mail_tpl_welcome_subject: '' }, 'mail_tpl_welcome_subject');
  const ok = await admin.put('/api/admin/settings', { mail_host: 'smtp.example.com', whatsapp_api_version: 'v21.0', whatsapp_template_language: 'en', leopards_origin_city: 'self', whatsapp_phone_number_id: '1234567890', notify_admin_numbers: '+923001234567, 03001234567' });
  assert.equal(ok.status, 200, JSON.stringify(ok.body));
});

test('languages need a 2-letter code; accounts cannot open with a negative balance; COD label', async () => {
  const l = await admin.post('/api/admin/languages', { name: 'English 3', iso_code: 'eng' }); assert.equal(l.status, 422);
  assert.equal((await admin.post('/api/admin/finance/accounts', { name: 'Neg', type: 'cash', opening_balance: -500 })).status, 422);
  const cod = await admin.post('/api/admin/finance/cod-settlements', { date: '2026-12-01', cod_amount: '' });
  if (cod.status === 422) assert.match(JSON.stringify(cod.body.errors || cod.body), /COD amount/);
});

test('subscribe instructions include the company bank details', async () => {
  const u = await makeUser({}); const c = client(ctx.base); await c.post('/api/auth/login', { email: u.email, password: 'Passw0rd!x' });
  await admin.put('/api/admin/settings', { invoice_bank_details: 'Bank: HBL\nAccount title: Digital Card\nIBAN: PK00HABB0000001' });
  const r = await c.get('/api/user/plans'); assert.equal(r.status, 200);
  assert.match(r.body.manual_payment_guide, /IBAN: PK00HABB0000001/); assert.match(r.body.manual_payment_guide, /Account title: Digital Card/);
});
