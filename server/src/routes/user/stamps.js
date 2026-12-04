/* User portal: stamp cards (plan feature stamp_cards): the owner's programme, customers, manual stamps and redemptions */
const express = require('express');
const dayjs = require('dayjs');
const QRCode = require('qrcode');
const { Op } = require('sequelize');
const M = require('../../models');
const { wrap, fail, validate, paginate, paged } = require('../../utils/http');
const { requireFeature, featuresOf } = require('./helpers');
const stamps = require('../../services/stamps');
const { appUrl } = require('../../config');

const r = express.Router();
const programOf = (req) => M.StampProgram.findOne({ where: { user_id: req.user.id } });
async function mustHave(req) { const p = await programOf(req); if (!p) fail(404, 'Set up your stamp card first'); return p; }
async function customerOf(req, program) {
  const c = await M.StampCustomer.findOne({ where: { id: req.params.id, program_id: program.id } });
  if (!c) fail(404, 'Customer not found');
  return c;
}
const urls = (p) => ({ public_url: `${appUrl}/stamps/${p.slug}`, staff_url: `${appUrl}/stamps/${p.slug}/staff` });
const shape = (p) => ({ id: p.id, name: p.name, slug: p.slug, reward: p.reward, stamps_required: p.stamps_required, max_per_visit: p.max_per_visit, cooldown_minutes: p.cooldown_minutes, color: p.color, message: p.message, terms: p.terms, status: p.status, has_pin: !!p.pin_hash, id_mode: p.id_mode || 'phone', design: stamps.designOf(p), ...urls(p) });
const customerRow = (p, c) => ({ id: c.id, name: c.name, phone: /^\d+$/.test(c.phone) ? c.phone : null, ident: stamps.ident(p, c), email: c.email || null, stamps: c.stamps, rewards_ready: stamps.available(p, c), rewards_redeemed: c.rewards_redeemed, total_stamps: c.total_stamps, last_stamp_at: c.last_stamp_at, created_at: c.created_at });

r.get('/stamps', wrap(async (req, res) => {
  const f = await featuresOf(req);
  const p = await programOf(req);
  if (!p) return res.json({ enabled: !!f.stamp_cards, program: null });
  const [customers, stampsTotal, redeemed, week, ready, recent] = await Promise.all([
    M.StampCustomer.count({ where: { program_id: p.id } }),
    M.StampEvent.sum('qty', { where: { program_id: p.id, type: 'stamp' } }),
    M.StampEvent.count({ where: { program_id: p.id, type: 'redeem' } }),
    M.StampCustomer.count({ where: { program_id: p.id, created_at: { [Op.gte]: dayjs().subtract(7, 'day').toDate() } } }),
    M.StampCustomer.findAll({ where: { program_id: p.id, stamps: { [Op.gte]: p.stamps_required } }, attributes: ['id'] }),
    M.StampEvent.findAll({ where: { program_id: p.id, type: { [Op.ne]: 'join' } }, order: [['id', 'DESC']], limit: 12, include: [{ model: M.StampCustomer, as: 'customer', attributes: ['name', 'phone', 'cnic_last4'] }] }),
  ]);
  res.json({
    enabled: !!f.stamp_cards, program: { ...shape(p), locked_mode: customers > 0 },
    qr: await QRCode.toDataURL(urls(p).public_url, { margin: 1, width: 360 }),
    room: await (async () => { const l = await stamps.customerLimit(req.user.id); return { limit: l === Infinity ? null : l, used: customers, full: customers >= l }; })(),
    stats: { customers, stamps: Number(stampsTotal || 0), redeemed, new_this_week: week, rewards_waiting: ready.length },
    recent: recent.map((e) => ({ id: e.id, type: e.type, qty: e.qty, by: e.by, note: e.note, at: e.created_at, name: e.customer?.name || null, phone: e.customer ? stamps.ident(p, e.customer) : null })),
  });
}));

r.put('/stamps', wrap(async (req, res) => {
  await requireFeature(req, 'stamp_cards', 'Stamp cards');
  const b = req.body;
  const p = await programOf(req);
  validate(b, { name: 'required|max:120', reward: 'required|max:160', message: 'max:300', terms: 'max:500' }, { name: 'Business name', reward: 'Reward' });
  const need = parseInt(b.stamps_required, 10); const per = parseInt(b.max_per_visit, 10); const cool = parseInt(b.cooldown_minutes, 10);
  const errors = {};
  if (!(need >= 2 && need <= 30)) errors.stamps_required = 'Stamps needed must be between 2 and 30';
  if (!(per >= 1 && per <= 10)) errors.max_per_visit = 'Stamps per visit must be between 1 and 10';
  if (!(cool >= 0 && cool <= 1440)) errors.cooldown_minutes = 'Wait time must be between 0 and 1440 minutes';
  if (b.color && !/^#[0-9a-f]{6}$/i.test(b.color)) errors.color = 'Colour must look like #e11d48';
  if (b.pin !== undefined && b.pin !== '' && !stamps.validPin(b.pin)) errors.pin = 'The staff PIN must be 4 to 8 digits';
  if (!p && !stamps.validPin(b.pin)) errors.pin = 'Choose a staff PIN of 4 to 8 digits';
  const mode = b.id_mode === undefined || b.id_mode === '' ? (p?.id_mode || 'phone') : String(b.id_mode);
  const design = b.design === undefined || b.design === '' ? (p?.design || 'classic') : String(b.design);
  if (!stamps.DESIGNS[design]) errors.design = 'Choose one of the card designs';
  if (!['phone', 'cnic'].includes(mode)) errors.id_mode = 'Choose mobile number or CNIC';
  if (p && mode !== (p.id_mode || 'phone') && await M.StampCustomer.count({ where: { program_id: p.id } })) errors.id_mode = 'The way customers are identified cannot be changed once customers have joined. Remove them first.';
  if (Object.keys(errors).length) fail(422, Object.values(errors)[0], errors);
  const data = {
    id_mode: mode, design,
    name: String(b.name).trim(), reward: String(b.reward).trim(), stamps_required: need, max_per_visit: per, cooldown_minutes: cool,
    color: b.color || '#e11d48', message: b.message ? String(b.message).trim() : null, terms: b.terms ? String(b.terms).trim() : null,
  };
  if (b.status !== undefined) data.status = b.status === true || b.status === 'true' || b.status === 1 || b.status === '1';
  if (b.pin) data.pin_hash = stamps.hashPin(b.pin);
  if (p) {
    if (need < p.stamps_required) { // a smaller card must not strand customers: keep what they have, they simply reach it sooner
      /* balances stay as they are */
    }
    await p.update(data);
    return res.json({ message: 'Stamp card saved', program: shape(p) });
  }
  const created = await M.StampProgram.create({ ...data, user_id: req.user.id, slug: await stamps.uniqueSlug(b.slug || b.name) });
  res.json({ message: 'Your stamp card is ready', program: shape(created) });
}));

r.get('/stamps/customers', wrap(async (req, res) => {
  const p = await mustHave(req);
  const pg = paginate(req);
  const where = { program_id: p.id };
  const q = String(req.query.search || '').trim().slice(0, 60);
  if (q) where[Op.or] = [{ name: { [Op.like]: `%${q}%` } }, { email: { [Op.like]: `%${q}%` } }, { phone: { [Op.like]: `%${q.replace(/\D/g, '') || '__none__'}%` } }, { cnic_last4: q.replace(/\D/g, '') || '__none__' }];
  if (req.query.filter === 'ready') where.stamps = { [Op.gte]: p.stamps_required };
  const { rows, count } = await M.StampCustomer.findAndCountAll({ where, order: [['last_stamp_at', 'DESC'], ['id', 'DESC']], limit: pg.limit, offset: pg.offset });
  res.json(paged(rows.map((c) => customerRow(p, c)), count, pg));
}));
r.post('/stamps/customers', wrap(async (req, res) => {
  await requireFeature(req, 'stamp_cards', 'Stamp cards');
  const p = await mustHave(req);
  if (stamps.isCnicMode(p)) validate(req.body, { name: 'required', cnic: 'required', email: 'required' }, { name: 'Name', cnic: 'CNIC', email: 'E-mail' });
  else validate(req.body, { phone: 'required' }, { phone: 'Mobile number' });
  const { customer, created } = stamps.isCnicMode(p) ? await stamps.joinCnic(p, req.body) : await stamps.join(p, req.body);
  res.json({ message: created ? 'Customer added' : 'This customer already has a card', data: customerRow(p, customer) });
}));
r.post('/stamps/customers/:id/stamp', wrap(async (req, res) => {
  await requireFeature(req, 'stamp_cards', 'Stamp cards');
  const p = await mustHave(req); const c = await customerOf(req, p);
  const out = await stamps.addStamps(p, c, req.body.qty, { by: 'owner', note: req.body.note });
  res.json({ message: out.reward_ready ? `Stamp added. ${c.name || 'This customer'} has a reward waiting` : 'Stamp added', data: customerRow(p, await c.reload()) });
}));
r.post('/stamps/customers/:id/redeem', wrap(async (req, res) => {
  await requireFeature(req, 'stamp_cards', 'Stamp cards');
  const p = await mustHave(req); const c = await customerOf(req, p);
  await stamps.redeem(p, c, { by: 'owner', note: req.body.note });
  res.json({ message: 'Reward redeemed', data: customerRow(p, await c.reload()) });
}));
r.post('/stamps/customers/:id/adjust', wrap(async (req, res) => {
  await requireFeature(req, 'stamp_cards', 'Stamp cards');
  const p = await mustHave(req); const c = await customerOf(req, p);
  validate(req.body, { stamps: 'required|integer|minv:0' }, { stamps: 'Stamps' });
  await stamps.adjust(p, c, req.body.stamps, req.body.note);
  res.json({ message: 'Stamps updated', data: customerRow(p, await c.reload()) });
}));
r.delete('/stamps/customers/:id', wrap(async (req, res) => {
  const p = await mustHave(req); const c = await customerOf(req, p);
  await M.StampEvent.destroy({ where: { customer_id: c.id } });
  await c.destroy();
  res.json({ message: 'Customer removed' });
}));

r.get('/stamps/export', wrap(async (req, res) => {
  const p = await mustHave(req);
  const rows = await M.StampCustomer.findAll({ where: { program_id: p.id }, order: [['id', 'ASC']] });
  const q = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const csv = ['Name,Phone,CNIC,E-mail,Stamps now,Rewards waiting,Rewards used,Total stamps,Last stamp,Joined', ...rows.map((c) => [q(c.name), q(/^\d+$/.test(c.phone) ? `+${c.phone}` : ''), q(c.cnic_last4 ? `*********${c.cnic_last4}` : ''), q(c.email), c.stamps, stamps.available(p, c), c.rewards_redeemed, c.total_stamps, q(c.last_stamp_at ? dayjs(c.last_stamp_at).format('YYYY-MM-DD HH:mm') : ''), q(dayjs(c.created_at).format('YYYY-MM-DD'))].join(','))].join('\n');
  res.type('text/csv').set('Content-Disposition', 'attachment; filename="stamp-customers.csv"').send(`﻿${csv}`);
}));

module.exports = r;
