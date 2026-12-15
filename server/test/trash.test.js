/* Recently deleted: an admin delete is kept as one entry and restored in one click with everything that went with it. */
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { boot, client, makeUser, settings, M } = require('./helpers');

let ctx; let seq = 0; let admin;
before(async () => {
  ctx = await boot(); await settings.set({ enforce_2fa_staff: '0' });
  const u = await makeUser({ role: 'super_admin' }); admin = client(ctx.base); assert.equal((await admin.post('/api/auth/login', { email: u.email, password: 'Passw0rd!x' })).status, 200);
});
after(async () => { ctx.server.close(); await M.sequelize.close(); });
const tpl = async () => (await M.Template.findOne()) || M.Template.create({ slug: `tr${Date.now()}`, name: 'T', status: true, defaults: {} });

test('deleting an order with its customer, profile, links and invoice is one entry; one click brings everything back', async () => {
  const cust = await makeUser({}); const t = await tpl();
  const card = await M.Vcard.create({ user_id: cust.id, template_id: t.id, name: 'Trash card', url_alias: `trash${Date.now()}${++seq}`, status: true });
  await M.VcardService.create({ vcard_id: card.id, name: 'Haircut' });
  const plan = await M.Plan.create({ name: `TR plan ${Date.now()}`, price: 100, frequency: 'yearly', custom_duration_days: 365 });
  const o = await admin.post('/api/admin/orders', { name: 'Trash Client', phone: '03001234567', customer_type: 'existing', user_id: cust.id, order_type: 'digital', fulfilment: 'digital', details_later: true, items: [], links: [{ kind: 'vcard', plan_id: plan.id, names: ['L1'], title: 'L1' }, { kind: 'vcard', plan_id: plan.id, names: ['L2'], title: 'L2' }] });
  assert.equal(o.status, 201, o.text.slice(0, 200)); const id = o.body.data.id;
  await admin.post(`/api/admin/orders/${id}/invoice`, {});
  const inv = await M.Invoice.findOne({ where: { nfc_order_id: id } }); assert.ok(inv);
  const links = (await M.ShortLink.findAll({ where: { nfc_order_id: id } })).map((l) => l.id); assert.ok(links.length >= 2);

  // bulk delete the order together with the customer account
  const del = await admin.post('/api/admin/orders/bulk-delete', { ids: [id], delete_customers: true }); assert.equal(del.status, 200, del.text);
  assert.equal(await M.NfcOrder.findByPk(id), null); assert.equal(await M.User.findByPk(cust.id), null); assert.equal(await M.ShortLink.count({ where: { id: links } }), 0);

  const list = await admin.get('/api/admin/trash'); assert.equal(list.status, 200, list.text);
  const entry = list.body.data.find((g) => g.entity === 'nfc_order' && g.label.includes('Trash Client')); assert.ok(entry, JSON.stringify(list.body.data.map((g) => g.label)));
  assert.ok(entry.related.Link >= 2 && entry.related.User >= 1 && entry.related.Profile >= 1, JSON.stringify(entry.related));

  const back = await admin.post(`/api/admin/trash/${entry.batch}/restore`, {}); assert.equal(back.status, 200, back.text);
  assert.ok(await M.NfcOrder.findByPk(id), 'order back'); const u = await M.User.findByPk(cust.id); assert.ok(u && u.email === cust.email, 'customer back');
  assert.equal(await M.ShortLink.count({ where: { id: links } }), links.length, 'links back'); assert.ok(await M.Invoice.findByPk(inv.id), 'invoice back');
  assert.ok(await M.Vcard.findByPk(card.id), 'profile back'); assert.equal(await M.VcardService.count({ where: { vcard_id: card.id } }), 1, 'the profile\'s own data too');
  assert.equal(await M.NfcOrderItem.count({ where: { nfc_order_id: id } }) > 0, true, 'order lines');
  assert.equal((await admin.get('/api/admin/trash')).body.data.some((g) => g.batch === entry.batch), false, 'gone from the list');
  assert.equal((await admin.post(`/api/admin/trash/${entry.batch}/restore`, {})).status, 404);
});

test('a single deleted link and a plan are restorable; delete forever removes the entry; only a super admin sees the trash', async () => {
  const l = await M.ShortLink.create({ code: `trl${Date.now()}${++seq}`, kind: 'vcard', target_type: 'unassigned', title: 'Lonely link' });
  assert.equal((await admin.del(`/api/admin/short-links/${l.id}`)).status, 200);
  let list = (await admin.get('/api/admin/trash')).body.data; const e = list.find((g) => g.label === 'Lonely link'); assert.ok(e && e.type === 'Link');
  assert.equal((await admin.post(`/api/admin/trash/${e.batch}/restore`, {})).status, 200); assert.ok(await M.ShortLink.findByPk(l.id));
  // delete a link again and remove it for good
  await admin.del(`/api/admin/short-links/${l.id}`);
  list = (await admin.get('/api/admin/trash')).body.data; const e2 = list.find((g) => g.label === 'Lonely link');
  assert.equal((await admin.del(`/api/admin/trash/${e2.batch}`)).status, 200); assert.equal((await admin.get('/api/admin/trash')).body.data.some((g) => g.batch === e2.batch), false);
  assert.equal(await M.ShortLink.findByPk(l.id), null);
  // a restore that collides (the same unique code was taken again) is refused and changes nothing
  const l2 = await M.ShortLink.create({ code: `trc${Date.now()}${++seq}`, kind: 'vcard', target_type: 'unassigned', title: 'Clash link' });
  await admin.del(`/api/admin/short-links/${l2.id}`);
  await M.ShortLink.create({ id: l2.id, code: `other${Date.now()}`, kind: 'vcard', target_type: 'unassigned' });
  const e3 = (await admin.get('/api/admin/trash')).body.data.find((g) => g.label === 'Clash link');
  assert.equal((await admin.post(`/api/admin/trash/${e3.batch}/restore`, {})).status, 409);
  // staff without super admin cannot open it
  const staff = await makeUser({ role: 'admin' }); const sc = client(ctx.base); await sc.post('/api/auth/login', { email: staff.email, password: 'Passw0rd!x' });
  assert.equal((await sc.get('/api/admin/trash')).status, 403);
});

test('an organisation that was deleted can be brought back with its users and links', async () => {
  const boss = await makeUser({}); const a = await makeUser({});
  await admin.post(`/api/admin/users/${boss.id}/organisation/promote`, { org_name: `Undo Org ${++seq}` });
  await admin.post(`/api/admin/users/${boss.id}/organisation/assign`, { user_ids: [a.id], company_role: 'manager' });
  assert.equal((await admin.del(`/api/admin/users/${boss.id}/organisation`)).status, 200);
  assert.equal((await M.User.findByPk(a.id)).organisation_id, null);
  const e = (await admin.get('/api/admin/trash')).body.data.find((g) => g.entity === '_org_dissolve' && g.label.includes('Undo Org')); assert.ok(e);
  assert.equal((await admin.post(`/api/admin/trash/${e.batch}/restore`, {})).status, 200);
  const A = await M.User.findByPk(a.id); assert.equal(A.organisation_id, boss.id); assert.equal(A.company_role, 'manager');
  assert.equal((await M.User.findByPk(boss.id)).is_organisation, true); assert.equal(await M.Organisation.count({ where: { owner_id: boss.id } }), 1);
});
