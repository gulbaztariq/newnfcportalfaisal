/*
 * The plan decides what a card may show and do. Saved content is never deleted when a plan is downgraded or a feature is not part of it;
 * it is simply not shown and not accepted while the plan lacks the feature. Every public page, public form and editor save goes through here.
 */
const links = require('./links');
const { HttpError } = require('../utils/http');

/** the features of the plan that applies to this card (a card on a managed link follows that link's plan) */
async function featuresOf(v) {
  const sub = await links.subFor(v);
  return sub?.plan?.features || {};
}

/** refuse when the plan lacks the feature (public forms, sub pages) */
async function need(v, key, message = 'Not found', status = 404) {
  if (!(await featuresOf(v))[key]) throw new HttpError(status, message);
}

const CONTACT_LINKS = ['whatsapp', 'website'];

/** a copy of the card with everything its plan does not include switched off or emptied */
function restrictCard(card, f) {
  const c = { ...card };
  // contact details (phone, WhatsApp, e-mail, location, website) are their own plan feature, apart from the social networks
  const sl = { ...(c.social_links || {}) };
  if (!f.social_links) for (const k of Object.keys(sl)) if (!CONTACT_LINKS.includes(k)) delete sl[k];
  if (!f.contact_details) {
    for (const k of CONTACT_LINKS) delete sl[k];
    for (const k of ['phone', 'alternative_phone', 'email', 'alternative_email', 'location', 'location_url']) c[k] = null;
  }
  c.social_links = sl;
  if (!f.custom_links) c.custom_links = [];
  if (!f.payment_links) c.payment_links = [];
  if (!f.enquiry_form) c.enable_enquiry_form = false;
  if (!f.hide_branding) c.hide_branding = false;
  if (!f.seo) { c.site_title = null; c.meta_keyword = null; c.meta_description = null; c.google_analytics = null; }
  if (!f.custom_css) c.custom_css = null;
  if (!f.custom_fonts && c.theme?.font) { const t = { ...c.theme }; delete t.font; c.theme = t; } // the template's own font stays
  if (!f.instagram_embed) c.instagram_embed = null;
  if (!f.linkedin_embed) c.linkedin_embed = null;
  if (!f.iframes) c.iframes = [];
  if (!f.newsletter) c.newsletter_popup = false;
  if (!f.pwa) c.pwa_enable = false;
  if (!f.business_directory) c.business_directory = false;
  if (!f.custom_qrcode) { const q = { ...(c.qr_settings || {}) }; delete q.fg; delete q.bg; q.style = 'square'; q.eye = 'square'; c.qr_settings = q; }
  if (!f.appointments) c.appointment_settings = { ...(c.appointment_settings || {}), enabled: false };
  if (!f.whatsapp_store && c.extras) c.extras = { ...c.extras, store_id: null };
  if (c.extras?.hide_email) { c.email = null; c.alternative_email = null; } // the owner chose not to publish their e-mail address
  if (!f.menu) { c.menu_pages = []; c.menu_title = null; c.menu_desc = null; }
  if (!f.car_details && c.extras) c.extras = { ...c.extras, car: null };
  if (!f.bag_details && c.extras) c.extras = { ...c.extras, bag: null };
  if (!f.wifi && c.extras) c.extras = { ...c.extras, wifi: null };
  return c;
}

/** the lists a card shows (services, gallery...), emptied when the plan lacks that feature */
function restrictParts({ services = [], gallery = [], testimonials = [], products = [], blogs = [], pages = [] }, f) {
  return {
    services: f.products_services ? services : [], gallery: f.gallery ? gallery : [], testimonials: f.testimonials ? testimonials : [],
    products: f.products ? products : [], blogs: f.blog ? blogs : [], pages: f.custom_pages ? pages : [],
  };
}

module.exports = { featuresOf, need, restrictCard, restrictParts };
