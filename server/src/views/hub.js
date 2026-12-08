/* Public shop page of a loyalty owner: rating, stamp cards, menu, Wi-Fi and social links in one place. Server-rendered, one inline script (CSP nonce). */
const { esc } = require('../utils/html');

const CSS = `
:root{--bg:#f6f4f1;--card:#fff;--tx:#1c1917;--muted:#78716c;--line:#e7e5e4;--star:#f59e0b}
@media(prefers-color-scheme:dark){:root{--bg:#141210;--card:#1f1c1a;--tx:#f5f5f4;--muted:#a8a29e;--line:#34302d}}
[hidden]{display:none!important}*{box-sizing:border-box;margin:0}
body{font-family:system-ui,-apple-system,'Segoe UI',Roboto,sans-serif;background:var(--bg);color:var(--tx);min-height:100vh;padding:18px 14px 30px;line-height:1.5;display:flex;justify-content:center}
.wrap{width:min(460px,100%)}
.hero{border-radius:26px 26px 0 0;padding:28px 22px 24px;color:#fff;background:var(--p);text-align:center;position:relative;overflow:hidden}
.hero:after{content:"";position:absolute;inset:auto -30% -60% -30%;height:120%;background:radial-gradient(closest-side,rgba(255,255,255,.2),transparent);pointer-events:none}
.mark{width:84px;height:84px;border-radius:22px;background:#fff;display:grid;place-items:center;margin:0 auto 12px;overflow:hidden;box-shadow:0 6px 18px rgba(0,0,0,.18);position:relative}.mark img{width:100%;height:100%;object-fit:contain;padding:6px}
.mark.none{width:54px;height:54px;border-radius:18px;background:rgba(255,255,255,.2);box-shadow:none;font-size:28px}
.hero h1{font-size:23px;letter-spacing:-.02em;line-height:1.25;position:relative}.hero p{opacity:.92;margin-top:6px;font-size:15px;position:relative}
.panel{background:var(--card);border:1px solid var(--line);border-top:0;border-radius:0 0 26px 26px;padding:22px;box-shadow:0 30px 60px -36px rgba(0,0,0,.4)}
.rate{text-align:center}.rate b{display:block;font-size:17px}.rate small{color:var(--muted)}
.stars{display:flex;justify-content:center;gap:4px;margin:8px 0 4px}
.stars a{font-size:44px;line-height:1;color:var(--line);text-decoration:none;padding:2px;transition:transform .15s,color .15s}.stars a.on,.stars a:hover{color:var(--star)}.stars a:active{transform:scale(1.2)}
.grid{display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-top:18px}
.tile{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:6px;min-height:84px;padding:12px;border-radius:18px;border:1.5px solid var(--line);background:var(--card);color:var(--tx);font:inherit;font-weight:700;font-size:15px;text-decoration:none;cursor:pointer;text-align:center}
.tile i{font-size:24px;color:var(--p)}.tile:hover{border-color:var(--p)}
.tile.wide{grid-column:1/-1}
.wifi{margin-top:12px;padding:14px;border-radius:16px;background:color-mix(in srgb,var(--p) 8%,transparent);border:1.5px solid color-mix(in srgb,var(--p) 25%,var(--line));text-align:center;font-size:15px}
.wifi code{display:inline-block;margin:2px 0;padding:3px 9px;border-radius:9px;background:var(--bg);font-weight:700}
.wifi button{margin-top:8px;border:0;background:var(--p);color:#fff;font:inherit;font-weight:700;padding:8px 14px;border-radius:12px;cursor:pointer}
.soc{display:flex;flex-wrap:wrap;justify-content:center;gap:12px;margin-top:20px}
.soc a{width:42px;height:42px;border-radius:50%;display:grid;place-items:center;border:1.5px solid var(--line);color:var(--tx);font-size:20px;text-decoration:none}.soc a:hover{border-color:var(--p);color:var(--p)}
.foot{margin-top:16px;text-align:center;font-size:12px;color:var(--muted)}.foot a{color:inherit;font-weight:600}
.back{display:inline-flex;align-items:center;gap:4px;margin-bottom:14px;color:var(--muted);font-weight:600;font-size:14px;text-decoration:none}
.cat{margin-top:18px}.cat h2{font-size:17px;padding-bottom:6px;border-bottom:2px solid var(--p);margin-bottom:4px}
.item{display:flex;justify-content:space-between;gap:12px;padding:11px 0;border-bottom:1px solid var(--line)}.item:last-child{border-bottom:0}
.item b{font-size:15px}.item p{color:var(--muted);font-size:13px}.price{font-weight:800;white-space:nowrap}
.tag{display:inline-block;margin:3px 4px 0 0;padding:1px 8px;border-radius:99px;font-size:11px;font-weight:700;background:color-mix(in srgb,var(--p) 12%,transparent);color:var(--p)}
.chips{display:flex;flex-wrap:wrap;gap:8px;margin-bottom:6px}.chips button{border:1.5px solid var(--line);background:var(--card);color:var(--tx);font:inherit;font-size:13px;font-weight:700;padding:6px 12px;border-radius:99px;cursor:pointer}.chips button.on{background:var(--p);border-color:var(--p);color:#fff}
`;
const color = (c) => (/^#[0-9a-f]{6}$/i.test(c) ? c : '#e11d48');
const head = (title, c, app) => `<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow"><meta name="theme-color" content="${esc(color(c))}"><title>${esc(title)}</title><link rel="icon" href="${esc(app?.favicon || '/brand/favicon.svg')}"><link rel="stylesheet" href="/vendor/remixicon/remixicon.css"><style>${CSS}</style>`;
const foot = (app) => `<p class="foot">Powered by <a href="/" target="_blank" rel="noopener">${esc(app?.app_name || 'NFC Profile')}</a></p>`;
const mark = (p) => (p.logo ? `<div class="mark"><img src="${esc(p.logo)}" alt="${esc(p.name)}"></div>` : '<div class="mark none"><i class="ri-store-2-line"></i></div>');
const shell = (title, p, app, body, script, nonce) => `<!doctype html><html lang="en"><head>${head(title, p.color, app)}</head><body style="--p:${color(p.color)}"><div class="wrap">${body}${foot(app)}</div>${script ? `<script nonce="${nonce}">${script}</script>` : ''}</body></html>`;
const SOC = { instagram: 'ri-instagram-line', facebook: 'ri-facebook-circle-line', tiktok: 'ri-tiktok-line', youtube: 'ri-youtube-line', whatsapp: 'ri-whatsapp-line', x: 'ri-twitter-x-line', linkedin: 'ri-linkedin-box-line', website: 'ri-global-line' };

function hub({ data, app, nonce }) {
  const { profile: p, review, stamps, } = data;
  const stars = review ? `<div class="rate"><b>How was your experience?</b><small>Tap a star. It takes 10 seconds.</small><div class="stars" id="stars">${[1, 2, 3, 4, 5].map((n) => `<a href="/review/${esc(review)}?s=${n}" data-n="${n}" aria-label="${n} star${n > 1 ? 's' : ''}">★</a>`).join('')}</div></div>` : '';
  const tiles = [];
  for (const s of stamps) tiles.push(`<a class="tile${stamps.length === 1 ? '' : ''}" href="/stamps/${esc(s.slug)}"><i class="ri-stamp-line"></i>${stamps.length > 1 ? esc(s.name) : 'Stamp card'}</a>`);
  if (p.menu) tiles.push('<a class="tile" href="/hub/' + esc(p.slug) + '/menu"><i class="ri-restaurant-2-line"></i>Menu</a>');
  if (p.wifi) tiles.push('<button class="tile" type="button" id="wb"><i class="ri-wifi-line"></i>Wi-Fi</button>');
  const wifi = p.wifi ? `<div class="wifi" id="wp" hidden>Network<br><code>${esc(p.wifi.ssid)}</code>${p.wifi.password ? `<br>Password<br><code id="pw">${esc(p.wifi.password)}</code><br><button type="button" id="cp">Copy password</button>` : '<br>Open network, no password'}</div>` : '';
  const soc = Object.entries(p.social_links || {}).filter(([k, u]) => SOC[k] && /^https?:\/\//i.test(u));
  const body = `<div class="hero">${mark(p)}<h1>${esc(p.name)}</h1>${p.tagline ? `<p>${esc(p.tagline)}</p>` : ''}</div>
<div class="panel">${stars}${tiles.length ? `<div class="grid">${tiles.join('')}</div>` : ''}${wifi}${soc.length ? `<div class="soc">${soc.map(([k, u]) => `<a href="${esc(u)}" target="_blank" rel="noopener nofollow" aria-label="${esc(k)}"><i class="${SOC[k]}"></i></a>`).join('')}</div>` : ''}</div>`;
  const script = p.wifi ? `(function(){var b=document.getElementById('wb'),w=document.getElementById('wp'),c=document.getElementById('cp');b.addEventListener('click',function(){w.hidden=!w.hidden});if(c)c.addEventListener('click',function(){var t=document.getElementById('pw').textContent;(navigator.clipboard?navigator.clipboard.writeText(t):Promise.reject()).then(function(){c.textContent='Copied'}).catch(function(){c.textContent=t})})})();` : '';
  const hover = review ? `(function(){var s=document.getElementById('stars').children;[].forEach.call(s,function(a){a.addEventListener('mouseenter',function(){var n=+a.dataset.n;[].forEach.call(s,function(x){x.classList.toggle('on',+x.dataset.n<=n)})})});document.getElementById('stars').addEventListener('mouseleave',function(){[].forEach.call(s,function(x){x.classList.remove('on')})})})();` : '';
  return shell(p.name, p, app, body, script + hover, nonce);
}

function menu({ data, app, nonce }) {
  const p = data.profile; const cats = p.menu || [];
  const tags = [...new Set(cats.flatMap((c) => c.items.flatMap((i) => i.tags)))];
  const body = `<a class="back" href="/hub/${esc(p.slug)}"><i class="ri-arrow-left-line"></i>${esc(p.name)}</a>
<div class="hero" style="border-radius:26px 26px 0 0">${mark(p)}<h1>Menu</h1></div>
<div class="panel">${tags.length ? `<div class="chips" id="chips"><button type="button" class="on" data-t="">All</button>${tags.map((t) => `<button type="button" data-t="${esc(t)}">${esc(t)}</button>`).join('')}</div>` : ''}
${cats.map((c) => `<section class="cat"><h2>${esc(c.name)}</h2>${c.items.map((i) => `<div class="item" data-tags="${esc(i.tags.join(','))}"><div><b>${esc(i.name)}</b>${i.desc ? `<p>${esc(i.desc)}</p>` : ''}${i.tags.map((t) => `<span class="tag">${esc(t)}</span>`).join('')}</div>${i.price ? `<span class="price">${esc(i.price)}</span>` : ''}</div>`).join('')}</section>`).join('')}</div>`;
  const script = `(function(){var c=document.getElementById('chips');if(!c)return;c.addEventListener('click',function(e){var b=e.target.closest('button');if(!b)return;var t=b.dataset.t;[].forEach.call(c.children,function(x){x.classList.toggle('on',x===b)});[].forEach.call(document.querySelectorAll('.item'),function(i){i.hidden=!!t&&(i.dataset.tags||'').split(',').indexOf(t)<0});[].forEach.call(document.querySelectorAll('.cat'),function(s){s.hidden=!s.querySelector('.item:not([hidden])')})})})();`;
  return shell(`${p.name} · Menu`, p, app, body, script, nonce);
}

const unavailable = ({ app }) => `<!doctype html><html lang="en"><head>${head('Page not available', '#78716c', app)}</head><body style="--p:#78716c"><div class="wrap"><div class="hero" style="border-radius:26px 26px 0 0"><h1>This page is not available</h1><p>The business may have paused it.</p></div><div class="panel" style="text-align:center;color:var(--muted)">Check the link or QR code and try again.</div>${foot(app)}</div></body></html>`;
module.exports = { hub, menu, unavailable };
