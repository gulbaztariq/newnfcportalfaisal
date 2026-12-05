export const fmtDate = (d) => (d ? new Date(d).toLocaleDateString(undefined, { day: '2-digit', month: 'short', year: 'numeric' }) : '-');
export const fmtDateTime = (d) => (d ? new Date(d).toLocaleString(undefined, { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '-');
/** the symbol used when an amount has no currency of its own: the shop currency from Settings */
let defaultIcon = 'Rs';
export const setDefaultCurrencyIcon = (icon) => { if (icon) defaultIcon = icon; };
/** one format for every amount: "Rs 1,500" (the rupee sign becomes Rs), "$1,500.50"; decimals only when the amount has them */
export const money = (amount, currency) => {
  let i = currency?.currency_icon || defaultIcon; if (i === '\u20a8') i = 'Rs';
  return `${i}${/[A-Za-z]$/.test(i) ? ' ' : ''}${Number(amount || 0).toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;
};
// a missing last name stored as '-' or '.' must not show as a dangling dash
const namePart = (v) => (/^[\s\-.–—]*$/.test(String(v || '')) ? '' : String(v).trim());
export const fullName = (u) => (u ? `${namePart(u.first_name)} ${namePart(u.last_name)}`.trim() || u.email?.split('@')[0] || '-' : '-');
export const initials = (u) => fullName(u).split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase();
export const avatarUrl = (u) => u?.avatar || null;
export const label = (s) => String(s || '').replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
/** 365 -> "1 year", 730 -> "2 years", 90 -> "3 months", 45 -> "45 days" */
export const formatDays = (d) => {
  const n = Number(d || 0);
  if (n > 0 && n % 365 === 0) return `${n / 365} year${n / 365 > 1 ? 's' : ''}`;
  if (n >= 28 && n % 30 === 0) return `${n / 30} month${n / 30 > 1 ? 's' : ''}`;
  return `${n} day${n === 1 ? '' : 's'}`;
};
