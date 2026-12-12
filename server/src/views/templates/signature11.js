/*
 * Signature designs, pack 11: more STACKED DECK designs, each following one of the owner's reference app UIs. They share the deck
 * engine of pack 10 (signature10.js: section cards that swipe with the finger, section buttons, the bottom save bar) and add their
 * own header and look:
 *
 *   dkpulse   Pulse    the music app: lavender glass, a full photo "reel" with glass action buttons down the side and a message bar
 *   dkvoyage  Voyage   the AI travel guide profile: sky-blue light rays, square photo, yellow and blue tags, a 3-number row
 *   dkmotion  Motion   the AthletiQ fitness app: a big cut-out photo, light title weights, pastel gradient button, dark capsule tabs
 *   dkreward  Reward   the reward app: a teal header, overlapping round photo, pastel icon tiles, orange accents and banner
 *   dkstudio  Studio   the project manager app: "Hello, name!", outlined chips, a lavender mosaic headline card, grey/black/lavender cards
 *   dkaura    Aura     the Vcard app: a purple-to-orange card with round glass action buttons, underlined tabs
 *   dkiris    Iris     the purple "My Profile" app: purple header and card, colourful skill pills, pastel rounded cards, icon bar
 *   dkledger  Ledger   the e-commerce profile: centred photo, dashed divider, small round buttons, a navy segmented control
 *
 * All user text is escaped (esc) and every address goes through url(), as in render.js.
 */
const { base, SCRIPT, COMMON } = require('./signature10');

const designs = {};
const tabs = (b, cls, btn, inner) => (b.keys.length > 1 ? `<nav class="${cls}" role="tablist" aria-label="Sections">${b.keys.map((key, i) => b.tab(key, i, btn, inner ? inner(key) : undefined)).join('')}</nav>` : '');
const socs = (k) => (k.sec.social && k.socials.length ? `<div class="dk-socs">${k.socialLinks('dk-soc')}</div>` : '');
const bg = (src, url) => (src ? ` style="background-image:url('${url(src)}')"` : '');
const wrap = (cls, inner) => `<div class="dk ${cls}">${inner}</div>`;

/* Pulse: the music app */
designs.dkpulse = (k) => {
  const { v, esc, url, fullName, verified, role, avatar, share, install, blocks } = k;
  const b = base(k);
  const photo = v.cover_image || v.profile_image;
  const msg = blocks.enquiry ? '<button type="button" class="pu-msg" data-enq><span>Send a message...</span><i class="ri-send-plane-2-fill" aria-hidden="true"></i></button>'
    : v.email ? `<a class="pu-msg" href="mailto:${esc(v.email)}"><span>Send a message...</span><i class="ri-send-plane-2-fill" aria-hidden="true"></i></a>` : '';
  return {
    main: wrap('dk-pulse', `<div class="pu-reel"${bg(photo, url)}>${photo ? '' : avatar()}
<div class="pu-bar">${share('pu-g', '<i class="ri-share-forward-line" aria-hidden="true"></i>')}<a class="pu-g" href="#deck" aria-label="Sections"><i class="ri-more-fill" aria-hidden="true"></i></a></div>
<div class="pu-side">${k.acts.map((a) => k.A(a, 'pu-s', `<i class="${a.icon}" aria-hidden="true"></i><small>${a.label}</small>`)).join('')}</div>
<div class="pu-cap"><div class="pu-who"><span class="pu-av">${avatar()}</span><b>${esc(fullName)}${verified}</b>${b.main ? k.A(b.main, 'pu-f', b.main.label) : ''}</div>
${role ? `<p>${esc(role)}</p>` : ''}${v.company || v.location ? `<span class="pu-chip"><i class="ri-music-2-line" aria-hidden="true"></i>${esc(v.company || v.location)}</span>` : ''}${msg}</div></div>
${socs(k)}${tabs(b, 'dk-pills', 'dk-pill')}${b.deck(b.keys)}${install}`),
    dock: b.dock('pu-dock'), script: SCRIPT,
  };
};

/* Voyage: the AI travel guide profile */
designs.dkvoyage = (k) => {
  const { v, esc, first, rest, verified, role, avatar, share, install } = k;
  const b = base(k);
  return {
    main: wrap('dk-voyage', `<header class="vo-top">${share('vo-c', '<i class="ri-share-forward-line" aria-hidden="true"></i>')}<b>Profile</b><a class="vo-c" href="#deck" aria-label="Sections"><i class="ri-more-fill" aria-hidden="true"></i></a></header>
<div class="vo-id"><div class="vo-ph">${avatar()}<i class="${v.is_verified ? 'ri-check-line' : 'ri-user-3-line'}" aria-hidden="true"></i></div><div>
<h1 class="name">${esc(first)}${rest ? ` ${esc(rest)}` : ''}${verified}</h1>${v.location ? `<p class="vo-loc"><i class="ri-map-2-line" aria-hidden="true"></i>${esc(v.location)}</p>` : ''}
<div class="vo-tags">${role ? `<span class="t1">${esc(String(role).slice(0, 26))}</span>` : ''}${v.company ? `<span class="t2">${b.short(v.company, 22)}</span>` : ''}</div></div></div>
<div class="vo-nums">${b.stats.map(([n, , l]) => `<span><b>${b.fmt(n)}</b><small>${l}</small></span>`).join('')}</div>
${socs(k)}<h2 class="vo-h">Your ${esc(first)} profile</h2>${tabs(b, 'dk-pills', 'dk-pill')}${b.deck(b.keys)}${install}`),
    dock: b.dock('vo-dock'), script: SCRIPT,
  };
};

/* Motion: the AthletiQ fitness app */
designs.dkmotion = (k) => {
  const { v, esc, first, rest, verified, role, avatar, share, install, sentence } = k;
  const b = base(k);
  return {
    main: wrap('dk-motion', `<header class="mo-top"><span><i class="ri-arrow-left-s-line" aria-hidden="true"></i>${v.company ? b.short(v.company, 24) : 'Profile'}</span>${share('mo-sh', '<i class="ri-share-box-line" aria-hidden="true"></i>')}</header>
<div class="mo-ph">${avatar()}</div>
<h1 class="name">${esc(first)}${rest ? ` ${esc(rest)}` : ''}${verified}${role ? ` <span>${esc(String(role).slice(0, 30))}</span>` : ''}</h1>
${v.location || v.company ? `<p class="mo-sub">${[v.company, v.location].filter(Boolean).map((x) => b.short(x, 26)).join(' &bull; ')}</p>` : ''}
${sentence ? `<p class="mo-d">${esc(sentence)}</p>` : ''}
<div class="mo-st">${b.stats.map(([n, , l]) => `<span><small>${l}</small><b>${b.fmt(n)}</b></span>`).join('')}</div>
${b.main ? k.A(b.main, 'mo-go', `<i class="${b.main.icon}" aria-hidden="true"></i>${b.main.label}`) : ''}${socs(k)}
${b.deck(b.keys)}${tabs(b, 'mo-nav', 'mo-t', (key) => `<i class="${b.icon(key)}" aria-hidden="true"></i><span>${b.label(key)}</span>`)}${install}`),
    dock: b.dock('mo-dock'), script: SCRIPT,
  };
};

/* Reward: the reward app */
designs.dkreward = (k) => {
  const { v, esc, fullName, verified, avatar, share, install, socials, L, role } = k;
  const b = base(k);
  const tiles = [[Number(v.views) || 0, 'ri-star-fill', 'Views', 'y'], [(k.services || []).length, 'ri-trophy-fill', L.services || 'Services', 'o'], [(k.gallery || []).length, 'ri-image-fill', L.gallery || 'Gallery', 'p'], [socials.length, 'ri-flashlight-fill', L.social || 'Social', 'y']];
  return {
    main: wrap('dk-reward', `<div class="rw-head"><a class="rw-sq" href="#deck" aria-label="Sections"><i class="ri-apps-2-line" aria-hidden="true"></i></a>${k.acts[0] ? k.A(k.acts[0], 'rw-sq', `<i class="${k.acts[0].icon}" aria-hidden="true"></i>`) : ''}</div>
<div class="rw-body"><div class="rw-row"><div class="rw-av">${avatar()}</div>${b.main ? k.A(b.main, 'rw-fr', `<i class="ri-add-line" aria-hidden="true"></i>${b.main.label}`) : ''}</div>
<div class="rw-row"><div><h1 class="name">${esc(fullName)}${verified}</h1>${role || v.email ? `<p class="rw-mail">${esc(role || '')}${role && v.email ? ' · ' : ''}${esc(v.email || '')}</p>` : ''}</div><div class="rw-ff">${b.stats.slice(0, 2).map(([n, , l]) => `<span><b>${b.fmt(n)}</b><small>${l}</small></span>`).join('')}</div></div>
<div class="rw-tiles">${tiles.map(([n, ic, l, c], i) => `<span class="rw-t">${i === 1 ? '<em>Recent</em>' : ''}<i class="${ic} ${c}" aria-hidden="true"></i><b>${b.fmt(n)}</b><small>${l}</small></span>`).join('')}</div>
${socs(k)}${tabs(b, 'dk-pills', 'dk-pill')}${b.deck(b.keys)}
<div class="rw-ban"><div><b>Share my card</b><small>Send it to a friend in one tap</small></div>${share('rw-bs', '<i class="ri-share-forward-fill" aria-hidden="true"></i>')}</div>${install}</div>`),
    dock: b.dock('rw-dock'), script: SCRIPT,
  };
};

/* Studio: the project manager app */
designs.dkstudio = (k) => {
  const { v, esc, first, verified, role, avatar, share, install, hoursText, sentence } = k;
  const b = base(k);
  const chips = [v.company && ['ri-building-line', b.short(v.company, 22)], v.location && ['ri-map-pin-line', b.short(v.location, 18)], hoursText && ['ri-time-line', esc(hoursText)]].filter(Boolean);
  return {
    main: wrap('dk-studio', `<header class="st-top"><span class="st-av">${avatar()}</span>${share('st-c', '<i class="ri-share-forward-line" aria-hidden="true"></i>')}<a class="st-c" href="#deck" aria-label="Sections"><i class="ri-apps-2-line" aria-hidden="true"></i></a></header>
<h1 class="name">Hello, <b>${esc(first)}</b>!${verified}</h1>${role ? `<p class="st-sub">${esc(role)}</p>` : ''}
${chips.length ? `<div class="st-chips">${chips.map(([ic, t]) => `<span><i class="${ic}" aria-hidden="true"></i>${t}</span>`).join('')}</div>` : ''}
<div class="st-hero"><p class="st-small"><span>${esc(sentence || 'Get in touch with me.')}</span></p><p class="st-big"><span>${esc(String(role || v.company || 'Work with me').slice(0, 40))}.</span></p>${b.main ? k.A(b.main, 'st-go', `<span>Let's talk!</span><i class="ri-arrow-right-line" aria-hidden="true"></i>`) : ''}</div>
${socs(k)}${tabs(b, 'dk-pills', 'dk-pill')}${b.deck(b.keys)}${install}`),
    dock: b.dock('st-dock'), script: SCRIPT,
  };
};

/* Aura: the Vcard app */
designs.dkaura = (k) => {
  const { v, esc, url, fullName, verified, role, avatar, share, install, mapHref } = k;
  const b = base(k);
  const site = v.social_links?.website;
  const four = [k.acts.find((a) => a.icon === 'ri-phone-fill'), k.acts.find((a) => a.icon === 'ri-mail-fill'), site && { href: url(site), icon: 'ri-global-line', label: 'Website', ext: true }, mapHref && { href: url(mapHref), icon: 'ri-map-pin-2-fill', label: 'Location', ext: true }].filter(Boolean);
  return {
    main: wrap('dk-aura', `<header class="au-top">${share('au-c', '<i class="ri-share-forward-line" aria-hidden="true"></i>')}<b>My card</b><a class="au-c" href="#deck" aria-label="Sections"><i class="ri-more-2-fill" aria-hidden="true"></i></a></header>
<div class="au-card"><div class="au-av">${avatar()}</div><h1 class="name">${esc(fullName)}${verified}</h1>${role ? `<p>${esc(role)}</p>` : ''}
<div class="au-acts">${four.map((a) => k.A(a, 'au-a', `<i class="${a.icon}" aria-hidden="true"></i><small>${a.label}</small>`)).join('')}</div></div>
${socs(k)}${tabs(b, 'au-tabs', 'au-t', (key) => `<span>${b.label(key)}</span>`)}${b.deck(b.keys)}${install}`),
    dock: b.dock('au-dock'), script: SCRIPT,
  };
};

/* Iris: the purple "My Profile" app */
designs.dkiris = (k) => {
  const { esc, fullName, verified, role, avatar, share, install, phone } = k;
  const b = base(k);
  const skills = (k.services || []).map((s) => s.name).filter(Boolean).slice(0, 6);
  return {
    main: wrap('dk-iris', `<div class="ir-head"><header class="ir-top">${share('ir-i', '<i class="ri-menu-2-line" aria-hidden="true"></i>')}<b>My Profile</b><a class="ir-i" href="#deck" aria-label="Sections"><i class="ri-edit-box-line" aria-hidden="true"></i></a></header>
<div class="ir-card"><div class="ir-av">${avatar()}</div><h1 class="name">${esc(fullName)}${verified}</h1>${role ? `<p>${esc(role)}</p>` : ''}${phone ? `<p>${esc(phone)}</p>` : ''}
<div class="ir-st">${b.stats.slice(0, 2).map(([n, ic]) => `<span><i class="${ic}" aria-hidden="true"></i>${b.fmt(n)}</span>`).join('')}</div></div></div>
${skills.length ? `<h2 class="ir-h">Skill</h2><div class="ir-sk">${skills.map((s) => `<span>${esc(String(s).slice(0, 28))}</span>`).join('')}</div>` : ''}
${socs(k)}${b.deck(b.keys)}${tabs(b, 'ir-nav', 'ir-n', (key) => `<i class="${b.icon(key)}" aria-hidden="true"></i><span>${b.label(key)}</span>`)}${install}`),
    dock: b.dock('ir-dock'), script: SCRIPT,
  };
};

/* Ledger: the e-commerce profile */
designs.dkledger = (k) => {
  const { v, esc, fullName, verified, avatar, share, install, role } = k;
  const b = base(k);
  return {
    main: wrap('dk-ledger', `<div class="le-id"><div class="le-av">${avatar()}</div><h1 class="name">${esc(fullName)}${verified}</h1>${role ? `<p class="le-r">${esc(role)}</p>` : ''}${v.email ? `<p>${esc(v.email)}</p>` : ''}</div>
<div class="le-acts">${k.acts.slice(0, 3).map((a) => k.A(a, 'le-a', `<i class="${a.icon}" aria-hidden="true"></i>`)).join('')}${share('le-a', '<i class="ri-more-fill" aria-hidden="true"></i>')}</div>
${socs(k)}${tabs(b, 'le-seg', 'le-s', (key) => `<span>${b.label(key)}</span>`)}${b.deck(b.keys)}${install}`),
    dock: b.dock('le-dock'), script: SCRIPT,
  };
};

const scope = (layout, css) => css.replace(/&/g, `.l-${layout}`);
const card = (bgc, tx, mu, cardc, extra = '') => `& .dk-card{background:${bgc};--tx:${tx};--muted:${mu};--card:${cardc};--chip:${cardc};--line:${tx}14;--sh:none;color:${tx}${extra}}`;

const PULSE = `&{color:#1d1640;background:linear-gradient(165deg,#e8d9ff 0,#d3d8ff 35%,#f0d4f2 65%,#c9bbff 100%)}
& .pu-reel{position:relative;height:min(600px,138vw);border-radius:32px;overflow:hidden;background:linear-gradient(160deg,#f3a6d8,#8b6cf6) center/cover;color:#fff;box-shadow:0 30px 60px -30px #4b2fb399;animation:dk-rise .7s var(--ease) both}
& .pu-reel>.avatar{position:absolute;inset:0;border-radius:0;font-size:110px}
& .pu-reel:after{content:"";position:absolute;inset:45% 0 0;background:linear-gradient(transparent,#2a1d6bcc)}
& .pu-bar{position:absolute;inset:14px 14px auto;display:flex;justify-content:space-between;z-index:1}
& .pu-g,& .pu-s i,& .pu-f,& .pu-chip,& .pu-msg{background:#ffffff33;backdrop-filter:blur(12px);border:1px solid #ffffff4d;color:#fff}
& .pu-g{width:40px;height:40px;border-radius:50%;display:grid;place-items:center;font-size:18px;cursor:pointer;text-decoration:none}
& .pu-side{position:absolute;right:12px;bottom:150px;display:grid;gap:12px;z-index:1}
& .pu-s{display:grid;justify-items:center;gap:3px;color:#fff;text-decoration:none;font-size:10px}
& .pu-s i{width:42px;height:42px;border-radius:50%;display:grid;place-items:center;font-size:18px}
& .pu-cap{position:absolute;left:14px;right:66px;bottom:14px;z-index:1;display:grid;gap:8px;justify-items:start}
& .pu-who{display:flex;align-items:center;gap:8px;font-size:13px}
& .pu-av{width:30px;height:30px;border-radius:50%;overflow:hidden;border:1.5px solid #fff;flex:none}
& .pu-f{padding:4px 12px;border-radius:999px;font-size:11.5px;text-decoration:none}
& .pu-cap p{margin:0;font-size:15px;font-weight:600;line-height:1.3}
& .pu-chip{display:inline-flex;align-items:center;gap:6px;padding:6px 12px;border-radius:999px;font-size:11.5px}
& .pu-msg{width:calc(100% + 52px);display:flex;align-items:center;justify-content:space-between;padding:6px 6px 6px 16px;border-radius:999px;font:inherit;font-size:12.5px;cursor:pointer;text-decoration:none}
& .pu-msg i{width:36px;height:36px;border-radius:50%;display:grid;place-items:center;background:var(--p)}
& .dk-pill{background:#ffffff8c;color:#3b2f73;box-shadow:inset 0 0 0 1px #ffffffb3}
& .dk-pill.on{background:var(--p);color:#fff}
& .dk-ghost{background:#ffffffa6}& .dk-ghost.g2{background:#ffffff59}
${card('#ffffffd9', '#1d1640', '#6c6496', '#f4f0ff', ';backdrop-filter:blur(16px);box-shadow:0 26px 50px -30px #4b2fb380')}
&~.pu-dock{background:#ffffffb3;backdrop-filter:blur(16px);border:1px solid #fff}
&~.pu-dock .dk-save{background:var(--p);color:#fff}
&~.pu-dock .dk-round{background:#ffffffcc;color:#3b2f73}`;

const VOYAGE = `&{color:#1c2433;background:repeating-conic-gradient(from 180deg at 50% -40px,#ffffff2e 0 3deg,transparent 3deg 11deg) 0 0/100% 380px no-repeat,linear-gradient(180deg,#b9d4f3 0,#dbe8f7 200px,#f4f6fa 420px)}
& .vo-top{display:flex;align-items:center;justify-content:space-between;animation:dk-rise .6s var(--ease) both}
& .vo-top b{font-size:17px}
& .vo-c{width:42px;height:42px;border-radius:50%;display:grid;place-items:center;font-size:18px;border:0;background:#ffffffb3;color:#1c2433;cursor:pointer;text-decoration:none}
& .vo-id{display:flex;gap:16px;align-items:center;margin-top:26px;animation:dk-rise .7s .05s var(--ease) both}
& .vo-ph{position:relative;width:96px;height:96px;flex:none;border-radius:22px}
& .vo-ph .avatar{border-radius:22px;font-size:34px}
& .vo-ph i{position:absolute;right:-4px;bottom:-4px;width:26px;height:26px;border-radius:50%;display:grid;place-items:center;font-size:13px;background:#1c2433;color:#fff;border:2px solid #fff}
& .dk-voyage .name{font-size:22px;font-weight:700}
& .dk-voyage .name i{font-size:16px;margin-left:5px;color:var(--p)}
& .vo-loc{margin:4px 0 0;font-size:12.5px;color:#5b6475;display:flex;gap:5px;align-items:center}
& .vo-tags{display:flex;flex-wrap:wrap;gap:6px;margin-top:8px}
& .vo-tags span{padding:4px 12px;border-radius:999px;font-size:11.5px;font-weight:600}
& .vo-tags .t1{background:var(--s);color:#3b2a00}
& .vo-tags .t2{background:color-mix(in srgb,var(--p) 55%,#fff);color:#fff}
& .vo-nums{display:flex;margin-top:24px}
& .vo-nums span{flex:1;display:grid;justify-items:center}
& .vo-nums span+span{border-left:1px solid #1c243326}
& .vo-nums b{font-size:28px;font-weight:400;line-height:1.1}
& .vo-nums small{font-size:12px;color:#5b6475}
& .vo-h{margin:24px 0 0;font-size:17px}
& .dk-pill{background:#fff;color:#1c2433;box-shadow:0 4px 14px -8px #1c243340}
& .dk-pill.on{background:var(--p);color:#fff}
& .dk-ghost{background:#fff;box-shadow:0 -4px 14px -8px #1c243340}& .dk-ghost.g2{background:#ffffffa6}
${card('#fff', '#1c2433', '#5b6475', '#f5f7fa', ';box-shadow:0 20px 40px -26px #1c243366')}
&~.vo-dock{background:#ffffffe6;backdrop-filter:blur(16px);box-shadow:0 18px 40px -20px #1c243366}
&~.vo-dock .dk-save{background:var(--p);color:#fff}
&~.vo-dock .dk-round{background:#eef2f8;color:#1c2433}`;

const MOTION = `&{color:#141833;background:linear-gradient(180deg,#fff 0,#f1f2fc 420px,#e4e7fb 100%)}
& .mo-top{display:flex;align-items:center;justify-content:space-between;font-size:13px;color:#141833}
& .mo-top span{display:flex;align-items:center;gap:2px}
& .mo-sh{border:0;background:none;font-size:20px;color:#141833;cursor:pointer}
& .mo-ph{height:min(380px,90vw);margin:8px -16px 0;-webkit-mask:linear-gradient(#000 72%,transparent);mask:linear-gradient(#000 72%,transparent);animation:dk-rise .8s var(--ease) both}
& .mo-ph .avatar{border-radius:0;object-position:center 20%;font-size:110px}
& .dk-motion .name{font-size:24px;font-weight:700;margin-top:-6px}
& .dk-motion .name span{font-weight:300}
& .dk-motion .name i{font-size:16px;color:var(--p)}
& .mo-sub{margin:4px 0 0;font-size:11.5px;color:#4b4f6b}
& .mo-d{margin:10px 0 0;font-size:12.5px;color:#4b4f6b;line-height:1.5}
& .mo-st{display:flex;gap:10px;margin-top:14px}
& .mo-st span{flex:1;display:grid}
& .mo-st small{font-size:11px;color:#6b6f8c}
& .mo-st b{font-size:22px;font-weight:500}
& .mo-go{display:flex;align-items:center;justify-content:center;gap:8px;height:52px;margin-top:20px;border-radius:999px;color:#fff;font-weight:600;text-decoration:none;background:linear-gradient(90deg,var(--s),color-mix(in srgb,var(--p) 55%,#fff))}
& .dk-ghost.g1{background:#d6cbfa}& .dk-ghost.g2{background:#e6e0fc}
${card('linear-gradient(180deg,#c3b2f6 0 62px,#fff 62px)', '#141833', '#6b6f8c', '#f4f3fd', ';box-shadow:0 24px 44px -28px #3b2fb380')}
& .dk-card .sec:first-child h3{color:#fff;font-size:15px;letter-spacing:0;text-transform:none;margin-bottom:26px}
& .dk-card .sec:first-child h3 i{color:#fff}
& .dk-dots{color:#141833}
& .mo-nav{display:flex;gap:4px;overflow-x:auto;scrollbar-width:none;margin:16px -4px 0;padding:6px;border-radius:999px;background:#fff}
& .mo-nav::-webkit-scrollbar{display:none}
& .mo-t{flex:none;display:flex;align-items:center;gap:8px;padding:6px 12px;border:0;border-radius:999px;background:none;font:inherit;font-size:10.5px;font-weight:600;letter-spacing:.06em;text-transform:uppercase;color:#141833;cursor:pointer}
& .mo-t i{display:none;width:30px;height:30px;border-radius:50%;place-items:center;font-size:15px;background:#b9a6f4;color:#141833}
& .mo-t.on{background:#141833;color:#fff;padding-left:4px}
& .mo-t.on i{display:grid}
&~.mo-dock{background:#ffffffe6;backdrop-filter:blur(16px);box-shadow:0 18px 40px -20px #3b2fb366}
&~.mo-dock .dk-save{background:#141833;color:#fff}
&~.mo-dock .dk-round{background:#efedfc;color:#141833}`;

const REWARD = `&{color:#151515;background:#f2f2f2;--or:color-mix(in srgb,var(--p) 45%,#ff6a00)}
&~.dk-dock{--or:color-mix(in srgb,var(--p) 45%,#ff6a00)}
& .dk{padding:0 0 8px}
& .rw-head{height:150px;background:var(--s);display:flex;justify-content:space-between;align-items:flex-start;padding:16px}
& .rw-sq{width:42px;height:42px;border-radius:12px;display:grid;place-items:center;font-size:18px;border:0;background:#fff;color:#151515;cursor:pointer;text-decoration:none}
& .rw-body{margin-top:-36px;padding:0 16px;border-radius:26px 26px 0 0;background:#f2f2f2;position:relative}
& .rw-row{display:flex;align-items:flex-end;justify-content:space-between;gap:10px}
& .rw-av{width:84px;height:84px;margin-top:-38px;border-radius:50%;border:4px solid #f2f2f2;overflow:hidden}
& .rw-fr{display:inline-flex;align-items:center;gap:4px;padding:6px 14px;border-radius:999px;font-size:12px;font-weight:600;color:var(--or);border:1.5px solid var(--or);text-decoration:none}
& .dk-reward .name{font-size:18px;font-weight:700;margin-top:10px}
& .dk-reward .name i{font-size:15px;color:var(--or)}
& .rw-mail{margin:2px 0 0;font-size:12px;color:#6b6b6b}
& .rw-ff{display:flex;gap:18px}
& .rw-ff span{display:grid;justify-items:center}
& .rw-ff b{font-size:16px}& .rw-ff small,& .rw-t small{font-size:11px;color:#6b6b6b}
& .rw-tiles{display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-top:18px}
& .rw-t{position:relative;display:grid;gap:4px;padding:14px;border-radius:16px;background:#fff}
& .rw-t i{width:34px;height:34px;border-radius:10px;display:grid;place-items:center;font-size:16px}
& .rw-t .y{background:#fff3c4;color:#e0a100}& .rw-t .o{background:#ffe3cf;color:var(--or)}& .rw-t .p{background:#ffe1e1;color:#e04848}
& .rw-t b{font-size:17px;margin-top:6px}
& .rw-t em{position:absolute;right:0;top:0;padding:3px 10px;border-radius:0 16px 0 10px;font-size:10px;font-style:normal;font-weight:600;background:#ffd8bd;color:var(--or)}
& .dk-pill{background:#fff;color:#151515}
& .dk-pill.on{background:var(--or);color:#fff}
& .dk-ghost{background:#fff;box-shadow:0 -4px 12px -8px #0003}& .dk-ghost.g2{background:#ffffffb3}
${card('#fff', '#151515', '#6b6b6b', '#f6f6f6', ';border-radius:20px;box-shadow:0 18px 36px -24px #0004')}
& .dk-dots{color:#151515}
& .rw-ban{display:flex;align-items:center;justify-content:space-between;gap:12px;margin-top:20px;padding:16px;border-radius:18px;color:#fff;background:linear-gradient(120deg,var(--or),color-mix(in srgb,var(--or) 70%,#ffb070))}
& .rw-ban b{display:block;font-size:15px}& .rw-ban small{font-size:11.5px;opacity:.9}
& .rw-bs{width:44px;height:44px;flex:none;border-radius:50%;display:grid;place-items:center;font-size:18px;border:0;background:#fff;color:var(--or);cursor:pointer}
&~.rw-dock{background:#fff;box-shadow:0 18px 40px -20px #0005}
&~.rw-dock .dk-save{background:var(--or);color:#fff}
&~.rw-dock .dk-round{background:#f2f2f2;color:#151515}`;

const STUDIO = `&{color:#161616;background:#f5f5f5}
& .st-top{display:flex;align-items:center;gap:8px}
& .st-av{width:42px;height:42px;border-radius:50%;overflow:hidden;margin-right:auto}
& .st-c{width:42px;height:42px;border-radius:50%;display:grid;place-items:center;font-size:18px;border:1.5px solid #d6d6d6;background:#fff;color:#161616;cursor:pointer;text-decoration:none}
& .dk-studio .name{font-size:34px;font-weight:400;margin-top:18px;animation:dk-rise .6s var(--ease) both}
& .dk-studio .name b{font-weight:700}& .dk-studio .name i{font-size:18px;color:var(--p)}
& .st-sub{margin:4px 0 0;font-size:13px;color:#6b6b6b}
& .st-chips{display:flex;flex-wrap:wrap;gap:8px;margin-top:16px}
& .st-chips span{display:inline-flex;align-items:center;gap:6px;padding:8px 13px;border-radius:999px;font-size:12px;font-weight:600;border:1.5px solid #d0d0d0;background:#fff}
& .st-hero{position:relative;margin-top:20px;padding:20px 18px 18px;border-radius:26px;overflow:hidden;background:conic-gradient(from 90deg at 30% 40%,#a57ee6 0 25%,#b48cf0 0 50%,#9c72df 0 75%,#bf9bf3 0) 0 0/50% 50%,var(--s)}
& .st-small{margin:0;max-width:70%;font-size:12px;font-weight:600;line-height:1.5}
& .st-small span,& .st-big span{-webkit-box-decoration-break:clone;box-decoration-break:clone;padding:1px 6px;background:#d9c3fb}
& .st-big{margin:56px 0 0;font-size:34px;line-height:1.12;font-weight:800;letter-spacing:-.02em}
& .st-big span{background:#c8a8f7}
& .st-go{display:flex;align-items:center;justify-content:space-between;margin-top:22px;padding:6px 6px 6px 20px;border-radius:999px;background:#1e1e1e;color:#fff;font-size:14px;font-weight:600;text-decoration:none}
& .st-go i{width:40px;height:40px;border-radius:50%;display:grid;place-items:center;background:#fff;color:#1e1e1e;font-size:18px}
& .dk-pill{background:#fff;color:#161616;box-shadow:inset 0 0 0 1.5px #d0d0d0}
& .dk-pill.on{background:#161616;color:#fff;box-shadow:none}
& .dk-ghost.g1{background:#cfcfcf}& .dk-ghost.g2{background:#e2e2e2}
${card('#e4e4e4', '#161616', '#5f5f5f', '#f2f2f2')}
& .dk-card:nth-of-type(3n+2){background:#262626;--tx:#f4f4f4;--muted:#b5b5b5;--card:#333;--chip:#333;--line:#ffffff1a;color:#f4f4f4}
& .dk-card:nth-of-type(3n){background:#c7a6f6;--card:#d8c0fa;--chip:#d8c0fa}
& .dk-card .sec h3{display:inline-flex;padding:5px 12px;border-radius:999px;border:1.5px solid currentColor;color:var(--tx)}
& .dk-dots{color:#161616}
&~.st-dock{background:#dcdcdccc;backdrop-filter:blur(14px)}
&~.st-dock .dk-save{background:#161616;color:#fff}
&~.st-dock .dk-round{background:#c9c9c9;color:#161616}`;

const AURA = `&{color:#1d1b3a;background:linear-gradient(140deg,#fff3ea 0,#f4ecff 50%,#e7e2ff 100%)}
& .au-top{display:flex;align-items:center;justify-content:space-between}
& .au-top b{font-size:16px}
& .au-c{width:40px;height:40px;border-radius:50%;display:grid;place-items:center;font-size:18px;border:0;background:#fff;color:#1d1b3a;cursor:pointer;text-decoration:none}
& .au-card{margin-top:18px;padding:26px 16px 20px;border-radius:26px;text-align:center;color:#fff;background:linear-gradient(160deg,var(--p) 0,color-mix(in srgb,var(--p) 40%,#ff8a5c) 100%);box-shadow:0 28px 50px -28px var(--p);animation:dk-rise .7s var(--ease) both}
& .au-av{width:88px;height:88px;margin:0 auto;border-radius:50%;overflow:hidden;border:3px solid #ffffffb3}
& .dk-aura .name{text-align:center;font-size:21px;font-weight:700;margin-top:12px}
& .dk-aura .name i,& .ir-card .name i{color:#fff}
& .au-card p{margin:2px 0 0;font-size:12.5px;opacity:.85}
& .au-acts{display:flex;justify-content:center;gap:14px;margin-top:18px}
& .au-a{display:grid;justify-items:center;gap:5px;color:#fff;text-decoration:none;font-size:10.5px}
& .au-a i{width:46px;height:46px;border-radius:50%;display:grid;place-items:center;font-size:19px;background:#ffffff33;border:1px solid #ffffff4d}
& .au-tabs{display:flex;gap:18px;overflow-x:auto;scrollbar-width:none;margin-top:20px;border-bottom:1px solid #1d1b3a1a}
& .au-tabs::-webkit-scrollbar{display:none}
& .au-t{flex:none;padding:10px 2px;border:0;background:none;font:inherit;font-size:13px;font-weight:600;color:#7a7896;cursor:pointer;box-shadow:inset 0 -2px 0 transparent;transition:color .3s,box-shadow .3s}
& .au-t.on{color:var(--p);box-shadow:inset 0 -2.5px 0 var(--p)}
& .dk-ghost{background:#fff;box-shadow:0 -4px 14px -8px #1d1b3a40}& .dk-ghost.g2{background:#ffffffa6}
${card('#fff', '#1d1b3a', '#6f6c8f', '#f6f4ff', ';box-shadow:0 22px 40px -26px #4b3bb566')}
& .dk-dots{color:#1d1b3a}
&~.au-dock{background:#ffffffe6;backdrop-filter:blur(16px);box-shadow:0 18px 40px -20px #4b3bb566}
&~.au-dock .dk-save{background:var(--p);color:#fff}
&~.au-dock .dk-round{background:#fff;color:var(--p);border:1.5px solid color-mix(in srgb,var(--p) 40%,#fff)}`;

const IRIS = `&{color:#1e2340;background:#eeeefa}
& .dk{padding-top:0}
& .ir-head{margin:0 -16px;padding:16px 16px 0;background:linear-gradient(180deg,var(--p) 0 70%,transparent 70%)}
& .ir-top{display:flex;align-items:center;justify-content:space-between;color:#fff}
& .ir-top b{font-size:19px}
& .ir-i{width:38px;height:38px;display:grid;place-items:center;font-size:20px;border:0;background:none;color:#fff;cursor:pointer;text-decoration:none}
& .ir-card{margin:16px 6px 0;padding:22px 16px 18px;border-radius:22px;text-align:center;color:#fff;background:linear-gradient(150deg,color-mix(in srgb,var(--p) 85%,#000),color-mix(in srgb,var(--p) 70%,#fff));box-shadow:0 26px 40px -24px var(--p);animation:dk-rise .7s var(--ease) both}
& .ir-av{width:76px;height:76px;margin:0 auto;border-radius:50%;overflow:hidden;border:3px solid #fff}
& .dk-iris .name{text-align:center;font-size:18px;font-weight:700;margin-top:10px}
& .dk-iris .name i{color:#fff}
& .ir-card p{margin:3px 0 0;font-size:12px;opacity:.9}
& .ir-st{display:flex;justify-content:center;gap:16px;margin-top:12px;font-size:12px}
& .ir-st span{display:flex;align-items:center;gap:4px}
& .ir-h{margin:22px 0 10px;font-size:16px}
& .ir-sk{display:flex;flex-wrap:wrap;gap:8px}
& .ir-sk span{padding:8px 16px;border-radius:999px;font-size:12px;font-weight:600;color:#fff;background:#a594ee}
& .ir-sk span:nth-child(3n+2){background:#e59fd2}& .ir-sk span:nth-child(3n){background:#8fb0ea}
& .dk-ghost.g1{background:#c9d6f3}& .dk-ghost.g2{background:#d9f0ea}
${card('#9db8ee', '#1e2340', '#3d4570', '#ffffff8c', ';border-radius:30px 30px 30px 10px')}
& .dk-card:nth-of-type(3n+2){background:#8fd5c7}& .dk-card:nth-of-type(3n){background:#c6b8f3}
& .dk-dots{color:#1e2340}
& .ir-nav{display:flex;gap:4px;overflow-x:auto;scrollbar-width:none;margin:16px -16px 0;padding:10px 12px;background:#fff}
& .ir-nav::-webkit-scrollbar{display:none}
& .ir-n{flex:1 0 62px;display:grid;justify-items:center;gap:3px;border:0;background:none;font:inherit;font-size:10px;color:#4a4f72;cursor:pointer}
& .ir-n i{font-size:21px}
& .ir-n.on{color:var(--p)}
&~.ir-dock{background:#ffffffe6;backdrop-filter:blur(16px);box-shadow:0 18px 40px -20px #3b2fb366}
&~.ir-dock .dk-save{background:var(--p);color:#fff}
&~.ir-dock .dk-round{background:#eeeefa;color:var(--p)}`;

const LEDGER = `&{color:#14213d;background:#f5f6f8}
& .le-id{text-align:center;padding-top:20px;animation:dk-rise .6s var(--ease) both}
& .le-av{width:84px;height:84px;margin:0 auto;border-radius:50%;overflow:hidden;background:var(--s)}
& .dk-ledger .name{text-align:center;font-size:18px;font-weight:700;margin-top:10px}
& .le-id p{margin:2px 0 0;font-size:12px;color:#6b7385}
& .le-id .le-r{font-size:13px;color:#14213d;font-weight:600}
& .le-acts{display:flex;justify-content:center;gap:10px;margin-top:18px;padding-top:18px;border-top:1.5px dashed #c9cfda}
& .le-a{width:38px;height:38px;border-radius:50%;display:grid;place-items:center;font-size:16px;color:#14213d;background:#fff;border:1px solid #dfe3ea;cursor:pointer;text-decoration:none}
& .le-seg{display:flex;gap:4px;overflow-x:auto;scrollbar-width:none;margin-top:20px;padding:4px;border-radius:999px;background:#e8ebf0}
& .le-seg::-webkit-scrollbar{display:none}
& .le-s{flex:1 0 auto;padding:10px 16px;border:0;border-radius:999px;background:none;font:inherit;font-size:12.5px;font-weight:600;color:#4b5568;cursor:pointer;transition:background .3s,color .3s}
& .le-s.on{background:var(--p);color:#fff}
& .dk-ghost{background:#fff;box-shadow:0 -3px 10px -6px #14213d33}& .dk-ghost.g2{background:#ffffffb3}
${card('#fff', '#14213d', '#6b7385', '#f6f7f9', ';border-radius:18px;border:1px solid #e3e6ec;box-shadow:0 14px 30px -22px #14213d55')}
& .dk-dots{color:#14213d}
&~.le-dock{background:#fff;border:1px solid #e3e6ec;box-shadow:0 18px 40px -20px #14213d55}
&~.le-dock .dk-save{background:var(--p);color:#fff}
&~.le-dock .dk-round{background:#f1f3f6;color:#14213d}`;

const CSS = [['dkpulse', PULSE], ['dkvoyage', VOYAGE], ['dkmotion', MOTION], ['dkreward', REWARD], ['dkstudio', STUDIO], ['dkaura', AURA], ['dkiris', IRIS], ['dkledger', LEDGER]]
  .map(([l, css]) => scope(l, COMMON + css)).join('\n');

module.exports = { designs, CSS };
