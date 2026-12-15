/* Recently deleted (super admin): everything deleted in the admin panel, restorable for 30 days. See services/trash.js. */
const express = require('express');
const { wrap, fail } = require('../../utils/http');
const trash = require('../../services/trash');
const { audit } = require('../../services/security');

const r = express.Router();
r.get('/', wrap(async (req, res) => {
  const data = await trash.list({ q: req.query.q, type: req.query.type });
  res.json({ data, keep_days: trash.KEEP_DAYS, types: [...new Map(data.map((g) => [g.entity, g.type])).entries()].map(([value, label]) => ({ value, label })) });
}));
/** one click: every row of the delete (users, links, invoice, lines...) comes back with its original id */
r.post('/:batch/restore', wrap(async (req, res) => {
  if (!/^[a-f0-9]{20}$/.test(req.params.batch)) fail(404, 'Not found');
  const out = await trash.restore(req.params.batch, req.user);
  if (!out) fail(404, 'This item is not in Recently deleted any more');
  audit(req, 'trash.restore', 'trash', 0, { batch: req.params.batch, restored: out.restored });
  res.json({ data: out, message: `Restored (${out.restored} item${out.restored === 1 ? '' : 's'})` });
}));
r.delete('/:batch', wrap(async (req, res) => {
  if (!/^[a-f0-9]{20}$/.test(req.params.batch)) fail(404, 'Not found');
  const n = await trash.purge(req.params.batch);
  if (!n) fail(404, 'Not found');
  audit(req, 'trash.purge', 'trash', 0, { batch: req.params.batch });
  res.json({ message: 'Deleted for good' });
}));
module.exports = r;
