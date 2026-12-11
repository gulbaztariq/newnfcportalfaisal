/*
 * Signature designs, pack 9: five LUGGAGE TAG pages ("Luggage Tag"). Opened when someone scans the QR / NFC tag on a suitcase at an airport:
 * "this bag is lost, please help it get home" with the bag's photo and details, the tag number, the trip, a reward line and big
 * Call / WhatsApp / SMS buttons for the owner and a second contact. Data: the card's Luggage details (extras.bag) and the plan's Contact details.
 *
 *   lugtag    Bag Tag       white luggage-tag shape with a punched hole and strap, tag number on top
 *   lugboard  Departure Board  dark airport board: amber split-flap style lines
 *   lugpass   Boarding Pass   ticket with a perforated edge, trip and tag number as fields
 *   lugclean  Clean Return    calm and minimal, one big call button, details in a quiet card
 *   lugfound  Found It        friendly green page that thanks the finder and mentions the reward first
 */
const digits = (s) => String(s || '').replace(/[^\d+]/g, '');

function parts(k) {
  const { v, esc, url, phone, wa } = k;
  const bag = (v.extras && v.extras.bag && typeof v.extras.bag === 'object') ? v.extras.bag : {};
  const tag = String(bag.tag || '').trim();
  const line = [bag.brand, bag.kind, bag.color, bag.size].map((x) => String(x || '').trim()).filter(Boolean).join(' · ');
  const msg = encodeURIComponent(`Hello, I found your bag${tag ? ` (tag ${tag})` : ''}.`);
  const waHref = wa ? (/wa\.me\//.test(wa) && !/[?&]text=/.test(wa) ? `${wa}${wa.includes('?') ? '&' : '?'}text=${msg}` : wa) : '';
  const btn = (cls, href, icon, label, ext) => `<a class="lg-btn ${cls}" href="${esc(href)}"${ext ? ' target="_blank" rel="noopener"' : ''}><i class="${icon}" aria-hidden="true"></i><span>${label}</span></a>`;
  const acts = [
    phone && btn('lg-call', `tel:${digits(phone)}`, 'ri-phone-fill', 'Call owner'),
    waHref && btn('lg-wa', url(waHref), 'ri-whatsapp-fill', 'WhatsApp', true),
    phone && btn('lg-sms', `sms:${digits(phone)}`, 'ri-message-2-fill', 'Send SMS'),
  ].filter(Boolean).join('');
  const contacts = [[bag.contact_name, bag.contact_phone], [bag.contact2_name, bag.contact2_phone]].filter(([, p]) => digits(p).length > 4);
  const more = contacts.length ? `<section class="lg-card"><h2><i class="ri-contacts-fill" aria-hidden="true"></i>Other people to call</h2>
${contacts.map(([n, p]) => `<a class="lg-ec" href="tel:${esc(digits(p))}"><i class="ri-phone-fill" aria-hidden="true"></i><span><b>${esc(n || 'Contact')}</b><small>${esc(p)}</small></span><i class="ri-arrow-right-s-line" aria-hidden="true"></i></a>`).join('')}</section>` : '';
  const photo = bag.photo ? `<div class="lg-photo"><img src="${url(bag.photo)}" alt="${esc(line || 'Bag')}" loading="eager"></div>` : '';
  const tagBox = tag ? `<div class="lg-tag" role="img" aria-label="Tag number ${esc(tag)}"><small>Tag</small><b>${esc(tag)}</b></div>` : '';
  const info = line ? `<p class="lg-bag"><i class="ri-suitcase-3-fill" aria-hidden="true"></i>${esc(line)}</p>` : '';
  const trip = bag.trip ? `<p class="lg-trip"><i class="ri-plane-fill" aria-hidden="true"></i>${esc(bag.trip)}</p>` : '';
  const reward = bag.reward ? `<p class="lg-reward"><i class="ri-gift-2-fill" aria-hidden="true"></i>${esc(bag.reward)}</p>` : '';
  const note = bag.note ? `<p class="lg-note">${esc(bag.note)}</p>` : '';
  const owner = `<div class="lg-owner"><div class="lg-av">${k.avatar()}</div><p>Bag owner<b>${esc(k.fullName)}</b></p></div>`;
  const hint = '<h1 class="lg-h">This bag is lost.<span>Please help it get home.</span></h1>';
  const actions = acts ? `<nav class="lg-acts" aria-label="Contact the owner">${acts}</nav>` : '';
  return { photo, tagBox, info, trip, reward, note, owner, hint, actions, more };
}

const shell = (cls, inner) => `<div class="lg ${cls}">${inner}</div>`;

const designs = {
  lugtag: (k) => { const p = parts(k); return { main: shell('lg-tg', `<div class="lg-strap" aria-hidden="true"></div><div class="lg-label"><span class="lg-hole" aria-hidden="true"></span>${p.tagBox}${p.hint}${p.photo}${p.info}${p.trip}${p.reward}${p.note}</div>${p.actions}${p.owner}${p.more}`) }; },
  lugboard: (k) => { const p = parts(k); return { main: shell('lg-bd', `<div class="lg-top"><i class="ri-plane-fill" aria-hidden="true"></i>Lost &amp; found</div>${p.hint}<div class="lg-board">${p.tagBox}${p.info}${p.trip}${p.reward}</div>${p.photo}${p.note}${p.actions}${p.more}${p.owner}`) }; },
  lugpass: (k) => { const p = parts(k); return { main: shell('lg-ps', `<div class="lg-ticket"><header><i class="ri-plane-fill" aria-hidden="true"></i><span>Baggage pass</span></header>${p.hint}${p.photo}<div class="lg-fields">${p.tagBox}${p.trip}${p.info}</div>${p.reward}${p.note}</div>${p.actions}${p.owner}${p.more}`) }; },
  lugclean: (k) => { const p = parts(k); return { main: shell('lg-cl', `${p.owner}${p.hint}${p.actions}${p.photo}<div class="lg-box">${p.tagBox}${p.info}${p.trip}${p.reward}${p.note}</div>${p.more}`) }; },
  lugfound: (k) => { const p = parts(k); return { main: shell('lg-fd', `<div class="lg-thanks"><i class="ri-heart-fill" aria-hidden="true"></i><span>Thank you for helping!</span></div>${p.reward}${p.hint}${p.photo}${p.actions}${p.info}${p.trip}${p.note}${p.owner}${p.more}`) }; },
};

const scope = (layout, css) => css.replace(/&/g, `.l-${layout}`);

const COMMON = `
& .lg{max-width:480px;margin:0 auto;padding:26px 18px 34px;box-sizing:border-box;display:grid;gap:14px;overflow-wrap:anywhere}
& .lg *{box-sizing:border-box}
& .lg a{text-decoration:none;color:inherit;-webkit-tap-highlight-color:transparent}
& .lg h1,& .lg h2{margin:0}
& .lg h2{font-size:15px;margin-bottom:10px;display:flex;align-items:center;gap:8px}
& .lg-h{font-size:clamp(24px,7.5vw,32px);line-height:1.15;text-align:center;font-weight:800}
& .lg-h span{display:block;font-weight:600;font-size:.62em;opacity:.8;margin-top:6px}
& .lg-photo{border-radius:18px;overflow:hidden;aspect-ratio:4/3;background:rgba(127,127,127,.15)}
& .lg-photo img{width:100%;height:100%;object-fit:cover;display:block}
& .lg-tag{justify-self:center;display:grid;justify-items:center;padding:8px 22px;border-radius:12px;background:var(--p);color:#fff}
& .lg-tag small{font-size:11px;letter-spacing:.2em;text-transform:uppercase;opacity:.85}
& .lg-tag b{font:800 clamp(24px,8vw,34px)/1.1 'Chakra Petch','Barlow',system-ui,sans-serif;letter-spacing:.1em}
& .lg-bag,& .lg-trip,& .lg-reward{margin:0;display:flex;align-items:center;justify-content:center;gap:8px;text-align:center;font-weight:600}
& .lg-reward{padding:10px 14px;border-radius:14px;background:#fef3c7;color:#78350f}
& .lg-note{margin:0;text-align:center;font-size:14px;line-height:1.5;white-space:pre-line;opacity:.9}
& .lg-acts{display:grid;gap:10px}
& .lg-btn{display:flex;align-items:center;justify-content:center;gap:10px;min-height:56px;padding:12px 18px;border-radius:16px;font-weight:700;font-size:17px;transition:transform .2s,filter .2s}
& .lg-btn i{font-size:22px}
& .lg-btn:hover{transform:translateY(-2px);filter:brightness(1.06)}
& .lg-call{background:#16a34a;color:#fff}
& .lg-wa{background:#25d366;color:#052e16}
& .lg-sms{background:var(--p);color:#fff}
& .lg-owner{display:flex;align-items:center;gap:12px;justify-content:center}
& .lg-owner p{margin:0;font-size:13px;opacity:.9;display:grid}
& .lg-owner b{font-size:18px}
& .lg-av{width:52px;height:52px;border-radius:50%;overflow:hidden;flex:none;display:grid;place-items:center;background:rgba(127,127,127,.18)}
& .lg .lg-av .avatar{position:static;inset:auto;float:none;margin:0;padding:0;transform:none;border:0;box-shadow:none;width:100%;height:100%;max-width:none;border-radius:50%;object-fit:cover;object-position:center;display:block}
& .lg .lg-av .avatar.ph{display:grid;place-items:center;font-weight:700;font-size:20px;line-height:1;background:transparent;color:inherit}
& .lg-card{border-radius:20px;padding:16px;border:1px solid rgba(127,127,127,.28)}
& .lg-ec{display:flex;align-items:center;gap:12px;padding:12px;margin-top:8px;border-radius:14px;background:rgba(127,127,127,.12)}
& .lg-ec>i:first-child{width:38px;height:38px;border-radius:50%;display:grid;place-items:center;background:var(--p);color:#fff;flex:none}
& .lg-ec span{flex:1;display:grid;min-width:0}
& .lg-ec small{opacity:.7;font-size:13px}
@media(prefers-reduced-motion:reduce){& .lg *{transition:none!important;animation:none!important}}
`;

const TG = `& .lg-tg{padding-top:0}
& .lg-tg .lg-strap{justify-self:center;width:34px;height:70px;background:linear-gradient(90deg,#b91c1c,#ef4444,#b91c1c);border-radius:0 0 10px 10px;margin-bottom:-26px;position:relative;z-index:1}
& .lg-tg .lg-label{position:relative;display:grid;gap:12px;padding:50px 18px 22px;border-radius:28px;background:var(--bg);border:2px solid color-mix(in srgb,var(--tx) 16%,transparent);box-shadow:0 22px 40px -26px rgba(0,0,0,.5)}
& .lg-tg .lg-hole{position:absolute;top:14px;left:50%;width:22px;height:22px;margin-left:-11px;border-radius:50%;background:color-mix(in srgb,var(--tx) 14%,var(--bg));box-shadow:inset 0 2px 4px rgba(0,0,0,.35)}
& .lg-tg .lg-card{background:var(--bg)}`;
const BD = `& .lg-bd{color:#fde68a}
& .lg-bd:before{content:"";position:fixed;inset:0;z-index:-1;background:#0b0d12}
& .lg-bd .lg-top{display:flex;align-items:center;gap:8px;font-size:13px;letter-spacing:.2em;text-transform:uppercase;color:#fbbf24}
& .lg-bd .lg-h{text-align:left;color:#fff}
& .lg-bd .lg-board{display:grid;gap:8px;padding:14px;border-radius:14px;background:#171a22;border:1px solid #2a2f3b;font-family:'Chakra Petch','Barlow',system-ui,sans-serif}
& .lg-bd .lg-tag{justify-self:start;background:#fbbf24;color:#111}
& .lg-bd .lg-bag,& .lg-bd .lg-trip,& .lg-bd .lg-reward{justify-content:flex-start;text-align:left;color:#fbbf24;font-size:17px;letter-spacing:.03em;background:transparent;padding:0}
& .lg-bd .lg-note{color:#e5e7eb}
& .lg-bd .lg-btn{border-radius:10px}
& .lg-bd .lg-card{background:#171a22;border-color:#2a2f3b}
& .lg-bd .lg-owner{color:#e5e7eb;justify-content:flex-start}`;
const PS = `& .lg-ps .lg-ticket{display:grid;gap:12px;padding:18px;border-radius:20px;background:var(--bg);border:1px solid rgba(127,127,127,.3);box-shadow:0 22px 40px -26px rgba(0,0,0,.45);position:relative;border-bottom:3px dashed rgba(127,127,127,.4)}
& .lg-ps .lg-ticket header{display:flex;align-items:center;gap:8px;font-size:12px;letter-spacing:.22em;text-transform:uppercase;color:var(--p);font-weight:700}
& .lg-ps .lg-h{text-align:left}
& .lg-ps .lg-fields{display:grid;gap:10px;padding:12px;border-radius:14px;background:color-mix(in srgb,var(--p) 8%,var(--bg))}
& .lg-ps .lg-tag{justify-self:start}
& .lg-ps .lg-bag,& .lg-ps .lg-trip{justify-content:flex-start;text-align:left}`;
const CL = `& .lg-cl{padding-top:34px}
& .lg-cl .lg-owner{flex-direction:column;text-align:center}
& .lg-cl .lg-av{width:88px;height:88px}
& .lg-cl .lg-box{border-radius:22px;padding:18px;background:color-mix(in srgb,var(--tx) 5%,var(--bg));display:grid;gap:10px}
& .lg-cl .lg-call{min-height:72px;font-size:20px;border-radius:22px}
& .lg-cl .lg-wa,& .lg-cl .lg-sms{background:transparent;border:2px solid currentColor;color:var(--tx)}`;
const FD = `& .lg-fd .lg-thanks{display:flex;align-items:center;justify-content:center;gap:10px;margin:-26px -18px 0;padding:16px;background:#16a34a;color:#fff;font-weight:800;font-size:17px}
& .lg-fd .lg-thanks i{animation:lg-beat 1.6s ease-in-out infinite}
@keyframes lg-beat{50%{transform:scale(1.25)}}
& .lg-fd .lg-reward{font-size:18px;border:2px solid #f59e0b}
& .lg-fd .lg-btn{border-radius:99px}`;

const CSS = [['lugtag', TG], ['lugboard', BD], ['lugpass', PS], ['lugclean', CL], ['lugfound', FD]].map(([l, css]) => scope(l, COMMON + css)).join('\n');

module.exports = { designs, CSS };
