/* Contact details (phone, e-mail, WhatsApp, location, website) and Social links are separate plan features */
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { boot, client, makeUser, M } = require('./helpers');
const subs = require('../src/services/subscription');

let ctx; let tpl;
before(async () => { ctx = await boot(); tpl = await M.Template.create({ name: 'Cf tpl', slug: 'cf-tpl', status: true, defaults: {} }); });
after(async () => { ctx.server.close(); await M.sequelize.close(); });

async function card(features) {
  const plan = await M.Plan.create({ name: `P${Math.random()}`, price: 1, frequency: 'yearly', no_of_vcards: 5, custom_duration_days: 365, features });
  await plan.setTemplates([tpl]);
  const u = await makeUser({}); await subs.activate(u.id, plan);
  return M.Vcard.create({ user_id: u.id, template_id: tpl.id, name: 'Cf', first_name: 'Ali', url_alias: `cf-${Math.random().toString(36).slice(2, 9)}`, status: true, region_code: '92', phone: '3001234567', email: 'ali@example.test', location: 'Lahore Cantt', social_links: { instagram: 'https://instagram.com/ali', whatsapp: '923001234567', website: 'https://ali.example.test' } });
}

test('without contact details the card and the saved contact show no phone, e-mail, location, WhatsApp or website; social networks stay', async () => {
  const v = await card({ social_links: true });
  const page = (await client(ctx.base).get(`/${v.url_alias}`)).text;
  assert.ok(page.includes('instagram.com/ali'));
  for (const x of ['ali@example.test', '3001234567', 'Lahore Cantt', 'wa.me/92', 'ali.example.test']) assert.ok(!page.includes(x), x);
  const vcf = (await client(ctx.base).get(`/${v.url_alias}/contact.vcf`)).text;
  assert.ok(vcf.includes('instagram.com/ali')); assert.ok(!/EMAIL|TEL|wa\.me|ali\.example\.test/.test(vcf));
});

test('with contact details but no social links only the contact side shows', async () => {
  const v = await card({ contact_details: true });
  const page = (await client(ctx.base).get(`/${v.url_alias}`)).text;
  for (const x of ['ali@example.test', 'Lahore Cantt']) assert.ok(page.includes(x), x);
  assert.ok(!page.includes('instagram.com/ali'));
  const vcf = (await client(ctx.base).get(`/${v.url_alias}/contact.vcf`)).text;
  assert.ok(/EMAIL/.test(vcf) && /TEL/.test(vcf) && !vcf.includes('instagram.com/ali'));
});
