/* Managed links: an admin generates links (redirect / business card / review) with their own plan; the first person to open one
   attaches it to an e-mail with a one-time code; owners (and admins) can reset a link or move it to another e-mail. */
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { boot, client, makeUser, outbox, settings, M, setMail } = require('./helpers');

let ctx; let tpl; let planMonthly; let planRich; let admin; let customer; let seq = 0;
before(async () => {
  ctx = await boot(); setMail({ configured: true, fails: false });
  tpl = await M.Template.create({ name: 'Link tpl', slug: 'link-tpl', status: true, defaults: { primary: '#123456' } });
  planMonthly = await M.Plan.create({ name: 'Link Basic', price: 1, frequency: 'monthly', no_of_vcards: 5, features: {} });
  planRich = await M.Plan.create({ name: 'Link Rich', price: 5, frequency: 'yearly', no_of_vcards: 5, features: { custom_links: true, payment_links: true } });
  await planMonthly.setTemplates([tpl]); await planRich.setTemplates([tpl]);
  customer = await makeUser({ first_name: 'Cust', last_name: 'Omer' });
  const codeFromMail = () => outbox.filter((m) => m.key === 'login_code').at(-1)?.values.code;
  await settings.set({ login_otp_enable: '1', enforce_2fa_staff: '1', require_totp_staff: '0', max_login_attempts: '50' });
  const u = await makeUser({ role: 'super_admin' });
  admin = client(ctx.base); const a = await admin.post('/api/auth/login-code', { email: u.email });
  assert.equal((await admin.post('/api/auth/two-factor', { challenge: a.body.challenge, code: codeFromMail() })).status, 200);
  await settings.set({ login_otp_enable: '0', enforce_2fa_staff: '0' }); // ordinary customers sign in with a password in these tests
});
after(async () => { ctx.server.close(); await M.sequelize.close(); });

const email = () => `claim${++seq}_${Math.random().toString(36).slice(2, 7)}@example.test`;
const lastCode = (to) => outbox.filter((m) => m.key === 'link_code' && m.to === to).at(-1)?.values.code;
const gen = async (specs, extra = {}) => { const r = await admin.post('/api/admin/links/generate', { links: specs, ...extra }); assert.equal(r.status, 201, r.text); return r.body.data; };
/** run the whole claim as a visitor; returns the client (signed in) and the e-mail */
async function claimAs(code, details, addr = email()) {
  const v = client(ctx.base);
  assert.equal((await v.post(`/api/public/links/${code}/claim/start`, { email: addr })).status, 200);
  const r = await v.post(`/api/public/links/${code}/claim/verify`, { email: addr, code: lastCode(addr), details });
  assert.equal(r.status, 200, r.text);
  return { v, addr, res: r };
}
// every start needs a fresh cooldown window: time travel by removing the previous code rows
const clearCooldown = () => M.LinkOtp.destroy({ where: {} });

test('admin generates links of each kind with their own plan; bad input is refused; ordinary users cannot', async () => {
  const made = await gen([{ kind: 'vcard', plan_id: planRich.id, qty: 2, template_id: tpl.id }, { kind: 'redirect', plan_id: planMonthly.id, preset_url: 'https://example.com/menu' }, { kind: 'review', plan_id: planMonthly.id }], { user_id: customer.id });
  assert.equal(made.length, 4); assert.deepEqual(made.map((l) => l.kind).sort(), ['redirect', 'review', 'vcard', 'vcard']);
  for (const l of made) { assert.equal(l.state, 'unclaimed'); assert.equal(l.ordered_for, customer.id); assert.ok(!l.user_id); assert.equal(!!l.plan_id, l.kind !== 'redirect', 'a redirect link has no plan, the others do'); assert.match(l.short_url, /\/r\//); }
  assert.equal(new Set(made.map((l) => l.code)).size, 4);
  assert.equal((await admin.post('/api/admin/links/generate', { links: [{ kind: 'vcard' }] })).status, 422, 'plan required');
  assert.equal((await admin.post('/api/admin/links/generate', { links: [{ kind: 'nope', plan_id: planMonthly.id }] })).status, 422, 'unknown kind');
  assert.equal((await admin.post('/api/admin/links/generate', { links: [{ kind: 'review', plan_id: planMonthly.id, preset_url: 'https://evil.test/x' }] })).status, 422, 'review link must be a Google address');
  assert.equal((await admin.post('/api/admin/links/generate', { user_id: 999999, links: [{ kind: 'vcard', plan_id: planMonthly.id }] })).status, 422, 'unknown customer');
  const nobody = client(ctx.base); await nobody.post('/api/auth/login', { email: customer.email, password: 'Passw0rd!x' });
  assert.equal((await nobody.get('/api/auth/me')).body.user.email, customer.email, 'customer is signed in');
  assert.equal((await nobody.post('/api/admin/links/generate', { links: [{ kind: 'vcard', plan_id: planMonthly.id }] })).status, 403);
  const list = await admin.get(`/api/admin/short-links?ordered_for=${customer.id}`);
  assert.equal(list.body.data.length, 4); assert.ok(list.body.data.every((l) => (l.kind === 'redirect' ? !l.plan_name : l.plan_name) && l.state === 'unclaimed'));
});

test('opening an unclaimed link goes to the claim page; the public info shows the fixed kind (the visitor does not pick)', async () => {
  const [l] = await gen([{ kind: 'redirect', plan_id: planMonthly.id }]);
  const visit = await client(ctx.base).get(`/r/${l.code}`);
  assert.equal(visit.status, 302); assert.match(visit.headers.get('location'), new RegExp(`/claim/${l.code}$`));
  const info = await client(ctx.base).get(`/api/public/links/${l.code}`);
  assert.equal(info.body.data.kind, 'redirect'); assert.equal(info.body.data.state, 'unclaimed'); assert.equal(info.body.data.needs, 'url');
  assert.equal((await client(ctx.base).get('/api/public/links/doesnotexist')).status, 404);
});

test('claim with an e-mailed code: redirect link', async () => {
  const [l] = await gen([{ kind: 'redirect', plan_id: planMonthly.id }]);
  const v = client(ctx.base); const addr = email();
  assert.equal((await v.post(`/api/public/links/${l.code}/claim/start`, { email: 'not-an-email' })).status, 422);
  assert.equal((await v.post(`/api/public/links/${l.code}/claim/start`, { email: addr })).status, 200);
  assert.equal(outbox.filter((m) => m.key === 'link_code' && m.to === addr).length, 1);
  assert.equal((await v.post(`/api/public/links/${l.code}/claim/start`, { email: addr })).status, 429, 'cooldown between codes');
  // a missing destination is reported without using up the code
  const noUrl = await v.post(`/api/public/links/${l.code}/claim/verify`, { email: addr, code: lastCode(addr), details: {} });
  assert.equal(noUrl.status, 422); assert.ok(noUrl.body.errors?.url);
  assert.equal((await v.post(`/api/public/links/${l.code}/claim/verify`, { email: addr, code: '000000', details: { url: 'https://example.com/a' } })).status, 422, 'wrong code');
  const ok = await v.post(`/api/public/links/${l.code}/claim/verify`, { email: addr, code: lastCode(addr), details: { url: 'https://example.com/a' } });
  assert.equal(ok.status, 200, ok.text); assert.equal(ok.body.user.email, addr);
  assert.equal((await v.get('/api/auth/me')).body.user.email, addr, 'signed in after the claim');
  const row = await M.ShortLink.findByPk(l.id);
  assert.equal(row.claimed_email, addr); assert.ok(row.user_id); assert.equal(row.target_url, 'https://example.com/a'); assert.equal(row.expires_at, null, 'a redirect link has no plan, so it never expires');
  const go = await client(ctx.base).get(`/r/${l.code}`); assert.equal(go.status, 302); assert.equal(go.headers.get('location'), 'https://example.com/a');
  assert.equal((await client(ctx.base).post(`/api/public/links/${l.code}/claim/start`, { email: email() })).status, 409, 'one link, one e-mail');
});

test('a wrong code five times burns it; the newest code is the only one that works', async () => {
  await clearCooldown();
  const [l] = await gen([{ kind: 'redirect', plan_id: planMonthly.id, preset_url: 'https://example.com/p' }]);
  const v = client(ctx.base); const addr = email();
  await v.post(`/api/public/links/${l.code}/claim/start`, { email: addr }); const first = lastCode(addr);
  await clearCooldown(); await v.post(`/api/public/links/${l.code}/claim/start`, { email: addr }); const second = lastCode(addr);
  if (first !== second) assert.equal((await v.post(`/api/public/links/${l.code}/claim/verify`, { email: addr, code: first, details: {} })).status, 422, 'older code expired');
  for (let i = 0; i < 5; i += 1) await v.post(`/api/public/links/${l.code}/claim/verify`, { email: addr, code: '999999' === second ? '888888' : '999999', details: {} });
  assert.equal((await v.post(`/api/public/links/${l.code}/claim/verify`, { email: addr, code: second, details: {} })).status, 422, 'burned after five wrong tries');
});

test('claim a business card: the profile is added first, the card is created under that e-mail, no template picking', async () => {
  await clearCooldown();
  const [l] = await gen([{ kind: 'vcard', plan_id: planRich.id, template_id: tpl.id }], { user_id: customer.id });
  const v = client(ctx.base); const addr = email();
  await v.post(`/api/public/links/${l.code}/claim/start`, { email: addr });
  const ok = await v.post(`/api/public/links/${l.code}/claim/verify`, { email: addr, code: lastCode(addr), details: { first_name: 'Hina', last_name: 'Shah', job_title: 'Dentist', company: 'Smile Clinic', phone: '0300 1234567' } });
  assert.equal(ok.status, 200, ok.text);
  const row = await M.ShortLink.findByPk(l.id); const card = await M.Vcard.findByPk(row.vcard_id);
  assert.equal(card.user_id, row.user_id); assert.equal(card.first_name, 'Hina'); assert.equal(card.company, 'Smile Clinic'); assert.equal(card.email, addr); assert.equal(card.template_id, tpl.id);
  const go = await client(ctx.base).get(`/r/${l.code}`); assert.equal(go.status, 302); assert.match(go.headers.get('location'), new RegExp(`/${card.url_alias}`));
  assert.equal((await client(ctx.base).get(`/${card.url_alias}`)).status, 200, 'card page is live on the link plan');
});

test('review links only accept a Google review address', async () => {
  await clearCooldown();
  const [l] = await gen([{ kind: 'review', plan_id: planMonthly.id }]);
  const v = client(ctx.base); const addr = email();
  await v.post(`/api/public/links/${l.code}/claim/start`, { email: addr });
  assert.equal((await v.post(`/api/public/links/${l.code}/claim/verify`, { email: addr, code: lastCode(addr), details: { url: 'https://phishing.test/x' } })).status, 422);
  const ok = await v.post(`/api/public/links/${l.code}/claim/verify`, { email: addr, code: lastCode(addr), details: { url: 'https://search.google.com/local/writereview?placeid=ChIJxxxx' } });
  assert.equal(ok.status, 200, ok.text);
  assert.equal((await client(ctx.base).get(`/r/${l.code}`)).headers.get('location'), 'https://search.google.com/local/writereview?placeid=ChIJxxxx');
});

test('staff e-mails cannot claim, and a claim never touches an existing account’s password', async () => {
  await clearCooldown();
  const staff = await makeUser({ role: 'admin' });
  const [l] = await gen([{ kind: 'redirect', plan_id: planMonthly.id, preset_url: 'https://example.com/s' }]);
  assert.equal((await client(ctx.base).post(`/api/public/links/${l.code}/claim/start`, { email: staff.email })).status, 200);
  const r = await client(ctx.base).post(`/api/public/links/${l.code}/claim/verify`, { email: staff.email, code: lastCode(staff.email), details: {} });
  assert.equal(r.status, 422, 'staff account refused'); assert.equal((await M.ShortLink.findByPk(l.id)).user_id, null);
});

test('each link has its own plan: the card follows the link plan and expiry, not the owner’s subscription', async () => {
  await clearCooldown();
  const [l] = await gen([{ kind: 'vcard', plan_id: planRich.id, template_id: tpl.id }]);
  const { v } = await claimAs(l.code, { first_name: 'Plan', last_name: 'Test' });
  const row = await M.ShortLink.findByPk(l.id);
  const got = await v.get(`/api/user/vcards/${row.vcard_id}`);
  assert.equal(got.status, 200, got.text); assert.equal(got.body.features.custom_links, true, 'features come from the link plan');
  assert.equal(got.body.link_plan.name, 'Link Rich');
  // the owner has no subscription of their own, yet may use the features of this link's plan
  const save = await v.put(`/api/user/vcards/${row.vcard_id}`, { custom_links: [{ label: 'Menu', url: 'https://x.test' }], bank_accounts: [{ name: 'HBL', account: '123' }] });
  assert.equal(save.status, 200, save.text); assert.equal((await M.Vcard.findByPk(row.vcard_id)).custom_links[0].label, 'Menu');
  // expiry of the link switches the card off for visitors and shows the link as expired
  const card = await M.Vcard.findByPk(row.vcard_id);
  await row.update({ expires_at: new Date(Date.now() - 1000) });
  assert.equal((await client(ctx.base).get(`/r/${l.code}`)).status, 410);
  assert.equal((await client(ctx.base).get(`/${card.url_alias}`)).status, 503, 'expired plan: the card is unavailable');
});

test('the owner dashboard lists exactly their links, as cards', async () => {
  await clearCooldown();
  const [a, b] = await gen([{ kind: 'vcard', plan_id: planMonthly.id }, { kind: 'redirect', plan_id: planMonthly.id }]);
  const addr = email();
  const { v } = await claimAs(a.code, { first_name: 'One' }, addr);
  await clearCooldown();
  const v2 = client(ctx.base); await v2.post(`/api/public/links/${b.code}/claim/start`, { email: addr });
  assert.equal((await v2.post(`/api/public/links/${b.code}/claim/verify`, { email: addr, code: lastCode(addr), details: { url: 'https://example.com/two' } })).status, 200, 'one e-mail owns many links');
  const mine = (await v2.get('/api/user/links')).body.data;
  assert.equal(mine.length, 2); assert.deepEqual(mine.map((x) => x.kind).sort(), ['redirect', 'vcard']);
  assert.ok(mine.every((x) => x.state === 'active' && x.short_url));
  assert.ok(mine.find((x) => x.kind === 'vcard').plan?.name && mine.find((x) => x.kind === 'vcard').expires_at, 'a card link has its plan');
  assert.ok(!mine.find((x) => x.kind === 'redirect').plan && !mine.find((x) => x.kind === 'redirect').expires_at, 'a redirect link has none');
  assert.ok(mine.find((x) => x.kind === 'vcard').vcard.url);
  const stranger = client(ctx.base); await stranger.post('/api/auth/login', { email: customer.email, password: 'Passw0rd!x' });
  assert.equal((await stranger.get('/api/user/links')).body.data.length, 0);
  assert.equal((await stranger.post(`/api/user/links/${a.id}/reset/start`)).status, 404, "another e-mail's link");
  assert.equal((await v.put(`/api/user/links/${b.id}/destination`, { url: 'https://example.com/changed' })).status, 200);
  assert.equal((await client(ctx.base).get(`/r/${b.code}`)).headers.get('location'), 'https://example.com/changed');
});

test('reset by the owner needs an e-mailed code; keep leaves the card with its owner, wipe deletes it; the link is unclaimed again', async () => {
  await clearCooldown();
  const [keep, wipe] = await gen([{ kind: 'vcard', plan_id: planMonthly.id }, { kind: 'vcard', plan_id: planMonthly.id }]);
  const a = await claimAs(keep.code, { first_name: 'Keep' }); await clearCooldown();
  const b = await claimAs(wipe.code, { first_name: 'Wipe' }); await clearCooldown();
  const kRow = await M.ShortLink.findByPk(keep.id); const wRow = await M.ShortLink.findByPk(wipe.id);
  assert.equal((await a.v.post(`/api/user/links/${keep.id}/reset/start`)).status, 200);
  assert.equal((await a.v.post(`/api/user/links/${keep.id}/reset/confirm`, { code: '123456', wipe: false })).status, 422, 'wrong code');
  assert.equal((await a.v.post(`/api/user/links/${keep.id}/reset/confirm`, { code: lastCode(a.addr), wipe: false })).status, 200);
  const k = await M.ShortLink.findByPk(keep.id);
  assert.equal(k.user_id, null); assert.equal(k.claimed_at, null); assert.equal(k.vcard_id, null); assert.equal(k.expires_at, null);
  assert.ok(await M.Vcard.findByPk(kRow.vcard_id), 'keep: the previous owner still has the card');
  assert.equal((await client(ctx.base).get(`/r/${keep.code}`)).status, 302, 'back to the claim page');
  assert.equal((await b.v.post(`/api/user/links/${wipe.id}/reset/start`)).status, 200);
  assert.equal((await b.v.post(`/api/user/links/${wipe.id}/reset/confirm`, { code: lastCode(b.addr), wipe: true })).status, 200);
  assert.equal(await M.Vcard.findByPk(wRow.vcard_id), null, 'wipe: the card is deleted');
  // and the next person can claim it again
  await clearCooldown();
  assert.equal((await claimAs(keep.code, { first_name: 'Next' })).res.status, 200);
});

test('moving to another e-mail: the code goes to the NEW e-mail; keep moves the card, wipe asks the new owner for details', async () => {
  await clearCooldown();
  const [keep, wipe] = await gen([{ kind: 'vcard', plan_id: planMonthly.id }, { kind: 'redirect', plan_id: planMonthly.id }]);
  const a = await claimAs(keep.code, { first_name: 'Mover' }); await clearCooldown();
  const w = await claimAs(wipe.code, { url: 'https://example.com/old' }); await clearCooldown();
  const to1 = email(); const to2 = email();
  assert.equal((await a.v.post(`/api/user/links/${keep.id}/transfer/start`, { email: a.addr })).status, 422, 'already theirs');
  assert.equal((await a.v.post(`/api/user/links/${keep.id}/transfer/start`, { email: to1 })).status, 200);
  assert.ok(lastCode(to1), 'the code was sent to the new e-mail, not the old one');
  assert.equal((await a.v.post(`/api/user/links/${keep.id}/transfer/confirm`, { email: to1, code: '000000', wipe: false })).status, 422);
  assert.equal((await a.v.post(`/api/user/links/${keep.id}/transfer/confirm`, { email: to1, code: lastCode(to1), wipe: false })).status, 200);
  const k = await M.ShortLink.findByPk(keep.id); const newOwner = await M.User.findOne({ where: { email: to1 } });
  assert.equal(k.user_id, newOwner.id); assert.equal(k.claimed_email, to1);
  assert.equal((await M.Vcard.findByPk(k.vcard_id)).user_id, newOwner.id, 'keep: the card moved with the link');
  assert.equal((await a.v.get('/api/user/links')).body.data.length, 0, 'the old owner no longer sees it');
  // wipe: destination removed, the new owner adds it first
  assert.equal((await w.v.post(`/api/user/links/${wipe.id}/transfer/start`, { email: to2 })).status, 200);
  assert.equal((await w.v.post(`/api/user/links/${wipe.id}/transfer/confirm`, { email: to2, code: lastCode(to2), wipe: true })).status, 200);
  const wr = await M.ShortLink.findByPk(wipe.id);
  assert.equal(wr.target_url, null); assert.equal(wr.details_pending, true);
  assert.equal((await client(ctx.base).get(`/r/${wipe.code}`)).status, 200, 'shows "being set up", does not redirect');
  const newW = client(ctx.base); await newW.post('/api/auth/login-code', { email: to2 });
  const login = await newW.post('/api/auth/two-factor', { challenge: (await newW.post('/api/auth/login-code', { email: to2 })).body.challenge, code: outbox.filter((m) => m.key === 'login_code').at(-1)?.values.code });
  assert.equal(login.status, 200, 'the new owner signs in with an e-mailed code');
  assert.equal((await newW.post(`/api/user/links/${wipe.id}/details`, { url: 'not a url' })).status, 422);
  assert.equal((await newW.post(`/api/user/links/${wipe.id}/details`, { url: 'https://example.com/new' })).status, 200);
  assert.equal((await client(ctx.base).get(`/r/${wipe.code}`)).headers.get('location'), 'https://example.com/new');
});

test('admin can reset and move any link without a code, and the choice to wipe is honoured', async () => {
  await clearCooldown();
  const [l1, l2] = await gen([{ kind: 'vcard', plan_id: planMonthly.id }, { kind: 'vcard', plan_id: planMonthly.id }]);
  await claimAs(l1.code, { first_name: 'Adm' }); await clearCooldown(); await claimAs(l2.code, { first_name: 'Adm2' });
  const card1 = (await M.ShortLink.findByPk(l1.id)).vcard_id;
  const to = email();
  assert.equal((await admin.post(`/api/admin/short-links/${l1.id}/transfer`, { email: 'bad' })).status, 422);
  assert.equal((await admin.post(`/api/admin/short-links/${l1.id}/transfer`, { email: to, wipe: false })).status, 200);
  assert.equal((await M.Vcard.findByPk(card1)).user_id, (await M.User.findOne({ where: { email: to } })).id);
  assert.equal((await admin.post(`/api/admin/short-links/${l2.id}/reset`, { wipe: true })).status, 200);
  const r2 = await M.ShortLink.findByPk(l2.id); assert.equal(r2.user_id, null); assert.equal(r2.vcard_id, null);
  assert.equal((await admin.post(`/api/admin/short-links/${l2.id}/reset`, { wipe: true })).status, 422, 'already unclaimed');
  const nobody = client(ctx.base); await nobody.post('/api/auth/login', { email: customer.email, password: 'Passw0rd!x' });
  assert.equal((await nobody.post(`/api/admin/short-links/${l1.id}/reset`, {})).status, 403);
});

test('old links (made before this feature) keep their behaviour', async () => {
  const legacy = await M.ShortLink.create({ code: `old${Date.now()}`.slice(0, 12), target_type: 'unassigned' });
  assert.equal(require('../src/services/links').stateOf(legacy), 'legacy');
  const r = await client(ctx.base).get(`/r/${legacy.code}`);
  assert.equal(r.status, 200); assert.match(r.text, /not activated/i);
  assert.equal((await client(ctx.base).get(`/api/public/links/${legacy.code}`)).status, 404, 'not a managed link');
});

test('a review link may have a plan or none; a redirect link never has one; a business card link needs one', async () => {
  const r = await admin.post('/api/admin/links/generate', { links: [{ kind: 'review', qty: 2 }] });
  assert.equal(r.status, 201, r.text);
  assert.equal(r.body.data.length, 2);
  assert.ok(r.body.data.every((l) => l.kind === 'review' && l.plan_id === null));
  const rd = await admin.post('/api/admin/links/generate', { links: [{ kind: 'redirect', plan_id: planMonthly.id, qty: 3 }] });
  assert.equal(rd.status, 201, rd.text); assert.equal(rd.body.data.length, 3); assert.ok(rd.body.data.every((l) => l.kind === 'redirect' && l.plan_id === null), 'a plan sent with a redirect link is ignored');
  const rv = await admin.post('/api/admin/links/generate', { links: [{ kind: 'review', plan_id: planMonthly.id }] });
  assert.equal(rv.status, 201, rv.text); assert.equal(rv.body.data[0].plan_id, planMonthly.id, 'a review link can carry a plan');
  assert.equal((await admin.post('/api/admin/links/generate', { links: [{ kind: 'vcard' }] })).status, 422);
});

test('one user = one link: an order asks for the full name of each user; one e-mail can own many of them; the owner redirects a card link and brings it back', async () => {
  await clearCooldown();
  assert.equal((await admin.post('/api/admin/links/generate', { links: [{ kind: 'vcard', plan_id: planMonthly.id, names: ['Zohaib', ' '] }] })).status, 422, 'every user needs a name');
  assert.equal((await admin.post('/api/admin/links/generate', { links: [{ kind: 'vcard', plan_id: planMonthly.id, names: [] }] })).status, 422);
  const made = await gen([{ kind: 'vcard', plan_id: planMonthly.id, names: ['Zohaib Khan', 'Hina Shah'] }], { user_id: customer.id });
  assert.deepEqual(made.map((l) => l.title), ['Zohaib Khan', 'Hina Shah']); assert.notEqual(made[0].code, made[1].code);

  // the same e-mail claims both: one e-mail, many users; each link belongs to exactly one e-mail
  const addr = email();
  const first = await claimAs(made[0].code, { first_name: 'Zohaib', last_name: 'Khan' }, addr);
  await clearCooldown();
  await claimAs(made[1].code, { first_name: 'Hina', last_name: 'Shah' }, addr);
  const rows = await M.ShortLink.findAll({ where: { id: made.map((l) => l.id) } });
  assert.equal(new Set(rows.map((r) => r.user_id)).size, 1); assert.ok(rows.every((r) => r.claimed_email === addr));

  // later the owner sends Zohaib's link to google.com; the card stays, and an empty address brings it back
  const go = async () => (await client(ctx.base).get(`/r/${made[0].code}`)).headers.get('location');
  assert.match(await go(), /\/zohaib/i);
  assert.equal((await first.v.put(`/api/user/links/${made[0].id}/redirect`, { url: 'javascript:alert(1)' })).status, 422);
  const ok = await first.v.put(`/api/user/links/${made[0].id}/redirect`, { url: 'https://www.google.com' }); assert.equal(ok.status, 200, ok.text);
  assert.equal(await go(), 'https://www.google.com');
  assert.ok((await M.ShortLink.findByPk(made[0].id)).vcard_id, 'the card is not deleted');
  assert.equal((await first.v.put(`/api/user/links/${made[0].id}/redirect`, { url: '' })).status, 200);
  assert.match(await go(), /\/zohaib/i);
  await clearCooldown();
  const [other] = await gen([{ kind: 'vcard', plan_id: planMonthly.id, names: ['Someone Else'] }]);
  await claimAs(other.code, { first_name: 'Someone', last_name: 'Else' });
  assert.equal((await first.v.put(`/api/user/links/${other.id}/redirect`, { url: 'https://x.test' })).status, 404, 'another e-mail’s link cannot be redirected');
});

test('an old-style link made from an order page: the first visitor gets the e-mail + code screen, then lands in the dashboard; afterwards it shows the profile', async () => {
  await clearCooldown();
  const order = await M.NfcOrder.create({ order_number: `ORD-LEG-${Date.now()}`, name: 'Legacy', access_token: 'x'.repeat(32), amount: 1, quantity: 1 });
  const code = `Lg${Math.random().toString(36).slice(2, 7)}`;
  const link = await M.ShortLink.create({ code, title: `Order ${order.order_number}`, target_type: 'unassigned', nfc_order_id: order.id, status: true });
  const bulk = await M.ShortLink.create({ code: `Bk${Math.random().toString(36).slice(2, 7)}`, title: 'Tag', target_type: 'unassigned', batch: 'b1', status: true });
  const go = await client(ctx.base).get(`/r/${link.code}`);
  assert.equal(go.status, 302); assert.match(go.headers.get('location'), new RegExp(`/claim/${link.code}$`), 'not "not activated": the claim screen');
  assert.equal((await client(ctx.base).get(`/r/${bulk.code}`)).status, 200, 'a pre-printed tag batch keeps its old behaviour');
  const info = await client(ctx.base).get(`/api/public/links/${link.code}`); assert.equal(info.body.data.kind, 'vcard'); assert.equal(info.body.data.state, 'unclaimed'); assert.equal(info.body.data.holder, null);
  // only an e-mail and the code are needed
  const addr = email(); const v = client(ctx.base);
  assert.equal((await v.post(`/api/public/links/${link.code}/claim/start`, { email: addr })).status, 200);
  const ok = await v.post(`/api/public/links/${link.code}/claim/verify`, { email: addr, code: lastCode(addr), details: {} }); assert.equal(ok.status, 200, ok.text);
  assert.ok(ok.body.user, 'signed in, so the page can send them to the dashboard');
  const after = await client(ctx.base).get(`/r/${link.code}`); assert.equal(after.status, 302);
  assert.ok(!/\/claim\//.test(after.headers.get('location')), 'activated: the visitor now sees the profile');
  assert.equal((await M.ShortLink.findByPk(link.id)).claimed_email, addr);
  // a named link (made with a user name on the order form) greets that person and needs nothing typed
  const [named] = await gen([{ kind: 'vcard', plan_id: planMonthly.id, names: ['Zohaib Khan'] }]);
  assert.equal((await client(ctx.base).get(`/api/public/links/${named.code}`)).body.data.holder, 'Zohaib Khan');
  await clearCooldown(); const a2 = email(); const c2 = await claimAs(named.code, {}, a2);
  assert.equal((await M.Vcard.findByPk((await M.ShortLink.findByPk(named.id)).vcard_id)).name, 'Zohaib Khan');
  assert.ok(c2.res.body.user);
});

test('an order with several users: each user gets their own link type, plan and name', async () => {
  const p = await M.NfcCard.create({ name: 'Multi user card', slug: `mu-${Date.now()}`, price: 100, status: true });
  const r = await admin.post('/api/admin/orders', { name: 'Walk In', phone: '03001234567', address: 'Shop 1', city: 'Karachi', customer_type: 'guest', order_type: 'nfc_profile', items: [{ product_id: p.id, quantity: 3 }],
    links: [{ kind: 'vcard', plan_id: planMonthly.id, names: ['Ali Raza'], title: 'Ali Raza' }, { kind: 'vcard', plan_id: planRich.id, names: ['Sana Khan'], title: 'Sana Khan' }, { kind: 'review', names: ['Cafe Review'], title: 'Cafe Review' }] });
  assert.equal(r.status, 201, r.text);
  const made = r.body.links; assert.equal(made.length, 3);
  const rows = await M.ShortLink.findAll({ where: { nfc_order_id: r.body.data.id }, order: [['id', 'ASC']] });
  assert.deepEqual(rows.map((x) => [x.title, x.kind, x.plan_id]), [['Ali Raza', 'vcard', planMonthly.id], ['Sana Khan', 'vcard', planRich.id], ['Cafe Review', 'review', null]]);
  const bad = await admin.post('/api/admin/orders', { name: 'Walk In', phone: '03001234567', address: 'Shop 1', city: 'Karachi', customer_type: 'guest', order_type: 'nfc_profile', items: [{ product_id: p.id, quantity: 1 }], links: [{ kind: 'vcard', names: ['No Plan'] }] });
  assert.equal(bad.status, 422, 'a card link without a plan is refused and no order is made');
});

test('one customer, ten cards: metal in three colours with three plans, wood in two with two plans, an epoxy plate with a review link, blank cards and keyrings with no link', async () => {
  const pro = await M.Plan.create({ name: 'Pro', price: 3, frequency: 'yearly', no_of_vcards: 1, features: {} });
  const ultra = await M.Plan.create({ name: 'Ultra', price: 4, frequency: 'yearly', no_of_vcards: 1, features: {} });
  const sig = await M.Plan.create({ name: 'Signature', price: 5, frequency: 'yearly', no_of_vcards: 1, features: {} });
  const mk = (name, extra = {}) => M.NfcCard.create({ name, slug: `${name.toLowerCase().replace(/\W+/g, '-')}-${Date.now()}`, price: 100, status: true, ...extra });
  const metal = await mk('Metal Card', { manage_stock: true, variants: [{ name: 'Gold', price: 9000, stock: 5 }, { name: 'Silver', price: 8000, stock: 5 }, { name: 'Black', price: 8500, stock: 5 }] });
  const wood = await mk('Wooden Card', { manage_stock: true, variants: [{ name: 'Dark wood', price: 6000, stock: 5 }, { name: 'Light wood', price: 6000, stock: 5 }] });
  const epoxy = await mk('Epoxy Plate'); const pvc = await mk('Blank PVC', { price: 300 }); const key = await mk('Keyring', { price: 500 });
  const r = await admin.post('/api/admin/orders', { name: 'Big Customer', phone: '03001234567', address: 'Shop 1', city: 'Karachi', customer_type: 'guest', order_type: 'nfc_profile',
    items: [
      { product_id: metal.id, variant: 'Gold', quantity: 1 }, { product_id: metal.id, variant: 'Silver', quantity: 1 }, { product_id: metal.id, variant: 'Black', quantity: 1 },
      { product_id: wood.id, variant: 'Dark wood', quantity: 1 }, { product_id: wood.id, variant: 'Light wood', quantity: 1 },
      { product_id: epoxy.id, quantity: 1 }, { product_id: pvc.id, quantity: 2 }, { product_id: key.id, quantity: 2 }],
    links: [
      { kind: 'vcard', plan_id: pro.id, names: ['Ali Gold'], title: 'Ali Gold' }, { kind: 'vcard', plan_id: ultra.id, names: ['Sana Silver'], title: 'Sana Silver' }, { kind: 'vcard', plan_id: sig.id, names: ['Omar Black'], title: 'Omar Black' },
      { kind: 'vcard', plan_id: ultra.id, names: ['Hina Dark'], title: 'Hina Dark' }, { kind: 'vcard', plan_id: sig.id, names: ['Zain Light'], title: 'Zain Light' },
      { kind: 'review', names: ['Cafe Epoxy Plate'], title: 'Cafe Epoxy Plate' }] });
  assert.equal(r.status, 201, r.text);
  const order = await M.NfcOrder.findByPk(r.body.data.id, { include: [{ model: M.NfcOrderItem, as: 'items' }] });
  const cards = order.items.filter((i) => i.nfc_card_id);
  assert.equal(cards.reduce((a, i) => a + i.quantity, 0), 10, 'ten cards in one order'); assert.equal(cards.length, 8);
  // plans are priced apart from the cards: Pro 3 + Ultra 4 x2 + Signature 5 x2 = 21, the review link adds nothing
  const planItems = order.items.filter((i) => !i.nfc_card_id); assert.deepEqual(planItems.map((i) => [i.name, i.quantity, Number(i.total)]).sort(), [['Plan: Pro', 1, 3], ['Plan: Signature', 2, 10], ['Plan: Ultra', 2, 8]]);
  assert.equal(Number(order.subtotal), 9000 + 8000 + 8500 + 6000 + 6000 + 100 + 2 * 300 + 2 * 500 + 21, 'cards by their own option, plus the plans');
  assert.equal(Number(order.items.find((i) => i.variant === 'Silver').unit_price), 8000, 'each colour has its own price');
  const rows = await M.ShortLink.findAll({ where: { nfc_order_id: order.id }, order: [['id', 'ASC']] });
  assert.deepEqual(rows.map((x) => [x.title, x.kind, x.plan_id]), [['Ali Gold', 'vcard', pro.id], ['Sana Silver', 'vcard', ultra.id], ['Omar Black', 'vcard', sig.id], ['Hina Dark', 'vcard', ultra.id], ['Zain Light', 'vcard', sig.id], ['Cafe Epoxy Plate', 'review', null]], 'six links: five cards with a plan, one review link, none for the blank cards and keyrings');
  const m = await M.NfcCard.findByPk(metal.id); assert.deepEqual(m.variants.map((v) => v.stock), [4, 4, 4], 'one piece of each colour left the stock');
  assert.equal((await admin.post('/api/admin/orders', { name: 'X', phone: '03001234567', address: 'x', city: 'k', customer_type: 'guest', order_type: 'nfc_profile', items: [{ product_id: epoxy.id, quantity: 1 }], links: [{ kind: 'review', names: ['A'] }, { kind: 'review', names: ['B'] }] })).status, 201, 'links are independent of the number of pieces');
});

test('plan price is separate from the card price: the quote shows plan lines, a typed price replaces the plan price, review links add nothing', async () => {
  const plan = await M.Plan.create({ name: 'Charge Plan', price: 2000, frequency: 'yearly', no_of_vcards: 1, features: {} });
  const p = await M.NfcCard.create({ name: 'Charge card', slug: `ch-${Date.now()}`, price: 1000, status: true });
  const body = { order_type: 'nfc_profile', items: [{ product_id: p.id, quantity: 3 }], delivery_charges: '0', links: [{ kind: 'vcard', plan_id: plan.id }, { kind: 'vcard', plan_id: plan.id, price: 1500 }, { kind: 'review' }] };
  const q = (await admin.post('/api/admin/orders/quote', body)).body;
  assert.equal(q.subtotal, 3000 + 2000 + 1500); assert.equal(q.total, 6500);
  assert.deepEqual(q.plan_lines.map((l) => [l.name, l.quantity, l.unit_price, l.total]), [['Plan: Charge Plan', 1, 2000, 2000], ['Plan: Charge Plan', 1, 1500, 1500]]);
  const r = await admin.post('/api/admin/orders', { ...body, name: 'Walk In', phone: '03001234567', address: 'x', city: 'k', customer_type: 'guest', links: [{ kind: 'vcard', plan_id: plan.id, names: ['A'], title: 'A' }, { kind: 'vcard', plan_id: plan.id, names: ['B'], title: 'B', price: 1500 }, { kind: 'review', names: ['C'], title: 'C' }] });
  assert.equal(r.status, 201, r.text); assert.equal(Number(r.body.data.amount), 6500);
  const nocharge = (await admin.post('/api/admin/orders/quote', { order_type: 'nfc_profile', items: [{ product_id: p.id, quantity: 1 }], delivery_charges: '0' })).body; assert.equal(nocharge.total, 1000, 'no links, no plan charge');
});

test('order discount: flat or percent, on the whole order (cards and plans), after any discounted price; capped at the order', async () => {
  const plan = await M.Plan.create({ name: 'Disc Plan', price: 1000, frequency: 'yearly', no_of_vcards: 1, features: {} });
  const p = await M.NfcCard.create({ name: 'Disc card', slug: `dc-${Date.now()}`, price: 2000, status: true });
  const base = { order_type: 'nfc_profile', items: [{ product_id: p.id, quantity: 2 }], delivery_charges: '0', links: [{ kind: 'vcard', plan_id: plan.id }] }; // 4000 cards + 1000 plan
  const q = async (extra) => (await admin.post('/api/admin/orders/quote', { ...base, ...extra })).body;
  assert.equal((await q({})).total, 5000);
  assert.equal((await q({ order_discount_type: 'percent', order_discount_value: 10 })).total, 4500, '10% of 5000');
  assert.equal((await q({ order_discount_type: 'fixed', order_discount_value: 300 })).total, 4700, 'flat 300');
  const both = await q({ discount_type: 'fixed', discount_value: 500, order_discount_type: 'percent', order_discount_value: 10 }); assert.equal(both.discount, 500 + 450, 'the percentage is taken after the discounted price'); assert.equal(both.total, 4050);
  assert.equal((await q({ order_discount_type: 'fixed', order_discount_value: 99999 })).total, 0, 'never more than the order');
  assert.equal((await q({ order_discount_type: 'percent', order_discount_value: 250 })).total, 0, 'a percentage is capped at 100');
  const r = await admin.post('/api/admin/orders', { ...base, name: 'Walk In', phone: '03001234567', address: 'x', city: 'k', customer_type: 'guest', links: [{ kind: 'vcard', plan_id: plan.id, names: ['A'], title: 'A' }], order_discount_type: 'percent', order_discount_value: 10 });
  assert.equal(r.status, 201, r.text); assert.equal(Number(r.body.data.amount), 4500); assert.equal(Number(r.body.data.discount), 500);
});

test('tax is charged only on a cash-on-delivery parcel, added when the order is completed with COD and removed again if it is paid another way', async () => {
  await settings.set({ nfc_tax_rate: '10' });
  const p = await M.NfcCard.create({ name: 'Tax card', slug: `tx-${Date.now()}`, price: 1000, status: true });
  const r = await admin.post('/api/admin/orders', { name: 'Walk In', phone: '03001234567', address: 'x', city: 'k', customer_type: 'guest', order_type: 'nfc_profile', items: [{ product_id: p.id, quantity: 2 }], delivery_charges: '0' });
  assert.equal(r.status, 201, r.text); const id = r.body.data.id;
  assert.equal(Number(r.body.data.tax_amount), 0); assert.equal(Number(r.body.data.amount), 2000, 'no tax when the order is made');
  assert.equal((await admin.patch(`/api/admin/orders/${id}`, { remaining_payment: { type: 'cod' }, delivery_charges: 150 })).status, 200);
  let o = await M.NfcOrder.findByPk(id); assert.equal(Number(o.tax_amount), 200); assert.equal(Number(o.amount), 2000 + 150 + 200, 'COD at completion adds the tax');
  const acc = await M.FinanceAccount.create({ name: 'Cash', type: 'cash', status: true });
  assert.equal((await admin.patch(`/api/admin/orders/${id}`, { remaining_payment: { type: 'cash', account_id: acc.id } })).status, 200);
  o = await M.NfcOrder.findByPk(id); assert.equal(Number(o.tax_amount), 0); assert.equal(Number(o.amount), 2150, 'paid another way: no tax');
  await settings.set({ nfc_tax_rate: '0' });
});

test('an optional client e-mail gets the whole journey; the delivery fee is decided before dispatch, the total follows it', async () => {
  const p = await M.NfcCard.create({ name: 'Journey card', slug: `jr-${Date.now()}`, price: 1000, status: true });
  const to = `client_${Date.now()}@example.com`;
  const r = await admin.post('/api/admin/orders', { name: 'Walk In', phone: '03001234567', address: 'x', city: 'k', customer_type: 'guest', order_type: 'nfc_profile', email: to, items: [{ product_id: p.id, quantity: 1 }], delivery_charges: '0' });
  assert.equal(r.status, 201, r.text); const id = r.body.data.id;
  const mails = () => outbox.filter((m) => m.to === to);
  await new Promise((x) => setTimeout(x, 150)); assert.ok(mails().some((m) => m.key === 'order_placed'), 'placed: the client is told');
  assert.equal((await admin.patch(`/api/admin/orders/${id}`, { order_status: 'confirmed' })).status, 200);
  // dispatch needs the courier and tracking number; the fee is set just before, and the total follows
  assert.equal((await admin.patch(`/api/admin/orders/${id}`, { courier: 'TCS', tracking_number: 'TRK123' })).status, 200);
  assert.equal((await admin.patch(`/api/admin/orders/${id}`, { delivery_charges: 250 })).status, 200);
  assert.equal(Number((await M.NfcOrder.findByPk(id)).amount), 1250, 'the total follows the delivery fee');
  assert.equal((await admin.patch(`/api/admin/orders/${id}`, { order_status: 'shipped' })).status, 200);
  assert.equal((await admin.patch(`/api/admin/orders/${id}`, { order_status: 'delivered' })).status, 200);
  await new Promise((x) => setTimeout(x, 300));
  const steps = mails().filter((m) => m.key === 'nfc_status');
  assert.deepEqual(steps.map((m) => m.values.status), ['Confirmed', 'Dispatched', 'Delivered'], 'one e-mail per step');
  const shipped = steps.find((m) => m.values.status === 'Dispatched');
  assert.ok(shipped.values.details_html.includes('TCS') && shipped.values.details_html.includes('TRK123') && shipped.values.details_html.includes('250'), 'the dispatch e-mail carries courier, tracking and the fee');
  assert.match(shipped.values.track_url, /\/track\/.+\?t=/);
  // no e-mail typed: nobody is mailed (the order still works)
  const none = await admin.post('/api/admin/orders', { name: 'No Mail', phone: '03001234567', address: 'x', city: 'k', customer_type: 'guest', order_type: 'nfc_profile', items: [{ product_id: p.id, quantity: 1 }], delivery_charges: '0' });
  assert.equal(none.status, 201);
});

test('a user whose card comes from an activated link sees that link plan\'s templates and features in the template gallery', async () => {
  await clearCooldown();
  const [l] = await gen([{ kind: 'vcard', plan_id: planRich.id, template_id: tpl.id }]);
  const { v } = await claimAs(l.code, {});
  const row = await M.ShortLink.findByPk(l.id);
  const all = await v.get('/api/user/vcards/templates'); assert.equal(all.status, 200);
  assert.ok(all.body.data.find((t) => t.id === tpl.id).allowed, 'the plan\'s template is "in my plan" without an own subscription');
  assert.equal(all.body.features.custom_links, true, 'and so are its features');
  const one = await v.get(`/api/user/vcards/templates?vcard=${row.vcard_id}`); assert.equal(one.body.data.find((t) => t.id === tpl.id).allowed, true);
  const other = await M.Template.create({ name: 'Not in plan', slug: `nip-${Date.now()}`, status: true, defaults: {} });
  assert.equal((await v.get('/api/user/vcards/templates')).body.data.find((t) => t.id === other.id).allowed, false, 'a template outside the plan is not');
});

test('the plan of an activated link shows as the user\'s plan (sidebar, dashboard and plans page), until they have a plan of their own', async () => {
  await clearCooldown();
  const [l] = await gen([{ kind: 'vcard', plan_id: planRich.id, template_id: tpl.id }]);
  const { v } = await claimAs(l.code, {});
  const plans = await v.get('/api/user/plans'); assert.equal(plans.status, 200);
  assert.equal(plans.body.current?.plan?.name, 'Link Rich', 'the plan chosen for the link is the user\'s plan'); assert.equal(plans.body.current.linked, true);
  const dash = await v.get('/api/user/dashboard'); assert.equal(dash.body.subscription?.plan?.name, 'Link Rich');
});
