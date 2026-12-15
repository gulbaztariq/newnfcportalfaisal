import {
  LayoutDashboard, ShieldCheck, Users, LayoutTemplate, IdCard, Nfc, Package, Receipt, Banknote, ArrowLeftRight, TicketPercent,
  Network, Coins, Globe2, Languages, Mail, Newspaper, Settings, MessageSquareText, UserCircle, Wallet, Store, Link2, CalendarClock, MailCheck, MonitorPlay, Building2,
  ShoppingBag, FileText, TrendingUp, BookOpen, Boxes, Truck, Megaphone, History, QrCode, Landmark,
  UserRound, BarChart3, Zap, Tags, Stamp, Star, ArchiveRestore,
} from 'lucide-react';
import { MODULES } from '@/lib/modules';
import { can } from '@/lib/perms';

/** keep items the user may see; drop empty groups / child lists */
function filterMenu(groups, allowed) {
  return groups.map((g) => ({
    ...g,
    items: g.items.filter(Boolean).map((i) => (i.children ? { ...i, children: i.children.filter((c) => allowed(c.perm || i.perm)) } : i))
      .filter((i) => (i.children ? i.children.length : allowed(i.perm))),
  })).filter((g) => g.items.length);
}

/* Super admin menu: InfyVCards super admin documentation + business modules (orders, finance, inventory) */
export const adminMenu = (user) => filterMenu([
  { group: 'Overview', items: [{ label: 'Dashboard', icon: LayoutDashboard, to: '/admin/dashboard', perm: 'dashboard' }, { label: 'Card analytics', icon: BarChart3, to: '/admin/card-analytics', perm: 'dashboard' }, { label: 'Profit analytics', icon: TrendingUp, to: '/admin/analytics', perm: 'analytics' }] },
  {
    group: 'Sales', items: [
      { label: 'Orders', icon: ShoppingBag, to: '/admin/orders', perm: 'orders' },
      { label: 'Users', icon: Users, to: '/admin/users', perm: 'users' },
      MODULES.organisation && { label: 'Organisations', icon: Building2, to: '/admin/organisations', perm: 'users' },
      { label: 'Profiles', icon: IdCard, to: '/admin/profiles', perm: 'vcards' },
      { label: 'Products', icon: Nfc, to: '/admin/products', perm: 'products' },
      { label: 'Categories', icon: Tags, to: '/admin/product-categories', perm: 'products' },
      { label: 'Order sources', icon: Globe2, to: '/admin/order-sources', perm: 'orders' },
      { label: 'Invoices', icon: FileText, to: '/admin/invoices', perm: 'invoices' },
      MODULES.shortLinksMenu && { label: 'Short links & QR', icon: QrCode, to: '/admin/short-links', perm: 'shortlinks' },
    ],
  },
  {
    group: 'Finance', items: [
      { label: 'Ledger', icon: BookOpen, to: '/admin/finance/ledger', perm: 'finance' },
      { label: 'Expenses & income', icon: Receipt, to: '/admin/finance/expenses', perm: 'finance' },
      { label: 'COD settlements', icon: Truck, to: '/admin/finance/settlements', perm: 'finance' },
      { label: 'Accounts & partners', icon: Landmark, to: '/admin/finance/setup', perm: 'finance' },
    ],
  },
  {
    group: 'Inventory', items: [
      MODULES.inventory && { label: 'Stock', icon: Boxes, to: '/admin/inventory', perm: 'inventory' },
      MODULES.inventory && { label: 'Stock movements', icon: ArrowLeftRight, to: '/admin/inventory/movements', perm: 'inventory' },
      MODULES.inventory && { label: 'Purchases & imports', icon: Package, to: '/admin/purchases', perm: 'inventory' },
      MODULES.inventory && { label: 'Printing vendors', icon: Building2, to: '/admin/vendors', perm: 'inventory' },
    ],
  },
  {
    group: 'Management', items: [
      user?.role === 'super_admin' && { label: 'Staff & roles', icon: ShieldCheck, to: '/admin/admins', perm: 'super' },
      user?.role === 'super_admin' && { label: 'WhatsApp leads', icon: MessageSquareText, to: '/admin/whatsapp-leads', perm: 'super' },
      user?.role === 'super_admin' && { label: 'Recently deleted', icon: ArchiveRestore, to: '/admin/trash', perm: 'super' },
      { label: 'Profile Templates', icon: LayoutTemplate, to: '/admin/templates', perm: 'templates' },
      { label: 'Custom Domains', icon: Link2, to: '/admin/custom-domains', perm: 'domains' },
      { label: 'WhatsApp Stores', icon: Store, to: '/admin/whatsapp-stores', perm: 'stores' },
    ],
  },
  {
    group: 'Revenue', items: [
      { label: 'Plans', icon: Package, to: '/admin/plans', perm: 'plans' },
      { label: 'Subscriptions', icon: Receipt, to: '/admin/subscriptions', perm: 'subscriptions' },
      { label: 'Cash Payments', icon: Banknote, to: '/admin/cash-payments', perm: 'payments' },
      !user?.is_organisation && { label: 'Transactions', icon: ArrowLeftRight, to: '/admin/transactions', perm: 'transactions' },
      { label: 'Coupon Codes', icon: TicketPercent, to: '/admin/coupon-codes', perm: 'coupons' },
      { label: 'Affiliations', icon: Network, perm: 'affiliations', children: [{ label: 'Affiliation Users', to: '/admin/affiliations' }, { label: 'Withdrawals', to: '/admin/withdrawals' }] },
    ],
  },
  {
    group: 'Configuration', items: [
      { label: 'Announcements', icon: Megaphone, to: '/admin/announcements', perm: 'announcements' },
      { label: 'Send Email', icon: Mail, to: '/admin/send-email', perm: 'email' },
      { label: 'Currencies', icon: Coins, to: '/admin/currencies', perm: 'masters' },
      { label: 'Locations', icon: Globe2, perm: 'masters', children: [{ label: 'Countries', to: '/admin/countries' }, { label: 'States', to: '/admin/states' }, { label: 'Cities', to: '/admin/cities' }] },
      { label: 'Languages', icon: Languages, to: '/admin/languages', perm: 'masters' },
      { label: 'Translations', icon: Languages, to: '/admin/translations', perm: 'settings' },
      {
        label: 'Front CMS', icon: Newspaper, perm: 'cms', children: [
          { label: 'Front Settings', to: '/admin/cms/settings', perm: 'settings' }, { label: 'Email Subscribers', to: '/admin/cms/subscribers' },
          { label: 'About Us', to: '/admin/cms/about-us' }, { label: 'Features', to: '/admin/cms/features' },
          { label: 'Testimonials', to: '/admin/cms/testimonials' }, { label: 'FAQs', to: '/admin/cms/faqs' }, { label: 'Blog', to: '/admin/cms/blog' }, { label: 'Enquiries', to: '/admin/cms/enquiries' },
        ],
      },
      {
        label: 'Settings', icon: Settings, perm: 'settings', children: [
          { label: 'General', to: '/admin/settings/general' }, { label: 'Payment Gateways', to: '/admin/settings/payment' },
          { label: 'Shop & delivery', to: '/admin/settings/shop' }, { label: 'Courier (Leopards)', to: '/admin/settings/courier' },
          { label: 'WhatsApp & SMS', to: '/admin/settings/messaging' }, { label: 'Invoice settings', to: '/admin/settings/invoices' },
          { label: 'Terms & Privacy', to: '/admin/settings/terms' }, { label: 'SEO & Google', to: '/admin/settings/google' },
          { label: 'Mail & Templates', to: '/admin/settings/mail' }, { label: 'Security & Integrations', to: '/admin/settings/integrations' },
        ],
      },
      { label: 'Logs', icon: History, to: '/admin/logs', perm: 'logs' },
    ],
  },
], (perm) => (perm === 'super' ? user?.role === 'super_admin' : !perm || can(user, `${perm}.view`)));

export const userMenu = (user, features, loyaltyOnly) => hideByPlan(filterMenu([
  { group: 'Overview', items: [{ label: 'Dashboard', icon: LayoutDashboard, to: '/user/dashboard', perm: 'vcards' }, { label: 'Analytics', icon: BarChart3, to: '/user/analytics', perm: 'vcards' }, ...(MODULES.organisation && (user?.is_organisation || ['manager', 'supervisor'].includes(user?.company_role)) ? [{ label: 'Company analytics', icon: Building2, to: '/user/company-analytics', perm: 'analytics' }] : [])] },
  {
    group: 'My Cards', items: [
      { label: 'My links & cards', icon: Link2, to: '/user/links', perm: 'vcards' },
      { label: 'Profiles', icon: IdCard, to: '/user/profiles', perm: 'vcards' },
      { label: 'Dynamic links & QR', icon: QrCode, to: '/user/short-links', perm: 'shortlinks' },
      { label: 'Shop page', icon: Store, to: '/user/shop', perm: 'vcards' },
      { label: 'Stamp cards', icon: Stamp, to: '/user/stamps', perm: 'vcards' },
      { label: 'Google reviews', icon: Star, to: '/user/reviews', perm: 'vcards' },
      MODULES.nfcOrders && { label: 'NFC orders', icon: Nfc, to: '/user/nfc-orders', perm: 'orders' },
      { label: 'Virtual Background', icon: MonitorPlay, to: '/user/virtual-background', perm: 'vcards' },
    ],
  },
  {
    group: 'Leads', items: [
      { label: 'Leads', icon: MessageSquareText, to: '/user/enquiries', perm: 'leads' },
      { label: 'Appointments', icon: CalendarClock, to: '/user/appointments', perm: 'leads' },
      { label: 'Subscribers', icon: MailCheck, to: '/user/subscribers', perm: 'leads' },
    ],
  },
  {
    group: 'Commerce', items: [
      { label: 'WhatsApp Stores', icon: Store, to: '/user/stores', perm: 'stores' },
      { label: 'Product Orders', icon: Package, to: '/user/product-orders', perm: 'leads' },
      { label: 'Store Orders', icon: Receipt, to: '/user/store-orders', perm: 'stores' },
    ],
  },
  {
    group: 'Account', items: [
      { label: 'Plans & Billing', icon: Package, to: '/user/plans', perm: 'billing' },
      { label: 'Transactions', icon: Receipt, to: '/user/transactions', perm: 'billing' },
      { label: 'Invoices', icon: FileText, to: '/user/invoices', perm: 'billing' },
      !user?.is_organisation && { label: 'Affiliation', icon: Wallet, to: '/user/affiliation', perm: 'billing' },
      MODULES.organisation && { label: 'Organisation', icon: Building2, to: '/user/organisation', perm: 'members' },
      !['manager', 'supervisor'].includes(user?.company_role) && { label: 'Settings', icon: Settings, to: '/user/settings' },
      { label: 'Profile', icon: UserCircle, to: '/user/profile' },
    ],
  },
], (perm) => !perm || !['manager', 'supervisor'].includes(user?.company_role) || can(user, `${perm}.view`)), features, loyaltyOnly);

/** menu entries whose feature is not in the owner's plans are hidden (the server refuses them as well) */
const PLAN_FEATURE = { '/user/analytics': 'analytics', '/user/nfc-orders': 'nfc_cards', '/user/short-links': 'url_shortener', '/user/stamps': 'stamp_cards', '/user/shop': 'stamp_cards', '/user/reviews': 'google_reviews', '/user/virtual-background': 'virtual_background', '/user/stores': 'whatsapp_store', '/user/store-orders': 'whatsapp_store', '/user/product-orders': 'products', '/user/appointments': 'appointments', '/user/subscribers': 'newsletter', '/user/affiliation': 'affiliation' };
/** a restaurant on a loyalty plan alone has stamp cards, reviews and billing: no profiles or card tools */
const LOYALTY_HIDDEN = new Set(['/user/links', '/user/profiles', '/user/short-links', '/user/nfc-orders', '/user/signatures', '/user/virtual-background', '/user/analytics', '/user/enquiries', '/user/appointments', '/user/subscribers', '/user/webhooks', '/user/stores', '/user/product-orders', '/user/store-orders']);
function hideByPlan(groups, features, loyaltyOnly) {
  if (loyaltyOnly) groups = groups.map((g) => ({ ...g, items: g.items.filter((i) => !LOYALTY_HIDDEN.has(i.to)) })).filter((g) => g.items.length);
  if (features === false) return groups; // the plan could not be read: show everything, the server still refuses what is not included
  const f = features || {}; // still loading: plan-gated entries stay hidden so the menu never flashes items the plan lacks
  return groups.map((g) => ({ ...g, items: g.items.filter((i) => !PLAN_FEATURE[i.to] || f[PLAN_FEATURE[i.to]]) })).filter((g) => g.items.length);
}

/** flatten for the command palette */
export const flatten = (menu) => menu.flatMap((g) => g.items.flatMap((i) => (i.children ? i.children.map((c) => ({ ...c, icon: i.icon, group: i.label })) : [{ ...i, group: g.group }])));
