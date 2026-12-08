/* Shared helpers for the user panel routers */
const fs = require('fs');
const M = require('../../models');
const extras = require('../../services/extras');
const subs = require('../../services/subscription');
const { removeFile } = require('../../middleware/upload');
const { fail } = require('../../utils/http');

/** after an upload: enforce the plan storage limit and account the bytes */
async function trackStorage(req, _res, next) {
  const files = [req.file, ...(Array.isArray(req.files) ? req.files : Object.values(req.files || {}).flat())].filter(Boolean);
  const bytes = files.reduce((n, f) => n + (f.size || 0), 0);
  if (!bytes) return next();
  try {
    await extras.assertStorage(req.user, bytes, await subs.current(req.user.id));
    await extras.addStorage(req.user, bytes);
    next();
  } catch (e) {
    for (const f of files) fs.promises.unlink(f.path).catch(() => {});
    next(e);
  }
}

const removeOwned = (req, url) => { if (!url) return; extras.freeStorage(req.user.id, url, M.User); removeFile(url); };

async function ownVcardOf(req, id) {
  const v = await M.Vcard.findOne({ where: { id, user_id: req.user.id } });
  if (!v) fail(404, 'Profile not found');
  return v;
}

/** every template the signed-in user's plans include: their own plan's and the plans of the card links they activated */
async function allowedTemplateIds(req) {
  const ids = new Set(((await subs.current(req.user.id))?.plan?.templates || []).map((t) => t.id));
  const { Op } = require('sequelize');
  const rows = await M.ShortLink.findAll({ where: { user_id: req.user.id, kind: 'vcard', plan_id: { [Op.ne]: null }, claimed_at: { [Op.ne]: null }, status: true }, attributes: ['plan_id', 'expires_at'] });
  for (const l of rows) {
    if (l.expires_at && new Date(l.expires_at) < new Date()) continue;
    const plan = await M.Plan.findByPk(l.plan_id, { include: [M.Template] });
    for (const t of plan?.templates || []) ids.add(t.id);
  }
  return ids;
}

/** plan features of the signed-in user (cached per request) */
async function featuresOf(req) {
  if (!req._features) {
    const sub = await subs.current(req.user.id); req._sub = sub;
    const f = { ...(sub?.plan?.features || {}) };
    // a running loyalty (stamp card) plan is held alongside the card plan and adds what it includes
    const loy = await subs.loyalty(req.user.id);
    for (const [k, on] of Object.entries(loy?.plan?.features || {})) if (on) f[k] = true;
    // an owner whose cards come from activated links has no plan of their own: what their link plans include counts as theirs
    const { Op } = require('sequelize');
    const rows = await M.ShortLink.findAll({ where: { user_id: req.user.id, kind: 'vcard', plan_id: { [Op.ne]: null }, claimed_at: { [Op.ne]: null }, status: true }, attributes: ['plan_id', 'expires_at'] });
    for (const l of rows) {
      if (l.expires_at && new Date(l.expires_at) < new Date()) continue;
      const plan = await M.Plan.findByPk(l.plan_id, { attributes: ['id', 'features'] });
      for (const [k, on] of Object.entries(plan?.features || {})) if (on) f[k] = true;
    }
    req._features = f;
  }
  return req._features;
}
/** an owner on a loyalty plan alone (own subscription or via an activated link): stamp cards, no business card plan */
async function isLoyaltyOnly(userId) {
  const up = await require('../../services/links').userPlan(userId);
  if (up && up.plan?.kind !== 'loyalty') return false;
  return !!(await subs.loyalty(userId)) || up?.plan?.kind === 'loyalty';
}
async function requireFeature(req, key, label) {
  if (!(await featuresOf(req))[key]) fail(422, `${label} is not included in your plan. Upgrade to unlock it.`);
}

module.exports = { isLoyaltyOnly, trackStorage, removeOwned, ownVcardOf, featuresOf, requireFeature, allowedTemplateIds };
