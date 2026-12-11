/*
 * Signature designs, pack 8: five CAR STICKER pages ("Car Sticker"). The page opens when someone scans the QR / NFC sticker on a vehicle:
 * the number plate, the car's photo and details, big Call / WhatsApp / SMS buttons to reach the owner, and the emergency information
 * (blood group, two emergency contacts, a note for first responders). The data comes from the card's Car details (extras.car) and the
 * Contact details of the plan; nothing else of the card is shown.
 *
 *   cstplate   Street Plate    white page, a big yellow number plate, rounded action buttons
 *   cstnight   Night Shield    dark page, a glowing cyan plate and glass buttons
 *   cstpass    Parking Pass    gradient header with the car photo and a ticket-style pass
 *   cstclean   Clean Owner     calm and minimal: one large green call button, details in a quiet card
 *   cstrescue  Rescue Red      emergency first: a red banner, the emergency contacts, then the owner
 */
const digits = (s) => String(s || '').replace(/[^\d+]/g, '');

function parts(k) {
  const { v, esc, url, phone, wa } = k;
  const car = (v.extras && v.extras.car && typeof v.extras.car === 'object') ? v.extras.car : {};
  const reg = String(car.reg || '').trim();
  const line = [car.make, car.model, car.color, car.year].map((x) => String(x || '').trim()).filter(Boolean).join(' · ');
  const msg = encodeURIComponent(`Hello, I am contacting you about your vehicle${reg ? ` ${reg}` : ''}.`);
  const waHref = wa ? (/wa\.me\//.test(wa) && !/[?&]text=/.test(wa) ? `${wa}${wa.includes('?') ? '&' : '?'}text=${msg}` : wa) : '';
  const btn = (cls, href, icon, label, ext) => `<a class="cs-btn ${cls}" href="${esc(href)}"${ext ? ' target="_blank" rel="noopener"' : ''}><i class="${icon}" aria-hidden="true"></i><span>${label}</span></a>`;
  const acts = [
    phone && btn('cs-call', `tel:${digits(phone)}`, 'ri-phone-fill', 'Call owner'),
    waHref && btn('cs-wa', url(waHref), 'ri-whatsapp-fill', 'WhatsApp', true),
    phone && btn('cs-sms', `sms:${digits(phone)}`, 'ri-message-2-fill', 'Send SMS'),
  ].filter(Boolean).join('');
  const contacts = [[car.emergency_name, car.emergency_phone], [car.emergency2_name, car.emergency2_phone]].filter(([, p]) => digits(p).length > 4);
  const emerg = (contacts.length || car.blood_group || car.note || car.insurance)
    ? `<section class="cs-card cs-em"><h2><i class="ri-first-aid-kit-fill" aria-hidden="true"></i>Emergency information</h2>
${car.blood_group ? `<p class="cs-row"><span>Blood group</span><b class="cs-blood">${esc(car.blood_group)}</b></p>` : ''}
${car.insurance ? `<p class="cs-row"><span>Insurance</span><b>${esc(car.insurance)}</b></p>` : ''}
${contacts.map(([n, p]) => `<a class="cs-ec" href="tel:${esc(digits(p))}"><i class="ri-phone-fill" aria-hidden="true"></i><span><b>${esc(n || 'Emergency contact')}</b><small>${esc(p)}</small></span><i class="ri-arrow-right-s-line" aria-hidden="true"></i></a>`).join('')}
${car.note ? `<p class="cs-note">${esc(car.note)}</p>` : ''}
</section>` : '';
  const photo = car.photo ? `<div class="cs-photo"><img src="${url(car.photo)}" alt="${esc(line || reg || 'Vehicle')}" loading="eager"></div>` : '';
  const plate = reg ? `<div class="cs-plate" role="img" aria-label="Number plate ${esc(reg)}"><span class="cs-reg">${esc(reg)}</span></div>` : '';
  const info = line ? `<p class="cs-car"><i class="ri-car-fill" aria-hidden="true"></i>${esc(line)}</p>` : '';
  const owner = `<div class="cs-owner"><div class="cs-av">${k.avatar()}</div><p>Vehicle owner<b>${esc(k.fullName)}</b></p></div>`;
  const hint = '<p class="cs-hint">Parked badly or something wrong? Please contact the owner.</p>';
  const actions = acts ? `<nav class="cs-acts" aria-label="Contact the owner">${acts}</nav>` : '';
  return { plate, photo, info, owner, hint, actions, emerg, reg };
}

const shell = (cls, inner) => `<div class="cs ${cls}">${inner}</div>`;

const designs = {
  cstplate: (k) => { const p = parts(k); return { main: shell('cs-plt', `${p.photo}${p.plate}${p.info}${p.hint}${p.actions}${p.owner}${p.emerg}`) }; },
  cstnight: (k) => { const p = parts(k); return { main: shell('cs-nt', `<div class="cs-top"><i class="ri-shield-check-fill" aria-hidden="true"></i>Protected vehicle</div>${p.plate}${p.info}${p.photo}${p.hint}${p.actions}${p.emerg}${p.owner}`) }; },
  cstpass: (k) => { const p = parts(k); return { main: shell('cs-ps', `<header class="cs-hero">${p.photo}<div class="cs-pass">${p.plate}${p.info}</div></header>${p.hint}${p.actions}${p.owner}${p.emerg}`) }; },
  cstclean: (k) => { const p = parts(k); return { main: shell('cs-cl', `${p.owner}<div class="cs-box">${p.plate}${p.info}</div>${p.actions}${p.photo}${p.emerg}`) }; },
  cstrescue: (k) => { const p = parts(k); return { main: shell('cs-rs', `<div class="cs-alert"><i class="ri-alarm-warning-fill" aria-hidden="true"></i><span>In an emergency, call first</span></div>${p.emerg}${p.plate}${p.info}${p.actions}${p.owner}${p.photo}`) }; },
};

const scope = (layout, css) => css.replace(/&/g, `.l-${layout}`);

const COMMON = `
& .cs{max-width:480px;margin:0 auto;padding:26px 18px 34px;box-sizing:border-box;display:grid;gap:16px;overflow-wrap:anywhere}
& .cs *{box-sizing:border-box}
& .cs a{text-decoration:none;color:inherit;-webkit-tap-highlight-color:transparent}
& .cs h2{margin:0 0 10px;font-size:15px;display:flex;align-items:center;gap:8px}
& .cs-photo{border-radius:20px;overflow:hidden;aspect-ratio:16/10;background:rgba(127,127,127,.15)}
& .cs-photo img{width:100%;height:100%;object-fit:cover;display:block}
& .cs-plate{justify-self:center;max-width:100%;padding:10px 20px;border-radius:12px;border:3px solid #111;background:#ffd400;color:#111;box-shadow:0 8px 0 -4px rgba(0,0,0,.2);position:relative}
& .cs-plate:before{content:"";position:absolute;inset:4px;border:1.5px solid rgba(0,0,0,.55);border-radius:7px;pointer-events:none}
& .cs-reg{display:block;font:800 clamp(28px,9vw,44px)/1.1 'Chakra Petch','Barlow',system-ui,sans-serif;letter-spacing:.12em;text-align:center;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
& .cs-car{margin:0;text-align:center;font-weight:600;display:flex;justify-content:center;gap:8px;align-items:center;opacity:.85}
& .cs-hint{margin:0;text-align:center;font-size:14px;opacity:.75}
& .cs-acts{display:grid;gap:10px}
& .cs-btn{display:flex;align-items:center;justify-content:center;gap:10px;min-height:56px;padding:12px 18px;border-radius:16px;font-weight:700;font-size:17px;transition:transform .2s,filter .2s}
& .cs-btn i{font-size:22px}
& .cs-btn:hover{transform:translateY(-2px);filter:brightness(1.06)}
& .cs-call{background:#16a34a;color:#fff}
& .cs-wa{background:#25d366;color:#052e16}
& .cs-sms{background:var(--p);color:#fff}
& .cs-owner{display:flex;align-items:center;gap:12px}
& .cs-owner p{margin:0;font-size:13px;opacity:.9;display:grid}
& .cs-owner b{font-size:18px}
& .cs-av{width:52px;height:52px;border-radius:50%;overflow:hidden;flex:none;display:grid;place-items:center;background:rgba(127,127,127,.18)}
& .cs .cs-av .avatar{position:static;inset:auto;float:none;margin:0;padding:0;transform:none;border:0;box-shadow:none;width:100%;height:100%;max-width:none;border-radius:50%;object-fit:cover;object-position:center;display:block}
& .cs .cs-av .avatar.ph{display:grid;place-items:center;font-weight:700;font-size:20px;line-height:1;background:transparent;color:inherit}
& .cs-card{border-radius:20px;padding:16px;border:1px solid rgba(127,127,127,.28)}
& .cs-row{display:flex;justify-content:space-between;align-items:center;margin:6px 0;gap:12px}
& .cs-row span{opacity:.7}
& .cs-blood{display:inline-grid;place-items:center;min-width:46px;height:34px;padding:0 10px;border-radius:99px;background:#dc2626;color:#fff;font-size:16px}
& .cs-ec{display:flex;align-items:center;gap:12px;padding:12px;margin-top:8px;border-radius:14px;background:rgba(127,127,127,.12)}
& .cs-ec>i:first-child{width:38px;height:38px;border-radius:50%;display:grid;place-items:center;background:#dc2626;color:#fff;flex:none}
& .cs-ec span{flex:1;display:grid;min-width:0}
& .cs-ec small{opacity:.7;font-size:13px}
& .cs-note{margin:10px 0 0;font-size:14px;line-height:1.5;white-space:pre-line}
@media(prefers-reduced-motion:reduce){& .cs *{transition:none!important;animation:none!important}}
`;

const PLT = `& .cs-plt{padding-top:30px}
& .cs-plt .cs-photo{box-shadow:0 20px 40px -26px rgba(0,0,0,.5)}
& .cs-plt .cs-btn{border-radius:99px}
& .cs-plt .cs-owner{justify-content:center;padding-top:6px}
& .cs-plt .cs-card{background:var(--bg)}`;
const NT = `& .cs-nt{color:#e6f6ff}
& .cs-nt:before{content:"";position:fixed;inset:0;z-index:-1;background:radial-gradient(120% 60% at 50% -10%,color-mix(in srgb,var(--p) 40%,transparent),transparent 60%),#070b14}
& .cs-nt .cs-top{justify-self:center;display:flex;align-items:center;gap:8px;font-size:13px;letter-spacing:.18em;text-transform:uppercase;color:#67e8f9}
& .cs-nt .cs-plate{background:#0b1220;color:#67e8f9;border-color:#67e8f9;box-shadow:0 0 26px rgba(103,232,249,.55),inset 0 0 18px rgba(103,232,249,.25)}
& .cs-nt .cs-plate:before{border-color:rgba(103,232,249,.5)}
& .cs-nt .cs-btn{background:rgba(255,255,255,.08);border:1px solid rgba(103,232,249,.45);color:#e6f6ff;backdrop-filter:blur(10px)}
& .cs-nt .cs-call{box-shadow:0 0 22px -4px #22c55e;border-color:#22c55e}
& .cs-nt .cs-card{background:rgba(255,255,255,.06);border-color:rgba(255,255,255,.18)}`;
const PS = `& .cs-ps{padding-top:0}
& .cs-ps .cs-hero{margin:0 -18px;padding:26px 18px 60px;background:linear-gradient(135deg,var(--p),var(--s));display:grid;gap:14px;border-radius:0 0 34px 34px;color:#fff}
& .cs-ps .cs-photo{box-shadow:0 18px 40px -20px rgba(0,0,0,.6);border:4px solid rgba(255,255,255,.85)}
& .cs-ps .cs-pass{margin-bottom:-90px;background:var(--bg);color:var(--tx);border-radius:20px;padding:18px 14px;display:grid;gap:10px;box-shadow:0 22px 40px -22px rgba(0,0,0,.5);position:relative}
& .cs-ps .cs-pass:before,& .cs-ps .cs-pass:after{content:"";position:absolute;bottom:-9px;width:18px;height:18px;border-radius:50%;background:var(--bg)}
& .cs-ps .cs-hint{margin-top:96px}
& .cs-ps .cs-card{background:var(--bg)}`;
const CL = `& .cs-cl{padding-top:34px}
& .cs-cl .cs-owner{flex-direction:column;text-align:center}
& .cs-cl .cs-av{width:88px;height:88px}
& .cs-cl .cs-box{border-radius:22px;padding:18px;background:color-mix(in srgb,var(--tx) 5%,var(--bg));display:grid;gap:10px}
& .cs-cl .cs-plate{border-radius:8px;box-shadow:none}
& .cs-cl .cs-call{min-height:72px;font-size:20px;border-radius:22px}
& .cs-cl .cs-wa,& .cs-cl .cs-sms{background:transparent;border:2px solid currentColor;color:var(--tx)}`;
const RS = `& .cs-rs .cs-alert{display:flex;align-items:center;justify-content:center;gap:10px;margin:-26px -18px 0;padding:16px;background:#dc2626;color:#fff;font-weight:800;font-size:17px;letter-spacing:.02em;animation:cs-pulse 2.4s ease-in-out infinite}
@keyframes cs-pulse{50%{background:#b91c1c}}
& .cs-rs .cs-em{border:2px solid #dc2626;background:color-mix(in srgb,#dc2626 7%,var(--bg))}
& .cs-rs .cs-plate{margin-top:6px}
& .cs-rs .cs-btn{border-radius:12px}`;

const CSS = [['cstplate', PLT], ['cstnight', NT], ['cstpass', PS], ['cstclean', CL], ['cstrescue', RS]].map(([l, css]) => scope(l, COMMON + css)).join('\n');

module.exports = { designs, CSS };
