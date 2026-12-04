/*
 * Stamp card messages to customers: reward ready (about their own card), a nudge after a long absence, and a birthday greeting.
 * Reward-ready goes to every customer when the owner switched it on. The other two go only to customers who ticked
 * "send me offers" on their card. Channel: WhatsApp (the platform's gateway) for mobile-number customers, e-mail where an address is known.
 */
const dayjs = require('dayjs');
const { Op } = require('sequelize');
const M = () => require('../models');
const { appUrl } = require('../config');

const cardUrl = (p, c) => `${appUrl}/stamps/${p.slug}/c/${c.token}`;
async function send(program, c, subject, text, event) {
  const messaging = require('./messaging'); const mail = require('./mail');
  let sent = 'skipped';
  if (/^\d{8,15}$/.test(String(c.phone || ''))) sent = await messaging.deliver('whatsapp', c.phone, text, { event });
  if (sent !== 'sent' && c.email) {
    try { await mail.send({ to: c.email, subject, html: `<p>${mail.esc(text).replace(/\n/g, '<br>')}</p>` }); sent = 'sent'; } catch { /* e-mail not set up */ }
  }
  return sent;
}
const first = (c) => String(c.name || '').trim().split(/\s+/)[0] || 'there';

async function rewardReady(program, c) {
  if (!program.notify_reward) return 'off';
  return send(program, c, `Your reward at ${program.name} is ready`, `Hi ${first(c)}, your card at ${program.name} is full. Your reward is ready: ${program.reward}.\nShow your card to claim it: ${cardUrl(program, c)}`, 'stamp_reward');
}

/** one pass, run from the hourly job: win-back nudges and birthday greetings, limited per programme so a big list cannot flood the gateway */
async function sweep({ limit = 40 } = {}) {
  const year = new Date().getFullYear(); const out = { winback: 0, birthday: 0 };
  const programs = await M().StampProgram.findAll({ where: { status: true } });
  for (const p of programs) {
    if (p.winback_days > 0) {
      const cutoff = dayjs().subtract(p.winback_days, 'day').toDate();
      const due = await M().StampCustomer.findAll({ where: { program_id: p.id, consent: true, last_stamp_at: { [Op.lt]: cutoff }, [Op.or]: [{ last_winback_at: null }, { last_winback_at: { [Op.lt]: cutoff } }] }, limit });
      for (const c of due) {
        const text = `${p.winback_text || `We miss you at ${p.name}! Your card is waiting.`}\n${cardUrl(p, c)}`;
        await c.update({ last_winback_at: new Date() }); // marked first: a failed send is not retried every hour
        if ((await send(p, c, `We miss you at ${p.name}`, text, 'stamp_winback')) === 'sent') out.winback++;
      }
    }
    if (p.birthday_bonus > 0) {
      const today = dayjs().format('MM-DD');
      const due = await M().StampCustomer.findAll({ where: { program_id: p.id, consent: true, birthday: today, [Op.or]: [{ greeted_year: null }, { greeted_year: { [Op.ne]: year } }] }, limit });
      for (const c of due) {
        await c.update({ greeted_year: year });
        const text = `Happy birthday ${first(c)}! Visit ${p.name} today and get ${p.birthday_bonus} bonus stamp${p.birthday_bonus > 1 ? 's' : ''} on your card.\n${cardUrl(p, c)}`;
        if ((await send(p, c, `Happy birthday from ${p.name}`, text, 'stamp_birthday')) === 'sent') out.birthday++;
      }
    }
  }
  return out;
}

module.exports = { rewardReady, sweep };
