/* User portal: Google Review page (plan feature google_reviews): settings, QR, results and private messages */
const express = require('express');
const dayjs = require('dayjs');
const QRCode = require('qrcode');
const { Op } = require('sequelize');
const M = require('../../models');
const { wrap, fail, validate, paginate, paged } = require('../../utils/http');
const { requireFeature, featuresOf } = require('./helpers');
const reviews = require('../../services/reviews');
const { appUrl } = require('../../config');
const { makeUpload, fileUrl, removeFile } = require('../../middleware/upload');
const logoUpload = makeUpload('reviews', { maxMb: 2 }).single('image');

const r = express.Router();
const pageOf = (req) => M.ReviewPage.findOne({ where: { user_id: req.user.id } });
const shape = (p) => ({ id: p.id, name: p.name, slug: p.slug, google_url: p.google_url, headline: p.headline, logo: p.logo || '', thank_you: p.thank_you, color: p.color, look: p.look || null, private_enabled: !!p.private_enabled, status: p.status, public_url: `${appUrl}/review/${p.slug}` });
const feedbackRow = (f) => ({ id: f.id, stars: f.stars, message: f.message, name: f.name, contact: f.contact, status: f.status, created_at: f.created_at });

/** the 15 premium restaurant looks, shared by the review page and the stamp card */
r.get('/looks', wrap(async (req, res) => { res.json({ data: require('../../services/looks').LOOKS }); }));

r.get('/reviews', wrap(async (req, res) => {
  const f = await featuresOf(req);
  const p = await pageOf(req);
  if (!p) return res.json({ enabled: !!f.google_reviews, page: null });
  const since = dayjs().subtract(7, 'day').toDate();
  const [rows, clicks, week, notes, newNotes, tags] = await Promise.all([
    M.ReviewRating.findAll({ where: { page_id: p.id }, attributes: ['stars', [M.sequelize.fn('COUNT', M.sequelize.col('id')), 'n']], group: ['stars'], raw: true }),
    M.ReviewRating.count({ where: { page_id: p.id, went_to_google: true } }),
    M.ReviewRating.count({ where: { page_id: p.id, created_at: { [Op.gte]: since } } }),
    M.ReviewFeedback.count({ where: { page_id: p.id } }),
    M.ReviewFeedback.count({ where: { page_id: p.id, status: 'new' } }),
    M.ReviewRating.findAll({ where: { page_id: p.id, tag: { [Op.ne]: null } }, attributes: ['tag', [M.sequelize.fn('COUNT', M.sequelize.col('id')), 'n'], [M.sequelize.fn('AVG', M.sequelize.col('stars')), 'avg']], group: ['tag'], order: [[M.sequelize.literal('n'), 'DESC']], limit: 10, raw: true }),
  ]);
  const dist = [0, 0, 0, 0, 0]; let total = 0; let sum = 0;
  rows.forEach((x) => { const n = Number(x.n); dist[x.stars - 1] = n; total += n; sum += n * x.stars; });
  const url = shape(p).public_url;
  res.json({
    enabled: !!f.google_reviews, page: shape(p),
    qr: await QRCode.toDataURL(url, { margin: 1, width: 360 }),
    stats: { ratings: total, average: total ? Math.round((sum / total) * 10) / 10 : 0, distribution: dist, google_clicks: clicks, this_week: week, messages: notes, new_messages: newNotes },
    tags: tags.map((t) => ({ tag: t.tag, ratings: Number(t.n), average: Math.round(Number(t.avg) * 10) / 10, url: `${url}?t=${t.tag}` })),
  });
}));

r.put('/reviews', wrap(async (req, res) => {
  await requireFeature(req, 'google_reviews', 'The Google reviews page');
  const b = req.body;
  const p = await pageOf(req);
  validate(b, { name: 'required|max:120', headline: 'max:160', thank_you: 'max:300' }, { name: 'Business name' });
  const errors = {};
  if (b.color && !/^#[0-9a-f]{6}$/i.test(b.color)) errors.color = 'Colour must look like #f59e0b';
  if (b.look && !require('../../services/looks').lookOf(b.look)) errors.look = 'Choose one of the listed templates';
  if (Object.keys(errors).length) fail(422, Object.values(errors)[0], errors);
  const data = {
    name: String(b.name).trim(), google_url: reviews.googleUrlOrFail(b.google_url),
    headline: b.headline ? String(b.headline).trim() : null, thank_you: b.thank_you ? String(b.thank_you).trim() : null,
    color: b.color || '#f59e0b', look: b.look || null,
  };
  if (b.private_enabled !== undefined) data.private_enabled = b.private_enabled === true || b.private_enabled === 'true' || b.private_enabled === 1 || b.private_enabled === '1';
  if (b.status !== undefined) data.status = b.status === true || b.status === 'true' || b.status === 1 || b.status === '1';
  if (p) { await p.update(data); return res.json({ message: 'Review page saved', page: shape(p) }); }
  const created = await M.ReviewPage.create({ ...data, user_id: req.user.id, slug: await reviews.uniqueSlug(b.slug || b.name) });
  res.json({ message: 'Your review page is ready', page: shape(created) });
}));

/** the business logo shown at the top of the review page */
r.post('/reviews/logo', logoUpload, wrap(async (req, res) => {
  await requireFeature(req, 'google_reviews', 'The Google reviews page');
  const p = await pageOf(req);
  if (!p) { if (req.file) removeFile(fileUrl('reviews', req.file)); fail(404, 'Save your review page first, then add the logo'); }
  if (!req.file) fail(422, 'Choose a picture', { image: 'Choose a picture' });
  removeFile(p.logo);
  await p.update({ logo: fileUrl('reviews', req.file) });
  res.json({ message: 'Logo saved', page: shape(p) });
}));
r.delete('/reviews/logo', wrap(async (req, res) => {
  const p = await pageOf(req); if (!p) fail(404, 'You have no review page');
  removeFile(p.logo); await p.update({ logo: null });
  res.json({ message: 'Logo removed', page: shape(p) });
}));

/** remove the review page with its ratings and private notes */
r.delete('/reviews', wrap(async (req, res) => {
  const p = await pageOf(req); if (!p) fail(404, 'You have no review page');
  await M.ReviewFeedback.destroy({ where: { page_id: p.id } }); await M.ReviewRating.destroy({ where: { page_id: p.id } }); removeFile(p.logo); await p.destroy();
  res.json({ message: 'Review page deleted' });
}));

r.get('/reviews/messages', wrap(async (req, res) => {
  const p = await pageOf(req); if (!p) fail(404, 'Set up your review page first');
  const pg = paginate(req);
  const where = { page_id: p.id };
  if (['new', 'done'].includes(req.query.filter)) where.status = req.query.filter;
  const { rows, count } = await M.ReviewFeedback.findAndCountAll({ where, order: [['id', 'DESC']], limit: pg.limit, offset: pg.offset });
  res.json(paged(rows.map(feedbackRow), count, pg));
}));
async function noteOf(req) {
  const p = await pageOf(req); if (!p) fail(404, 'Set up your review page first');
  const f = await M.ReviewFeedback.findOne({ where: { id: req.params.id, page_id: p.id } }); if (!f) fail(404, 'Message not found');
  return f;
}
r.patch('/reviews/messages/:id', wrap(async (req, res) => {
  const f = await noteOf(req);
  await f.update({ status: req.body.status === 'new' ? 'new' : 'done' });
  res.json({ message: 'Updated', data: feedbackRow(f) });
}));
r.delete('/reviews/messages/:id', wrap(async (req, res) => { const f = await noteOf(req); await f.destroy(); res.json({ message: 'Message deleted' }); }));

module.exports = r;
