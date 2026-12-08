/* Public shop page: /hub/{slug} (rating, stamp cards, menu, Wi-Fi, social links) and /hub/{slug}/menu */
const express = require('express');
const { wrap } = require('../utils/http');
const settings = require('../services/settings');
const hub = require('../services/hub');
const { vcardCsp } = require('../views/templates/render');
const view = require('../views/hub');
const { clientUrl } = require('../config');

const r = express.Router();
const headers = (res) => { res.set('X-Robots-Tag', 'noindex, nofollow').set('Cache-Control', 'no-store').set('Content-Security-Policy', vcardCsp(res.locals.nonce, clientUrl)); };
const slugOk = (s) => /^[a-z0-9-]{1,60}$/.test(String(s || '').toLowerCase());
const render = (which, needsMenu) => wrap(async (req, res) => {
  headers(res);
  const app = await settings.all();
  const p = slugOk(req.params.slug) ? await hub.livePage(req.params.slug) : null;
  if (!p) return res.status(404).send(view.unavailable({ app }));
  const data = await hub.publicData(p);
  if (needsMenu && !data.profile.menu) return res.status(404).send(view.unavailable({ app }));
  res.send(view[which]({ data, app, nonce: res.locals.nonce }));
});
r.get('/hub/:slug', render('hub', false));
r.get('/hub/:slug/menu', render('menu', true));
module.exports = r;
