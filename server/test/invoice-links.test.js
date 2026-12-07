/* invoices follow orders and payments: made when an order is placed, paid when its payment is approved, removed with an unpaid order */
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { boot, client, makeUser, M, settings } = require('./helpers');

let ctx; let admin;
before(async () => {
  ctx = await boot(); await settings.set({ enforce_2fa_staff: '0', login_otp_enable: '0', invoice_auto_orders: '1' });
  const u = await makeUser({ role: 'super_admin' }); admin = client(ctx.base);
  assert.equal((await admin.post('/api/auth/login', { email: u.email, password: 'Passw0rd!x' })).status, 200);
});
after(async () => { ctx.server.close(); await M.sequelize.close(); });

test('a new order gets its invoice at once, and deleting the unpaid order removes it', async () => {
  const p = await M.NfcCard.create({ name: 'TEST inv', slug: `il-${Date.now()}`, price: 500, status: true });
  const r = await admin.post('/api/admin/orders', { name: 'Walk In', phone: '03001234567', address: 'Shop 1', city: 'Karachi', customer_type: 'guest', order_type: 'nfc_profile', items: [{ product_id: p.id, quantity: 2 }] });
  assert.equal(r.status, 201, r.text.slice(0, 200));
  const o = await M.NfcOrder.findOne({ order: [['id', 'DESC']] });
  const inv = await M.Invoice.findOne({ where: { nfc_order_id: o.id } });
  assert.ok(inv, 'invoice created with the order'); assert.equal(Number(inv.total) > 0, true);
  await o.update({ order_status: 'cancelled' });
  assert.equal((await admin.del(`/api/admin/orders/${o.id}`)).status, 200);
  assert.equal(await M.Invoice.count({ where: { nfc_order_id: o.id } }), 0, 'unpaid invoice removed with the order');
});

test('approving a cash payment marks the invoice tied to it as paid', async () => {
  const u = await makeUser({});
  const t = await M.Transaction.create({ user_id: u.id, type: 'manual', purpose: 'subscription', amount: 1500, status: 'pending' });
  const inv = await require('../src/services/invoices').create({ type: 'subscription', transaction_id: t.id, user_id: u.id, customer_name: 'QA', items: [{ description: 'Plan', quantity: 1, unit_price: 1500 }] });
  assert.equal(Number(inv.paid_amount || 0), 0);
  assert.equal((await admin.patch(`/api/admin/transactions/${t.id}/status`, { status: 'paid' })).status, 200);
  await inv.reload(); assert.equal(Number(inv.paid_amount), 1500); assert.equal(inv.status, 'paid');
  assert.equal(await M.InvoicePayment.count({ where: { invoice_id: inv.id } }), 0, 'no extra payment line, the money is already in the ledger as the transaction');
});
