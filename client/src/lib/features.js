/* Plan feature keys -> labels (mirrors server/src/utils/labels.js) */
import { MODULES } from './modules';
export const FEATURE_LABELS = {
  products_services: 'Services', products: 'Products', appointments: 'Appointments', testimonials: 'Testimonials', gallery: 'Gallery',
  social_links: 'Social links', custom_links: 'Custom links', enquiry_form: 'Enquiry form', payment_links: 'Payment links',
  instagram_embed: 'Instagram embed', linkedin_embed: 'LinkedIn embed', iframes: 'iFrames', blog: 'Blog', custom_pages: 'Custom pages',
  newsletter: 'Newsletter popup', pwa: 'Install as app (PWA)', virtual_background: 'Virtual background', analytics: 'Analytics', seo: 'SEO',
  password: 'Password protection', hide_branding: 'Hide branding', custom_css: 'Custom CSS', custom_fonts: 'Custom fonts',
  custom_qrcode: 'Custom QR code', allow_custom_domain: 'Custom domain', business_directory: 'Business directory listing',
  whatsapp_store: 'WhatsApp store', ai_tools: 'AI writing tools', organisation: 'Organisation / team', affiliation: 'Affiliation', nfc_cards: 'NFC cards',
  bag_details: 'Luggage details (bag photo, tag number, trip, reward)', car_details: 'Car details (number plate, photo, emergency info)', contact_phone: 'Phone & WhatsApp', contact_email: 'E-mail addresses', contact_location: 'Location & map', contact_website: 'Website link', cover_video: 'Cover video (upload or YouTube)', sticky_bar: 'Sticky quick-action bar', lead_capture: 'Ask for details before saving the contact', enquiry_attachments: 'Attachments in enquiries', menu: 'Menu / catalogue', url_shortener: 'Dynamic links & QR', wifi: 'Wi-Fi connect button', business_hours: 'Business hours', qr_code: 'QR code', terms_privacy: 'Terms & privacy', media_embeds: 'Media & embeds (cover video)', custom_code: 'Own code design (HTML/JS)', stamp_cards: 'Stamp cards (loyalty)', google_reviews: 'Google reviews page', stamp_branding: 'Custom stamp designs',
};

/* what a loyalty (stamp card) plan can include: stamp cards themselves are always on */
export const LOYALTY_FEATURES = {
  stamp_cards: ['Stamp cards', 'Run stamp card campaigns, customers, staff and rewards (always included)'],
  google_reviews: ['Google reviews page', 'A review page with QR code and private feedback'],
  stamp_branding: ['Custom stamp designs', 'Own colours, fonts, section order, stamp and reward pictures'],
  analytics: ['Analytics', 'Stamp, customer and branch analytics for the owner'],
  social_links: ['Social links', 'Instagram, Facebook, TikTok and more shown on the customer\'s card'],
  wifi: ['Wi-Fi connect', 'A Wi-Fi button on the shop page that shows the network name and password to customers'],
};
/* the ones only loyalty plans have: business card plans never carry them (analytics and social links are shared) */
const LOYALTY_EXCLUSIVE = ['stamp_cards', 'google_reviews', 'stamp_branding'];
/* business card plans: everything except the loyalty features, which belong to loyalty plans */
export const CARD_FEATURE_LABELS = Object.fromEntries(Object.entries(FEATURE_LABELS).filter(([k]) => !LOYALTY_EXCLUSIVE.includes(k) && (MODULES.nfcOrders || k !== 'nfc_cards')));

/* the plan form lists the features in these groups, each one its own switch; anything not listed here goes under "Other" */
export const FEATURE_GROUPS = [
  ['Contact & profile', ['contact_phone', 'contact_email', 'contact_location', 'contact_website', 'social_links', 'custom_links', 'business_hours']],
  ['Content', ['products_services', 'products', 'gallery', 'testimonials', 'blog', 'custom_pages', 'menu', 'payment_links', 'appointments']],
  ['Media', ['cover_video', 'instagram_embed', 'linkedin_embed', 'iframes']],
  ['Card options', ['enquiry_form', 'enquiry_attachments', 'lead_capture', 'sticky_bar', 'qr_code', 'custom_qrcode', 'terms_privacy', 'newsletter']],
  ['Special pages', ['wifi', 'car_details', 'bag_details']],
  ['Design & branding', ['custom_fonts', 'custom_css', 'custom_code', 'hide_branding', 'virtual_background']],
  ['Reach & growth', ['seo', 'analytics', 'password', 'pwa', 'allow_custom_domain', 'url_shortener', 'business_directory', 'whatsapp_store', 'nfc_cards', 'affiliation', 'ai_tools', 'organisation']],
];
