/*
 * Public stamp card pages: join, the customer's card, the counter page for staff, and the "not available" page.
 * Plain server-rendered HTML with one small inline script per page (CSP nonce), like the contact tag pages.
 */
const { esc } = require('../utils/html');
const DESIGNS = {
  classic: { icon: 'ri-check-line', gift: 'ri-gift-2-fill' }, cafe: { icon: 'ri-cup-fill', gift: 'ri-gift-2-fill' }, grill: { icon: 'ri-fire-fill', gift: 'ri-restaurant-2-fill' },
  sweet: { icon: 'ri-heart-3-fill', gift: 'ri-cake-3-fill' }, fresh: { icon: 'ri-leaf-fill', gift: 'ri-gift-2-fill' },
  onyx: { icon: 'ri-vip-diamond-fill', gift: 'ri-vip-crown-2-fill' }, ivory: { icon: 'ri-star-s-fill', gift: 'ri-gift-2-fill' }, royal: { icon: 'ri-vip-crown-fill', gift: 'ri-trophy-fill' },
  rose: { icon: 'ri-heart-3-fill', gift: 'ri-gift-2-fill' }, emerald: { icon: 'ri-sparkling-2-fill', gift: 'ri-vip-diamond-fill' },
};
const dz = (p) => DESIGNS[p && p.design] || DESIGNS.classic;

const CSS = `
:root{--bg:#f6f4f1;--card:#fff;--tx:#1c1917;--muted:#78716c;--line:#e7e5e4;--ok:#16a34a;--bad:#dc2626}
@media(prefers-color-scheme:dark){:root{--bg:#141210;--card:#1f1c1a;--tx:#f5f5f4;--muted:#a8a29e;--line:#34302d}}
[hidden]{display:none!important}*{box-sizing:border-box;margin:0}
body{font-family:var(--font,system-ui,-apple-system,'Segoe UI',Roboto,sans-serif);background:var(--bg);color:var(--tx);min-height:100vh;padding:18px 14px 30px;line-height:1.5;display:flex;justify-content:center}
.wrap{width:min(460px,100%)}
.hero{border-radius:26px 26px 0 0;padding:26px 22px 22px;color:#fff;background:var(--p);text-align:center;position:relative;overflow:hidden}
.hero:after{content:"";position:absolute;inset:auto -30% -60% -30%;height:120%;background:radial-gradient(closest-side,rgba(255,255,255,.18),transparent);pointer-events:none}
.hero h1{font-size:24px;letter-spacing:-.02em;line-height:1.2;position:relative}.hero p{opacity:.92;margin-top:6px;font-size:15px;position:relative}
.panel.sep{border-top:1px solid var(--line);border-radius:var(--rad,26px);margin-top:14px}.panel{background:var(--card);border:1px solid var(--line);border-top:0;border-radius:0 0 26px 26px;padding:22px;box-shadow:0 30px 60px -36px rgba(0,0,0,.4)}
.reward{display:flex;gap:12px;align-items:center;padding:14px;border-radius:18px;background:color-mix(in srgb,var(--p) 9%,transparent);margin-bottom:18px}
.reward i{font-size:26px;color:var(--p)}.reward small{display:block;color:var(--muted);font-size:12px;text-transform:uppercase;letter-spacing:.06em}.reward b{font-size:17px}
.grid{display:grid;grid-template-columns:repeat(var(--cols),1fr);gap:10px;margin:6px 0 14px}
.dot{aspect-ratio:1;border-radius:50%;border:2px dashed color-mix(in srgb,var(--p) 45%,var(--line));display:grid;place-items:center;font-size:clamp(14px,5vw,22px);color:transparent;transition:transform .25s,background .25s}
.dot.on{background:var(--p);border:2px solid var(--p);color:#fff;transform:scale(1.02)}.dot.gift{border-style:solid;color:var(--p);background:color-mix(in srgb,var(--p) 10%,transparent)}.dot.gift.on{color:#fff;background:var(--ok);border-color:var(--ok)}
.count{display:flex;justify-content:space-between;color:var(--muted);font-size:14px}.count b{color:var(--tx)}
.ready{margin-top:16px;padding:14px;border-radius:16px;background:color-mix(in srgb,var(--ok) 14%,transparent);color:var(--ok);font-weight:700;text-align:center}
.who{margin-top:18px;padding-top:14px;border-top:1px solid var(--line);display:flex;justify-content:space-between;gap:10px;color:var(--muted);font-size:13px}.who b{color:var(--tx)}
.terms{margin-top:14px;color:var(--muted);font-size:12px}
.dot img{width:72%;height:72%;object-fit:contain;border-radius:50%}.rimg{width:48px;height:48px;object-fit:cover;border-radius:14px}
.cf{position:fixed;inset:0;pointer-events:none;overflow:hidden;z-index:50}.cf i{position:absolute;top:-12px;width:9px;height:14px;border-radius:2px;animation:cf 2s linear forwards}@keyframes cf{to{transform:translateY(105vh) rotate(720deg);opacity:.9}}
.near{margin-top:12px;padding:12px 14px;border-radius:16px;background:color-mix(in srgb,var(--p) 12%,transparent);font-size:14px}
form,.stack{display:grid;gap:12px}label{font-size:13px;font-weight:600;color:var(--muted);display:block;margin-bottom:4px}
input,select{width:100%;padding:14px;border-radius:14px;border:1.5px solid var(--line);background:var(--bg);color:var(--tx);font:inherit;font-size:17px}input:focus,select:focus{outline:0;border-color:var(--p)}
.btn{display:flex;align-items:center;justify-content:center;gap:9px;width:100%;height:54px;border-radius:16px;border:1.5px solid var(--line);background:var(--card);color:var(--tx);font:inherit;font-weight:700;font-size:16px;cursor:pointer}
.btn.pri{background:var(--p);border-color:var(--p);color:#fff}.btn.ok{background:var(--ok);border-color:var(--ok);color:#fff}.btn:disabled{opacity:.55;cursor:wait}
.msg{padding:12px 14px;border-radius:14px;font-size:14px}.msg.ok{background:color-mix(in srgb,var(--ok) 14%,transparent);color:var(--ok)}.msg.bad{background:color-mix(in srgb,var(--bad) 14%,transparent);color:var(--bad)}
.hp{position:absolute;left:-9999px;opacity:0}.foot{margin-top:16px;text-align:center;font-size:12px;color:var(--muted)}.foot a{color:inherit;font-weight:600}
.cust{padding:16px;border:1.5px solid var(--line);border-radius:18px}.cust h2{font-size:19px}.cust p{color:var(--muted);font-size:14px}
.row{display:grid;grid-template-columns:1fr 1fr;gap:10px}.link{background:none;border:0;color:var(--muted);font:inherit;font-size:13px;text-decoration:underline;cursor:pointer;justify-self:center}

.dot{border-radius:var(--r,50%)}
.d-cafe{--r:50%}.d-cafe body,body.d-cafe{background:#f3eadf}@media(prefers-color-scheme:dark){body.d-cafe{background:#1b1612}}
.d-cafe .panel{border-color:color-mix(in srgb,var(--p) 25%,var(--line))}
.d-cafe .dot:not(.on):not(.gift),.d-grill .dot:not(.on):not(.gift),.d-sweet .dot:not(.on):not(.gift),.d-fresh .dot:not(.on):not(.gift){color:color-mix(in srgb,var(--p) 26%,transparent)}
.d-grill{--r:16px}.d-grill .hero{background:#1c1917;border-bottom:5px solid var(--p)}.d-grill .hero h1{color:#fff}.d-grill .hero:after{background:radial-gradient(closest-side,color-mix(in srgb,var(--p) 40%,transparent),transparent)}
.d-grill .dot{border-style:solid;border-width:2px}.d-grill .dot.on{box-shadow:0 6px 14px -6px var(--p)}
.d-sweet{--r:50%}.d-sweet .hero{background:color-mix(in srgb,var(--p) 13%,#fff);color:var(--p)}.d-sweet .hero p{color:color-mix(in srgb,var(--p) 80%,#000)}@media(prefers-color-scheme:dark){.d-sweet .hero{background:color-mix(in srgb,var(--p) 22%,#1f1c1a)}.d-sweet .hero p{color:#fff}}
.d-sweet .hero:after{display:none}.d-sweet .panel,.d-sweet .hero{border-radius:32px 32px 0 0}.d-sweet .panel{border-radius:0 0 32px 32px}
.d-fresh{--r:30%}.d-fresh .hero{background:linear-gradient(135deg,var(--p),color-mix(in srgb,var(--p) 50%,#022c22))}
.d-fresh .reward{border:1.5px dashed color-mix(in srgb,var(--p) 50%,transparent)}
/* premium designs: serif type, fine gold lines, dark or soft heroes */
body.d-onyx,body.d-royal,body.d-emerald{background:#0f0e0c}.d-onyx .foot,.d-royal .foot,.d-emerald .foot{color:#a8a29e}
body.d-ivory{background:#f4efe6}@media(prefers-color-scheme:dark){body.d-ivory{background:#17140f}}body.d-rose{background:#f8ecee}@media(prefers-color-scheme:dark){body.d-rose{background:#1c1416}}
.d-onyx,.d-ivory,.d-emerald{--font:Georgia,'Times New Roman',serif}.d-royal,.d-rose{--font:'Palatino Linotype',Palatino,'Book Antiqua',Georgia,serif}
.d-onyx .hero h1,.d-royal .hero h1,.d-emerald .hero h1,.d-ivory .hero h1,.d-rose .hero h1{font-weight:500;letter-spacing:.06em;text-transform:uppercase;font-size:21px}
.d-onyx{--r:50%}.d-onyx .hero{background:linear-gradient(160deg,#1a1814,#050505);border-bottom:3px solid var(--p);color:#f3e3b3}.d-onyx .hero p{color:#cdbb8a}.d-onyx .hero:after{background:radial-gradient(closest-side,color-mix(in srgb,var(--p) 35%,transparent),transparent)}
.d-onyx .panel{border-color:color-mix(in srgb,var(--p) 35%,var(--line))}.d-onyx .dot{border-style:solid;border-width:1.5px}.d-onyx .dot.on{box-shadow:0 0 0 3px color-mix(in srgb,var(--p) 22%,transparent)}
.d-ivory{--r:50%}.d-ivory .hero{background:#faf6ee;color:#3b2f1e;border:1px solid color-mix(in srgb,var(--p) 40%,#fff);border-bottom:0}.d-ivory .hero p{color:#6b5a40}.d-ivory .hero:after{display:none}
@media(prefers-color-scheme:dark){.d-ivory .hero{background:#25201a;color:#f1e6d1}.d-ivory .hero p{color:#c9b998}}
.d-ivory .panel{border-color:color-mix(in srgb,var(--p) 40%,var(--line))}.d-ivory .dot{border-style:solid;border-width:1px}.d-ivory .reward{background:color-mix(in srgb,var(--p) 8%,var(--card));border:1px solid color-mix(in srgb,var(--p) 30%,transparent)}
.d-royal{--r:14px}.d-royal .hero{background:linear-gradient(150deg,#16264f,#0a1230);border-bottom:3px solid var(--p);color:#fff}.d-royal .hero p{color:#c7d2f0}.d-royal .hero:after{background:radial-gradient(closest-side,color-mix(in srgb,var(--p) 30%,transparent),transparent)}
.d-royal .panel{border-color:color-mix(in srgb,var(--p) 30%,var(--line))}.d-royal .dot{border-style:solid;border-width:1.5px}.d-royal .dot.on{box-shadow:0 6px 14px -6px var(--p)}
.d-rose{--r:50%}.d-rose .hero{background:linear-gradient(135deg,#f6d9dd,#ecc0c8);color:#6b2f3a}.d-rose .hero p{color:#8a4a56}.d-rose .hero:after{display:none}
@media(prefers-color-scheme:dark){.d-rose .hero{background:linear-gradient(135deg,#4a2a31,#3a1f26);color:#f6d9dd}.d-rose .hero p{color:#e8bcc4}}
.d-rose .hero,.d-rose .panel{border-radius:34px 34px 0 0}.d-rose .panel{border-radius:0 0 34px 34px}.d-rose .panel.sep{border-radius:34px}.d-rose .dot{border-style:solid;border-width:1.5px}
.d-emerald{--r:30%}.d-emerald .hero{background:linear-gradient(150deg,#0f4a38,#052e22);border-bottom:3px solid var(--p);color:#f3ecd0}.d-emerald .hero p{color:#bcd9cc}.d-emerald .hero:after{background:radial-gradient(closest-side,color-mix(in srgb,var(--p) 28%,transparent),transparent)}
.d-emerald .panel{border-color:color-mix(in srgb,var(--p) 30%,var(--line))}.d-emerald .dot{border-style:solid;border-width:1.5px}.d-emerald .reward{border:1px solid color-mix(in srgb,var(--p) 45%,transparent)}
.d-onyx .dot:not(.on):not(.gift),.d-ivory .dot:not(.on):not(.gift),.d-royal .dot:not(.on):not(.gift),.d-rose .dot:not(.on):not(.gift),.d-emerald .dot:not(.on):not(.gift){color:color-mix(in srgb,var(--p) 26%,transparent)}
`;

const head = (title, color, app) => `<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow"><meta name="theme-color" content="${esc(color || '#e11d48')}"><title>${esc(title)}</title><link rel="icon" href="${esc(app?.favicon || '/brand/favicon.svg')}"><link rel="stylesheet" href="/vendor/remixicon/remixicon.css"><style>${CSS}</style>`;
const foot = (app) => `<p class="foot">Stamp cards by <a href="/" target="_blank" rel="noopener">${esc(app?.app_name || 'NFC Profile')}</a></p>`;
const style = (p) => {
  const t = p.theme; let css = `--p:${/^#[0-9a-f]{6}$/i.test(p.color) ? p.color : '#e11d48'}`;
  if (!t) return css;
  const S = require('../services/stamps');
  if (t.bg) css += `;--bg:${t.bg};background:${t.bg}`;
  if (t.card) css += `;--card:${t.card}`;
  if (t.text) css += `;--tx:${t.text};color:${t.text}`;
  const bg = t.bg || null; const tx = t.text || null;
  if (tx) css += `;--muted:color-mix(in srgb,${tx} 62%,${bg || t.card || 'transparent'});--line:color-mix(in srgb,${tx} 16%,${bg || t.card || 'transparent'})`;
  if (t.font !== 'default') css += `;--font:${S.THEME_FONTS[t.font].css}`;
  if (t.corners !== 'default') css += `;--rad:${S.THEME_CORNERS[t.corners]}`;
  if (t.stamp !== 'default') css += `;--r:${S.THEME_STAMPS[t.stamp]}`;
  return css;
};
/** rules the plain variables cannot express: hero colours (designs paint the hero themselves) and corner radius */
const themeCss = (p) => {
  const t = p.theme; if (!t) return '';
  let c = '';
  if (t.hero) c += `body .hero{background:${t.hero}!important}`;
  if (t.hero_text) c += `body .hero,body .hero h1,body .hero p{color:${t.hero_text}!important}`;
  if (t.corners !== 'default') { const R = require('../services/stamps').THEME_CORNERS[t.corners]; c += `.hero{border-radius:${R} ${R} 0 0}.panel{border-radius:0 0 ${R} ${R}}.panel.sep{border-radius:${R}}.reward,.cust,.near{border-radius:calc(${R} * .7)}`; }
  return c ? `<style>${c}</style>` : '';
};
const cols = (n) => (n <= 5 ? n : n <= 10 ? 5 : n <= 12 ? 6 : 6);
const shell = (p, app, body, script, nonce, title) => `<!doctype html><html lang="en"><head>${head(title || p.name, p.color, app)}${themeCss(p)}</head><body class="d-${esc(DESIGNS[p.design] ? p.design : 'classic')}" style="${style(p)}"><div class="wrap">${body}${foot(app)}</div>${script ? `<script nonce="${nonce}">${script}</script>` : ''}</body></html>`;

/** one dot per stamp, the last one is the gift */
const dots = (card, d, p = {}) => Array.from({ length: card.required }, (_, i) => {
  const last = i === card.required - 1; const on = i < card.stamps;
  const url = last ? (p.reward_image || (on ? p.stamp_image : '')) : (on ? p.stamp_image : '');
  return `<div class="dot${on ? ' on' : ''}${last ? ' gift' : ''}">${url ? `<img src="${esc(url)}" alt="">` : last ? `<i class="${d.gift}"></i>` : `<i class="${d.icon}"></i>`}</div>`;
}).join('');

function rules(p) {
  const rows = [];
  if (p.stamps_required && p.reward) rows.push(['ri-medal-line', 'How it works', `Collect ${p.stamps_required} stamps to get ${p.reward}`]);
  if (p.product) rows.push(['ri-shopping-bag-3-line', 'Earn a stamp with', p.product]);
  if (p.reward_note) rows.push(['ri-gift-2-line', 'About the reward', p.reward_note]);
  if (p.expiry_note) rows.push(['ri-time-line', 'Expiry', p.expiry_note]);
  if (p.refund_note) rows.push(['ri-refund-2-line', 'Refunds', p.refund_note]);
  return rows.length ? `<ul class="rules" style="list-style:none;margin:14px 0 0;padding:0;display:grid;gap:8px;font-size:13px">${rows.map(([i, t, x]) => `<li style="display:flex;gap:8px"><i class="${i}" style="color:var(--p)"></i><span><b>${t}:</b> ${esc(x)}</span></li>`).join('')}</ul>` : '';
}

function joinPhone({ program: p, app, nonce }) {
  const body = `<div class="hero"><h1>${esc(p.name)}</h1><p>${esc(p.message || 'Collect stamps, get rewarded.')}</p></div>
<div class="panel"><div class="reward"><i class="ri-gift-2-line"></i><div><small>Your reward</small><b>${esc(p.reward)}</b><small style="text-transform:none;letter-spacing:0">after ${p.stamps_required} stamps</small></div></div>
<form id="f" novalidate>
<div><label for="n">Your name</label><input id="n" name="name" maxlength="100" autocomplete="name" placeholder="Optional"></div>
<div><label for="p">Mobile number</label><input id="p" name="phone" type="tel" inputmode="tel" autocomplete="tel" placeholder="0300 1234567" required></div>
<input class="hp" name="website" tabindex="-1" autocomplete="off" aria-hidden="true">
<button class="btn pri" id="go" type="submit"><i class="ri-bank-card-line"></i>Get my stamp card</button>
<div id="out" class="msg bad" role="alert" hidden></div></form>
${rules(p)}<p class="terms">${esc(p.terms || 'Show your card to the staff when you pay. Your number is used only for your stamps.')}</p></div>`;
  const script = `(function(){var slug=${JSON.stringify(p.slug)},key='stamp:'+slug;try{var t=localStorage.getItem(key);if(t){location.replace('/stamps/'+slug+'/c/'+t);return}}catch(e){}
var f=document.getElementById('f'),out=document.getElementById('out'),go=document.getElementById('go');
f.addEventListener('submit',function(e){e.preventDefault();out.hidden=true;go.disabled=true;
fetch('/stamps/'+slug+'/join',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(Object.fromEntries(new FormData(f)))}).then(function(r){return r.json().then(function(j){return{ok:r.ok,j:j}})}).then(function(x){
if(!x.ok){out.textContent=(x.j&&(x.j.errors&&x.j.errors.phone||x.j.message))||'Something went wrong. Please try again.';out.hidden=false;go.disabled=false;return}
try{localStorage.setItem(key,x.j.token||'')}catch(e){}location.href=x.j.url}).catch(function(){out.textContent='No connection. Please try again.';out.hidden=false;go.disabled=false})})})();`;
  return shell(p, app, body, script, nonce);
}

function infoPanel(p, c) {
  const rows = [];
  if (p.offers) rows.push(['ri-price-tag-3-line', 'Offers', esc(p.offers)]);
  if (p.hours) rows.push(['ri-time-line', 'Open', esc(p.hours)]);
  if (p.address) rows.push(['ri-map-pin-line', 'Find us', esc(p.address)]);
  if (p.contact_phone) rows.push(['ri-phone-line', 'Call', `<a href="tel:${esc(String(p.contact_phone).replace(/[^\d+]/g, ''))}">${esc(p.contact_phone)}</a>`]);
  if (p.whatsapp) rows.push(['ri-whatsapp-line', 'WhatsApp', `<a href="https://wa.me/${esc(String(p.whatsapp).replace(/\D/g, ''))}" rel="noopener">Message ${esc(p.name)}</a>`]);
  const SOC = { instagram: 'ri-instagram-line', facebook: 'ri-facebook-circle-line', tiktok: 'ri-tiktok-line', youtube: 'ri-youtube-line', x: 'ri-twitter-x-line', website: 'ri-global-line' };
  const soc = Object.entries(p.social_links || {}).filter(([k, u]) => SOC[k] && /^https?:\/\//i.test(u));
  if (soc.length) rows.push(['ri-links-line', 'Follow us', soc.map(([k, u]) => `<a href="${esc(u)}" rel="noopener nofollow" target="_blank" aria-label="${esc(k)}" style="margin-right:12px;font-size:20px"><i class="${SOC[k]}"></i></a>`).join('')]);
  const list = rows.length ? `<ul style="list-style:none;margin:0 0 4px;padding:0;display:grid;gap:9px;font-size:14px">${rows.map(([i, t, x]) => `<li style="display:flex;gap:9px"><i class="${i}" style="color:var(--p);margin-top:2px"></i><span><b>${t}:</b> ${x}</span></li>`).join('')}</ul>` : '';
  const bday = p.birthday_bonus > 0 ? `Tell us your birthday and get ${p.birthday_bonus} bonus stamp${p.birthday_bonus > 1 ? 's' : ''} on your birthday visit.` : 'Optional: tell us your birthday.';
  return `<div class="panel sep">${list}
<form id="pf" class="stack" novalidate style="margin-top:${rows.length ? 14 : 0}px"><b style="font-size:14px">Your details</b><p class="terms" style="margin:0">${bday}</p>
<div><label for="bd">Birthday</label><input id="bd" type="date" value="${c.birthday ? `2000-${esc(c.birthday)}` : ''}"></div>
<label style="display:flex;gap:8px;align-items:flex-start;font-weight:400"><input id="cs" type="checkbox" style="width:auto;margin-top:3px" ${c.consent ? 'checked' : ''}><span>Send me offers and greetings from ${esc(p.name)}</span></label>
<button class="btn pri" type="submit">Save my details</button><div id="pm" class="msg" hidden></div></form>
<form id="fb" class="stack" novalidate style="margin-top:14px"><b style="font-size:14px">Tell us how we did</b><p class="terms" style="margin:0">Anonymous. The owner never sees who wrote it.</p>
<div><label for="rt">Rating</label><select id="rt"><option value="5">5 - Loved it</option><option value="4">4 - Good</option><option value="3">3 - Okay</option><option value="2">2 - Poor</option><option value="1">1 - Bad</option></select></div>
<div><label for="fm">Message (optional)</label><textarea id="fm" rows="2" maxlength="500" style="width:100%"></textarea></div>
<input class="hp" id="fw" tabindex="-1" autocomplete="off" aria-hidden="true">
<button class="btn" type="submit">Send feedback</button><div id="fo" class="msg" hidden></div></form></div>`;
}

function card({ program: p, card: c, token, app, nonce }) {
  const parts = {
    reward: `<div class="reward">${p.reward_image ? `<img src="${esc(p.reward_image)}" alt="" class="rimg">` : '<i class="ri-gift-2-line"></i>'}<div><small>Your reward</small><b>${esc(p.reward)}</b></div></div>`,
    stamps: `<div class="grid" id="grid" style="--cols:${cols(c.required)}">${dots(c, dz(p), p)}</div>
<div class="count"><span><b id="n">${c.stamps}</b> of ${c.required} stamps</span><span id="left"></span></div>
<div class="ready" id="ready" ${c.rewards_ready ? '' : 'hidden'}><i class="ri-party-popper-line"></i> Reward ready! Show this card to the staff to claim it.</div>`,
    nearby: p.nearby ? `<div class="near" id="near"><button type="button" id="nearBtn" class="btn">Remind me when I'm near</button><div id="nearMsg" hidden></div><small style="display:block;margin-top:6px;color:var(--muted)">Works while this page is open. Your location stays on your phone and is never sent to us.</small></div>` : '',
    who: `<div class="who"><span>${esc(c.name || 'Your card')}<br>${esc(c.phone)}</span><span style="text-align:right">Rewards used<br><b id="used">${c.rewards_redeemed}</b></span></div>`,
    rules: rules(p),
    terms: `<p class="terms">${esc(p.terms || 'Show this card to the staff when you pay. Bookmark this page or add it to your home screen.')}</p>`,
  };
  // the owner's own order and visibility (plan feature stamp_branding); everyone else gets the standard order
  const order = p.theme ? p.theme.sections.filter((x) => x.show).map((x) => x.id) : ['reward', 'stamps', 'nearby', 'who', 'rules', 'terms', 'info'];
  let body = `<div class="hero"><h1>${esc(p.name)}</h1><p>${esc(p.message || 'Collect stamps, get rewarded.')}</p></div>`;
  let open = []; let first = true;
  const flush = () => { if (open.length) { body += `<div class="panel${first ? '' : ' sep'}">${open.join('\n')}</div>`; first = false; open = []; } };
  for (const id of order) {
    if (id === 'info') { flush(); body += infoPanel(p, c).replace('<div class="panel sep">', `<div class="panel${first ? '' : ' sep'}">`); first = false; } else if (parts[id]) open.push(parts[id]);
  }
  flush();
  const script = `(function(){var slug=${JSON.stringify(p.slug)},token=${JSON.stringify(token)};try{localStorage.setItem('stamp:'+slug,token)}catch(e){}
var D=${JSON.stringify(dz(p))},IMG={s:${JSON.stringify(p.stamp_image || '')},r:${JSON.stringify(p.reward_image || '')}},PARTY=${p.celebrate ? 'true' : 'false'},grid=document.getElementById('grid'),wasReady=${c.rewards_ready ? 'true' : 'false'};
function inner(on,last){var u=last?(IMG.r||(on?IMG.s:'')):(on?IMG.s:'');return u?'<img src="'+u+'" alt="">':'<i class="'+(last?D.gift:D.icon)+'"></i>'}
function party(){if(!PARTY||matchMedia('(prefers-reduced-motion: reduce)').matches)return;var w=document.createElement('div');w.className='cf';var cs=['#f43f5e','#f59e0b','#22c55e','#3b82f6','#a855f7'];for(var i=0;i<30;i++){var e=document.createElement('i');e.style.left=Math.random()*100+'%';e.style.background=cs[i%5];e.style.animationDelay=Math.random()*.5+'s';e.style.animationDuration=1.6+Math.random()*1.2+'s';w.appendChild(e)}document.body.appendChild(w);setTimeout(function(){w.remove()},3500)}
function draw(c){cur=c;var h='';for(var i=0;i<c.required;i++){var last=i===c.required-1,on=i<c.stamps;h+='<div class="dot'+(on?' on':'')+(last?' gift':'')+'">'+inner(on,last)+'</div>'}grid.innerHTML=h;
document.getElementById('n').textContent=c.stamps;var us=document.getElementById('used');if(us)us.textContent=c.rewards_redeemed;document.getElementById('ready').hidden=!c.rewards_ready;if(c.rewards_ready&&!wasReady)party();wasReady=!!c.rewards_ready;
var left=c.required-c.stamps;document.getElementById('left').textContent=c.rewards_ready?'':left+' to go'}
draw(${JSON.stringify(c)});if(wasReady)party();
var NAME=${JSON.stringify(String(p.name)).replace(/</g, '\\u003c')},NEAR=${JSON.stringify(p.nearby || null)},cur=${JSON.stringify(c)};
if(NEAR){(function(){var key='nearby:'+slug,btn=document.getElementById('nearBtn'),msg=document.getElementById('nearMsg'),wid=null;
function hav(a,b,c,d){var R=6371000,r=Math.PI/180,x=(c-a)*r,y=(d-b)*r,q=Math.sin(x/2)*Math.sin(x/2)+Math.cos(a*r)*Math.cos(c*r)*Math.sin(y/2)*Math.sin(y/2);return 2*R*Math.asin(Math.sqrt(q))}
function show(t){msg.textContent=t;msg.hidden=!t}
function start(){if(!navigator.geolocation){show('Your browser cannot share location.');return}
wid=navigator.geolocation.watchPosition(function(pos){var m=hav(pos.coords.latitude,pos.coords.longitude,NEAR.lat,NEAR.lng);btn.hidden=true;show(m<=NEAR.meters?'You are close to '+NAME+'! You have '+cur.stamps+' of '+cur.required+' stamps.':'Reminder is on. We will tell you here when you are near.')},function(){show('Location is blocked, so we cannot remind you.');btn.hidden=false;try{localStorage.removeItem(key)}catch(e){}},{maximumAge:60000,timeout:20000})}
btn.addEventListener('click',function(){try{localStorage.setItem(key,'1')}catch(e){}start()});
try{if(localStorage.getItem(key)==='1')start()}catch(e){}})()}

function poll(){if(document.hidden)return;fetch('/stamps/'+slug+'/c/'+token+'?json=1',{cache:'no-store'}).then(function(r){return r.ok?r.json():null}).then(function(j){if(j&&j.card)draw(j.card)}).catch(function(){})}
setInterval(poll,6000);document.addEventListener('visibilitychange',poll);
function post(path,body,out){var o=document.getElementById(out);o.hidden=true;return fetch('/stamps/'+slug+'/c/'+token+path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}).then(function(r){return r.json().then(function(j){o.className='msg '+(r.ok?'ok':'bad');o.textContent=r.ok?j.message:((j.errors&&Object.values(j.errors)[0])||j.message||'Something went wrong');o.hidden=false;return r.ok})}).catch(function(){o.className='msg bad';o.textContent='No connection. Please try again.';o.hidden=false})}
var pfm=document.getElementById('pf');if(pfm)pfm.addEventListener('submit',function(e){e.preventDefault();var d=document.getElementById('bd').value;post('/profile',{birthday:d?d.slice(5):'',consent:document.getElementById('cs').checked},'pm')});
var fbm=document.getElementById('fb');if(fbm)fbm.addEventListener('submit',function(e){e.preventDefault();post('/feedback',{rating:document.getElementById('rt').value,message:document.getElementById('fm').value,website:document.getElementById('fw').value},'fo').then(function(ok){if(ok)document.getElementById('fm').value=''})});
})();`;
  return shell(p, app, body, script, nonce, `${p.name} · Stamp card`);
}

function staffPhone({ program: p, max, app, nonce }) {
  const qty = max > 1 ? `<div><label for="q">Stamps to give</label><select id="q">${Array.from({ length: max }, (_, i) => `<option value="${i + 1}">${i + 1}</option>`).join('')}</select></div>` : '';
  const body = `<div class="hero"><h1>${esc(p.name)}</h1><p>Counter · add stamps for your customers</p></div>
<div class="panel">
<form id="pin" class="stack" novalidate><div><label for="pn">Staff PIN</label><input id="pn" type="password" inputmode="numeric" autocomplete="off" maxlength="8" placeholder="••••"></div><button class="btn pri" type="submit">Open counter</button><div id="pe" class="msg bad" hidden></div></form>
<div id="app" class="stack" hidden>
<form id="find" class="stack" novalidate><div><label for="ph">Customer's mobile number</label><input id="ph" type="tel" inputmode="tel" placeholder="0300 1234567 or the last 4 digits"></div><button class="btn pri" type="submit"><i class="ri-search-line"></i>Find customer</button></form>
<div id="res" class="stack" hidden></div><div id="out" class="msg" hidden></div>
<button class="link" id="out2" type="button">Lock the counter</button></div></div>`;
  const script = `(function(){var slug=${JSON.stringify(p.slug)},KEY='stampstaff:'+slug,reward=${JSON.stringify(p.reward)};
var $=function(i){return document.getElementById(i)},tok='';try{tok=localStorage.getItem(KEY)||''}catch(e){}
var cur=null,lastPhone='';
function esc(s){return String(s==null?'':s).replace(/[&<>"]/g,function(c){return{'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]})}
function msg(t,ok){var o=$('out');o.className='msg '+(ok?'ok':'bad');o.textContent=t;o.hidden=!t}
function call(path,body){return fetch('/stamps/'+slug+path,{method:'POST',headers:{'Content-Type':'application/json','X-Stamp-Token':tok},body:JSON.stringify(body||{})}).then(function(r){return r.json().then(function(j){if(r.status===401&&tok&&path!=='/staff/login'){lock()}if(!r.ok)throw new Error((j&&(j.errors&&Object.values(j.errors)[0]||j.message))||'Something went wrong');if(j&&j.recent)recent=j.recent;return j})})}
function lock(){tok='';try{localStorage.removeItem(KEY)}catch(e){}$('app').hidden=true;$('pin').hidden=false;$('res').hidden=true}
function open(){$('pin').hidden=true;$('app').hidden=false;$('ph').focus()}
function show0(c,phone){cur=c;var r=$('res');r.hidden=false;
if(!c){r.innerHTML='<div class="cust"><h2>New customer</h2><p>No card for this number yet. Add the full number and the first stamp below.</p></div><div><label for="nm">Name (optional)</label><input id="nm" maxlength="100" placeholder="Name"></div><button class="btn ok" id="newgo" type="button"><i class="ri-add-circle-line"></i>Create card + add stamp</button>';
$('newgo').onclick=function(){send({phone:phone,name:$('nm').value,qty:1})};return}
r.innerHTML='<div class="cust"><h2>'+esc(c.name||'Customer')+'</h2><p>'+esc(c.phone)+'</p><p style="margin-top:8px;color:var(--tx);font-size:17px"><b>'+c.stamps+'</b> of '+c.required+' stamps'+(c.rewards_ready?' · <b style="color:var(--ok)">reward ready</b>':'')+'</p></div>'
+${JSON.stringify(qty)}+'<button class="btn pri" id="add" type="button"><i class="ri-add-line"></i>Add stamp</button>'+(c.rewards_ready?'<button class="btn ok" id="red" type="button"><i class="ri-gift-2-line"></i>Give reward: '+esc(reward)+'</button>':'');
$('add').onclick=function(){var q=$('q');send({customer_id:c.id,qty:q?q.value:1})};var rb=$('red');if(rb)rb.onclick=function(){busy(rb,true);call('/staff/redeem',{customer_id:c.id}).then(function(j){msg(j.message,true);show(j.customer)}).catch(function(e){msg(e.message,false);busy(rb,false)})}}
function busy(b,on){if(b)b.disabled=on}
function send(body){msg('');var bs=document.querySelectorAll('#res .btn');bs.forEach(function(b){b.disabled=true});call('/staff/stamp',body).then(function(j){msg(j.message+(j.created?' New card created.':''),true);show(j.customer)}).catch(function(e){msg(e.message,false);bs.forEach(function(b){b.disabled=false})})}
var recent=[];
function show(c,p){show0(c,p);if(c&&recent.length)histo(c)}
function histo(c){var h='<div class="cust"><h2 style="font-size:15px">Latest (manager can undo)</h2>'+recent.map(function(e){return '<p style="display:flex;justify-content:space-between;gap:8px;align-items:center;margin-top:6px"><span>'+(e.type==='stamp'?'+'+e.qty+' stamp':'Reward')+' · '+esc(e.staff||'-')+(e.branch?' · '+esc(e.branch):'')+'</span><button class="link" data-u="'+e.id+'" type="button">Undo</button></p>'}).join('')+'</div>';var d=document.createElement('div');d.innerHTML=h;$('res').appendChild(d);d.querySelectorAll('[data-u]').forEach(function(b){b.onclick=function(){b.disabled=true;call('/staff/reverse',{event_id:b.getAttribute('data-u')}).then(function(j){msg(j.message,true);show(j.customer)}).catch(function(e){msg(e.message,false);b.disabled=false})}})}
$('pin').addEventListener('submit',function(e){e.preventDefault();$('pe').hidden=true;call('/staff/login',{pin:$('pn').value}).then(function(j){tok=j.token;try{localStorage.setItem(KEY,tok)}catch(e){}$('pn').value='';open()}).catch(function(er){$('pe').textContent=er.message;$('pe').hidden=false})});
$('find').addEventListener('submit',function(e){e.preventDefault();msg('');var p=$('ph').value.trim();if(p.replace(/\\D/g,'').length<4){msg('Type the mobile number or at least the last 4 digits.',false);return}lastPhone=p;
call('/staff/lookup',{phone:p}).then(function(j){if(!j.customer&&p.replace(/\\D/g,'').length<10){msg('No customer ends with those digits. For a new customer type the full number.',false);$('res').hidden=true;return}show(j.customer,p)}).catch(function(er){msg(er.message,false);$('res').hidden=true})});
$('out2').onclick=lock;if(tok)open();})();`;
  return shell(p, app, body, script, nonce, `${p.name} · Counter`);
}


/* ---------------------------------------------------------------- CNIC + e-mailed code version */
function joinCnic({ program: p, app, nonce }) {
  const body = `<div class="hero"><h1>${esc(p.name)}</h1><p>${esc(p.message || 'Collect stamps, get rewarded.')}</p></div>
<div class="panel"><div class="reward"><i class="ri-gift-2-line"></i><div><small>Your reward</small><b>${esc(p.reward)}</b><small style="text-transform:none;letter-spacing:0">after ${p.stamps_required} stamps</small></div></div>
<form id="f" novalidate>
<div><label for="n">Name (as on your CNIC)</label><input id="n" name="name" maxlength="100" autocomplete="name" required></div>
<div><label for="c">CNIC number</label><input id="c" name="cnic" inputmode="numeric" maxlength="15" placeholder="35202-1234567-1" autocomplete="off" required></div>
<div><label for="e">E-mail</label><input id="e" name="email" type="email" inputmode="email" autocomplete="email" placeholder="you@example.com" required></div>
<div><label for="p">Mobile number (optional)</label><input id="p" name="phone" type="tel" inputmode="tel" autocomplete="tel" placeholder="0300 1234567"></div>
<input class="hp" name="website" tabindex="-1" autocomplete="off" aria-hidden="true">
<button class="btn pri" id="go" type="submit"><i class="ri-mail-send-line"></i>Send me a code</button>
<div id="out" class="msg bad" role="alert" hidden></div></form>
<form id="v" class="stack" novalidate hidden><div class="msg ok" id="sent"></div><div><label for="k">6-digit code</label><input id="k" inputmode="numeric" maxlength="6" autocomplete="one-time-code" placeholder="123456"></div>
<button class="btn pri" id="vg" type="submit"><i class="ri-bank-card-line"></i>Get my stamp card</button><button class="link" id="back" type="button">Change my details</button><div id="vout" class="msg bad" hidden></div></form>
${rules(p)}<p class="terms">${esc(p.terms || 'Keep your original CNIC with you: the staff will check it before every stamp, and we e-mail you a code to confirm each one. Your CNIC is stored securely and only its last 4 digits are ever shown.')}</p></div>`;
  const script = `(function(){var slug=${JSON.stringify(p.slug)},key='stamp:'+slug;try{var t=localStorage.getItem(key);if(t){location.replace('/stamps/'+slug+'/c/'+t);return}}catch(e){}
var f=document.getElementById('f'),v=document.getElementById('v'),out=document.getElementById('out'),vout=document.getElementById('vout'),go=document.getElementById('go'),otp=null;
function say(el,x,j){el.textContent=(j&&(j.errors&&Object.values(j.errors)[0]||j.message))||'Something went wrong. Please try again.';el.hidden=false}
function post(path,body){return fetch('/stamps/'+slug+path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}).then(function(r){return r.json().then(function(j){return{ok:r.ok,j:j}})})}
f.addEventListener('submit',function(e){e.preventDefault();out.hidden=true;go.disabled=true;
post('/join',Object.fromEntries(new FormData(f))).then(function(x){go.disabled=false;if(!x.ok){say(out,x,x.j);return}
if(x.j.url){location.href=x.j.url;return}
otp=x.j.otp_id;document.getElementById('sent').textContent='We sent a 6-digit code to '+x.j.email+'. It works for '+x.j.minutes+' minutes.';f.hidden=true;v.hidden=false;document.getElementById('k').focus()}).catch(function(){go.disabled=false;out.textContent='No connection. Please try again.';out.hidden=false})});
v.addEventListener('submit',function(e){e.preventDefault();vout.hidden=true;var b=document.getElementById('vg');b.disabled=true;
post('/join/verify',{otp_id:otp,code:document.getElementById('k').value}).then(function(x){b.disabled=false;if(!x.ok){say(vout,x,x.j);return}try{localStorage.setItem(key,x.j.token||'')}catch(e){}location.href=x.j.url}).catch(function(){b.disabled=false;vout.textContent='No connection. Please try again.';vout.hidden=false})});
document.getElementById('back').onclick=function(){v.hidden=true;f.hidden=false}})();`;
  return shell(p, app, body, script, nonce);
}

function staffCnic({ program: p, max, app, nonce }) {
  const qty = max > 1 ? `<div><label for="q">Stamps to give</label><select id="q">${Array.from({ length: max }, (_, i) => `<option value="${i + 1}">${i + 1}</option>`).join('')}</select></div>` : '';
  const body = `<div class="hero"><h1>${esc(p.name)}</h1><p>Counter · check the original CNIC, then confirm with the e-mailed code</p></div>
<div class="panel">
<form id="pin" class="stack" novalidate><div><label for="pn">Staff PIN</label><input id="pn" type="password" inputmode="numeric" autocomplete="off" maxlength="8" placeholder="••••"></div><button class="btn pri" type="submit">Open counter</button><div id="pe" class="msg bad" hidden></div></form>
<div id="app" class="stack" hidden>
<form id="find" class="stack" novalidate><div><label for="ph">CNIC number (from the original card)</label><input id="ph" inputmode="numeric" maxlength="15" placeholder="35202-1234567-1" autocomplete="off"></div><button class="btn pri" type="submit"><i class="ri-search-line"></i>Find customer</button></form>
<div id="res" class="stack" hidden></div><div id="out" class="msg" hidden></div>
<button class="link" id="out2" type="button">Lock the counter</button></div></div>`;
  const script = `(function(){var slug=${JSON.stringify(p.slug)},KEY='stampstaff:'+slug,reward=${JSON.stringify(p.reward)},QTY=${JSON.stringify(qty)};
var $=function(i){return document.getElementById(i)},tok='';try{tok=localStorage.getItem(KEY)||''}catch(e){}
var cnic='';
function esc(s){return String(s==null?'':s).replace(/[&<>"]/g,function(c){return{'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]})}
function msg(t,ok){var o=$('out');o.className='msg '+(ok?'ok':'bad');o.textContent=t;o.hidden=!t}
function call(path,body){return fetch('/stamps/'+slug+path,{method:'POST',headers:{'Content-Type':'application/json','X-Stamp-Token':tok},body:JSON.stringify(body||{})}).then(function(r){return r.json().then(function(j){if(r.status===401&&tok&&path!=='/staff/login'){lock()}if(!r.ok)throw new Error((j&&(j.errors&&Object.values(j.errors)[0]||j.message))||'Something went wrong');if(j&&j.recent)recent=j.recent;return j})})}
function lock(){tok='';try{localStorage.removeItem(KEY)}catch(e){}$('app').hidden=true;$('pin').hidden=false;$('res').hidden=true}
function open(){$('pin').hidden=true;$('app').hidden=false;$('ph').focus()}
function head(c){return '<div class="cust"><h2>'+esc(c.name||'Customer')+'</h2><p>'+esc(c.phone)+(c.email?' · '+esc(c.email):'')+'</p><p style="margin-top:8px;color:var(--tx);font-size:17px"><b>'+c.stamps+'</b> of '+c.required+' stamps'+(c.rewards_ready?' · <b style="color:var(--ok)">reward ready</b>':'')+'</p><p style="margin-top:6px;font-size:13px">Check that the name matches the original CNIC.</p></div>'}
function show0(c){var r=$('res');r.hidden=false;
if(!c){r.innerHTML='<div class="cust"><h2>New customer</h2><p>No card for this CNIC yet. Check the original CNIC and enter the details.</p></div><div><label for="nm">Name (as on the CNIC)</label><input id="nm" maxlength="100"></div><div><label for="em">Customer e-mail</label><input id="em" type="email" inputmode="email" placeholder="name@example.com"></div><button class="btn pri" id="sendj" type="button"><i class="ri-mail-send-line"></i>E-mail a code</button>';
$('sendj').onclick=function(){var b=this;b.disabled=true;msg('');call('/staff/otp',{purpose:'join',cnic:cnic,name:$('nm').value,email:$('em').value}).then(function(j){codeBox(null,'join',j)}).catch(function(e){msg(e.message,false);b.disabled=false})};return}
r.innerHTML=head(c)+'<button class="btn pri" id="add" type="button"><i class="ri-mail-send-line"></i>Add stamp (e-mail a code)</button>'+(c.rewards_ready?'<button class="btn ok" id="red" type="button"><i class="ri-gift-2-line"></i>Give reward: '+esc(reward)+' (e-mail a code)</button>':'');
$('add').onclick=function(){ask(c,'stamp',this)};var rb=$('red');if(rb)rb.onclick=function(){ask(c,'redeem',this)}}
function ask(c,purpose,b){b.disabled=true;msg('');call('/staff/otp',{purpose:purpose,customer_id:c.id}).then(function(j){codeBox(c,purpose,j)}).catch(function(e){msg(e.message,false);b.disabled=false})}
function codeBox(c,purpose,j){var r=$('res');var label=purpose==='redeem'?'Give reward':purpose==='join'?'Create card + add stamp':'Add stamp';
r.innerHTML=(c?head(c):'')+'<div class="msg ok">A code was e-mailed to '+esc(j.email)+'. Ask the customer to read it from their phone.</div>'+(purpose==='redeem'?'':QTY.replace(/id="q"/,'id="q"'))+'<div><label for="cd">6-digit code</label><input id="cd" inputmode="numeric" maxlength="6" autocomplete="off" placeholder="123456"></div><button class="btn ok" id="ok" type="button"><i class="ri-check-line"></i>'+label+'</button><button class="link" id="cx" type="button">Cancel</button>';
$('cd').focus();$('cx').onclick=function(){c?show(c):show(null);msg('')};
$('ok').onclick=function(){var b=this;b.disabled=true;msg('');var q=$('q');var body={otp_id:j.otp_id,code:$('cd').value,qty:q?q.value:1};
var path='/staff/stamp';if(purpose==='redeem'){path='/staff/redeem';body.customer_id=c.id}else if(c){body.customer_id=c.id}
call(path,body).then(function(x){msg(x.message+(x.created?' New card created.':''),true);show(x.customer)}).catch(function(e){msg(e.message,false);b.disabled=false})}}
var recent=[];
function show(c,p){show0(c,p);if(c&&recent.length)histo(c)}
function histo(c){var h='<div class="cust"><h2 style="font-size:15px">Latest (manager can undo)</h2>'+recent.map(function(e){return '<p style="display:flex;justify-content:space-between;gap:8px;align-items:center;margin-top:6px"><span>'+(e.type==='stamp'?'+'+e.qty+' stamp':'Reward')+' · '+esc(e.staff||'-')+(e.branch?' · '+esc(e.branch):'')+'</span><button class="link" data-u="'+e.id+'" type="button">Undo</button></p>'}).join('')+'</div>';var d=document.createElement('div');d.innerHTML=h;$('res').appendChild(d);d.querySelectorAll('[data-u]').forEach(function(b){b.onclick=function(){b.disabled=true;call('/staff/reverse',{event_id:b.getAttribute('data-u')}).then(function(j){msg(j.message,true);show(j.customer)}).catch(function(e){msg(e.message,false);b.disabled=false})}})}
$('pin').addEventListener('submit',function(e){e.preventDefault();$('pe').hidden=true;call('/staff/login',{pin:$('pn').value}).then(function(j){tok=j.token;try{localStorage.setItem(KEY,tok)}catch(e){}$('pn').value='';open()}).catch(function(er){$('pe').textContent=er.message;$('pe').hidden=false})});
$('find').addEventListener('submit',function(e){e.preventDefault();msg('');var p=$('ph').value.trim();if(p.replace(/\\D/g,'').length!==13){msg('Type the full 13-digit CNIC number.',false);return}cnic=p;
call('/staff/lookup',{cnic:p}).then(function(j){show(j.customer)}).catch(function(er){msg(er.message,false);$('res').hidden=true})});
$('out2').onclick=lock;if(tok)open();})();`;
  return shell(p, app, body, script, nonce, `${p.name} · Counter`);
}
const join = (o) => (o.program.id_mode === 'cnic' ? joinCnic(o) : joinPhone(o));
const staff = (o) => (o.program.id_mode === 'cnic' ? staffCnic(o) : staffPhone(o));

const unavailable = ({ app }) => `<!doctype html><html lang="en"><head>${head('Stamp card not available', '#78716c', app)}</head><body style="--p:#78716c"><div class="wrap"><div class="hero"><h1>This stamp card is not available</h1><p>The business may have paused it. Please ask the staff.</p></div><div class="panel" style="text-align:center;color:var(--muted)">Check the link or QR code and try again.</div>${foot(app)}</div></body></html>`;

module.exports = { join, card, staff, unavailable };
