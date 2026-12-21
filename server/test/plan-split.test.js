/* Features are separate switches and the card shows nothing the plan does not include; new cards start from the plan's own templates */
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { boot, client, makeUser, M } = require('./helpers');
const subs = require('../src/services/subscription');
const links = require('../src/services/links');
const { restrictCard } = require('../src/services/cardfeatures');

let ctx;
before(async () => { ctx = await boot(); await require('./helpers').settings.set({ enforce_2fa_staff: '0', login_otp_enable: '0' }); });
after(async () => { ctx.server.close(); await M.sequelize.close(); });

const full = { phone: '3001', alternative_phone: '3002', email: 'a@b.co', alternative_email: 'c@d.co', location: 'Lahore', location_url: 'https://maps.example/x', social_links: { whatsapp: '9230', website: 'https://x.co', instagram: 'https://instagram.com/x' },
  business_hours: { mon: { open: true, from: '09:00', to: '17:00' } }, show_qr_code: true, terms_conditions: 'T', privacy_policy: 'P', sticky_bar: true, ask_before_contact: true, enquiry_attachment: true, cover_type: 'video', cover_video: '/v.mp4', extras: {} };

test('a Wi-Fi-only plan strips every other part of the card', () => {
  const c = restrictCard(JSON.parse(JSON.stringify(full)), { wifi: true });
  assert.equal(c.phone, null); assert.equal(c.email, null); assert.equal(c.location, null);
  assert.deepEqual(c.social_links, {});
  assert.deepEqual(c.business_hours, {}); assert.equal(c.show_qr_code, false); assert.equal(c.terms_conditions, null);
  assert.equal(c.sticky_bar, false); assert.equal(c.ask_before_contact, false); assert.equal(c.enquiry_attachment, false); assert.equal(c.cover_type, 'image'); assert.equal(c.cover_video, null);
});

test('contact details are four separate switches', () => {
  const only = (k) => restrictCard(JSON.parse(JSON.stringify(full)), { [k]: true });
  assert.equal(only('contact_email').email, 'a@b.co'); assert.equal(only('contact_email').phone, null);
  assert.equal(only('contact_phone').phone, '3001'); assert.equal(only('contact_phone').social_links.whatsapp, '9230'); assert.equal(only('contact_phone').email, null);
  assert.equal(only('contact_location').location, 'Lahore'); assert.equal(only('contact_location').phone, null);
  assert.deepEqual(only('contact_website').social_links, { website: 'https://x.co' });
});

test('a plan saved with the old single Contact details switch keeps all four parts', async () => {
  const p = await M.Plan.create({ name: `Old${Math.random()}`, price: 1, frequency: 'yearly', no_of_vcards: 1, custom_duration_days: 30, features: { contact_details: true } });
  const f = (await M.Plan.findByPk(p.id)).features;
  assert.ok(f.contact_phone && f.contact_email && f.contact_location && f.contact_website);
});

test('the plan form saves each new feature on its own', async () => {
  const admin = await makeUser({ role: 'super_admin' }); const c = client(ctx.base); assert.equal((await c.post('/api/auth/login', { email: admin.email, password: 'Passw0rd!x' })).status, 200);
  const r = await c.post('/api/admin/plans', { name: `Split${Math.random()}`, kind: 'cards', price: 5, currency_id: ((await M.Currency.findOne()) || (await M.Currency.create({ currency_name: 'Rupee', currency_icon: 'Rs', currency_code: 'PKR' }))).id, custom_duration_days: 30, frequency: 'monthly', no_of_vcards: 2, template_ids: [(await M.Template.findOne() || await M.Template.create({ name: 'T', slug: `ps-t-${Date.now()}`, status: true })).id], features: { wifi: true, contact_email: true, sticky_bar: true } });
  assert.equal(r.status, 201, r.text);
  const f = (await M.Plan.findByPk(r.body.data.id)).features;
  assert.equal(f.wifi, true); assert.equal(f.contact_email, true); assert.equal(f.sticky_bar, true); assert.equal(f.contact_phone, false); assert.equal(f.qr_code, false);
});

test('a new card starts from a template of the plan, not the site default', async () => {
  const [a, b] = await Promise.all([M.Template.create({ name: 'A', slug: `ps-a-${Date.now()}`, status: true }), M.Template.create({ name: 'B', slug: `ps-b-${Date.now()}`, status: true })]);
  const plan = await M.Plan.create({ name: `Own${Math.random()}`, price: 1, frequency: 'yearly', no_of_vcards: 1, custom_duration_days: 30, features: { wifi: true } });
  await plan.setTemplates([b]);
  assert.equal((await links.startTemplate(plan, null, a.slug)).id, b.id, 'the default template is not in the plan');
  assert.equal((await links.startTemplate(plan, b.id, null)).id, b.id);
  await plan.setTemplates([a, b]);
  assert.equal((await links.startTemplate(plan, null, b.slug)).id, b.id, 'the default is used when the plan has it');
});

test('the claim page knows what a plan is for', () => {
  const { purposeOf } = require('../src/services/links');
  assert.equal(purposeOf({ kind: 'loyalty', features: {} }), 'loyalty');
  assert.equal(purposeOf({ kind: 'cards', features: { car_details: true, contact_phone: true } }), 'car');
  assert.equal(purposeOf({ kind: 'cards', features: { bag_details: true } }), 'bag');
  assert.equal(purposeOf({ kind: 'cards', features: { wifi: true } }), 'wifi');
  assert.equal(purposeOf({ kind: 'cards', features: { wifi: true, social_links: true } }), 'card');
  assert.equal(purposeOf(null), 'card');
});

test('staff permissions: separate add, edit and delete; the dashboard is open to all staff', () => {
  const p = require('../src/services/permissions');
  const u = { role: 'manager', permissions: ['orders.view', 'orders.add', 'users.view', 'users.manage'] };
  assert.equal(p.can(u, 'orders.add'), true);
  assert.equal(p.can(u, 'orders.edit'), false);
  assert.equal(p.can(u, 'orders.delete'), false);
  assert.equal(p.can(u, 'users.delete'), true); // the old "manage" still means everything
  assert.equal(p.can({ role: 'manager', permissions: ['finance.edit'] }, 'finance.view'), true);
  assert.equal(p.can({ role: 'manager', permissions: ['a.view', 'a.add', 'a.edit', 'a.delete'] }, 'a.manage'), true);
  assert.deepEqual(['GET', 'POST', 'PUT', 'PATCH', 'DELETE'].map(p.actionOf), ['view', 'add', 'edit', 'edit', 'delete']);
  assert.equal(p.moduleFor(p.ADMIN_PATHS, '/dashboard'), undefined);
  assert.ok(p.ADMIN_MODULES.organisations && p.ADMIN_MODULES.customers);
});
