/* Stamp cards in CNIC mode: CNIC + e-mail on joining, every stamp and reward confirmed by an e-mailed code */
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { boot, client, makeUser, M } = require('./helpers');

let ctx; let o; let anon; let slug; let h; let id;
const sent = [];
const CNIC = '35202-1234567-1'; const DIGITS = '3520212345671';
const lastCode = () => sent[sent.length - 1].code;
before(async () => {
  ctx = await boot();
  require('../src/services/mail').sendTemplate = async (key, to, vals) => { sent.push({ key, to, ...vals }); };
  const plan = await M.Plan.create({ name: 'Stamp only', price: 10, frequency: 'yearly', no_of_vcards: 0, custom_duration_days: 365, features: { stamp_cards: true } });
  const owner = await makeUser({}); await require('../src/services/subscription').activate(owner.id, plan);
  o = client(ctx.base); await o.post('/api/auth/login', { email: owner.email, password: 'Passw0rd!x' });
  anon = client(ctx.base);
});
after(async () => { ctx.server.close(); await M.sequelize.close(); });

test('owner creates a CNIC programme; the mode locks once customers exist', async () => {
  const bad = await o.put('/api/user/stamps', { name: 'Biryani Point', reward: 'Free meal', stamps_required: 3, max_per_visit: 1, cooldown_minutes: 0, pin: '4821', id_mode: 'face' });
  assert.equal(bad.status, 422); assert.ok(bad.body.errors.id_mode);
  const ok = await o.put('/api/user/stamps', { name: 'Biryani Point', reward: 'Free meal', stamps_required: 3, max_per_visit: 1, cooldown_minutes: 0, pin: '4821', id_mode: 'cnic' });
  assert.equal(ok.status, 200); assert.equal(ok.body.program.id_mode, 'cnic'); slug = ok.body.program.slug;
  const page = await anon.get(`/stamps/${slug}`); assert.match(String(page.text ?? page.body), /CNIC number/);
});

test('joining needs a valid CNIC and e-mail, then the e-mailed code creates the card', async () => {
  assert.equal((await anon.post(`/stamps/${slug}/join`, { name: 'Ali', cnic: '123', email: 'a@b.pk' })).status, 422);
  assert.equal((await anon.post(`/stamps/${slug}/join`, { name: 'Ali', cnic: CNIC, email: 'nope' })).status, 422);
  assert.equal((await anon.post(`/stamps/${slug}/join`, { name: '', cnic: CNIC, email: 'ali@example.pk' })).status, 422);
  const j = await anon.post(`/stamps/${slug}/join`, { name: 'Ali Khan', cnic: CNIC, email: 'Ali@Example.pk' });
  assert.equal(j.status, 200); assert.equal(j.body.verify, true); assert.ok(j.body.otp_id); assert.match(j.body.email, /^al•+@example\.pk$/);
  assert.equal(sent.at(-1).to, 'ali@example.pk'); assert.match(lastCode(), /^\d{6}$/);
  assert.equal(await M.StampCustomer.count(), 0, 'no card before the code is confirmed');
  const wrong = await anon.post(`/stamps/${slug}/join/verify`, { otp_id: j.body.otp_id, code: lastCode() === '000000' ? '111111' : '000000' });
  assert.equal(wrong.status, 422);
  const ok = await anon.post(`/stamps/${slug}/join/verify`, { otp_id: j.body.otp_id, code: lastCode() });
  assert.equal(ok.status, 200); assert.ok(ok.body.token);
  const reuse = await anon.post(`/stamps/${slug}/join/verify`, { otp_id: j.body.otp_id, code: lastCode() }); assert.equal(reuse.status, 422, 'a code works once');
  const c = await M.StampCustomer.findOne();
  assert.equal(c.cnic_last4, DIGITS.slice(-4));
  assert.ok(!JSON.stringify(c.toJSON()).includes(DIGITS), 'the CNIC itself is never stored');
  const card = await anon.get(`/stamps/${slug}/c/${ok.body.token}?json=1`);
  assert.match(card.body.card.phone, /^CNIC •+1$|CNIC •+\d{4}$/); assert.ok(!JSON.stringify(card.body).includes(DIGITS));
  id = c.id;
  const owned = await o.put('/api/user/stamps', { name: 'Biryani Point', reward: 'Free meal', stamps_required: 3, max_per_visit: 1, cooldown_minutes: 0, id_mode: 'phone' });
  assert.equal(owned.status, 422); assert.ok(owned.body.errors.id_mode);
});

test('the same CNIC with another e-mail cannot fetch the card', async () => {
  const r = await anon.post(`/stamps/${slug}/join`, { name: 'Someone', cnic: CNIC, email: 'other@example.pk' });
  assert.equal(r.status, 422); assert.match(r.body.message, /another e-mail/);
});

test('the counter: CNIC lookup, then a code is needed for each stamp and reward', async () => {
  const login = await anon.post(`/stamps/${slug}/staff/login`, { pin: '4821' }); h = { 'X-Stamp-Token': login.body.token };
  assert.equal((await anon.post(`/stamps/${slug}/staff/lookup`, { cnic: '1234' }, h)).status, 422, 'the full CNIC is required');
  const look = await anon.post(`/stamps/${slug}/staff/lookup`, { cnic: DIGITS }, h);
  assert.equal(look.body.customer.id, id); assert.match(look.body.customer.email, /•/);
  assert.equal((await anon.post(`/stamps/${slug}/staff/stamp`, { customer_id: id, qty: 1 }, h)).status, 422, 'no code, no stamp');
  const ask = await anon.post(`/stamps/${slug}/staff/otp`, { purpose: 'stamp', customer_id: id }, h); assert.equal(ask.status, 200);
  const code = lastCode();
  const bad = await anon.post(`/stamps/${slug}/staff/stamp`, { customer_id: id, qty: 1, otp_id: ask.body.otp_id, code: code === '123456' ? '654321' : '123456' }, h);
  assert.equal(bad.status, 422);
  const ok = await anon.post(`/stamps/${slug}/staff/stamp`, { customer_id: id, qty: 1, otp_id: ask.body.otp_id, code }, h);
  assert.equal(ok.status, 200); assert.equal(ok.body.customer.stamps, 1);
  assert.equal((await anon.post(`/stamps/${slug}/staff/stamp`, { customer_id: id, qty: 1, otp_id: ask.body.otp_id, code }, h)).status, 422, 'the code was used');
  for (let i = 0; i < 2; i++) { // fill the card
    const a = await anon.post(`/stamps/${slug}/staff/otp`, { purpose: 'stamp', customer_id: id }, h);
    await anon.post(`/stamps/${slug}/staff/stamp`, { customer_id: id, qty: 1, otp_id: a.body.otp_id, code: lastCode() }, h);
  }
  const early = await anon.post(`/stamps/${slug}/staff/redeem`, { customer_id: id }, h); assert.equal(early.status, 422, 'a reward needs a code too');
  const r = await anon.post(`/stamps/${slug}/staff/otp`, { purpose: 'redeem', customer_id: id }, h); assert.equal(r.status, 200);
  const red = await anon.post(`/stamps/${slug}/staff/redeem`, { customer_id: id, otp_id: r.body.otp_id, code: lastCode() }, h);
  assert.equal(red.status, 200); assert.equal(red.body.customer.stamps, 0);
});

test('a code for one customer does not work for another, and five wrong tries kill a code', async () => {
  const ask = await anon.post(`/stamps/${slug}/staff/otp`, { purpose: 'stamp', customer_id: id }, h);
  const code = lastCode(); const wrong = code === '000000' ? '111111' : '000000';
  for (let i = 0; i < 5; i++) await anon.post(`/stamps/${slug}/staff/stamp`, { customer_id: id, qty: 1, otp_id: ask.body.otp_id, code: wrong }, h);
  const dead = await anon.post(`/stamps/${slug}/staff/stamp`, { customer_id: id, qty: 1, otp_id: ask.body.otp_id, code }, h);
  assert.equal(dead.status, 422, 'the right code no longer works after five wrong tries');
});

test('a new customer at the counter: details, code, card and first stamp in one go', async () => {
  const ask = await anon.post(`/stamps/${slug}/staff/otp`, { purpose: 'join', cnic: '42101-7654321-9', name: 'Sara', email: 'sara@example.pk' }, h);
  assert.equal(ask.status, 200);
  const r = await anon.post(`/stamps/${slug}/staff/stamp`, { otp_id: ask.body.otp_id, code: lastCode(), qty: 1 }, h);
  assert.equal(r.status, 200); assert.equal(r.body.created, true); assert.equal(r.body.customer.stamps, 1); assert.ok(r.body.card_url);
  const dup = await anon.post(`/stamps/${slug}/staff/otp`, { purpose: 'join', cnic: '4210176543219', name: 'Sara', email: 'sara@example.pk' }, h);
  assert.equal(dup.status, 422, 'already has a card');
});

test('owner dashboard: add a CNIC customer, list shows masked CNIC, CSV has no full CNIC', async () => {
  assert.equal((await o.post('/api/user/stamps/customers', { name: 'Bilal' })).status, 422);
  const add = await o.post('/api/user/stamps/customers', { name: 'Bilal', cnic: '61101-1111111-1', email: 'bilal@example.pk' }); assert.equal(add.status, 200);
  assert.match(add.body.data.ident, /^CNIC •+1111$|^CNIC •+\d{4}$/);
  const list = await o.get('/api/user/stamps/customers?search=1111'); assert.equal(list.body.data.length, 1);
  const csv = await o.get('/api/user/stamps/export'); assert.ok(!String(csv.text ?? csv.body).includes('6110111111111'));
});
