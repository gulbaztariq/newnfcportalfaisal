/*
 * Signature designs, pack 12: three WI-FI pages ("Wi-Fi"). Opened when a guest scans the QR code or NFC tag at a cafe, hotel room or office:
 * the venue, a big scan-to-join code, the network name and password with a copy button and a join button (iPhone installs the network,
 * Android copies the password). Data: the card's Wi-Fi settings (extras.wifi). They have no save-contact button: they are not business cards.
 *
 *   wfglass  Glass Portal   dark page with glowing orbs, a frosted card and a white QR tile
 *   wfcafe   Guest Ticket   warm paper with a dashed tear-off edge: network and password as ticket fields
 *   wfneon   Signal Pulse   bold gradient with signal rings behind a big QR, network and password in pill rows
 */
function parts(k) {
  const { v, esc, url, alias, fullName } = k;
  const w = (v.extras && v.extras.wifi && typeof v.extras.wifi === 'object') ? v.extras.wifi : {};
  const on = !!(w.enabled && w.ssid);
  const open = w.security === 'nopass';
  const venue = esc(v.company || fullName);
  const logo = `<div class="wf-av">${k.avatar()}</div>`;
  const head = `<header class="wf-head">${logo}<p>${venue}</p></header><h1 class="wf-h">Join our Wi-Fi<span>${on ? 'Scan the code with your phone camera, or use the details below.' : 'The Wi-Fi details have not been added yet.'}</span></h1>`;
  const qr = on ? `<div class="wf-qr"><img src="/${alias}/wifi.svg" alt="Wi-Fi QR code" width="240" height="240"></div>` : '<div class="wf-qr wf-none"><i class="ri-wifi-off-line" aria-hidden="true"></i></div>';
  const row = (icon, label, val, attr) => `<div class="wf-row"><i class="${icon}" aria-hidden="true"></i><span><small>${label}</small><b${attr || ''}>${val}</b></span></div>`;
  const fields = on ? `<div class="wf-fields">${row('ri-wifi-line', 'Network', esc(w.ssid))}${open ? row('ri-lock-unlock-line', 'Password', 'Open network, no password') : `<div class="wf-row"><i class="ri-key-2-line" aria-hidden="true"></i><span><small>Password</small><b id="wfpass">${esc(w.password)}</b></span><button type="button" class="wf-copy" data-wfcopy="${esc(w.password)}" aria-label="Copy password"><i class="ri-file-copy-line" aria-hidden="true"></i>Copy</button></div>`}</div>` : '';
  const join = on ? `<a class="wf-join" id="wfjoin" href="/${alias}/wifi.mobileconfig" data-pass="${open ? '' : esc(w.password)}"><i class="ri-wifi-fill" aria-hidden="true"></i><span>Join network</span></a><p class="wf-help">iPhone: tap Join, then allow the profile in Settings. Android: scan the code, or copy the password above and pick the network.</p>` : '';
  const soc = k.socials && k.socials.length ? `<nav class="wf-soc" aria-label="Follow us">${k.socialLinks('wf-s', 6)}</nav>` : '';
  return { head, qr, fields, join, soc };
}
const SCRIPT = "(function(){var ios=/iPad|iPhone|iPod/.test(navigator.userAgent)||(navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1);var cp=function(t,ok){if(navigator.clipboard&&navigator.clipboard.writeText)navigator.clipboard.writeText(t).then(ok,ok);else{var a=document.createElement('textarea');a.value=t;a.style.position='fixed';a.style.opacity='0';document.body.appendChild(a);a.select();try{document.execCommand('copy')}catch(e){}a.remove();ok()}};$$('[data-wfcopy]').forEach(function(b){b.addEventListener('click',function(){cp(b.getAttribute('data-wfcopy'),function(){toast(WFDONE)})})});var j=$('#wfjoin');if(j&&!ios){j.addEventListener('click',function(e){var p=j.getAttribute('data-pass');e.preventDefault();if(p)cp(p,function(){toast(WFSTEPS)});else toast(WFSTEPS)})}})();";

const shell = (cls, inner) => `<div class="wf ${cls}">${inner}</div>`;
const designs = {
  wfglass: (k) => { const p = parts(k); return { main: shell('wf-gl', `<span class="wf-orb a" aria-hidden="true"></span><span class="wf-orb b" aria-hidden="true"></span><section class="wf-card">${p.head}${p.qr}${p.fields}${p.join}</section>${p.soc}`), script: SCRIPT }; },
  wfcafe: (k) => { const p = parts(k); return { main: shell('wf-cf', `<section class="wf-ticket"><div class="wf-top">${p.head}</div><div class="wf-tear" aria-hidden="true"></div><div class="wf-bot">${p.qr}${p.fields}${p.join}</div></section>${p.soc}`), script: SCRIPT }; },
  wfneon: (k) => { const p = parts(k); return { main: shell('wf-nn', `${p.head}<div class="wf-rings" aria-hidden="true"><i></i><i></i><i></i></div>${p.qr}${p.fields}${p.join}${p.soc}`), script: SCRIPT }; },
};

const scope = (layout, css) => css.replace(/&/g, `.l-${layout}`);
const COMMON = `
& .wf{max-width:480px;margin:0 auto;padding:30px 18px 40px;box-sizing:border-box;display:grid;gap:16px;overflow-wrap:anywhere;position:relative}
& .wf *{box-sizing:border-box}
& .wf a{text-decoration:none;color:inherit;-webkit-tap-highlight-color:transparent}
& .wf h1{margin:0}
& .wf-head{display:flex;align-items:center;justify-content:center;gap:12px}
& .wf-head p{margin:0;font-weight:700;font-size:17px}
& .wf-av{width:46px;height:46px;border-radius:50%;overflow:hidden;flex:none}
& .wf-av img,& .wf-av .avatar{width:100%;height:100%;object-fit:cover;border-radius:50%}
& .wf-h{font-size:clamp(26px,8vw,34px);line-height:1.1;text-align:center;font-weight:800;margin-top:6px}
& .wf-h span{display:block;font-size:14px;font-weight:500;line-height:1.4;margin-top:8px;opacity:.78}
& .wf-qr{justify-self:center;width:min(250px,72vw);aspect-ratio:1;background:#fff;border-radius:22px;padding:12px;display:grid;place-items:center}
& .wf-qr img{width:100%;height:100%;display:block;border-radius:10px}
& .wf-none{color:#64748b;font-size:56px}
& .wf-fields{display:grid;gap:10px}
& .wf-row{display:flex;align-items:center;gap:12px;padding:13px 14px;border-radius:16px;min-width:0}
& .wf-row>i{font-size:22px;flex:none}
& .wf-row span{display:grid;gap:2px;min-width:0;flex:1}
& .wf-row small{font-size:11px;letter-spacing:.12em;text-transform:uppercase;opacity:.7}
& .wf-row b{font-size:18px;font-weight:700}
& .wf-copy{flex:none;display:inline-flex;align-items:center;gap:6px;border:0;border-radius:99px;padding:9px 14px;font:inherit;font-size:13px;font-weight:700;cursor:pointer}
& .wf-join{display:flex;align-items:center;justify-content:center;gap:10px;min-height:58px;border-radius:18px;font-weight:800;font-size:17px}
& .wf-join i{font-size:22px}
& .wf-help{margin:0;text-align:center;font-size:12px;line-height:1.5;opacity:.7}
& .wf-soc{display:flex;justify-content:center;flex-wrap:wrap;gap:10px}
& .wf-s{width:42px;height:42px;border-radius:50%;display:grid;place-items:center;font-size:19px}`;
const GL = `& .wf-gl{padding-top:40px}
& .wf-gl:before{content:"";position:fixed;inset:0;z-index:-1;background:#0a0f1f}
& .wf-gl .wf-orb{position:absolute;border-radius:50%;filter:blur(60px);opacity:.75;z-index:0;pointer-events:none}
& .wf-gl .wf-orb.a{width:240px;height:240px;background:var(--p);top:-30px;left:-70px}
& .wf-gl .wf-orb.b{width:220px;height:220px;background:var(--s);bottom:60px;right:-70px}
& .wf-gl .wf-card{position:relative;z-index:1;display:grid;gap:16px;padding:24px 18px;border-radius:28px;background:rgba(255,255,255,.09);border:1px solid rgba(255,255,255,.22);backdrop-filter:blur(22px);-webkit-backdrop-filter:blur(22px);color:#f4f7ff;box-shadow:0 30px 60px rgba(0,0,0,.4)}
& .wf-gl .wf-row{background:rgba(255,255,255,.1);border:1px solid rgba(255,255,255,.16)}
& .wf-gl .wf-row>i{color:#7dd3fc}
& .wf-gl .wf-copy{background:#fff;color:#0a0f1f}
& .wf-gl .wf-join{background:linear-gradient(135deg,var(--p),var(--s));color:#fff;box-shadow:0 12px 30px rgba(0,0,0,.35)}
& .wf-gl .wf-soc{position:relative;z-index:1}
& .wf-gl .wf-s{background:rgba(255,255,255,.12);color:#f4f7ff}`;
const CF = `& .wf-cf:before{content:"";position:fixed;inset:0;z-index:-1;background:#f3e7d3}
& .wf-cf .wf-ticket{background:#fffaf0;color:#2b1d10;border-radius:24px;box-shadow:0 22px 44px rgba(90,60,20,.22);position:relative;overflow:hidden}
& .wf-cf .wf-top{padding:24px 18px 14px;display:grid;gap:8px}
& .wf-cf .wf-tear{height:0;border-top:3px dashed #d8c3a0;position:relative;margin:0 14px}
& .wf-cf .wf-tear:before,& .wf-cf .wf-tear:after{content:"";position:absolute;top:-17px;width:30px;height:30px;border-radius:50%;background:#f3e7d3}
& .wf-cf .wf-tear:before{left:-29px}& .wf-cf .wf-tear:after{right:-29px}
& .wf-cf .wf-bot{padding:22px 18px 22px;display:grid;gap:14px}
& .wf-cf .wf-qr{border:2px solid #2b1d10;border-radius:18px}
& .wf-cf .wf-h{text-transform:uppercase;letter-spacing:.04em}
& .wf-cf .wf-row{background:#f6ead3;border:1px dashed #c9ae82}
& .wf-cf .wf-row>i{color:var(--p)}
& .wf-cf .wf-copy{background:#2b1d10;color:#fffaf0}
& .wf-cf .wf-join{background:var(--p);color:#fff}
& .wf-cf .wf-s{background:#2b1d10;color:#fffaf0}`;
const NN = `& .wf-nn{padding-top:34px;color:#fff}
& .wf-nn:before{content:"";position:fixed;inset:0;z-index:-1;background:linear-gradient(160deg,var(--p),var(--s) 70%,#06111f)}
& .wf-nn .wf-rings{position:absolute;left:50%;top:150px;width:0;height:0;pointer-events:none;z-index:0}
& .wf-nn .wf-rings i{position:absolute;border-radius:50%;border:2px solid rgba(255,255,255,.28);width:var(--d);height:var(--d);left:calc(var(--d) / -2);top:calc(var(--d) / -2);animation:wf-ring 3.2s ease-out infinite;animation-delay:var(--w)}
& .wf-nn .wf-rings i:nth-child(1){--d:300px;--w:0s}& .wf-nn .wf-rings i:nth-child(2){--d:400px;--w:1s}& .wf-nn .wf-rings i:nth-child(3){--d:500px;--w:2s}
@keyframes wf-ring{0%{opacity:.9;transform:scale(.6)}100%{opacity:0;transform:scale(1.1)}}
& .wf-nn .wf-head,& .wf-nn .wf-h,& .wf-nn .wf-qr,& .wf-nn .wf-fields,& .wf-nn .wf-join,& .wf-nn .wf-help,& .wf-nn .wf-soc{position:relative;z-index:1}
& .wf-nn .wf-qr{box-shadow:0 0 0 8px rgba(255,255,255,.25),0 24px 50px rgba(0,0,0,.35)}
& .wf-nn .wf-row{border-radius:99px;background:rgba(6,17,31,.55);border:1px solid rgba(255,255,255,.25);padding:12px 18px}
& .wf-nn .wf-copy{background:#fff;color:#06111f}
& .wf-nn .wf-join{background:#06111f;color:#fff;border-radius:99px}
& .wf-nn .wf-s{background:rgba(6,17,31,.55);color:#fff}
@media (prefers-reduced-motion:reduce){& .wf-nn .wf-rings i{animation:none;opacity:.35}}`;
const CSS = [['wfglass', GL], ['wfcafe', CF], ['wfneon', NN]].map(([l, css]) => scope(l, COMMON + css)).join('\n');
module.exports = { designs, CSS };
