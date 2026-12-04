/* Stamp cards, programme rules: qualifying product, notes, branches, named counter accounts, undo on refund, history, analytics, refused attempts */
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { boot, client, makeUser, M } = require('./helpers');

let ctx; let o; let anon; let slug; let cust;
before(async () => {
  ctx = await boot();
  const plan = await M.Plan.create({ name: 'Stamp plan', price: 10, frequency: 'yearly', no_of_vcards: 1, custom_duration_days: 365, features: { stamp_cards: true } });
  const owner = await makeUser({}); await require('../src/services/subscription').activate(owner.id, plan);
  o = client(ctx.base); await o.post('/api/auth/login', { email: owner.email, password: 'Passw0rd!x' });
  anon = client(ctx.base);
});
after(async () => { ctx.server.close(); await M.sequelize.close(); });

const login = async (pin) => { const r = await anon.post(`/stamps/${slug}/staff/login`, { pin }); assert.equal(r.status, 200); return { 'X-Stamp-Token': r.body.token }; };

test('programme rules and branches save, validate and show on the customer pages', async () => {
  const bad = await o.put('/api/user/stamps', { name: 'Cafe Aroma', reward: 'Free coffee', stamps_required: 8, max_per_visit: 2, cooldown_minutes: 0, pin: '4821', branches: ['A', 'a'] });
  assert.equal(bad.status, 422); assert.ok(bad.body.errors.branches);
  const ok = await o.put('/api/user/stamps', {
    name: 'Cafe Aroma', reward: 'Free coffee', stamps_required: 8, max_per_visit: 2, cooldown_minutes: 0, pin: '4821',
    product: 'Any coffee', reward_note: 'One regular coffee, dine-in only', expiry_note: 'Stamps expire 6 months after the last visit', refund_note: 'A refunded purchase loses its stamp', branches: ['Gulberg', 'DHA'],
  });
  assert.equal(ok.status, 200); slug = ok.body.program.slug;
  assert.deepEqual(ok.body.program.branches, ['Gulberg', 'DHA']); assert.equal(ok.body.program.product, 'Any coffee');
  const page = await anon.get(`/stamps/${slug}`); const html = String(page.text ?? page.body);
  assert.match(html, /Any coffee/); assert.match(html, /6 months after the last visit/); assert.match(html, /loses its stamp/);
});

test('named staff accounts: own PIN, branch and role; PINs cannot repeat', async () => {
  const noBranch = await o.post('/api/user/stamps/staff', { name: 'Bilal', role: 'sales', branch: 'Mars', pin: '1111' }); assert.equal(noBranch.status, 422);
  const dup = await o.post('/api/user/stamps/staff', { name: 'Bilal', role: 'sales', branch: 'Gulberg', pin: '4821' }); assert.equal(dup.status, 422); assert.ok(dup.body.errors.pin);
  assert.equal((await o.post('/api/user/stamps/staff', { name: 'Bilal', role: 'sales', branch: 'Gulberg', pin: '1111' })).status, 200);
  assert.equal((await o.post('/api/user/stamps/staff', { name: 'Maria', role: 'manager', branch: 'DHA', pin: '2222' })).status, 200);
  assert.equal((await o.post('/api/user/stamps/staff', { name: 'Zed', role: 'sales', pin: '1111' })).status, 422);
  const list = await o.get('/api/user/stamps/staff'); assert.equal(list.body.data.length, 2);
  const l = await anon.post(`/stamps/${slug}/staff/login`, { pin: '2222' }); assert.equal(l.body.staff.name, 'Maria'); assert.equal(l.body.staff.role, 'manager');
});

test('every stamp records who gave it and where; a sales account cannot undo, a manager can', async () => {
  const j = await anon.post(`/stamps/${slug}/join`, { name: 'Ali', phone: '0300 1234567' }); cust = j.body.token;
  const sales = await login('1111'); const mgr = await login('2222');
  const look = await anon.post(`/stamps/${slug}/staff/lookup`, { phone: '4567' }, sales); const id = look.body.customer.id;
  assert.deepEqual(look.body.recent, []); // sales staff get no undo list
  const s1 = await anon.post(`/stamps/${slug}/staff/stamp`, { customer_id: id, qty: 2 }, sales); assert.equal(s1.body.customer.stamps, 2);
  const ev = await M.StampEvent.findOne({ where: { customer_id: id, type: 'stamp' } });
  assert.equal(ev.staff_name, 'Bilal'); assert.equal(ev.branch, 'Gulberg');
  assert.equal((await anon.post(`/stamps/${slug}/staff/reverse`, { event_id: ev.id }, sales)).status, 403);
  const mlook = await anon.post(`/stamps/${slug}/staff/lookup`, { phone: '4567' }, mgr); assert.equal(mlook.body.recent.length, 1);
  const undo = await anon.post(`/stamps/${slug}/staff/reverse`, { event_id: ev.id }, mgr); assert.equal(undo.status, 200); assert.equal(undo.body.customer.stamps, 0);
  assert.equal((await anon.post(`/stamps/${slug}/staff/reverse`, { event_id: ev.id }, mgr)).status, 422); // already undone
  const rev = await M.StampEvent.findOne({ where: { customer_id: id, type: 'reverse' } }); assert.equal(rev.staff_name, 'Maria'); assert.equal(rev.ref_id, ev.id);
});

test('a refunded purchase: the owner undoes the stamp; stamps already spent on a reward cannot be undone first', async () => {
  const card = (await anon.get(`/stamps/${slug}/c/${cust}?json=1`)).body.card; assert.equal(card.stamps, 0);
  const c = await M.StampCustomer.findOne({ where: { token: cust } });
  for (let i = 0; i < 4; i++) assert.equal((await o.post(`/api/user/stamps/customers/${c.id}/stamp`, { qty: 2 })).status, 200); // 8 stamps = a reward
  const first = await M.StampEvent.findOne({ where: { customer_id: c.id, type: 'stamp', reversed: false }, order: [['id', 'ASC']] });
  assert.equal((await o.post(`/api/user/stamps/customers/${c.id}/redeem`, {})).status, 200);
  const spent = await o.post(`/api/user/stamps/events/${first.id}/reverse`, {}); assert.equal(spent.status, 422); assert.match(spent.body.message, /spent on a reward/);
  const red = await M.StampEvent.findOne({ where: { customer_id: c.id, type: 'redeem' } });
  const back = await o.post(`/api/user/stamps/events/${red.id}/reverse`, {}); assert.equal(back.status, 200); assert.equal(back.body.data.rewards_redeemed, 0);
  const undo = await o.post(`/api/user/stamps/events/${first.id}/reverse`, {}); assert.equal(undo.status, 200); assert.equal(undo.body.data.stamps, 6);
});

test('customer history shows visits and who stamped; a repeated stamp is refused and logged', async () => {
  const c = await M.StampCustomer.findOne({ where: { token: cust } });
  const h = await o.get(`/api/user/stamps/customers/${c.id}/history`); assert.equal(h.status, 200);
  assert.ok(h.body.events.length >= 6); assert.ok(h.body.events.some((e) => e.reversed)); assert.ok(h.body.visits >= 1);
  await o.put('/api/user/stamps', { name: 'Cafe Aroma', reward: 'Free coffee', stamps_required: 8, max_per_visit: 2, cooldown_minutes: 30 });
  await c.update({ last_stamp_at: null });
  const sales = await login('1111');
  assert.equal((await anon.post(`/stamps/${slug}/staff/stamp`, { customer_id: c.id, qty: 1 }, sales)).status, 200);
  const again = await anon.post(`/stamps/${slug}/staff/stamp`, { customer_id: c.id, qty: 1 }, sales); assert.equal(again.status, 422);
  const blocked = await M.StampEvent.findOne({ where: { customer_id: c.id, type: 'blocked' } }); assert.equal(blocked.staff_name, 'Bilal');
});

test('analytics add up, per branch and per staff member', async () => {
  const a = await o.get('/api/user/stamps/analytics?days=30'); assert.equal(a.status, 200);
  assert.equal(a.body.customers, 1); assert.equal(a.body.stamps_total, 7); assert.equal(a.body.refused, 1); assert.ok(a.body.undone >= 3);
  assert.ok(a.body.by_staff.some((x) => x.name === 'Bilal')); assert.ok(a.body.by_branch.some((x) => x.name === 'Gulberg'));
  assert.equal(a.body.series.length, 30);
  assert.equal((await o.get('/api/user/stamps/analytics?days=999')).body.days, 30);
});

test('removing or pausing a staff account ends its counter session', async () => {
  const sales = await login('1111');
  const list = (await o.get('/api/user/stamps/staff')).body.data; const bilal = list.find((x) => x.name === 'Bilal');
  assert.equal((await anon.post(`/stamps/${slug}/staff/lookup`, { phone: '4567' }, sales)).status, 200);
  await o.put(`/api/user/stamps/staff/${bilal.id}`, { active: false });
  assert.equal((await anon.post(`/stamps/${slug}/staff/lookup`, { phone: '4567' }, sales)).status, 401);
  assert.equal((await anon.post(`/stamps/${slug}/staff/login`, { pin: '1111' })).status, 401);
  assert.equal((await o.del(`/api/user/stamps/staff/${bilal.id}`)).status, 200);
});

test('the inline scripts on the customer and counter pages are valid JavaScript, in both identification modes', async () => {
  const vm = require('node:vm');
  const check = async (path) => {
    const html = String((await anon.get(path)).text ?? ''); const scripts = [...html.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/g)].map((m) => m[1]).filter((x) => x.trim());
    assert.ok(scripts.length, `no script on ${path}`); scripts.forEach((code) => new vm.Script(code));
  };
  await check(`/stamps/${slug}/staff`); await check(`/stamps/${slug}`);
  await o.put('/api/user/stamps', { name: 'Cafe Aroma', reward: 'Free coffee', stamps_required: 8, max_per_visit: 2, cooldown_minutes: 0, id_mode: 'cnic' }).catch(() => {});
  const prog = await M.StampProgram.findOne({ where: { slug } }); await M.StampCustomer.destroy({ where: { program_id: prog.id } });
  await o.put('/api/user/stamps', { name: 'Cafe Aroma', reward: 'Free coffee', stamps_required: 8, max_per_visit: 2, cooldown_minutes: 0, id_mode: 'cnic' });
  await check(`/stamps/${slug}/staff`); await check(`/stamps/${slug}`);
});

/* ------------------------------------------------------------ customer info, feedback, birthday, messages */
test('customer card shows contact info and offers; the customer saves a birthday; feedback is anonymous', async () => {
  const prog = await M.StampProgram.findOne({ where: { slug } }); await M.StampCustomer.destroy({ where: { program_id: prog.id } });
  const bad = await o.put('/api/user/stamps', { name: 'Cafe Aroma', reward: 'Free coffee', stamps_required: 3, max_per_visit: 2, cooldown_minutes: 0, id_mode: 'phone', whatsapp: 'abc', birthday_bonus: 9 });
  assert.equal(bad.status, 422); assert.ok(bad.body.errors.whatsapp); assert.ok(bad.body.errors.birthday_bonus);
  const ok = await o.put('/api/user/stamps', { name: 'Cafe Aroma', reward: 'Free coffee', stamps_required: 3, max_per_visit: 2, cooldown_minutes: 0, id_mode: 'phone',
    offers: 'Two for one on Tuesdays', hours: '9am to 11pm', address: '12 Main Boulevard', contact_phone: '0300 1112223', whatsapp: '+92 300 1112223', birthday_bonus: 2, notify_reward: true, winback_days: 14, winback_text: 'Come back for a free biscuit' });
  assert.equal(ok.status, 200); assert.equal(ok.body.program.birthday_bonus, 2); assert.equal(ok.body.program.winback_days, 14);
  const j = await anon.post(`/stamps/${slug}/join`, { name: 'Nida', phone: '0345 5556667' }); cust = j.body.token;
  const html = String((await anon.get(`/stamps/${slug}/c/${cust}`)).text ?? ''); assert.match(html, /Two for one on Tuesdays/); assert.match(html, /wa\.me\/923001112223/); assert.match(html, /Tell us how we did/);
  assert.equal((await anon.post(`/stamps/${slug}/c/${cust}/profile`, { birthday: '02-31' })).status, 422);
  const today = require('dayjs')().format('MM-DD');
  const saved = await anon.post(`/stamps/${slug}/c/${cust}/profile`, { birthday: `2001-${today}`, consent: true }); assert.equal(saved.status, 200); assert.equal(saved.body.card.birthday, today); assert.equal(saved.body.card.consent, true);
  assert.equal((await anon.post(`/stamps/${slug}/c/nothere/profile`, {})).status, 404);
  assert.equal((await anon.post(`/stamps/${slug}/c/${cust}/feedback`, { rating: 9 })).status, 422);
  assert.equal((await anon.post(`/stamps/${slug}/c/${cust}/feedback`, { rating: 4, message: 'Lovely staff' })).status, 200);
  const fb = await o.get('/api/user/stamps/feedback'); assert.equal(fb.body.total, 1); assert.equal(fb.body.average, 4); assert.equal(fb.body.data[0].message, 'Lovely staff'); assert.equal(fb.body.data[0].customer_id, undefined);
});

test('birthday bonus is given once a year, on the first stamp of the birthday', async () => {
  const c = await M.StampCustomer.findOne({ where: { token: cust } });
  const mgr = await anon.post(`/stamps/${slug}/staff/login`, { pin: '4821' }); const h = { 'X-Stamp-Token': mgr.body.token };
  const s1 = await anon.post(`/stamps/${slug}/staff/stamp`, { customer_id: c.id, qty: 1 }, h); assert.equal(s1.status, 200); assert.equal(s1.body.customer.rewards_ready, 1); // 1 + 2 bonus = a full card of 3
  const bonus = await M.StampEvent.findOne({ where: { customer_id: c.id, type: 'bonus' } }); assert.equal(bonus.qty, 2);
  await c.reload(); assert.equal(c.birthday_year, new Date().getFullYear());
  await anon.post(`/stamps/${slug}/staff/redeem`, { customer_id: c.id }, h);
  const s2 = await anon.post(`/stamps/${slug}/staff/stamp`, { customer_id: c.id, qty: 1 }, h); assert.equal(s2.body.customer.stamps, 1); // no second bonus
  assert.equal(await M.StampEvent.count({ where: { customer_id: c.id, type: 'bonus' } }), 1);
});

test('messages: reward-ready is sent when switched on; win-back and birthday go only to customers who agreed, once', async () => {
  const messaging = require('../src/services/messaging'); const sent = []; const real = messaging.deliver;
  messaging.deliver = async (channel, to, text, meta) => { sent.push({ channel, to, text, event: meta.event }); return 'sent'; };
  try {
    const c = await M.StampCustomer.findOne({ where: { token: cust } });
    await c.update({ stamps: 0, last_stamp_at: null, birthday_year: null }); await c.reload();
    const notify = require('../src/services/stampnotify'); const prog = await M.StampProgram.findOne({ where: { slug } });
    assert.equal(await notify.rewardReady(prog, c), 'sent'); assert.equal(sent[0].event, 'stamp_reward'); assert.match(sent[0].text, /Free coffee/);
    await prog.update({ notify_reward: false }); assert.equal(await notify.rewardReady(prog, c), 'off'); await prog.update({ notify_reward: true });
    // win-back: not before the days have passed, not without consent, only once per period
    sent.length = 0; await c.update({ last_stamp_at: new Date(Date.now() - 20 * 86400000), consent: false, greeted_year: new Date().getFullYear() });
    let r = await notify.sweep(); assert.equal(r.winback, 0);
    await c.update({ consent: true }); r = await notify.sweep(); assert.equal(r.winback, 1); assert.match(sent[0].text, /free biscuit/);
    r = await notify.sweep(); assert.equal(r.winback, 0);
    // birthday greeting: today's birthday, once a year
    sent.length = 0; await c.update({ greeted_year: null, last_stamp_at: new Date() }); r = await notify.sweep(); assert.equal(r.birthday, 1); assert.match(sent[0].text, /Happy birthday Nida/);
    r = await notify.sweep(); assert.equal(r.birthday, 0);
  } finally { messaging.deliver = real; }
});

test('the customer card page script stays valid JavaScript', async () => {
  const vm = require('node:vm');
  const html = String((await anon.get(`/stamps/${slug}/c/${cust}`)).text ?? '');
  [...html.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/g)].map((m) => m[1]).filter((x) => x.trim()).forEach((code) => new vm.Script(code));
});
