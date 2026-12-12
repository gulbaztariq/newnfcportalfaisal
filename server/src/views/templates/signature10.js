/*
 * Signature designs, pack 10: the STACKED DECK. The sections of the card are a deck of stacked cards; the section buttons bring a
 * section to the front, and the front card can be dragged sideways with a finger (or the mouse): it follows the finger, tilts, and
 * when let go far enough flies off while the next card rises from the stack behind. Each design follows one reference app UI:
 *
 *   dkbloom   Bloom    the "Profile UI" social app: dark sky with a warm diagonal glow, a big round portrait on a yellow disc with
 *                      curved text and a green bubble, a large white name, stat chips, white cards, black pill tabs (white = active)
 *   dklagoon  Lagoon   the travel app: mint to cream gradient, a two-line heading with a round bell-style button, a search-bar pill,
 *                      a photo card stack with glass chips, avatar stack and an orange badge, white cards, orange "save" button
 *   dkarena   Arena    the teammate app: dark navy, a segmented control on top (magenta = active), a stacked indigo profile card
 *                      (glowing ring, coloured info columns, stat boxes, running tags, social circles) and an icon bar below
 *
 * The section blocks themselves come from render.js, so every feature (forms, booking, gallery, store...) keeps working.
 */
const designs = {};

function base(k) {
  const { v, L, esc, HEAD, blocks, order, sec, socials } = k;
  const label = (key) => (key === 'home' ? (L.profile || 'Profile') : (HEAD[key] && HEAD[key].text) || L[key] || key.charAt(0).toUpperCase() + key.slice(1));
  const icon = (key) => (key === 'home' ? 'ri-user-3-line' : (HEAD[key] && HEAD[key].icon) || 'ri-layout-grid-line');
  const keys = order.filter((key) => blocks[key] && !(sec.social && socials.length && key === 'social'));
  const views = Number(v.views) || 0;
  const fmt = (n) => (n >= 1000 ? `${(n / 1000).toFixed(n >= 10000 ? 0 : 1).replace(/\.0$/, '')}K` : String(n));
  const stats = [[views, 'ri-eye-line', 'Views'], [(k.services || []).length, 'ri-briefcase-4-line', L.services || 'Services'], [(k.gallery || []).length, 'ri-image-line', L.gallery || 'Gallery'], [socials.length, 'ri-share-circle-line', L.social || 'Social']]
    .filter(([n], i) => i === 0 || n > 0).slice(0, 3);
  const main = k.acts.find((a) => a.icon === 'ri-whatsapp-fill') || k.acts[0];
  const tab = (key, i, cls = 'dk-pill', inner) => `<button type="button" class="${cls}${i === 0 ? ' on' : ''}" data-go="${i}" role="tab" aria-selected="${i === 0}" aria-label="${label(key)}">${inner || `<i class="${icon(key)}" aria-hidden="true"></i><span>${label(key)}</span>`}</button>`;
  const cards = (list, first = '') => list.map((key, i) => `<article class="dk-card${i === 0 ? ' on' : ''}" data-card="${i}" role="tabpanel" aria-label="${label(key)}">${key === 'home' ? first : blocks[key]}</article>`).join('');
  const deck = (list, first) => `<div class="dk-deck" data-deck id="deck">${list.length > 1 ? '<span class="dk-ghost g2" aria-hidden="true"></span><span class="dk-ghost g1" aria-hidden="true"></span>' : ''}${cards(list, first)}</div>${list.length > 1 ? `<div class="dk-dots" aria-hidden="true">${list.map((_, i) => `<i${i ? '' : ' class="on"'}></i>`).join('')}</div>` : ''}`;
  const dock = (cls) => `<nav class="dk-dock ${cls}${v.sticky_bar === false ? ' dk-static' : ''}" aria-label="Quick actions"><span class="dk-acts">${k.acts.slice(0, 3).map((a) => k.A(a, 'dk-round', `<i class="${a.icon}" aria-hidden="true"></i>`)).join('')}</span>${k.save('dk-save', `<i class="ri-user-add-fill" aria-hidden="true"></i><span>${L.save}</span>`)}</nav>`;
  const short = (s, n) => esc(String(s || '').split(',')[0].trim().slice(0, n));
  return { label, icon, keys, fmt, stats, main, tab, deck, dock, short };
}

/* ------------------------------------------------------------------ Bloom (Profile UI social app) */
designs.dkbloom = (k) => {
  const { v, esc, first, rest, verified, role, avatar, share, install, socialLinks, sec, socials } = k;
  const b = base(k);
  const arc = role ? `<svg class="bl-arc" viewBox="0 0 200 200" aria-hidden="true"><path id="blarc" d="M30 104a70 70 0 0 1 140 0" fill="none"/><text><textPath href="#blarc" startOffset="50%" text-anchor="middle">${esc(String(role).slice(0, 32))}</textPath></text></svg>` : '';
  return {
    main: `<div class="dk dk-bloom"><div class="dk-bg" aria-hidden="true"></div>
<header class="bl-top">${share('bl-ic', '<i class="ri-share-forward-line" aria-hidden="true"></i>')}<span class="bl-t">${v.company ? esc(v.company) : 'Profile'}</span><a class="bl-ic" href="#deck" aria-label="Sections"><i class="ri-apps-2-line" aria-hidden="true"></i></a></header>
<div class="bl-hero"><div class="bl-ph"><div class="bl-img">${avatar()}</div>${arc}${b.main ? k.A(b.main, 'bl-bub', `<i class="${b.main.icon}" aria-hidden="true"></i>`) : ''}</div>
<h1 class="name">${esc(first)}${rest ? `<br>${esc(rest)}` : ''}${verified}</h1>
<div class="bl-chips">${b.stats.map(([n, ic]) => `<span><i class="${ic}" aria-hidden="true"></i>${b.fmt(n)}</span>`).join('')}</div></div>
${sec.social && socials.length ? `<div class="dk-socs">${socialLinks('dk-soc')}</div>` : ''}
${b.deck(b.keys)}
${b.keys.length > 1 ? `<nav class="bl-tabs" role="tablist" aria-label="Sections">${b.keys.map((key, i) => b.tab(key, i, 'dk-pill', `<span>${b.label(key)}</span>`)).join('')}</nav>` : ''}
${install}</div>`,
    dock: b.dock('bl-dock'),
    script: SCRIPT,
  };
};

/* ------------------------------------------------------------------ Lagoon (travel exploration app) */
designs.dklagoon = (k) => {
  const { v, esc, url, fullName, verified, role, avatar, share, install, socials, SOCIAL, BRAND, gallery, hoursText, mapHref, first, rest } = k;
  const b = base(k);
  const photo = v.cover_image || v.profile_image;
  const pics = (gallery || []).filter((g) => g.image && g.type !== 'youtube').map((g) => g.image).slice(0, 2);
  const bgOf = (src) => (src ? ` style="background-image:url('${url(src)}')"` : '');
  const chips = [v.company && ['ri-building-line', b.short(v.company, 18)], v.location && ['ri-map-pin-line', b.short(v.location, 16)], hoursText && ['ri-time-line', esc(hoursText.replace(/^Open\s*/, ''))]].filter(Boolean).slice(0, 3);
  const faces = socials.slice(0, 3).map(([key, u]) => `<a href="${url(u)}" target="_blank" rel="noopener" aria-label="${SOCIAL[key][1]}" style="--bc:${BRAND[key] || '#888'}"><i class="${SOCIAL[key][0]}"></i></a>`).join('');
  return {
    main: `<div class="dk dk-lagoon">
<header class="lg-top"><div><h1 class="name">${esc(fullName)}.${verified}</h1>${role || v.company ? `<p>${esc(role || '')}${role && v.company ? ' · ' : ''}${v.company ? esc(v.company) : ''}</p>` : ''}</div>${share('lg-bell', '<i class="ri-share-forward-line" aria-hidden="true"></i>')}</header>
${v.location || v.email ? `<a class="lg-search" href="${v.location ? url(mapHref) : `mailto:${esc(v.email)}`}"${v.location ? ' target="_blank" rel="noopener"' : ''}><i class="ri-search-line" aria-hidden="true"></i><span>${esc(v.location || v.email)}</span><i class="ri-equalizer-line" aria-hidden="true"></i></a>` : ''}
<div class="lg-stack"><span class="lg-p p2"${bgOf(pics[1] || photo)}></span><span class="lg-p p1"${bgOf(pics[0] || photo)}></span>
<div class="lg-hero"${bgOf(photo)}>${photo ? '' : avatar()}
${chips.length ? `<div class="lg-chips">${chips.map(([ic, t]) => `<span><i class="${ic}" aria-hidden="true"></i>${t}</span>`).join('')}</div>` : ''}
<div class="lg-foot">${v.cover_image && v.profile_image ? `<div class="lg-av">${avatar()}</div>` : ''}<b>${esc(first)}${rest ? `<br>${esc(rest)}` : ''}</b><span class="lg-faces">${faces}<em>${b.fmt(Number(v.views) || 0)}</em></span></div></div></div>
${b.keys.length > 1 ? `<nav class="dk-pills" role="tablist" aria-label="Sections">${b.keys.map((key, i) => b.tab(key, i)).join('')}</nav>` : ''}
${b.deck(b.keys)}
${install}</div>`,
    dock: b.dock('lg-dock'),
    script: SCRIPT,
  };
};

/* ------------------------------------------------------------------ Arena (find your teammate app) */
designs.dkarena = (k) => {
  const { v, esc, first, rest, verified, role, avatar, share, install, socialLinks, sec, socials, hoursText, todayHours, sentence, initials } = k;
  const b = base(k);
  const list = ['home', ...b.keys];
  const top = list.slice(0, 4); const bottom = list.slice(4);
  const status = hoursText ? (todayHours?.open ? 'Open now' : (k.L.closed || 'Closed')) : 'Online';
  const info = [[k.L.location || 'Location', v.location && b.short(v.location, 24), 'ri-global-line', 'c1'], ['Works at', (v.company || role) && b.short(v.company || role, 24), 'ri-briefcase-4-line', 'c2'], ['Status', status, 'ri-wifi-line', 'c3']].filter(([, x]) => x);
  const tags = ((k.services || []).map((s) => s.name).filter(Boolean).slice(0, 8));
  const run = tags.map((t) => `<span>${esc(String(t).slice(0, 30))}</span>`).join('');
  const phone = k.acts.find((a) => a.icon === 'ri-phone-fill'); const mail = k.acts.find((a) => a.icon === 'ri-mail-fill');
  const home = `<div class="ar-home"><div class="ar-ring"><div class="ar-ph">${avatar()}</div></div>
<div class="ar-info">${info.map(([l, x, ic, c]) => `<span><small>${l}</small><b class="${c}"><i class="${ic}" aria-hidden="true"></i>${x}</b></span>`).join('')}</div>
${role ? `<span class="ar-badge">${esc(String(role).slice(0, 40))}</span>` : ''}
<h1 class="name">${esc(first)}${rest ? ` <q>${esc(rest)}</q>` : ''}${verified}</h1>
<div class="ar-stats">${b.stats.map(([n, , l]) => `<span><b>${b.fmt(n)}</b><small>${l}</small></span>`).join('')}</div>
${phone || mail ? `<div class="ar-dd">${[phone, mail].filter(Boolean).map((a) => k.A(a, 'ar-chip', `<i class="${a.icon}" aria-hidden="true"></i>${a.label}<i class="ri-arrow-down-s-line" aria-hidden="true"></i>`)).join('')}</div>` : ''}
${sentence ? `<p class="ar-line">${esc(sentence)}</p>` : ''}
${run ? `<div class="ar-tags" aria-label="Services"><div class="ar-run">${run}${run}</div></div>` : ''}
${sec.social && socials.length ? `<div class="dk-socs">${socialLinks('dk-soc')}</div>` : ''}</div>`;
  return {
    main: `<div class="dk dk-arena">
<header class="ar-top"><span class="ar-logo" aria-hidden="true">${esc(initials)}</span>${top.length > 1 ? `<nav class="ar-seg" role="tablist" aria-label="Sections">${top.map((key, i) => b.tab(key, i, 'ar-s', `<span>${b.label(key)}</span>`)).join('')}</nav>` : '<span></span>'}${share('ar-gear', '<i class="ri-share-forward-line" aria-hidden="true"></i>')}</header>
${b.deck(list, home)}
${bottom.length ? `<nav class="ar-nav" role="tablist" aria-label="More sections">${bottom.map((key, j) => b.tab(key, j + 4, 'ar-n', `<i class="${b.icon(key)}" aria-hidden="true"></i><span>${b.label(key)}</span>`)).join('')}</nav>` : ''}
${install}</div>`,
    dock: b.dock('ar-dock'),
    script: SCRIPT,
  };
};

/*
 * deck behaviour. Buttons with data-go bring a card to the front. The front card follows a sideways drag (finger or mouse) and
 * tilts; let go past a third of the width and it flies off, the next (or previous) card rises from the stack. A vertical move is
 * left to the page (touch-action: pan-y), so scrolling still works; a drag never counts as a click on a link inside the card.
 */
const SCRIPT = "(function(){var d=$('[data-deck]');if(!d)return;var K=$$('[data-card]');if(K.length<2)return;var g=function(e,n){return +e.getAttribute('data-'+n)},P=$$('[data-go]'),D=$$('.dk-dots i'),cur=0,bz=0,rm=window.matchMedia&&matchMedia('(prefers-reduced-motion: reduce)').matches;"
  + "function mark(i){P.forEach(function(p){var on=g(p,'go')===i;p.classList.toggle('on',on);p.setAttribute('aria-selected',on);var s=p.parentNode;if(on&&s.scrollWidth>s.clientWidth)s.scrollTo({left:p.offsetLeft-s.clientWidth/2+p.offsetWidth/2,behavior:rm?'auto':'smooth'})});D.forEach(function(x,j){x.classList.toggle('on',j===i)})}"
  + "function go(i,dir){i=(i+K.length)%K.length;if(i===cur||bz)return;var a=K[cur],b=K[i];dir=dir||(i>cur?1:-1);cur=i;mark(i);if(rm){a.classList.remove('on');a.style.transform='';b.classList.add('on');return}"
  + "bz=1;d.style.height=a.offsetHeight+'px';a.classList.add('out');a.style.transition='transform .5s cubic-bezier(.2,.8,.2,1),opacity .5s';b.classList.add('on','in');d.classList.add('moving');"
  + "requestAnimationFrame(function(){requestAnimationFrame(function(){a.style.transform='translateX('+(dir>0?-125:125)+'%) rotate('+(dir>0?-16:16)+'deg)';a.style.opacity='0';d.style.height=b.offsetHeight+'px'})});"
  + "setTimeout(function(){a.classList.remove('on','out');a.style.cssText='';b.classList.remove('in');d.classList.remove('moving');d.style.height='';bz=0},540)}"
  + "P.forEach(function(p){p.addEventListener('click',function(){var i=g(p,'go');go(i,i>cur?1:-1)})});"
  + "var sx=0,sy=0,dx=0,dr=0,id=null,f=null;function skip(el){while(el&&el!==d){if(/^(INPUT|TEXTAREA|SELECT|IFRAME|VIDEO|BUTTON)$/.test(el.tagName))return 1;if(el.scrollWidth>el.clientWidth+4&&/(auto|scroll)/.test(getComputedStyle(el).overflowX))return 1;el=el.parentNode}return 0}"
  + "d.addEventListener('pointerdown',function(e){if(bz||e.button>0||skip(e.target))return;f=K[cur];sx=e.clientX;sy=e.clientY;dx=0;dr=0;id=e.pointerId});"
  + "d.addEventListener('pointermove',function(e){if(id!==e.pointerId)return;var x=e.clientX-sx,y=e.clientY-sy;if(!dr){if(Math.abs(x)>10&&Math.abs(x)>Math.abs(y)*1.2){dr=1;try{d.setPointerCapture(id)}catch(_){}f.style.transition='none';d.classList.add('drag')}else{if(Math.abs(y)>10)id=null;return}}"
  + "dx=x;f.style.transform='translateX('+dx+'px) rotate('+(dx/22)+'deg)';d.style.setProperty('--pg',Math.min(1,Math.abs(dx)/180).toFixed(3))});"
  + "function end(e){if(id!==e.pointerId)return;id=null;if(!dr)return;d.classList.remove('drag');d.style.removeProperty('--pg');var sup=function(ev){ev.preventDefault();ev.stopPropagation()};d.addEventListener('click',sup,true);setTimeout(function(){d.removeEventListener('click',sup,true)},60);"
  + "if(Math.abs(dx)>Math.min(120,d.offsetWidth*.3))go(cur+(dx<0?1:-1),dx<0?1:-1);else{f.style.transition='transform .45s cubic-bezier(.2,.9,.3,1.3)';f.style.transform='';setTimeout(function(){if(!bz)f.style.transition=''},460)}}"
  + "d.addEventListener('pointerup',end);d.addEventListener('pointercancel',end);"
  + "$$('[data-enq]').forEach(function(x){x.addEventListener('click',function(){var q=$('#enq'),c=q&&q.closest('[data-card]');if(c)go(g(c,'card'))})})})();";

const scope = (layout, css) => css.replace(/&/g, `.l-${layout}`);

/* the deck itself, shared by the three designs */
const COMMON = `
&{--ease:cubic-bezier(.16,1,.3,1);overflow:clip}
& .dk{position:relative;padding:16px 16px 8px;isolation:isolate}
& .dk *{box-sizing:border-box}
& .dk-bg{position:absolute;inset:0;z-index:-1;pointer-events:none}
& .dk .name{display:block;margin:0;text-align:left;letter-spacing:-.03em}
& .dk .avatar{position:static;transform:none;margin:0;border:0;box-shadow:none;width:100%;height:100%;max-width:none;border-radius:inherit;object-fit:cover;display:grid;place-items:center;font-size:56px;font-weight:700}
& .dk-socs{display:flex;flex-wrap:wrap;justify-content:center;gap:10px;margin:18px 0 4px}
& .dk-soc,&~.dk-dock .dk-round{flex:none;border-radius:50%;display:grid;place-items:center;text-decoration:none;transition:transform .3s var(--ease)}
& .dk-soc{width:42px;height:42px;font-size:19px;color:#fff;background:var(--bc)}
& .dk-pills{display:flex;gap:8px;overflow-x:auto;scrollbar-width:none;padding:4px 2px;margin:20px -2px 0}
& .dk-pills::-webkit-scrollbar,& .bl-tabs::-webkit-scrollbar,& .ar-seg::-webkit-scrollbar,& .ar-nav::-webkit-scrollbar{display:none}
& .dk-pill{flex:none;display:inline-flex;align-items:center;gap:7px;padding:11px 18px;border-radius:999px;font:inherit;font-size:13.5px;font-weight:600;cursor:pointer;border:0;transition:background .35s,color .35s,transform .2s}
& .dk-pill:active{transform:scale(.95)}
& .dk-deck{position:relative;margin-top:34px;transition:height .5s var(--ease);touch-action:pan-y}
& .dk-deck.drag{user-select:none;-webkit-user-select:none}
& .dk-ghost{position:absolute;height:90px;border-radius:30px 30px 0 0;transition:transform .5s var(--ease);transform:translateY(calc(var(--pg,0)*12px)) scaleX(calc(1 + var(--pg,0)*.07))}
& .dk-deck.drag .dk-ghost{transition:none}
& .dk-ghost.g1{left:5%;right:5%;top:-13px;z-index:1}
& .dk-ghost.g2{left:11%;right:11%;top:-25px}
& .dk-card{display:none;position:relative;z-index:3;border-radius:30px;padding:4px 0 22px;min-height:180px;will-change:transform;cursor:grab}
& .dk-card.on{display:block}
& .dk-card img,& .dk-card a{-webkit-user-drag:none}
& .dk-card.in{animation:dk-in .55s var(--ease) both}
& .dk-card.out{display:block;position:absolute;top:0;left:0;right:0;z-index:5;pointer-events:none}
& .dk-card .sec{padding:20px 16px 0}
& .dk-card .sec+.sec{padding-top:10px}
& .dk-dots{display:flex;justify-content:center;gap:6px;margin-top:14px}
& .dk-dots i{width:6px;height:6px;border-radius:9px;background:currentColor;opacity:.25;transition:width .4s var(--ease),opacity .4s}
& .dk-dots i.on{width:22px;opacity:.9}
&~.dk-dock{--ease:cubic-bezier(.16,1,.3,1);position:fixed;left:50%;bottom:16px;transform:translateX(-50%);width:min(448px,calc(100% - 24px));z-index:40;display:flex;align-items:center;gap:8px;padding:7px;border-radius:999px;animation:dk-up .8s .4s var(--ease) both}
&~.dk-dock.dk-static{position:static;transform:none;margin:20px auto 0;animation:none}
&~.dk-dock .dk-save{flex:1;min-width:0;margin:0;white-space:nowrap;animation:none;box-shadow:none;display:flex;align-items:center;justify-content:center;gap:8px;height:52px;border-radius:999px;font-weight:700;font-size:15px;text-decoration:none}
&~.dk-dock .dk-acts{display:flex;gap:6px}
&~.dk-dock .dk-round{width:52px;height:52px;font-size:20px}
`;
const KEYFRAMES = `
@keyframes dk-in{from{opacity:.5;transform:translateY(-16px) scale(.93)}}
@keyframes dk-up{from{opacity:0;transform:translate(-50%,40px)}}
@keyframes dk-rise{from{opacity:0;transform:translateY(20px)}}
@keyframes dk-run{to{transform:translateX(-50%)}}
@keyframes dk-spin{to{transform:rotate(1turn)}}
@media (prefers-reduced-motion:reduce){.dk *,.dk-dock{animation:none!important;transition:none!important}}`;

/* Bloom: night sky with a warm diagonal light, yellow portrait disc, black pill tabs, white cards */
const BLOOM = `&{color:#fff;background:radial-gradient(60% 300px at 85% 260px,#ffd6b94d,transparent 70%) no-repeat,linear-gradient(152deg,#15131e 0,#1d1a2b 22%,#4a3346 36%,#b07f78 47%,#d6a48d 51%,#8c5d69 60%,#4a3047 74%,#2a2032 100%) 0 0/100% 1100px no-repeat,#2a2032}
& .bl-top{display:flex;align-items:center;gap:10px;animation:dk-rise .6s var(--ease) both}
& .bl-ic{width:42px;height:42px;flex:none;border-radius:50%;display:grid;place-items:center;font-size:17px;color:#fff;background:#ffffff0d;border:1px solid #ffffff33;cursor:pointer;text-decoration:none}
& .bl-t{flex:1;font-size:13px;font-weight:500;opacity:.9;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
& .bl-hero{margin-top:26px;animation:dk-rise .8s .1s var(--ease) both}
& .bl-ph{position:relative;width:min(250px,66vw);aspect-ratio:1}
& .bl-img{position:absolute;inset:0;border-radius:50%;overflow:hidden;background:var(--s)}
& .bl-img:after{content:"";position:absolute;inset:7px;border-radius:50%;border:1px solid #ffffff73}
& .bl-arc{position:absolute;inset:0;width:100%;height:100%;fill:#fff;font:500 10.5px/1 var(--font);letter-spacing:.04em;pointer-events:none}
& .bl-bub{position:absolute;right:2%;bottom:6%;width:31%;height:31%;border-radius:50%;display:grid;place-items:center;font-size:24px;color:#fff;background:#6cbd69;text-decoration:none;box-shadow:0 0 0 1px #ffffff40 inset;transition:transform .3s var(--ease)}
& .bl-bub:hover{transform:scale(1.07)}
& .dk-bloom .name{font-size:40px;line-height:1.08;font-weight:500;margin-top:30px}
& .dk-bloom .name i{font-size:22px;margin-left:8px;vertical-align:middle;color:#6cbd69}
& .bl-chips{display:flex;flex-wrap:wrap;gap:8px;margin-top:18px}
& .bl-chips span{display:inline-flex;align-items:center;gap:6px;padding:8px 13px;border-radius:999px;font-size:12.5px;background:#ffffff14;color:#ffffffd9}
& .bl-chips i{font-size:15px}
& .dk-ghost.g1{background:#ffffff59}
& .dk-ghost.g2{background:#ffffff26}
& .dk-card{background:#fff;color:#141414;--tx:#141414;--muted:#6f6a6d;--card:#f4f1ef;--chip:#efe9e6;--line:#0000000f;--sh:none;box-shadow:0 30px 60px -30px #0009}
& .dk-dots{color:#fff}
& .bl-tabs{display:flex;gap:6px;overflow-x:auto;scrollbar-width:none;margin:18px -16px 0;padding:4px 16px}
& .bl-tabs .dk-pill{flex:1 0 auto;justify-content:center;min-width:76px;height:46px;background:#0b0a0d;color:#fff;font-weight:500}
& .bl-tabs .dk-pill.on{background:#fff;color:#111}
&~.bl-dock{background:#0b0a0dd9;backdrop-filter:blur(16px);border:1px solid #ffffff1a}
&~.bl-dock .dk-save{background:#fff;color:#111}
&~.bl-dock .dk-round{background:#1d1b20;color:#fff}`;

/* Lagoon: mint to cream, white search pill, photo card stack with glass chips, white cards, orange buttons */
const LAGOON = `&{background:linear-gradient(180deg,#c6eef3 0,#d7f3ef 40%,#eaf6e1 100%);color:#1c2a33}
&,&~.dk-dock{--or:color-mix(in srgb,var(--p) 55%,#ffcf8f)}
& .lg-top{display:flex;align-items:flex-start;justify-content:space-between;gap:12px;margin-top:8px;animation:dk-rise .6s var(--ease) both}
& .dk-lagoon .name{font-size:30px;line-height:1.15;font-weight:600;color:#1c2a33}
& .dk-lagoon .name i{font-size:18px;margin-left:6px;color:var(--or)}
& .lg-top p{margin:6px 0 0;font-size:12.5px;color:#6b7a80}
& .lg-bell{width:44px;height:44px;flex:none;border-radius:50%;display:grid;place-items:center;font-size:18px;border:0;background:#ffffffb3;color:#1c2a33;cursor:pointer}
& .lg-search{display:flex;align-items:center;gap:10px;margin-top:20px;padding:13px 16px;border-radius:999px;background:#ffffff99;color:#7b878c;font-size:13px;text-decoration:none;animation:dk-rise .7s .05s var(--ease) both}
& .lg-search span{flex:1;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
& .lg-search i{font-size:18px;color:#1c2a33}
& .lg-stack{position:relative;margin-top:44px;animation:dk-rise .8s .1s var(--ease) both}
& .lg-p,& .lg-hero{background-size:cover;background-position:center}
& .lg-p{position:absolute;height:60px;border-radius:22px 22px 0 0;background-color:var(--s)}
& .lg-p.p1{left:5%;right:5%;top:-14px;filter:brightness(.92)}
& .lg-p.p2{left:11%;right:11%;top:-27px;filter:brightness(.85) saturate(.8)}
& .lg-hero{position:relative;aspect-ratio:1/1.02;border-radius:24px;overflow:hidden;background-color:var(--s);box-shadow:0 30px 50px -30px #0b3a4a99}
& .lg-hero>.avatar{position:absolute;inset:0;border-radius:0;font-size:90px}
& .lg-hero:after{content:"";position:absolute;inset:50% 0 0;background:linear-gradient(transparent,#0006)}
& .lg-chips{position:absolute;left:12px;right:12px;top:12px;display:flex;flex-wrap:wrap;gap:6px;z-index:1}
& .lg-chips span{display:inline-flex;align-items:center;gap:5px;padding:6px 10px;border-radius:999px;font-size:11.5px;font-weight:600;color:#1c2a33;background:#ffffffc7;backdrop-filter:blur(8px)}
& .lg-foot{position:absolute;left:16px;right:14px;bottom:14px;display:flex;align-items:flex-end;gap:10px;z-index:1;color:#fff}
& .lg-foot b{flex:1;font-size:22px;line-height:1.15;font-weight:600}
& .lg-av{width:52px;height:52px;flex:none;border-radius:16px;overflow:hidden;border:2px solid #fff}
& .lg-faces{display:flex}
& .lg-faces a,& .lg-faces em{width:34px;height:34px;margin-left:-9px;border-radius:50%;display:grid;place-items:center;border:2px solid #fff;font-size:15px;color:#fff;background:var(--bc);text-decoration:none}
& .lg-faces em{background:var(--or);font:700 11px/1 var(--font);font-style:normal}
& .dk-pill{background:#ffffffb3;color:#1c2a33}
& .dk-pill.on{background:var(--or);color:#fff;box-shadow:0 10px 22px -12px var(--or)}
& .dk-ghost{background:#fff;box-shadow:0 -6px 16px -8px #0b3a4a4d}
& .dk-ghost.g2{background:#ffffffa6}
& .dk-card{background:#fff;--tx:#1c2a33;--muted:#6b7a80;--card:#f3faf9;--chip:#e9f6f4;--line:#1c2a330f;--sh:none;box-shadow:0 26px 50px -30px #0b3a4a80}
& .dk-dots{color:#1c2a33}
&~.lg-dock{background:#ffffffe0;backdrop-filter:blur(16px);box-shadow:0 18px 40px -20px #0b3a4a80}
&~.lg-dock .dk-save{background:var(--or);color:#fff}
&~.lg-dock .dk-round{background:#fff;color:#1c2a33;border:1px solid #1c2a3326}`;

/* Arena: deep navy, magenta segmented control, indigo stacked card, coloured info, running tags, icon bar */
const ARENA = `&{background:#12152b;color:#eef0ff}
&,&~.dk-dock{--mg:linear-gradient(135deg,color-mix(in srgb,var(--p) 80%,#ff8ad8),color-mix(in srgb,var(--s) 85%,#c084fc))}
& .ar-top{display:flex;align-items:center;gap:10px;animation:dk-rise .6s var(--ease) both}
& .ar-logo,& .ar-gear{width:38px;height:38px;flex:none;border-radius:50%;display:grid;place-items:center;font-size:13px;font-weight:700;border:1.5px solid #ffffffb3;color:#fff;background:none;cursor:pointer}
& .ar-gear{border:0;font-size:19px}
& .ar-seg{flex:1;min-width:0;display:flex;gap:2px;overflow-x:auto;scrollbar-width:none;padding:4px;border-radius:999px;background:#1d2244}
& .ar-s,& .ar-n{border:0;background:none;font:inherit;cursor:pointer}
& .ar-s{flex:1 0 auto;padding:8px 14px;border-radius:999px;color:#fff;font-size:12px;font-weight:500}
& .ar-s.on{background:var(--mg);font-weight:700;box-shadow:0 6px 18px -6px var(--p)}
& .dk-ghost.g1{background:#262d63}
& .dk-ghost.g2{background:#1c2150}
& .dk-card{background:#2a316f;border:1px solid #ffffff0d;box-shadow:0 40px 70px -40px #000;--tx:#eef0ff;--muted:#9aa2e6;--card:#1b2050;--chip:#33307a;--line:#ffffff12;--sh:none}
& .ar-home{padding:26px 16px 6px;text-align:center}
& .ar-ring{width:136px;height:136px;margin:0 auto;padding:4px;border-radius:50%;position:relative;background:conic-gradient(#38bdf8,#a855f7,#ec4899,#38bdf8)}
& .ar-ring:before{content:"";position:absolute;inset:-8px;border-radius:50%;background:inherit;filter:blur(16px);opacity:.55;z-index:-1;animation:dk-spin 7s linear infinite}
& .ar-ph{width:100%;height:100%;border-radius:50%;overflow:hidden;border:3px solid #2a316f;background:#3a428a}
& .ar-info{display:flex;justify-content:center;gap:14px;margin-top:16px}
& .ar-info span{display:grid;gap:2px;min-width:0;flex:0 1 auto}
& .ar-info small{font-size:9.5px;color:#8e95c9}
& .ar-info b{font-size:12.5px;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
& .ar-info b i{margin-right:4px}
& .ar-info .c1{color:#5aa9ff}
& .ar-info .c2{color:#e879f9}
& .ar-info .c3{color:#4ade80}
& .ar-badge{display:inline-block;margin-top:12px;padding:3px 10px;border-radius:6px;font-size:9.5px;letter-spacing:.12em;text-transform:uppercase;background:#3d4796}
& .dk-arena .name{text-align:center;font-size:20px;font-weight:600;margin-top:10px}
& .dk-arena .name q{color:#5aa9ff;quotes:none}
& .dk-arena .name i{color:#5aa9ff}
& .ar-stats{display:flex;margin:14px auto 0;max-width:290px;border-radius:14px;overflow:hidden}
& .ar-stats span{flex:1;display:grid;padding:9px 4px}
& .ar-stats span+span{border-left:1px solid #ffffff1a}
& .ar-stats b{font-size:15px}
& .ar-stats small{font-size:8.5px;letter-spacing:.1em;text-transform:uppercase;color:#8e95c9}
& .ar-dd{display:flex;justify-content:center;gap:10px;margin-top:14px}
& .ar-chip,& .ar-stats{background:#141838;border:1px solid #ffffff1a}
& .ar-chip{display:inline-flex;align-items:center;gap:6px;padding:7px 12px;border-radius:999px;font-size:12px;color:#fff;text-decoration:none}
& .ar-line{margin:14px 0 0;font-size:12.5px}
& .ar-tags{margin:14px -16px 0;overflow:hidden;mask:linear-gradient(90deg,transparent,#000 12%,#000 88%,transparent)}
& .ar-run{display:flex;gap:8px;width:max-content;animation:dk-run 22s linear infinite}
& .ar-run span{padding:5px 12px;border-radius:999px;font-size:11px;white-space:nowrap;color:#f0abfc;background:#4a2a73}
& .ar-nav{display:flex;gap:4px;overflow-x:auto;scrollbar-width:none;margin-top:16px;padding:8px;border-radius:22px;background:#1b2040}
& .ar-n{position:relative;flex:1 0 64px;display:grid;justify-items:center;gap:3px;padding:8px 4px;color:#8e95c9;font-size:10px}
& .ar-n i{font-size:20px}
& .ar-n span{max-width:100%;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
& .ar-n.on{color:#2dd4bf}
& .ar-n.on:before{content:"";position:absolute;top:-8px;left:calc(50% - 9px);width:18px;height:3px;border-radius:3px;background:#2dd4bf}
&~.ar-dock{background:#181c3ae6;backdrop-filter:blur(16px);border:1px solid #ffffff14}
&~.ar-dock .dk-save{background:var(--mg);color:#fff}
&~.ar-dock .dk-round{background:#262d63;color:#fff}`;

const CSS = KEYFRAMES + [['dkbloom', BLOOM], ['dklagoon', LAGOON], ['dkarena', ARENA]].map(([l, css]) => scope(l, COMMON + css)).join('\n');

module.exports = { designs, CSS, base, SCRIPT, COMMON }; // base, SCRIPT and COMMON: the deck engine, reused by signature11.js
