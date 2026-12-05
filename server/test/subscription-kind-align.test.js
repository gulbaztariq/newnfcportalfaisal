const { test, after } = require('node:test');
const assert = require('node:assert');
const { boot, makeUser, M } = require('./helpers');
let ctx;
after(async () => { ctx.server.close(); await M.sequelize.close(); });

test('subscriptions follow their plan kind after a plan is switched to Loyalty', async () => {
  ctx = await boot();
  const { alignSubscriptionKinds } = require('../src/services/dbsync');
  const user = await makeUser();
  const plan = await M.Plan.create({ name: 'Switch me', price: 100, frequency: 'yearly', kind: 'cards', status: true });
  const sub = await M.Subscription.create({ user_id: user.id, kind: 'cards', plan_id: plan.id, plan_amount: 100, payable_amount: 100, plan_frequency: 'yearly', starts_at: new Date(), ends_at: new Date(Date.now() + 864e5), status: 'active', payment_type: 'free' });
  await plan.update({ kind: 'loyalty' });
  assert.ok((await alignSubscriptionKinds()) >= 1);
  assert.equal((await sub.reload()).kind, 'loyalty');
});
