import { useAuth } from '@/lib/auth';

/* Client mirror of server/src/services/permissions.js (the server is the real gate; this only hides menu items) */
export function can(user, key) {
  if (!user) return false;
  const list = user.permissions;
  if (list === null || list === undefined) return true;
  const [mod, action] = key.split('.');
  const A = ['view', 'add', 'edit', 'delete'];
  if (list.includes(`${mod}.manage`) || list.includes(key)) return true;
  if (action === 'view') return A.some((a) => list.includes(`${mod}.${a}`));
  if (action === 'manage') return A.every((a) => list.includes(`${mod}.${a}`));
  return false;
}

/* admin API path -> module (mirror of ADMIN_PATHS on the server): CrudPage uses it to show only the Add / Edit / Delete buttons a staff member may use */
const PATHS = [
  [/^\/users\/[^/]+\/organisation/, 'organisations'], [/^\/(users|admins)/, 'users'], [/^\/vcards/, 'vcards'], [/^\/templates/, 'templates'], [/^\/(short-links|links)/, 'shortlinks'],
  [/^\/custom-domains/, 'domains'], [/^\/whatsapp-stores/, 'stores'], [/^\/(nfc-cards|product-categories|products)/, 'products'],
  [/^\/(nfc-orders|orders|orders-meta|order-sources|sample-orders)/, 'orders'], [/^\/organisations/, 'organisations'], [/^\/(customers|guest-customers|contact-tags)/, 'customers'],
  [/^\/invoices/, 'invoices'], [/^\/(finance|expenses|partners|accounts|courier-settlements)/, 'finance'], [/^\/(inventory|vendors|purchases|stock)/, 'inventory'], [/^\/analytics/, 'analytics'],
  [/^\/plans/, 'plans'], [/^\/subscriptions/, 'subscriptions'], [/^\/cash-payments/, 'payments'], [/^\/transactions/, 'transactions'], [/^\/coupon-codes/, 'coupons'],
  [/^\/(affiliations|withdrawals)/, 'affiliations'], [/^\/(currencies|countries|states|cities|languages)/, 'masters'], [/^\/(send-email|sent-emails)/, 'email'], [/^\/announcements/, 'announcements'],
  [/^\/(features|about-us|front-testimonials|front-faqs|enquiries|email-subscribers|front-blogs)/, 'cms'], [/^\/(settings|email-templates|whatsapp-lines|translations)/, 'settings'], [/^\/(activity-logs|message-logs)/, 'logs'],
];
export const moduleOf = (path) => { const p = String(path || '').replace(/^\/admin/, ''); for (const [re, m] of PATHS) if (re.test(p)) return m; return null; };

/** what the signed-in person may do in a module (a module name or an admin API path): { add, edit, del } */
export function usePerm(modOrPath) {
  const { user } = useAuth();
  const mod = String(modOrPath || '').startsWith('/') ? moduleOf(modOrPath) : modOrPath;
  if (!mod) return { add: true, edit: true, del: true };
  return { add: can(user, `${mod}.add`), edit: can(user, `${mod}.edit`), del: can(user, `${mod}.delete`) };
}

/* for screens that are not built as one component per module: `allow('inventory', 'delete')` for whoever is signed in (PortalLayout keeps it current) */
let current = null;
export const setPermUser = (u) => { current = u; };
export const allow = (mod, action) => can(current, `${mod}.${action}`);
