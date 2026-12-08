/* User portal: the shop page of a loyalty owner (plan feature stamp_cards): one link / QR with rating, stamp cards, menu, Wi-Fi and social links */
const express = require('express');
const QRCode = require('qrcode');
const M = require('../../models');
const { wrap, fail } = require('../../utils/http');
const { requireFeature, featuresOf } = require('./helpers');
const hub = require('../../services/hub');
const { appUrl } = require('../../config');
const { makeUpload, fileUrl, removeFile } = require('../../middleware/upload');

const r = express.Router();
const logoUpload = makeUpload('hub', { maxMb: 2 }).single('image');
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
  res.json({ enabled: true, page: shape(p), can_social: !!f.social_links, tags: hub.TAGS, qr: await QRCode.toDataURL(`${appUrl}/hub/${p.slug}`, { margin: 1, width: 360 }) });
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
  const showWifi = b.show_wifi === undefined ? p.show_wifi : bool(b.show_wifi);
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
