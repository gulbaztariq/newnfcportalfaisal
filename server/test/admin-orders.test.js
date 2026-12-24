const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { boot, client, makeUser, M, settings } = require('./helpers');

let ctx; let admin; let seq = 0;
before(async () => {
  ctx = await boot(); await settings.set({ enforce_2fa_staff: '0' });
  const u = await makeUser({ role: 'super_admin' }); admin = client(ctx.base);
  assert.equal((await admin.post('/api/auth/login', { email: u.email, password: 'Passw0rd!x' })).status, 200);
});
after(async () => { ctx.server.close(); await M.sequelize.close(); });

const product = (over = {}) => M.NfcCard.create({ name: `TEST p${++seq}`, slug: `ao-${seq}-${Date.now()}`, price: 1000, status: true, ...over });
const base = (items, over = {}) => ({ name: 'Walk In', phone: '03001234567', address: 'Shop 1', city: 'Karachi', customer_type: 'guest', order_type: 'nfc_profile', items, ...over });

test('admin order: guest customer, totals follow the server quote, order appears in the list', async () => {
  const p = await product(); const r = await admin.post('/api/admin/orders', base([{ product_id: p.id, quantity: 2 }]));
  assert.equal(r.status, 201, r.text.slice(0, 200));
  const n = r.body.order?.order_number || r.body.data?.order_number || r.body.order_number; assert.ok(n, r.text.slice(0, 200));
  const o = await M.NfcOrder.findOne({ where: { order_number: n } }); assert.equal(Number(o.subtotal), 2000);
  const list = await admin.get('/api/admin/orders'); assert.ok(JSON.stringify(list.body).includes(n));
});
test('admin order validation: missing name, bad e-mail, >100% discount, unknown type/source, empty cart', async () => {
  const p = await product(); const items = [{ product_id: p.id, quantity: 1 }];
  for (const [over, why] of [[{ name: '' }, 'name'], [{ email: 'bad' }, 'email'], [{ discount_type: 'percent', discount_value: 150 }, 'discount'], [{ order_type: 'nonsense' }, 'type'], [{ order_source_id: 99999 }, 'source']])
    assert.equal((await admin.post('/api/admin/orders', base(items, over))).status, 422, why);
  assert.equal((await admin.post('/api/admin/orders', base([]))).status, 422);
});
test('admin order: renewal/upgrade need an existing customer and a plan product', async () => {
  const plain = await product(); const u = await makeUser();
  assert.equal((await admin.post('/api/admin/orders', base([{ product_id: plain.id, quantity: 1 }], { order_type: 'renewal', customer_type: 'guest' }))).status, 422);
  assert.equal((await admin.post('/api/admin/orders', base([{ product_id: plain.id, quantity: 1 }], { order_type: 'renewal', customer_type: 'existing', user_id: u.id }))).status, 422);
  const plan = await M.Plan.create({ name: 'AO plan', price: 999, frequency: 'yearly', custom_duration_days: 730 }); const pp = await product({ plan_id: plan.id, product_kind: 'plan', price: 999 });
  assert.equal((await admin.post('/api/admin/orders', base([{ product_id: pp.id, quantity: 1 }], { order_type: 'renewal', customer_type: 'existing', user_id: u.id }))).status, 201);
});
test('admin order: a customer id that is not a customer (admin account) is refused', async () => {
  const p = await product(); const staff = await makeUser({ role: 'admin' });
  assert.equal((await admin.post('/api/admin/orders', base([{ product_id: p.id, quantity: 1 }], { customer_type: 'existing', user_id: staff.id }))).status, 422);
});
test('admin order: tag orders need a valid owner phone', async () => {
  const p = await product({ product_kind: 'contact_tag' });
  assert.equal((await admin.post('/api/admin/orders', base([{ product_id: p.id, quantity: 1 }], { order_type: 'contact_tag', phone: '12' }))).status, 422);
});
test('admin order: a hand-set price is allowed for staff only (customers cannot do it)', async () => {
  const p = await product(); const staffQ = await admin.post('/api/admin/orders/quote', { order_type: 'nfc_profile', items: [{ product_id: p.id, quantity: 1, unit_price: 250 }], price_override: true });
  assert.ok([200, 422].includes(staffQ.status));
  const cust = client(ctx.base); const u = await makeUser(); await cust.post('/api/auth/login', { email: u.email, password: 'Passw0rd!x' });
  assert.equal((await cust.post('/api/admin/orders/quote', { items: [{ product_id: p.id, quantity: 1, unit_price: 1 }] })).status, 403);
});
test('order status: staff can move an order forward; an unknown status is refused', async () => {
  const p = await product(); const r = await admin.post('/api/admin/orders', base([{ product_id: p.id, quantity: 1 }]));
  const n = r.body.order?.order_number || r.body.data?.order_number || r.body.order_number; const o = await M.NfcOrder.findOne({ where: { order_number: n } });
  const ok = await admin.patch(`/api/admin/orders/${o.id}`, { order_status: 'processing' }); assert.ok([200, 204].includes(ok.status), ok.text.slice(0, 150));
  const bad = await admin.patch(`/api/admin/orders/${o.id}`, { order_status: 'hacked' }); assert.ok(bad.status >= 400 && bad.status < 500, `bad status -> ${bad.status}`);
});

test('admin order: advance payment keeps the advance, leaves the order unpaid and checks the amount', async () => {
  const p = await product({ price: 1000 });
  const tooMuch = await admin.post('/api/admin/orders', base([{ product_id: p.id, quantity: 1 }], { advance_amount: 999999 }));
  assert.equal(tooMuch.status, 422);
  const r = await admin.post('/api/admin/orders', base([{ product_id: p.id, quantity: 1 }], { advance_amount: 400, fulfilment: 'collection' }));
  assert.equal(r.status, 201, r.text.slice(0, 200));
  const o = await M.NfcOrder.findByPk(r.body.data.id);
  assert.equal(o.payment_type, 'advance'); assert.equal(Number(o.advance_amount), 400); assert.equal(o.payment_status, 'pending');
});

test('the invoice shows the advance paid and the delivery fee, and the balance follows', async () => {
  const p = await product({ price: 1000 });
  const r = await admin.post('/api/admin/orders', base([{ product_id: p.id, quantity: 1 }], { advance_amount: 400, fulfilment: 'collection' }));
  assert.equal(r.status, 201, r.text.slice(0, 200)); const id = r.body.data.id;
  assert.ok([200, 201].includes((await admin.post(`/api/admin/orders/${id}/invoice`, {})).status));
  const inv = () => M.Invoice.findOne({ where: { nfc_order_id: id } });
  let i = await inv(); assert.equal(Number(i.paid_amount), 400, 'advance counted as paid'); assert.equal(i.status, 'partial');
  assert.equal((await admin.patch(`/api/admin/orders/${id}`, { delivery_charges: 150 })).status, 200);
  i = await inv(); assert.equal(Number(i.delivery_charges), 150); assert.equal(Number(i.total), Number((await M.NfcOrder.findByPk(id)).amount));
  assert.equal(Number(i.paid_amount), 400, 'advance still shown');
});

test('admin order: delivery details can be left for later when the form says so, and are still required otherwise', async () => {
  const p = await product({ price: 500 });
  const items = [{ product_id: p.id, quantity: 1 }];
  const strict = await admin.post('/api/admin/orders', { name: 'No Address', customer_type: 'guest', order_type: 'nfc_profile', is_cod: true, items });
  assert.equal(strict.status, 422);
  const later = await admin.post('/api/admin/orders', { name: 'No Address', customer_type: 'guest', order_type: 'nfc_profile', is_cod: true, details_later: true, items });
  assert.equal(later.status, 201, later.text.slice(0, 200));
  assert.equal(later.body.data.is_cod, true);
});

test('admin order: the link is created with the order, and a bad link request stops the order from being created', async () => {
  const p = await product({ price: 300 });
  const items = [{ product_id: p.id, quantity: 3 }];
  const before = await M.NfcOrder.count(); const linksBefore = await M.ShortLink.count();
  const bad = await admin.post('/api/admin/orders', base(items, { link: { kind: 'vcard', qty: 3 } }));
  assert.equal(bad.status, 422, 'a business card link needs a plan');
  assert.equal(await M.NfcOrder.count(), before, 'no order without its link');
  const ok = await admin.post('/api/admin/orders', base(items, { link: { kind: 'review', qty: 3 } }));
  assert.equal(ok.status, 201, ok.text.slice(0, 200));
  assert.equal(ok.body.links.length, 3);
  assert.ok(ok.body.links.every((l) => l.kind === 'review' && l.nfc_order_id === ok.body.data.id && l.state === 'unclaimed'));
  assert.equal(await M.ShortLink.count(), linksBefore + 3);
});

test('admin order: each product can ask for its own links', async () => {
  const a = await product({ price: 100 }); const b2 = await product({ price: 200 });
  const r = await admin.post('/api/admin/orders', base([{ product_id: a.id, quantity: 2 }, { product_id: b2.id, quantity: 1 }], { links: [{ kind: 'review', qty: 2, title: a.name }, { kind: 'review', qty: 1, title: b2.name }] }));
  assert.equal(r.status, 201, r.text.slice(0, 200));
  assert.equal(r.body.links.length, 3);
  assert.deepEqual([...new Set(r.body.links.map((l) => l.title))].sort(), [a.name, b2.name].sort());
  const none = await admin.post('/api/admin/orders', base([{ product_id: a.id, quantity: 1 }], { links: [] }));
  assert.equal(none.status, 201); assert.equal(none.body.links, null);
});

test('admin order: only an advance is taken when creating; the remaining payment is recorded when the order is completed', async () => {
  const acc = await M.FinanceAccount.create({ name: 'Test Bank', type: 'bank', status: true });
  const p = await product({ price: 1000 });
  const bad = await admin.post('/api/admin/orders', base([{ product_id: p.id, quantity: 1 }], { advance_amount: 999999, details_later: true }));
  assert.equal(bad.status, 422);
  const r = await admin.post('/api/admin/orders', base([{ product_id: p.id, quantity: 1 }], { details_later: true, advance_amount: 300, advance_account_id: acc.id }));
  assert.equal(r.status, 201, r.text.slice(0, 200));
  const o = await M.NfcOrder.findByPk(r.body.data.id);
  assert.equal(Number(o.advance_amount), 300); assert.equal(o.advance_account_id, acc.id); assert.equal(o.payment_status, 'pending'); assert.equal(o.is_cod, false);
  const noMethod = await admin.patch(`/api/admin/orders/${o.id}`, { remaining_payment: { type: 'bank' } });
  assert.equal(noMethod.status, 422, 'the money needs a payment method');
  const done = await admin.patch(`/api/admin/orders/${o.id}`, { remaining_payment: { type: 'bank', account_id: acc.id } });
  assert.equal(done.status, 200, done.text.slice(0, 200));
  const after = await M.NfcOrder.findByPk(o.id);
  assert.equal(after.payment_status, 'paid'); assert.equal(after.payment_type, 'bank'); assert.equal(after.payment_account_id, acc.id);
  const cod = await admin.post('/api/admin/orders', base([{ product_id: p.id, quantity: 1 }], { details_later: true }));
  const c = await admin.patch(`/api/admin/orders/${cod.body.data.id}`, { remaining_payment: { type: 'cod' } });
  assert.equal(c.status, 200, c.text.slice(0, 200));
  const afterCod = await M.NfcOrder.findByPk(cod.body.data.id);
  assert.equal(afterCod.is_cod, true); assert.equal(afterCod.payment_status, 'pending');
});

test('admin order: the delivery fee is not taken at creation and is set when the order is completed', async () => {
  const p = await product({ price: 1000 });
  const r = await admin.post('/api/admin/orders', base([{ product_id: p.id, quantity: 1 }], { details_later: true, delivery_charges: '0' }));
  assert.equal(r.status, 201, r.text.slice(0, 200));
  const o = await M.NfcOrder.findByPk(r.body.data.id);
  assert.equal(Number(o.delivery_charges), 0); assert.equal(Number(o.amount), 1000);
  const set = await admin.patch(`/api/admin/orders/${o.id}`, { delivery_charges: 180 });
  assert.equal(set.status, 200, set.text.slice(0, 200));
  assert.equal(Number((await M.NfcOrder.findByPk(o.id)).amount), 1180, 'the total follows the delivery fee');
  const again = await admin.patch(`/api/admin/orders/${o.id}`, { delivery_charges: 100 });
  assert.equal(again.status, 200); assert.equal(Number((await M.NfcOrder.findByPk(o.id)).amount), 1100, 'changing it replaces the old fee');
  const acc = await M.FinanceAccount.create({ name: 'Delivery Test Cash', type: 'cash', status: true });
  assert.equal((await admin.patch(`/api/admin/orders/${o.id}`, { remaining_payment: { type: 'cash', account_id: acc.id } })).status, 200);
  assert.equal((await admin.patch(`/api/admin/orders/${o.id}`, { delivery_charges: 50 })).status, 422, 'a paid order total no longer changes');
});
test('add more products to an existing order: totals, stock, invoice and plan links follow; paid or shipped orders refuse', async () => {
  const p = await product({ manage_stock: true, stock_qty: 10 }); const q = await product({ price: 500 });
  const plan = await M.Plan.create({ name: `AddPlan ${Date.now()}`, price: 300, frequency: 'monthly', status: true });
  const r = await admin.post('/api/admin/orders', base([{ product_id: p.id, quantity: 1 }]));
  assert.equal(r.status, 201, r.text.slice(0, 200));
  const o = await M.NfcOrder.findOne({ order: [['id', 'DESC']] });
  const add = await admin.post(`/api/admin/orders/${o.id}/add-items`, { items: [{ product_id: p.id, quantity: 2 }, { product_id: q.id, quantity: 1, unit_price: 450 }], links: [{ kind: 'vcard', plan_id: plan.id }] });
  assert.equal(add.status, 200, add.text.slice(0, 300));
  const n = await M.NfcOrder.findByPk(o.id, { include: [{ model: M.NfcOrderItem, as: 'items' }] });
  assert.equal(Number(n.subtotal), 1000 + 2000 + 450 + 300); assert.equal(n.items.length, 4); assert.equal(Number(n.quantity), 4);
  assert.equal(Number((await M.NfcCard.findByPk(p.id)).stock_qty), 7, 'the new pieces leave the stock');
  const inv = await M.Invoice.findOne({ where: { nfc_order_id: o.id } });
  if (inv) assert.equal(Number(inv.subtotal), 3750, 'the invoice follows the order');
  assert.equal((await admin.post(`/api/admin/orders/${o.id}/add-items`, { items: [{ product_id: 999999, quantity: 1 }] })).status, 422);
  await n.update({ payment_status: 'paid' });
  assert.equal((await admin.post(`/api/admin/orders/${o.id}/add-items`, { items: [{ product_id: q.id, quantity: 1 }] })).status, 422, 'a paid order total no longer changes');
});
test('bulk delete: orders go with their invoices; their guest and registered customers go too unless they keep another order', async () => {
  const p = await product();
  const mk = async (over) => { const r = await admin.post('/api/admin/orders', base([{ product_id: p.id, quantity: 1 }], over)); assert.equal(r.status, 201, r.text.slice(0, 200)); return M.NfcOrder.findOne({ order: [['id', 'DESC']] }); };
  const g1 = await mk({ name: 'Bulk Guest', phone: '03001119999' });
  assert.ok(g1.guest_customer_id); assert.ok(await M.Invoice.findOne({ where: { nfc_order_id: g1.id } }));
  const keep = await makeUser({}); const kept = await mk({ customer_type: 'existing', user_id: keep.id }); await mk({ customer_type: 'existing', user_id: keep.id });
  const gone = await makeUser({}); const del = await mk({ customer_type: 'existing', user_id: gone.id });
  const r = await admin.post('/api/admin/orders/bulk-delete', { ids: [g1.id, kept.id, del.id], delete_customers: true });
  assert.equal(r.status, 200, r.text.slice(0, 300)); assert.equal(r.body.orders, 3);
  assert.equal(await M.NfcOrder.count({ where: { id: [g1.id, kept.id, del.id] } }), 0);
  assert.equal(await M.Invoice.count({ where: { nfc_order_id: [g1.id, del.id] } }), 0);
  assert.equal(await M.GuestCustomer.count({ where: { id: g1.guest_customer_id } }), 0, 'the guest had no other order');
  assert.equal(await M.User.count({ where: { id: gone.id } }), 0, 'registered customer with no other order is deleted');
  assert.equal(await M.User.count({ where: { id: keep.id } }), 1, 'a customer with another order is kept');
  assert.equal((await admin.post('/api/admin/orders/bulk-delete', { ids: [] })).status, 422);
});
test('deleting an order (one or several) puts the product stock back, once; a cancelled order is not given back twice', async () => {
  const p = await product({ manage_stock: true, stock_qty: 10 });
  const mk = async (qty) => { const r = await admin.post('/api/admin/orders', base([{ product_id: p.id, quantity: qty }])); assert.equal(r.status, 201, r.text.slice(0, 200)); return M.NfcOrder.findOne({ order: [['id', 'DESC']] }); };
  const stockNow = async () => Number((await M.NfcCard.findByPk(p.id)).stock_qty);
  const a = await mk(3); assert.equal(await stockNow(), 7);
  assert.equal((await admin.del(`/api/admin/orders/${a.id}`)).status, 200); assert.equal(await stockNow(), 10, 'single delete gives the pieces back');
  const b = await mk(2); const c = await mk(4); assert.equal(await stockNow(), 4);
  assert.equal((await admin.patch(`/api/admin/orders/${c.id}`, { order_status: 'cancelled' })).status, 200); assert.equal(await stockNow(), 8, 'cancel gives back');
  assert.equal((await admin.post('/api/admin/orders/bulk-delete', { ids: [b.id, c.id] })).status, 200);
  assert.equal(await stockNow(), 10, 'bulk delete gives back the open order and does not repeat the cancelled one');
});

test('admin order: a digital profile alone, with no product, is sold as its links and their plans', async () => {
  const plan = await M.Plan.create({ name: `DO plan ${Date.now()}`, price: 1500, frequency: 'yearly', custom_duration_days: 365 });
  const links = [{ kind: 'vcard', plan_id: plan.id, names: ['Ali Khan'], title: 'Ali Khan' }, { kind: 'vcard', plan_id: plan.id, price: 1000, names: ['Sara Ali'], title: 'Sara Ali' }];
  const q = await admin.post('/api/admin/orders/quote', { items: [], links, order_type: 'digital' });
  assert.equal(q.status, 200, q.text.slice(0, 200)); assert.equal(Number(q.body.total), 2500, JSON.stringify(q.body).slice(0, 400)); assert.equal(q.body.lines.length, 0);
  const r = await admin.post('/api/admin/orders', base([], { order_type: 'digital', fulfilment: 'digital', details_later: true, links }));
  assert.equal(r.status, 201, r.text.slice(0, 300));
  assert.equal(r.body.links.length, 2);
  const o = await M.NfcOrder.findByPk(r.body.data.id, { include: [{ model: M.NfcOrderItem, as: 'items' }] });
  assert.equal(o.nfc_card_id, null); assert.equal(Number(o.amount), 2500); assert.equal(o.items.length, 2, 'one plan line per price');
  const view = await admin.get(`/api/admin/orders/${o.id}`); assert.equal(view.status, 200, view.text.slice(0, 200));
  assert.equal((await admin.get('/api/admin/orders')).status, 200, 'the list still loads');
  const inv = await admin.post(`/api/admin/orders/${o.id}/invoice`, {}); assert.ok([200, 201].includes(inv.status), inv.text.slice(0, 200));
  // no product and no link: refused; an empty cart of another type is still refused
  assert.equal((await admin.post('/api/admin/orders', base([], { order_type: 'digital', details_later: true }))).status, 422);
  assert.equal((await admin.post('/api/admin/orders', base([], { links }))).status, 422);
});

test('admin can change the plan of a link of an order; a claimed link\'s expiry follows the new plan', async () => {
  const p1 = await M.Plan.create({ name: `LP1 ${Date.now()}`, price: 100, frequency: 'yearly', custom_duration_days: 365 });
  const p2 = await M.Plan.create({ name: `LP2 ${Date.now()}`, price: 200, frequency: 'yearly', custom_duration_days: 730 });
  const mk = (extra) => M.ShortLink.create({ code: `pl${++seq}${Math.random().toString(36).slice(2, 6)}`, kind: 'vcard', target_type: 'unassigned', plan_id: p1.id, ...extra });
  const fresh = await mk({}); const claimedAt = new Date(); const claimed = await mk({ claimed_at: claimedAt, claimed_email: 'x@plan.test', expires_at: new Date(claimedAt.getTime() + 365 * 864e5) });
  const redirect = await mk({ kind: 'redirect', plan_id: null });
  assert.equal((await admin.patch(`/api/admin/short-links/${fresh.id}/plan`, { plan_id: p2.id })).status, 200);
  assert.equal((await M.ShortLink.findByPk(fresh.id)).plan_id, p2.id);
  assert.equal((await admin.patch(`/api/admin/short-links/${claimed.id}/plan`, { plan_id: p2.id })).status, 200);
  const c = await M.ShortLink.findByPk(claimed.id); assert.equal(c.plan_id, p2.id); assert.ok(new Date(c.expires_at) - claimedAt > 700 * 864e5, 'expiry counted from the claim date with the new plan');
  assert.equal((await admin.patch(`/api/admin/short-links/${fresh.id}/plan`, { plan_id: 999999 })).status, 422);
  assert.equal((await admin.patch(`/api/admin/short-links/${fresh.id}/plan`, {})).status, 422, 'a business card link needs a plan');
  assert.equal((await admin.patch(`/api/admin/short-links/${redirect.id}/plan`, { plan_id: p2.id })).status, 422);
});

test('admin can change the plan of all links of an order at once', async () => {
  const p1 = await M.Plan.create({ name: `BP1 ${Date.now()}`, price: 100, frequency: 'yearly', custom_duration_days: 365 });
  const p2 = await M.Plan.create({ name: `BP2 ${Date.now()}`, price: 200, frequency: 'yearly', custom_duration_days: 730 });
  const r = await admin.post('/api/admin/orders', base([], { order_type: 'digital', fulfilment: 'digital', details_later: true, links: [{ kind: 'vcard', plan_id: p1.id, names: ['A'], title: 'A' }, { kind: 'vcard', plan_id: p1.id, names: ['B'], title: 'B' }] }));
  assert.equal(r.status, 201, r.text.slice(0, 200));
  const id = r.body.data.id;
  assert.equal((await admin.patch(`/api/admin/orders/${id}/links-plan`, { plan_id: 999999 })).status, 422);
  const b = await admin.patch(`/api/admin/orders/${id}/links-plan`, { plan_id: p2.id }); assert.equal(b.status, 200, b.text); assert.equal(b.body.data.changed, 2);
  assert.equal(await M.ShortLink.count({ where: { nfc_order_id: id, plan_id: p2.id } }), 2);
});

test('changing a link plan or the delivery fee updates the order total and its invoice', async () => {
  const p1 = await M.Plan.create({ name: `IP1 ${Date.now()}`, price: 1000, frequency: 'yearly', custom_duration_days: 365 });
  const p2 = await M.Plan.create({ name: `IP2 ${Date.now()}`, price: 2500, frequency: 'yearly', custom_duration_days: 365 });
  const mk = () => admin.post('/api/admin/orders', base([], { order_type: 'digital', fulfilment: 'digital', details_later: true, links: [{ kind: 'vcard', plan_id: p1.id, names: ['A'], title: 'A' }, { kind: 'vcard', plan_id: p1.id, names: ['B'], title: 'B' }] }));
  const r = await mk(); assert.equal(r.status, 201, r.text.slice(0, 200)); const id = r.body.data.id;
  const inv = await admin.post(`/api/admin/orders/${id}/invoice`, {}); assert.ok([200, 201].includes(inv.status));
  const invOf = () => M.Invoice.findOne({ where: { nfc_order_id: id } });
  assert.equal(Number((await invOf()).total), 2000);
  const one = r.body.links[0];
  const c1 = await admin.patch(`/api/admin/short-links/${one.id}/plan`, { plan_id: p2.id }); assert.equal(c1.status, 200, c1.text); assert.equal(c1.body.data.order_changed, true);
  assert.equal(Number((await M.NfcOrder.findByPk(id)).amount), 3500, 'order total follows the plan change');
  assert.equal(Number((await invOf()).total), 3500, 'invoice follows');
  const names = (await M.NfcOrderItem.findAll({ where: { nfc_order_id: id } })).map((i) => `${i.name}:${i.quantity}`).sort(); assert.deepEqual(names, [`Plan: ${p1.name}:1`, `Plan: ${p2.name}:1`].sort());
  const b = await admin.patch(`/api/admin/orders/${id}/links-plan`, { plan_id: p2.id }); assert.equal(b.status, 200);
  assert.equal(Number((await M.NfcOrder.findByPk(id)).amount), 5000); assert.equal(Number((await invOf()).total), 5000);
  // the delivery fee and the customer details follow too
  assert.equal((await admin.patch(`/api/admin/orders/${id}`, { delivery_charges: 200, name: 'Renamed Client' })).status, 200);
  const i2 = await invOf(); assert.equal(Number(i2.total), 5200); assert.equal(i2.customer_name, 'Renamed Client');
  // a paid order keeps its total when a link plan changes
  await M.NfcOrder.update({ payment_status: 'paid' }, { where: { id } });
  assert.equal((await admin.patch(`/api/admin/short-links/${one.id}/plan`, { plan_id: p1.id })).body.data.order_changed, false);
  assert.equal(Number((await M.NfcOrder.findByPk(id)).amount), 5200);
});

test('invoice: opening it syncs with the order, hand-edited lines stop the sync, the PDF follows the chosen template and takes a long company name', async () => {
  const plan = await M.Plan.create({ name: `SY ${Date.now()}`, price: 500, frequency: 'yearly', custom_duration_days: 365 });
  const r = await admin.post('/api/admin/orders', base([], { order_type: 'digital', fulfilment: 'digital', details_later: true, links: [{ kind: 'vcard', plan_id: plan.id, names: ['A'], title: 'A' }] }));
  const id = r.body.data.id; await admin.post(`/api/admin/orders/${id}/invoice`, {});
  const inv = await M.Invoice.findOne({ where: { nfc_order_id: id } });
  // the order changes behind the invoice's back (a direct data change): just opening the invoice brings it up to date
  await M.NfcOrderItem.update({ unit_price: 800, total: 800 }, { where: { nfc_order_id: id } }); await M.NfcOrder.update({ subtotal: 800, amount: 800 }, { where: { id } });
  const g = await admin.get(`/api/admin/invoices/${inv.id}`); assert.equal(g.status, 200); assert.equal(Number(g.body.data.total), 800);
  // a hand-edited line is respected
  const edit = await admin.put(`/api/admin/invoices/${inv.id}`, { customer_name: 'X', items: [{ description: 'Custom work', quantity: 1, unit_price: 1234 }], template: 'classic' }); assert.equal(edit.status, 200, edit.text);
  await M.NfcOrderItem.update({ unit_price: 900, total: 900 }, { where: { nfc_order_id: id } });
  assert.equal(Number((await admin.get(`/api/admin/invoices/${inv.id}`)).body.data.total), 1234, 'manual lines stay');
  // PDF: another template and a very long company name
  await settings.set({ invoice_company_name: 'Digital Business Card GZ Pvt Ltd Extended Name For Testing Wrapping Of Long Company Names', invoice_company_address: 'Office 2, 3rd Floor, Galleria Plaza, I-8 Markaz Islamabad' });
  for (const t of ['modern', 'bold', 'corporate', 'elegant', 'minimal', 'classic']) {
    const p = await admin.get(`/api/admin/invoices/${inv.id}/pdf?template=${t}`); assert.equal(p.status, 200, t);
  }
  await settings.set({ invoice_company_name: '', invoice_company_address: '' });
});

test('plan lines follow the links of an order: new links with other plans, and an order that is stale is put right when opened', async () => {
  const pa = await M.Plan.create({ name: `PA ${Date.now()}`, price: 1000, frequency: 'yearly', custom_duration_days: 365 });
  const pb = await M.Plan.create({ name: `PB ${Date.now()}`, price: 3000, frequency: 'yearly', custom_duration_days: 365 });
  const r = await admin.post('/api/admin/orders', base([], { order_type: 'digital', fulfilment: 'digital', details_later: true, links: [{ kind: 'vcard', plan_id: pa.id, names: ['A'], title: 'A' }, { kind: 'vcard', plan_id: pa.id, names: ['B'], title: 'B' }] }));
  const id = r.body.data.id; await admin.post(`/api/admin/orders/${id}/invoice`, {});
  const amount = async () => Number((await M.NfcOrder.findByPk(id)).amount); const invTotal = async () => Number((await M.Invoice.findOne({ where: { nfc_order_id: id } })).total);
  assert.equal(await amount(), 2000);
  // a new link with a different plan is added to the existing order
  const g = await admin.post('/api/admin/links/generate', { order_id: id, links: [{ kind: 'vcard', plan_id: pb.id, qty: 1, names: ['C'] }] }); assert.equal(g.status, 201, g.text);
  assert.equal(await amount(), 5000); assert.equal(await invTotal(), 5000);
  // the links change behind the order's back (old data): opening the order puts the lines, the total and the invoice right
  await M.ShortLink.update({ plan_id: pb.id }, { where: { nfc_order_id: id } });
  const open = await admin.get(`/api/admin/orders/${id}`); assert.equal(open.status, 200);
  assert.equal(await amount(), 9000); assert.equal(await invTotal(), 9000);
  assert.deepEqual((await M.NfcOrderItem.findAll({ where: { nfc_order_id: id } })).map((i) => `${i.name}:${i.quantity}:${Number(i.unit_price)}`), [`Plan: ${pb.name}:3:3000`]);
});
test('edit an order: details, quantities, prices, removing and adding products; stock and totals follow; paid orders refuse', async () => {
  const p = await product({ manage_stock: true, stock_qty: 10 }); const q = await product({ price: 500 });
  const r = await admin.post('/api/admin/orders', base([{ product_id: p.id, quantity: 2 }]));
  assert.equal(r.status, 201, r.text.slice(0, 200));
  const o = await M.NfcOrder.findOne({ order: [['id', 'DESC']] });
  assert.equal(Number((await M.NfcCard.findByPk(p.id)).stock_qty), 8);
  const e = await admin.put(`/api/admin/orders/${o.id}/edit`, { name: 'Renamed Person', city: 'Lahore', items: [{ product_id: p.id, quantity: 5, unit_price: 900 }, { product_id: q.id, quantity: 1 }] });
  assert.equal(e.status, 200, e.text.slice(0, 300));
  const n = await M.NfcOrder.findByPk(o.id, { include: [{ model: M.NfcOrderItem, as: 'items' }] });
  assert.equal(n.name, 'Renamed Person'); assert.equal(n.items.length, 2); assert.equal(Number(n.subtotal), 4500 + 500);
  assert.equal(Number((await M.NfcCard.findByPk(p.id)).stock_qty), 5, 'stock follows the new quantity');
  const tooMany = await admin.put(`/api/admin/orders/${o.id}/edit`, { items: [{ product_id: p.id, quantity: 50 }] });
  assert.equal(tooMany.status, 422); assert.equal(Number((await M.NfcCard.findByPk(p.id)).stock_qty), 5, 'a refused edit changes nothing');
  assert.equal((await M.NfcOrderItem.count({ where: { nfc_order_id: o.id } })), 2);
  const less = await admin.put(`/api/admin/orders/${o.id}/edit`, { items: [{ product_id: q.id, quantity: 2 }] });
  assert.equal(less.status, 200); assert.equal(Number((await M.NfcCard.findByPk(p.id)).stock_qty), 10, 'a removed product gives its pieces back');
  await n.update({ payment_status: 'paid' });
  assert.equal((await admin.put(`/api/admin/orders/${o.id}/edit`, { name: 'X Y' })).status, 422);
});
