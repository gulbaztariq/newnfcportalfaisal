const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { boot, client, M } = require('./helpers');

let ctx;
before(async () => { ctx = await boot(); });
after(async () => { ctx.server.close(); await M.sequelize.close(); });

test('GET /api/health answers ok without a login or any header', async () => {
  const r = await fetch(`${ctx.base}/api/health`);
  assert.equal(r.status, 200);
  assert.deepEqual(await r.json(), { status: 'ok' });
  assert.equal(r.headers.get('cache-control'), 'no-store');
});
