/*
 * Business modules: shop orders, short links, invoices, finance, inventory, vendors, messaging, announcements, audit log.
 * Defined in their own file to keep models/index.js readable; registered from models/index.js.
 */
const { DataTypes: T } = require('sequelize');

module.exports = function defineBusiness(sequelize, json, M) {
  const { User, Vcard, NfcCard, NfcOrder, WhatsappStore, Transaction, Plan } = M;
  const money = () => ({ type: T.DECIMAL(14, 2), defaultValue: 0 });

  /* ------------------------------------------------ order line items (shop + portal) */
  const NfcOrderItem = sequelize.define('nfc_order_item', {
    name: { type: T.STRING(150), allowNull: false },
    variant: T.STRING(80),
    quantity: { type: T.INTEGER, defaultValue: 1 },
    unit_price: money(),
    customization: { type: T.BOOLEAN, defaultValue: false },
    customization_price: money(),
    total: money(),
    unit_cost: money(), // cost snapshot (materials + printing) used for profit analytics
  });
  NfcOrder.hasMany(NfcOrderItem, { as: 'items', foreignKey: 'nfc_order_id', onDelete: 'CASCADE' }); NfcOrderItem.belongsTo(NfcOrder, { foreignKey: 'nfc_order_id' });
  NfcOrderItem.belongsTo(NfcCard, { as: 'product', foreignKey: 'nfc_card_id' });
  // every change of a product's (or variation's) stock, with the balance after it
  // product categories: the dropdown on the product form
  const ProductCategory = sequelize.define('product_category', {
    name: { type: T.STRING(60), allowNull: false, unique: true },
    sort: { type: T.INTEGER, defaultValue: 0 },
    status: { type: T.BOOLEAN, defaultValue: true },
  });
  const ProductStockLog = sequelize.define('product_stock_log', {
    variant: T.STRING(80), change: { type: T.INTEGER, allowNull: false }, balance: { type: T.INTEGER, allowNull: false },
    reason: { type: T.STRING(20), allowNull: false }, // order | cancel | adjust | set
    note: T.STRING(300),
  });
  ProductStockLog.belongsTo(NfcCard, { foreignKey: 'nfc_card_id' }); NfcCard.hasMany(ProductStockLog, { as: 'stock_log', foreignKey: 'nfc_card_id', onDelete: 'CASCADE' });
  ProductStockLog.belongsTo(NfcOrder, { foreignKey: 'nfc_order_id' });
  ProductStockLog.belongsTo(User, { as: 'creator', foreignKey: 'created_by' });

  /* ------------------------------------------------ order sources (websites, marketplaces, social pages ...) */
  const OrderSource = sequelize.define('order_source', {
    name: { type: T.STRING(100), allowNull: false },
    url: T.STRING(255),
    status: { type: T.BOOLEAN, defaultValue: true },
    platform: T.STRING(20), // detected on the first sync: woocommerce | shopify
    last_synced_at: T.DATE,
    sync_message: T.STRING(255),
  });
  NfcOrder.belongsTo(OrderSource, { as: 'order_source', foreignKey: 'order_source_id', constraints: false });
  NfcCard.belongsTo(OrderSource, { as: 'order_source', foreignKey: 'order_source_id', constraints: false });

  /* ------------------------------------------------ guest customers (orders without an account, mostly non-plan products) */
  const GuestCustomer = sequelize.define('guest_customer', {
    name: { type: T.STRING(120), allowNull: false },
    phone: T.STRING(30),
    phone_key: T.STRING(15), // last 10 digits, to recognise returning guests
    email: T.STRING(191),
    company_name: T.STRING(150),
    address: T.TEXT,
    city: T.STRING(120),
    notes: T.TEXT,
  });
  NfcOrder.belongsTo(GuestCustomer, { as: 'guest', foreignKey: 'guest_customer_id', constraints: false });
  GuestCustomer.hasMany(NfcOrder, { as: 'orders', foreignKey: 'guest_customer_id', constraints: false });
  NfcOrder.belongsTo(User, { as: 'organisation', foreignKey: 'organisation_id', constraints: false });

  /* ------------------------------------------------ organisation journey (timeline shown to the super admin) */
  /* recently deleted: snapshots of rows an admin deleted, restorable for 30 days (services/trash.js) */
  const TrashItem = sequelize.define('trash_item', {
    batch: { type: T.STRING(40), allowNull: false }, // everything one delete removed shares a batch
    entity: { type: T.STRING(60), allowNull: false }, // model name
    table_name: T.STRING(100),
    row_id: T.STRING(60),
    label: T.STRING(255),
    seq: { type: T.INTEGER, defaultValue: 0 },
    data: T.TEXT('long'), // the row as it was
    files: T.TEXT, // uploaded files kept until the entry is purged (on the first item of the batch)
    deleted_by: T.INTEGER,
    deleted_by_name: T.STRING(150),
  }, { updatedAt: false, indexes: [{ fields: ['batch'] }, { fields: ['created_at'] }] });

  const OrganisationEvent = sequelize.define('organisation_event', {
    owner_id: { type: T.INTEGER, allowNull: false }, // the organisation (owner user id)
    actor_id: T.INTEGER,
    actor_name: T.STRING(150), // kept even if the user is deleted later
    actor_kind: T.STRING(20), // staff | owner | manager | supervisor | member | system
    type: { type: T.STRING(40), allowNull: false },
    message: { type: T.STRING(500), allowNull: false },
    meta: json('meta', {}),
  }, { updatedAt: false, indexes: [{ fields: ['owner_id', 'created_at'] }] });

  /* ------------------------------------------------ dynamic short links / redirects */
  const ShortLink = sequelize.define('short_link', {
    code: { type: T.STRING(40), allowNull: false, unique: true },
    title: T.STRING(150),
    target_type: { type: T.STRING(20), defaultValue: 'url' }, // url | vcard | store | unassigned
    target_url: T.STRING(1000),
    clicks: { type: T.INTEGER, defaultValue: 0 },
    last_clicked_at: T.DATE,
    status: { type: T.BOOLEAN, defaultValue: true },
    batch: T.STRING(60), // bulk generated batch name (pre-printed tags)
    note: T.STRING(500),
    locked: { type: T.BOOLEAN, defaultValue: false }, // only admins can change the target
    // links generated by an admin (kind set): the person who opens it first attaches it to an e-mail ("claims" it).
    kind: T.STRING(12), // redirect | vcard | review, fixed by the admin when the link is generated
    plan_id: T.INTEGER, // each link has its own plan and its own expiry
    expires_at: T.DATE, // set when the link is claimed (plan length); null = never expires
    claimed_at: T.DATE,
    claimed_email: T.STRING(191),
    ordered_for: T.INTEGER, // the customer the admin generated it for (reference only; the owner is whoever claims it)
    template_id: T.INTEGER, // profile links: the template the card starts with
    redirect_url: T.STRING(1000), // a business-card link whose owner sent it somewhere else (e.g. google.com); empty = opens the card
    preset_url: T.STRING(1000), // redirect / review links: a destination the admin already knows
    details_pending: { type: T.BOOLEAN, defaultValue: false }, // moved with its data wiped: the new owner adds the card details first
    organisation_id: T.INTEGER, // owner id of the organisation a super admin gave this link to (its admin sees it in the links table)
  });
  ShortLink.belongsTo(Plan, { foreignKey: 'plan_id' });
  ShortLink.belongsTo(User, { foreignKey: 'user_id' }); User.hasMany(ShortLink, { foreignKey: 'user_id' });
  ShortLink.belongsTo(Vcard, { foreignKey: 'vcard_id' }); Vcard.hasMany(ShortLink, { foreignKey: 'vcard_id' });
  ShortLink.belongsTo(WhatsappStore, { foreignKey: 'store_id' });
  ShortLink.belongsTo(NfcOrder, { foreignKey: 'nfc_order_id' });
  // a link that pointed at a profile which no longer exists becomes "unassigned" (it stops redirecting, but a printed QR can be re-used)
  const orphan = () => ShortLink.update({ target_type: 'unassigned' }, { where: { target_type: 'vcard', vcard_id: null } }).catch(() => {});
  // profiles are deactivated, not removed, so the database no longer clears the link's profile by itself
  Vcard.addHook('afterDestroy', async (row, options) => { if (!options.force) await ShortLink.update({ vcard_id: null }, { where: { vcard_id: row.id }, transaction: options.transaction, hooks: false }); await orphan(); });
  Vcard.addHook('afterBulkDestroy', orphan);
  /* one-time e-mail codes for claiming, resetting and moving a link */
  const LinkOtp = sequelize.define('link_otp', {
    email: { type: T.STRING(191), allowNull: false },
    purpose: { type: T.STRING(12), allowNull: false }, // claim | reset | transfer
    code_hash: { type: T.STRING(64), allowNull: false },
    expires_at: { type: T.DATE, allowNull: false },
    attempts: { type: T.INTEGER, defaultValue: 0 },
    used_at: T.DATE,
    payload: json('payload', {}),
  }, { updatedAt: false, indexes: [{ fields: ['link_id', 'purpose'] }] });
  LinkOtp.belongsTo(ShortLink, { foreignKey: 'link_id', onDelete: 'CASCADE' }); ShortLink.hasMany(LinkOtp, { foreignKey: 'link_id', onDelete: 'CASCADE' });
  const ShortLinkClick = sequelize.define('short_link_click', {
    device: T.STRING(20), browser: T.STRING(40), os: T.STRING(40), referrer: T.STRING(255), country: T.STRING(8), ip_hash: T.STRING(64),
  }, { updatedAt: false });
  ShortLink.hasMany(ShortLinkClick, { foreignKey: 'short_link_id', onDelete: 'CASCADE' }); ShortLinkClick.belongsTo(ShortLink, { foreignKey: 'short_link_id' });

  /* ------------------------------------------------ invoices */
  const Invoice = sequelize.define('invoice', {
    manual_items: { type: T.BOOLEAN, defaultValue: false }, // the lines were edited by hand: the invoice no longer follows its order's lines
    number: { type: T.STRING(40), allowNull: false, unique: true },
    token: { type: T.STRING(64), allowNull: false, unique: true }, // public share link
    type: { type: T.STRING(20), defaultValue: 'manual' }, // manual | order | subscription
    customer_name: { type: T.STRING(150), allowNull: false },
    customer_email: T.STRING(191),
    customer_phone: T.STRING(30),
    customer_address: T.TEXT,
    customer_company: T.STRING(150),
    items: json('items', []), // [{description, quantity, unit_price, total}]
    subtotal: money(), discount: money(), tax_name: T.STRING(60), tax_rate: { type: T.DECIMAL(6, 2), defaultValue: 0 }, tax_amount: money(),
    delivery_charges: money(), total: money(), paid_amount: money(),
    currency_code: { type: T.STRING(10), defaultValue: 'PKR' }, currency_icon: { type: T.STRING(10), defaultValue: 'Rs' },
    status: { type: T.STRING(20), defaultValue: 'draft' }, // draft | sent | partial | paid | overdue | cancelled
    issue_date: T.DATEONLY, due_date: T.DATEONLY,
    template: { type: T.STRING(30), defaultValue: 'modern' },
    notes: T.TEXT, terms: T.TEXT,
    sent_at: T.DATE,
  });
  Invoice.belongsTo(NfcOrder, { foreignKey: 'nfc_order_id' }); NfcOrder.hasOne(Invoice, { foreignKey: 'nfc_order_id' });
  Invoice.belongsTo(Transaction, { foreignKey: 'transaction_id' });
  Invoice.belongsTo(User, { foreignKey: 'user_id' });
  Invoice.belongsTo(User, { as: 'creator', foreignKey: 'created_by' });
  const InvoicePayment = sequelize.define('invoice_payment', {
    amount: { type: T.DECIMAL(14, 2), allowNull: false }, date: T.DATEONLY, method: T.STRING(40), reference: T.STRING(120), note: T.STRING(500),
  });
  Invoice.hasMany(InvoicePayment, { as: 'payments', foreignKey: 'invoice_id', onDelete: 'CASCADE' }); InvoicePayment.belongsTo(Invoice, { foreignKey: 'invoice_id' });

  /* ------------------------------------------------ finance */
  const FinanceAccount = sequelize.define('finance_account', {
    name: { type: T.STRING(120), allowNull: false }, type: { type: T.STRING(20), defaultValue: 'cash' }, // cash | bank | wallet
    opening_balance: money(), note: T.STRING(500), status: { type: T.BOOLEAN, defaultValue: true },
  });
  const Partner = sequelize.define('partner', {
    name: { type: T.STRING(120), allowNull: false }, email: T.STRING(191), phone: T.STRING(30),
    share_percent: { type: T.DECIMAL(6, 2), defaultValue: 0 }, note: T.STRING(500), status: { type: T.BOOLEAN, defaultValue: true },
  });
  Partner.belongsTo(User, { foreignKey: 'user_id' });
  const FinanceCategory = sequelize.define('finance_category', {
    name: { type: T.STRING(120), allowNull: false }, type: { type: T.STRING(10), defaultValue: 'expense' }, // expense | income
  });
  /** Manual income / expense entries (expenses with receipts, partner who paid, account) */
  const FinanceEntry = sequelize.define('finance_entry', {
    type: { type: T.STRING(10), allowNull: false, defaultValue: 'expense' }, // expense | income
    date: { type: T.DATEONLY, allowNull: false },
    title: { type: T.STRING(200), allowNull: false },
    category: T.STRING(120),
    amount: { type: T.DECIMAL(14, 2), allowNull: false },
    payment_method: T.STRING(40),
    reference: T.STRING(120),
    description: T.TEXT,
    attachment: T.STRING(255), // bill screenshot / receipt
    status: { type: T.STRING(20), defaultValue: 'paid' }, // paid | unpaid
  });
  FinanceEntry.belongsTo(FinanceAccount, { as: 'account', foreignKey: 'account_id' });
  FinanceEntry.belongsTo(Partner, { as: 'partner', foreignKey: 'partner_id' });
  FinanceEntry.belongsTo(User, { as: 'creator', foreignKey: 'created_by' });

  /* ------------------------------------------------ vendors, inventory, purchases */
  const Vendor = sequelize.define('vendor', {
    name: { type: T.STRING(150), allowNull: false },
    type: { type: T.STRING(20), defaultValue: 'printing' }, // printing | supplier | courier | other
    contact_person: T.STRING(120), phone: T.STRING(30), email: T.STRING(191), address: T.TEXT,
    rates: json('rates', []), // [{label, rate, unit}] e.g. PVC card printing 35 / pc
    opening_balance: money(), notes: T.TEXT, status: { type: T.BOOLEAN, defaultValue: true },
  });
  Vendor.hasMany(FinanceEntry, { foreignKey: 'vendor_id' }); FinanceEntry.belongsTo(Vendor, { foreignKey: 'vendor_id' });

  const InventoryItem = sequelize.define('inventory_item', {
    name: { type: T.STRING(150), allowNull: false },
    sku: { type: T.STRING(60), unique: true },
    category: { type: T.STRING(40), defaultValue: 'other' },
    unit: { type: T.STRING(20), defaultValue: 'pcs' },
    purchase_price: money(), // weighted average landed cost
    sale_price: money(),
    reorder_level: { type: T.INTEGER, defaultValue: 0 },
    description: T.TEXT,
    status: { type: T.BOOLEAN, defaultValue: true },
  });
  const ProductComponent = sequelize.define('product_component', { quantity: { type: T.DECIMAL(10, 3), defaultValue: 1 } });
  NfcCard.hasMany(ProductComponent, { as: 'components', foreignKey: 'nfc_card_id', onDelete: 'CASCADE' }); ProductComponent.belongsTo(NfcCard, { foreignKey: 'nfc_card_id' });
  ProductComponent.belongsTo(InventoryItem, { as: 'item', foreignKey: 'inventory_item_id' }); InventoryItem.hasMany(ProductComponent, { foreignKey: 'inventory_item_id' });

  const Purchase = sequelize.define('purchase', {
    supplier_name: T.STRING(150), invoice_no: T.STRING(80), date: { type: T.DATEONLY, allowNull: false },
    is_import: { type: T.BOOLEAN, defaultValue: false },
    origin_country: T.STRING(80), currency: { type: T.STRING(10), defaultValue: 'PKR' }, exchange_rate: { type: T.DECIMAL(14, 4), defaultValue: 1 },
    items: json('items', []), // [{inventory_item_id, name, quantity, unit_price (in purchase currency)}]
    shipping_cost: money(), customs_duty: money(), clearing_charges: money(), other_charges: money(),
    subtotal: money(), total: money(), // PKR, landed
    paid_amount: money(), attachment: T.STRING(255), note: T.TEXT,
  });
  Purchase.belongsTo(Vendor, { as: 'supplier', foreignKey: 'supplier_id' });
  Purchase.belongsTo(Vendor, { as: 'location', foreignKey: 'location_vendor_id' }); // where the stock is kept (null = main store)
  Purchase.belongsTo(FinanceAccount, { as: 'account', foreignKey: 'account_id' });
  Purchase.belongsTo(Partner, { as: 'partner', foreignKey: 'partner_id' });

  const StockMovement = sequelize.define('stock_movement', {
    type: { type: T.STRING(20), allowNull: false }, // purchase | transfer_in | transfer_out | sale | adjustment | return | damage | opening
    quantity: { type: T.DECIMAL(12, 3), allowNull: false }, // signed
    unit_cost: money(),
    date: { type: T.DATEONLY, allowNull: false },
    reference: T.STRING(120), note: T.STRING(500),
  });
  StockMovement.belongsTo(InventoryItem, { as: 'item', foreignKey: 'inventory_item_id' }); InventoryItem.hasMany(StockMovement, { as: 'movements', foreignKey: 'inventory_item_id', onDelete: 'CASCADE' });
  StockMovement.belongsTo(Vendor, { as: 'location', foreignKey: 'vendor_id' }); // null = main store / office
  StockMovement.belongsTo(Purchase, { foreignKey: 'purchase_id' }); Purchase.hasMany(StockMovement, { foreignKey: 'purchase_id', onDelete: 'CASCADE' });
  StockMovement.belongsTo(NfcOrder, { foreignKey: 'nfc_order_id' });
  StockMovement.belongsTo(User, { as: 'creator', foreignKey: 'created_by' });

  const VendorBill = sequelize.define('vendor_bill', {
    bill_no: T.STRING(80), date: { type: T.DATEONLY, allowNull: false }, due_date: T.DATEONLY,
    amount: { type: T.DECIMAL(14, 2), allowNull: false },
    category: { type: T.STRING(20), defaultValue: 'printing' }, // printing (already part of product cost) | other (operating expense)
    items: json('items', []), description: T.TEXT, attachment: T.STRING(255),
  });
  Vendor.hasMany(VendorBill, { as: 'bills', foreignKey: 'vendor_id', onDelete: 'CASCADE' }); VendorBill.belongsTo(Vendor, { foreignKey: 'vendor_id' });
  const VendorPayment = sequelize.define('vendor_payment', {
    amount: { type: T.DECIMAL(14, 2), allowNull: false }, date: { type: T.DATEONLY, allowNull: false },
    method: T.STRING(40), reference: T.STRING(120), attachment: T.STRING(255), note: T.STRING(500),
  });
  Vendor.hasMany(VendorPayment, { as: 'payments', foreignKey: 'vendor_id', onDelete: 'CASCADE' }); VendorPayment.belongsTo(Vendor, { foreignKey: 'vendor_id' });
  VendorPayment.belongsTo(VendorBill, { foreignKey: 'vendor_bill_id' });
  VendorPayment.belongsTo(FinanceAccount, { as: 'account', foreignKey: 'account_id' });
  VendorPayment.belongsTo(Partner, { as: 'partner', foreignKey: 'partner_id' });

  /* ------------------------------------------------ courier (Leopards) COD settlements */
  const CourierSettlement = sequelize.define('courier_settlement', {
    courier: { type: T.STRING(30), defaultValue: 'leopards' },
    date: { type: T.DATEONLY, allowNull: false }, reference: T.STRING(120),
    cod_amount: money(), charges: money(), net_amount: money(),
    tracking_numbers: json('tracking_numbers', []), note: T.STRING(500), attachment: T.STRING(255),
  });
  CourierSettlement.belongsTo(FinanceAccount, { as: 'account', foreignKey: 'account_id' });

  /* ------------------------------------------------ WhatsApp / SMS log */
  const MessageLog = sequelize.define('message_log', {
    channel: { type: T.STRING(20), allowNull: false }, // whatsapp | sms
    to: { type: T.STRING(40), allowNull: false },
    event: T.STRING(60), body: T.TEXT,
    status: { type: T.STRING(20), defaultValue: 'queued' }, // sent | failed | skipped
    error: T.STRING(500),
  });
  MessageLog.belongsTo(NfcOrder, { foreignKey: 'nfc_order_id' });

  /* ------------------------------------------------ announcements */
  const Announcement = sequelize.define('announcement', {
    title: { type: T.STRING(200), allowNull: false },
    body: T.TEXT('long'),
    type: { type: T.STRING(20), defaultValue: 'info' }, // info | success | warning | danger | promo
    audience: { type: T.STRING(20), defaultValue: 'all' }, // all | users | staff | plan | organisation
    organisation_id: T.INTEGER, // audience 'organisation': owner id of the organisation that posted it
    starts_at: T.DATE, ends_at: T.DATE,
    pinned: { type: T.BOOLEAN, defaultValue: false },
    send_email: { type: T.BOOLEAN, defaultValue: false },
    emailed_at: T.DATE,
    link_url: T.STRING(500), link_label: T.STRING(60),
    status: { type: T.BOOLEAN, defaultValue: true },
  });
  Announcement.belongsTo(Plan, { foreignKey: 'plan_id' });
  Announcement.belongsTo(User, { as: 'creator', foreignKey: 'created_by' });
  const AnnouncementRead = sequelize.define('announcement_read', {}, { updatedAt: false });
  Announcement.hasMany(AnnouncementRead, { as: 'reads', foreignKey: 'announcement_id', onDelete: 'CASCADE' }); AnnouncementRead.belongsTo(Announcement, { foreignKey: 'announcement_id' });
  AnnouncementRead.belongsTo(User, { foreignKey: 'user_id' });

  /* ------------------------------------------------ audit log */
  const ActivityLog = sequelize.define('activity_log', {
    action: { type: T.STRING(80), allowNull: false }, entity: T.STRING(60), entity_id: T.INTEGER,
    // who did it, as it was at that moment (kept even if the account is later demoted, renamed or deleted)
    actor_email: T.STRING(191), actor_role: T.STRING(30),
    ip: T.STRING(64), user_agent: T.STRING(255), meta: json('meta', {}),
  }, { updatedAt: false });
  ActivityLog.belongsTo(User, { foreignKey: 'user_id' });

  /* ------------------------------------------------ contact tags: QR / NFC tags that reach the owner without showing their number */
  const ContactTag = sequelize.define('contact_tag', {
    code: { type: T.STRING(12), allowNull: false, unique: true }, // public: /tag/{code}
    manage_token: { type: T.STRING(40), allowNull: false }, // secret of the owner's manage link
    label: T.STRING(80), // e.g. the vehicle number
    kind: { type: T.STRING(20), defaultValue: 'vehicle' }, // vehicle | bag | keys | pet | door | other
    public_note: T.STRING(300),
    owner_name: T.STRING(120),
    owner_phone: T.STRING(30), // PRIVATE: never rendered or returned by a public page
    owner_email: T.STRING(191),
    emergency_name: T.STRING(120),
    emergency_phone: T.STRING(30), // PRIVATE
    notify_whatsapp: { type: T.BOOLEAN, defaultValue: true },
    notify_sms: { type: T.BOOLEAN, defaultValue: false },
    notify_email: { type: T.BOOLEAN, defaultValue: true },
    status: { type: T.BOOLEAN, defaultValue: true },
    scans: { type: T.INTEGER, defaultValue: 0 },
    nfc_order_id: T.INTEGER,
    user_id: T.INTEGER,
  });
  const ContactTagMessage = sequelize.define('contact_tag_message', {
    to_role: { type: T.STRING(10), defaultValue: 'owner' }, // owner | emergency
    type: { type: T.STRING(10), defaultValue: 'message' }, // message | callback
    name: T.STRING(80), phone: T.STRING(30), text: T.STRING(600), ip: T.STRING(64),
    status: { type: T.STRING(10), defaultValue: 'new' }, // new | handled
    delivery: json('delivery', {}), // { whatsapp: 'sent', sms: 'skipped', email: 'failed' }
  });
  ContactTag.hasMany(ContactTagMessage, { as: 'messages', foreignKey: 'contact_tag_id', onDelete: 'CASCADE' });
  ContactTagMessage.belongsTo(ContactTag, { foreignKey: 'contact_tag_id' });
  ContactTag.belongsTo(NfcOrder, { as: 'order', foreignKey: 'nfc_order_id', constraints: false });

  /* ------------------------------------------------ stamp cards (loyalty for restaurants and shops) */
  const StampProgram = sequelize.define('stamp_program', {
    user_id: { type: T.INTEGER, allowNull: false, index: true }, // an account can run several campaigns (limited by its plan)
    name: { type: T.STRING(120), allowNull: false },
    slug: { type: T.STRING(60), allowNull: false, unique: true }, // public: /stamps/{slug}
    reward: { type: T.STRING(160), allowNull: false, defaultValue: 'A free reward' },
    stamps_required: { type: T.INTEGER, defaultValue: 8 },
    max_per_visit: { type: T.INTEGER, defaultValue: 1 }, // stamps staff can give in one go
    cooldown_minutes: { type: T.INTEGER, defaultValue: 30 }, // one stamp round per customer per this time (0 = no limit)
    color: { type: T.STRING(9), defaultValue: '#e11d48' },
    design: { type: T.STRING(12), defaultValue: 'classic' }, // ready-made look of the card: classic | cafe | grill | sweet | fresh
    logo: T.STRING(255),
    message: T.STRING(300), // short line shown on the card
    terms: T.STRING(500),
    pin_hash: T.STRING(100), // staff PIN, stored as a salted hash
    product: T.STRING(160), // what a purchase must include to earn a stamp, e.g. 'any coffee'
    reward_note: T.STRING(300), // describes the reward: what it includes, any limits
    expiry_note: T.STRING(300), // the owner's own expiry rule, shown to customers
    refund_note: T.STRING(300), // what happens to stamps when a purchase is refunded
    branches: T.TEXT, // JSON array of branch names
    social_links: json('social_links', {}), // { instagram: url, ... } shown on the customer's card (plan feature social_links)
    contact_phone: T.STRING(30), whatsapp: T.STRING(30), address: T.STRING(200), hours: T.STRING(200), offers: T.STRING(500), // shown to customers on their card
    stamp_image: T.STRING(255), reward_image: T.STRING(255), // the owner's own stamp and reward pictures (plan feature stamp_branding)
    latitude: T.DECIMAL(9, 6), longitude: T.DECIMAL(9, 6), // where the shop is, for the 'you are close' nudge on the card page
    theme: T.TEXT, // JSON: colours, font, corners, stamp shape and the order of the card's sections (plan feature stamp_branding)
    nearby_on: { type: T.BOOLEAN, defaultValue: false },
    nearby_meters: { type: T.INTEGER, defaultValue: 300 },
    birthday_bonus: { type: T.INTEGER, defaultValue: 0 }, // extra stamps on the customer's birthday visit (0 = off)
    notify_reward: { type: T.BOOLEAN, defaultValue: false }, // tell the customer when their reward is ready
    winback_days: { type: T.INTEGER, defaultValue: 0 }, // nudge customers who have not visited for this many days (0 = off)
    winback_text: T.STRING(300),
    id_mode: { type: T.STRING(8), defaultValue: 'phone' }, // how customers are identified: phone | cnic (CNIC + e-mail, every stamp confirmed by an e-mailed code)
    status: { type: T.BOOLEAN, defaultValue: true },
  });
  const StampCustomer = sequelize.define('stamp_customer', {
    program_id: { type: T.INTEGER, allowNull: false },
    phone: { type: T.STRING(20), allowNull: false }, // digits with country code
    name: T.STRING(100),
    token: { type: T.STRING(40), allowNull: false }, // secret of the customer's own card link
    stamps: { type: T.INTEGER, defaultValue: 0 }, // current, toward the next reward
    total_stamps: { type: T.INTEGER, defaultValue: 0 },
    rewards_earned: { type: T.INTEGER, defaultValue: 0 },
    rewards_redeemed: { type: T.INTEGER, defaultValue: 0 },
    last_stamp_at: T.DATE,
    cnic_hash: T.STRING(64), // keyed hash of the 13-digit CNIC: the number itself is never stored
    cnic_last4: T.STRING(4),
    email: T.STRING(190),
    birthday: T.STRING(5), // MM-DD, chosen by the customer
    birthday_year: T.INTEGER, // the year the birthday bonus was last given
    greeted_year: T.INTEGER, // the year the birthday greeting was last sent
    consent: { type: T.BOOLEAN, defaultValue: false }, // agreed to receive offers and greetings
    last_winback_at: T.DATE,
  }, { indexes: [{ unique: true, fields: ['program_id', 'phone'] }, { fields: ['token'] }, { fields: ['program_id', 'cnic_hash'] }] });
  /* one-time codes e-mailed to a customer: joining, adding a stamp, redeeming a reward */
  const StampOtp = sequelize.define('stamp_otp', {
    program_id: { type: T.INTEGER, allowNull: false },
    customer_id: T.INTEGER,
    purpose: { type: T.STRING(10), allowNull: false }, // join | stamp | redeem
    email: { type: T.STRING(190), allowNull: false },
    code_hash: { type: T.STRING(120), allowNull: false },
    attempts: { type: T.INTEGER, defaultValue: 0 },
    expires_at: { type: T.DATE, allowNull: false },
    used: { type: T.BOOLEAN, defaultValue: false },
    payload: T.TEXT, // join: the details to create the card with once the code is confirmed
  }, { indexes: [{ fields: ['program_id', 'email'] }] });
  const StampEvent = sequelize.define('stamp_event', {
    program_id: { type: T.INTEGER, allowNull: false },
    customer_id: { type: T.INTEGER, allowNull: false },
    type: { type: T.STRING(10), allowNull: false }, // stamp | redeem | adjust | join
    qty: { type: T.INTEGER, defaultValue: 0 },
    by: { type: T.STRING(10), defaultValue: 'staff' }, // staff | owner | system
    note: T.STRING(200),
    staff_name: T.STRING(80), // who issued it: a staff account name, or 'Counter' for the shared PIN
    branch: T.STRING(60),
    reversed: { type: T.BOOLEAN, defaultValue: false }, // a stamp or reward that was undone (a refund or a mistake)
    ref_id: T.INTEGER, // for a reversal: the event it undoes
  });
  /* anonymous feedback from the customer's card: the owner sees the rating and message, never who wrote it */
  const StampFeedback = sequelize.define('stamp_feedback', {
    program_id: { type: T.INTEGER, allowNull: false },
    rating: { type: T.INTEGER, allowNull: false },
    message: T.STRING(500),
  });
  /* named counter accounts: each has its own PIN, role and branch, so every stamp records who gave it */
  const StampStaff = sequelize.define('stamp_staff', {
    program_id: { type: T.INTEGER, allowNull: false },
    name: { type: T.STRING(80), allowNull: false },
    role: { type: T.STRING(10), defaultValue: 'sales' }, // sales: stamps and rewards | manager: also undoes stamps and rewards
    branch: T.STRING(60),
    pin_hash: { type: T.STRING(100), allowNull: false },
    active: { type: T.BOOLEAN, defaultValue: true },
  });
  /* a shop location of an owner: campaigns and staff are tied to it by its name (campaign.branches, staff.branch) */
  const StampBranch = sequelize.define('stamp_branch', {
    user_id: { type: T.INTEGER, allowNull: false },
    name: { type: T.STRING(60), allowNull: false },
    city: T.STRING(80),
    address: T.STRING(255),
    phone: T.STRING(30),
  }, { indexes: [{ fields: ['user_id'] }] });
  /* the shop page of a loyalty owner: one link / QR with rating, stamp cards, menu, Wi-Fi and social links */
  const LoyaltyProfile = sequelize.define('loyalty_profile', {
    user_id: { type: T.INTEGER, allowNull: false, unique: true },
    slug: { type: T.STRING(60), allowNull: false, unique: true }, // public: /hub/{slug}
    name: { type: T.STRING(120), allowNull: false },
    tagline: T.STRING(200),
    logo: T.STRING(255),
    color: { type: T.STRING(9), defaultValue: '#e11d48' },
    show_rating: { type: T.BOOLEAN, defaultValue: true },
    show_stamps: { type: T.BOOLEAN, defaultValue: true },
    show_menu: { type: T.BOOLEAN, defaultValue: true },
    show_wifi: { type: T.BOOLEAN, defaultValue: false },
    wifi_ssid: T.STRING(64),
    wifi_password: T.STRING(64),
    menu: json('menu', []), // [{ name, items: [{ name, price, desc, tags: [] }] }]
    social_links: json('social_links', {}),
    status: { type: T.BOOLEAN, defaultValue: true },
  });
  LoyaltyProfile.belongsTo(User, { foreignKey: 'user_id', onDelete: 'CASCADE' });
  /* Google Review pages: a rating page per account that sends every customer on to the owner's Google review form */
  const ReviewPage = sequelize.define('review_page', {
    user_id: { type: T.INTEGER, allowNull: false, unique: true }, // one review page per account
    name: { type: T.STRING(120), allowNull: false },
    logo: T.STRING(255), // the business logo shown on the review page instead of the star mark
    slug: { type: T.STRING(60), allowNull: false, unique: true }, // public: /review/{slug}
    google_url: { type: T.STRING(500), allowNull: false },
    headline: T.STRING(160),
    thank_you: T.STRING(300),
    color: { type: T.STRING(9), defaultValue: '#f59e0b' },
    look: T.STRING(30), // a premium restaurant look (services/looks.js); empty = the plain page in the chosen colour
    private_enabled: { type: T.BOOLEAN, defaultValue: true }, // low ratings may also leave a private note (Google is still offered to everyone)
    status: { type: T.BOOLEAN, defaultValue: true },
  });
  const ReviewRating = sequelize.define('review_rating', {
    page_id: { type: T.INTEGER, allowNull: false },
    stars: { type: T.INTEGER, allowNull: false },
    tag: T.STRING(40), // where the customer scanned: table-4, front-desk ...
    went_to_google: { type: T.BOOLEAN, defaultValue: false },
  }, { indexes: [{ fields: ['page_id', 'created_at'] }] });
  const ReviewFeedback = sequelize.define('review_feedback', {
    page_id: { type: T.INTEGER, allowNull: false },
    rating_id: T.INTEGER,
    stars: { type: T.INTEGER, defaultValue: 0 },
    message: { type: T.TEXT, allowNull: false },
    name: T.STRING(100),
    contact: T.STRING(120),
    status: { type: T.STRING(8), defaultValue: 'new' }, // new | done
  }, { indexes: [{ fields: ['page_id', 'status'] }] });
  ReviewPage.hasMany(ReviewRating, { as: 'ratings', foreignKey: 'page_id', onDelete: 'CASCADE' });
  ReviewPage.hasMany(ReviewFeedback, { as: 'feedback', foreignKey: 'page_id', onDelete: 'CASCADE' });
  ReviewPage.belongsTo(User, { foreignKey: 'user_id', onDelete: 'CASCADE' });
  StampProgram.hasMany(StampCustomer, { as: 'customers', foreignKey: 'program_id', onDelete: 'CASCADE' });
  StampCustomer.belongsTo(StampProgram, { as: 'program', foreignKey: 'program_id' });
  StampCustomer.hasMany(StampEvent, { as: 'events', foreignKey: 'customer_id', onDelete: 'CASCADE' });
  StampEvent.belongsTo(StampCustomer, { as: 'customer', foreignKey: 'customer_id' });
  StampProgram.belongsTo(User, { foreignKey: 'user_id', onDelete: 'CASCADE' });
  StampBranch.belongsTo(User, { foreignKey: 'user_id', onDelete: 'CASCADE' });

  return {
    StampProgram, StampCustomer, StampEvent, StampOtp, StampStaff, StampBranch, LoyaltyProfile, StampFeedback, ReviewPage, ReviewRating, ReviewFeedback,
    ContactTag, ContactTagMessage,
    NfcOrderItem, ProductStockLog, ProductCategory, ShortLink, ShortLinkClick, LinkOtp, Invoice, InvoicePayment, FinanceAccount, Partner, FinanceCategory, FinanceEntry,
    Vendor, InventoryItem, ProductComponent, Purchase, StockMovement, VendorBill, VendorPayment, CourierSettlement,
    GuestCustomer, OrganisationEvent, TrashItem,
    OrderSource,
    MessageLog, Announcement, AnnouncementRead, ActivityLog,
  };
};
