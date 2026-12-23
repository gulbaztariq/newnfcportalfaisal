/* Delete = deactivate: nothing leaves the database; lists can show deactivated rows and bring them back. */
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

test('deleting a user deactivates the user and their profiles; the row stays; reactivating brings both back', async () => {
  const cust = await makeUser({}); const t = await tpl();
  const card = await M.Vcard.create({ user_id: cust.id, template_id: t.id, name: 'Soft card', url_alias: `soft${Date.now()}${++seq}`, status: true });
  await M.VcardService.create({ vcard_id: card.id, name: 'Haircut' });

  assert.equal((await admin.del(`/api/admin/users/${cust.id}`)).status, 200);
  assert.equal(await M.User.findByPk(cust.id), null, 'hidden from normal queries');
  const raw = await M.User.findByPk(cust.id, { paranoid: false }); assert.ok(raw && raw.deactivated_at, 'still in the database, marked');
  assert.ok((await M.Vcard.findByPk(card.id, { paranoid: false })).deactivated_at, 'their profile is deactivated with them');
  assert.equal((await admin.get(`/api/admin/users?search=${encodeURIComponent(cust.email)}`)).body.data.length, 0, 'not in the normal list');

  const list = await admin.get(`/api/admin/users?deactivated=1&search=${encodeURIComponent(cust.email)}`);
  assert.equal(list.status, 200, list.text); assert.equal(list.body.entity, 'user'); assert.equal(list.body.data.length, 1);
  assert.ok(list.body.data[0].deactivated_at);

  const back = await admin.post('/api/admin/reactivate/user', { ids: [cust.id] }); assert.equal(back.status, 200, back.text);
  assert.ok(await M.User.findByPk(cust.id), 'user back'); assert.ok(await M.Vcard.findByPk(card.id), 'profile back too');
  assert.equal(await M.VcardService.count({ where: { vcard_id: card.id } }), 1, 'and its own data');
  assert.equal((await admin.get(`/api/admin/users?deactivated=1&search=${encodeURIComponent(cust.email)}`)).body.data.length, 0);
});

test('a deleted order (with its customer) is deactivated, listed under deactivated, and reactivates', async () => {
  const cust = await makeUser({}); const t = await tpl();
  await M.Vcard.create({ user_id: cust.id, template_id: t.id, name: 'Order card', url_alias: `ord${Date.now()}${++seq}`, status: true });
  const plan = await M.Plan.create({ name: `SD plan ${Date.now()}`, price: 100, frequency: 'yearly', custom_duration_days: 365 });
  const o = await admin.post('/api/admin/orders', { name: 'Soft Client', phone: '03001234567', customer_type: 'existing', user_id: cust.id, order_type: 'digital', fulfilment: 'digital', details_later: true, items: [], links: [{ kind: 'vcard', plan_id: plan.id, quantity: 1 }] });
  assert.equal(o.status, 201, o.text.slice(0, 200)); const id = o.body.data.id;
  assert.equal((await admin.post('/api/admin/orders/bulk-delete', { ids: [id] })).status, 200);
  assert.equal(await M.NfcOrder.findByPk(id), null); assert.ok((await M.NfcOrder.findByPk(id, { paranoid: false })).deactivated_at);
  const list = await admin.get('/api/admin/orders?deactivated=1'); assert.equal(list.status, 200, list.text);
  assert.ok(list.body.data.some((x) => x.id === id), 'listed as deactivated'); assert.equal(list.body.entity, 'nfc_order');
  assert.equal((await admin.post('/api/admin/reactivate/nfc_order', { ids: [id] })).status, 200);
  assert.ok(await M.NfcOrder.findByPk(id));
});

test('deleting a single order also deactivates its customer and their profile', async () => {
  const cust = await makeUser({}); const t = await tpl();
  const card = await M.Vcard.create({ user_id: cust.id, template_id: t.id, name: 'Single card', url_alias: `sng${Date.now()}${++seq}`, status: true });
  const plan = await M.Plan.create({ name: `SD plan3 ${Date.now()}`, price: 100, frequency: 'yearly', custom_duration_days: 365 });
  const o = await admin.post('/api/admin/orders', { name: 'Single Client', phone: '03001234567', customer_type: 'existing', user_id: cust.id, order_type: 'digital', fulfilment: 'digital', details_later: true, items: [], links: [{ kind: 'vcard', plan_id: plan.id, quantity: 1 }] });
  assert.equal(o.status, 201, o.text.slice(0, 200)); const id = o.body.data.id;
  assert.equal((await admin.del(`/api/admin/orders/${id}`)).status, 200);
  assert.equal(await M.NfcOrder.findByPk(id), null);
  assert.equal(await M.User.findByPk(cust.id), null, 'customer deactivated with the order');
  assert.equal(await M.Vcard.findByPk(card.id), null, 'and their profile');
  assert.equal(await M.ShortLink.count({ where: { nfc_order_id: id } }), 0, 'and its links');
});

test('a link can be renamed quickly', async () => {
  const link = await M.ShortLink.create({ code: `rn${Date.now()}${++seq}`, target_type: 'external', target_url: 'https://example.com', title: 'Old' });
  const r = await admin.patch(`/api/admin/short-links/${link.id}/title`, { title: '  New name ' });
  assert.equal(r.status, 200, r.text); assert.equal((await M.ShortLink.findByPk(link.id)).title, 'New name');
});

test('a plan deleted from the list is only deactivated; staff need Edit on the module to reactivate', async () => {
  const plan = await M.Plan.create({ name: `SD plan2 ${Date.now()}`, price: 100, frequency: 'yearly', custom_duration_days: 365 });
  assert.equal((await admin.del(`/api/admin/plans/${plan.id}`)).status, 200);
  assert.ok((await M.Plan.findByPk(plan.id, { paranoid: false })).deactivated_at);
  const staff = await makeUser({ role: 'manager', permissions: ['plans.view', 'plans.add'] }); const s = client(ctx.base);
  assert.equal((await s.post('/api/auth/login', { email: staff.email, password: 'Passw0rd!x' })).status, 200);
  assert.equal((await s.post('/api/admin/reactivate/plan', { ids: [plan.id] })).status, 403, 'Add alone is not enough');
  await staff.update({ permissions: ['plans.view', 'plans.edit'] });
  assert.equal((await s.post('/api/admin/reactivate/plan', { ids: [plan.id] })).status, 200);
  assert.ok(await M.Plan.findByPk(plan.id));
});

test('finance tables list their deactivated rows tagged with the entity', async () => {
  for (const [path, model, make] of [['finance/accounts', 'FinanceAccount', { name: `Acc ${Date.now()}`, type: 'cash' }], ['finance/categories', 'FinanceCategory', { name: `Cat ${Date.now()}`, type: 'expense' }], ['finance/partners', 'Partner', { name: `Par ${Date.now()}` }]]) {
    if (!M[model]) continue;
    const r = await M[model].create(make);
    assert.equal((await admin.del(`/api/admin/${path}/${r.id}`)).status, 200, path);
    const l = await admin.get(`/api/admin/${path}?deactivated=1`); assert.equal(l.status, 200, path);
    const row = l.body.data.find((x) => x.id === r.id); assert.ok(row && row.__entity, path);
    assert.equal((await admin.post(`/api/admin/reactivate/${row.__entity}`, { ids: [r.id] })).status, 200, path);
    assert.ok(await M[model].findByPk(r.id), path);
  }
});

test('vendor bills and payments list their deactivated rows and reactivate', async () => {
  const v = await M.Vendor.create({ name: `Ven ${Date.now()}`, type: 'supplier', status: true });
  const acc = await M.FinanceAccount.create({ name: `VA ${Date.now()}`, type: 'cash', status: true });
  const bill = await M.VendorBill.create({ vendor_id: v.id, amount: 100, date: new Date().toISOString().slice(0, 10) });
  const pay = await M.VendorPayment.create({ vendor_id: v.id, amount: 50, account_id: acc.id, date: new Date().toISOString().slice(0, 10) });
  for (const [path, model, row] of [['vendor-bills', 'VendorBill', bill], ['vendor-payments', 'VendorPayment', pay]]) {
    assert.equal((await admin.del(`/api/admin/${path}/${row.id}`)).status, 200, path);
    const l = await admin.get(`/api/admin/${path}?deactivated=1&vendor_id=${v.id}`); assert.equal(l.status, 200, path);
    const hit = l.body.data.find((x) => x.id === row.id); assert.ok(hit && hit.__entity, path);
    assert.equal((await admin.post(`/api/admin/reactivate/${hit.__entity}`, { ids: [row.id] })).status, 200, path);
    assert.ok(await M[model].findByPk(row.id), path);
  }
});

test('the wipe tools still remove rows for good', async () => {
  const { als } = require('../src/services/softdelete');
  const u = await makeUser({});
  await als.run({ hard: true }, () => u.destroy());
  assert.equal(await M.User.findByPk(u.id, { paranoid: false }), null);
});

test('a claimed link with a loyalty plan shows as the loyalty plan in the users list, not the card plan', async () => {
  const loy = await M.Plan.create({ name: `LoyL ${Date.now()}`, price: 100, frequency: 'yearly', kind: 'loyalty', status: true });
  const cust = await makeUser({});
  await M.ShortLink.create({ code: `ll${Date.now()}`, kind: 'vcard', plan_id: loy.id, user_id: cust.id, claimed_at: new Date(), expires_at: new Date(Date.now() + 1e9), target_type: 'unassigned' });
  const u = (await admin.get(`/api/admin/users?search=${encodeURIComponent(cust.email)}`)).body.data[0];
  assert.equal(u.plan, null); assert.equal(u.loyalty_plan.name, loy.name);
});
