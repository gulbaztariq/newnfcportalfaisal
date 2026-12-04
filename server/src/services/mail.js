/*
 * E-mail: SMTP credentials come from Settings > Mail (falls back to MAIL_* env vars, then to console logging).
 * Every system e-mail uses an editable template (Settings > Email Templates) with {{placeholders}}.
 */
const nodemailer = require('nodemailer');
const { mail } = require('../config');
const settings = require('./settings');

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

let cached = { key: null, transport: null };
async function transport() {
  const s = await settings.all();
  const host = s.mail_host || mail.host;
  // no mail server saved in the admin settings: the server environment (MAIL_HOST, MAIL_PORT, MAIL_SECURE...) decides everything,
  // otherwise the built-in defaults (port 587 / tls) would override its port and SSL choice
  const env = !s.mail_host && !!mail.host;
  const port = Number(env ? mail.port : (s.mail_port || mail.port || 587));
  const secure = env ? !!mail.secure : (s.mail_encryption || (mail.secure ? 'ssl' : 'tls')) === 'ssl';
  const key = JSON.stringify([host, port, secure, s.mail_username, s.mail_password]);
  if (cached.key === key) return cached.transport;
  const t = host
    ? nodemailer.createTransport({
      host, port, secure,
      auth: (s.mail_username || mail.user) ? { user: s.mail_username || mail.user, pass: s.mail_password || mail.password } : undefined,
    })
    : nodemailer.createTransport({ jsonTransport: true });
  cached = { key, transport: t, live: !!host };
  return t;
}

async function layout(title, bodyHtml) {
  const s = await settings.all();
  return `<!doctype html><html><body style="margin:0;background:#f4f4fb;font-family:Inter,Arial,sans-serif">
  <table width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:32px 12px">
  <table width="600" cellpadding="0" cellspacing="0" style="background:#fff;border-radius:16px;overflow:hidden;max-width:100%">
  <tr><td style="background:linear-gradient(135deg,#6d5dfc,#b44cf5);color:#fff;padding:22px 28px;font-size:20px;font-weight:bold">${esc(s.app_name)}</td></tr>
  <tr><td style="padding:28px;color:#27273a;font-size:15px;line-height:1.6"><h2 style="margin-top:0;font-size:20px">${esc(title)}</h2>${bodyHtml}</td></tr>
  <tr><td style="padding:16px 28px;color:#9a9ab5;font-size:12px;border-top:1px solid #eee">&copy; ${new Date().getFullYear()} ${esc(s.app_name)}</td></tr>
  </table></td></tr></table></body></html>`;
}

/** html: trusted HTML (already sanitised / escaped by the caller) */
async function send({ to, subject, html, bcc, attachments }) {
  const s = await settings.all();
  const from = s.mail_from_address ? `${s.mail_from_name || s.app_name} <${s.mail_from_address}>` : mail.from;
  const t = await transport();
  const info = await t.sendMail({ from, to, bcc, subject, html: await layout(subject, html), attachments });
  if (!cached.live) console.log(`[mail:dev] to=${to || ''} bcc=${(bcc || []).length || ''} subject="${subject}"`);
  return info;
}

/** default templates - admins can override subject/body in Settings > Email Templates */
const TEMPLATES = {
  welcome: { subject: 'Welcome to {{app_name}}', body: '<p>Hello {{name}},</p><p>An account has been created for you.</p><p><b>E-mail:</b> {{email}}<br><b>Password:</b> {{password}}</p><p><a href="{{login_url}}">Sign in</a> and change your password.</p>' },
  invite: { subject: 'Your {{app_name}} account is ready', body: '<p>Hello {{name}},</p><p>{{inviter}} has created an account for you.</p><p><b>To sign in:</b> open <a href="{{login_url}}">{{login_url}}</a>, enter your e-mail <b>{{email}}</b> and we will send you a one-time code. There is no password to remember.</p><p>Prefer a password as well? You can <a href="{{invite_url}}">create one here</a> (the link works once and expires in {{days}} days).</p>' },
  login_alert: { subject: 'New sign-in to your {{app_name}} account', body: '<p>Hello {{name}},</p><p>Your account was just signed in to from a device or network we have not seen before.</p><p><b>When:</b> {{when}}<br><b>Device:</b> {{device}}<br><b>Network address:</b> {{ip}}</p><p>If this was you, nothing to do. If not, sign in and open <b>Profile &gt; Security</b> to review your authenticator app, and tell your administrator straight away.</p>' },
  security_notice: { subject: 'Security notice for your {{app_name}} account', body: '<p>Hello {{name}},</p><p>{{what}}</p><p>If you did not expect this, contact your administrator.</p>' },
  verify_email: { subject: 'Verify your e-mail address', body: '<p>Hello {{name}},</p><p>Please confirm your e-mail address to activate your account.</p><p><a href="{{verify_url}}" style="background:#6d5dfc;color:#fff;padding:10px 18px;border-radius:8px;text-decoration:none">Verify e-mail</a></p>' },
  reset_password: { subject: 'Reset your password', body: '<p>Click the button below to reset your password. The link expires in 60 minutes.</p><p><a href="{{reset_url}}" style="background:#6d5dfc;color:#fff;padding:10px 18px;border-radius:8px;text-decoration:none">Reset password</a></p>' },
  plan_expiring: { subject: 'Your {{plan}} plan expires in {{days}} day(s), on {{date}}', body: '<p>Hello {{name}},</p><p>Your <b>{{plan}}</b> plan expires on <b>{{date}}</b> (in {{days}} day(s)). Renew now to keep your profiles online.</p><p><a href="{{plans_url}}">Renew plan</a></p>' },
  payment_status: { subject: 'Payment {{status}}', body: '<p>Your payment of <b>{{amount}}</b> has been <b>{{status}}</b>.</p>' },
  nfc_status: { subject: 'Your order {{order}}: {{status}}', body: '<p>Your order <b>{{order}}</b> is now <b>{{status}}</b>.</p>{{details_html}}<p><a href="{{track_url}}" style="background:#6d5dfc;color:#fff;padding:10px 18px;border-radius:10px;text-decoration:none;display:inline-block">Follow your order</a></p>' },
  vcard_order_owner: { subject: 'New order {{order}}: {{item}}', body: '<p><b>{{customer}}</b> ({{contact}}) ordered <b>{{quantity}} x {{item}}</b> on {{vcard}}.</p><p><b>Total:</b> {{amount}}<br><b>Payment:</b> {{status}}<br><b>Address:</b> {{address}}</p><p>{{notes}}</p>' },
  vcard_order_customer: { subject: 'Your order {{order}} with {{vcard}}', body: '<p>Hello {{customer}},</p><p>Thank you for your order of <b>{{quantity}} x {{item}}</b>.</p><p><b>Order:</b> {{order}}<br><b>Total:</b> {{amount}}<br><b>Payment:</b> {{status}}</p><p>{{vcard}} will contact you shortly.</p>' },
  vcard_order_status: { subject: 'Order {{order}} is {{status}}', body: '<p>Hello {{customer}},</p><p>Your order <b>{{order}}</b> ({{item}}) with {{vcard}} is now <b>{{status}}</b>.</p>' },
  appointment_booked: { subject: 'New appointment on {{date}}', body: '<p><b>{{customer}}</b> booked an appointment on <b>{{date}}</b> at <b>{{time}}</b> via {{vcard}}.</p><p>{{notes}}</p>' },
  appointment_status: { subject: 'Your appointment is {{status}}', body: '<p>Hello {{customer}},</p><p>Your appointment on <b>{{date}}</b> at <b>{{time}}</b> with {{vcard}} is <b>{{status}}</b>.</p>' },
  enquiry_received: { subject: 'New enquiry from {{customer}}', body: '<p>You received a new enquiry on <b>{{vcard}}</b>.</p><p><b>{{customer}}</b> ({{contact}})</p><p>{{message}}</p>' },
  login_code: { subject: 'Your sign-in code: {{code}}', body: '<p>Hello {{name}},</p><p>Use this code to finish signing in. It expires in {{minutes}} minutes and works only once.</p><p style="font-size:30px;font-weight:bold;letter-spacing:8px">{{code}}</p><p>Never share this code with anyone. If you did not try to sign in, ignore this e-mail and change your password right away.</p>' },
  link_code: { subject: 'Your confirmation code: {{code}}', body: '<p>Hello,</p><p>Use this code to {{action}} <b>{{link}}</b>. It expires in {{minutes}} minutes and works only once. If you did not ask for it, ignore this message.</p><p style="font-size:30px;font-weight:700;letter-spacing:6px">{{code}}</p>' },
  stamp_code: { subject: 'Your {{program}} code: {{code}}', body: '<p>Hello {{name}},</p><p>Use this code to {{action}} at <b>{{program}}</b>. It expires in {{minutes}} minutes and works only once.</p><p style="font-size:30px;font-weight:700;letter-spacing:6px">{{code}}</p><p>Only tell it to the staff when you are at the counter. If you did not ask for it, ignore this e-mail.</p>' },
  order_placed: { subject: 'Order {{order}} received', body: '<p>Hello {{name}},</p><p>Thank you! We received your order <b>{{order}}</b> for <b>{{total}}</b> ({{payment}}).</p><p>Track it any time: <a href="{{track_url}}">{{track_url}}</a></p>' },
  invoice_sent: { subject: 'Invoice {{number}} from {{app_name}}', body: '<p>Hello {{name}},</p><p>Please find invoice <b>{{number}}</b> for <b>{{total}}</b>, due on <b>{{due}}</b>.</p><p><a href="{{invoice_url}}" style="background:#6d5dfc;color:#fff;padding:10px 18px;border-radius:8px;text-decoration:none">View invoice</a></p>' },
  announcement: { subject: '{{title}}', body: '<p>Hello {{name}},</p>{{body_html}}' },
  store_order: { subject: 'New order {{order}} on {{store}}', body: '<p>A new order <b>{{order}}</b> worth <b>{{total}}</b> was placed on <b>{{store}}</b> by {{customer}}.</p>' },
};

/** send a template; values are HTML-escaped (except keys ending in _url which are escaped as attributes) */
/** a card owner's own mail server (User > Settings > My e-mail) */
function userTransport(all) {
  return {
    t: nodemailer.createTransport({ host: all.smtp_host, port: Number(all.smtp_port || 587), secure: all.smtp_secure === 'ssl' || Number(all.smtp_port) === 465, auth: all.smtp_user ? { user: all.smtp_user, pass: all.smtp_password || '' } : undefined, connectionTimeout: 15000, greetingTimeout: 15000 }),
    from: `${all.smtp_from_name || all.smtp_from_email} <${all.smtp_from_email}>`,
  };
}
async function sendVia(ut, { to, subject, html }) { return ut.t.sendMail({ from: ut.from, to, subject, html: await layout(subject, html) }); }

/** opts.ownerId: e-mails to a card's customers go out through the owner's own mail server when they set one up (falls back to the system one) */
async function sendTemplate(key, to, values = {}, opts = {}) {
  const s = await settings.all();
  const t = TEMPLATES[key];
  const subject = s[`mail_tpl_${key}_subject`] || t.subject;
  const body = s[`mail_tpl_${key}_body`] || t.body;
  const vals = { app_name: s.app_name, ...values };
  const fill = (str, html) => str.replace(/\{\{\s*(\w+)\s*\}\}/g, (_, k) => (vals[k] === undefined ? '' : html && !k.endsWith('_html') ? esc(vals[k]) : String(vals[k])));
  if (opts.ownerId) {
    try {
      const all = await require('./usersettings').full(opts.ownerId);
      if (all.smtp_enable === '1' && all.smtp_host && all.smtp_from_email) return await sendVia(userTransport(all), { to, subject: fill(subject, false), html: fill(body, true) });
    } catch (e) { console.error('[mail] own server failed, using the system one:', e.message); }
  }
  return send({ to, subject: fill(subject, false), html: fill(body, true) });
}

/** true when a real SMTP server is configured (otherwise mail is only logged) */
async function isConfigured() { const s = await settings.all(); return !!(s.mail_host || mail.host); }

module.exports = { send, sendTemplate, esc, TEMPLATES, isConfigured, userTransport, sendVia };
