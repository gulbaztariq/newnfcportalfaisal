/* Admin: new order on ONE page (phone / WhatsApp / walk-in / other websites). Staff only - the website checkout is separate. */
import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { motion } from 'motion/react';
import { toast } from 'sonner';
import { ArrowLeft, ArrowRight, Check, Plus, Minus, Trash2, Copy, ShoppingBag, ShieldCheck, Link2, IdCard, Boxes, UserRound, Repeat } from 'lucide-react';
import api from '@/lib/api';
import { MadeLinks } from './LinkGenerator';
import SearchSelect from '@/components/SearchSelect';
import { cn } from '@/lib/cn';
import { Card, CardHeader, CardBody, Button, Field, Input, Textarea, Select, Segmented, Badge, Tip, Skeleton, run } from '@/components/ui';

/* order types: what the customer wants decides the pricing rules and whether anything ships */
const ORDER_TYPES = [
  { key: 'nfc_profile', title: 'NFC Business Card', text: 'Business card linked to a profile on our portal' },
  { key: 'social', title: 'Social / review card', text: 'Static link, dynamic link or all-in-one social profile' },
  { key: 'wholesale', title: 'Wholesale', text: 'Bulk quantities with quantity discounts' },
  { key: 'sample', title: 'Samples first', text: 'Paid samples, credited to the bulk order later' },
  { key: 'card_printing', title: 'Card + printing', text: 'NFC card with your print, no profile or plan' },
  { key: 'printing', title: 'Printing only', text: 'Printing service on cards the client already has' },
  { key: 'reprint', title: 'Card reprinting', text: 'Same design again on a new card: metal, wood, PVC and more' },
  { key: 'digital', title: 'Digital profile only', text: 'Profile and plan, nothing shipped' },
  { key: 'renewal', title: 'Renewal', text: 'Extend an existing customer\'s plan' },
  { key: 'upgrade', title: 'Upgrade plan', text: 'Move a customer to a higher plan, unused time credited' },
  { key: 'contact_tag', title: 'Car contact tag', text: 'Tag for a car: anyone can reach the owner, number hidden' },
  { key: 'airport_tag', title: 'Airport tag', text: 'Luggage tag: a finder can reach the owner, number hidden' },
];
const TAG_TYPES = ['contact_tag', 'airport_tag'];
const NO_SHIP = ['digital', 'renewal', 'upgrade'];
const PLAN_CHANGE = ['renewal', 'upgrade']; // an existing customer's plan changes: nothing is delivered
const SOCIAL_KIND = { social_static: 'static', social_dynamic: 'dynamic', social_profile: 'profile' };
const LINK_KINDS = [{ value: 'vcard', label: 'Business card (Profile)' }, { value: 'review', label: 'Review link' }, { value: 'redirect', label: 'Redirect link' }];
const afterDisc = (price, t, v) => Math.max(0, t === 'percent' ? price * (1 - Math.min(100, Number(v) || 0) / 100) : t === 'fixed' ? price - (Number(v) || 0) : price);
let lineId = 0;
const newLink = () => ({ on: false, users: [], bulk: { on: false, name: '', kind: 'vcard', plan_id: '', price: '', count: '' } });
const mkLine = (o = {}) => ({ key: ++lineId, product_id: '', variant: '', quantity: 1, unit_price: '', disc_type: 'fixed', disc_value: '', link: newLink(), ...o });
const newLine = () => mkLine();
const r2 = (n) => Math.round(Number(n || 0) * 100) / 100;
const money = (cur, v) => `${cur} ${Number(v || 0).toLocaleString('en-US', { maximumFractionDigits: 2 })}`;
const fetchList = (url) => (q) => api.get(url, { params: { q, search: q, per_page: 15 } }).then(({ data }) => data.data);
const PersonLine = ({ p, sub }) => <div className="min-w-0"><p className="truncate font-medium">{p.name}</p><p className="truncate text-xs text-muted-foreground">{sub}</p></div>;
/** which order type a product is sold as: its kind says so, everything else is a normal NFC product */
function deriveType(p) {
  const k = p?.product_kind;
  if (k === 'blank_card') return 'card_printing';
  if (['printing', 'reprint', 'digital', 'contact_tag', 'airport_tag'].includes(k)) return k;
  if (k && k.startsWith('social_')) return 'social';
  return 'nfc_profile';
}
/** pieces left of a product / variation (null = not tracked, unlimited) */
const leftOf = (p, variant) => {
  if (!p?.manage_stock) return null;
  if (p.variants?.length) return Number(p.variants.find((v) => v.name === variant)?.stock) || 0;
  return Number(p.stock_qty) || 0;
};
const sellable = (p) => (p.variants || []).filter((v) => v.enabled !== false);
const decimal = (v) => v.replace(/[^\d.]/g, '').replace(/(\..*)\./g, '$1');

/** price per piece shown before the server quotes it (type, tier, product discount) */
function estimate(meta, p, variant, qty, type) {
  const vr = (p.variants || []).find((v) => v.name === variant);
  const base = vr && vr.price !== undefined && vr.price !== null && vr.price !== '' ? Number(vr.price) : Number(p.price || 0) + Number(vr?.price_delta || 0); // a variation has its own price
  const delta = base - Number(p.price || 0);
  const disc = afterDisc(base, p.discount_type, p.discount_value);
  if (type === 'sample') return Number(p.sample_price) > 0 ? Number(p.sample_price) + delta : base * (1 + Number(meta.sample_markup_percent || 0) / 100);
  if (type === 'wholesale') {
    if (p.no_wholesale_tiers) return disc;
    const tier = (Array.isArray(p.wholesale_tiers) && p.wholesale_tiers.length ? p.wholesale_tiers : meta.wholesale_tiers || []).filter((t) => Number(t.min) <= Number(qty || 1)).at(-1);
    return disc * (1 - (tier?.percent || 0) / 100);
  }
  return disc;
}

export default function OrderWizard() {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [meta, setMeta] = useState(null);
  const [lines, setLines] = useState([newLine()]);
  // a digital profile alone: no product, only links (each with its plan); kept as one line of its own
  const [noProducts, setNoProducts] = useState(false);
  const [dline, setDline] = useState(() => mkLine({ link: { ...newLink(), on: true } }));
  const [form, setValues] = useState({
    type_override: '', order_source_id: '', name: '', phone: '', email: '', customer: null, guest: null,
    order_discount_type: 'fixed', order_discount_value: '', advance_on: false, advance_amount: '', advance_account_id: '', admin_note: '', sample_order: null, plan_credit: '',
    more: false,
  });
  const [errors, setErrors] = useState({});
  const [quote, setQuote] = useState(null);
  const [quoting, setQuoting] = useState(false);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);
  const [reorderOf, setReorderOf] = useState(null);
  const [subInfo, setSubInfo] = useState(undefined); // current plan of the customer being renewed
  const set = (k, v) => { setValues((f) => ({ ...f, [k]: v })); setErrors((e) => ({ ...e, [k]: undefined })); };
  useEffect(() => { api.get('/admin/orders-meta').then(({ data }) => setMeta(data)); }, []);
  useEffect(() => { setErrors((e) => (e.products ? { ...e, products: undefined } : e)); }, [lines]);

  const products = useMemo(() => Object.fromEntries((meta?.products || []).map((p) => [p.id, p])), [meta]);
  const valid = noProducts ? [] : lines.filter((l) => l.product_id);
  // the product decides the order type (its kind, set on the Products page); "More options" can override it
  const type = noProducts ? 'digital' : form.type_override || deriveType(products[valid[0]?.product_id]);
  const planChange = PLAN_CHANGE.includes(type);
  const noShip = NO_SHIP.includes(type);
  const tagType = TAG_TYPES.includes(type);
  const cur = meta?.currency;
  const sampleMax = meta?.sample_max_qty || 5;

  // the advance went into one of your payment methods; the first one is chosen until told otherwise
  useEffect(() => { if (meta?.accounts?.length) setValues((f) => (f.advance_account_id ? f : { ...f, advance_account_id: String(meta.accounts[0].id) })); }, [meta]);

  // every product added on the Products page is in the list; renewals and upgrades sell plans only (an upgrade only offers a dearer one)
  const renewFor = form.customer?.id;
  useEffect(() => {
    if (!planChange || !renewFor) { setSubInfo(undefined); return; }
    api.get(`/admin/customers/${renewFor}/subscription`).then(({ data }) => setSubInfo(data.data)).catch(() => setSubInfo(null));
  }, [planChange, renewFor]);
  const pool = useMemo(() => (meta?.products || []).filter((p) => !planChange || (p.plan_id && (type !== 'upgrade' || !subInfo || (p.plan_id !== subInfo.plan_id && Number(p.plan?.price) > Number(subInfo.plan_price))))), [meta, planChange, type, subInfo]);

  // the price per piece before any discount; the discounted price is what the client really pays per piece
  const actualOf = (l) => (l.unit_price !== '' ? Number(l.unit_price) : r2(estimate(meta, products[l.product_id], l.variant, Number(l.quantity) || 1, type)));
  // the discount is per piece: a flat amount or a percentage of the actual price
  const saleOf = (l) => { const dv = Number(l.disc_value) || 0; if (dv <= 0) return null; const a = actualOf(l); const sale = l.disc_type === 'percent' ? a * (1 - Math.min(100, dv) / 100) : a - dv; return Math.max(0, r2(sale)) < a ? Math.max(0, r2(sale)) : null; };
  const discountOf = (l) => (saleOf(l) === null ? 0 : (actualOf(l) - saleOf(l)) * (Number(l.quantity) || 1));
  // each product with its link switch on gets its own links, one per piece: every user has their own name, link type, plan and (optionally) plan price
  const linkLines = planChange ? [] : noProducts ? [dline] : valid.filter((l) => l.link?.on);
  // several links with the same plan: one name, one plan and a number; the links are named "Name 1", "Name 2"...
  const bulkOf = (l) => (l.link?.bulk?.on ? { name: '', kind: 'vcard', plan_id: '', price: '', count: '', ...l.link.bulk } : null);
  const bulkCount = (l) => Math.max(1, Math.min(500, Math.floor(Number(bulkOf(l)?.count)) || 1));
  const linkCountOf = (l) => (bulkOf(l) ? bulkCount(l) : Math.max(1, Number(l.quantity) || 1));
  const usersOf = (l) => {
    const bk = bulkOf(l);
    if (bk) return Array.from({ length: bulkCount(l) }, (_, i) => ({ name: bk.name.trim() ? (bulkCount(l) === 1 ? bk.name.trim() : `${bk.name.trim()} ${i + 1}`) : '', kind: bk.kind, plan_id: bk.plan_id, price: bk.price }));
    return Array.from({ length: linkCountOf(l) }, (_, i) => ({ name: '', kind: 'vcard', plan_id: '', price: '', ...(l.link.users?.[i] || {}) }));
  };
  const setBulk = (l, patch) => setLink(l, { bulk: { ...(l.link.bulk || {}), ...patch } });
  // the plans are priced apart from the cards: every link with a plan adds the plan price (or the price typed for it)
  const planSpecs = () => linkLines.flatMap((l) => usersOf(l).map((u) => ({ kind: u.kind, plan_id: u.kind === 'redirect' ? undefined : Number(u.plan_id) || undefined, price: u.kind === 'redirect' || u.price === '' ? undefined : u.price })));
  const payload = () => ({
    links: planSpecs(), order_discount_type: form.order_discount_type === 'percent' ? 'percent' : 'fixed', order_discount_value: form.order_discount_value === '' ? undefined : form.order_discount_value,
    items: valid.map((l) => ({ product_id: l.product_id, variant: l.variant, quantity: l.quantity, unit_price: saleOf(l) === null ? l.unit_price : actualOf(l), customization: false })),
    order_type: type, social_variant: type === 'social' ? SOCIAL_KIND[products[valid[0]?.product_id]?.product_kind] : undefined,
    sample_order_id: type === 'wholesale' ? form.sample_order?.id : undefined, plan_credit: type === 'upgrade' && form.plan_credit !== '' ? form.plan_credit : undefined,
    fulfilment: noShip ? 'digital' : 'delivery', is_cod: false, delivery_charges: '0', details_later: true,
    discount_type: 'fixed', discount_value: r2(valid.reduce((a, l) => a + discountOf(l), 0)),
  });
  // live price from the server (the same rules as the saved order)
  useEffect(() => {
    if ((!valid.length && !noProducts) || valid.some((l) => products[l.product_id]?.variants?.length && !l.variant)) { setQuote(null); return undefined; }
    setQuoting(true);
    const t = setTimeout(() => api.post('/admin/orders/quote', payload()).then(({ data }) => setQuote(data)).catch((e) => setQuote({ error: e.message })).finally(() => setQuoting(false)), 300);
    return () => clearTimeout(t);
  }, [JSON.stringify(payload()), products]); // eslint-disable-line

  // prefill: ?reorder=<order id>, ?bulk=<order id> / ?sample=<order id>, ?guest=<id>
  useEffect(() => {
    if (!meta) return;
    const fill = (patch) => setValues((f) => ({ ...f, ...patch }));
    const person = (o) => (o.guest_customer_id ? { guest: { id: o.guest_customer_id, name: o.guest?.name || o.name, phone: o.phone } } : o.user_id ? { customer: { id: o.user_id, name: `${o.user?.first_name || ''} ${o.user?.last_name || ''}`.trim() || o.name, email: o.user?.email } } : {});
    const base = (o) => ({ name: o.name, phone: o.phone || '', email: o.email || '', order_source_id: o.order_source_id ? String(o.order_source_id) : '', ...person(o) });
    if (params.get('reorder')) {
      api.get(`/admin/orders/${params.get('reorder')}`).then(({ data }) => {
        const o = data.data;
        fill({ ...base(o) });
        setLines(o.items?.some((it) => it.nfc_card_id) ? o.items.filter((it) => it.nfc_card_id).map((it) => mkLine({ product_id: it.nfc_card_id, variant: it.variant || '', quantity: it.quantity, unit_price: String(Number(it.unit_price)) })) : [newLine()]);
        setReorderOf(o.order_number);
      }).catch(() => toast.error('Could not load the order to reorder'));
    } else if (params.get('bulk') || params.get('sample')) {
      api.get(`/admin/orders/${params.get('bulk') || params.get('sample')}`).then(({ data }) => {
        const o = data.data; const minQty = meta.wholesale_tiers?.[0]?.min || 25;
        fill({ ...base(o), type_override: 'wholesale', sample_order: o.order_type === 'sample' ? { id: o.id, order_number: o.order_number, credit: (o.items || []).reduce((a, i) => a + Number(i.total), 0) } : null });
        setLines((o.items || []).filter((it) => it.nfc_card_id).map((it) => mkLine({ product_id: it.nfc_card_id, variant: it.variant || '', quantity: minQty })));
        setReorderOf(`bulk from ${o.order_number}`);
      }).catch(() => toast.error('Could not load the order'));
    } else if (params.get('guest')) {
      api.get(`/admin/guest-customers/${params.get('guest')}`).then(({ data }) => { const g = data.data; fill({ guest: g, name: g.name, phone: g.phone || '', email: g.email || '' }); });
    }
  }, [meta]); // eslint-disable-line

  const pickType = (key) => {
    const next = key || deriveType(products[valid[0]?.product_id]);
    if (PLAN_CHANGE.includes(next) !== planChange) setLines([newLine()]); // plans and physical products never share one order
    setValues((f) => ({ ...f, type_override: key, sample_order: next === 'wholesale' ? f.sample_order : null, customer: PLAN_CHANGE.includes(next) ? f.customer : null }));
  };
  const setLine = (key, patch) => (key === dline.key ? setDline((d) => ({ ...d, ...patch })) : setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l))));
  const pickProduct = (key, p) => setLine(key, { product_id: p ? p.id : '', variant: (sellable(p || {}).find((v) => !p.manage_stock || Number(v.stock) > 0) || sellable(p || {})[0])?.name ?? '', unit_price: '', quantity: type === 'sample' ? 1 : (type === 'wholesale' && p ? Number(meta.wholesale_tiers?.[0]?.min) || 1 : 1) });
  // the same product with a different option (e.g. a metal card in gold, then silver, then black), starting with one piece
  const addOption = (l) => {
    const p = products[l.product_id]; const used = new Set(lines.filter((x) => x.product_id === l.product_id).map((x) => x.variant));
    const next = sellable(p).find((v) => !used.has(v.name) && (!p.manage_stock || Number(v.stock) > 0)) || sellable(p).find((v) => !used.has(v.name));
    if (!next) { toast.error('Every option of this product is already on the order'); return; }
    setLines((ls) => { const at = ls.findIndex((x) => x.key === l.key); const nl = mkLine({ product_id: l.product_id, variant: next.name, quantity: 1, link: { on: l.link.on, users: [] } }); return [...ls.slice(0, at + 1), nl, ...ls.slice(at + 1)]; });
  };
  const setQty = (l, raw) => {
    const asked = parseInt(raw, 10) || 1; let n = Math.min(200, Math.max(1, asked)); let why = asked > 200 ? 'One order line takes 200 at most. Add another line for more.' : '';
    const left = leftOf(products[l.product_id], l.variant); if (left !== null && left > 0 && n > left) { n = left; why = `Only ${left} in stock.`; }
    if (type === 'sample' && n > sampleMax) { n = sampleMax; why = `Samples are limited to ${sampleMax} per line.`; }
    if (why) toast.message(`Quantity set to ${n}. ${why}`, { id: 'qty-clamp' });
    setLine(l.key, { quantity: n });
  };
  const srcName = (id) => meta.sources.find((x) => x.id === id)?.name;
  const searchProducts = (key) => (q) => {
    const t = q.trim().toLowerCase(); // the same product may be on several lines (a different option on each)
    return Promise.resolve(pool.filter((p) => (!t || `${p.name} ${p.sku || ''} ${p.category || ''} ${srcName(p.order_source_id) || ''}`.toLowerCase().includes(t))).slice(0, 500));
  };
  const setLink = (l, patch) => setLine(l.key, { link: { ...l.link, ...patch } });
  const setUser = (l, i, patch) => { const raw = Array.from({ length: linkCountOf(l) }, (_, j) => l.link.users?.[j] || {}); raw[i] = { ...raw[i], ...patch }; if (patch.kind === 'redirect') { raw[i].plan_id = ''; raw[i].price = ''; } setLink(l, { users: raw }); };
  const sameAsFirst = (l) => { const u = usersOf(l); setLink(l, { users: u.map((x, i) => (i ? { ...(l.link.users?.[i] || {}), kind: u[0].kind, plan_id: u[0].plan_id } : l.link.users?.[0] || {})) }); };
  const linkTotal = linkLines.reduce((a, l) => a + linkCountOf(l), 0);
  // names, link types and plans of the links of one line (a product's pieces, or the links of a digital-only order)
  const linkEditor = (l) => (
<div className="space-y-3">
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <p className="text-xs font-medium text-muted-foreground">Every user gets their own link: full name, link type and plan.</p>
                                  {linkCountOf(l) > 1 && !bulkOf(l) && <Button type="button" size="xs" variant="soft" onClick={() => sameAsFirst(l)}>Use user 1's type and plan for all</Button>}
                                </div>
                                <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-muted/40 p-3">
                                  <div><p className="text-sm font-medium">Many links with the same plan?</p><p className="text-xs text-muted-foreground">Type one name and a number. Links are named "Car sticker 1", "Car sticker 2"...</p></div>
                                  <Segmented id={`bk-${l.key}`} value={l.link.bulk?.on ? 'yes' : 'no'} onChange={(v) => setBulk(l, { on: v === 'yes', count: l.link.bulk?.count || String(Math.max(1, Number(l.quantity) || 1)) })} options={[{ value: 'no', label: 'No' }, { value: 'yes', label: 'Yes' }]} />
                                </div>
                                {bulkOf(l) && (() => {
                                  const bk = bulkOf(l); const pl = (meta.plans || []).find((x) => String(x.id) === String(bk.plan_id));
                                  return (
                                    <div className="grid gap-2 rounded-2xl border border-border p-3 sm:grid-cols-2 lg:grid-cols-5">
                                      <Field label="Name" required hint={bk.name.trim() ? `${bk.name.trim()} 1, ${bk.name.trim()} 2...` : undefined}><Input value={bk.name} autoComplete="off" onChange={(e) => setBulk(l, { name: e.target.value })} placeholder="e.g. Car sticker" /></Field>
                                      <Field label="Number of links" required><Input type="text" inputMode="numeric" autoComplete="off" value={bk.count} placeholder="1" onChange={(e) => setBulk(l, { count: e.target.value.replace(/\D/g, '').slice(0, 3) })} /></Field>
                                      <Field label="Link type"><Select value={bk.kind} onChange={(v) => setBulk(l, { kind: v, ...(v === 'redirect' ? { plan_id: '', price: '' } : {}) })} options={LINK_KINDS} /></Field>
                                      {bk.kind === 'redirect'
                                        ? <Field label="Plan" hint="A redirect link has no plan"><Input value="No plan" readOnly /></Field>
                                        : <Field label="Plan" required={bk.kind === 'vcard'}><Select value={bk.plan_id} onChange={(v) => setBulk(l, { plan_id: v, price: '' })} placeholder="Choose a plan" allowEmpty={bk.kind === 'review'} options={(meta.plans || []).map((x) => ({ value: x.id, label: x.name }))} /></Field>}
                                      {bk.kind !== 'redirect' && (bk.kind === 'vcard' || bk.plan_id) ? <Field label="Plan price (each)" hint="Empty = plan price"><Input type="text" inputMode="decimal" autoComplete="off" value={bk.price} placeholder={pl ? String(Number(pl.price)) : '0'} onChange={(e) => setBulk(l, { price: decimal(e.target.value) })} /></Field> : <span />}
                                    </div>
                                  );
                                })()}
                                {!bulkOf(l) && usersOf(l).map((u, k) => {
                                  const pl = (meta.plans || []).find((x) => String(x.id) === String(u.plan_id));
                                  return (
                                    <div key={k} className="grid gap-2 rounded-2xl border border-border p-3 sm:grid-cols-[1.2fr_1fr_1fr_7rem]">
                                      <Field label={u.kind === 'review' ? `Link ${k + 1} name` : `User ${k + 1} full name`} required><Input value={u.name} autoComplete="off" onChange={(e) => setUser(l, k, { name: e.target.value })} placeholder="Full name" /></Field>
                                      <Field label="Link type"><Select value={u.kind} onChange={(v) => setUser(l, k, { kind: v })} options={LINK_KINDS} /></Field>
                                      {u.kind === 'redirect'
                                        ? <Field label="Plan" hint="A redirect link has no plan"><Input value="No plan" readOnly /></Field>
                                        : <Field label="Plan" required={u.kind === 'vcard'} hint={u.kind === 'review' ? 'Optional' : undefined}><Select value={u.plan_id} onChange={(v) => setUser(l, k, { plan_id: v, price: '' })} placeholder={u.kind === 'review' ? 'No plan (optional)' : 'Choose a plan'} allowEmpty={u.kind === 'review'} options={(meta.plans || []).map((x) => ({ value: x.id, label: `${x.name} · ${money(cur, x.price)}` }))} /></Field>}
                                      {u.kind !== 'redirect' && (u.kind === 'vcard' || u.plan_id) ? <Field label="Plan price" hint="Empty = plan price"><Input type="text" inputMode="decimal" autoComplete="off" value={u.price} placeholder={pl ? String(Number(pl.price)) : '0'} onChange={(e) => setUser(l, k, { price: decimal(e.target.value) })} /></Field> : <span />}
                                    </div>
                                  );
                                })}
                              </div>
  );

  const validate = () => {
    const e = {};
    if (planChange) { if (!form.customer) e.customer = 'Search and choose the customer'; } else if (!form.name.trim()) e.name = 'Enter the name of the client';
    if (noProducts) { if (!linkTotal) e.products = 'Add at least one link'; } else if (!valid.length) e.products = 'Select a product, or choose "No products" for a digital profile only';
    else if (valid.some((l) => products[l.product_id]?.variants?.length && !l.variant)) e.products = 'Choose an option for every product';
    else if (valid.some((l) => (l.unit_price !== '' && Number(l.unit_price) < 0) || (l.disc_value !== '' && Number(l.disc_value) < 0))) e.products = 'Prices and discounts cannot be negative';
    else if (valid.some((l) => l.disc_type === 'percent' && Number(l.disc_value) > 100)) e.products = 'A percentage discount is between 0 and 100';
    else if (valid.some((l) => l.disc_type !== 'percent' && Number(l.disc_value) > actualOf(l))) e.products = 'The discount cannot be higher than the actual price';
    else if (type === 'sample' && valid.some((l) => Number(l.quantity) > sampleMax)) e.products = `Samples are limited to ${sampleMax} pieces per product`;
    if (form.order_discount_value !== '' && (Number(form.order_discount_value) < 0 || (form.order_discount_type === 'percent' && Number(form.order_discount_value) > 100))) e.order_discount_value = 'A percentage is between 0 and 100';
    if (form.email && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(form.email.trim())) e.email = 'Enter a valid e-mail address';
    if (form.phone && !/^\+?[\d\s().-]{7,20}$/.test(String(form.phone).trim())) e.phone = 'Phone number is not valid. Use digits only, like 03001234567';
    if (tagType && String(form.phone).replace(/\D/g, '').length < 7) e.phone = 'The tag owner\'s phone number is needed: messages are sent there';
    if (form.advance_on) {
      const a = Number(form.advance_amount);
      if (!(a > 0)) e.advance_amount = 'Enter the advance received';
      else if (quote && !quote.error && a > Number(quote.total)) e.advance_amount = 'The advance is more than the order total';
      if (meta.accounts?.length && !form.advance_account_id) e.advance_account_id = 'Choose how the advance was paid';
    }
    if (new Set(valid.map((l) => `${l.product_id}|${l.variant}`)).size < valid.length) e.products = 'Two lines have the same product and option. Raise the quantity of one line instead.';
    else if (linkLines.some((l) => usersOf(l).some((u) => !u.name.trim()))) e.products = 'Enter the name of every user or link that gets a link';
    else if (linkLines.some((l) => usersOf(l).some((u) => u.kind === 'vcard' && !u.plan_id))) e.products = 'Choose a plan for every link that needs one';
    return e;
  };
  const create = async () => {
    const e = validate(); setErrors(e);
    if (Object.keys(e).length) { toast.error(Object.values(e)[0]); return; }
    setBusy(true);
    try {
      const body = {
        ...payload(), name: planChange ? form.customer.name : form.name, phone: form.phone, email: form.email,
        order_source_id: form.order_source_id || undefined, admin_note: form.admin_note,
        customer_type: planChange ? 'existing' : 'guest', user_id: planChange ? form.customer.id : undefined, guest_customer_id: planChange ? undefined : form.guest?.id,
        advance_amount: form.advance_on ? form.advance_amount : undefined, advance_account_id: form.advance_on && form.advance_account_id ? form.advance_account_id : undefined,
      };
      const d = await run(api.post('/admin/orders', { ...body, links: linkLines.flatMap((l) => usersOf(l).map((u) => ({ kind: u.kind, plan_id: u.kind === 'redirect' ? undefined : Number(u.plan_id) || undefined, price: u.kind === 'redirect' || u.price === '' ? undefined : u.price, names: [u.name.trim()], title: u.name.trim() }))) }));
      setResult({ ...d, links: d.links });
    } catch (err) { setErrors(err.errors || {}); } finally { setBusy(false); }
  };
  const restart = () => { setResult(null); setLines([newLine()]); setNoProducts(false); setDline(mkLine({ link: { ...newLink(), on: true } })); setQuote(null); setReorderOf(null); setValues((f) => ({ ...f, customer: null, guest: null, name: '', phone: '', email: '', advance_on: false, advance_amount: '', order_discount_value: '', admin_note: '', sample_order: null })); };

  if (!meta) return <div className="grid gap-6 lg:grid-cols-[1fr_340px]"><Skeleton className="h-[520px] rounded-3xl" /><Skeleton className="h-80 rounded-3xl" /></div>;

  if (result) {
    const o = result.data;
    return (
      <motion.div initial={{ opacity: 0, scale: 0.97 }} animate={{ opacity: 1, scale: 1 }} className="mx-auto max-w-xl">
        <Card className="relative overflow-hidden p-8 text-center">
          <div className="absolute -top-24 left-1/2 size-72 -translate-x-1/2 rounded-full bg-success/20 blur-3xl" />
          <motion.span initial={{ scale: 0 }} animate={{ scale: 1 }} transition={{ type: 'spring', stiffness: 300, damping: 18 }} className="relative mx-auto grid size-16 place-items-center rounded-2xl bg-success text-white shadow-lift"><Check className="size-8" /></motion.span>
          <h2 className="relative mt-4 font-display text-2xl font-bold">Order {o.order_number} created</h2>
          {result.tags?.length > 0 && (
            <div className="relative mt-6 space-y-2 rounded-2xl border border-border bg-muted/40 p-4 text-left text-sm">
              <p className="flex items-center gap-2 font-semibold"><ShieldCheck className="size-4 text-primary" />{result.tags.length} {o.order_type === 'airport_tag' ? 'airport' : 'car contact'} tag{result.tags.length > 1 ? 's' : ''} created</p>
              {result.tags.slice(0, 5).map((t) => (
                <div key={t.id} className="flex items-center justify-between gap-2 rounded-xl bg-card px-3 py-2">
                  <span className="font-mono font-semibold">{t.code}</span>
                  <span className="flex gap-1"><Button size="sm" variant="ghost" onClick={() => { navigator.clipboard?.writeText(t.url); toast.success('Tag link copied'); }}><Copy />Tag link</Button><Button size="sm" variant="ghost" onClick={() => { navigator.clipboard?.writeText(t.manage_url); toast.success('Owner link copied'); }}><Copy />Owner link</Button></span>
                </div>
              ))}
              <p className="px-1 text-xs text-muted-foreground">{result.tags.length > 5 ? 'All tags are in ' : 'Find them again in '}<Link to="/admin/orders?view=tags" className="text-primary hover:underline">Contact tags</Link>. The owner link is private: send it only to the customer.</p>
            </div>
          )}
          {result.renewed && <p className="relative mt-1 font-medium text-success">Plan {o.order_type === 'upgrade' ? 'upgraded, valid until' : 'renewed until'} {new Date(result.renewed.ends_at).toLocaleDateString()}</p>}
          <p className="relative mt-1 text-muted-foreground">{planChange ? form.customer?.name : form.name} · {money(cur, o.amount)} · {o.fulfilment === 'digital' ? 'Digital, no shipping' : o.fulfilment === 'collection' ? 'No delivery' : 'Courier delivery'}</p>
          {result.links?.length > 0 && <div className="relative mt-6 space-y-2 rounded-2xl border border-border bg-muted/40 p-4 text-left text-sm"><p className="flex items-center gap-2 font-semibold"><Link2 className="size-4 text-primary" />{result.links.length} link{result.links.length === 1 ? '' : 's'} generated</p><MadeLinks made={result.links} plans={meta.plans || []} /></div>}
          <div className="relative mt-6 flex flex-wrap justify-center gap-2">
            {o.order_type === 'sample' && <Button variant="outline" onClick={() => navigate(`/admin/orders/new?sample=${o.id}`)}><Boxes />Bulk order from this sample</Button>}
            {result.guest && <Button variant="outline" onClick={() => navigate(`/admin/guest-customers/${result.guest.id}`)}><UserRound />Guest journey</Button>}
            <Button variant="outline" onClick={restart}><Plus />New order</Button>
            <Button onClick={() => navigate(`/admin/orders/${o.id}`)}>Open order<ArrowRight /></Button>
          </div>
        </Card>
      </motion.div>
    );
  }

  const typeInfo = ORDER_TYPES.find((t) => t.key === type);
  const advance = Number(form.advance_amount) || 0;
  const total = quote && !quote.error ? Number(quote.total) : 0;
  return (
    <>
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <Tip content="All orders"><Link to="/admin/orders" className="grid size-9 place-items-center rounded-xl border border-border text-muted-foreground transition hover:border-primary hover:text-primary" aria-label="All orders"><ArrowLeft className="size-4" /></Link></Tip>
        <h1 className="font-display text-2xl font-bold">New order</h1>
        <span className="text-sm text-muted-foreground">Phone, WhatsApp, walk-in or other-website orders</span>
        {reorderOf && <Badge tone="primary"><Repeat className="size-3" />Reorder of {reorderOf}</Badge>}
      </div>
      <div className="grid items-start gap-5 lg:grid-cols-[1fr_330px]">
        <Card>
          <CardBody className="space-y-6">
            {planChange ? (
              <Field label="Client" required error={errors.customer} hint={subInfo === undefined ? 'The plan of this customer is renewed or upgraded' : subInfo === null ? 'This customer has no plan yet' : `${subInfo.plan}${subInfo.expired ? ' expired' : ' runs'} until ${new Date(subInfo.ends_at).toLocaleDateString()}`}>
                <SearchSelect value={form.customer} onChange={(u) => set('customer', u)} search={fetchList('/admin/customers/search')} invalid={!!errors.customer} placeholder="Search by name, e-mail or phone..." empty="No customer found"
                  renderItem={(u) => <PersonLine p={u} sub={[u.email, u.contact].filter(Boolean).join(' · ')} />} renderValue={(u) => <PersonLine p={u} sub={[u.email, u.contact].filter(Boolean).join(' · ')} />} />
              </Field>
            ) : (
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Name of client" required error={errors.name}><Input value={form.name} onChange={(e) => set('name', e.target.value)} placeholder="Client name" autoComplete="off" /></Field>
                <Field label="Client e-mail" error={errors.email} hint="Optional. With an e-mail the client gets a message at every step of the order, from placed to delivered."><Input type="email" value={form.email} onChange={(e) => set('email', e.target.value)} placeholder="client@example.com" autoComplete="off" /></Field>
              </div>
            )}

            {/* products: every product added on the Products page is in the list */}
            <div className="space-y-3">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div><p className="text-sm font-semibold">Product</p><p className="text-xs text-muted-foreground">{noProducts ? 'No product: the client gets a digital profile only. Add the links and their plans below.' : `Every product from your Products page is in this list. It also decides the order type: ${typeInfo?.title}.`}</p></div>
                {!planChange && !form.type_override && <Segmented id="noprod" value={noProducts ? 'none' : 'products'} onChange={(v) => setNoProducts(v === 'none')} options={[{ value: 'products', label: 'With products' }, { value: 'none', label: 'No products' }]} />}
              </div>
              {noProducts && (
                <div className="space-y-3 rounded-2xl border border-border p-3">
                  <div className="flex flex-wrap items-end justify-between gap-3">
                    <div><p className="text-sm font-semibold">Digital profile only</p><p className="text-xs text-muted-foreground">Nothing is shipped. Every link gets its own name, link type and plan; the plan prices make the order total.</p></div>
                    {!bulkOf(dline) && (
                      <Field label="Number of links">
                        <div className="flex items-center gap-1">
                          <Button type="button" size="icon" variant="outline" onClick={() => setLine(dline.key, { quantity: Math.max(1, (Number(dline.quantity) || 1) - 1) })} disabled={(Number(dline.quantity) || 1) <= 1} aria-label="Fewer links"><Minus /></Button>
                          <Input type="text" inputMode="numeric" autoComplete="off" className="w-16 text-center" value={dline.quantity} onChange={(e) => setLine(dline.key, { quantity: e.target.value.replace(/\D/g, '').slice(0, 3) })} />
                          <Button type="button" size="icon" variant="outline" onClick={() => setLine(dline.key, { quantity: Math.min(500, (Number(dline.quantity) || 1) + 1) })} aria-label="More links"><Plus /></Button>
                        </div>
                      </Field>
                    )}
                  </div>
                  {linkEditor(dline)}
                  {errors.products && <p className="text-sm text-danger">{errors.products}</p>}
                </div>
              )}
              {!noProducts && lines.map((l, i) => {
                const p = products[l.product_id];
                const qty = Number(l.quantity) || 1;
                const ql = p ? quote?.lines?.[valid.findIndex((x) => x.key === l.key)] : null;
                const unit = ql ? Number(ql.unit_price) : p ? estimate(meta, p, l.variant, qty, type) : 0;
                const where = (x) => [srcName(x.order_source_id) || 'Own products', x.category].filter(Boolean).join(' · ');
                return (
                  <div key={l.key} className="space-y-2 rounded-2xl border border-border p-3">
                    <div className="flex items-start gap-2">
                      <div className="min-w-0 flex-1">
                        <SearchSelect value={p || null} onChange={(x) => pickProduct(l.key, x)} search={searchProducts(l.key)} invalid={!!errors.products && !p}
                          placeholder={`Select a product (${pool.length} available)...`} empty="No product found"
                          renderItem={(x) => <div className="flex items-center justify-between gap-3"><div className="min-w-0"><p className="truncate font-medium">{x.name}</p><p className="truncate text-xs text-muted-foreground">{where(x)}</p></div><span className="shrink-0 text-right text-xs text-muted-foreground tabular-nums">{money(cur, x.price)}{x.manage_stock && !x.variants?.length && <span className={Number(x.stock_qty) > 0 ? 'block' : 'block text-danger'}>{Number(x.stock_qty) > 0 ? `${x.stock_qty} in stock` : 'Out of stock'}</span>}</span></div>}
                          renderValue={(x) => <div className="min-w-0"><p className="truncate font-medium">{x.name}</p><p className="truncate text-xs text-muted-foreground">{where(x)}</p></div>} />
                      </div>
                      {lines.length > 1 && <Button size="icon" variant="ghost" onClick={() => setLines((ls) => ls.filter((x) => x.key !== l.key))} aria-label="Remove product"><Trash2 /></Button>}
                    </div>
                    {p && (
                      <>
                        <div className="grid gap-3 sm:grid-cols-3">
                          {p.variants?.length > 0 && <Field label="Option" className="sm:col-span-3"><div className="flex items-center gap-3">{p.variants.find((x) => x.name === l.variant)?.image && <img src={p.variants.find((x) => x.name === l.variant).image} alt="" className="size-12 shrink-0 rounded-xl object-cover" />}<div className="min-w-0 flex-1"><Select value={l.variant} onChange={(v) => setLine(l.key, { variant: v, unit_price: '' })} options={sellable(p).map((v) => ({ value: v.name, label: `${v.name}${v.price !== undefined && v.price !== null ? ` · ${money(cur, v.price)}` : Number(v.price_delta) ? ` (${Number(v.price_delta) > 0 ? '+' : ''}${v.price_delta})` : ''}${p.manage_stock ? (Number(v.stock) > 0 ? ` · ${v.stock} in stock` : ' · out of stock') : ''}` }))} /></div></div></Field>}
                          <Field label="Qty">
                            <div className="flex items-center gap-1">
                              <Button type="button" size="icon" variant="outline" onClick={() => setQty(l, qty - 1)} disabled={qty <= 1} aria-label="Decrease quantity"><Minus /></Button>
                              <Input type="text" inputMode="numeric" autoComplete="off" className="text-center" value={l.quantity} onChange={(e) => setQty(l, e.target.value)} />
                              <Button type="button" size="icon" variant="outline" onClick={() => setQty(l, qty + 1)} disabled={(type === 'sample' && qty >= sampleMax) || (leftOf(p, l.variant) !== null && qty >= leftOf(p, l.variant))} aria-label="Increase quantity"><Plus /></Button>
                            </div>
                          </Field>
                          <Field label="Actual price" hint="Per piece"><Input type="text" inputMode="decimal" autoComplete="off" value={l.unit_price} placeholder={String(r2(estimate(meta, p, l.variant, qty, type)))} onChange={(e) => setLine(l.key, { unit_price: decimal(e.target.value) })} /></Field>
                          <Field label="Line total"><Input readOnly value={money(cur, (saleOf(l) ?? actualOf(l)) * qty)} /></Field>
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5 text-xs">
                          {ql?.tier_percent > 0 && <Badge tone="success">Wholesale {ql.tier_percent}% off</Badge>}
                          {type === 'sample' && <Badge tone="warning">Sample price</Badge>}
                          {leftOf(p, l.variant) !== null && (leftOf(p, l.variant) > 0 ? <Badge tone={leftOf(p, l.variant) <= Number(p.low_stock_threshold) ? 'warning' : 'success'}>{leftOf(p, l.variant)} in stock</Badge> : <Badge tone="danger">Out of stock</Badge>)}
                          {p.plan && <Badge tone="primary"><IdCard className="size-3" />Plan: {p.plan.name}</Badge>}
                                                  </div>
                        {!planChange && (
                          <div className="space-y-3 border-t border-border pt-3">
                            <div className="flex flex-wrap items-center justify-between gap-3">
                              <div><p className="text-sm font-semibold">Create links for users</p><p className="text-xs text-muted-foreground">One user = one card = one link. Each piece gets its own link to write on the NFC card or print as a QR code.</p></div>
                              <Segmented id={`lk-${l.key}`} value={l.link.on ? 'yes' : 'no'} onChange={(v) => setLink(l, { on: v === 'yes' })} options={[{ value: 'no', label: 'No' }, { value: 'yes', label: 'Yes' }]} />
                            </div>
                            {l.link.on && linkEditor(l)}
                          </div>
                        )}
                      </>
                    )}
                    {p && !planChange && sellable(p).length > 1 && <div><Button size="xs" variant="soft" onClick={() => addOption(l)}><Plus />Another option of {p.name}</Button></div>}
                    {i === 0 && errors.products && <p className="text-sm text-danger">{errors.products}</p>}
                  </div>
                );
              })}
              {!planChange && !noProducts && <Button size="sm" variant="outline" onClick={() => setLines((ls) => [...ls, newLine()])}><Plus />Add another product</Button>}
              {type === 'upgrade' && subInfo && !subInfo.expired && (
                <Field label="Credit for the unused time" hint={`Calculated from what they paid (${money(cur, subInfo.paid)}) and the time left. Leave empty to use it.`}>
                  <Input type="number" min="0" value={form.plan_credit} onChange={(e) => set('plan_credit', e.target.value)} placeholder={String(subInfo.unused_credit)} className="max-w-48" />
                </Field>
              )}
              {type === 'wholesale' && meta.sample_credit_enable && (
                <Field label="Samples already paid for?" hint="Optional: the sample charge is taken off this bulk order">
                  <SearchSelect value={form.sample_order} onChange={(o) => set('sample_order', o)} search={(q) => api.get('/admin/sample-orders', { params: { q } }).then(({ data }) => data.data)} placeholder="Find the sample order (number, name or phone)..." empty="No open sample orders"
                    renderItem={(o) => <div className="flex items-center justify-between gap-3"><span className="min-w-0 truncate">{o.order_number} · {o.name}</span><Badge tone="success" className="shrink-0">Credit {money(cur, o.credit)}</Badge></div>}
                    renderValue={(o) => <span className="truncate">{o.order_number}{o.name ? ` · ${o.name}` : ''} <span className="text-success">(credit {money(cur, o.credit)})</span></span>} />
                </Field>
              )}
            </div>

            <div className="space-y-3 rounded-2xl border border-border p-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div><p className="text-sm font-semibold">Advance payment</p><p className="text-xs text-muted-foreground">Did the client already pay some amount? The rest, and how it is paid, is recorded when you complete the order.</p></div>
                <Segmented id="adv" value={form.advance_on ? 'yes' : 'no'} onChange={(v) => set('advance_on', v === 'yes')} options={[{ value: 'no', label: 'No' }, { value: 'yes', label: 'Yes' }]} />
              </div>
              {form.advance_on && (
                <div className="grid gap-3 sm:grid-cols-3">
                  <Field label="Advance received" required error={errors.advance_amount}><Input type="text" inputMode="decimal" autoComplete="off" value={form.advance_amount} placeholder="0" onChange={(e) => set('advance_amount', decimal(e.target.value))} /></Field>
                  <Field label="Left to pay" hint="Worked out for you"><Input readOnly value={money(cur, Math.max(0, total - advance))} /></Field>
                  <Field label="Advance paid by" required={!!meta.accounts?.length} error={errors.advance_account_id} hint={meta.accounts?.length ? 'The cash, bank or wallet account it went into' : 'Add a payment method under Finance first'}>
                    <Select value={form.advance_account_id} onChange={(v) => set('advance_account_id', v)} invalid={!!errors.advance_account_id} placeholder="Choose the method" options={(meta.accounts || []).map((a) => ({ value: a.id, label: a.name }))} />
                  </Field>
                </div>
              )}
            </div>
            <div className="space-y-3 rounded-2xl border border-border p-4">
              <div className="flex flex-wrap items-end justify-between gap-3">
                <div><p className="text-sm font-semibold">Discount on the total bill</p><p className="text-xs text-muted-foreground">Taken off the whole bill (cards and plans), after any discount on a product line.</p></div>
                <div className="flex items-center gap-2">
                  <Field label="" error={errors.order_discount_value}><Input type="text" inputMode="decimal" autoComplete="off" className="w-32" aria-label="Discount on the total bill" value={form.order_discount_value} placeholder="0" onChange={(e) => set('order_discount_value', decimal(e.target.value))} /></Field>
                  <Segmented id="odt" value={form.order_discount_type} onChange={(v) => set('order_discount_type', v)} options={[{ value: 'fixed', label: cur || 'Rs' }, { value: 'percent', label: '%' }]} />
                </div>
              </div>
            </div>
            {tagType && <Field label="Tag owner's phone" required error={errors.phone} hint="Messages from whoever scans the tag are sent here. The number is never shown."><Input value={form.phone} onChange={(e) => set('phone', e.target.value)} placeholder="03xx xxxxxxx" className="max-w-64" /></Field>}
            <Field label="Note"><Textarea rows={2} value={form.admin_note} onChange={(e) => set('admin_note', e.target.value)} placeholder="Optional: card details, delivery instructions..." /></Field>
            <Field label="Order source" hint="The website or channel this order came from">
              <Select value={form.order_source_id} onChange={(v) => set('order_source_id', v)} allowEmpty placeholder="Choose the source" options={meta.sources.map((x) => ({ value: x.id, label: x.name }))} />
            </Field>
          </CardBody>
        </Card>

        <Card className="overflow-hidden lg:sticky lg:top-24">
          <CardHeader icon={ShoppingBag} title="Order summary" />
          <CardBody className="space-y-3 text-sm">
            <Badge tone="primary">{typeInfo?.title}</Badge>
            {!valid.length ? <p className="text-muted-foreground">{noProducts ? 'Digital profile only: no product.' : 'No product yet.'}</p> : (
              <ul className="space-y-1.5">
                {valid.map((l, i) => (
                  <li key={l.key} className="flex justify-between gap-3">
                    <span className="min-w-0 truncate">{products[l.product_id]?.name}{l.variant ? ` · ${l.variant}` : ''} <span className="text-muted-foreground">× {l.quantity || 1}</span></span>
                    <span className="shrink-0">{quote?.lines?.[i] ? money(cur, quote.lines[i].total) : '…'}</span>
                  </li>
                ))}
              </ul>
            )}
            {(quote?.plan_lines || []).length > 0 && (
              <ul className="space-y-1.5 border-t border-border pt-3">
                {quote.plan_lines.map((pl, i) => <li key={i} className="flex justify-between gap-3"><span className="min-w-0 truncate">{pl.name} <span className="text-muted-foreground">× {pl.quantity}</span></span><span className="shrink-0">{money(cur, pl.total)}</span></li>)}
              </ul>
            )}
            <div className="space-y-1.5 border-t border-border pt-3">
              <Row label="Subtotal" value={money(cur, quote?.subtotal)} />
              {quote?.discount > 0 && <Row label={`Discount${quote.discount_type === 'percent' ? ` (${quote.discount_value}%)` : ''}`} value={`- ${money(cur, quote.discount)}`} className="font-medium text-success" />}
              {quote?.plan_credit > 0 && <Row label="Credit for unused time" value={`- ${money(cur, quote.plan_credit)}`} className="font-medium text-success" />}
              {quote?.sample_credit > 0 && <Row label="Sample credit" value={`- ${money(cur, quote.sample_credit)}`} className="font-medium text-success" />}
              {quote?.tax > 0 && <Row label={`${quote.tax_name} (${quote.tax_rate}%)`} value={money(cur, quote.tax)} />}
            </div>
            <div className={cn('flex items-center justify-between rounded-2xl bg-primary-soft px-4 py-3 text-primary transition-opacity', quoting && 'opacity-60')}>
              <span className="font-semibold">Total</span><span className="font-display text-xl font-bold">{money(cur, quote?.total)}</span>
            </div>
            {form.advance_on && advance > 0 && total > 0 && <><Row label="Advance received" value={`- ${money(cur, advance)}`} className="font-medium text-success" /><Row label="Left to pay" value={money(cur, Math.max(0, total - advance))} className="font-semibold" /></>}
            {quote?.error && <p className="text-xs text-danger">{quote.error}</p>}
            {(quote?.warnings || []).map((w) => <p key={w} className="rounded-xl bg-warning-soft px-3 py-2 text-xs text-warning">{w}</p>)}
            <Button size="lg" className="w-full" onClick={create} loading={busy}>Create order<ArrowRight /></Button>
            {linkTotal > 0 && <p className="text-center text-xs text-muted-foreground">{linkTotal} link{linkTotal === 1 ? '' : 's'} will be created with this order</p>}
          </CardBody>
        </Card>
      </div>
    </>
  );
}
const Row = ({ label, value, className }) => <div className={cn('flex justify-between gap-3', className)}><span className="text-muted-foreground">{label}</span><span>{value}</span></div>;
