/* User portal: the shop page of a loyalty owner (plan feature stamp_cards): one link / QR with rating, stamp cards, menu, Wi-Fi and social links */
const express = require('express');
const QRCode = require('qrcode');
const M = require('../../models');
const { wrap, fail } = require('../../utils/http');
const { requireFeature, featuresOf } = require('./helpers');
const hub = require('../../services/hub');
const { appUrl } = require('../../config');
const multer = require('multer');
const rateLimit = require('express-rate-limit');
const { makeUpload, fileUrl, removeFile } = require('../../middleware/upload');

const r = express.Router();
const logoUpload = makeUpload('hub', { maxMb: 2 }).single('image');
const pdfUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024, files: 1 } }).single('pdf');
const importLimiter = rateLimit({ windowMs: 10 * 60 * 1000, limit: 6, keyGenerator: (req) => `menu-${req.user?.id || req.ip}`, standardHeaders: true, legacyHeaders: false, validate: { keyGeneratorIpFallback: false }, message: { message: 'Too many menu uploads. Please try again in a few minutes.' } });
const pageOf = (req) => M.LoyaltyProfile.findOne({ where: { user_id: req.user.id } });
const shape = (p) => ({ id: p.id, slug: p.slug, name: p.name, tagline: p.tagline || '', logo: p.logo || '', color: p.color, show_rating: !!p.show_rating, show_stamps: !!p.show_stamps, show_menu: !!p.show_menu, show_wifi: !!p.show_wifi, wifi_ssid: p.wifi_ssid || '', wifi_password: p.wifi_password || '', menu: p.menu || [], social_links: p.social_links || {}, status: !!p.status, public_url: `${appUrl}/hub/${p.slug}` });
const bool = (v) => v === true || v === 'true' || v === 1 || v === '1';

/** the owner's shop page; the first visit creates it from the name of their stamp card or review page */
async function ensure(req) {
  let p = await pageOf(req);
  if (p) return p;
  const prog = await M.StampProgram.findOne({ where: { user_id: req.user.id }, order: [['id', 'ASC']] });
  const rev = await M.ReviewPage.findOne({ where: { user_id: req.user.id } });
  const name = (prog && prog.name) || (rev && rev.name) || [req.user.first_name, req.user.last_name].filter(Boolean).join(' ') || 'My shop';
  p = await M.LoyaltyProfile.create({ user_id: req.user.id, name, slug: await hub.uniqueSlug(name), color: (prog && prog.color) || (rev && rev.color) || '#e11d48', logo: rev && rev.logo ? rev.logo : null, menu: [], social_links: {} });
  return p;
}
r.get('/hub', wrap(async (req, res) => {
  const f = await featuresOf(req);
  if (!f.stamp_cards) return res.json({ enabled: false, page: null });
  const p = await ensure(req);
  res.json({ enabled: true, page: shape(p), can_social: !!f.social_links, can_wifi: !!f.wifi, tags: hub.TAGS, qr: await QRCode.toDataURL(`${appUrl}/hub/${p.slug}`, { margin: 1, width: 360 }) });
}));
r.put('/hub', wrap(async (req, res) => {
  await requireFeature(req, 'stamp_cards', 'Stamp cards');
  const b = req.body; const p = await ensure(req); const f = await featuresOf(req); const errors = {};
  const name = String(b.name ?? p.name).trim();
  if (!name) errors.name = 'Enter your business name'; else if (name.length > 120) errors.name = 'The name can be up to 120 characters';
  if (b.color && !/^#[0-9a-f]{6}$/i.test(b.color)) errors.color = 'Colour must look like #e11d48';
  const tagline = b.tagline === undefined ? p.tagline : (String(b.tagline).trim().slice(0, 200) || null);
  const ssid = b.wifi_ssid === undefined ? p.wifi_ssid : (String(b.wifi_ssid).trim().slice(0, 64) || null);
  const pass = b.wifi_password === undefined ? p.wifi_password : (String(b.wifi_password).slice(0, 64) || null);
  const showWifi = !f.wifi ? false : b.show_wifi === undefined ? p.show_wifi : bool(b.show_wifi); // Wi-Fi is a plan feature
  if (showWifi && !ssid) errors.wifi_ssid = 'Enter the Wi-Fi name to show the button';
  const social = b.social_links !== undefined && f.social_links ? hub.cleanSocials(b.social_links, errors) : null;
  if (Object.keys(errors).length) fail(422, Object.values(errors)[0], errors);
  const data = { name, tagline, color: b.color || p.color, wifi_ssid: ssid, wifi_password: pass, show_wifi: showWifi };
  for (const k of ['show_rating', 'show_stamps', 'show_menu', 'status']) if (b[k] !== undefined) data[k] = bool(b[k]);
  if (b.menu !== undefined) data.menu = hub.cleanMenu(b.menu);
  if (social) data.social_links = social;
  await p.update(data);
  res.json({ message: 'Shop page saved', page: shape(p) });
}));
/** a menu PDF is read by the AI into categories and items; the owner checks the result in the editor and saves it */
r.post('/hub/menu/import', importLimiter, (req, res, next) => pdfUpload(req, res, (e) => (e ? next(Object.assign(new Error(e.code === 'LIMIT_FILE_SIZE' ? 'The PDF is too large. Use a file up to 10 MB.' : 'Could not read the upload'), { status: 422 })) : next())), wrap(async (req, res) => {
  await requireFeature(req, 'stamp_cards', 'Stamp cards');
  if (!req.file) fail(422, 'Choose a PDF menu', { pdf: 'Choose a PDF menu' });
  if (req.file.buffer.subarray(0, 5).toString('latin1') !== '%PDF-') fail(422, 'This file is not a PDF', { pdf: 'This file is not a PDF' });
  const out = await require('../../services/ai').menuFromPdf(req.file.buffer);
  const menu = hub.cleanMenu((out.categories || []).map((c) => ({ name: c.name, items: c.items })));
  if (!menu.length) fail(422, 'No dishes were found in this PDF. Try a clearer file, or add the menu by hand.');
  res.json({ message: `Found ${menu.reduce((n, c) => n + c.items.length, 0)} items in ${menu.length} categories. Check them, then save.`, menu });
}));
r.post('/hub/logo', logoUpload, wrap(async (req, res) => {
  await requireFeature(req, 'stamp_cards', 'Stamp cards');
  if (!req.file) fail(422, 'Choose a picture', { image: 'Choose a picture' });
  const p = await ensure(req);
  if (p.logo && p.logo.startsWith('/uploads/hub/')) removeFile(p.logo);
  await p.update({ logo: fileUrl('hub', req.file) });
  res.json({ message: 'Logo saved', page: shape(p) });
}));
r.delete('/hub/logo', wrap(async (req, res) => {
  const p = await pageOf(req); if (!p) fail(404, 'Open your shop page first');
  if (p.logo && p.logo.startsWith('/uploads/hub/')) removeFile(p.logo);
  await p.update({ logo: null });
  res.json({ message: 'Logo removed', page: shape(p) });
}));
module.exports = r;
