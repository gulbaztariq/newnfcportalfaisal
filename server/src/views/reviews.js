/* Public Google Review page: tap a star, then go on to Google. Plain server-rendered HTML with one inline script (CSP nonce). */
const { esc } = require('../utils/html');
const { lookOf, reviewStyle } = require('../services/looks');

const CSS = `
:root{--bg:#f6f4f1;--card:#fff;--tx:#1c1917;--muted:#78716c;--line:#e7e5e4;--ok:#16a34a;--bad:#dc2626;--star:#f59e0b}
@media(prefers-color-scheme:dark){:root{--bg:#141210;--card:#1f1c1a;--tx:#f5f5f4;--muted:#a8a29e;--line:#34302d}}
[hidden]{display:none!important}*{box-sizing:border-box;margin:0}
body{font-family:system-ui,-apple-system,'Segoe UI',Roboto,sans-serif;background:var(--bg);color:var(--tx);min-height:100vh;padding:18px 14px 30px;line-height:1.5;display:flex;justify-content:center}
.wrap{width:min(460px,100%)}
.hero{border-radius:26px 26px 0 0;padding:28px 22px 24px;color:#fff;background:var(--p);text-align:center;position:relative;overflow:hidden}
.hero:after{content:"";position:absolute;inset:auto -30% -60% -30%;height:120%;background:radial-gradient(closest-side,rgba(255,255,255,.2),transparent);pointer-events:none}
.hero .mark.logo{background:#fff;width:84px;height:84px;border-radius:22px;overflow:hidden;box-shadow:0 6px 18px rgba(0,0,0,.18)}.hero .mark.logo img{width:100%;height:100%;object-fit:contain;padding:6px}
.hero .mark{width:54px;height:54px;border-radius:18px;background:rgba(255,255,255,.2);display:grid;place-items:center;font-size:28px;margin:0 auto 12px;position:relative}
.hero h1{font-size:23px;letter-spacing:-.02em;line-height:1.25;position:relative}.hero p{opacity:.92;margin-top:6px;font-size:15px;position:relative}
.panel{background:var(--card);border:1px solid var(--line);border-top:0;border-radius:0 0 26px 26px;padding:24px 22px;box-shadow:0 30px 60px -36px rgba(0,0,0,.4)}
.hint{text-align:center;color:var(--muted);font-size:14px;margin-bottom:14px}
.stars{display:flex;justify-content:center;gap:6px}
.stars button{background:none;border:0;cursor:pointer;font-size:48px;line-height:1;color:var(--line);padding:2px;transition:transform .15s,color .15s}
.stars button.on{color:var(--star)}.stars button:active{transform:scale(1.2)}.stars button:focus-visible{outline:2px solid var(--p);border-radius:10px}
.label{text-align:center;height:24px;margin-top:10px;font-weight:700;color:var(--muted)}
.stack{display:grid;gap:12px}
.btn{display:flex;align-items:center;justify-content:center;gap:9px;width:100%;min-height:54px;padding:10px 14px;border-radius:16px;border:1.5px solid var(--line);background:var(--card);color:var(--tx);font:inherit;font-weight:700;font-size:16px;cursor:pointer;text-decoration:none;text-align:center}
.btn.pri{background:var(--p);border-color:var(--p);color:#fff}.btn:disabled{opacity:.55;cursor:wait}
.note{padding:16px;border-radius:18px;background:color-mix(in srgb,var(--p) 8%,transparent);border:1.5px solid color-mix(in srgb,var(--p) 25%,var(--line))}
.note h2{font-size:17px}.note p{color:var(--muted);font-size:14px;margin:2px 0 12px}
label{font-size:13px;font-weight:600;color:var(--muted);display:block;margin-bottom:4px}
input,textarea{width:100%;padding:13px;border-radius:14px;border:1.5px solid var(--line);background:var(--bg);color:var(--tx);font:inherit;font-size:16px}textarea{min-height:110px;resize:vertical}input:focus,textarea:focus{outline:0;border-color:var(--p)}
.thanks{text-align:center}.thanks .big{font-size:44px;line-height:1}.thanks h2{margin:8px 0 4px;font-size:21px}.thanks p{color:var(--muted);font-size:15px;margin-bottom:16px}
.msg{padding:12px 14px;border-radius:14px;font-size:14px;background:color-mix(in srgb,var(--bad) 14%,transparent);color:var(--bad)}
.hp{position:absolute;left:-9999px;opacity:0}.foot{margin-top:16px;text-align:center;font-size:12px;color:var(--muted)}.foot a{color:inherit;font-weight:600}
.skip{display:block;text-align:center;margin-top:4px;padding:8px;font-size:13px;font-weight:600;color:var(--muted);text-decoration:underline}.skip:hover{color:var(--tx)}
.fine{margin-top:14px;text-align:center;color:var(--muted);font-size:12px}
`;
const color = (c) => (/^#[0-9a-f]{6}$/i.test(c) ? c : '#f59e0b');
const head = (title, c, app) => `<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow"><meta name="theme-color" content="${esc(color(c))}"><title>${esc(title)}</title><link rel="icon" href="${esc(app?.favicon || '/brand/favicon.svg')}"><link rel="stylesheet" href="/vendor/remixicon/remixicon.css"><style>${CSS}</style>`;
const foot = (app) => `<p class="foot">Reviews by <a href="/" target="_blank" rel="noopener">${esc(app?.app_name || 'NFC Profile')}</a></p>`;

function page({ page: p, tag, app, nonce }) {
  const body = `<div class="hero"><div class="mark${p.logo ? ' logo' : ''}">${p.logo ? `<img src="${esc(p.logo)}" alt="${esc(p.name)}">` : '<i class="ri-star-smile-fill"></i>'}</div><h1>${esc(p.headline || `How was your experience with ${p.name}?`)}</h1><p>Tap a star to rate your visit. It takes a few seconds.</p></div>
<div class="panel">
<div id="s1"><p class="hint">Your rating</p>
<div class="stars" id="stars" role="radiogroup" aria-label="Rating">${[1, 2, 3, 4, 5].map((n) => `<button type="button" data-n="${n}" role="radio" aria-checked="false" aria-label="${n} star${n > 1 ? 's' : ''}"><i class="ri-star-fill"></i></button>`).join('')}</div>
<div class="label" id="lab"></div>
<input class="hp" id="hp" tabindex="-1" autocomplete="off" aria-hidden="true">
<div id="e1" class="msg" role="alert" hidden style="margin-top:12px"></div></div>

<div id="s2" class="stack" hidden>
<div class="note"><h2 style="margin-bottom:12px">Tell us what we can do better</h2>
<form id="f" class="stack" novalidate>
<div><label for="m">Your message</label><textarea id="m" maxlength="1500" placeholder="What went wrong? How can we put it right?"></textarea></div>
<div><label for="nm">Your name (optional)</label><input id="nm" maxlength="100" autocomplete="name"></div>
<div><label for="ct">Phone or e-mail, if you want a reply (optional)</label><input id="ct" maxlength="120" autocomplete="off"></div>
<button class="btn pri" id="send" type="submit">Post Review</button>
<div id="e2" class="msg" role="alert" hidden></div></form></div>
<a class="skip" id="skip" href="${esc(p.google_url)}" target="_blank" rel="noopener">No, skip to Google review</a></div>

<div id="s3" class="thanks" hidden><div class="big" id="emo">🙏</div><h2 id="t3">Thank you!</h2><p id="p3">${esc(p.thank_you || 'Your rating means a lot to us.')}</p>
<a class="btn pri" id="g" href="${esc(p.google_url)}" target="_blank" rel="noopener"><i class="ri-google-fill"></i>Share this on Google</a>
<p class="fine">Opens Google's review page. Your review is yours to write.</p></div>
</div>`;
  const script = `(function(){var slug=${JSON.stringify(p.slug)},tag=${JSON.stringify(tag || '')},priv=${p.private_enabled ? 'true' : 'false'},rid=0,stars=0,GOOGLE=${JSON.stringify(p.google_url)};
var L=['','Poor','Fair','Good','Very good','Excellent'];
function $(i){return document.getElementById(i)}
function post(u,b){return fetch('/review/'+slug+u,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(b)}).then(function(r){return r.json().then(function(j){return{ok:r.ok,j:j}})})}
function show(id){['s1','s2','s3'].forEach(function(x){$(x).hidden=x!==id})}
function paint(n){[].forEach.call($('stars').children,function(b){var on=+b.dataset.n<=n;b.classList.toggle('on',on);b.setAttribute('aria-checked',+b.dataset.n===n)});$('lab').textContent=L[n]||''}
[].forEach.call($('stars').children,function(b){b.addEventListener('mouseenter',function(){paint(+b.dataset.n)});b.addEventListener('click',function(){var n=+b.dataset.n;if(stars)return;stars=n;paint(n);
post('/rate',{stars:n,tag:tag,website:$('hp').value}).then(function(x){if(!x.ok){stars=0;$('e1').textContent=(x.j&&x.j.message)||'Something went wrong. Please try again.';$('e1').hidden=false;return}
rid=x.j.id;if(n>=4){done(n);go();setTimeout(function(){location.href=GOOGLE},350)}else if(priv)show('s2');else done(n)}).catch(function(){stars=0;$('e1').textContent='No connection. Please try again.';$('e1').hidden=false})})});
$('stars').addEventListener('mouseleave',function(){paint(stars)});
try{var qs=+new URLSearchParams(location.search).get('s');if(qs>=1&&qs<=5)$('stars').children[qs-1].click()}catch(e){}
function done(n,sent){$('emo').textContent=n>=4?'🎉':'🙏';$('t3').textContent=sent?'Thank you, we got your message':'Thank you!';show('s3')}
function go(){if(rid)try{navigator.sendBeacon?navigator.sendBeacon('/review/'+slug+'/go',new Blob([JSON.stringify({id:rid})],{type:'application/json'})):post('/go',{id:rid})}catch(e){}}
$('g').addEventListener('click',go);$('skip').addEventListener('click',go);
$('f').addEventListener('submit',function(e){e.preventDefault();var m=$('m').value.trim();var er=$('e2');er.hidden=true;if(!m){er.textContent='Please write a short message, or choose "No, skip to Google review".';er.hidden=false;return}
$('send').disabled=true;post('/feedback',{id:rid,message:m,name:$('nm').value,contact:$('ct').value}).then(function(x){if(!x.ok){er.textContent=(x.j&&x.j.message)||'Something went wrong. Please try again.';er.hidden=false;$('send').disabled=false;return}done(stars,true)}).catch(function(){er.textContent='No connection. Please try again.';er.hidden=false;$('send').disabled=false})})})();`;
  const lk = reviewStyle(lookOf(p.look));
  return `<!doctype html><html lang="en"><head>${head(p.name + ' · Review', p.color, app)}${lk.css ? `<style>${lk.css}</style>` : ''}</head><body style="--p:${color(p.color)}${lk.style}"><div class="wrap">${body}${foot(app)}</div><script nonce="${nonce}">${script}</script></body></html>`;
}

const unavailable = ({ app }) => `<!doctype html><html lang="en"><head>${head('Review page not available', '#78716c', app)}</head><body style="--p:#78716c"><div class="wrap"><div class="hero"><h1>This review page is not available</h1><p>The business may have paused it.</p></div><div class="panel" style="text-align:center;color:var(--muted)">Check the link or QR code and try again.</div>${foot(app)}</div></body></html>`;

module.exports = { page, unavailable };
