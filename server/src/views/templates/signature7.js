/*
 * Signature designs, pack 7: five SOCIAL-ONLY profile pages ("Premium Social Media"). They are not business cards: only the picture,
 * the name, an optional short bio and the social accounts the owner switched on, in the order the owner chose (the kit already filters
 * out empty and invalid links and applies the order). No phone, e-mail, company, job title, address, save-contact, forms or services.
 *
 *   smminimal   Minimal Social    airy ivory page, serif name, a grid of outlined network tiles
 *   smgradient  Modern Gradient   slow animated gradient, glowing portrait ring, glossy full-width pill buttons
 *   smdark      Dark Luxury       black and gold, letter-spaced serif name, hairline rows with gold icon medallions
 *   smcreator   Creative Influencer  tilted squircle portrait, a huge name, chunky brand-coloured sticker cards in a bento grid
 *   smglass     Glassmorphism     drifting colour orbs behind frosted glass link cards with a brand glow
 */
const HANDLE_SKIP = /^(profile|pages?|channel|in|company|u|user|share|sharer|intent|add|dl|c|channels?)$/i;
/** "@name" from a profile address, the host for a website, the number for WhatsApp; empty when nothing sensible can be read */
function handle(key, u) {
  try {
    const x = new URL(/^https?:\/\//i.test(u) ? u : `https://${u}`);
    if (key === 'website') return x.hostname.replace(/^www\./, '');
    if (key === 'whatsapp') { const n = (x.pathname.match(/\d{6,}/) || x.search.match(/\d{6,}/) || [''])[0]; return n ? `+${n}` : ''; }
    const seg = x.pathname.split('/').filter(Boolean).pop() || '';
    return /^@?[\w.-]{2,40}$/.test(seg) && !HANDLE_SKIP.test(seg) ? `@${seg.replace(/^@/, '')}` : '';
  } catch { return ''; }
}

/** what every design reads: avatar, name, bio and the network list. Nothing else of the card is touched. */
function parts(k) {
  const { v, esc, url, SOCIAL, BRAND } = k;
  const bio = String(v.description || '').trim();
  const nets = k.socials.map(([key, u], i) => ({ key, i, href: url(u), label: SOCIAL[key][1], icon: SOCIAL[key][0], bc: BRAND[key] || '#888', handle: handle(key, String(u)) }));
  const link = (n, cls, inner) => `<a class="${cls}" data-k="${n.key}" href="${n.href}" target="_blank" rel="noopener" aria-label="${esc(n.label)}" style="--i:${n.i};--bc:${n.bc}">${inner}</a>`;
  const ico = (n) => `<i class="${n.icon}" aria-hidden="true"></i>`;
  const bioP = bio ? `<p class="sm-bio">${esc(bio)}</p>` : '';
  const empty = nets.length ? '' : '<p class="sm-none">No social accounts yet.</p>';
  return { nets, link, ico, bioP, empty, name: `<h1 class="name">${esc(k.fullName)}${k.verified}</h1>` };
}

const designs = {
  /* ------------------------------------------------------------ 1 Minimal Social */
  smminimal: (k) => {
    const p = parts(k);
    return { main: `<div class="sm sm-min">
  <header class="sm-head"><div class="sm-av">${k.avatar()}</div>${p.name}${p.bioP}</header>
  ${p.nets.length ? `<nav class="sm-tiles" aria-label="Social accounts">${p.nets.map((n) => p.link(n, 'sm-tile', `${p.ico(n)}<span>${k.esc(n.label)}</span>`)).join('')}</nav>` : p.empty}
</div>` };
  },

  /* ------------------------------------------------------------ 2 Modern Gradient */
  smgradient: (k) => {
    const p = parts(k);
    return { main: `<div class="sm sm-grad">
  <header class="sm-head"><div class="sm-av"><span class="sm-glow" aria-hidden="true"></span>${k.avatar()}</div>${p.name}${p.bioP}</header>
  ${p.nets.length ? `<nav class="sm-pills" aria-label="Social accounts">${p.nets.map((n) => p.link(n, 'sm-pill', `<span class="sm-ic">${p.ico(n)}</span><span class="sm-tx"><b>${k.esc(n.label)}</b>${n.handle ? `<small>${k.esc(n.handle)}</small>` : ''}</span><i class="ri-arrow-right-up-line sm-go" aria-hidden="true"></i>`)).join('')}</nav>` : p.empty}
</div>` };
  },

  /* ------------------------------------------------------------ 3 Dark Luxury */
  smdark: (k) => {
    const p = parts(k);
    return { main: `<div class="sm sm-dark">
  <header class="sm-head"><div class="sm-av"><span class="sm-frame" aria-hidden="true"></span>${k.avatar()}</div>${p.name}<div class="sm-rule" aria-hidden="true"><i></i></div>${p.bioP}</header>
  ${p.nets.length ? `<nav class="sm-rows" aria-label="Social accounts">${p.nets.map((n) => p.link(n, 'sm-row', `<span class="sm-ic">${p.ico(n)}</span><span class="sm-tx"><b>${k.esc(n.label)}</b>${n.handle ? `<small>${k.esc(n.handle)}</small>` : ''}</span><i class="ri-arrow-right-s-line sm-go" aria-hidden="true"></i>`)).join('')}</nav>` : p.empty}
</div>` };
  },

  /* ------------------------------------------------------------ 4 Creative Influencer */
  smcreator: (k) => {
    const p = parts(k);
    return { main: `<div class="sm sm-cre">
  <header class="sm-head"><div class="sm-av"><span class="sm-blob" aria-hidden="true"></span>${k.avatar()}<span class="sm-sticker" aria-hidden="true"><i class="ri-heart-3-fill"></i></span></div>${p.name}${p.bioP}</header>
  ${p.nets.length ? `<nav class="sm-bento" aria-label="Social accounts">${p.nets.map((n) => p.link(n, 'sm-card', `<span class="sm-ic">${p.ico(n)}</span><b>${k.esc(n.label)}</b>${n.handle ? `<small>${k.esc(n.handle)}</small>` : ''}<i class="ri-arrow-right-up-line sm-go" aria-hidden="true"></i>`)).join('')}</nav>` : p.empty}
</div>` };
  },

  /* ------------------------------------------------------------ 5 Glassmorphism */
  smglass: (k) => {
    const p = parts(k);
    return { main: `<div class="sm sm-glass">
  <span class="sm-orb sm-o1" aria-hidden="true"></span><span class="sm-orb sm-o2" aria-hidden="true"></span><span class="sm-orb sm-o3" aria-hidden="true"></span>
  <header class="sm-head"><div class="sm-av">${k.avatar()}</div>${p.name}${p.bioP}</header>
  ${p.nets.length ? `<nav class="sm-panes" aria-label="Social accounts">${p.nets.map((n) => p.link(n, 'sm-pane', `<span class="sm-ic">${p.ico(n)}</span><span class="sm-tx"><b>${k.esc(n.label)}</b>${n.handle ? `<small>${k.esc(n.handle)}</small>` : ''}</span><i class="ri-arrow-right-up-line sm-go" aria-hidden="true"></i>`)).join('')}</nav>` : p.empty}
</div>` };
  },
};

/* ---------------------------------------------------------------- styles (each design is scoped to its own layout class) */
const scope = (layout, css) => css.replace(/&/g, `.l-${layout}`);

const COMMON = `
& .sm{position:relative;max-width:520px;margin:0 auto;padding:38px 20px 28px;box-sizing:border-box;overflow-wrap:anywhere}
& .sm *{box-sizing:border-box}
& .sm a{text-decoration:none;color:inherit;-webkit-tap-highlight-color:transparent}
& .sm .sm-head{text-align:center}
& .sm .sm-av{position:relative;display:inline-block}
& .sm .avatar{display:block;object-fit:cover;width:100%;height:100%}
& .sm .name{margin:16px 0 0;line-height:1.12;overflow-wrap:anywhere}
& .sm .name i{font-size:.6em;margin-left:6px;color:var(--p);vertical-align:middle}
& .sm .sm-bio{margin:12px auto 0;max-width:38ch;font-size:15px;line-height:1.6;white-space:pre-line;overflow-wrap:anywhere}
& .sm .sm-none{margin:30px 0 0;text-align:center;opacity:.6;font-size:14px}
& .sm .sm-tx{display:flex;flex-direction:column;min-width:0;text-align:left;gap:1px}
& .sm .sm-tx b,& .sm .sm-card b{font-weight:700;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
& .sm .sm-tx small,& .sm .sm-card small{font-size:12.5px;opacity:.68;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
& .sm :focus-visible{outline:3px solid color-mix(in srgb,var(--p) 70%,#fff);outline-offset:3px}
@keyframes sm-in{from{opacity:0;transform:translateY(14px)}to{opacity:1;transform:none}}
& .sm .sm-head{animation:sm-in .6s cubic-bezier(.2,.7,.2,1) both}
@media(min-width:768px){& .sm{padding-top:64px;max-width:560px}}
@media(prefers-reduced-motion:reduce){& .sm *,& .sm *:before,& .sm *:after{animation:none!important;transition:none!important}}
`;

const MIN = `
& .sm-min .sm-av{width:128px;height:128px;border-radius:50%;padding:5px;border:1px solid color-mix(in srgb,var(--tx) 18%,transparent)}
& .sm-min .avatar{border-radius:50%}
& .sm-min .avatar.ph{display:grid;place-items:center;font-size:42px;font-weight:600;background:color-mix(in srgb,var(--tx) 8%,var(--bg));color:var(--tx)}
& .sm-min .name{font-weight:600;font-size:clamp(30px,8.5vw,40px);letter-spacing:-.01em}
& .sm-min .sm-bio{opacity:.72}
& .sm-min .sm-tiles{display:flex;flex-wrap:wrap;justify-content:center;gap:12px;margin-top:34px}
& .sm-min .sm-tile{width:calc(50% - 6px);max-width:150px;min-height:104px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:10px;padding:16px 10px;border-radius:20px;border:1px solid color-mix(in srgb,var(--tx) 14%,transparent);background:color-mix(in srgb,var(--tx) 2.5%,var(--bg));font-size:13px;font-weight:600;letter-spacing:.02em;animation:sm-in .55s cubic-bezier(.2,.7,.2,1) both;animation-delay:calc(.12s + var(--i)*.06s);transition:transform .25s,border-color .25s,background .25s,box-shadow .25s}
& .sm-min .sm-tile i{font-size:28px;transition:transform .25s,color .25s}
& .sm-min .sm-tile span{max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
& .sm-min .sm-tile:hover{transform:translateY(-4px);border-color:var(--bc);box-shadow:0 18px 30px -22px var(--bc);background:var(--bg)}
& .sm-min .sm-tile:hover i{color:var(--bc);transform:scale(1.12)}
@media(min-width:420px){& .sm-min .sm-tile{width:calc(33.333% - 8px)}}
@media(min-width:420px){& .sm-min .sm-tile:only-child{width:200px;max-width:none}}
`;

const GRAD = `
& .sm-grad{color:#fff;padding-top:44px}
& .sm-grad:before{content:"";position:fixed;inset:0;z-index:-1;background:linear-gradient(135deg,var(--p),var(--s) 45%,#ff7ac6 75%,var(--p));background-size:300% 300%;animation:sm-shift 14s ease-in-out infinite alternate}
@keyframes sm-shift{to{background-position:100% 100%}}
& .sm-grad .sm-av{width:132px;height:132px}
& .sm-grad .sm-glow{position:absolute;inset:-14px;border-radius:50%;background:radial-gradient(circle,rgba(255,255,255,.55),transparent 66%);filter:blur(10px);animation:sm-pulse 3.2s ease-in-out infinite}
@keyframes sm-pulse{50%{transform:scale(1.12);opacity:.7}}
& .sm-grad .avatar{position:relative;border-radius:50%;border:5px solid rgba(255,255,255,.92);box-shadow:0 18px 40px -16px rgba(0,0,0,.5)}
& .sm-grad .avatar.ph{display:grid;place-items:center;font-size:44px;font-weight:700;background:rgba(255,255,255,.2);color:#fff;backdrop-filter:blur(8px)}
& .sm-grad .name{font-weight:800;font-size:clamp(28px,8vw,36px);letter-spacing:-.02em;text-shadow:0 2px 18px rgba(0,0,0,.18)}
& .sm-grad .name i{color:#fff}
& .sm-grad .sm-bio{opacity:.92}
& .sm-grad .sm-pills{display:grid;gap:12px;margin-top:30px}
& .sm-grad .sm-pill{position:relative;overflow:hidden;display:flex;align-items:center;gap:14px;min-height:62px;padding:10px 16px 10px 12px;border-radius:99px;background:rgba(255,255,255,.17);border:1px solid rgba(255,255,255,.34);backdrop-filter:blur(12px);-webkit-backdrop-filter:blur(12px);box-shadow:0 14px 30px -20px rgba(0,0,0,.55);font-size:15.5px;animation:sm-in .55s cubic-bezier(.2,.7,.2,1) both;animation-delay:calc(.12s + var(--i)*.07s);transition:transform .25s,background .25s,box-shadow .25s}
& .sm-grad .sm-pill:after{content:"";position:absolute;top:0;bottom:0;width:60px;left:-90px;background:linear-gradient(100deg,transparent,rgba(255,255,255,.55),transparent);transform:skewX(-20deg)}
& .sm-grad .sm-pill:hover:after{left:calc(100% + 40px);transition:left .8s ease}
& .sm-grad .sm-pill:hover{transform:translateY(-3px) scale(1.012);background:rgba(255,255,255,.27)}
& .sm-grad .sm-ic{flex:none;width:40px;height:40px;border-radius:50%;display:grid;place-items:center;font-size:21px;background:#fff;color:var(--bc)}
& .sm-grad .sm-pill[data-k=snapchat] .sm-ic{background:#fffc00;color:#111}
& .sm-grad .sm-tx{flex:1}
& .sm-grad .sm-go{flex:none;font-size:20px;opacity:.85}
`;

const DARK = `
& .sm-dark{padding-top:52px}
& .sm-dark:before{content:"";position:fixed;inset:0;z-index:-1;background:radial-gradient(120% 60% at 50% -10%,color-mix(in srgb,var(--p) 20%,transparent),transparent 60%),var(--bg)}
& .sm-dark .sm-av{width:142px;height:142px;padding:7px}
& .sm-dark .sm-frame{position:absolute;inset:0;border-radius:50%;border:1px solid var(--p);box-shadow:0 0 0 7px color-mix(in srgb,var(--bg) 100%,transparent),0 0 0 8px color-mix(in srgb,var(--p) 45%,transparent),0 0 40px -6px color-mix(in srgb,var(--p) 55%,transparent);animation:sm-breathe 5s ease-in-out infinite}
@keyframes sm-breathe{50%{box-shadow:0 0 0 7px var(--bg),0 0 0 8px color-mix(in srgb,var(--p) 70%,transparent),0 0 56px -4px color-mix(in srgb,var(--p) 70%,transparent)}}
& .sm-dark .avatar{border-radius:50%;filter:saturate(.92) contrast(1.04)}
& .sm-dark .avatar.ph{display:grid;place-items:center;font-size:46px;font-family:var(--fd,inherit);color:var(--p);background:color-mix(in srgb,var(--p) 10%,var(--bg))}
& .sm-dark .name{margin-top:24px;font-weight:500;font-size:clamp(26px,7.5vw,34px);letter-spacing:.14em;text-transform:uppercase}
& .sm-dark .sm-rule{display:flex;align-items:center;justify-content:center;gap:12px;margin:16px auto 0;max-width:220px;color:var(--p)}
& .sm-dark .sm-rule:before,& .sm-dark .sm-rule:after{content:"";height:1px;flex:1;background:linear-gradient(90deg,transparent,var(--p))}
& .sm-dark .sm-rule:after{background:linear-gradient(270deg,transparent,var(--p))}
& .sm-dark .sm-rule i{width:7px;height:7px;transform:rotate(45deg);background:var(--p)}
& .sm-dark .sm-bio{opacity:.7;font-style:italic;font-size:15.5px}
& .sm-dark .sm-rows{display:grid;gap:10px;margin-top:34px}
& .sm-dark .sm-row{position:relative;overflow:hidden;display:flex;align-items:center;gap:16px;padding:14px 16px;border-radius:14px;border:1px solid color-mix(in srgb,var(--p) 28%,transparent);background:linear-gradient(180deg,color-mix(in srgb,var(--tx) 5%,transparent),transparent);animation:sm-in .6s cubic-bezier(.2,.7,.2,1) both;animation-delay:calc(.15s + var(--i)*.08s);transition:border-color .3s,transform .3s,box-shadow .3s}
& .sm-dark .sm-row:before{content:"";position:absolute;inset:0;background:linear-gradient(100deg,transparent 30%,color-mix(in srgb,var(--p) 18%,transparent) 50%,transparent 70%);transform:translateX(-120%);transition:transform .8s}
& .sm-dark .sm-row:hover:before{transform:translateX(120%)}
& .sm-dark .sm-row:hover{border-color:var(--p);transform:translateY(-2px);box-shadow:0 18px 34px -24px var(--p)}
& .sm-dark .sm-ic{position:relative;flex:none;width:46px;height:46px;border-radius:50%;display:grid;place-items:center;font-size:21px;color:var(--p);border:1px solid color-mix(in srgb,var(--p) 55%,transparent);background:color-mix(in srgb,var(--p) 8%,transparent)}
& .sm-dark .sm-tx{flex:1;position:relative}
& .sm-dark .sm-tx b{font-weight:600;font-size:13.5px;letter-spacing:.16em;text-transform:uppercase}
& .sm-dark .sm-go{position:relative;font-size:22px;color:var(--p);opacity:.8;transition:transform .3s}
& .sm-dark .sm-row:hover .sm-go{transform:translateX(4px)}
`;

const CRE = `
& .sm-cre{padding-top:40px}
& .sm-cre:before{content:"";position:fixed;inset:0;z-index:-1;background:radial-gradient(circle at 15% 8%,color-mix(in srgb,var(--p) 22%,transparent),transparent 40%),radial-gradient(circle at 90% 30%,color-mix(in srgb,var(--s) 26%,transparent),transparent 42%),var(--bg)}
& .sm-cre .sm-av{width:min(62vw,230px);aspect-ratio:1;transform:rotate(-3deg);transition:transform .4s cubic-bezier(.2,.8,.2,1)}
& .sm-cre .sm-av:hover{transform:rotate(2deg) scale(1.03)}
& .sm-cre .sm-blob{position:absolute;inset:0;border-radius:38% 62% 55% 45%/48% 42% 58% 52%;background:linear-gradient(135deg,var(--p),var(--s));transform:translate(12px,12px);animation:sm-morph 9s ease-in-out infinite alternate}
@keyframes sm-morph{to{border-radius:58% 42% 40% 60%/55% 60% 40% 45%}}
& .sm-cre .avatar{position:relative;border-radius:30%;border:4px solid var(--bg)}
& .sm-cre .avatar.ph{display:grid;place-items:center;font-size:70px;font-weight:800;color:#fff;background:linear-gradient(135deg,var(--s),var(--p))}
& .sm-cre .sm-sticker{position:absolute;right:-12px;bottom:-6px;width:54px;height:54px;border-radius:50%;display:grid;place-items:center;font-size:25px;color:#fff;background:#ff3d71;border:4px solid var(--bg);transform:rotate(12deg);animation:sm-bob 2.6s ease-in-out infinite}
@keyframes sm-bob{50%{transform:rotate(12deg) scale(1.12)}}
& .sm-cre .name{margin-top:26px;font-weight:800;font-size:clamp(34px,10vw,52px);letter-spacing:-.035em;line-height:1;text-transform:none;background:linear-gradient(transparent 62%,color-mix(in srgb,var(--p) 35%,transparent) 62%);display:inline;padding:0 .12em;-webkit-box-decoration-break:clone;box-decoration-break:clone}
& .sm-cre .sm-bio{opacity:.82;font-size:16px;margin-top:16px}
& .sm-cre .sm-bento{display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-top:30px}
& .sm-cre .sm-card{position:relative;display:flex;flex-direction:column;justify-content:flex-end;gap:2px;min-height:118px;padding:16px;border-radius:24px;color:#fff;background:var(--bc);box-shadow:0 18px 30px -20px var(--bc);animation:sm-in .55s cubic-bezier(.2,.7,.2,1) both;animation-delay:calc(.12s + var(--i)*.07s);transition:transform .25s cubic-bezier(.2,.8,.2,1),filter .25s}
& .sm-cre .sm-card:nth-child(1){grid-column:1/-1;min-height:140px}
& .sm-cre .sm-card:nth-child(odd):not(:first-child):last-child{grid-column:1/-1}
& .sm-cre .sm-card[data-k=snapchat]{color:#111}
& .sm-cre .sm-ic{position:absolute;top:14px;left:16px;font-size:34px;line-height:1}
& .sm-cre .sm-card b{font-size:17px;font-weight:800}
& .sm-cre .sm-card small{font-size:12.5px;opacity:.85}
& .sm-cre .sm-go{position:absolute;top:14px;right:14px;font-size:20px;opacity:.85}
& .sm-cre .sm-card:hover{transform:translateY(-4px) rotate(-1.2deg);filter:brightness(1.06)}
& .sm-cre .sm-card:nth-child(even):hover{transform:translateY(-4px) rotate(1.2deg)}
`;

const GLASS = `
& .sm-glass{padding-top:46px;isolation:isolate}
& .sm-glass:before{content:"";position:fixed;inset:0;z-index:-2;background:linear-gradient(160deg,color-mix(in srgb,var(--p) 55%,#0b1020),#0b1020 55%,color-mix(in srgb,var(--s) 60%,#0b1020))}
& .sm-glass .sm-orb{position:fixed;z-index:-1;border-radius:50%;filter:blur(60px);opacity:.7;pointer-events:none;animation:sm-drift 14s ease-in-out infinite alternate}
& .sm-glass .sm-o1{width:300px;height:300px;left:-90px;top:-70px;background:var(--p)}
& .sm-glass .sm-o2{width:340px;height:340px;right:-130px;top:300px;background:var(--s);animation-delay:-6s}
& .sm-glass .sm-o3{width:240px;height:240px;left:20%;bottom:-100px;background:#22d3ee;opacity:.45;animation-delay:-3s}
@keyframes sm-drift{to{transform:translate(36px,46px) scale(1.15)}}
& .sm-glass{color:#fff}
& .sm-glass .sm-av{width:128px;height:128px;padding:6px;border-radius:50%;background:rgba(255,255,255,.18);border:1px solid rgba(255,255,255,.45);backdrop-filter:blur(14px);-webkit-backdrop-filter:blur(14px);box-shadow:0 20px 50px -20px rgba(0,0,0,.6),inset 0 1px 0 rgba(255,255,255,.5)}
& .sm-glass .avatar{border-radius:50%}
& .sm-glass .avatar.ph{display:grid;place-items:center;font-size:42px;font-weight:700;color:#fff;background:rgba(255,255,255,.12)}
& .sm-glass .name{font-weight:700;font-size:clamp(28px,8vw,36px);letter-spacing:-.02em}
& .sm-glass .name i{color:#7dd3fc}
& .sm-glass .sm-bio{opacity:.86}
& .sm-glass .sm-panes{display:grid;gap:12px;margin-top:30px}
& .sm-glass .sm-pane{position:relative;overflow:hidden;display:flex;align-items:center;gap:14px;padding:14px 16px;border-radius:22px;background:linear-gradient(135deg,rgba(255,255,255,.2),rgba(255,255,255,.07));border:1px solid rgba(255,255,255,.3);backdrop-filter:blur(18px) saturate(1.4);-webkit-backdrop-filter:blur(18px) saturate(1.4);box-shadow:0 18px 40px -24px rgba(0,0,0,.6),inset 0 1px 0 rgba(255,255,255,.4);animation:sm-in .6s cubic-bezier(.2,.7,.2,1) both;animation-delay:calc(.12s + var(--i)*.08s);transition:transform .3s,box-shadow .3s,border-color .3s}
& .sm-glass .sm-pane:before{content:"";position:absolute;width:140px;height:140px;left:-40px;top:-60px;border-radius:50%;background:var(--bc);opacity:.28;filter:blur(34px);transition:opacity .3s}
& .sm-glass .sm-pane:hover{transform:translateY(-4px);border-color:rgba(255,255,255,.55);box-shadow:0 26px 50px -22px var(--bc),inset 0 1px 0 rgba(255,255,255,.5)}
& .sm-glass .sm-pane:hover:before{opacity:.55}
& .sm-glass .sm-ic{position:relative;flex:none;width:46px;height:46px;border-radius:16px;display:grid;place-items:center;font-size:23px;color:#fff;background:linear-gradient(135deg,var(--bc),color-mix(in srgb,var(--bc) 55%,#000));box-shadow:0 8px 18px -8px var(--bc)}
& .sm-glass .sm-pane[data-k=snapchat] .sm-ic{color:#111}
& .sm-glass .sm-tx{position:relative;flex:1}
& .sm-glass .sm-go{position:relative;flex:none;font-size:20px;opacity:.8}
@supports not ((backdrop-filter:blur(1px)) or (-webkit-backdrop-filter:blur(1px))){& .sm-glass .sm-pane{background:rgba(20,24,48,.72)}}
`;

const CSS = [['smminimal', MIN], ['smgradient', GRAD], ['smdark', DARK], ['smcreator', CRE], ['smglass', GLASS]].map(([l, css]) => scope(l, COMMON + css)).join('\n');

module.exports = { designs, CSS, handle };
