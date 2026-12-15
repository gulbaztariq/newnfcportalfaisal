/* The shop page of a loyalty owner: one public link with rating, stamp cards, menu, Wi-Fi and social links */
const crypto = require('crypto');
const M = () => require('../models');

const TAGS = ['Vegetarian', 'Vegan', 'Halal', 'Gluten', 'Dairy'];
const SOCIALS = { instagram: 'Instagram', facebook: 'Facebook', tiktok: 'TikTok', youtube: 'YouTube', whatsapp: 'WhatsApp', x: 'X', linkedin: 'LinkedIn', website: 'Website' };
const slugify = (s) => String(s || '').toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 50);
async function uniqueSlug(name, exceptId) {
  const base = slugify(name) || 'shop';
  for (let i = 0; i < 50; i++) {
    const slug = i === 0 ? base : `${base}-${i + 1}`;
    const hit = await M().LoyaltyProfile.findOne({ where: { slug }, attributes: ['id'] });
    if (!hit || hit.id === exceptId) return slug;
  }
  return `${base}-${crypto.randomBytes(2).toString('hex')}`;
}
/** the menu as the owner typed it, cleaned: limits on sizes, only known tags, empty rows dropped */
function cleanMenu(list) {
  const cut = (v, n) => String(v ?? '').trim().slice(0, n);
  return (Array.isArray(list) ? list : []).slice(0, 20).map((c) => ({
    name: cut(c?.name, 60),
    items: (Array.isArray(c?.items) ? c.items : []).slice(0, 60).map((i) => ({ name: cut(i?.name, 80), price: cut(i?.price, 20), desc: cut(i?.desc, 160), tags: (Array.isArray(i?.tags) ? i.tags : []).filter((t) => TAGS.includes(t)) })).filter((i) => i.name),
  })).filter((c) => c.name && c.items.length);
}
/** a bare address gets https://; a value that is not a web address is refused */
function cleanSocials(o, errors) {
  const out = {};
  for (const [k, raw] of Object.entries(o && typeof o === 'object' && !Array.isArray(o) ? o : {})) {
    if (!SOCIALS[k] || !raw || !String(raw).trim()) continue;
    let u = String(raw).trim().slice(0, 300); if (!/^https?:\/\//i.test(u)) u = `https://${u}`;
    try { const x = new URL(u); if (!/^[^\s/]+\.[a-z]{2,}$/i.test(x.hostname)) throw new Error('bad'); out[k] = u; } catch { errors[`social_${k}`] = `${SOCIALS[k]}: enter a full web address, like https://instagram.com/yourname`; }
  }
  return out;
}
/** live while the owner's plan includes stamp cards */
async function livePage(slug) {
  const p = await M().LoyaltyProfile.findOne({ where: { slug: String(slug || '').toLowerCase() } });
  if (!p || !p.status) return null;
  const { featuresOf } = require('../routes/user/helpers');
  const f = await featuresOf({ user: { id: p.user_id } });
  return f.stamp_cards ? p : null;
}
/** everything the public hub needs: the profile plus the owner's live review page and stamp campaigns */
async function publicData(p) {
  const m = M();
  const review = await require('./reviews').livePage((await m.ReviewPage.findOne({ where: { user_id: p.user_id }, attributes: ['slug'] }))?.slug || '');
  const camps = await m.StampProgram.findAll({ where: { user_id: p.user_id, status: true }, order: [['id', 'ASC']] });
  const live = [];
  for (const c of camps) if (await require('./stamps').liveProgram(c.slug)) live.push({ name: c.name, slug: c.slug });
  const { featuresOf } = require('../routes/user/helpers');
  const f = await featuresOf({ user: { id: p.user_id } });
  return {
    profile: { slug: p.slug, name: p.name, tagline: p.tagline || '', logo: p.logo || '', color: p.color, wifi: f.wifi && p.show_wifi && p.wifi_ssid ? { ssid: p.wifi_ssid, password: p.wifi_password || '' } : null, menu: p.show_menu && (p.menu || []).length ? p.menu : null, social_links: f.social_links ? (p.social_links || {}) : {} },
    review: p.show_rating && review ? review.slug : null,
    stamps: p.show_stamps ? live : [],
  };
}
module.exports = { TAGS, SOCIALS, slugify, uniqueSlug, cleanMenu, cleanSocials, livePage, publicData };
