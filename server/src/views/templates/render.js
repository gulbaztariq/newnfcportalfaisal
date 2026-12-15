const { esc, url, color, nl2br } = require('../../utils/html');
const { TEMPLATES, LAYOUTS, SOCIAL_LAYOUTS, BAR_LAYOUTS, LINK_LAYOUTS } = require('./catalog');
const { GOOGLE_FONTS, sanitizeTheme, customOf, CUSTOM_CSS } = require('./custom');
const signature = require('./signature');
const BASE_CSS = require('./styles') + require('./premium') + require('./social') + require('./business') + require('./linkcards') + require('./signature').CSS + CUSTOM_CSS;
const { t: labelsFor, RTL } = require('./i18n');

/*
 * A page only needs the rules of its own layout. The stylesheet is split into top-level rules once; a rule is dropped for a
 * layout when every one of its selectors is scoped to a different layout (.l-other ...). At-rules (@keyframes, @media) and
 * anything not layout-scoped are always kept, so the worst case is a rule that stays although it is not needed.
 */
const CSS_RULES = (() => {
  const rules = [];
  let depth = 0; let start = 0;
  for (let i = 0; i < BASE_CSS.length; i++) {
    const ch = BASE_CSS[i];
    if (ch === '{') depth++;
    else if (ch === '}') { depth--; if (depth === 0) { rules.push(BASE_CSS.slice(start, i + 1)); start = i + 1; } }
  }
  if (BASE_CSS.slice(start).trim()) rules.push(BASE_CSS.slice(start));
  return rules.map((text) => {
    const head = text.slice(0, text.indexOf('{')).replace(/\/\*[\s\S]*?\*\//g, '').trim();
    if (!head || head.startsWith('@')) return { text, layouts: null };
    const layouts = new Set();
    for (const sel of head.split(',')) { const m = /^\s*\.l-([a-z0-9]+)(?![\w-])/.exec(sel); if (!m) return { text, layouts: null }; layouts.add(m[1]); }
    return { text, layouts };
  });
})();
/** designs whose own bottom bar has a visible, labelled save button (the others get the shared Add to Contact button) */
const OWN_SAVE_BAR = new Set(['sxsheet', 'sxclinic', 'dkbloom', 'dklagoon', 'dkarena', 'dkpulse', 'dkvoyage', 'dkmotion', 'dkreward', 'dkstudio', 'dkaura', 'dkiris', 'dkledger']);
/** social-only pages: no save-contact button anywhere, they are not business cards (signature7.js) */
const WIFI_ONLY = new Set(['wfglass', 'wfcafe', 'wfneon']); // Wi-Fi pages (signature12.js): they show the Wi-Fi themselves, so no floating Wi-Fi button
const SOCIAL_ONLY = new Set(['wfglass', 'wfcafe', 'wfneon', 'smminimal', 'smgradient', 'smdark', 'smcreator', 'smglass', 'cstplate', 'cstnight', 'cstpass', 'cstclean', 'cstrescue', 'lugtag', 'lugboard', 'lugpass', 'lugclean', 'lugfound']); // + car sticker pages (signature8.js): no save-contact bar
const cssCache = new Map();
function cssFor(layout) {
  let css = cssCache.get(layout);
  if (css === undefined) { css = CSS_RULES.filter((r) => !r.layouts || r.layouts.has(layout)).map((r) => r.text).join(''); cssCache.set(layout, css); }
  return css;
}

const BY_SLUG = Object.fromEntries(TEMPLATES.map((t) => [t.slug, t]));

const SOCIAL = {
  website: ['ri-global-line', 'Website'], facebook: ['ri-facebook-fill', 'Facebook'], instagram: ['ri-instagram-line', 'Instagram'],
  twitter: ['ri-twitter-fill', 'X / Twitter'], linkedin: ['ri-linkedin-fill', 'LinkedIn'], youtube: ['ri-youtube-fill', 'YouTube'],
  whatsapp: ['ri-whatsapp-line', 'WhatsApp'], tiktok: ['ri-music-2-fill', 'TikTok'], pinterest: ['ri-pinterest-fill', 'Pinterest'],
  github: ['ri-github-fill', 'GitHub'], telegram: ['ri-telegram-fill', 'Telegram'], snapchat: ['ri-snapchat-fill', 'Snapchat'],
  threads: ['ri-at-line', 'Threads'], reddit: ['ri-reddit-fill', 'Reddit'], dribbble: ['ri-dribbble-fill', 'Dribbble'], behance: ['ri-behance-fill', 'Behance'], discord: ['ri-discord-fill', 'Discord'],
};
const DAYS = [['mon', 'Monday'], ['tue', 'Tuesday'], ['wed', 'Wednesday'], ['thu', 'Thursday'], ['fri', 'Friday'], ['sat', 'Saturday'], ['sun', 'Sunday']];
/* brand colour per network, used for the icon tile of the link-card layouts */
const BRAND = { whatsapp: '#25d366', instagram: '#e1306c', tiktok: '#25f4ee', facebook: '#1877f2', youtube: '#ff0033', linkedin: '#0a66c2', twitter: '#1d9bf0', telegram: '#2aabee', snapchat: '#fffc00', pinterest: '#e60023', github: '#a371f7', threads: '#101010', reddit: '#ff4500', dribbble: '#ea4c89', behance: '#1769ff', discord: '#5865f2', website: '#f59e0b' };
const SOCIAL_CTA = { whatsapp: 'Chat with us', instagram: 'Follow', tiktok: 'Videos', facebook: 'Official page', youtube: 'Watch', linkedin: 'Connect', twitter: 'Follow', telegram: 'Message', snapchat: 'Add us', pinterest: 'Ideas', github: 'Code', threads: 'Follow', reddit: 'Community', dribbble: 'Portfolio', behance: 'Portfolio', discord: 'Join', website: 'Visit our website' };
/** "@handle" from a profile URL (last path segment), or the host for websites */
function handleOf(key, u) {
  try {
    const x = new URL(u);
    if (key === 'website') return x.hostname.replace(/^www\./, '');
    if (key === 'whatsapp') return (x.pathname.match(/\d{6,}/) || [''])[0] ? `+${x.pathname.match(/\d{6,}/)[0]}` : '';
    const seg = x.pathname.split('/').filter(Boolean).pop() || '';
    return /^[\w.@-]{2,40}$/.test(seg) && !/^(profile|pages?|channel|in|company|u|user)$/i.test(seg) ? `@${seg.replace(/^@/, '')}` : '';
  } catch { return ''; }
}
const t12 = (t) => { const m = /^(\d{1,2}):(\d{2})$/.exec(String(t || '')); if (!m) return esc(t || ''); const h = +m[1]; return `${((h + 11) % 12) + 1}${m[2] === '00' ? '' : `:${m[2]}`} ${h < 12 ? 'AM' : 'PM'}`; };
const PAY_ICONS = { paypal: 'ri-paypal-fill', upi: 'ri-qr-scan-2-line', bank: 'ri-bank-line', crypto: 'ri-bit-coin-line', link: 'ri-secure-payment-line' };

function fontParts(font) {
  const first = String(font || '').split(',')[0].replace(/['"]/g, '').trim();
  if (!GOOGLE_FONTS[first]) return { family: "'Inter', system-ui, sans-serif", google: GOOGLE_FONTS.Inter };
  // rebuild the stack from the whitelisted family name so no user text reaches the stylesheet
  const f = String(font);
  const fallback = /mono/i.test(f) ? 'ui-monospace, monospace' : /serif/i.test(f.replace(/sans-serif/gi, '')) ? 'Georgia, serif' : 'system-ui, sans-serif';
  return { family: "'" + first + "', " + fallback, google: GOOGLE_FONTS[first] };
}
/** JSON for inline <script> blocks: '<' is escaped so user text can never close the script element */
const js = (x) => JSON.stringify(x ?? null).replace(/</g, '\\u003c');
const hex6 = (c) => (/^#[0-9a-f]{3}$/i.test(c) ? `#${c[1]}${c[1]}${c[2]}${c[2]}${c[3]}${c[3]}` : c);
/** WCAG relative luminance of a hex colour (0 = black, 1 = white) */
function lum(c) {
  const h = String(hex6(c) || '').replace('#', '');
  if (!/^[0-9a-f]{6}/i.test(h)) return 1;
  const [r, g, b] = [0, 2, 4].map((i) => { const x = parseInt(h.slice(i, i + 2), 16) / 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
const onColor = (c) => (lum(c) > 0.38 ? '#0b0f19' : '#ffffff');
const money = (p, cur) => (p === null || p === undefined || p === '' ? '' : `${esc(cur || '')} ${Number(p).toLocaleString('en-US', { maximumFractionDigits: 2 })}`.trim());

/** Content-Security-Policy for public profile pages (embeds need https frames) */
function vcardCsp(nonce, clientUrl) {
  return [
    "default-src 'self'", `script-src 'self' 'nonce-${nonce}' https://www.googletagmanager.com`, "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' data: https://fonts.gstatic.com", "img-src 'self' data: blob: https:", "media-src 'self'", 'frame-src https:',
    "connect-src 'self' https://fonts.googleapis.com https://fonts.gstatic.com https://www.google-analytics.com https://*.google-analytics.com", "form-action 'self'", "base-uri 'self'", "object-src 'none'",
    `frame-ancestors 'self' ${clientUrl}`, "manifest-src 'self'", "worker-src 'self'",
  ].join('; ');
}


const { vcardFile } = require('../../services/vcf');

/** theme -> CSS variables + meta shared by the main page and sub pages */
function themeOf(v, template, app) {
  const def = BY_SLUG[template?.slug] || TEMPLATES[0];
  const layout = LAYOUTS.includes(def.layout) ? def.layout : 'classic';
  const th = { ...def.defaults, ...(template?.defaults || {}), ...(v.theme || {}) };
  const p = hex6(color(th.primary, def.defaults.primary));
  const s = hex6(color(th.secondary, def.defaults.secondary));
  const bg = hex6(color(th.background, def.defaults.background));
  const tx = color(th.text, def.defaults.text);
  const font = fontParts(th.font || def.defaults.font);
  // light/dark surfaces follow the actual background colour, so any layout works with any palette
  const dark = lum(bg) < 0.2;
  const vars = `--p:${p};--s:${s};--bg:${bg};--tx:${tx};--font:${font.family};--onp:${onColor(p)};--ons:${onColor(s)};`
    + `--page:color-mix(in srgb,${p} ${dark ? 7 : 6}%,${dark ? '#04050a' : '#eceef3'});--muted:color-mix(in srgb,${tx} 62%,transparent);`
    + `--card:${dark ? `color-mix(in srgb,${tx} 5%,${bg})` : `color-mix(in srgb,#fff 82%,${bg})`};--line:color-mix(in srgb,${tx} ${dark ? 12 : 9}%,transparent);`
    + `--chip:color-mix(in srgb,${p} ${dark ? 18 : 12}%,transparent);`
    + `--sh:${dark ? '0 1px 0 rgba(255,255,255,.04) inset,0 20px 40px -24px rgba(0,0,0,.8)' : '0 1px 2px rgba(16,24,40,.04),0 12px 32px -16px rgba(16,24,40,.16)'};color-scheme:${dark ? 'dark' : 'light'}`;
  const lang = v.default_language || 'en';
  // optional corner style chosen by the owner; overrides the layout's own --r
  const radius = { sharp: '4px', soft: '14px', round: '28px' }[th.radius] || '';
  // owner's custom options (custom.js): validated again here, so nothing unchecked ever reaches the stylesheet
  const custom = customOf(sanitizeTheme({}, th), { layout, bg, dark });
  const fonts = [...new Set([font.google, ...custom.fonts])];
  return { layout, dark, lowp: dark && lum(p) < 0.1, p, font, fonts, cls: custom.cls.join(' '), vars: custom.vars ? `${vars};${custom.vars}` : vars, radius, lang, dir: RTL.has(lang) ? 'rtl' : 'ltr', L: labelsFor(lang), favicon: app.favicon };
}

function headTags({ v, th, title, desc, link, appUrl, nonce, noindex }) {
  return `<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title>${esc(title)}</title>
<meta name="description" content="${esc(desc || '')}">
${noindex ? '<meta name="robots" content="noindex">' : ''}
${v.meta_keyword ? `<meta name="keywords" content="${esc(v.meta_keyword)}">` : ''}
<meta name="theme-color" content="${th.p}">
<meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(desc || '')}"><meta property="og:url" content="${esc(link)}"><meta property="og:type" content="profile">
${v.profile_image ? `<meta property="og:image" content="${esc(appUrl + v.profile_image)}"><link rel="apple-touch-icon" href="${url(v.profile_image)}">` : ''}
<meta name="twitter:card" content="summary">
<link rel="canonical" href="${esc(link)}">
<link rel="icon" href="${url(v.profile_image || th.favicon)}">
${v.pwa_enable ? `<link rel="manifest" href="/${esc(v.url_alias)}/manifest.webmanifest"><meta name="apple-mobile-web-app-capable" content="yes">` : ''}
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?${th.fonts.map((f) => `family=${f}`).join('&')}&display=swap">
<link rel="preload" href="/vendor/remixicon/remixicon.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="/vendor/remixicon/remixicon.css">
<style>:root{${th.vars}}${cssFor(th.layout)}.addbar,.save,.sticky a,.main{max-width:100%;overflow-wrap:anywhere;word-break:break-word}.addbar,.save{white-space:normal;text-align:center}html{overflow-x:clip;padding-bottom:84px}</style>
${v.custom_css ? `<style>${String(v.custom_css).replace(/<\/?style[^>]*>/gi, '').replace(/<\//g, '<\\/')}</style>` : ''}
${v.google_analytics ? `<script async src="https://www.googletagmanager.com/gtag/js?id=${esc(v.google_analytics)}"></script><script nonce="${nonce}">window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments)}gtag('js',new Date());gtag('config',${js(v.google_analytics)});</script>` : ''}`;
}

function footer(v, app, appUrl, L, pages) {
  const legal = [
    ...(pages || []).map((pg) => [`/${v.url_alias}/p/${pg.slug}`, pg.title]),
    v.terms_conditions && [`/${v.url_alias}/terms`, L.terms], v.privacy_policy && [`/${v.url_alias}/privacy`, L.privacy],
  ].filter(Boolean);
  return `<footer class="foot">${legal.length ? `<div class="legal">${legal.map(([h, l]) => `<a href="${esc(h)}">${esc(l)}</a>`).join('')}</div>` : ''}${v.hide_branding ? '' : `${L.madeby} <a href="${esc(appUrl)}" target="_blank" rel="noopener">${esc(app.app_name)}</a>`}</footer>`;
}

/**
 * Render a public profile page. Everything user-supplied is escaped; URLs are scheme-checked; colours are hex-checked.
 */
function render({ v, template, services = [], gallery = [], testimonials = [], products = [], blogs = [], pages = [], app, appUrl, nonce, preview = null, payMethods = [], store = null }) {
  const th = themeOf(v, template, app);
  const { layout, L } = th;
  const sec = { about: true, menu: true, contact: true, social: true, services: true, gallery: true, testimonials: true, hours: true, qr: true, enquiry: true, links: true, products: true, store: true, appointments: true, blog: true, embeds: true, payments: true, map: true, ...(v.sections || {}) };
  const link = `${appUrl}/${v.url_alias}`;
  const fullName = [v.first_name, v.last_name].filter(Boolean).join(' ') || v.name;
  const initials = fullName.split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase();
  const phone = v.phone ? `${v.region_code ? `+${v.region_code}` : ''}${v.phone}` : '';
  let wa = v.social_links?.whatsapp || (phone ? `https://wa.me/${phone.replace(/\D/g, '')}` : '');
  // optional opening message, so the chat starts with text already typed (owner sets it under Advanced)
  const waText = String(v.extras?.whatsapp_text || '').replace(/[\r\n]+/g, ' ').trim().slice(0, 300);
  if (wa && waText && /^https:\/\/wa\.me\//i.test(wa) && !/[?&]text=/.test(wa)) wa += `${wa.includes('?') ? '&' : '?'}text=${encodeURIComponent(waText)}`;
  const title = v.site_title || `${fullName}${v.occupation ? ` - ${v.occupation}` : ''}`;
  const days = v.week_format === 'sun' ? [DAYS[6], ...DAYS.slice(0, 6)] : DAYS;
  const today = DAYS[(new Date().getDay() + 6) % 7][0];
  const alias = esc(v.url_alias);
  const X = v.extras && typeof v.extras === 'object' ? v.extras : {};

  // section heading: our own i18n label, or the owner's custom heading (escaped)
  const titles = v.section_titles || {};
  const HEAD = {}; // heading of each section (icon + text), for designs that show it outside the section
  const H = (key, icon, label) => (HEAD[key] = { icon, text: titles[key] ? esc(String(titles[key]).slice(0, 60)) : label }) && `<h3><i class="${icon}" aria-hidden="true"></i><span>${titles[key] ? esc(String(titles[key]).slice(0, 60)) : label}</span></h3>`;
  const mapHref = v.location ? (v.location_url || `https://maps.google.com/?q=${encodeURIComponent(v.location)}`) : '';

  let cover = `<div class="cover ${v.cover_image ? 'img' : 'g'}"${v.cover_image ? ` style="background-image:url('${url(v.cover_image)}')"` : ''}></div>`;
  if (v.cover_type === 'video' && v.cover_video) cover = `<div class="cover media"><video src="${url(v.cover_video)}" autoplay muted loop playsinline preload="metadata" id="cv"></video><button class="mute" type="button" id="mute" aria-label="Unmute"><i class="ri-volume-mute-line"></i></button></div>`;
  if (v.cover_type === 'youtube' && v.youtube_link && /^[\w-]{11}$/.test(v.youtube_link)) cover = `<div class="cover media"><iframe src="https://www.youtube-nocookie.com/embed/${v.youtube_link}?autoplay=1&mute=1&loop=1&playlist=${v.youtube_link}&controls=0&playsinline=1" allow="autoplay; encrypted-media" title="cover" loading="lazy"></iframe></div>`;

  const contactRows = [
    v.email && ['ri-mail-line', L.email, v.email, `mailto:${v.email}`],
    v.alternative_email && ['ri-mail-line', L.email, v.alternative_email, `mailto:${v.alternative_email}`],
    phone && ['ri-phone-line', L.phone, phone, `tel:${phone}`],
    v.alternative_phone && ['ri-phone-line', L.phone, v.alternative_phone, `tel:${v.alternative_phone}`],
    v.dob && [/^ri-[a-z0-9-]{2,40}$/.test(X.dob_icon || '') ? X.dob_icon : 'ri-cake-2-line', 'Birthday', v.dob, null],
    v.location && ['ri-map-pin-line', L.location, v.location, mapHref],
  ].filter(Boolean);
  // the owner can switch a network off and put the others in their own order (extras.social_off / extras.social_order)
  const sOff = new Set(Array.isArray(X?.social_off) ? X.social_off : []); const sOrd = Array.isArray(X?.social_order) ? X.social_order : [];
  const rank = (k) => { const i = sOrd.indexOf(k); return i < 0 ? 1e3 : i; };
  // only a real web address becomes a button (a bare "instagram.com/x" gets https://); anything else is left out
  const netUrl = (u) => { const s = String(u || '').trim(); const t = /^https?:\/\//i.test(s) ? s : /^[\w-]+(\.[\w-]+)+(\/\S*)?$/.test(s) ? `https://${s}` : ''; return /^https?:\/\/[^\s/]+\.[a-z]{2,}(\/\S*)?$/i.test(t) ? t : ''; };
  const socials = Object.entries(v.social_links || {}).map(([k, u]) => [k, netUrl(u)]).filter(([k, u]) => SOCIAL[k] && u && !sOff.has(k)).sort((a, b) => rank(a[0]) - rank(b[0]));
  // Wi-Fi: only a card that has it set up (and whose plan includes it) gets the button
  const wf = X.wifi && X.wifi.enabled && X.wifi.ssid ? X.wifi : null;
  const hours = v.business_hours || {};
  const hasHours = DAYS.some(([d]) => hours[d]?.open);
  const media = gallery.filter((g) => ['audio', 'video', 'file'].includes(g.type) && String(g.video_url || '').startsWith('/uploads/'));
  const cats = [...new Set(gallery.filter((g) => !['audio', 'video', 'file'].includes(g.type)).map((g) => g.category).filter(Boolean))];
  const appt = v.appointment_settings || {};
  const apptOn = sec.appointments && appt.enabled && Object.values(appt.slots || {}).some((x) => x?.length);
  const currencyOf = (pr) => pr.currency_code || '';

  const linkLayout = LINK_LAYOUTS.has(layout);
  const todayHours = hours[today];
  const hoursChip = linkLayout && hasHours ? `<span class="br"></span><span class="hrs"><i class="ri-time-line"></i>${todayHours?.open ? `${L.open || 'Open'} ${t12(todayHours.from)} - ${t12(todayHours.to)}` : (L.closed || 'Closed')}</span>` : '';
  // link-card layouts: socials and custom links become one list of rich cards (icon tile, title, subtitle, chevron)
  const card = (href, icon, color, title, sub, { badge = '', featured = false } = {}) => `<a class="lcard${featured ? ' feat' : ''}" href="${url(href)}" target="_blank" rel="noopener" style="--ic:${color}"><span class="lic"><i class="${icon}"></i></span><span class="ltx"><b>${esc(title)}${badge ? `<em>${esc(badge)}</em>` : ''}</b>${sub ? `<small>${esc(sub)}</small>` : ''}</span><i class="ri-arrow-right-s-line go" aria-hidden="true"></i></a>`;
  const linkCards = linkLayout ? [
    ...(sec.social ? socials.map(([k, u]) => card(u, SOCIAL[k][0], BRAND[k] || '#f59e0b', SOCIAL[k][1], [handleOf(k, u), SOCIAL_CTA[k]].filter(Boolean).join(' \u2022 '))) : []),
    ...(sec.links ? (v.custom_links || []).map((l) => card(l.url, /^ri-[a-z0-9-]+$/.test(l.icon || '') ? l.icon : 'ri-links-line', '#f59e0b', l.label, l.desc, { badge: l.badge, featured: l.featured })) : []),
  ] : [];

  const banner = !preview && X.banner?.enabled && X.banner.title ? X.banner : null;
  const shareSheet = X.share_sheet !== false;
  const SHARE = [['whatsapp', 'ri-whatsapp-line', 'WhatsApp'], ['facebook', 'ri-facebook-circle-line', 'Facebook'], ['x', 'ri-twitter-x-line', 'X'], ['linkedin', 'ri-linkedin-box-line', 'LinkedIn'], ['telegram', 'ri-telegram-line', 'Telegram'], ['snapchat', 'ri-snapchat-line', 'Snapchat'], ['email', 'ri-mail-line', L.email], ['copy', 'ri-file-copy-line', 'Copy link']];
  const qrExt = require('../../services/qrstyle').isStyled(v.qr_settings) ? 'svg' : 'png';
  // bank / wallet accounts with one-tap copy (the number can be pasted straight into a banking app)
  const bankList = (Array.isArray(v.bank_accounts) ? v.bank_accounts : []).filter((a) => a && a.name && (a.account || a.iban));
  const bkRow = (label, val, shown) => `<div class="bk-r"><div><small>${esc(label)}</small><b dir="ltr">${esc(shown || val)}</b></div><button type="button" class="bk-cp" data-copy="${esc(val)}" data-ok="${esc(L.copied)}" aria-label="${esc(L.copy)} ${esc(label)}"><i class="ri-file-copy-line"></i><span>${esc(L.copy)}</span></button></div>`;
  const bankHtml = bankList.length ? `<div class="bks">${bankList.map((a) => `<div class="bk"><div class="bk-h"><i class="${a.kind === 'wallet' ? 'ri-smartphone-line' : 'ri-bank-line'}"></i><div><b>${esc(a.name)}</b>${a.title ? `<small>${esc(a.title)}</small>` : ''}</div></div>${a.account ? bkRow(a.kind === 'wallet' ? L.walletno : L.accno, a.account) : ''}${a.iban ? bkRow('IBAN', a.iban, a.iban.replace(/(.{4})/g, '$1 ').trim()) : ''}${a.note ? `<p class="bk-n">${esc(a.note)}</p>` : ''}</div>`).join('')}</div>` : '';
  // "Add to wallet" buttons: only when the site owner has set up the matching wallet (Admin > Settings)
  const wr = !preview && app ? require('../../services/wallet').ready(app) : { apple: false, google: false };
  const walletBtns = wr.apple || wr.google ? `<div class="wlts">${wr.apple ? `<a class="btn" href="/${alias}/wallet.pkpass"><i class="ri-apple-fill"></i>${esc(L.wallet_apple)}</a>` : ''}${wr.google ? `<a class="btn" href="/${alias}/wallet-google"><i class="ri-google-fill"></i>${esc(L.wallet_google)}</a>` : ''}</div>` : '';
  const canBuy = !preview && payMethods.length > 0;
  const termsBox = X.terms_checkbox && (v.terms_conditions || v.privacy_policy) ? `<label class="agree" style="display:flex;gap:8px;align-items:flex-start;font-size:13px;color:var(--muted);margin:2px 2px 10px"><input type="checkbox" name="accept_terms" value="1" style="width:auto;margin-top:3px"><span>I accept the ${v.terms_conditions ? `<a href="/${alias}/terms" target="_blank" rel="noopener">${L.terms}</a>` : ''}${v.terms_conditions && v.privacy_policy ? ' & ' : ''}${v.privacy_policy ? `<a href="/${alias}/privacy" target="_blank" rel="noopener">${L.privacy}</a>` : ''}</span></label>` : '';
  const paySelect = (id) => `<select name="method" id="${id}" required style="width:100%;padding:13px 16px;border-radius:14px;border:1px solid var(--line);background:var(--bg);color:var(--tx);font-family:inherit;font-size:15px;margin-bottom:10px">${payMethods.length > 1 ? '<option value="">Payment method</option>' : ''}${payMethods.map((m) => `<option value="${esc(m.id)}">${esc(m.label)}</option>`).join('')}</select>`;
  const productsHtml = sec.products && products.length ? `<section class="sec s-products">${H('products', 'ri-shopping-bag-3-line', L.products)}<div class="prods">${products.map((pr) => {
    const img = (pr.images || [])[0];
    return `<div class="prod"><div class="img">${img ? `<img src="${url(img)}" alt="${esc(pr.name)}" loading="lazy" data-lb="${url(img)}">` : ''}${(pr.images || []).length > 1 ? `<div class="dots">${pr.images.map(() => '<span></span>').join('')}</div>` : ''}</div>
    <div class="body"><b>${esc(pr.name)}</b>${pr.price !== null && pr.price !== undefined ? `<span class="price">${money(pr.price, currencyOf(pr))}</span>` : ''}${pr.in_stock === false ? `<span class="out">${L.out}</span>` : ''}
    ${pr.description ? `<p style="font-size:12px;color:var(--muted)">${esc(String(pr.description).slice(0, 110))}</p>` : ''}
    <div class="row2">${v.enable_enquiry_form ? `<button type="button" data-enq="${esc(pr.name)}">${L.enquire}</button>` : ''}${pr.product_url ? `<a class="pri" href="${url(pr.product_url)}" target="_blank" rel="noopener">${L.buy}</a>` : canBuy && pr.id && pr.price > 0 && pr.in_stock !== false ? `<button type="button" class="pri" data-buy="${Number(pr.id)}" data-name="${esc(pr.name)}" data-price="${money(pr.price, currencyOf(pr))}">${L.buy}</button>` : ''}</div></div></div>`;
  }).join('')}</div></section>` : '';

  const galleryHtml = sec.gallery && gallery.length ? `<section class="sec s-gallery">${H('gallery', 'ri-image-2-line', L.gallery)}${cats.length > 1 ? `<div class="chips" id="gcats"><button class="on" data-cat="">${L.all}</button>${cats.map((c) => `<button data-cat="${esc(c)}">${esc(c)}</button>`).join('')}</div>` : ''}<div class="gal" id="gal">${gallery.map((g) => (g.type === 'youtube' && /^[\w-]{11}$/.test(g.video_url || '')
    ? `<a class="vid" href="#" data-cat="${esc(g.category || '')}" data-yt="${esc(g.video_url)}"><img src="https://i.ytimg.com/vi/${esc(g.video_url)}/hqdefault.jpg" alt="${esc(g.caption || '')}" loading="lazy"></a>`
    : g.image ? `<a href="#" data-cat="${esc(g.category || '')}" data-lb="${url(g.image)}"><img src="${url(g.image)}" alt="${esc(g.caption || '')}" loading="lazy"></a>` : '')).join('')}</div>${media.length ? `<div class="box" style="margin-top:12px;display:grid;gap:12px">${media.map((g) => (g.type === 'audio' ? `<div><p style="font-size:13px;font-weight:600;margin-bottom:6px"><i class="ri-music-2-line"></i> ${esc(g.caption || 'Audio')}</p><audio controls preload="none" src="${url(g.video_url)}" style="width:100%"></audio></div>` : g.type === 'video' ? `<div><p style="font-size:13px;font-weight:600;margin-bottom:6px"><i class="ri-movie-2-line"></i> ${esc(g.caption || 'Video')}</p><video controls preload="none" playsinline src="${url(g.video_url)}" style="width:100%;border-radius:14px"></video></div>` : `<a href="${url(g.video_url)}" download style="display:flex;align-items:center;gap:10px;font-size:14px;font-weight:600;color:var(--tx);text-decoration:none"><i class="ri-file-download-line" style="font-size:20px;color:var(--p)"></i>${esc(g.caption || 'Download file')}</a>`)).join('')}</div>` : ''}</section>` : '';

  const embeds = [];
  if (sec.embeds && v.instagram_embed) {
    const m = String(v.instagram_embed).match(/instagram\.com\/(p|reel|tv)\/([\w-]+)/);
    if (m) embeds.push(`<div class="embed"><iframe src="https://www.instagram.com/${m[1]}/${m[2]}/embed" height="560" loading="lazy" title="Instagram"></iframe></div>`);
  }
  if (sec.embeds && v.linkedin_embed && /^urn:li:(share|ugcPost|activity):\d+$/.test(v.linkedin_embed)) embeds.push(`<div class="embed"><iframe src="https://www.linkedin.com/embed/feed/update/${esc(v.linkedin_embed)}" height="520" loading="lazy" title="LinkedIn"></iframe></div>`);
  for (const f of v.iframes || []) if (/^https:\/\//.test(f.url)) embeds.push(`<div class="embed"><iframe src="${url(f.url)}" height="360" loading="lazy" title="${esc(f.title || 'embed')}" sandbox="allow-scripts allow-same-origin allow-popups allow-forms"></iframe></div>`);

  const blocks = {
    about: sec.about && v.description ? `<section class="sec s-about">${H('about', 'ri-user-3-line', L.about)}<div class="box about">${nl2br(v.description)}</div></section>` : '',
    contact: sec.contact && contactRows.length ? `<section class="sec s-contact">${H('contact', 'ri-contacts-book-2-line', L.contact)}<div class="box list">${contactRows.map(([i, l, val, h]) => `${h ? `<a class="row" href="${url(h)}"${h.startsWith('http') ? ' target="_blank" rel="noopener"' : ''}>` : '<div class="row">'}<i class="${i}"></i><div><small>${l}</small><span>${esc(val)}</span></div>${h ? '<i class="ri-arrow-right-s-line go" aria-hidden="true"></i></a>' : '</div>'}`).join('')}</div></section>` : '',
    social: linkLayout ? '' : sec.social && socials.length ? `<section class="sec s-social">${H('social', 'ri-share-circle-line', L.social)}<div class="social">${socials.map(([k, u]) => `<a href="${url(u)}" target="_blank" rel="noopener" aria-label="${SOCIAL[k][1]}" title="${SOCIAL[k][1]}"><i class="${SOCIAL[k][0]}"></i></a>`).join('')}</div></section>` : '',
    links: linkLayout ? (linkCards.length ? `<section class="sec s-links">${titles.links ? H('links', 'ri-links-line', L.links) : ''}<div class="lcards">${linkCards.join('')}</div></section>` : '') : sec.links && (v.custom_links || []).length ? `<section class="sec s-links">${H('links', 'ri-links-line', L.links)}<div class="links">${v.custom_links.map((l) => `<a href="${url(l.url)}" target="_blank" rel="noopener"><span>${esc(l.label)}</span><i class="ri-arrow-right-up-line"></i></a>`).join('')}</div></section>` : '',
    services: sec.services && services.length ? `<section class="sec s-services">${H('services', 'ri-briefcase-4-line', L.services)}<div class="box svc">${services.map((x) => `<div class="item">${x.image ? `<img src="${url(x.image)}" alt="" loading="lazy">` : '<span class="ic" aria-hidden="true"><i class="ri-star-line"></i></span>'}<div><b>${esc(x.name)}</b>${x.description ? `<p>${esc(x.description)}</p>` : ''}${x.service_url ? `<a class="more" href="${url(x.service_url)}" target="_blank" rel="noopener">${L.readmore} &rarr;</a>` : ''}${v.enable_enquiry_form ? ` <a class="more" href="#enq" data-enq="${esc(x.name)}">${L.enquire}</a>` : ''}</div></div>`).join('')}</div></section>` : '',
    products: productsHtml,
    store: sec.store && store ? `<section class="sec s-store">${H('store', 'ri-store-2-line', 'Shop')}<a class="box" href="/s/${esc(store.url_alias)}" style="display:flex;align-items:center;gap:14px;text-decoration:none;color:var(--tx)">${store.logo || store.cover_image ? `<img src="${url(store.logo || store.cover_image)}" alt="" loading="lazy" style="width:56px;height:56px;border-radius:14px;object-fit:cover">` : '<i class="ri-store-2-line" style="font-size:30px;color:var(--p)"></i>'}<span style="flex:1;min-width:0"><b style="display:block">${esc(store.name)}</b>${store.slogan ? `<span style="font-size:13px;color:var(--muted)">${esc(store.slogan)}</span>` : ''}</span><i class="ri-arrow-right-s-line" style="font-size:22px;color:var(--muted)"></i></a></section>` : '',
    appointments: apptOn ? `<section class="sec s-appointments" id="appt-sec">${H('appointments', 'ri-calendar-event-line', L.appointment)}<div class="box appt" id="appt">
    ${appt.paid && appt.price ? `<p class="price"><i class="ri-price-tag-3-line"></i> ${esc(appt.price)} · ${appt.duration || 30} min</p>` : `<p class="price"><i class="ri-time-line"></i> ${appt.duration || 30} min</p>`}
    <div class="days" id="days"></div><div class="slots" id="slots"></div>
    <form class="enq" id="book" novalidate style="display:none">
      ${appt.by_service && services.length ? `<select name="service_name" style="width:100%;padding:12px 14px;border-radius:12px;border:1px solid var(--line);background:var(--bg);color:var(--tx);font-family:inherit"><option value="">${L.service}</option>${services.map((x) => `<option>${esc(x.name)}</option>`).join('')}</select>` : ''}
      <input name="name" placeholder="${L.name}" maxlength="120" required><input name="email" type="email" placeholder="${L.email}" maxlength="191"><input name="phone" placeholder="${L.phone}" maxlength="30">
      <textarea name="notes" rows="2" placeholder="${L.message}" maxlength="1000"></textarea>
      ${canBuy && appt.paid && Number(appt.price) > 0 ? paySelect('book-method') : ''}
      ${termsBox}
      <button class="btn" type="submit"><i class="ri-calendar-check-line"></i>${L.book}</button><div class="msg" id="book-msg"></div>
    </form></div></section>` : '',
    gallery: galleryHtml,
    testimonials: sec.testimonials && testimonials.length ? `<section class="sec s-testimonials">${H('testimonials', 'ri-chat-quote-line', L.testimonials)}<div class="tst">${testimonials.map((t) => `<div class="box"><p class="q">&ldquo;${esc(t.description)}&rdquo;</p><div class="who">${t.image ? `<img src="${url(t.image)}" alt="" loading="lazy">` : ''}${esc(t.name)}</div></div>`).join('')}</div></section>` : '',
    payments: sec.payments && bankList.length ? `<section class="sec s-payments">${H('payments', 'ri-wallet-3-line', L.payments)}${bankHtml}</section>` : '',
    blog: sec.blog && blogs.length ? `<section class="sec s-blog">${H('blog', 'ri-article-line', L.blog)}<div class="posts">${blogs.map((b) => `<a class="post" href="/${alias}/blog/${esc(b.slug)}">${b.image ? `<img src="${url(b.image)}" alt="" loading="lazy">` : ''}<div><b>${esc(b.title)}</b><small>${esc(String(b.created_at).slice(0, 10))} · ${L.readmore}</small></div></a>`).join('')}</div></section>` : '',
    embeds: embeds.length ? `<section class="sec s-embeds">${H('embeds', 'ri-play-circle-line', L.videos)}<div style="display:grid;gap:12px">${embeds.join('')}</div></section>` : '',
    map: sec.map && v.location_embed && /^https:\/\/(www\.)?google\.[a-z.]+\/maps\/embed/.test(v.location_embed) ? `<section class="sec s-map">${H('map', 'ri-map-2-line', L.location)}<div class="embed"><iframe src="${url(v.location_embed)}" height="260" loading="lazy" referrerpolicy="no-referrer-when-downgrade" title="map"></iframe></div></section>` : '',
    hours: sec.hours && hasHours ? `<section class="sec s-hours">${H('hours', 'ri-time-line', L.hours)}<div class="box hours">${days.map(([d, label]) => `<div class="d${d === today ? ' today' : ''}"><span>${label}</span><span>${hours[d]?.open ? `${esc(hours[d].from)} - ${esc(hours[d].to)}` : L.closed}</span></div>`).join('')}</div></section>` : '',
    qr: sec.qr && v.show_qr_code ? `<section class="sec s-qr">${H('qr', 'ri-qr-code-line', L.qr)}<div class="box qr"><img src="/${alias}/qr.${qrExt}" alt="QR code" loading="lazy" width="120" height="120"><div><p>${L.scan}</p><a class="btn" style="margin-top:10px" href="/${alias}/qr.${qrExt}" download="${alias}-qr.${qrExt}"><i class="ri-download-line"></i>${L.download}</a></div></div>${walletBtns}</section>` : '',
    enquiry: sec.enquiry && v.enable_enquiry_form ? `<section class="sec s-enquiry" id="enq-sec">${H('enquiry', 'ri-mail-send-line', L.touch)}<div class="box"><form class="enq" id="enq" novalidate>
    <input name="name" placeholder="${L.name}" maxlength="120" required>
    <input name="email" type="email" placeholder="${L.email}" maxlength="191">
    <input name="phone" placeholder="${L.phone}" maxlength="30">
    <input name="product_name" id="enq-about" type="hidden">
    <textarea name="message" rows="3" placeholder="${L.message}" maxlength="2000" required></textarea>
    ${v.enquiry_attachment ? `<label style="font-size:13px;color:var(--muted)">${L.attach}<input name="attachment" type="file" accept="image/*,application/pdf" style="margin-top:6px"></label>` : ''}
    <input name="website" tabindex="-1" autocomplete="off" style="position:absolute;left:-9999px" aria-hidden="true">
    ${termsBox}
    <button class="btn" type="submit"><i class="ri-send-plane-line"></i>${L.send}</button><div class="msg" id="enq-msg"></div>
  </form></div></section>` : '',
  };
  // multi-page menu / catalogue: a card (link layouts) or button that opens the full-screen page viewer
  const menuPages = (Array.isArray(v.menu_pages) ? v.menu_pages : []).filter((u) => /^(\/uploads\/|\/brand\/|https:\/\/)/.test(u));
  const menuTitle = esc(String(v.menu_title || 'View Full Menu').slice(0, 80));
  const menuSub = esc(String(v.menu_desc || '').slice(0, 120));
  const pagesLabel = `${menuPages.length} ${menuPages.length === 1 ? 'page' : 'pages'}`;
  blocks.menu = sec.menu && menuPages.length ? (linkLayout
    ? `<section class="sec s-menu">${titles.menu ? H('menu', 'ri-book-open-line', 'Menu') : ''}<div class="lcards"><a class="lcard feat" href="#menu" data-menu style="--ic:var(--p)"><span class="lic"><i class="ri-book-open-line"></i></span><span class="ltx"><b>${menuTitle}<em>${pagesLabel}</em></b>${menuSub ? `<small>${menuSub}</small>` : ''}</span><i class="ri-arrow-right-s-line go" aria-hidden="true"></i></a></div></section>`
    : `<section class="sec s-menu">${H('menu', 'ri-book-open-line', 'Menu')}<div class="links"><a href="#menu" data-menu><span>${menuTitle}<small style="display:block;font-weight:500;opacity:.7;font-size:12.5px">${menuSub || pagesLabel}</small></span><i class="ri-book-open-line"></i></a></div></section>`) : '';
  const menuViewer = menuPages.length ? `<div class="mv" id="mv" role="dialog" aria-modal="true" aria-label="${menuTitle}"><div class="mv-bar"><b>${menuTitle}</b><span id="mvc"></span><button class="mv-x" type="button" aria-label="Close">&times;</button></div><div class="mv-track" id="mvt">${menuPages.map((pg, i) => `<div class="mv-s"><img src="${url(pg)}" alt="Page ${i + 1}" loading="lazy" draggable="false"></div>`).join('')}</div><button class="mv-n prev" type="button" aria-label="Previous page"><i class="ri-arrow-left-s-line"></i></button><button class="mv-n next" type="button" aria-label="Next page"><i class="ri-arrow-right-s-line"></i></button></div>` : '';
  // owner's drag-and-drop order; sections it doesn't mention keep their default place at the end
  const order = [...new Set([...(Array.isArray(v.section_order) ? v.section_order : []).filter((k) => Object.hasOwn(blocks, k)), ...(linkLayout ? ['links', 'menu'] : []), ...Object.keys(blocks).flatMap((k) => (k === 'menu' ? [] : k === 'links' ? ['links', 'menu'] : [k]))])];
  const ordered = order.map((k) => blocks[k]).filter(Boolean).join('\n');

  // quick-action bar. Social layouts get a floating action stack with WhatsApp as the main button; others keep the pill
  const fab = SOCIAL_LAYOUTS.has(layout);
  const sl = v.social_links || {};
  const sBtn = (href, label, icon, cls = '', ext = true) => `<a ${cls ? `class="${cls}" ` : ''}href="${href}"${ext ? ' target="_blank" rel="noopener"' : ''} aria-label="${label}"><i class="${icon}"></i></a>`;
  const bar = BAR_LAYOUTS.has(layout);
  const stickyBar = bar
    ? `<nav class="sticky stk-bar" aria-label="Quick actions">${phone ? sBtn(`tel:${esc(phone)}`, L.call, 'ri-phone-fill', '', false).replace('</a>', `<span>${L.call}</span></a>`) : ''}${wa ? sBtn(url(wa), 'WhatsApp', 'ri-whatsapp-fill', 'wa').replace('</a>', `<span>${L.whatsapp}</span></a>`) : ''}${mapHref ? sBtn(url(mapHref), L.directions, 'ri-map-pin-2-fill').replace('</a>', `<span>${L.directions}</span></a>`) : ''}${sBtn(`/${alias}/contact.vcf`, L.save, 'ri-user-add-fill', 'main', false).replace('data-save', '').replace('</a>', `<span>${L.save}</span></a>`).replace('<a ', '<a data-save ')}</nav>`
    : fab
    ? `<nav class="sticky stk-fab stk-${layout}" aria-label="Quick actions"><a class="main" href="/${alias}/contact.vcf" data-save aria-label="${L.save}"><i class="ri-user-add-fill"></i></a>${sl.instagram ? sBtn(url(sl.instagram), 'Instagram', 'ri-instagram-line', 'ig') : ''}${sl.telegram ? sBtn(url(sl.telegram), 'Telegram', 'ri-telegram-fill', 'tg') : ''}${v.email ? sBtn(`mailto:${esc(v.email)}`, L.email, 'ri-mail-fill', '', false) : ''}${phone ? sBtn(`tel:${esc(phone)}`, L.call, 'ri-phone-fill', '', false) : ''}${wa ? sBtn(url(wa), 'WhatsApp', 'ri-whatsapp-fill', 'wa') : ''}</nav>`
    : `<nav class="sticky" aria-label="Quick actions">${phone ? `<a href="tel:${esc(phone)}" aria-label="${L.call}"><i class="ri-phone-fill"></i></a>` : ''}${wa ? `<a href="${url(wa)}" target="_blank" rel="noopener" aria-label="WhatsApp"><i class="ri-whatsapp-fill"></i></a>` : ''}<a class="main" href="/${alias}/contact.vcf" data-save aria-label="${L.save}"><i class="ri-user-add-fill"></i></a>${v.email ? `<a href="mailto:${esc(v.email)}" aria-label="${L.email}"><i class="ri-mail-fill"></i></a>` : ''}<button type="button" data-share aria-label="${L.share}"><i class="ri-share-forward-fill"></i></button></nav>`;

  // signature designs build their own header and decide how the sections are laid out (signature.js)
  const installBtn = v.pwa_enable ? `<button class="install" id="install" type="button"><i class="ri-download-cloud-2-line"></i>${L.install}</button>` : '';
  const sig = signature.ARCH[layout] ? signature.build({ layout, v, L, alias, fullName, initials, phone, wa, mapHref, socials, SOCIAL, BRAND, blocks, order, HEAD, sec, hasHours, todayHours, t12, services, gallery, testimonials, link, appName: app.app_name, install: installBtn }) : null;
  // the Add to contact button at the bottom; a design whose own bottom bar already has a labelled save button keeps that one
  const dockSaves = !!(sig && sig.dock && (sig.dock.includes('tp-dock') || (v.sticky_bar !== false && OWN_SAVE_BAR.has(layout) && sig.dock.includes(`>${L.save}<`))));
  const addBar = dockSaves || SOCIAL_ONLY.has(layout) ? '' : `<a class="addbar" href="/${alias}/contact.vcf" data-save aria-label="${L.add || L.save}"><i class="ri-user-add-fill"></i>${L.add || L.save}</a>`;


  // one Add to contact button only: the sticky one; the copy inside the page is dropped
  const dropSave = (h) => (addBar ? h.replace(/<a\b[^>]*(?:\bid="save"|contact\.vcf)[^>]*>[\s\S]*?<\/a>/g, '') : h);
  const html = `<!doctype html>
<html lang="${esc(th.lang)}" dir="${th.dir}">
<head>
${headTags({ v, th, title, desc: v.meta_description || v.description || v.occupation, link, appUrl, nonce })}
</head>
<body>
<main class="wrap l-${layout}${linkLayout ? ' lk' : ''} ${th.dark ? 'is-dark' : 'is-light'}${th.lowp ? ' lowp' : ''} ${v.profile_image ? 'has-av' : 'no-av'}${v.cover_image || (v.cover_type && v.cover_type !== 'image') ? ' has-cov' : ''}${th.cls ? ` ${th.cls}` : ''}${preview?.still ? ' pv-still' : ''}"${th.radius ? ` style="--r:${th.radius}"` : ''}>
  ${sig ? (dockSaves ? sig.main.replace(/<a\b[^>]*(?:\bid="save"|contact\.vcf)[^>]*>[\s\S]*?<\/a>/g, '') : dropSave(sig.main)) : `<header class="hero">
    ${cover}
    <div class="deco" aria-hidden="true"><span>${esc(initials)}</span></div>
    <div class="hero-main">
      <div class="av">${v.profile_image ? `<img class="avatar" src="${url(v.profile_image)}" alt="${esc(fullName)}" width="140" height="140" fetchpriority="high">` : `<div class="avatar ph" aria-hidden="true">${esc(initials)}</div>`}</div>
      <div class="id">
        <div class="id-text">
          <h1 class="name">${esc(fullName)}${v.is_verified ? '<i class="ri-checkbox-circle-fill" title="Verified"></i>' : ''}</h1>
          ${v.occupation || v.job_title ? `<p class="role">${esc(v.job_title || v.occupation)}</p>` : ''}
          ${v.company || v.location || (hasHours && linkLayout) ? `<div class="meta">${v.company ? `<span class="company"><i class="ri-building-line"></i>${esc(v.company)}</span>` : ''}${v.location ? `<span class="loc"><i class="ri-map-pin-line"></i>${esc(v.location)}</span>` : ''}${hoursChip}</div>` : ''}
        </div>
      </div>
    </div>
  </header>

  <nav class="actions" aria-label="Contact">
    ${phone ? `<a class="act" href="tel:${esc(phone)}"><i class="ri-phone-line"></i><span>${L.call}</span></a>` : ''}
    ${v.email ? `<a class="act" href="mailto:${esc(v.email)}"><i class="ri-mail-line"></i><span>${L.email}</span></a>` : ''}
    ${wa ? `<a class="act" href="${url(wa)}" target="_blank" rel="noopener"><i class="ri-whatsapp-line"></i><span>${L.whatsapp}</span></a>` : ''}
    ${mapHref ? `<a class="act" href="${url(mapHref)}" target="_blank" rel="noopener"><i class="ri-map-pin-2-line"></i><span>${L.directions}</span></a>` : ''}
    <button class="act" type="button" id="share"><i class="ri-share-line"></i><span>${L.share}</span></button>
  </nav>
  ${addBar ? '' : `<a class="save" id="save" href="/${alias}/contact.vcf"><i class="ri-user-add-line"></i>${L.save}</a>`}
  ${v.pwa_enable ? `<button class="install" id="install" type="button"><i class="ri-download-cloud-2-line"></i>${L.install}</button>` : ''}

  ${ordered}`}

  ${footer(v, app, appUrl, L, pages)}
  <div style="height:${(v.sticky_bar !== false && (!sig || sig.dock) ? 70 : 0) + (addBar ? 70 : 10)}px"></div>
</main>

${addBar}
${sig ? dropSave(sig.dock) : v.sticky_bar !== false ? dropSave(stickyBar) : ''}

${menuViewer}
<div class="lb" id="lb"><button class="x" type="button" aria-label="Close">&times;</button><div id="lbc"></div></div>
${v.ask_before_contact ? `<div class="modal" id="askm"><div class="sheet"><h4>${L.save}</h4><p>${L.details}</p><form id="ask"><input name="name" placeholder="${L.name}" required maxlength="120"><input name="email" type="email" placeholder="${L.email}" maxlength="191"><input name="phone" placeholder="${L.phone}" maxlength="30"><button class="btn" type="submit">${L.continue}</button></form></div></div>` : ''}
${wf && !WIFI_ONLY.has(layout) ? `<button type="button" class="wifi-fab" id="wfb" aria-label="${L.wifi}"><i class="ri-wifi-line" aria-hidden="true"></i><span>${L.wifi}</span></button>
<div class="modal" id="wfm"><div class="sheet" style="text-align:center"><h4>${L.wifi}</h4><p style="margin:0 0 4px;color:var(--muted)">${L.wifi_network}</p><p style="margin:0 0 12px;font-weight:700;font-size:18px;overflow-wrap:anywhere">${esc(wf.ssid)}</p><img src="/${alias}/wifi.svg" alt="${L.wifi}" width="200" height="200" style="width:200px;height:200px;border-radius:16px;background:#fff;padding:8px"><p style="margin:10px 0 12px;font-size:13px;color:var(--muted)">${L.wifi_scan}</p>${wf.security === 'nopass' ? `<p style="font-weight:600">${L.wifi_open}</p>` : `<div style="display:flex;align-items:center;justify-content:center;gap:8px;margin-bottom:6px"><code id="wfp" style="padding:9px 12px;border-radius:12px;background:var(--chip);font-size:15px;overflow-wrap:anywhere">${esc(wf.password)}</code><button type="button" class="btn" id="wfc" style="width:auto;padding:9px 14px"><i class="ri-file-copy-line" aria-hidden="true"></i> ${L.wifi_copy}</button></div>`}</div></div>` : ''}
${banner ? `<div class="modal" id="bnm"><div class="sheet" style="text-align:center"><h4>${esc(banner.title)}</h4>${banner.text ? `<p>${esc(banner.text)}</p>` : ''}${banner.url ? `<a class="btn" href="${url(banner.url)}" target="_blank" rel="noopener">${esc(banner.button || 'Open')}</a>` : ''}<button type="button" id="bnx" style="margin-top:10px;background:none;border:0;color:var(--muted);font-family:inherit;font-size:13px;cursor:pointer">Close</button></div></div>` : ''}
${shareSheet ? `<div class="modal" id="shm"><div class="sheet"><h4>${L.share}</h4><div style="display:grid;grid-template-columns:repeat(4,1fr);gap:10px;margin:12px 0 4px">${SHARE.map(([k, ic, lb]) => `<a href="#" data-sh="${k}" style="display:grid;justify-items:center;gap:6px;font-size:11px;color:var(--tx);text-decoration:none"><i class="${ic}" style="font-size:26px;color:var(--p)"></i>${lb}</a>`).join('')}</div></div></div>` : ''}
${canBuy ? `<div class="modal" id="buym"><div class="sheet" style="max-height:92vh;overflow:auto"><h4 id="buy-t"></h4><p id="buy-p"></p><form id="buy" novalidate><input type="hidden" name="product_id"><input name="customer_name" placeholder="${L.name}" required maxlength="120"><input name="customer_email" type="email" placeholder="${L.email}" maxlength="191"><input name="customer_phone" placeholder="${L.phone}" maxlength="30"><input name="customer_address" placeholder="Address" maxlength="500"><label style="display:block;font-size:12px;color:var(--muted);margin:2px 4px 4px">Quantity</label><input name="quantity" type="number" min="1" max="99" value="1" aria-label="Quantity">${paySelect('buy-method')}<button class="btn" type="submit">${L.buy}</button><div class="msg" id="buy-msg"></div></form></div></div>` : ''}
${v.newsletter_popup ? `<div class="modal" id="nlm"><div class="sheet"><h4>${L.newsletter}</h4><p>${L.newsletter_text}</p><form id="nl"><input name="email" type="email" placeholder="${L.email}" required maxlength="191"><button class="btn" type="submit">${L.subscribe}</button><div class="msg" id="nl-msg"></div></form></div></div>` : ''}
<div class="toast" id="toast"></div>
<script nonce="${nonce}">
(function(){
  ${preview ? "try{var pk='pv_scroll';var py=+sessionStorage.getItem(pk)||0;if(py)window.scrollTo(0,py);window.addEventListener('scroll',function(){sessionStorage.setItem(pk,window.scrollY)},{passive:true})}catch(e){}" : ''}
  var A=${js(v.url_alias)},API='/api/public/vcards/'+encodeURIComponent(A),WFDONE=${js(L.wifi_copied)},WFSTEPS=${js(L.wifi_steps)};
  var $=function(s){return document.querySelector(s)},$$=function(s){return Array.prototype.slice.call(document.querySelectorAll(s))};
  ${sig ? sig.script : ''}
  /* the floating quick-actions bar steps aside while a form field or the QR download button is under it, so it never covers them */
  (function(){var bars=$$('nav[aria-label="Quick actions"]').filter(function(n){return getComputedStyle(n).position==='fixed'});if(!bars.length||!('IntersectionObserver' in window))return;
    var under=[],io=null,H=96;
    function apply(){var hide=under.length>0;bars.forEach(function(b){b.style.transition='opacity .2s';b.style.opacity=hide?'0':'';b.style.pointerEvents=hide?'none':''})}
    function mark(el,on){var i=under.indexOf(el);if(on&&i<0)under.push(el);if(!on&&i>=0)under.splice(i,1)}
    function watch(){if(io)io.disconnect();under=[];io=new IntersectionObserver(function(es){es.forEach(function(e){mark(e.target,e.isIntersecting)});apply()},{rootMargin:'-'+Math.max(0,window.innerHeight-H)+'px 0px 0px 0px',threshold:0});
      $$('.s-qr,.s-qr a,.s-qr button,form input,form textarea,form select,form button').forEach(function(el){io.observe(el)})}
    watch();window.addEventListener('resize',watch);
    document.addEventListener('focusin',function(e){if(/INPUT|TEXTAREA|SELECT/.test(e.target.tagName)){mark(e.target,true);apply()}});
    document.addEventListener('focusout',function(e){mark(e.target,false);apply()})})();
  var t=$('#toast');function toast(m){t.textContent=m;t.classList.add('show');setTimeout(function(){t.classList.remove('show')},2400)}
  function post(u,body,isForm){return fetch(u,{method:'POST',headers:isForm?{'X-Requested-With':'XMLHttpRequest'}:{'Content-Type':'application/json','X-Requested-With':'XMLHttpRequest'},body:isForm?body:JSON.stringify(body)}).then(function(r){return r.json().then(function(j){return{ok:r.ok,j:j}})})}
  var SHARE_TITLE=${js(fullName)},SHARE_URL=${js(link)};
  function share(){var d={title:SHARE_TITLE,url:SHARE_URL};var sm=document.getElementById('shm');if(sm){sm.classList.add('show');return}if(navigator.share){navigator.share(d).catch(function(){})}else if(navigator.clipboard){navigator.clipboard.writeText(d.url).then(function(){toast('Link copied')})}}
  $('#share').addEventListener('click',share);$$('[data-share]').forEach(function(b){b.addEventListener('click',share)});
  var cv=$('#cv'),mu=$('#mute');if(cv&&mu)mu.addEventListener('click',function(){cv.muted=!cv.muted;mu.innerHTML=cv.muted?'<i class="ri-volume-mute-line"></i>':'<i class="ri-volume-up-line"></i>'});
  /* lightbox */
  var lb=$('#lb'),lbc=$('#lbc');function openLb(h){lbc.innerHTML=h;lb.classList.add('show')}
  lb.addEventListener('click',function(e){if(e.target===lb||e.target.classList.contains('x')){lb.classList.remove('show');lbc.innerHTML=''}});
  $$('[data-lb]').forEach(function(a){a.addEventListener('click',function(e){e.preventDefault();var i=document.createElement('img');i.src=a.getAttribute('data-lb');lbc.innerHTML='';lbc.appendChild(i);lb.classList.add('show')})});
  $$('[data-yt]').forEach(function(a){a.addEventListener('click',function(e){e.preventDefault();var id=a.getAttribute('data-yt');if(!/^[\\w-]{11}$/.test(id))return;openLb('<iframe src="https://www.youtube-nocookie.com/embed/'+id+'?autoplay=1" allow="autoplay; encrypted-media; fullscreen" allowfullscreen></iframe>')})});
  $$('#gcats button').forEach(function(b){b.addEventListener('click',function(){$$('#gcats button').forEach(function(x){x.classList.remove('on')});b.classList.add('on');var c=b.getAttribute('data-cat');$$('#gal a').forEach(function(a){a.style.display=!c||a.getAttribute('data-cat')===c?'':'none'})})});
  /* enquiry */
  var f=$('#enq');
  $$('[data-enq]').forEach(function(b){b.addEventListener('click',function(e){e.preventDefault();if(!f)return;$('#enq-about').value=b.getAttribute('data-enq');var m=f.querySelector('textarea');if(!m.value)m.value=b.getAttribute('data-enq')+': ';f.scrollIntoView({behavior:'smooth',block:'center'});m.focus()})});
  if(f)f.addEventListener('submit',function(e){e.preventDefault();var m=$('#enq-msg'),b=f.querySelector('button');var fd=new FormData(f);
    if(!fd.get('name')||!fd.get('message')){m.textContent='Please fill in your name and message.';return}var ag=f.querySelector('[name=accept_terms]');if(ag&&!ag.checked){m.textContent='Please accept the terms first.';return}b.disabled=true;
    post(API+'/enquiry',fd,true).then(function(x){var er=x.j&&x.j.errors?Object.keys(x.j.errors).map(function(k){return x.j.errors[k]})[0]:'';m.textContent=er||x.j.message||'';if(x.ok)f.reset()}).catch(function(){m.textContent='Could not send, please try again.'}).finally(function(){b.disabled=false})});
  /* ask details before saving contact */
  var askm=$('#askm');if(askm){var go=function(e){e.preventDefault();askm.classList.add('show')};var sv=$('#save');if(sv)sv.addEventListener('click',go);$$('[data-save]').forEach(function(a){a.addEventListener('click',go)});
    askm.addEventListener('click',function(e){if(e.target===askm)askm.classList.remove('show')});
    $('#ask').addEventListener('submit',function(e){e.preventDefault();var d=Object.fromEntries(new FormData(e.target));d.message='Downloaded the contact card';post(API+'/enquiry',d).finally(function(){askm.classList.remove('show');location.href='/'+A+'/contact.vcf'})})}
  /* newsletter popup */
  var nlm=$('#nlm');if(nlm){try{if(!sessionStorage.getItem('nl_'+A))setTimeout(function(){nlm.classList.add('show');sessionStorage.setItem('nl_'+A,'1')},8000)}catch(e){}
    nlm.addEventListener('click',function(e){if(e.target===nlm)nlm.classList.remove('show')});
    $('#nl').addEventListener('submit',function(e){e.preventDefault();post(API+'/subscribe',Object.fromEntries(new FormData(e.target))).then(function(x){$('#nl-msg').textContent=x.j.message||'';if(x.ok)setTimeout(function(){nlm.classList.remove('show')},1200)})})}
  /* banner */
  var bnm=$('#bnm');if(bnm){try{if(!sessionStorage.getItem('bn_'+A))setTimeout(function(){bnm.classList.add('show');sessionStorage.setItem('bn_'+A,'1')},1500)}catch(e){}
    bnm.addEventListener('click',function(e){if(e.target===bnm||e.target.id==='bnx')bnm.classList.remove('show')})}
  /* copy bank / wallet numbers */
  $$('[data-copy]').forEach(function(b){b.addEventListener('click',function(){var val=b.getAttribute('data-copy')||'';var ok=function(){toast(b.getAttribute('data-ok')||'Copied');b.classList.add('done');setTimeout(function(){b.classList.toggle('done',false)},1600)};
    var fb=function(){var ta=document.createElement('textarea');ta.value=val;ta.setAttribute('readonly','');ta.style.cssText='position:fixed;top:0;left:0;opacity:0';document.body.appendChild(ta);ta.select();ta.setSelectionRange(0,val.length);var done=false;try{done=document.execCommand('copy')}catch(e){}ta.parentNode.removeChild(ta);if(done)ok();else toast(val)};
    if(navigator.clipboard&&window.isSecureContext)navigator.clipboard.writeText(val).then(ok,fb);else fb()})});
  /* share sheet */
  var wfm=$('#wfm');if(wfm){$('#wfb').addEventListener('click',function(){var ios=/iPad|iPhone|iPod/.test(navigator.userAgent)||(navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1);if(ios){location.href='/'+A+'/wifi.mobileconfig';setTimeout(function(){wfm.classList.add('show')},1500)}else{wfm.classList.add('show');var pw=$('#wfp');if(pw){var ok=function(){toast(WFSTEPS)};if(navigator.clipboard&&navigator.clipboard.writeText)navigator.clipboard.writeText(pw.textContent).then(ok,function(){})}}});wfm.addEventListener('click',function(e){if(e.target===wfm)wfm.classList.remove('show')});var wfc=$('#wfc');if(wfc)wfc.addEventListener('click',function(){var p=$('#wfp').textContent;var done=function(){toast(WFDONE)};if(navigator.clipboard&&navigator.clipboard.writeText)navigator.clipboard.writeText(p).then(done,done);else{var r=document.createRange();r.selectNode($('#wfp'));var sel=getSelection();sel.removeAllRanges();sel.addRange(r);try{document.execCommand('copy')}catch(e){}done()}})}
  var shm=$('#shm');if(shm){shm.addEventListener('click',function(e){if(e.target===shm)shm.classList.remove('show')});
    $$('[data-sh]').forEach(function(a){a.addEventListener('click',function(e){e.preventDefault();var u=encodeURIComponent(SHARE_URL),t=encodeURIComponent(SHARE_TITLE),k=a.getAttribute('data-sh'),h={whatsapp:'https://wa.me/?text='+t+'%20'+u,facebook:'https://www.facebook.com/sharer/sharer.php?u='+u,x:'https://twitter.com/intent/tweet?text='+t+'&url='+u,linkedin:'https://www.linkedin.com/sharing/share-offsite/?url='+u,telegram:'https://t.me/share/url?url='+u+'&text='+t,snapchat:'https://www.snapchat.com/scan?attachmentUrl='+u,email:'mailto:?subject='+t+'&body='+u}[k];
      if(k==='copy'){if(navigator.clipboard)navigator.clipboard.writeText(SHARE_URL).then(function(){toast('Link copied')});shm.classList.remove('show');return}
      window.open(h,'_blank','noopener');shm.classList.remove('show')})})}
  /* buy a product */
  var buym=$('#buym');if(buym){var bf=$('#buy');buym.addEventListener('click',function(e){if(e.target===buym)buym.classList.remove('show')});
    $$('[data-buy]').forEach(function(b){b.addEventListener('click',function(){bf.reset();bf.product_id.value=b.getAttribute('data-buy');$('#buy-t').textContent=b.getAttribute('data-name');$('#buy-p').textContent=b.getAttribute('data-price');$('#buy-msg').textContent='';buym.classList.add('show')})});
    bf.addEventListener('submit',function(e){e.preventDefault();var d=Object.fromEntries(new FormData(bf)),m=$('#buy-msg'),bt=bf.querySelector('button');
      if(!d.customer_name){m.textContent='Name is required';return}if(!d.customer_email&&!d.customer_phone){m.textContent='Please leave an e-mail address or phone number';return}if(!d.method){m.textContent='Payment method is required';return}
      bt.disabled=true;post(API+'/orders',d).then(function(x){if(x.ok&&x.j.pay_url){location.href=x.j.pay_url;return}var er=x.j.errors?Object.values(x.j.errors)[0]:'';m.textContent=(er||x.j.message||'')+(x.j.guide?' '+String(x.j.guide).replace(/<[^>]+>/g,' '):'');if(x.ok)bf.reset()}).catch(function(){m.textContent='Could not place the order, please try again.'}).finally(function(){bt.disabled=false})})}
  try{var oq=new URLSearchParams(location.search),os=oq.get('order');if(os){var on=oq.get('no')||'';setTimeout(function(){toast(os==='paid'?'Payment received. Order '+on+' confirmed.':os==='cancelled'?'Payment cancelled.':'Order '+on+' saved. Payment not confirmed yet.')},600);history.replaceState(null,'',location.pathname)}}catch(e){}
  /* appointments */
  var ap=$('#appt');if(ap){var sel={date:null,slot:null},days=$('#days'),slots=$('#slots'),book=$('#book'),W=['sun','mon','tue','wed','thu','fri','sat'],AV=${js(Object.fromEntries(Object.entries(appt.slots || {}).map(([d, x]) => [d, (x || []).length > 0])))},BL=${js(appt.blocked || [])};
    for(var i=0;i<21;i++){(function(i){var d=new Date();d.setDate(d.getDate()+i);var iso=d.getFullYear()+'-'+('0'+(d.getMonth()+1)).slice(-2)+'-'+('0'+d.getDate()).slice(-2);var b=document.createElement('button');b.type='button';b.className='day';b.innerHTML='<small>'+d.toLocaleDateString(undefined,{weekday:'short'})+'</small><b>'+d.getDate()+'</b>';b.disabled=!AV[W[d.getDay()]]||BL.indexOf(iso)>-1;
      b.addEventListener('click',function(){$$('.day').forEach(function(x){x.classList.remove('on')});b.classList.add('on');sel.date=iso;sel.slot=null;book.style.display='none';slots.innerHTML='...';
        fetch(API+'/slots?date='+iso).then(function(r){return r.json()}).then(function(j){slots.innerHTML='';if(!j.data||!j.data.length){slots.textContent=${js(L.noslots)};return}
          j.data.forEach(function(s){var sb=document.createElement('button');sb.type='button';sb.className='slot';sb.textContent=s.from+' - '+s.to;sb.addEventListener('click',function(){$$('.slot').forEach(function(x){x.classList.remove('on')});sb.classList.add('on');sel.slot=s;book.style.display='grid'});slots.appendChild(sb)})})});days.appendChild(b)})(i)}
    book.addEventListener('submit',function(e){e.preventDefault();var d=Object.fromEntries(new FormData(book));if(!d.name||!sel.slot)return;var ag2=book.querySelector('[name=accept_terms]');if(ag2&&!ag2.checked){$('#book-msg').textContent='Please accept the terms first.';return}d.date=sel.date;d.from_time=sel.slot.from;d.to_time=sel.slot.to;var bt=book.querySelector('button');bt.disabled=true;
      post(API+'/appointments',d).then(function(x){if(x.ok&&x.j.pay_url){location.href=x.j.pay_url;return}var er=x.j.errors?Object.values(x.j.errors)[0]:'';$('#book-msg').textContent=(er||x.j.message||'')+(x.j.guide?' '+String(x.j.guide).replace(/<[^>]+>/g,' '):'');if(x.ok){book.reset();book.style.display='none';slots.innerHTML=''}}).finally(function(){bt.disabled=false})})}
  /* menu viewer */
  var mv=$('#mv');if(mv){var mt=$('#mvt'),mc=$('#mvc'),sl=$$('.mv-s'),n=sl.length;
    var cur=0;function mpos(){cur=Math.round(mt.scrollLeft/Math.max(1,mt.clientWidth));mc.textContent=(cur+1)+' / '+n;return cur}
    function mgo(i){i=Math.max(0,Math.min(n-1,i));cur=i;mc.textContent=(i+1)+' / '+n;mt.scrollTo({left:i*mt.clientWidth,behavior:'smooth'})}
    function mclose(){mv.classList.remove('show');document.body.style.overflow='';sl.forEach(function(x){x.classList.remove('z')})}
    mt.addEventListener('scroll',mpos);
    $$('[data-menu]').forEach(function(a){a.addEventListener('click',function(e){e.preventDefault();mv.classList.add('show');document.body.style.overflow='hidden';mt.scrollLeft=0;cur=0;mpos()})});
    $('.mv-x').addEventListener('click',mclose);$('.mv-n.prev').addEventListener('click',function(){mgo(cur-1)});$('.mv-n.next').addEventListener('click',function(){mgo(cur+1)});
    sl.forEach(function(x){x.addEventListener('click',function(e){if(e.target.tagName==='IMG')x.classList.toggle('z')})});
    document.addEventListener('keydown',function(e){if(!mv.classList.contains('show'))return;if(e.key==='Escape')mclose();else if(e.key==='ArrowRight')mgo(cur+1);else if(e.key==='ArrowLeft')mgo(cur-1)})}
  ${preview ? '' : `  /* analytics: anonymous taps on contact buttons and links (saves are counted by the server when the .vcf is downloaded) */
  (function(){var last={};function send(t,l){var k=t+'|'+l,n=Date.now();if(last[k]&&n-last[k]<4000)return;last[k]=n;try{fetch('/api/public/vcards/'+encodeURIComponent(A)+'/event',{method:'POST',keepalive:true,headers:{'Content-Type':'application/json','X-Requested-With':'XMLHttpRequest'},body:JSON.stringify({type:t,label:l})}).catch(function(){})}catch(e){}}
    var SOC=['facebook','instagram','twitter','x.com','linkedin','youtube','youtu.be','tiktok','pinterest','snapchat','reddit','threads','telegram','t.me','discord','github','dribbble','behance'];
    document.addEventListener('click',function(e){var a=e.target.closest&&e.target.closest('a[href],button');if(!a)return;var h=(a.getAttribute('href')||'').toLowerCase();
      if(a.id==='share'||a.hasAttribute('data-share'))return send('share','');
      if(h.indexOf('tel:')===0)return send('call','');if(h.indexOf('mailto:')===0)return send('email','');
      if(h.indexOf('wa.me')>-1||h.indexOf('whatsapp.com')>-1)return send('whatsapp','');
      if(h.indexOf('maps.google')>-1||h.indexOf('google.com/maps')>-1||h.indexOf('goo.gl/maps')>-1||h.indexOf('maps.app')>-1)return send('map','');
      if(h.indexOf('http')!==0||h.indexOf('/contact.vcf')>-1)return;
      var box=a.closest('.social,.lcards,.links,.pays,.stk-fab,.x-socs,.x-sats,.x-hl');if(!box)return;
      var label=(a.getAttribute('aria-label')||a.getAttribute('title')||(a.querySelector('b,span')||a).textContent||'').replace(/\\s+/g,' ').trim().slice(0,60);
      var social=SOC.some(function(d){return h.indexOf(d)>-1});send(social?'social':'link',label)})})();
  `}
  /* PWA */
  ${v.pwa_enable ? `if('serviceWorker' in navigator)navigator.serviceWorker.register('/sw.js').catch(function(){});var dp,ib=$('#install');window.addEventListener('beforeinstallprompt',function(e){e.preventDefault();dp=e;if(ib)ib.style.display='flex'});if(ib)ib.addEventListener('click',function(){if(!dp)return;dp.prompt();dp.userChoice.finally(function(){ib.style.display='none';dp=null})});window.addEventListener('appinstalled',function(){if(ib)ib.style.display='none'});` : ''}
})();
</script>
</body>
</html>`;
  return html;
}

/** Sub pages of a vCard: blog post, custom page, terms, privacy */
function renderSubPage({ v, template, app, appUrl, nonce, title, bodyHtml, image, date }) {
  const th = themeOf(v, template, app);
  const link = `${appUrl}/${v.url_alias}`;
  return `<!doctype html>
<html lang="${esc(th.lang)}" dir="${th.dir}"><head>
${headTags({ v, th, title: `${title} - ${[v.first_name, v.last_name].filter(Boolean).join(' ') || v.name}`, desc: v.meta_description || v.description, link, appUrl, nonce })}
</head><body><main class="wrap l-${th.layout} ${th.dark ? 'is-dark' : 'is-light'}${th.cls ? ` ${th.cls}` : ''}">
<div class="page-body"><a class="backlink" href="/${esc(v.url_alias)}"><i class="ri-arrow-left-line"></i>${th.L.back}</a>
${image ? `<img src="${url(image)}" alt="" style="width:100%;aspect-ratio:16/9;object-fit:cover;border-radius:18px;margin-top:16px">` : ''}
<h1>${esc(title)}</h1>${date ? `<p style="color:var(--muted);font-size:13px;margin:-8px 0 16px">${esc(String(date).slice(0, 10))}</p>` : ''}
<div class="content">${bodyHtml}</div></div>
${footer(v, app, appUrl, th.L, [])}
</main></body></html>`;
}

function renderLocked({ v, app, error, nonce }) {
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(v.name)}</title>
<meta name="robots" content="noindex"><link rel="icon" href="${url(app.favicon)}">
<style nonce="${nonce}">*{box-sizing:border-box}body{font-family:system-ui,-apple-system,'Segoe UI',sans-serif;margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;padding:20px;color:#101828;background:radial-gradient(60% 50% at 10% 0%,rgba(109,93,252,.22),transparent 70%),radial-gradient(50% 50% at 100% 100%,rgba(236,72,153,.16),transparent 70%),#f3f4f8}
form{background:rgba(255,255,255,.9);backdrop-filter:blur(12px);padding:34px 28px 28px;border-radius:28px;box-shadow:0 0 0 1px rgba(16,24,40,.06),0 40px 80px -30px rgba(16,24,40,.35);width:min(380px,100%);text-align:center;animation:up .6s cubic-bezier(.16,1,.3,1) both}
.lk{width:60px;height:60px;margin:0 auto 16px;border-radius:20px;display:grid;place-items:center;background:linear-gradient(135deg,#6d5dfc,#ec4899);box-shadow:0 14px 30px -12px #6d5dfc}.lk svg{width:26px;height:26px}
h1{font-size:21px;margin:0 0 6px;letter-spacing:-.02em}p{color:#667085;margin:0 0 22px;font-size:14px}
input{width:100%;padding:14px 16px;border:1px solid #e4e7ec;border-radius:14px;font-size:15px;background:#fff;transition:border-color .2s,box-shadow .2s}input:focus{outline:0;border-color:#6d5dfc;box-shadow:0 0 0 4px rgba(109,93,252,.15)}
button{margin-top:12px;width:100%;height:50px;border:0;border-radius:999px;background:#6d5dfc;color:#fff;font-weight:600;font-size:15px;cursor:pointer;box-shadow:0 14px 28px -14px #6d5dfc;transition:transform .2s}button:hover{transform:translateY(-1px)}
.e{color:#d92d20;font-size:13px;margin-top:10px}@keyframes up{from{opacity:0;transform:translateY(16px)}}@media (prefers-reduced-motion:reduce){form{animation:none}}</style></head>
<body><form method="post" action="/${esc(v.url_alias)}/unlock"><div class="lk" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="11" width="16" height="10" rx="2.5"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg></div><h1>${esc(v.name)}</h1><p>This Profile is password protected.</p>
<input type="password" name="password" placeholder="Password" required autofocus><button type="submit">Unlock</button>${error ? `<div class="e">${esc(error)}</div>` : ''}</form></body></html>`;
}

/** plan expired / visitor limit reached */
function renderUnavailable({ v, app, reason }) {
  const L = labelsFor(v.default_language || 'en');
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(v.name)}</title><meta name="robots" content="noindex"><link rel="icon" href="${url(app.favicon)}">
<style>body{font-family:system-ui,-apple-system,'Segoe UI',sans-serif;color:#e7e7f3;display:grid;place-items:center;min-height:100vh;margin:0;text-align:center;padding:20px;background:radial-gradient(60% 50% at 50% 0%,rgba(109,93,252,.28),transparent 70%),#0b0b14}div{max-width:380px;padding:34px 28px;border-radius:28px;background:rgba(255,255,255,.04);border:1px solid rgba(255,255,255,.08)}b{display:block;font-size:22px;margin-bottom:8px;letter-spacing:-.02em}p{color:#9a9ab5;margin:0;line-height:1.55}</style></head>
<body><div><b>${esc(v.name)}</b><p>${esc(reason || L.unavailable)}</p></div></body></html>`;
}

function manifest(v, app) {
  const name = [v.first_name, v.last_name].filter(Boolean).join(' ') || v.name;
  const icon = v.profile_image || '/brand/logo-mark.svg';
  return {
    name, short_name: name.slice(0, 12), start_url: `/${v.url_alias}`, scope: `/${v.url_alias}`, display: 'standalone',
    background_color: color(v.theme?.background, '#ffffff'), theme_color: color(v.theme?.primary, '#6d5dfc'),
    icons: [{ src: icon, sizes: '512x512', type: icon.endsWith('.svg') ? 'image/svg+xml' : icon.endsWith('.png') ? 'image/png' : 'image/jpeg', purpose: 'any' }], description: v.occupation || app.app_name,
  };
}

module.exports = { SOCIAL_ONLY, themeOf, cssFor, BASE_CSS, render, renderSubPage, renderLocked, renderUnavailable, manifest, vcardFile, vcardCsp, SOCIAL, DAYS };
