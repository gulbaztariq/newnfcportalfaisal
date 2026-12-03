/* Sellable stock like WooCommerce: a product (or each variation) counts its pieces; orders take them off, cancelling gives them back */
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

const order = (items) => admin.post('/api/admin/orders', { name: 'Walk In', phone: '03001234567', address: 'Shop 1', city: 'Karachi', customer_type: 'guest', order_type: 'nfc_profile', items });
const fresh = (id) => M.NfcCard.findByPk(id);
const make = async (body) => { const r = await admin.post('/api/admin/nfc-cards', { name: `Stock p${++seq}`, price: 1000, ...body }); assert.equal(r.status, 201, r.text); return r.body.data; };

test('a simple product: orders take pieces off, too many is refused, cancel gives them back, every change is logged', async () => {
  const p = await make({ manage_stock: true, stock_qty: 5, low_stock_threshold: 1 });
  assert.equal((await order([{ product_id: p.id, quantity: 6 }])).status, 422, 'more than in stock');
  assert.equal((await fresh(p.id)).stock_qty, 5, 'a refused order changes nothing');
  const ok = await order([{ product_id: p.id, quantity: 3 }]); assert.equal(ok.status, 201, ok.text);
  assert.equal((await fresh(p.id)).stock_qty, 2);
  assert.equal((await order([{ product_id: p.id, quantity: 3 }])).status, 422, 'only 2 left');
  assert.equal((await admin.patch(`/api/admin/orders/${ok.body.data.id}`, { order_status: 'cancelled' })).status, 200);
  assert.equal((await fresh(p.id)).stock_qty, 5, 'cancelled: pieces are back');
  const log = (await admin.get(`/api/admin/nfc-cards/${p.id}/stock-log`)).body.data;
  assert.deepEqual(log.map((x) => [x.reason, x.change, x.balance]).reverse(), [['set', 5, 5], ['order', -3, 2], ['cancel', 3, 5]]);
});

test('variations count their own stock; a disabled variation cannot be ordered; there are no backorders', async () => {
  const p = await make({ manage_stock: true, variants: JSON.stringify([{ name: 'Black / PVC', sku: 'bp-1', price_delta: 0, stock: 2 }, { name: 'White / Metal', price_delta: 500, stock: 10 }, { name: 'Gold / Wood', stock: 9, enabled: false }]) });
  assert.equal((await order([{ product_id: p.id, quantity: 3, variant: 'Black / PVC' }])).status, 422);
  assert.equal((await order([{ product_id: p.id, quantity: 2, variant: 'Black / PVC' }])).status, 201);
  const vs = (await fresh(p.id)).variants; assert.equal(vs.find((v) => v.name === 'Black / PVC').stock, 0); assert.equal(vs.find((v) => v.name === 'White / Metal').stock, 10, 'other variations untouched');
  assert.equal(vs[0].sku, 'BP-1');
  assert.equal((await order([{ product_id: p.id, quantity: 1, variant: 'Gold / Wood' }])).status, 422, 'a disabled variation is not for sale');
  assert.equal((await order([{ product_id: p.id, quantity: 1, variant: 'Black / PVC' }])).status, 422, 'out of stock: no backorders');
  assert.equal((await admin.put(`/api/admin/nfc-cards/${p.id}`, { variants: JSON.stringify([{ name: 'A', stock: 1 }, { name: 'a', stock: 1 }]) })).status, 422, 'duplicate variation names');
});

test('manual stock changes: add, remove, count again; never below zero; products without stock management say so', async () => {
  const p = await make({ manage_stock: true, stock_qty: 4 });
  assert.equal((await admin.post(`/api/admin/nfc-cards/${p.id}/stock`, { change: 6, note: 'New delivery' })).status, 200); assert.equal((await fresh(p.id)).stock_qty, 10);
  assert.equal((await admin.post(`/api/admin/nfc-cards/${p.id}/stock`, { change: -11 })).status, 422);
  assert.equal((await admin.post(`/api/admin/nfc-cards/${p.id}/stock`, { set: 7 })).status, 200); assert.equal((await fresh(p.id)).stock_qty, 7);
  assert.equal((await admin.post(`/api/admin/nfc-cards/${p.id}/stock`, {})).status, 422);
  const plain = await make({});
  assert.equal((await admin.post(`/api/admin/nfc-cards/${plain.id}/stock`, { change: 1 })).status, 422);
  assert.equal((await order([{ product_id: plain.id, quantity: 500 }])).status, 201, 'not managed = unlimited');
});

test('the last piece goes to one order only', async () => {
  const p = await make({ manage_stock: true, stock_qty: 1 });
  assert.equal((await order([{ product_id: p.id, quantity: 1 }])).status, 201);
  assert.equal((await order([{ product_id: p.id, quantity: 1 }])).status, 422); assert.equal((await fresh(p.id)).stock_qty, 0);
});

test('SKUs write themselves; a variation carries its own price and the product shows the lowest; categories are a list of their own', async () => {
  const a = await make({ name: 'Metal Gold Card', price: 0, variants: JSON.stringify([{ name: 'Gold', price: 2500, stock: 3 }, { name: 'Black', price: 1800, stock: 1 }]) });
  assert.match(a.sku, /^MGC-\d{3}$/); assert.equal(Number(a.price), 1800, 'lowest variation price');
  assert.deepEqual(a.variants.map((v) => v.sku), [`${a.sku}-01`, `${a.sku}-02`]);
  const b = await make({ name: 'Metal Gold Card', price: 10 }); assert.notEqual(b.sku, a.sku); assert.match(b.sku, /^MGC-\d{3}$/);
  const edited = await admin.put(`/api/admin/nfc-cards/${a.id}`, { variants: JSON.stringify([...a.variants, { name: 'Silver', price: 2000, stock: 2 }]) });
  assert.equal(edited.status, 200); const vs = (await fresh(a.id)).variants;
  assert.deepEqual(vs.map((v) => v.sku), [`${a.sku}-01`, `${a.sku}-02`, `${a.sku}-03`], 'existing SKUs stay, the new one follows');
  // the order uses the variation price
  const o = await order([{ product_id: a.id, quantity: 1, variant: 'Gold' }]); assert.equal(o.status, 201); assert.equal(Number(o.body.data.amount) >= 2500, true);
  // categories
  const c = await admin.post('/api/admin/product-categories', { name: 'Metal cards' }); assert.equal(c.status, 201, c.text);
  assert.equal((await admin.post('/api/admin/product-categories', { name: 'Metal cards' })).status, 422, 'no duplicates');
  const p = await make({ name: 'Cat test', price: 5, category: 'Metal cards' });
  assert.equal((await admin.put(`/api/admin/product-categories/${c.body.data.id}`, { name: 'Metal' })).status, 200);
  assert.equal((await fresh(p.id)).category, 'Metal', 'products follow a renamed category');
  assert.ok((await admin.get('/api/admin/product-categories?all=1')).body.data.some((x) => x.name === 'Metal'));
});

test('colour x plan: variations of one colour share its stock (the plan is not a physical thing)', async () => {
  const p = await make({ name: 'Metal Colour Plan', manage_stock: true, variants: JSON.stringify([
    { name: 'Black / Ultra', price: 4500, stock: 5, group: 'Black' }, { name: 'Black / Pro', price: 3800, stock: 99, group: 'Black' },
    { name: 'Bronze / Ultra', price: 4500, stock: 2, group: 'Bronze' }, { name: 'Bronze / Pro', price: 3800, stock: 2, group: 'Bronze' }]) });
  assert.deepEqual(p.variants.map((v) => v.stock), [5, 5, 2, 2], 'a colour has one quantity: the first row wins');
  assert.equal((await order([{ product_id: p.id, quantity: 3, variant: 'Black / Ultra' }])).status, 201);
  let vs = (await fresh(p.id)).variants; assert.deepEqual(vs.map((v) => v.stock), [2, 2, 2, 2], 'both Black rows lost three pieces');
  assert.equal((await order([{ product_id: p.id, quantity: 3, variant: 'Black / Pro' }])).status, 422, 'only 2 black cards left, whatever the plan');
  // two lines of the same colour in one order are counted together
  assert.equal((await order([{ product_id: p.id, quantity: 2, variant: 'Bronze / Ultra' }, { product_id: p.id, quantity: 1, variant: 'Bronze / Pro' }])).status, 422, 'together they need 3 bronze, 2 exist');
  assert.equal((await order([{ product_id: p.id, quantity: 1, variant: 'Bronze / Ultra' }, { product_id: p.id, quantity: 1, variant: 'Bronze / Pro' }])).status, 201);
  vs = (await fresh(p.id)).variants; assert.deepEqual(vs.map((v) => v.stock), [2, 2, 0, 0]);
  const adj = await admin.post(`/api/admin/nfc-cards/${p.id}/stock`, { variant: 'Bronze / Pro', change: 4 }); assert.equal(adj.status, 200, adj.text);
  assert.deepEqual((await fresh(p.id)).variants.map((v) => v.stock), [2, 2, 4, 4], 'a manual change reaches the whole colour');
  const { summary } = require('../src/services/stock'); assert.equal(summary(await fresh(p.id)).qty, 6, 'the total counts each colour once');
});

test('a variation made for a plan carries that plan to the order form (the link starts on it)', async () => {
  const plan = await M.Plan.create({ name: 'Ultra X', price: 4, frequency: 'yearly', no_of_vcards: 1, features: {} });
  const p = await make({ name: 'Metal Plan Link', manage_stock: true, variants: JSON.stringify([{ name: 'Black / Ultra X', price: 4500, stock: 3, group: 'Black', plan_id: plan.id }, { name: 'Black / Plain', price: 3000, stock: 3, group: 'Black' }]) });
  assert.equal(p.variants[0].plan_id, plan.id); assert.equal(p.variants[1].plan_id, undefined);
  const meta = (await admin.get('/api/admin/orders-meta')).body;
  const mp = meta.products.find((x) => x.id === p.id); assert.equal(mp.variants[0].plan_id, plan.id, 'the order form sees the plan of the option'); assert.equal(mp.variants[0].group, 'Black');
});

test('each variation can have its own image: upload, keep it when the product is edited, replace and remove', async () => {
  const p = await make({ name: 'Image Variants', variants: JSON.stringify([{ name: 'Gold', price: 100, stock: 1 }, { name: 'Black', price: 100, stock: 1 }]) });
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
  const up = async (variant) => { const f = new FormData(); f.append('variant', variant); f.append('image', new Blob([png], { type: 'image/png' }), 'x.png'); const res = await fetch(`${ctx.base}/api/admin/nfc-cards/${p.id}/variant-image`, { method: 'POST', headers: { 'X-Requested-With': 'XMLHttpRequest', Cookie: Object.entries(admin.cookies()).map(([k, v]) => `${k}=${v}`).join('; ') }, body: f }); const text = await res.text(); return { status: res.status, text, body: JSON.parse(text) }; };
  const r = await up('Gold'); assert.equal(r.status, 200, r.text); assert.match(r.body.data.image, /^\/uploads\/nfc\//);
  assert.equal((await up('Nope')).status, 422, 'only an existing variation');
  let vs = (await fresh(p.id)).variants; assert.equal(vs.find((v) => v.name === 'Gold').image, r.body.data.image); assert.equal(vs.find((v) => v.name === 'Black').image, undefined);
  // editing the product (the form sends no image for variations) keeps the images
  assert.equal((await admin.put(`/api/admin/nfc-cards/${p.id}`, { variants: JSON.stringify([{ name: 'Gold', price: 120, stock: 1 }, { name: 'Black', price: 100, stock: 1 }]) })).status, 200);
  assert.equal((await fresh(p.id)).variants.find((v) => v.name === 'Gold').image, r.body.data.image, 'the image stays');
  assert.equal((await admin.put(`/api/admin/nfc-cards/${p.id}`, { variants: JSON.stringify([{ name: 'Gold', image: 'javascript:alert(1)', price: 120, stock: 1 }]) })).status, 200);
  assert.equal((await fresh(p.id)).variants[0].image, r.body.data.image, 'an address that is not an upload is ignored');
  assert.equal((await admin.del(`/api/admin/nfc-cards/${p.id}/variant-image?variant=Gold`)).status, 200);
  assert.equal((await fresh(p.id)).variants[0].image, undefined);
  const meta = (await admin.get('/api/admin/orders-meta')).body; assert.ok(meta.products.find((x) => x.id === p.id));
});
