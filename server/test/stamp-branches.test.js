/* Branches: name, city, address; campaigns and staff are added straight to a branch */
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { boot, client, makeUser, M } = require('./helpers');
const subs = require('../src/services/subscription');

let ctx; let o; let owner; let other;
before(async () => {
  ctx = await boot();
  const plan = await M.Plan.create({ name: 'Loyalty B', kind: 'loyalty', price: 10, frequency: 'yearly', no_of_vcards: 0, custom_duration_days: 365, max_customers: 50, max_campaigns: 3, max_branches: 3, max_staff: 5, features: { stamp_cards: true } });
  owner = await makeUser({}); await subs.activate(owner.id, plan);
  other = await makeUser({}); await subs.activate(other.id, plan);
  o = client(ctx.base); await o.post('/api/auth/login', { email: owner.email, password: 'Passw0rd!x' });
});
after(async () => { ctx.server.close(); await M.sequelize.close(); });
const camp = (name, branches = []) => ({ name, reward: 'Free item', stamps_required: 3, max_per_visit: 2, cooldown_minutes: 0, pin: String(1000 + Math.floor(Math.random() * 8000)), design: 'classic', branches });

test('branches carry a city, are shared with campaigns and staff, and a rename follows everywhere', async () => {
  const c1 = await o.put('/api/user/stamps', camp('Main', ['Old Town'])); assert.equal(c1.status, 200, c1.text.slice(0, 200));
  let l = await o.get('/api/user/stamps/branches'); assert.equal(l.body.data.length, 1, 'a branch typed in a campaign shows up');
  const id = l.body.data[0].id;
  const add = await o.post('/api/user/stamps/branches', { name: 'Gulberg', city: 'Lahore', address: 'MM Alam Road', phone: '0300', campaign_ids: [c1.body.program.id] });
  assert.equal(add.status, 200, add.text.slice(0, 200));
  const g = add.body.data.find((b) => b.name === 'Gulberg'); assert.equal(g.city, 'Lahore'); assert.equal(g.campaigns.length, 1);
  assert.equal((await o.post('/api/user/stamps/branches', { name: 'gulberg' })).status, 422, 'same name twice');
  const st = await o.post(`/api/user/stamps/branches/${g.id}/staff`, { campaign_id: c1.body.program.id, name: 'Ali', role: 'manager', pin: '4821' });
  assert.equal(st.status, 200, st.text.slice(0, 200)); assert.equal(st.body.data.find((b) => b.id === g.id).staff[0].name, 'Ali');
  const ren = await o.put(`/api/user/stamps/branches/${g.id}`, { name: 'Gulberg II' }); assert.equal(ren.status, 200);
  assert.equal((await M.StampStaff.findOne({ where: { name: 'Ali' } })).branch, 'Gulberg II');
  assert.ok(JSON.parse((await M.StampProgram.findByPk(c1.body.program.id)).branches).includes('Gulberg II'));
  assert.equal((await o.post('/api/user/stamps/branches', { name: 'Third' })).status, 200);
  assert.equal((await o.post('/api/user/stamps/branches', { name: 'Fourth' })).status, 422, 'plan allows 3');
  const del = await o.del(`/api/user/stamps/branches/${id}`); assert.equal(del.status, 200);
  assert.ok(!JSON.parse((await M.StampProgram.findByPk(c1.body.program.id)).branches).includes('Old Town'));
});

test('another owner cannot see or change my branches', async () => {
  const b = await M.StampBranch.findOne({ where: { user_id: owner.id } });
  const x = client(ctx.base); await x.post('/api/auth/login', { email: other.email, password: 'Passw0rd!x' });
  assert.equal((await x.get('/api/user/stamps/branches')).body.data.length, 0);
  assert.equal((await x.put(`/api/user/stamps/branches/${b.id}`, { name: 'Hijack' })).status, 404);
  assert.equal((await x.del(`/api/user/stamps/branches/${b.id}`)).status, 404);
});
