/* QA report 18 Nov 2026: settings validation, short-link batches (H7, M23, M28). */
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { boot, client, makeUser, settings, M } = require('./helpers');

let ctx; let a;
before(async () => {
  ctx = await boot(); await settings.set({ enforce_2fa_staff: '0' });
  const sa = await makeUser({ role: 'super_admin' }); a = client(ctx.base); assert.equal((await a.post('/api/auth/login', { email: sa.email, password: 'Passw0rd!x' })).status, 200);
});
after(async () => { ctx.server.close(); await M.sequelize.close(); });

test('H7: shop settings refuse negative amounts, tax over 100, tier discount over 100, bad tiers', async () => {
  for (const [body, field] of [[{ shop_min_order: '-100' }, 'shop_min_order'], [{ nfc_tax_rate: '150' }, 'nfc_tax_rate'], [{ sample_markup_percent: '-20' }, 'sample_markup_percent'], [{ cod_charges: '-5' }, 'cod_charges'], [{ sample_max_qty: '0' }, 'sample_max_qty']]) {
    const r = await a.put('/api/admin/settings', body); assert.equal(r.status, 422, field); assert.ok(r.body.errors[field], field);
  }
  const t1 = await a.put('/api/admin/settings', { wholesale_tiers: JSON.stringify([{ min: 25, percent: 150 }]) }); assert.equal(t1.status, 422); assert.match(t1.body.errors.wholesale_tiers, /between 0 and 100/);
  const t2 = await a.put('/api/admin/settings', { wholesale_tiers: JSON.stringify([{ min: 50, percent: 10 }, { min: 25, percent: 15 }]) }); assert.equal(t2.status, 422); assert.match(t2.body.errors.wholesale_tiers, /go up/);
  assert.equal((await a.put('/api/admin/settings', { shop_min_order: '100', nfc_tax_rate: '17', wholesale_tiers: JSON.stringify([{ min: 25, percent: 10 }, { min: 50, percent: 15 }]) })).status, 200);
  assert.equal(await settings.get('nfc_tax_rate'), '17');
});

test('M23: invoice numbering settings: next number above the last issued, digits 1-10, due days 0 or more', async () => {
  await M.Invoice.create({ number: 'INV-00007', type: 'manual', customer_name: 'X', items: [], subtotal: 1, total: 1, status: 'sent', token: 't'.repeat(20) }).catch(() => {});
  const low = await a.put('/api/admin/settings', { invoice_next_number: '1' }); assert.equal(low.status, 422); assert.match(low.body.errors.invoice_next_number, /higher than the last one issued/);
  assert.equal((await a.put('/api/admin/settings', { invoice_number_padding: '-2' })).status, 422); assert.equal((await a.put('/api/admin/settings', { invoice_number_padding: '11' })).status, 422);
  assert.equal((await a.put('/api/admin/settings', { invoice_due_days: '-10' })).status, 422);
  assert.equal((await a.put('/api/admin/settings', { invoice_next_number: '50', invoice_number_padding: '6', invoice_due_days: '14' })).status, 200);
});

test('M28: bulk short links: limits are explained, not clamped; a batch can be deleted while unused', async () => {
  const big = await a.post('/api/admin/short-links/bulk', { count: 6000 }); assert.equal(big.status, 422); assert.match(big.body.errors.count, /5000 or less/);
  const len = await a.post('/api/admin/short-links/bulk', { count: 5, length: 1 }); assert.equal(len.status, 422); assert.match(len.body.errors.length, /5 or more/);
  const ok = await a.post('/api/admin/short-links/bulk', { count: 6, batch: 'QA batch' }); assert.equal(ok.status, 201, ok.text);
  const one = await M.ShortLink.findOne({ where: { batch: 'QA batch' } }); await one.update({ clicks: 3 });
  const del = await a.del('/api/admin/short-links/batch/QA%20batch'); assert.equal(del.status, 200); assert.match(del.body.message, /5 unused links deleted.*1 that are already in use were kept/);
  assert.equal(await M.ShortLink.count({ where: { batch: 'QA batch' } }), 1);
  assert.equal((await a.del('/api/admin/short-links/batch/QA%20batch')).status, 422);
  assert.equal((await a.del('/api/admin/short-links/batch/Nope')).status, 404);
});

test('super admin QA 54-62: text settings are checked on the server (e-mail, phone, URL, ranges, colour, currency, JSON)', async () => {
  const bad = [
    [{ email: 'not-an-email' }, 'email'], [{ phone: 'abc' }, 'phone'], [{ home_whatsapp_number: '12' }, 'home_whatsapp_number'],
    [{ banner_url: 'javascript:alert(1)' }, 'banner_url'], [{ mail_port: '70000' }, 'mail_port'], [{ mail_port: '25.5' }, 'mail_port'],
    [{ recaptcha_min_score: '5' }, 'recaptcha_min_score'], [{ leopards_default_weight: '-1' }, 'leopards_default_weight'],
    [{ site_title: 'x'.repeat(80) }, 'site_title'], [{ invoice_accent: 'red' }, 'invoice_accent'], [{ shop_currency_code: 'RUPEES' }, 'shop_currency_code'],
    [{ default_country_code: '+92' }, 'default_country_code'], [{ phone_default_region: 'PK' }, 'phone_default_region'], [{ sms_http_headers: '{oops' }, 'sms_http_headers'], [{ leopards_base_url: 'http://x.pk' }, 'leopards_base_url'],
  ];
  for (const [body, field] of bad) {
    const r = await a.put('/api/admin/settings', body); assert.equal(r.status, 422, field); assert.ok(r.body.errors[field], field);
  }
  const ok = await a.put('/api/admin/settings', { email: 'help@example.com', phone: '+92 300 1234567', mail_port: '587', recaptcha_min_score: '0.5', invoice_accent: '#2563eb', shop_currency_code: 'PKR', default_country_code: 'pk', phone_default_region: '92', banner_url: '/register', sms_http_headers: '{"Authorization":"x"}' });
  assert.equal(ok.status, 200);
  const s = await a.get('/api/admin/settings'); assert.equal(s.body.data.whatsapp_verify_token === '' || s.body.data.whatsapp_verify_token === '********', true);
});

test('super admin QA 46-47: a subscription end date cannot be in the past and keeps the calendar day chosen', async () => {
  const u = await makeUser({});
  const plan = await M.Plan.create({ name: 'Date plan', price: 10, frequency: 'yearly', no_of_vcards: 1, custom_duration_days: 365, features: {} });
  await require('../src/services/subscription').activate(u.id, plan);
  const sub = await M.Subscription.findOne({ where: { user_id: u.id } });
  const past = await a.put(`/api/admin/subscriptions/${sub.id}`, { ends_at: '2020-01-01' });
  assert.equal(past.status, 422); assert.match(past.body.errors.ends_at, /past/);
  const far = await a.put(`/api/admin/subscriptions/${sub.id}`, { ends_at: '2099-01-01' });
  assert.equal(far.status, 422); assert.match(far.body.errors.ends_at, /10 years/);
  const day = new Date(Date.now() + 40 * 864e5).toISOString().slice(0, 10);
  assert.equal((await a.put(`/api/admin/subscriptions/${sub.id}`, { ends_at: day })).status, 200);
  assert.equal((await M.Subscription.findByPk(sub.id)).ends_at.toISOString().slice(0, 10), day);
});

test('super admin QA 2/27: an admin can open the invoice of a pending subscription payment', async () => {
  const u = await makeUser({});
  const plan = await M.Plan.create({ name: 'Inv plan', price: 1500, frequency: 'yearly', no_of_vcards: 1, custom_duration_days: 365, features: {} });
  const sub = await M.Subscription.create({ user_id: u.id, plan_id: plan.id, status: 'pending', starts_at: new Date(), ends_at: new Date(Date.now() + 864e7), payable_amount: 1500 });
  const t = await M.Transaction.create({ user_id: u.id, subscription_id: sub.id, type: 'manual', amount: 1500, status: 'pending', purpose: 'subscription' });
  const list = await a.get('/api/admin/transactions?type=manual'); assert.equal(list.status, 200);
  const r = await a.post(`/api/admin/transactions/${t.id}/invoice-link`, {}); assert.equal(r.status, 200); assert.match(r.body.url, /\/invoice\//);
});

test('super admin QA 6/28/38: the staff list shows the super admin and a reversed finance range is refused', async () => {
  const list = await a.get('/api/admin/admins'); assert.equal(list.status, 200);
  assert.ok(list.body.data.some((x) => x.role === 'super_admin'));
  const bad = await a.get('/api/admin/finance/report?from=2026-12-10&to=2026-12-04'); assert.equal(bad.status, 422);
});

test('super admin QA 49/53: custom e-mail lists name the bad address; a translation reset persists', async () => {
  const bad = await a.post('/api/admin/send-email', { audience: 'custom', emails: 'notanemail', subject: 'Hi', description: '<p>x</p>' });
  assert.equal(bad.status, 422); assert.match(bad.body.errors.emails, /notanemail/);
  const key = (await a.get('/api/admin/translations?lang=ur')).body.data[0].key;
  assert.equal((await a.put('/api/admin/translations', { lang: 'ur', values: { [key]: 'Mera text' } })).status, 200);
  assert.equal((await a.get('/api/admin/translations?lang=ur')).body.data.find((r) => r.key === key).value, 'Mera text');
  assert.equal((await a.put('/api/admin/translations', { lang: 'ur', values: {} })).status, 200);
  assert.ok(!(await a.get('/api/admin/translations?lang=ur')).body.data.find((r) => r.key === key).value);
});

test('super admin QA 31/48/50/51/63/64/67: short codes, FAQ limits, sort and announcement dates are validated', async () => {
  const cur = await a.post('/api/admin/currencies', { currency_name: 'Test', currency_icon: 'T', currency_code: 'PKRR' }); assert.equal(cur.status, 422); assert.ok(cur.body.errors.currency_code);
  const cty = await a.post('/api/admin/countries', { name: 'Testland', short_code: 'QATX', phone_code: '+abc' }); assert.equal(cty.status, 422); assert.ok(cty.body.errors.short_code);
  const faq = await a.post('/api/admin/front-faqs', { title: 'x'.repeat(200), description: 'y' }); assert.equal(faq.status, 422); assert.match(faq.body.errors.title, /Question/);
  const faq2 = await a.post('/api/admin/front-faqs', { title: '', description: '' }); assert.match(faq2.body.errors.title, /Question/); assert.match(faq2.body.errors.description, /Answer/);
  const cp = await a.post('/api/admin/coupon-codes', {}); assert.match(cp.body.errors.coupon_name, /Coupon code/);
  const an = await a.post('/api/admin/announcements', { title: 'T', body: 'b', starts_at: '2026-12-10', ends_at: '2026-12-01' }); assert.equal(an.status, 422); assert.match(an.body.errors.ends_at, /after/);
  const inv = await a.post('/api/admin/invoices', { customer_name: 'A', currency_code: 'PKRR', items: JSON.stringify([{ description: 'x', quantity: 1, unit_price: 5 }]) }); assert.equal(inv.status, 422); assert.ok(inv.body.errors.currency_code);
});
