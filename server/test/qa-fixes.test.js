/* Fixes from the QA report: account phone validation, half-filled rows are refused (not dropped), hide-email, transaction currency, enquiry field errors */
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { boot, client, makeUser, M } = require('./helpers');

let ctx; let u; let card; let c; let plan;
before(async () => {
  ctx = await boot(); u = await makeUser({});
  const cur = await M.Currency.create({ currency_name: 'Pak Rupee', currency_icon: 'Rs', currency_code: 'PKR' });
  plan = await M.Plan.create({ name: 'QA plan', price: 1500, frequency: 'yearly', no_of_vcards: 3, custom_duration_days: 730, currency_id: cur.id, features: { contact_details: true, custom_links: true, enquiry_form: true } });
  await require('../src/services/subscription').activate(u.id, plan);
  const tpl = await M.Template.findOne() || await M.Template.create({ name: 'T', slug: 'qa-t', status: true });
  card = await M.Vcard.create({ user_id: u.id, template_id: tpl.id, url_alias: `qa-${Date.now()}`, name: 'QA card', email: 'qa@example.com', status: true, enable_enquiry_form: true });
  c = client(ctx.base); await c.post('/api/auth/login', { email: u.email, password: 'Passw0rd!x' });
});
after(async () => { ctx.server.close(); await M.sequelize.close(); });

test('the account profile refuses a phone that is not a phone number', async () => {
  const bad = await c.put('/api/auth/profile', { first_name: 'A', last_name: 'B', email: u.email, contact: 'abc' });
  assert.equal(bad.status, 422); assert.ok(bad.body.errors.contact);
  const ok = await c.put('/api/auth/profile', { first_name: 'A', last_name: 'B', email: u.email, contact: '+923001234567' });
  assert.equal(ok.status, 200);
});

test('a custom link without text, or a bank account without a number, is refused instead of silently deleted', async () => {
  const bad = await c.put(`/api/user/vcards/${card.id}`, { name: 'QA card', url_alias: card.url_alias, custom_links: JSON.stringify([{ label: '', url: 'https://example.com' }]) });
  assert.equal(bad.status, 422); assert.match(bad.body.errors.custom_links, /button text/i);
  const bank = await c.put(`/api/user/vcards/${card.id}`, { name: 'QA card', url_alias: card.url_alias, bank_accounts: JSON.stringify([{ kind: 'bank', name: 'HBL' }]) });
  assert.equal(bank.status, 422); assert.match(bank.body.errors.bank_accounts, /account number/i);
  const blank = await c.put(`/api/user/vcards/${card.id}`, { name: 'QA card', url_alias: card.url_alias, custom_links: JSON.stringify([{ label: '', url: '' }]) });
  assert.equal(blank.status, 200);
});

test('hide e-mail removes the address from the public card', () => {
  const { restrictCard } = require('../src/services/cardfeatures');
  assert.equal(restrictCard({ email: 'a@b.co', alternative_email: 'c@d.co', extras: { hide_email: true } }, {}).email, null);
  assert.equal(restrictCard({ email: 'a@b.co', extras: {} }, { contact_details: true }).email, 'a@b.co');
});

test('the transaction list carries the plan currency', async () => {
  const sub = await M.Subscription.findOne({ where: { user_id: u.id } });
  const t = await M.Transaction.create({ user_id: u.id, amount: 1500, type: 'manual', status: 'pending', purpose: 'subscription' }); await sub.update({ transaction_id: t.id });
  const r = await c.get('/api/user/transactions');
  assert.equal(r.status, 200); assert.equal(r.body.data[0].subscription.plan.currency.currency_icon, 'Rs');
});

test('the public enquiry names the field that failed', async () => {
  const r = await client(ctx.base).post(`/api/public/vcards/${card.url_alias}/enquiry`, { name: 'QA Test', email: 'not-an-email', phone: 'abc', message: 'hi' });
  assert.equal(r.status, 422); assert.ok(r.body.errors.email); assert.ok(r.body.errors.phone);
});

test('/pricing is served by the app (it redirects to the pricing section) instead of a 404 page', async () => {
  const r = await fetch(`${ctx.base}/pricing`, { redirect: 'manual' });
  assert.notEqual(r.status, 404);
});

test('the live preview shows unsaved hours, social links and removed bank accounts', async () => {
  await card.update({ bank_accounts: [{ kind: 'bank', name: 'HBLBANKX', account: '12345678' }], business_hours: { fri: { open: true, from: '09:00', to: '17:00' } }, social_links: { instagram: 'https://instagram.com/savedone' }, sections: {} });
  const get = async () => (await c.get(`/api/user/vcards/${card.id}/preview`)).text;
  assert.ok((await get()).includes('HBLBANKX'));
  await c.post(`/api/user/vcards/${card.id}/preview-draft`, { bank_accounts: [], business_hours: { fri: { open: false } }, social_links: {} });
  const html = await get();
  assert.ok(!html.includes('HBLBANKX'), 'removed account gone');
  assert.ok(!html.includes('savedone'), 'cleared social link gone');
});
