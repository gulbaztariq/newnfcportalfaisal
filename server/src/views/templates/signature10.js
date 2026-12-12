/*
 * Signature designs, pack 10: the STACKED DECK. The sections of the card are a deck of stacked cards in the middle of the page;
 * the section buttons above and below the deck bring a section to the front with a swipe animation (the old card flies off,
 * the next one rises from the stack behind). A sideways swipe on the deck moves to the next / previous section as well.
 *
 *   dkbloom   Bloom    warm dark page lit by the blurred profile photo, a ringed portrait, black pill buttons with a white active pill
 *   dklagoon  Lagoon   light aqua gradient, white cards stacked like travel cards, orange gradient buttons, a search-bar style info pill
 *   dkarena   Arena    deep navy with magenta and violet glows, a neon ring around the photo, gradient segmented tabs, stat tiles
 *
 * The section blocks themselves come from render.js, so every feature (forms, booking, gallery, store...) keeps working.
 */
const designs = {};

function deck(variant) {
  return (k) => {
    const { v, L, esc, HEAD, blocks, order, sec, socials, acts, A, share, save, avatar, verified, role, first, rest, hoursText, socialLinks, install } = k;
    const label = (key) => (HEAD[key] && HEAD[key].text) || L[key] || key.charAt(0).toUpperCase() + key.slice(1);
    const icon = (key) => (HEAD[key] && HEAD[key].icon) || 'ri-layout-grid-line';
    const showSocialTop = sec.social && socials.length;
    const keys = order.filter((key) => blocks[key] && !(showSocialTop && key === 'social'));
    const half = Math.ceil(keys.length / 2);
    const pill = (key, i) => `<button type="button" class="dk-pill${i === 0 ? ' on' : ''}" data-go="${i}" role="tab" aria-selected="${i === 0}"><i class="${icon(key)}" aria-hidden="true"></i><span>${label(key)}</span></button>`;
    const pills = (from, to, cls) => (to > from ? `<nav class="dk-pills ${cls}" role="tablist" aria-label="Sections">${keys.slice(from, to).map((key, j) => pill(key, from + j)).join('')}</nav>` : '');
    const many = keys.length > 1;
    const cards = keys.map((key, i) => `<article class="dk-card${i === 0 ? ' on' : ''}" data-card="${i}" role="tabpanel" aria-label="${label(key)}">${blocks[key]}</article>`).join('\n');
    const views = Number(v.views) || 0;
    const stats = [
      [views, 'ri-eye-line', 'Views'],
      [(k.services || []).length, 'ri-briefcase-4-line', L.services || 'Services'],
      [(k.gallery || []).length, 'ri-image-line', L.gallery || 'Gallery'],
      [socials.length, 'ri-share-circle-line', L.social || 'Social'],
    ].filter(([n], i) => i === 0 || n > 0).slice(0, 3);
    const fmt = (n) => (n >= 1000 ? `${(n / 1000).toFixed(n >= 10000 ? 0 : 1).replace(/\.0$/, '')}k` : String(n));
    const statRow = `<div class="dk-stats">${stats.map(([n, ic, lb]) => `<span><i class="${ic}" aria-hidden="true"></i><b>${fmt(n)}</b><small>${lb}</small></span>`).join('')}</div>`;
    const chips = [v.location && `<span><i class="ri-map-pin-line" aria-hidden="true"></i>${esc(v.location)}</span>`, hoursText && `<span><i class="ri-time-line" aria-hidden="true"></i>${hoursText}</span>`].filter(Boolean).join('');
    const main = acts.find((a) => a.icon === 'ri-whatsapp-fill') || acts[0];
    const accent = main ? A(main, 'dk-accent', `<i class="${main.icon}" aria-hidden="true"></i><span>${main.label}</span>`) : '';
    const name = `<h1 class="name">${esc(first)}${rest ? `<br>${esc(rest)}` : ''}${verified}</h1>`;
    const roleLine = role || v.company ? `<p class="dk-role">${esc(role || '')}${role && v.company ? ' · ' : ''}${v.company ? esc(v.company) : ''}</p>` : '';
    const top = `<div class="dk-bar">${v.company ? `<span class="dk-brand"><i class="ri-building-line" aria-hidden="true"></i>${esc(v.company)}</span>` : '<span></span>'}${share('dk-round', '<i class="ri-share-forward-line" aria-hidden="true"></i>')}</div>`;
    const socialRow = showSocialTop ? `<div class="dk-socs">${socialLinks('dk-soc')}</div>` : '';

    let hero;
    if (variant === 'lagoon') {
      hero = `<header class="dk-hero">
  ${top}
  <div class="dk-id"><div class="dk-ph">${avatar()}</div>${accent}</div>
  <p class="dk-hi">${esc(L.hello || 'Hello, I am')}</p>${name}${roleLine}
  ${chips ? `<div class="dk-search">${chips}<i class="ri-equalizer-line dk-filter" aria-hidden="true"></i></div>` : ''}
  ${statRow}
</header>`;
    } else if (variant === 'arena') {
      hero = `<header class="dk-hero">
  ${top}
  <div class="dk-plate">
    <div class="dk-ring"><div class="dk-ph">${avatar()}</div></div>
    ${chips ? `<div class="dk-tags">${chips}</div>` : ''}
    ${name}${roleLine}
    ${statRow}
    ${socialRow}
    ${accent}
  </div>
</header>`;
    } else {
      hero = `<header class="dk-hero">
  ${top}
  <div class="dk-id"><div class="dk-ring"><div class="dk-ph">${avatar()}</div></div>${accent}</div>
  ${name}${roleLine}
  ${chips ? `<div class="dk-tags">${chips}</div>` : ''}
  ${statRow}
</header>`;
    }

    const deckHtml = keys.length ? `${many ? pills(0, half, 'dk-pills-top') : ''}
<div class="dk-deck" data-deck>
  ${many ? '<span class="dk-ghost g2" aria-hidden="true"></span><span class="dk-ghost g1" aria-hidden="true"></span>' : ''}
  ${cards}
</div>
${many ? `<div class="dk-step"><button type="button" class="dk-arrow" data-step="-1" aria-label="Previous section"><i class="ri-arrow-left-s-line" aria-hidden="true"></i></button><span><b class="dk-cur">1</b> / ${keys.length}</span><button type="button" class="dk-arrow" data-step="1" aria-label="Next section"><i class="ri-arrow-right-s-line" aria-hidden="true"></i></button></div>` : ''}
${many ? pills(half, keys.length, 'dk-pills-bot') : ''}` : '';

    return {
      main: `<div class="dk dk-${variant}">
<div class="dk-bg" aria-hidden="true">${variant === 'bloom' && v.profile_image ? `<img src="${k.url(v.profile_image)}" alt="">` : ''}<span class="o1"></span><span class="o2"></span></div>
${hero}
${variant !== 'arena' ? socialRow : ''}
${deckHtml}
${install}
</div>`,
      dock: `<nav class="dk-dock${v.sticky_bar === false ? ' dk-static' : ''}" aria-label="Quick actions">${save('dk-save', `<i class="ri-user-add-fill" aria-hidden="true"></i><span>${L.save}</span>`)}<span class="dk-acts">${acts.slice(0, 3).map((a) => A(a, 'dk-round', `<i class="${a.icon}" aria-hidden="true"></i>`)).join('')}</span></nav>`,
      script: SCRIPT,
    };
  };
}

// deck behaviour: section buttons, arrows and swipes bring a card to the front; the deck height follows the card in front
const SCRIPT = "(function(){var d=$('[data-deck]');if(!d)return;var K=$$('[data-card]');if(K.length<2)return;var P=$$('[data-go]'),cur=0,bz=false,ct=$('.dk-cur'),rm=window.matchMedia&&matchMedia('(prefers-reduced-motion: reduce)').matches;"
  + "function go(i,dir){i=(i+K.length)%K.length;if(i===cur||bz)return;var a=K[cur],b=K[i];dir=dir||(i>cur?1:-1);cur=i;"
  + "P.forEach(function(p){var on=+p.getAttribute('data-go')===i;p.classList.toggle('on',on);p.setAttribute('aria-selected',on);if(on&&p.parentNode.scrollWidth>p.parentNode.clientWidth)p.parentNode.scrollTo({left:p.offsetLeft-p.parentNode.clientWidth/2+p.offsetWidth/2,behavior:rm?'auto':'smooth'})});if(ct)ct.textContent=i+1;"
  + "if(rm){a.classList.remove('on');b.classList.add('on');return}bz=true;d.style.height=a.offsetHeight+'px';a.classList.add(dir>0?'out-l':'out-r');b.classList.add('on','in');d.classList.add('moving');"
  + "requestAnimationFrame(function(){d.style.height=b.offsetHeight+'px'});setTimeout(function(){a.classList.remove('on','out-l','out-r');b.classList.remove('in');d.classList.remove('moving');d.style.height='';bz=false},560)}"
  + "P.forEach(function(p){p.addEventListener('click',function(){var i=+p.getAttribute('data-go');go(i,i>cur?1:-1)})});"
  + "$$('[data-step]').forEach(function(b){b.addEventListener('click',function(){var s=+b.getAttribute('data-step');go(cur+s,s)})});"
  + "var sx=0,sy=0,ok=false;function sv(el){while(el&&el!==d){if(el.scrollWidth>el.clientWidth+4&&/(auto|scroll)/.test(getComputedStyle(el).overflowX))return true;if(/^(INPUT|TEXTAREA|SELECT|IFRAME)$/.test(el.tagName))return true;el=el.parentNode}return false}"
  + "d.addEventListener('touchstart',function(e){var t=e.touches[0];sx=t.clientX;sy=t.clientY;ok=!sv(e.target)},{passive:true});"
  + "d.addEventListener('touchend',function(e){if(!ok)return;var t=e.changedTouches[0],dx=t.clientX-sx,dy=t.clientY-sy;if(Math.abs(dx)>60&&Math.abs(dx)>Math.abs(dy)*1.6)go(cur+(dx<0?1:-1),dx<0?1:-1)},{passive:true});"
  + "$$('[data-enq]').forEach(function(b){b.addEventListener('click',function(){var f=$('#enq'),c=f&&f.closest('[data-card]');if(c)go(+c.getAttribute('data-card'))})})})();";

designs.dkbloom = deck('bloom');
designs.dklagoon = deck('lagoon');
designs.dkarena = deck('arena');

const scope = (layout, css) => css.replace(/&/g, `.l-${layout}`);

/* shared structure */
const COMMON = `
&{--ease:cubic-bezier(.16,1,.3,1);overflow:clip}
& .dk{position:relative;padding:18px 16px 10px;isolation:isolate}
& .dk *{box-sizing:border-box}
& .dk-bg{position:absolute;inset:0;z-index:-1;overflow:hidden;pointer-events:none}
& .dk-bg span{position:absolute;border-radius:50%;filter:blur(60px)}
& .dk-bar{display:flex;justify-content:space-between;align-items:center;gap:10px;margin-bottom:18px;animation:dk-rise .7s var(--ease) both}
& .dk-brand{display:inline-flex;align-items:center;gap:7px;padding:9px 15px;border-radius:999px;font-size:13px;font-weight:600;max-width:70%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
& .dk-round,&~.dk-dock .dk-round,& .dk-arrow,& .dk-accent,& .dk-soc{flex:none;border-radius:50%;display:grid;place-items:center;cursor:pointer;text-decoration:none;transition:transform .3s var(--ease)}
& .dk-round{width:46px;height:46px;font-size:19px;color:inherit;border:0}
& .dk-round:hover,&~.dk-dock .dk-round:hover{transform:scale(1.08)}
&~.dk-dock .dk-round{width:52px;height:52px;font-size:20px}
& .dk-hero{position:relative;animation:dk-rise .8s .05s var(--ease) both}
& .dk-hero .name{display:block;text-align:left;font-size:34px;line-height:1.05;letter-spacing:-.03em;font-weight:700;margin:14px 0 6px}
& .dk-hero .name i{font-size:22px;margin-left:6px;vertical-align:middle;color:var(--s)}
& .dk-role{margin:0;font-size:14px;opacity:.78}
& .dk-ph{overflow:hidden;border-radius:50%}
& .dk-ph .avatar{position:static;transform:none;margin:0;border:0;box-shadow:none;width:100%;height:100%;max-width:none;border-radius:inherit;object-fit:cover;display:grid;place-items:center;font-size:56px;font-weight:700}
& .dk-accent{position:absolute;width:62px;height:62px;font-size:26px;color:#fff;animation:dk-pop .7s .4s var(--ease) both}
& .dk-accent span{display:none}
& .dk-accent:hover{transform:scale(1.08) rotate(-6deg)}
& .dk-tags{display:flex;flex-wrap:wrap;gap:8px;margin-top:14px}
& .dk-tags span{display:inline-flex;align-items:center;gap:6px;padding:7px 12px;border-radius:999px;font-size:12.5px;font-weight:600}
& .dk-stats{display:flex;gap:10px;margin-top:16px}
& .dk-stats span{flex:1;display:grid;justify-items:center;gap:2px;padding:12px 6px;border-radius:18px;text-align:center}
& .dk-stats i{font-size:18px;opacity:.85}
& .dk-stats b{font-size:17px;line-height:1.1}
& .dk-stats small{font-size:11px;opacity:.7;letter-spacing:.02em}
& .dk-socs{display:flex;flex-wrap:wrap;justify-content:center;gap:10px;margin:18px 0 4px}
& .dk-soc{width:44px;height:44px;font-size:20px;color:#fff;background:var(--bc);animation:dk-pop .6s calc(.3s + var(--i) * .05s) var(--ease) both}
& .dk-soc:hover{transform:translateY(-3px) scale(1.06)}
& .dk-pills{display:flex;gap:8px;overflow-x:auto;scrollbar-width:none;padding:4px 2px;margin:22px -2px 0;scroll-snap-type:x proximity}
& .dk-pills::-webkit-scrollbar{display:none}
& .dk-pill{flex:none;display:inline-flex;align-items:center;gap:7px;padding:11px 18px;border-radius:999px;font:inherit;font-size:13.5px;font-weight:600;cursor:pointer;border:0;scroll-snap-align:center;transition:background .35s var(--ease),color .35s,transform .25s var(--ease),box-shadow .35s}
& .dk-pill i{font-size:16px}
& .dk-pill:active{transform:scale(.95)}
& .dk-deck{position:relative;margin-top:34px;transition:height .5s var(--ease)}
& .dk-ghost{position:absolute;height:80px;border-radius:30px 30px 0 0;z-index:0;transition:transform .5s var(--ease)}
& .dk-ghost.g1{left:5%;right:5%;top:-13px;z-index:1}
& .dk-ghost.g2{left:11%;right:11%;top:-25px}
& .dk-deck.moving .dk-ghost{transform:translateY(-5px)}
& .dk-card{display:none;position:relative;z-index:3;border-radius:30px;padding:4px 0 22px;min-height:160px}
& .dk-card.on{display:block}
& .dk-card.in{animation:dk-in .56s var(--ease) both}
& .dk-card.out-l,& .dk-card.out-r{display:block;position:absolute;top:0;left:0;right:0;z-index:5;pointer-events:none}
& .dk-card.out-l{animation:dk-outl .52s var(--ease) both}
& .dk-card.out-r{animation:dk-outr .52s var(--ease) both}
& .dk-card .sec{padding:20px 16px 0}
& .dk-card .sec+.sec{padding-top:10px}
& .dk-card .sec h3{font-size:12px;margin-bottom:14px}
& .dk-step{display:flex;align-items:center;justify-content:center;gap:16px;margin-top:16px;font-size:13px;font-weight:600}
& .dk-arrow{width:38px;height:38px;font-size:20px;color:inherit}
& .dk-arrow:hover{transform:scale(1.1)}
& .dk-pills-bot{justify-content:safe center;margin-top:14px;padding:6px;border-radius:999px}
&~.dk-dock{--ease:cubic-bezier(.16,1,.3,1);position:fixed;left:50%;bottom:16px;transform:translateX(-50%);width:min(448px,calc(100% - 24px));z-index:40;display:flex;align-items:center;gap:8px;padding:7px;border-radius:999px;animation:dk-up .8s .5s var(--ease) both}
&~.dk-dock.dk-static{position:static;transform:none;margin:20px auto 0}
&~.dk-dock .dk-save{flex:1;min-width:0;margin:0;white-space:nowrap;animation:none;box-shadow:none;display:flex;align-items:center;justify-content:center;gap:8px;height:52px;border-radius:999px;font-weight:700;font-size:15px;text-decoration:none;transition:transform .3s var(--ease),filter .25s}
&~.dk-dock .dk-save:hover{transform:translateY(-2px);filter:brightness(1.05)}
&~.dk-dock .dk-save i{font-size:19px}
&~.dk-dock .dk-acts{display:flex;gap:6px}
@media (prefers-reduced-motion:reduce){& *{animation:none!important;transition:none!important}}`;

/* Bloom: warm dark page lit by the blurred photo, ringed portrait, black pills with a white active pill */
const BLOOM = `&{background:#151012;color:#f7efe9}
& .dk-bg img{position:absolute;inset:-10% -20% auto;width:140%;height:620px;object-fit:cover;filter:blur(46px) saturate(1.5);opacity:.6}
& .dk-bg:after{content:"";position:absolute;inset:0;background:linear-gradient(180deg,#15101226,#1510128c 380px,#151012 760px)}
& .dk-bg .o1{width:320px;height:320px;left:-90px;top:60px;background:var(--p);opacity:.45;animation:dk-drift 9s ease-in-out infinite}
& .dk-bg .o2{width:280px;height:280px;right:-80px;top:300px;background:var(--s);opacity:.35;animation:dk-drift 11s ease-in-out infinite reverse}
& .dk-brand,& .dk-round{background:#ffffff24;border:1px solid #ffffff2e;color:#fff}
& .dk-id{position:relative;width:min(232px,64vw);margin:6px auto 0}
& .dk-ring{padding:14px;border-radius:50%;background:radial-gradient(circle at 30% 20%,color-mix(in srgb,var(--s) 70%,#fff),var(--s) 60%,color-mix(in srgb,var(--s) 70%,#000));box-shadow:0 30px 60px -24px color-mix(in srgb,var(--s) 70%,transparent)}
& .dk-ph{aspect-ratio:1;background:#2a2023}
& .dk-accent{right:-4px;bottom:10px;background:#79c27c;box-shadow:0 14px 30px -10px #79c27c;border:4px solid #151012}
& .dk-hero .name{font-size:38px;font-weight:600;color:#fff;margin-top:22px}
& .dk-tags span{background:#ffffff1a;border:1px solid #ffffff24}
& .dk-stats span{background:transparent;padding:6px;display:flex;align-items:center;gap:6px;flex:none}
& .dk-stats small{display:none}
& .dk-stats{gap:18px}
& .dk-pill{background:#0c0a0b;color:#f7efe9;box-shadow:inset 0 0 0 1px #ffffff14}
& .dk-pill.on{background:#fff;color:#111;box-shadow:0 10px 24px -10px #ffffff8c}
& .dk-pills-bot{background:#ffffff14;border:1px solid #ffffff1a}
& .dk-ghost{background:#ffffff24;backdrop-filter:blur(10px)}
& .dk-ghost.g2{background:#ffffff12}
& .dk-card{background:#20181bdb;backdrop-filter:blur(18px);border:1px solid #ffffff1a;box-shadow:0 40px 70px -40px #000000e6}
& .dk-card .box{background:#ffffff0f;border-color:#ffffff14;box-shadow:none}
& .dk-arrow{background:#ffffff1a;border:1px solid #ffffff24}
&~.dk-dock{background:#140f11c7;backdrop-filter:blur(18px);border:1px solid #ffffff1f;box-shadow:0 20px 40px -18px #000000cc}
&~.dk-dock .dk-save{background:#fff;color:#111}
&~.dk-dock .dk-round{background:#0c0a0b;color:#fff;border:1px solid #ffffff1a}`;

/* Lagoon: light aqua gradient, white travel-style cards, orange gradient buttons, a search-bar info pill */
const LAGOON = `&{background:linear-gradient(180deg,color-mix(in srgb,var(--s) 55%,#fff) 0,color-mix(in srgb,var(--s) 18%,#fff) 420px,var(--bg) 900px);color:var(--tx)}
& .dk-bg .o1{width:300px;height:300px;right:-120px;top:-60px;background:var(--s);opacity:.55;animation:dk-drift 10s ease-in-out infinite}
& .dk-bg .o2{width:220px;height:220px;left:-90px;top:420px;background:color-mix(in srgb,var(--s) 60%,#fff);opacity:.6;animation:dk-drift 12s ease-in-out infinite reverse}
& .dk-brand{background:#ffffffb2;border:1px solid #ffffffe6}
& .dk-round{background:#fff;color:var(--tx);box-shadow:0 10px 24px -14px #0f3c4673}
& .dk-id{position:relative;width:104px}
& .dk-ph{width:104px;height:104px;border-radius:30px;border:4px solid #fff;box-shadow:0 18px 34px -18px #0f3c468c}
& .dk-accent{right:-22px;bottom:-10px;width:48px;height:48px;font-size:21px;background:linear-gradient(135deg,var(--p),color-mix(in srgb,var(--p) 70%,#ffd36b));box-shadow:0 12px 24px -10px var(--p);border:3px solid #fff}
& .dk-hi{margin:18px 0 0;font-size:14px;opacity:.6}
& .dk-hero .name{font-size:32px;font-weight:600;margin-top:2px}
& .dk-search{display:flex;align-items:center;flex-wrap:nowrap;gap:14px;overflow:hidden;margin-top:16px;padding:13px 16px;border-radius:20px;background:#fff;box-shadow:0 14px 30px -22px #0f3c4699;font-size:13px;font-weight:500}
& .dk-search span{display:inline-flex;align-items:center;gap:6px;opacity:.75;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
& .dk-search span i{flex:none}
& .dk-filter{margin-left:auto;font-size:18px;opacity:.6}
& .dk-stats span{background:#ffffffbf;border:1px solid #fff}
& .dk-stats i{color:var(--p)}
& .dk-pill{background:#ffffffcc;color:var(--tx);box-shadow:inset 0 0 0 1px #0f3c4614}
& .dk-pill.on{background:linear-gradient(135deg,var(--p),color-mix(in srgb,var(--p) 70%,#ffc36b));color:#fff;box-shadow:0 12px 24px -12px var(--p)}
& .dk-pills-bot{background:#ffffff8c;border:1px solid #fff}
& .dk-ghost.g1{background:color-mix(in srgb,var(--s) 45%,#fff);box-shadow:0 -6px 18px -10px #0f3c464c}
& .dk-ghost.g2{background:color-mix(in srgb,var(--p) 35%,#fff)}
& .dk-card{background:#fff;box-shadow:0 30px 60px -34px #0f3c468c}
& .dk-card .box{box-shadow:none;background:color-mix(in srgb,var(--s) 8%,#fff)}
& .dk-arrow{background:#fff;border:0;box-shadow:0 8px 18px -12px #0f3c4680}
&~.dk-dock{background:#ffffffe0;backdrop-filter:blur(16px);box-shadow:0 20px 40px -20px #0f3c4699}
&~.dk-dock .dk-save{background:linear-gradient(135deg,var(--p),color-mix(in srgb,var(--p) 70%,#ffc36b));color:#fff;box-shadow:0 12px 24px -12px var(--p)}
&~.dk-dock .dk-round{background:color-mix(in srgb,var(--s) 25%,#fff);color:var(--tx);box-shadow:none}`;

/* Arena: deep navy, magenta and violet glows, neon ring, gradient segmented tabs, stat tiles */
const ARENA = `&{background:#0d1030;color:#eef0ff}
& .dk-bg{background:radial-gradient(80% 50% at 50% 0%,#1d2260,transparent 70%)}
& .dk-bg .o1{width:300px;height:300px;left:-120px;top:120px;background:var(--p);opacity:.35;animation:dk-drift 9s ease-in-out infinite}
& .dk-bg .o2{width:300px;height:300px;right:-130px;top:520px;background:var(--s);opacity:.35;animation:dk-drift 12s ease-in-out infinite reverse}
& .dk-brand{background:linear-gradient(135deg,var(--p),var(--s));color:#fff}
& .dk-round,& .dk-arrow,&~.dk-dock .dk-round{background:#1b2055;color:#fff;border:1px solid #ffffff14}
& .dk-plate{position:relative;text-align:center;padding:26px 18px 22px;border-radius:32px;background:linear-gradient(180deg,#232a6a,#1a1f52);border:1px solid #ffffff12;box-shadow:0 40px 70px -40px #000}
& .dk-ring{width:150px;height:150px;margin:0 auto;padding:5px;border-radius:50%;position:relative;background:conic-gradient(from 0deg,var(--p),var(--s),#38bdf8,var(--p));box-shadow:0 0 40px -6px var(--p)}
& .dk-ring:before{content:"";position:absolute;inset:-6px;border-radius:50%;background:inherit;filter:blur(14px);opacity:.6;z-index:-1;animation:dk-spin 6s linear infinite}
& .dk-ph{width:100%;height:100%;border:4px solid #1d2358;background:#2a3170}
& .dk-tags{justify-content:center}
& .dk-plate .name{text-align:center;font-size:28px}
& .dk-tags span{background:#ffffff0f;color:#c8cdfb;font-size:12px}
& .dk-role{color:#9ea6f5;opacity:1}
& .dk-stats{gap:0;margin:18px auto 0;max-width:300px;border-radius:18px;background:#141947;border:1px solid #ffffff12;overflow:hidden}
& .dk-stats span{border-radius:0;padding:12px 6px}
& .dk-stats span+span{border-left:1px solid #ffffff14}
& .dk-stats i{display:none}
& .dk-stats small{text-transform:uppercase;letter-spacing:.12em;font-size:9.5px;color:#9ea6f5;opacity:1}
& .dk-socs .dk-soc{width:38px;height:38px;font-size:18px;box-shadow:0 8px 18px -8px var(--bc)}
& .dk-accent{position:static;margin:18px auto 0;width:auto;height:50px;padding:0 26px;border-radius:16px;gap:8px;display:inline-flex;font-size:20px}
& .dk-accent span{display:inline;font-size:14px;font-weight:700}
& .dk-pills{background:#151a4a;border-radius:999px;padding:5px;margin-top:22px;border:1px solid #ffffff0f}
& .dk-pill{background:transparent;color:#c8cdfb;padding:10px 16px}
& .dk-pill.on,& .dk-accent,&~.dk-dock .dk-save{background:linear-gradient(135deg,var(--p),var(--s));color:#fff;box-shadow:0 12px 26px -12px var(--p)}
& .dk-ghost.g1{background:#262d70}
& .dk-ghost.g2{background:#1c2259}
& .dk-card{background:linear-gradient(180deg,#232a6a,#1b2056);border:1px solid #ffffff14;box-shadow:0 40px 70px -40px #000}
& .dk-card .box{background:#161b4b;border-color:#ffffff0f;box-shadow:none}
& .dk-card .sec h3{color:#9ea6f5}
&~.dk-dock{background:#10143cdb;backdrop-filter:blur(16px);border:1px solid #ffffff14;box-shadow:0 20px 40px -18px #000}`;

const KEYFRAMES = `
@keyframes dk-rise{from{opacity:0;transform:translateY(22px)}}
@keyframes dk-pop{from{opacity:0;transform:scale(.4)}}
@keyframes dk-up{from{opacity:0;transform:translate(-50%,40px)}}
@keyframes dk-in{from{opacity:.3;transform:translateY(-30px) scale(.9);filter:blur(3px)}}
@keyframes dk-outl{to{opacity:0;transform:translateX(-118%) rotate(-12deg)}}
@keyframes dk-outr{to{opacity:0;transform:translateX(118%) rotate(12deg)}}
@keyframes dk-spin{to{transform:rotate(1turn)}}
@keyframes dk-drift{50%{transform:translate(18px,-14px) scale(1.08)}}`;

const CSS = KEYFRAMES + [['dkbloom', BLOOM], ['dklagoon', LAGOON], ['dkarena', ARENA]].map(([l, css]) => scope(l, COMMON + css)).join('\n');

module.exports = { designs, CSS };
