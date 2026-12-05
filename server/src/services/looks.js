/*
 * Premium restaurant looks: one list of 15 ready-made styles used by both the stamp card (loyalty) and the Google review page.
 * A look is only colours, a font, corner size and stamp shape, so it plays through the same theme machinery the owner can still fine-tune.
 */
const LOOKS = [
  { key: 'steakhouse-noir', name: 'Steakhouse Noir', blurb: 'Black and gold, for grills and chop houses', design: 'grill', color: '#c9a227', bg: '#0d0d0d', card: '#1a1a1a', text: '#f5f0e6', hero: '#000000', hero_text: '#e9c75d', font: 'serif', corners: 'sharp', stamp: 'square' },
  { key: 'sushi-zen', name: 'Sushi Zen', blurb: 'Calm paper white with a red seal', design: 'classic', color: '#c1121f', bg: '#f7f3ec', card: '#ffffff', text: '#1b1b1b', hero: '#1b1b1b', hero_text: '#ffffff', font: 'elegant', corners: 'soft', stamp: 'circle' },
  { key: 'pizzeria-rosso', name: 'Pizzeria Rosso', blurb: 'Tomato red, warm and friendly', design: 'grill', color: '#d62828', bg: '#fff7ed', card: '#ffffff', text: '#3b1d12', hero: '#d62828', hero_text: '#ffffff', font: 'rounded', corners: 'round', stamp: 'circle' },
  { key: 'burger-neon', name: 'Burger Neon', blurb: 'Dark with a hot pink glow, for burger joints', design: 'grill', color: '#ff3d81', bg: '#12101f', card: '#1c1832', text: '#ffffff', hero: '#1c1832', hero_text: '#ff7aa8', font: 'bold', corners: 'soft', stamp: 'rounded' },
  { key: 'cafe-latte', name: 'Café Latte', blurb: 'Coffee browns and cream', design: 'cafe', color: '#8a5a3c', bg: '#f3eadf', card: '#fffaf3', text: '#3b2a20', hero: '#6f4a33', hero_text: '#ffffff', font: 'rounded', corners: 'round', stamp: 'circle' },
  { key: 'bakery-rose', name: 'Bakery Rose', blurb: 'Soft blush pink for bakeries and desserts', design: 'sweet', color: '#e07a9b', bg: '#fff1f4', card: '#ffffff', text: '#4a2530', hero: '#f7c6d3', hero_text: '#7a2a45', font: 'elegant', corners: 'round', stamp: 'circle' },
  { key: 'bbq-smoke', name: 'BBQ Smoke', blurb: 'Charcoal and ember orange', design: 'grill', color: '#e85d04', bg: '#1c1917', card: '#292524', text: '#fafaf9', hero: '#3a2418', hero_text: '#ffb27a', font: 'bold', corners: 'sharp', stamp: 'square' },
  { key: 'biryani-royal', name: 'Biryani Royal', blurb: 'Deep maroon with saffron gold', design: 'classic', color: '#b8860b', bg: '#fdf6e3', card: '#ffffff', text: '#3a1c1c', hero: '#5a1a1a', hero_text: '#f5d98b', font: 'serif', corners: 'soft', stamp: 'rounded' },
  { key: 'thai-orchid', name: 'Thai Orchid', blurb: 'Orchid purple, fresh and fragrant', design: 'fresh', color: '#a21caf', bg: '#fdf4ff', card: '#ffffff', text: '#3b0764', hero: '#a21caf', hero_text: '#ffffff', font: 'rounded', corners: 'round', stamp: 'circle' },
  { key: 'ice-cream-pop', name: 'Ice Cream Pop', blurb: 'Bubblegum pink and mint', design: 'sweet', color: '#14b8a6', bg: '#fff0f7', card: '#ffffff', text: '#3b1d33', hero: '#ff8fc7', hero_text: '#5b1741', font: 'rounded', corners: 'round', stamp: 'circle' },
  { key: 'fine-dining-gold', name: 'Fine Dining Gold', blurb: 'Quiet luxury: ivory, charcoal and brass', design: 'classic', color: '#b08d57', bg: '#faf7f2', card: '#ffffff', text: '#2a2a2a', hero: '#1f1f1f', hero_text: '#d9bf8c', font: 'elegant', corners: 'sharp', stamp: 'square' },
  { key: 'vegan-garden', name: 'Vegan Garden', blurb: 'Leafy greens, light and clean', design: 'fresh', color: '#2f855a', bg: '#f0fdf4', card: '#ffffff', text: '#14532d', hero: '#166534', hero_text: '#ffffff', font: 'rounded', corners: 'soft', stamp: 'rounded' },
  { key: 'seafood-ocean', name: 'Seafood Ocean', blurb: 'Deep sea blue and sea foam', design: 'fresh', color: '#0369a1', bg: '#f0f9ff', card: '#ffffff', text: '#082f49', hero: '#075985', hero_text: '#ffffff', font: 'system', corners: 'soft', stamp: 'circle' },
  { key: 'desi-dhaba', name: 'Desi Dhaba', blurb: 'Turmeric and chai, bold and homely', design: 'grill', color: '#d97706', bg: '#fffbeb', card: '#fffdf5', text: '#451a03', hero: '#92400e', hero_text: '#fde68a', font: 'bold', corners: 'soft', stamp: 'rounded' },
  { key: 'juice-bar', name: 'Juice Bar', blurb: 'Lime green, zesty and fresh', design: 'fresh', color: '#65a30d', bg: '#f7fee7', card: '#ffffff', text: '#365314', hero: '#65a30d', hero_text: '#ffffff', font: 'rounded', corners: 'round', stamp: 'circle' },
];
const BY_KEY = Object.fromEntries(LOOKS.map((l) => [l.key, l]));
const lookOf = (key) => BY_KEY[key] || null;
/** what a stamp card stores when the owner picks a look */
const stampTheme = (l) => ({ bg: l.bg, card: l.card, text: l.text, hero: l.hero, hero_text: l.hero_text, font: l.font, corners: l.corners, stamp: l.stamp });

const FONTS = {
  system: "system-ui,-apple-system,'Segoe UI',Roboto,sans-serif", rounded: "ui-rounded,'Nunito','Trebuchet MS',system-ui,sans-serif", serif: "Georgia,'Times New Roman',serif",
  elegant: "'Palatino Linotype',Palatino,'Book Antiqua',Georgia,serif", bold: "'Arial Black','Helvetica Neue',Arial,sans-serif",
};
const RADIUS = { sharp: '8px', soft: '18px', round: '28px' };
const isDark = (hex) => { const n = parseInt(hex.slice(1), 16); return (0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) < 110; };
/** inline body style and extra CSS that paint the review page in a look */
function reviewStyle(l) {
  if (!l) return { style: '', css: '' };
  const R = RADIUS[l.corners] || '26px';
  const style = `;--p:${l.color};--bg:${l.bg};--card:${l.card};--tx:${l.text};--muted:color-mix(in srgb,${l.text} 62%,${l.bg});--line:color-mix(in srgb,${l.text} 16%,${l.bg});font-family:${FONTS[l.font] || FONTS.system};background:${l.bg};color:${l.text}`;
  const css = `body .hero{background:${l.hero}!important;color:${l.hero_text}!important;border-radius:${R} ${R} 0 0}body .hero h1,body .hero p{color:${l.hero_text}!important}body .panel{border-radius:0 0 ${R} ${R}}body .btn,body .note,body input,body textarea{border-radius:calc(${R} * .6)}body .btn.pri{background:${l.color};border-color:${l.color}}${isDark(l.bg) ? `body .stars button:not(.on){color:color-mix(in srgb,${l.text} 42%,${l.bg})}` : ''}`;
  return { style, css };
}
module.exports = { LOOKS, lookOf, stampTheme, reviewStyle };
