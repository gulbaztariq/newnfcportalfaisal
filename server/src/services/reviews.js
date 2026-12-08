/* Google Review pages: slugs, link checks and the public page of an owner whose plan includes google_reviews */
const crypto = require('crypto');
const M = () => require('../models');

const GOOGLE_HOST = /(^|\.)(google\.[a-z]{2,3}(\.[a-z]{2})?|g\.page|goo\.gl|g\.co)$/i;
/** the pasted review link must be a real https Google address (g.page/r/.../review, search.google.com/local/writereview, maps.app.goo.gl ...) */
function googleUrlOrFail(v) {
  const { fail } = require('../utils/http');
  let u;
  try { u = new URL(String(v || '').trim()); } catch { u = null; }
  if (!u || u.protocol !== 'https:' || !GOOGLE_HOST.test(u.hostname) || String(v).length > 500) fail(422, 'Paste your Google review link (it starts with https:// and is on google.com, g.page or maps.app.goo.gl)', { google_url: 'Paste your Google review link' });
  return u.toString();
}
const slugify = (s) => String(s || '').toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 50);
async function uniqueSlug(name, exceptId) {
  const reserved = require('../utils/reserved');
  const base = slugify(name) || 'reviews';
  for (let i = 0; i < 50; i++) {
    const slug = i === 0 ? base : `${base}-${i + 1}`;
    const hit = await M().ReviewPage.findOne({ where: { slug }, attributes: ['id'] });
    if (!hit || hit.id === exceptId) return slug;
  }
  return `${base}-${crypto.randomBytes(2).toString('hex')}`;
}
const tagOf = (v) => { const t = String(v || '').toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40); return t || null; };
/** live only while the owner's plan still includes google_reviews */
async function livePage(slug) {
  const page = await M().ReviewPage.findOne({ where: { slug: String(slug || '').toLowerCase() } });
  if (!page || !page.status) return null;
  const { featuresOf } = require('../routes/user/helpers');
  const f = await featuresOf({ user: { id: page.user_id } });
  return f.google_reviews ? page : null;
}
const publicView = (p) => ({ logo: p.logo || null, name: p.name, slug: p.slug, google_url: p.google_url, headline: p.headline || null, thank_you: p.thank_you || null, color: p.color, look: p.look || null, private_enabled: !!p.private_enabled });

module.exports = { googleUrlOrFail, slugify, uniqueSlug, tagOf, livePage, publicView };
