/*
 * Role & permission model.
 *  Platform staff (admin panel): super_admin (everything), admin (everything except super-admin-only screens),
 *  manager and supervisor (only the permissions the super admin grants them).
 *  Companies (organisations): owner (everything in the company), manager and supervisor work on the company
 *  account with the permissions the owner grants them; members only have their own account.
 * Permission keys are `<module>.view`, `.add`, `.edit` and `.delete`; `<module>.manage` means all four (older roles keep it).
 * The dashboard is open to every staff member: each widget on it shows only what their permissions allow.
 */

const ADMIN_MODULES = {
  users: 'Users',
  organisations: 'Organisations (companies)',
  customers: 'Customers & contact tags',
  vcards: 'Profiles',
  templates: 'Profile templates',
  shortlinks: 'Short links & QR',
  domains: 'Custom domains',
  stores: 'WhatsApp stores',
  orders: 'Orders',
  products: 'NFC products & categories',
  invoices: 'Invoices',
  finance: 'Finance & expenses',
  inventory: 'Inventory & vendors',
  analytics: 'Profit analytics',
  plans: 'Plans',
  subscriptions: 'Subscriptions',
  payments: 'Cash payments',
  transactions: 'Transactions',
  coupons: 'Coupon codes',
  affiliations: 'Affiliations',
  masters: 'Currencies, locations & languages',
  email: 'Send e-mail',
  announcements: 'Announcements',
  cms: 'Front CMS',
  settings: 'Settings',
  logs: 'Activity & message logs',
};

const COMPANY_MODULES = {
  vcards: 'Profiles',
  leads: 'Enquiries, appointments & subscribers',
  stores: 'WhatsApp stores',
  shortlinks: 'Short links',
  orders: 'NFC orders',
  analytics: 'Analytics',
  billing: 'Plans, billing & affiliation',
  members: 'Team members (add, lock, block, reset passwords, announcements)',
};

const ACTIONS = ['view', 'add', 'edit', 'delete'];
const keysOf = (mods) => Object.keys(mods).flatMap((m) => [...ACTIONS, 'manage'].map((a) => `${m}.${a}`));

const DEFAULTS = {
  manager: ['users', 'organisations', 'customers', 'vcards', 'templates', 'shortlinks', 'domains', 'stores', 'orders', 'products', 'invoices', 'announcements'].flatMap((m) => [`${m}.view`, `${m}.manage`]).concat(['finance.view', 'inventory.view', 'analytics.view', 'plans.view', 'subscriptions.view', 'payments.view', 'transactions.view']),
  supervisor: ['customers.view', 'customers.manage', 'orders.view', 'orders.manage', 'products.view', 'products.manage', 'vcards.view', 'templates.view', 'shortlinks.view', 'inventory.view', 'users.view'],
  company_manager: ['vcards', 'leads', 'stores', 'shortlinks', 'orders', 'analytics', 'members'].flatMap((m) => [`${m}.view`, `${m}.manage`]),
  company_supervisor: ['vcards.view', 'leads.view', 'leads.manage', 'analytics.view', 'orders.view'],
};

/** Effective permission list of a user (null = unrestricted) */
function permissionsOf(user) {
  if (!user) return [];
  if (user.role === 'super_admin' || user.role === 'admin') return null;
  if (user.role === 'manager' || user.role === 'supervisor') return Array.isArray(user.permissions) ? user.permissions : DEFAULTS[user.role];
  if (user.company_role === 'manager' || user.company_role === 'supervisor') return Array.isArray(user.permissions) ? user.permissions : DEFAULTS[`company_${user.company_role}`];
  return null; // regular users / company owners: their own account, no restriction
}

function can(user, key) {
  const list = permissionsOf(user);
  if (list === null) return true;
  const [mod, action] = key.split('.');
  if (list.includes(`${mod}.manage`) || list.includes(key)) return true;
  if (action === 'view') return ACTIONS.some((a) => list.includes(`${mod}.${a}`)); // being able to add, edit or delete a thing includes seeing it
  if (action === 'manage') return ACTIONS.every((a) => list.includes(`${mod}.${a}`));
  return false;
}

/** Only keep known keys (for saving) */
const clean = (list, company) => {
  const allowed = new Set(keysOf(company ? COMPANY_MODULES : ADMIN_MODULES));
  return [...new Set((Array.isArray(list) ? list : []).map(String))].filter((k) => allowed.has(k));
};

/* admin API path prefix -> module */
const ADMIN_PATHS = [
  [/^\/users\/[^/]+\/organisation/, 'organisations'], [/^\/(users|admins)/, 'users'], [/^\/vcards/, 'vcards'], [/^\/templates/, 'templates'], [/^\/(short-links|links)/, 'shortlinks'],
  [/^\/custom-domains/, 'domains'], [/^\/whatsapp-stores/, 'stores'], [/^\/(nfc-cards|product-categories|products)/, 'products'], [/^\/(nfc-orders|orders|orders-meta|order-sources|sample-orders)/, 'orders'], [/^\/organisations/, 'organisations'], [/^\/(customers|guest-customers|contact-tags)/, 'customers'],
  [/^\/invoices/, 'invoices'], [/^\/(finance|expenses|partners|accounts|courier-settlements)/, 'finance'],
  [/^\/(inventory|vendors|purchases|stock)/, 'inventory'], [/^\/analytics/, 'analytics'],
  [/^\/plans/, 'plans'], [/^\/subscriptions/, 'subscriptions'], [/^\/cash-payments/, 'payments'], [/^\/transactions/, 'transactions'], [/^\/coupon-codes/, 'coupons'],
  [/^\/(affiliations|withdrawals)/, 'affiliations'], [/^\/(currencies|countries|states|cities|languages)/, 'masters'],
  [/^\/(send-email|sent-emails)/, 'email'], [/^\/announcements/, 'announcements'],
  [/^\/(features|about-us|front-testimonials|front-faqs|enquiries|email-subscribers|front-blogs)/, 'cms'],
  [/^\/(settings|email-templates|whatsapp-lines|translations)/, 'settings'], [/^\/coupon-uses/, 'coupons'], [/^\/(activity-logs|message-logs)/, 'logs'], [/^\/export\/(users)/, 'users'], [/^\/export\/(enquiries|subscribers)/, 'cms'],
];
const COMPANY_PATHS = [
  [/^\/(vcards|features)/, 'vcards'], [/^\/(enquiries|appointments|subscribers|product-orders)/, 'leads'], [/^\/(stores|store-orders)/, 'stores'],
  [/^\/(short-links|links)/, 'shortlinks'], [/^\/(nfc-cards|nfc-orders|orders)/, 'orders'], [/^\/invoices/, 'billing'], [/^\/dashboard/, 'vcards'], [/^\/export/, 'analytics'], [/^\/analytics/, 'analytics'],
  [/^\/(plans|subscribe|coupon|payment|transactions|affiliation|withdrawals)/, 'billing'], [/^\/organisation/, 'members'], [/^\/ai\//, 'vcards'],
  [/^\/announcements/, null],
];
const moduleFor = (table, path) => { for (const [re, m] of table) if (re.test(path)) return m; return undefined; };
const actionOf = (method) => (method === 'GET' || method === 'HEAD' ? 'view' : method === 'POST' ? 'add' : method === 'DELETE' ? 'delete' : 'edit');

module.exports = { ACTIONS, ADMIN_MODULES, COMPANY_MODULES, DEFAULTS, permissionsOf, can, clean, moduleFor, actionOf, ADMIN_PATHS, COMPANY_PATHS };
