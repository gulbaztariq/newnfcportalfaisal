/* Admin: orders (shop + portal + manual) with workflow, Leopards courier, invoices, NFC writing; products with costing */
import { MODULES } from '@/lib/modules';
import { allow } from '@/lib/perms';
import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { ContactTags } from './ContactTags';
import { GuestCustomers } from './Guests';
import { motion } from 'motion/react';
import { toast } from 'sonner';
import {
  Package, Eye, Nfc, Plus, Truck, RefreshCw, FileText, MessageCircle, Check, Clock, Palette, Printer, PackageCheck, Home, Undo2, XCircle, ArrowLeft,
  ExternalLink, Copy, Link2, Trash2, Pencil, Boxes, ShoppingBag, Search, Phone, MapPin, Mail, Banknote, Calculator, Sparkles, Upload, X, Download, Store, Globe, IdCard, UserRound, Building2, Repeat, Wand2,
} from 'lucide-react';
import CrudPage from '@/components/CrudPage';
import SearchSelect from '@/components/SearchSelect';
import api, { toFormData } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { cn } from '@/lib/cn';
import { fmtDate, fmtDateTime, label } from '@/lib/format';
import { editImage } from '@/components/ImageEditor';
import {
  PageHeader, TableCard, DataTable, SearchInput, FilterSelect, Action, Actions, Dialog, Sheet, Button, ButtonLink, Field, Input, Textarea, Select, Switch, SwitchRow,
  ImageUpload, Badge, StatusBadge, EmptyState, Card, CardHeader, CardBody, Skeleton, Tip, Segmented, Pagination, useList, useForm, run, confirm,
} from '@/components/ui';

export const rs = (v, cur = 'Rs') => `${cur} ${Number(v || 0).toLocaleString('en-US', { maximumFractionDigits: 2 })}`;
const STEP_ICONS = { pending: Clock, confirmed: Check, designing: Palette, printing: Printer, ready: PackageCheck, shipped: Truck, delivered: Home, returned: Undo2, cancelled: XCircle, processing: RefreshCw };
const ORDER_TYPE_LABEL = { nfc_profile: 'NFC Business Card', social: 'Social / review card', wholesale: 'Wholesale', sample: 'Samples', card_printing: 'Card + printing', printing: 'Printing only', reprint: 'Card reprinting', digital: 'Digital profile', renewal: 'Renewal', upgrade: 'Plan upgrade', contact_tag: 'Car contact tag', airport_tag: 'Airport tag' };
const SOURCE = { shop: ['Website', 'primary'], portal: ['Portal', 'info'], admin: ['Manual', 'neutral'] };
/** who created the order: the staff member, otherwise the customer (website / portal) */
const createdBy = (o) => (o.creator ? `${o.creator.first_name} ${o.creator.last_name}`.trim() : o.source === 'admin' ? 'Staff' : 'Customer');
const discountLabel = (o) => `Discount${o.discount_type === 'percent' ? ` (${Number(o.discount_value)}%)` : ''}`;
const paymentLabel = (o) => (o.is_cod ? 'Cash on delivery' : o.payment_type === 'advance' ? `Advance ${Number(o.advance_amount || 0).toLocaleString('en-US')} · balance ${Math.max(0, Number(o.amount) - Number(o.advance_amount || 0)).toLocaleString('en-US')}` : o.payment_type === 'collection' ? 'Pay at collection' : label(o.payment_type || 'manual'));

/* ================================================================ list */
export function Orders() {
  const list = useList('/admin/orders');
  const { user: me } = useAuth();
  const canDelete = me?.role === 'super_admin';
  const [selected, setSelected] = useState([]);
  const [delDlg, setDelDlg] = useState(false);
  const [meta, setMeta] = useState({ counts: {}, labels: {}, steps: [] });
  const [syncing, setSyncing] = useState(false);
  const [sources, setSources] = useState([]);
  const navigate = useNavigate();
  const [sp, setSp] = useSearchParams();
  const view = ['tags', 'guests'].includes(sp.get('view')) ? sp.get('view') : 'orders';
  useEffect(() => { api.get('/admin/order-sources', { params: { all: 1 } }).then(({ data }) => setSources(data.data)).catch(() => {}); }, []);
  useEffect(() => { if (list.extra?.counts) setMeta({ counts: list.extra.counts, labels: list.extra.labels, steps: list.extra.steps }); }, [list.extra]);
  const status = list.params.order_status || '';
  const tabs = [['', 'All'], ...['pending', 'confirmed', 'designing', 'printing', 'ready', 'shipped', 'delivered', 'returned', 'cancelled'].map((s) => [s, meta.labels[s] || label(s)])];
  const sync = async () => { setSyncing(true); await run(api.post('/admin/courier/sync')).catch(() => {}); setSyncing(false); list.reload(); };
  return (
    <>
      <PageHeader title="Orders" description="Website shop, portal and manual orders: design, printing, Leopards dispatch, delivery and payment in one place.">
        {MODULES.courierSync && <Tip content="Refresh Leopards tracking for every dispatched order"><Button variant="outline" onClick={sync} loading={syncing}><RefreshCw />Sync courier</Button></Tip>}
        <ButtonLink as={Link} to="/admin/order-sources" variant="outline"><Globe />Order sources</ButtonLink>
        {allow('orders', 'add') && <ButtonLink as={Link} to="/admin/orders/new"><Plus />New order</ButtonLink>}
      </PageHeader>
      <div className="mb-4"><Segmented id="orders-view" value={view} onChange={(v) => setSp(v === 'orders' ? {} : { view: v }, { replace: true })} options={[{ value: 'orders', label: 'Orders' }, { value: 'guests', label: 'Guest customers' }, { value: 'tags', label: 'Contact tags' }]} /></div>
      {view === 'tags' ? (
        <>
          <p className="mb-4 text-sm text-muted-foreground">QR / NFC tags that let anyone reach the owner without seeing their phone number. Car contact tags and airport (luggage) tags, one row per tag made by an order.</p>
          <ContactTags embedded />
        </>
      ) : view === 'guests' ? (
        <>
          <p className="mb-4 text-sm text-muted-foreground">Customers who ordered without an account (mostly non-plan products). Open one to see everything they bought and reorder in one click.</p>
          <GuestCustomers embedded />
        </>
      ) : (
        <>
      {delDlg && <BulkDeleteOrdersDialog ids={selected} onClose={() => setDelDlg(false)} onDone={() => { setDelDlg(false); setSelected([]); list.reload(); }} />}
      <div className="-mx-1 mb-4 flex gap-1.5 overflow-x-auto px-1 pb-1">
        {tabs.map(([k, l]) => (
          <button key={k || 'all'} type="button" onClick={() => list.set({ order_status: k })} className={cn('flex shrink-0 cursor-pointer items-center gap-2 rounded-full border px-3.5 py-1.5 text-sm font-medium transition', status === k ? 'border-primary bg-primary text-primary-foreground shadow-glow' : 'border-border bg-card text-muted-foreground hover:border-primary/40 hover:text-foreground')}>
            {l}{k && meta.counts[k] ? <span className={cn('rounded-full px-1.5 text-[11px]', status === k ? 'bg-white/25' : 'bg-muted')}>{meta.counts[k]}</span> : null}
          </button>
        ))}
      </div>
      <TableCard title="Orders" list={list} toolbar={<>
        <FilterSelect value={list.params.source} onChange={(v) => list.set({ source: v })} placeholder="All channels" options={[{ value: 'shop', label: 'Website shop' }, { value: 'portal', label: 'User portal' }, { value: 'admin', label: 'Manual (staff)' }]} />
        {sources.length > 0 && <FilterSelect value={list.params.order_source_id} onChange={(v) => list.set({ order_source_id: v })} placeholder="All order sources" options={sources.map((x) => ({ value: x.id, label: x.name }))} />}
        <FilterSelect value={list.params.customer} onChange={(v) => list.set({ customer: v })} placeholder="All customers" options={[{ value: 'registered', label: 'Registered customers' }, ...(MODULES.organisation ? [{ value: 'organisation', label: 'Organisations' }] : []), { value: 'guest', label: 'Guests' }]} />
        <FilterSelect value={list.params.order_type} onChange={(v) => list.set({ order_type: v })} placeholder="All order types" options={Object.entries(ORDER_TYPE_LABEL).map(([value, label]) => ({ value, label }))} />
        <FilterSelect value={list.params.fulfilment} onChange={(v) => list.set({ fulfilment: v })} placeholder="Delivery / collection" options={[{ value: 'delivery', label: 'Courier delivery' }, { value: 'collection', label: 'Office collection' }]} />
        <FilterSelect value={list.params.is_cod} onChange={(v) => list.set({ is_cod: v })} placeholder="COD / prepaid" options={[{ value: '1', label: 'Cash on delivery' }, { value: '0', label: 'Prepaid / online' }]} />
        <FilterSelect value={list.params.payment_status} onChange={(v) => list.set({ payment_status: v })} placeholder="Payment" options={[{ value: 'pending', label: 'Pending' }, { value: 'paid', label: 'Paid' }, { value: 'rejected', label: 'Rejected' }]} />
        {canDelete && selected.length > 0 && <Button size="sm" variant="danger-soft" onClick={() => setDelDlg(true)}><Trash2 />Delete {selected.length}</Button>}
        <SearchInput value={list.params.search} onChange={(search) => list.set({ search })} placeholder="Order, name, phone, tracking..." />
      </>}>
        <DataTable loading={list.loading} rows={list.rows} selected={selected} onSelect={canDelete ? setSelected : undefined} onRowClick={(o) => navigate(`/admin/orders/${o.id}`)} empty={<EmptyState icon={ShoppingBag} title="No orders yet" description="Orders from the website shop and the user portal appear here." />} columns={[
          { key: 'no', label: 'Order', render: (o) => <div><p className="font-mono text-xs font-semibold text-primary">{o.order_number}</p><p className="text-xs text-muted-foreground">{fmtDateTime(o.created_at)}</p>{o.order_type && o.order_type !== 'nfc_profile' && <Badge tone={o.order_type === 'wholesale' ? 'success' : o.order_type === 'sample' ? 'warning' : 'info'} className="mt-1">{ORDER_TYPE_LABEL[o.order_type]}</Badge>}</div> },
          { key: 'cust', label: 'Customer', render: (o) => <div><p className="font-medium">{o.name}</p><p className="text-xs text-muted-foreground">{o.phone}{o.city ? ` · ${o.city}` : ''}</p>{o.organisation_id ? <Badge tone="primary" className="mt-0.5"><Building2 className="size-3" />{o.organisation?.organisation?.name || 'Organisation'}</Badge> : o.guest_customer_id ? <Badge tone="info" className="mt-0.5"><UserRound className="size-3" />Guest</Badge> : null}</div> },
          { key: 'items', label: 'Items', render: (o) => <div className="max-w-56"><p className="truncate">{(o.items?.length ? o.items : [{ name: o.nfc_card?.name, quantity: o.quantity }]).map((i) => `${i.quantity}x ${i.name}`).join(', ')}</p><p className="text-xs text-muted-foreground">{o.design_type !== 'standard' ? `${label(o.design_type)} design` : 'Standard design'}</p></div> },
          { key: 'amt', label: 'Total', render: (o) => <div><p className="font-semibold">{rs(o.amount)}</p><p className="flex flex-wrap gap-1 text-xs">{o.is_cod ? <Badge tone="warning">COD</Badge> : <StatusBadge value={o.payment_status} />}{o.fulfilment === 'collection' && <Badge tone="info"><Store className="size-3" />Collection</Badge>}</p></div> },
          { key: 'src', label: 'Source', render: (o) => { const [l, t] = SOURCE[o.source] || SOURCE.portal; return <div className="space-y-0.5"><Badge tone={t}>{l}</Badge>{o.order_source && <p className="max-w-32 truncate text-xs text-muted-foreground">{o.order_source.name}</p>}<p className="max-w-32 truncate text-xs text-muted-foreground">by {createdBy(o)}</p></div>; } },
          { key: 'st', label: 'Status', render: (o) => <StatusBadge value={o.order_status}>{meta.labels[o.order_status]}</StatusBadge> },
          { key: 'cr', label: 'Courier', render: (o) => (o.tracking_number ? <div><p className="font-mono text-xs">{o.tracking_number}</p>{o.courier_status && <p className="max-w-36 truncate text-xs text-muted-foreground">{o.courier_status}</p>}</div> : <span className="text-xs text-muted-foreground">Not booked</span>) },
          { key: '_a', label: '', className: 'text-right', render: (o) => <Actions><Action icon={Eye} label="Open order" to={`/admin/orders/${o.id}`} /></Actions> },
        ]} />
      </TableCard>
        </>
      )}
    </>
  );
}

/** a link for this order: the plan is chosen here, so every card link knows what the customer gets */
/** quick text box to rename a link: saves when you leave the box or press Enter */
function LinkName({ link }) {
  const [v, setV] = useState(link.title || '');
  useEffect(() => { setV(link.title || ''); }, [link.title]);
  const save = async () => {
    const t = v.trim();
    if (t === (link.title || '')) return;
    try { await api.patch(`/admin/short-links/${link.id}/title`, { title: t }); link.title = t; toast.success('Name saved'); } catch (e) { toast.error(e.message); }
  };
  return <input value={v} onChange={(e) => setV(e.target.value)} onBlur={save} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }} placeholder="Link name" aria-label="Link name" className="my-0.5 block w-full rounded-md border border-transparent bg-transparent px-1 py-0.5 text-xs font-medium outline-none hover:border-border focus:border-primary focus:bg-background" />;
}

/** delete the chosen orders with everything that belongs to them; the customers behind them can go too */
function BulkDeleteOrdersDialog({ ids, onClose, onDone }) {
  const [customers, setCustomers] = useState(true);
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try { const { data } = await api.post('/admin/orders/bulk-delete', { ids, delete_customers: customers }); toast.success(data.message); onDone(); } catch (e) { toast.error(e.message); } finally { setBusy(false); }
  };
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()} size="sm" icon={Trash2} title={`Delete ${ids.length} order${ids.length === 1 ? '' : 's'}?`} description="This cannot be undone."
      footer={<><Button variant="outline" onClick={onClose}>Cancel</Button><Button variant="danger" onClick={save} loading={busy}>Delete for good</Button></>}>
      <div className="space-y-4 text-sm">
        <p>The orders are removed with their items, invoices, links, tags and messages. Stock they used goes back to inventory.</p>
        <SwitchRow title="Also delete the customers" description="The customer accounts (with their profiles) and guest records behind these orders. A customer who still has another order is kept. Staff and organisation owners are never deleted." checked={customers} onChange={setCustomers} />
      </div>
    </Dialog>
  );
}

function AddLinkDialog({ order, onClose, onDone }) {
  const [kind, setKind] = useState('vcard');
  const [planId, setPlanId] = useState('');
  const [name, setName] = useState('');
  const [count, setCount] = useState('1');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  useEffect(() => { api.get('/admin/lookups').then(({ data }) => setPlans(data.plans.map((x) => ({ value: String(x.id), label: x.name })))).catch(() => {}); }, []);
  const save = async () => {
    if (kind === 'vcard' && !planId) { setErr('Choose a plan'); return; }
    setBusy(true);
    try {
      const spec = { kind, plan_id: kind === 'redirect' ? undefined : Number(planId) || undefined, ...(kind === 'redirect' ? { qty: Math.min(200, Math.max(1, Number(count) || 1)), title: `Order ${order.order_number}` } : name.trim() ? { names: [name.trim()] } : { qty: 1, title: `Order ${order.order_number}` }) };
      const { data } = await api.post('/admin/links/generate', { order_id: order.id, links: [spec] });
      toast.success(data.message); onDone(data.data[0]);
    } catch (e) { setErr(e.errors ? Object.values(e.errors)[0] : e.message); } finally { setBusy(false); }
  };
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()} size="sm" icon={Link2} title="Add a link" description="Write it to the NFC card or print it as a QR code. The first person who opens it confirms their e-mail and activates it."
      footer={<><Button variant="outline" onClick={onClose}>Cancel</Button><Button onClick={save} loading={busy}>Create link</Button></>}>
      <div className="space-y-4">
        <Field label="Link type"><Select value={kind} onChange={(v) => { setKind(v); setErr(''); }} options={[{ value: 'vcard', label: 'Business card (Profile)' }, { value: 'redirect', label: 'Redirect link' }, { value: 'review', label: 'Review link' }]} /></Field>
        {kind !== 'redirect' && <Field label="Plan" required={kind === 'vcard'} error={err === 'Choose a plan' ? err : undefined} hint={kind === 'review' ? 'Optional. Counts from when the link is activated' : 'Counts from when the link is activated'}><Select value={planId} onChange={(v) => { setPlanId(v); setErr(''); }} placeholder={kind === 'review' ? 'No plan (optional)' : 'Choose a plan'} allowEmpty={kind === 'review'} options={plans} /></Field>}
        {kind === 'redirect'
          ? <Field label="How many redirect links" hint="No plan and no user. You set where each one opens later."><Input value={count} onChange={(e) => setCount(e.target.value.replace(/\D/g, '').slice(0, 3))} inputMode="numeric" autoComplete="off" className="max-w-40" /></Field>
          : <Field label="Full name of the user" hint="Optional. The card is made in this name."><Input value={name} onChange={(e) => setName(e.target.value)} autoComplete="off" /></Field>}
        {err && err !== 'Choose a plan' && <p className="text-sm text-danger">{err}</p>}
      </div>
    </Dialog>
  );
}

/** more cards / products on an order that already exists; a product with a plan can get its links right away */
/** edit an order that is not paid or dispatched yet: customer details, products, discount and delivery fee */
function EditOrderDialog({ order, onClose, onDone }) {
  const [meta, setMeta] = useState(null);
  const planOnly = (order.items || []).filter((i) => !i.nfc_card_id);
  const [f, setF] = useState({ name: order.name || '', phone: order.phone || '', email: order.email || '', address: order.address || '', city: order.city || '', customer_note: order.customer_note || '', admin_note: order.admin_note || '', discount_type: order.discount_type || 'fixed', discount_value: Number(order.discount_value) || 0, delivery_charges: Number(order.delivery_charges) || 0 });
  const [lines, setLines] = useState((order.items || []).filter((i) => i.nfc_card_id).map((i, k) => ({ key: k + 1, product_id: i.nfc_card_id, name: i.name, variant: i.variant || '', quantity: i.quantity, price: String(Number(i.unit_price)) })));
  const [busy, setBusy] = useState(false); const [err, setErr] = useState('');
  useEffect(() => { api.get('/admin/orders-meta').then(({ data }) => setMeta(data)); }, []);
  const cur = meta?.currency || 'Rs';
  const set = (key, patch) => setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  const prod = (id) => (meta?.products || []).find((p) => p.id === id);
  const variants = (id) => (prod(id)?.variants || []).filter((v) => v.enabled !== false);
  const search = (q) => { const t = q.trim().toLowerCase(); return Promise.resolve((meta?.products || []).filter((p) => !t || `${p.name} ${p.sku || ''} ${p.category || ''}`.toLowerCase().includes(t)).slice(0, 200)); };
  const sub = lines.reduce((a, l) => a + (Number(l.price) || 0) * (Number(l.quantity) || 0), 0) + planOnly.reduce((a, i) => a + Number(i.total), 0);
  const save = async () => {
    if (!f.name.trim()) { setErr('Name is required'); return; }
    if (!lines.length && !planOnly.length) { setErr('An order needs at least one product'); return; }
    if (lines.some((l) => variants(l.product_id).length && !l.variant)) { setErr('Choose an option for every product'); return; }
    setErr(''); setBusy(true);
    try {
      const items = lines.map((l) => ({ product_id: l.product_id, variant: l.variant, quantity: l.quantity, unit_price: l.price === '' ? undefined : l.price }));
      const { data } = await api.put(`/admin/orders/${order.id}/edit`, { ...f, items });
      toast.success(data.message); onDone();
    } catch (e) { setErr(e.errors ? Object.values(e.errors)[0] : e.message); } finally { setBusy(false); }
  };
  const set1 = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }));
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()} size="xl" icon={Pencil} title="Edit order" description={`Order ${order.order_number}. Stock, the total and the invoice follow your changes.`}
      footer={<><Button variant="outline" onClick={onClose}>Cancel</Button><Button onClick={save} loading={busy} disabled={!meta}>Save changes</Button></>}>
      <div className="space-y-5">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Name"><Input value={f.name} onChange={set1('name')} /></Field>
          <Field label="Phone"><Input value={f.phone} onChange={set1('phone')} /></Field>
          <Field label="E-mail"><Input value={f.email} onChange={set1('email')} /></Field>
          <Field label="City"><Input value={f.city} onChange={set1('city')} /></Field>
          <div className="sm:col-span-2"><Field label="Address"><Input value={f.address} onChange={set1('address')} /></Field></div>
          <Field label="Customer note"><Input value={f.customer_note} onChange={set1('customer_note')} /></Field>
          <Field label="Staff note"><Input value={f.admin_note} onChange={set1('admin_note')} /></Field>
        </div>
        <div className="space-y-3">
          <p className="text-sm font-semibold">Products</p>
          {!meta ? <Skeleton className="h-24 w-full" /> : lines.map((l) => (
            <div key={l.key} className="grid items-end gap-3 rounded-2xl border border-border p-3 sm:grid-cols-[1fr_9rem_7rem_9rem_auto]">
              <div className="min-w-0"><p className="truncate text-sm font-medium">{prod(l.product_id)?.name || l.name}</p></div>
              {variants(l.product_id).length > 0 ? <Field label="Option"><Select value={l.variant} onChange={(v) => set(l.key, { variant: v })} options={variants(l.product_id).map((v) => ({ value: v.name, label: v.name }))} /></Field> : <span />}
              <Field label="Quantity"><Input type="number" min="1" value={l.quantity} onChange={(e) => set(l.key, { quantity: Math.max(1, parseInt(e.target.value, 10) || 1) })} /></Field>
              <Field label={`Price per piece (${cur})`}><Input type="text" inputMode="decimal" autoComplete="off" value={l.price} onChange={(e) => set(l.key, { price: e.target.value.replace(/[^\d.]/g, '') })} /></Field>
              <Button size="icon" variant="ghost" onClick={() => setLines((ls) => ls.filter((x) => x.key !== l.key))} aria-label="Remove product"><Trash2 /></Button>
            </div>
          ))}
          {meta && <SearchSelect value={null} onChange={(x) => x && setLines((ls) => [...ls, { key: Date.now(), product_id: x.id, name: x.name, variant: (x.variants || []).filter((v) => v.enabled !== false)[0]?.name || '', quantity: 1, price: String(Number(x.price)) }])} search={search} placeholder="Add another product..." empty="No products found"
            renderItem={(x) => <div className="min-w-0"><p className="truncate font-medium">{x.name}</p></div>} renderValue={(x) => <span>{x.name}</span>} />}
          {planOnly.length > 0 && <p className="text-xs text-muted-foreground">Plan lines ({planOnly.map((i) => i.name).join(', ')}) stay as they are; they follow the links of this order.</p>}
        </div>
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Discount type"><Select value={f.discount_type} onChange={(v) => setF((x) => ({ ...x, discount_type: v }))} options={[{ value: 'fixed', label: `Amount (${cur})` }, { value: 'percent', label: 'Percent' }]} /></Field>
          <Field label="Discount"><Input type="number" min="0" value={f.discount_value} onChange={set1('discount_value')} /></Field>
          <Field label={`Delivery fee (${cur})`}><Input type="number" min="0" value={f.delivery_charges} onChange={set1('delivery_charges')} /></Field>
        </div>
        <p className="text-right text-sm text-muted-foreground">Products total <b className="text-foreground tabular-nums">{cur} {sub.toLocaleString()}</b> before discount and delivery</p>
        {err && <p role="alert" className="text-sm text-danger">{err}</p>}
      </div>
    </Dialog>
  );
}

function AddItemsDialog({ order, onClose, onDone }) {
  const [meta, setMeta] = useState(null);
  const [lines, setLines] = useState([{ key: 1, p: null, variant: '', quantity: 1, price: '', link: { on: false, users: [] } }]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  useEffect(() => { api.get('/admin/orders-meta').then(({ data }) => setMeta(data)); }, []);
  const cur = meta?.currency || 'Rs';
  const usersOf = (l) => Array.from({ length: Math.max(1, Number(l.quantity) || 1) }, (_, i) => ({ name: '', kind: 'vcard', plan_id: '', price: '', ...(l.link.users?.[i] || {}) }));
  const setUser = (l, i, patch) => { const raw = usersOf(l); raw[i] = { ...raw[i], ...patch }; if (patch.kind === 'redirect') { raw[i].plan_id = ''; raw[i].price = ''; } set(l.key, { link: { ...l.link, users: raw } }); };
  const sellable = (p) => (p?.variants || []).filter((v) => v.enabled !== false);
  const set = (key, patch) => setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  const search = (q) => { const t = q.trim().toLowerCase(); return Promise.resolve((meta?.products || []).filter((p) => !t || `${p.name} ${p.sku || ''} ${p.category || ''}`.toLowerCase().includes(t)).slice(0, 200)); };
  const save = async () => {
    const valid = lines.filter((l) => l.p);
    if (!valid.length) { setErr('Choose a product'); return; }
    if (valid.some((l) => sellable(l.p).length && !l.variant)) { setErr('Choose an option for every product'); return; }
    setErr('');
    setBusy(true);
    try {
      const items = valid.map((l) => ({ product_id: l.p.id, variant: l.variant, quantity: l.quantity, unit_price: l.price === '' ? undefined : l.price }));
      const linkLines = valid.filter((l) => l.link.on);
      if (linkLines.some((l) => usersOf(l).some((u) => u.kind === 'vcard' && !u.plan_id))) { setErr('Choose a plan for every link that needs one'); setBusy(false); return; }
      const links = linkLines.flatMap((l) => usersOf(l).map((u) => ({ kind: u.kind, plan_id: u.kind === 'redirect' ? undefined : Number(u.plan_id) || undefined, name: u.name.trim() || undefined, price: u.kind === 'redirect' || u.price === '' ? undefined : u.price })));
      const { data } = await api.post(`/admin/orders/${order.id}/add-items`, { items, links });
      toast.success(data.message); onDone();
    } catch (e) { setErr(e.errors ? Object.values(e.errors)[0] : e.message); } finally { setBusy(false); }
  };
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()} size="lg" icon={Plus} title="Add more cards / products" description={`Order ${order.order_number}. The new lines are added to the order total and its invoice.`}
      footer={<><Button variant="outline" onClick={onClose}>Cancel</Button><Button onClick={save} loading={busy} disabled={!meta}>Add to order</Button></>}>
      <div className="space-y-4">
        {!meta ? <Skeleton className="h-24 w-full" /> : lines.map((l) => (
          <div key={l.key} className="space-y-3 rounded-2xl border border-border p-3">
            <div className="flex items-start gap-2">
              <div className="min-w-0 flex-1">
                <SearchSelect value={l.p} onChange={(x) => set(l.key, { p: x, variant: (sellable(x)[0]?.name) || '', price: '', link: { on: false, users: [] } })} search={search} placeholder={`Select a product (${meta.products.length} available)...`} empty="No product found"
                  renderItem={(x) => <div className="flex items-center justify-between gap-3"><div className="min-w-0"><p className="truncate font-medium">{x.name}</p><p className="truncate text-xs text-muted-foreground">{x.plan ? `Plan: ${x.plan.name}` : x.category || ''}</p></div><span className="shrink-0 text-xs text-muted-foreground tabular-nums">{cur} {Number(x.price).toLocaleString('en-US')}</span></div>}
                  renderValue={(x) => <div className="min-w-0"><p className="truncate font-medium">{x.name}</p><p className="truncate text-xs text-muted-foreground">{x.plan ? `Plan: ${x.plan.name}` : x.category || ''}</p></div>} />
              </div>
              {lines.length > 1 && <Button size="icon" variant="ghost" onClick={() => setLines((ls) => ls.filter((x) => x.key !== l.key))} aria-label="Remove product"><Trash2 /></Button>}
            </div>
            {l.p && (
              <div className="grid gap-3 sm:grid-cols-3">
                {sellable(l.p).length > 0 && <Field label="Option"><Select value={l.variant} onChange={(v) => set(l.key, { variant: v })} options={sellable(l.p).map((v) => ({ value: v.name, label: v.name }))} /></Field>}
                <Field label="Quantity"><Input type="number" min="1" value={l.quantity} onChange={(e) => set(l.key, { quantity: Math.max(1, parseInt(e.target.value, 10) || 1) })} /></Field>
                <Field label="Price per piece" hint="Empty = normal price"><Input type="text" inputMode="decimal" autoComplete="off" value={l.price} placeholder={String(Number(l.p.price))} onChange={(e) => set(l.key, { price: e.target.value.replace(/[^\d.]/g, '') })} /></Field>
                {l.p.plan && <div className="sm:col-span-3"><Badge tone="primary"><IdCard className="size-3" />Plan: {l.p.plan.name}</Badge></div>}
                <div className="space-y-3 border-t border-border pt-3 sm:col-span-3">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div><p className="text-sm font-semibold">Create links for users</p><p className="text-xs text-muted-foreground">One user = one card = one link, to write on the NFC card or print as a QR code. The plan price is added to the order.</p></div>
                    <Segmented id={`lk-${l.key}`} value={l.link.on ? 'yes' : 'no'} onChange={(v) => set(l.key, { link: { ...l.link, on: v === 'yes' } })} options={[{ value: 'no', label: 'No' }, { value: 'yes', label: 'Yes' }]} />
                  </div>
                  {l.link.on && usersOf(l).map((u, k) => {
                    const pl = (meta.plans || []).find((x) => String(x.id) === String(u.plan_id));
                    return (
                      <div key={k} className="grid items-start gap-3 rounded-2xl border border-border p-3 sm:grid-cols-2">
                        <Field label={u.kind === 'review' ? `Link ${k + 1} name` : `User ${k + 1} full name`}><Input value={u.name} autoComplete="off" onChange={(e) => setUser(l, k, { name: e.target.value })} placeholder="Full name" /></Field>
                        <Field label="Link type"><Select value={u.kind} onChange={(v) => setUser(l, k, { kind: v })} options={[{ value: 'vcard', label: 'Business card (Profile)' }, { value: 'review', label: 'Review link' }, { value: 'redirect', label: 'Redirect link' }]} /></Field>
                        <div className="grid items-start gap-3 sm:col-span-2 sm:grid-cols-[1fr_9rem]">
                        {u.kind === 'redirect'
                          ? <Field label="Plan" hint="A redirect link has no plan"><Input value="No plan" readOnly /></Field>
                          : <Field label="Plan" required={u.kind === 'vcard'} hint={u.kind === 'review' ? 'Optional' : undefined}><Select value={u.plan_id} onChange={(v) => setUser(l, k, { plan_id: v, price: '' })} placeholder={u.kind === 'review' ? 'No plan (optional)' : 'Choose a plan'} allowEmpty={u.kind === 'review'} options={(meta.plans || []).map((x) => ({ value: x.id, label: `${x.name} · ${cur} ${Number(x.price).toLocaleString('en-US')}` }))} /></Field>}
                        {u.kind !== 'redirect' && (u.kind === 'vcard' || u.plan_id) ? <Field label="Plan price" hint="Empty = plan price"><Input type="text" inputMode="decimal" autoComplete="off" value={u.price} placeholder={pl ? String(Number(pl.price)) : '0'} onChange={(e) => setUser(l, k, { price: e.target.value.replace(/[^\d.]/g, '') })} /></Field> : <span />}
                                              </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        ))}
        {meta && <Button size="sm" variant="outline" onClick={() => setLines((ls) => [...ls, { key: Math.max(...ls.map((x) => x.key)) + 1, p: null, variant: '', quantity: 1, price: '', link: { on: false, users: [] } }])}><Plus />Add another product</Button>}
        {err && <p className="text-sm text-danger">{err}</p>}
      </div>
    </Dialog>
  );
}

/** the delivery fee is decided before the parcel is dispatched; the order total follows it */
function DeliveryFeeDialog({ order, deliveryDefault, onClose, onSave, busy }) {
  const [fee, setFee] = useState(String(Number(order.delivery_charges) > 0 ? Number(order.delivery_charges) : Number(deliveryDefault) || 0));
  const total = Number(order.amount) - Number(order.delivery_charges || 0) + (fee === '' ? 0 : Number(fee));
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()} size="sm" icon={Truck} title="Delivery fee before dispatch" description="The fee is decided now, before the parcel leaves. The order total follows it."
      footer={<><Button variant="outline" onClick={onClose}>Cancel</Button><Button loading={busy} onClick={() => onSave(fee === '' ? 0 : Number(fee))}>Save and dispatch</Button></>}>
      <div className="space-y-4">
        <Field label="Delivery fee" hint={`Your default is ${rs(deliveryDefault)}; type 0 for free delivery.`}><Input type="text" inputMode="decimal" autoComplete="off" autoFocus value={fee} onChange={(e) => setFee(e.target.value.replace(/[^\d.]/g, '').replace(/(\..*)\./g, '$1'))} className="max-w-48" /></Field>
        <div className="flex justify-between rounded-2xl bg-primary-soft px-4 py-3 text-sm text-primary"><span className="font-semibold">Order total</span><span className="font-bold">{rs(total)}</span></div>
      </div>
    </Dialog>
  );
}

/** the rest of the payment, and how it is paid, is decided when the order is closed */
function RemainingPaymentDialog({ order, accounts, taxRate = 0, taxName = 'Tax', onClose, onSave, busy, closing }) {
  const [type, setType] = useState(order.fulfilment === 'delivery' ? 'cod' : 'cash');
  const [account, setAccount] = useState(accounts[0] ? String(accounts[0].id) : '');
  // tax is charged only on a cash-on-delivery parcel
  const taxBase = Number(order.subtotal) - Number(order.discount || 0) - Number(order.sample_credit || 0) - Number(order.plan_credit || 0);
  const taxNow = type === 'cod' ? Math.round((taxBase * taxRate) / 100 * 100) / 100 : 0;
  const remaining = Math.max(0, Number(order.amount) - Number(order.advance_amount || 0) - Number(order.tax_amount || 0) + taxNow); // the delivery fee was decided at dispatch and is already in the amount
  const types = [...(order.fulfilment === 'delivery' ? [{ value: 'cod', label: 'Cash on delivery (the courier collects it)' }] : []), { value: 'cash', label: 'Cash' }, { value: 'online', label: 'Online payment' }, { value: 'bank', label: 'Bank transfer' }];
  const needsAccount = type !== 'cod';
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()} size="sm" icon={Banknote} title={closing ? 'Complete the order' : 'Remaining payment'}
      description={`${rs(remaining)} is still to be paid${Number(order.advance_amount) > 0 ? ` (advance ${rs(order.advance_amount)} already received)` : ''}. Choose how it is paid.`}
      footer={<><Button variant="outline" onClick={onClose}>Cancel</Button><Button loading={busy} disabled={needsAccount && !account} onClick={() => onSave({ remaining_payment: { type, account_id: needsAccount ? Number(account) : undefined } })}>{closing ? 'Save and complete' : 'Save'}</Button></>}>
      <div className="space-y-4">
        <Field label="Remaining payment option" required hint={taxRate > 0 ? (type === 'cod' ? `${taxName} (${taxRate}%) adds ${rs(taxNow)}: it is only charged on a cash-on-delivery parcel.` : `No ${taxName}: it is only charged on a cash-on-delivery parcel.`) : undefined}><Select value={type} onChange={setType} options={types} /></Field>
        {needsAccount && <Field label="Payment method" required hint={accounts.length ? 'The cash, bank or wallet account the money went into' : 'Add a payment method under Finance first'}><Select value={account} onChange={setAccount} placeholder="Choose the method" options={accounts.map((a) => ({ value: a.id, label: a.name }))} /></Field>}
      </div>
    </Dialog>
  );
}

/* ================================================================ detail */
export function OrderDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { settings } = useAuth();
  const [d, setD] = useState(null);
  const [cities, setCities] = useState(null);
  const [busy, setBusy] = useState('');
  const [note, setNote] = useState('');
  const [vendorId, setVendorId] = useState('');
  const [linkDlg, setLinkDlg] = useState(false);
  const [bulkPlan, setBulkPlan] = useState('');
  const [planOpts, setPlanOpts] = useState([]); // plans a link can be changed to
  useEffect(() => { api.get('/admin/lookups').then(({ data }) => setPlanOpts(data.plans.map((x) => ({ value: String(x.id), label: x.name })))).catch(() => {}); }, []);
  const changePlan = (l, plan_id) => run(api.patch(`/admin/short-links/${l.id}/plan`, { plan_id })).then(() => load()).catch(() => {});
  const [addDlg, setAddDlg] = useState(false);
  const [feeDlg, setFeeDlg] = useState(false);
  const [payDlg, setPayDlg] = useState(null); // { then: the status to move to once the remaining payment is saved }
  const load = () => api.get(`/admin/orders/${id}`).then(({ data }) => setD(data));
  useEffect(() => { load(); }, [id]); // eslint-disable-line
  const o = d?.data;
  const act = async (key, fn) => { setBusy(key); try { await fn(); await load(); } catch { /* toast shown */ } finally { setBusy(''); } };
  const patch = (body, msg) => act('patch', () => run(api.patch(`/admin/orders/${id}`, body), msg));
  const setStatus = (order_status) => act(order_status, () => run(api.patch(`/admin/orders/${id}`, { order_status, note: note || undefined, stock_vendor_id: vendorId || undefined }), `Order moved to ${d.labels[order_status]}`).then(() => setNote('')));
  const remaining = o ? Math.max(0, Number(o.amount) - Number(o.advance_amount || 0)) : 0;
  const [editDlg, setEditDlg] = useState(false);
  const canAddItems = o && !['cancelled', 'returned', 'delivered', 'shipped'].includes(o.order_status) && o.payment_status !== 'paid' && !['renewal', 'upgrade'].includes(o.order_type);
  const unpaid = o && o.payment_status !== 'paid' && !o.is_cod && o.payment_type !== 'collection' && remaining > 0;
  // closing the order asks for the remaining payment first
  // a courier parcel asks for its delivery fee before it is dispatched; closing the order asks for the remaining payment
  const moveTo = (st) => { if (st === 'shipped' && o.fulfilment === 'delivery' && o.payment_status !== 'paid') setFeeDlg(true); else if (st === 'delivered' && unpaid) setPayDlg({ then: st }); else setStatus(st); };
  const saveFee = (fee) => act('fee', async () => { await run(api.patch(`/admin/orders/${id}`, { delivery_charges: fee }), 'Delivery fee saved'); setFeeDlg(false); await run(api.patch(`/admin/orders/${id}`, { order_status: 'shipped', note: note || undefined, stock_vendor_id: vendorId || undefined }), `Order moved to ${d.labels.shipped}`); });
  const saveRemaining = (body) => act('pay', async () => { await run(api.patch(`/admin/orders/${id}`, body), 'Payment recorded'); const then = payDlg?.then; setPayDlg(null); if (then) await run(api.patch(`/admin/orders/${id}`, { order_status: then, note: note || undefined, stock_vendor_id: vendorId || undefined }), `Order moved to ${d.labels[then]}`); });
  const loadCities = () => { if (!cities) api.get('/admin/courier/cities').then(({ data }) => setCities(data.data)).catch((e) => { setCities([]); toast.error(e.message); }); };
  const copy = (t, msg = 'Copied') => { navigator.clipboard?.writeText(t); toast.success(msg); };
  const writeNfc = async () => {
    let link = d.links[0];
    if (!link) { setLinkDlg(true); return; } // a new link asks for its plan first
    const url = link.short_url;
    if (!('NDEFReader' in window)) { copy(url, 'Dynamic link copied - write it with any NFC writer app (Web NFC needs Chrome on Android)'); return; }
    try {
      const ndef = new window.NDEFReader();
      toast.loading('Hold the NFC chip near your phone...', { id: 'nfc' });
      await ndef.write({ records: [{ recordType: 'url', data: url }] });
      await api.patch(`/admin/orders/${id}`, { nfc_written: true });
      toast.success('NFC chip written with the dynamic link', { id: 'nfc' }); load();
    } catch (e) { toast.error(`NFC write failed: ${e.message}`, { id: 'nfc' }); }
  };
  if (!d) return <Skeleton className="h-[640px] rounded-3xl" />;
  const idx = d.steps.indexOf(o.order_status);
  const terminal = ['cancelled', 'returned'].includes(o.order_status);
  const next = !terminal && idx >= 0 && idx < d.steps.length - 1 ? d.steps[idx + 1] : null;
  const items = o.items?.length ? o.items : [{ id: 0, name: o.nfc_card?.name || 'NFC card', quantity: o.quantity, unit_price: o.unit_price, total: o.amount }];
  return (
    <>
      {editDlg && <EditOrderDialog order={o} onClose={() => setEditDlg(false)} onDone={() => { setEditDlg(false); load(); }} />}
      {addDlg && <AddItemsDialog order={o} onClose={() => setAddDlg(false)} onDone={() => { setAddDlg(false); load(); }} />}
      {linkDlg && <AddLinkDialog order={o} onClose={() => setLinkDlg(false)} onDone={() => { setLinkDlg(false); load(); }} />}
      {feeDlg && <DeliveryFeeDialog order={o} deliveryDefault={d.delivery_default || 0} busy={busy === 'fee'} onClose={() => setFeeDlg(false)} onSave={saveFee} />}
      {payDlg && <RemainingPaymentDialog order={o} accounts={d.accounts || []} taxRate={d.tax_rate || 0} taxName={d.tax_name || 'Tax'} closing={!!payDlg.then} busy={busy === 'pay'} onClose={() => setPayDlg(null)} onSave={saveRemaining} />}
      <Link to="/admin/orders" className="mb-4 inline-flex min-h-6 items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="size-4" />All orders</Link>
      <PageHeader eyebrow={`${SOURCE[o.source]?.[0] || 'Portal'} order${o.order_source ? ` · ${o.order_source.name}` : ''}${o.order_type && o.order_type !== 'nfc_profile' ? ` · ${ORDER_TYPE_LABEL[o.order_type]}` : ''}${Number(o.sample_credit) > 0 ? ` · sample credit ${Number(o.sample_credit)}` : ''}${Number(o.plan_credit) > 0 ? ` · plan credit ${Number(o.plan_credit)}` : ''} · ${fmtDateTime(o.created_at)} · by ${createdBy(o)}`} title={o.order_number} description={`${o.name} · ${rs(o.amount)} · ${paymentLabel(o)}${o.fulfilment === 'collection' ? ' · Office collection' : ''}`}>
        {canAddItems && allow('orders', 'edit') && <Tip content="Change the customer details, products, quantities, prices, discount or delivery fee"><Button variant="outline" onClick={() => setEditDlg(true)}><Pencil />Edit order</Button></Tip>}
        {canAddItems && <Tip content="The customer wants more cards or products on this order"><Button variant="outline" onClick={() => setAddDlg(true)}><Plus />Add more cards / products</Button></Tip>}
        {!['digital', 'renewal', 'upgrade'].includes(o.order_type) && <Tip content="Same customer and products at wholesale prices"><ButtonLink as={Link} to={`/admin/orders/new?bulk=${o.id}`} variant="outline"><Boxes />Create bulk order</ButtonLink></Tip>}
        <Tip content="Same items and prices, straight to review"><ButtonLink as={Link} to={`/admin/orders/new?reorder=${o.id}`} variant="outline"><Repeat />Reorder</ButtonLink></Tip>
        <Tip content="Start from this order and change products, quantities or prices"><ButtonLink as={Link} to={`/admin/orders/new?reorder=${o.id}&edit=1`} variant="outline"><Wand2 />Reorder &amp; customise</ButtonLink></Tip>
        <Tip content="Copy the customer's tracking link"><Button variant="outline" onClick={() => copy(d.track_url, 'Tracking link copied')}><Copy />Tracking link</Button></Tip>
        {d.invoice ? <ButtonLink as={Link} to={`/admin/invoices/${d.invoice.id}`} variant="outline"><FileText />{d.invoice.number}</ButtonLink>
          : <Button variant="outline" loading={busy === 'inv'} onClick={() => act('inv', () => run(api.post(`/admin/orders/${id}/invoice`)))}><FileText />Create invoice</Button>}
        <Tip content="Write the order's dynamic link to an NFC chip"><Button variant="soft" onClick={writeNfc}><Nfc />{o.nfc_written ? 'Re-write NFC' : 'Write NFC'}</Button></Tip>
      </PageHeader>

      {/* workflow stepper */}
      <Card className="mb-6 overflow-hidden">
        <CardBody>
          <div className="flex items-center gap-1 overflow-x-auto pb-2">
            {d.steps.map((s, i) => {
              const I = STEP_ICONS[s] || Clock;
              const done = !terminal && i <= idx;
              const hist = (o.status_history || []).filter((h) => h.status === s).pop();
              return (
                <div key={s} className="flex min-w-24 flex-1 items-center gap-1">
                  <Tip content={hist ? `${d.labels[s]} · ${fmtDateTime(hist.at)}${hist.by ? ` · ${hist.by}` : ''}` : `Move to ${d.labels[s]}`}>
                    <button type="button" disabled={!!busy || i === idx} onClick={() => moveTo(s)} className="group flex flex-col items-center gap-1.5 text-center">
                      <motion.span initial={false} animate={{ scale: i === idx ? 1.1 : 1 }} className={cn('grid size-11 cursor-pointer place-items-center rounded-2xl border-2 transition', done ? 'border-primary bg-primary text-primary-foreground shadow-glow' : 'border-border bg-card text-muted-foreground group-hover:border-primary/50')}>
                        <I className="size-5" />
                      </motion.span>
                      <span className={cn('text-xs font-medium', done ? 'text-foreground' : 'text-muted-foreground')}>{d.labels[s]}</span>
                    </button>
                  </Tip>
                  {i < d.steps.length - 1 && <span className={cn('mb-5 h-0.5 flex-1 rounded-full', !terminal && i < idx ? 'bg-primary' : 'bg-border')} />}
                </div>
              );
            })}
          </div>
          {terminal && <p className="mt-2 rounded-xl bg-danger-soft px-3 py-2 text-sm text-danger">This order is {d.labels[o.order_status].toLowerCase()}.{(d.movements || []).some((m) => m.type === 'return') ? ' The stock it used was returned to inventory.' : ' No stock had been taken for it, so nothing was returned.'}</p>}
          <div className="mt-4 flex flex-wrap items-end gap-2 border-t border-border pt-4">
            <Field label="Note for this step (optional)" className="min-w-56 flex-1"><Input value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Sent for printing at vendor" /></Field>
            {MODULES.inventory && !o.stock_consumed && (
              <Field label="Take stock from" className="w-52"><Select value={vendorId} onChange={setVendorId} placeholder="Main store" options={[{ value: '', label: 'Main store' }, ...d.vendors.map((v) => ({ value: v.id, label: v.name }))]} /></Field>
            )}
            {next && <Button onClick={() => moveTo(next)} loading={busy === next}>Move to {d.labels[next]}</Button>}
            {!terminal && <Button variant="danger-soft" onClick={async () => { if (await confirm({ title: 'Cancel this order?', description: 'Stock taken for it goes back to inventory.', confirmText: 'Cancel order' })) setStatus('cancelled'); }}>Cancel</Button>}
            {o.order_status === 'shipped' && <Button variant="outline" onClick={() => setStatus('returned')}>Mark returned</Button>}
            {terminal && <Button variant="danger-soft" onClick={async () => { if (await confirm({ title: `Delete order ${o.order_number}?`, description: 'The order and everything linked to it (invoice, links, customer account with its profiles, unless the customer has another order) is deactivated. It can be brought back from the Deactivated view.', confirmText: 'Delete order' })) { await run(api.delete(`/admin/orders/${o.id}`)).catch(() => null) && navigate('/admin/orders'); } }}><Trash2 />Delete</Button>}
          </div>
        </CardBody>
      </Card>

      <div className="grid gap-6 xl:grid-cols-[1.4fr_1fr]">
        <div className="space-y-6">
          <Card>
            <CardHeader icon={Package} title="Items" description={o.stock_consumed ? `Stock taken · cost ${rs(o.cost_amount)} · profit ${rs(o.amount - o.tax_amount - o.cost_amount - o.courier_charges)}` : 'Stock is taken from inventory when the order is dispatched'} />
            <CardBody className="p-0">
              <table className="w-full text-sm">
                <tbody className="divide-y divide-border">
                  {items.map((it) => (
                    <tr key={it.id}>
                      <td className="px-5 py-3"><p className="font-medium">{it.name}{it.variant ? ` · ${it.variant}` : ''}</p>{it.customization && <p className="text-xs text-primary">+ customisation {rs(it.customization_price)} / pc</p>}</td>
                      <td className="px-5 py-3 text-right text-muted-foreground">{it.quantity} x {rs(it.unit_price)}</td>
                      <td className="px-5 py-3 text-right font-semibold">{rs(it.total)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <div className="space-y-1 border-t border-border px-5 py-4 text-sm">
                {[['Subtotal', o.subtotal], [discountLabel(o), -o.discount], ['Tax', o.tax_amount], ['Delivery', o.delivery_charges], ['COD charges', o.cod_charges]].filter(([, v]) => Number(v)).map(([k, v]) => <div key={k} className={cn('flex justify-between', v < 0 && 'font-medium text-success')}><span className={v < 0 ? '' : 'text-muted-foreground'}>{k}</span><span>{rs(v)}</span></div>)}
                <div className="flex justify-between pt-1 text-base font-bold"><span>Total</span><span>{rs(o.amount)}</span></div>
              </div>
            </CardBody>
          </Card>

          <div className="grid gap-6 md:grid-cols-2">
          <Card>
            <CardHeader icon={Banknote} title="Payment" />
            <CardBody className="space-y-3">
              <div className="flex items-center justify-between text-sm"><span className="text-muted-foreground">Method</span><span className="font-medium">{paymentLabel(o)}</span></div>
              {Number(o.advance_amount) > 0 && <div className="flex items-center justify-between text-sm"><span className="text-muted-foreground">Advance received</span><span className="font-medium">{rs(o.advance_amount)}{(d.accounts || []).find((a) => a.id === o.advance_account_id) ? ` · ${(d.accounts || []).find((a) => a.id === o.advance_account_id).name}` : ''}</span></div>}
              {o.payment_status !== 'paid' && <div className="flex items-center justify-between text-sm"><span className="text-muted-foreground">Left to pay</span><span className="font-semibold">{rs(remaining)}</span></div>}
              {unpaid && !terminal && <Button size="sm" variant="outline" onClick={() => setPayDlg({ then: null })}><Banknote />Record remaining payment</Button>}
              <div className="flex items-center justify-between text-sm"><span className="text-muted-foreground">Status</span><Select className="w-36" value={o.payment_status} onChange={(v) => patch({ payment_status: v }, 'Payment updated')} options={['pending', 'paid', 'rejected'].map((v) => ({ value: v, label: label(v) }))} /></div>
              {o.is_cod && !terminal && <SwitchRow title="COD settled by courier" description="Leopards has paid this amount to you" checked={o.cod_settled} onChange={(v) => patch({ cod_settled: v }, 'Updated')} />}
            </CardBody>
          </Card>

          <Card>
            <CardHeader title="Internal note" />
            <CardBody><Textarea rows={3} defaultValue={o.admin_note || ''} onBlur={(e) => e.target.value !== (o.admin_note || '') && patch({ admin_note: e.target.value }, 'Note saved')} placeholder="Only visible to staff" /></CardBody>
          </Card>
          </div>
          <div className="grid gap-6 md:grid-cols-2">
          <Card className="md:col-span-2">
            <CardHeader icon={Link2} title={`Dynamic links (${d.links.length})`} description="QR / NFC links of this order. Change their plan, or the destination, any time" />
            <CardBody className="space-y-3">
              {!d.links.length && <p className="text-sm text-muted-foreground">No link yet. One is created when you write the NFC chip.</p>}
              {d.links.filter((l) => l.kind && l.kind !== 'redirect').length > 1 && (
                <div className="flex flex-wrap items-end gap-3 rounded-2xl bg-muted/50 p-3">
                  <Field label="Change the plan of all links" className="min-w-52 flex-1"><Select value={bulkPlan} onChange={setBulkPlan} options={planOpts} placeholder="Choose a plan" /></Field>
                  <Button disabled={!bulkPlan} onClick={async () => { if (await confirm({ title: 'Change the plan of all links?', description: `Every business-card and review link of this order gets ${planOpts.find((x) => x.value === bulkPlan)?.label}. Claimed links count their expiry again from the day they were claimed.`, confirmText: 'Change all', tone: 'primary' })) run(api.patch(`/admin/orders/${d.data.id}/links-plan`, { plan_id: bulkPlan })).then(() => { setBulkPlan(''); load(); }).catch(() => {}); }}>Apply to all</Button>
                </div>
              )}
              {d.links.map((l) => (
                <div key={l.id} className="grid items-center gap-2 rounded-xl border border-border px-3 py-2 text-sm sm:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_auto_auto]">
                  <div className="min-w-0"><span className="block truncate font-mono text-xs">{l.short_url}</span><LinkName link={l} /><span className="block truncate text-xs text-muted-foreground">{l.claimed_email ? `Claimed by ${l.claimed_email}` : 'Not claimed yet'}</span></div>
                  {l.kind && l.kind !== 'redirect' ? <Select aria-label={`Plan of ${l.title || l.short_url}`} value={l.plan_id ? String(l.plan_id) : ''} options={planOpts} placeholder="No plan" allowEmpty={l.kind === 'review'} onChange={(v) => changePlan(l, v)} /> : <span className="text-xs text-muted-foreground">Redirect link (no plan)</span>}
                  <Tip content="Copy"><Button size="icon-sm" variant="ghost" onClick={() => copy(l.short_url)}><Copy /></Button></Tip>
                  <Tip content="Edit destination"><ButtonLink as={Link} size="icon-sm" variant="ghost" to={`/admin/short-links?search=${l.code}`}><Pencil /></ButtonLink></Tip>
                </div>
              ))}
            </CardBody>
          </Card>

          <Card>
            <CardHeader icon={Palette} title="Design" description={o.design_type === 'ai' ? 'Designed by the customer with AI' : o.design_type === 'upload' ? 'Customer uploaded their own design' : 'Standard design'} />
            <CardBody className="space-y-4">
              {(o.design_front || o.design_back) && (
                <div className="grid gap-3 sm:grid-cols-2">
                  {[['Front', o.design_front], ['Back', o.design_back]].filter(([, u]) => u).map(([k, u]) => (
                    <a key={k} href={u} target="_blank" rel="noreferrer" className="group block overflow-hidden rounded-2xl border border-border bg-muted/40 p-2">
                      <img src={u} alt={`${k} design`} className="aspect-[1.586] w-full rounded-xl bg-white object-contain" />
                      <span className="mt-1.5 flex items-center justify-between px-1 text-xs text-muted-foreground">{k}<Download className="size-3.5 opacity-0 transition group-hover:opacity-100" /></span>
                    </a>
                  ))}
                </div>
              )}
              {o.design_file && <ButtonLink href={o.design_file} target="_blank" rel="noreferrer" variant="outline" size="sm"><Upload />Open uploaded design file</ButtonLink>}
              {o.logo && <img src={o.logo} alt="Logo" className="max-h-28 rounded-2xl border border-border" />}
              {(o.design_prompt || o.customer_note) && <div className="rounded-2xl bg-muted/50 p-4 text-sm whitespace-pre-wrap"><p className="mb-1 text-xs font-semibold text-muted-foreground">Customer notes</p>{o.design_prompt || ''}{o.design_prompt && o.customer_note ? '\n\n' : ''}{o.customer_note || ''}</div>}
              {!o.design_front && !o.design_file && !o.design_prompt && !o.customer_note && <p className="text-sm text-muted-foreground">No design files or notes.</p>}
            </CardBody>
          </Card>
          </div>

          <Card>
            <CardHeader icon={MessageCircle} title="WhatsApp / SMS" description="Every step can notify the customer (Settings > WhatsApp & SMS)"
              actions={<Tip content="Send the message for the current step again"><Button size="xs" variant="outline" loading={busy === 'notify'} onClick={() => act('notify', () => run(api.post(`/admin/orders/${id}/notify`, {})))}><MessageCircle />Resend</Button></Tip>} />
            <CardBody className="p-0">
              {!d.messages.length ? <p className="px-5 py-4 text-sm text-muted-foreground">No messages yet.</p> : (
                <ul className="divide-y divide-border">
                  {d.messages.map((m) => (
                    <li key={m.id} className="flex items-start gap-3 px-5 py-3 text-sm">
                      <Badge tone={m.channel === 'whatsapp' ? 'success' : 'info'}>{m.channel === 'whatsapp' ? 'WhatsApp' : 'SMS'}</Badge>
                      <div className="min-w-0 flex-1"><p className="truncate">{m.body}</p><p className="text-xs text-muted-foreground">+{m.to} · {label(m.event)} · {fmtDateTime(m.created_at)}{m.error ? ` · ${m.error}` : ''}</p></div>
                      <StatusBadge value={m.status} />
                    </li>
                  ))}
                </ul>
              )}
            </CardBody>
          </Card>
        </div>

        <div className="space-y-6">
          <Card>
            <CardHeader icon={Phone} title="Customer" />
            <CardBody className="space-y-2.5 text-sm">
              <p className="font-semibold">{o.name}{o.company_name ? ` · ${o.company_name}` : ''}</p>
              {o.phone ? <>
                <a href={`tel:${o.phone}`} className="flex items-center gap-2 hover:text-primary"><Phone className="size-4 text-muted-foreground" />{o.phone}</a>
                <a href={`https://wa.me/${String(o.phone || '').replace(/\D/g, '').replace(/^0/, '92')}`} target="_blank" rel="noreferrer" className="flex items-center gap-2 hover:text-primary"><MessageCircle className="size-4 text-muted-foreground" />Chat on WhatsApp</a>
              </> : <p className="flex items-center gap-2 text-muted-foreground"><Phone className="size-4" />No phone number</p>}
              {o.email && <a href={`mailto:${o.email}`} className="flex items-center gap-2 hover:text-primary"><Mail className="size-4 text-muted-foreground" />{o.email}</a>}
              {(o.address || o.city) ? <p className="flex items-start gap-2"><MapPin className="mt-0.5 size-4 shrink-0 text-muted-foreground" />{[o.address, o.city].filter(Boolean).join(', ')}</p> : <p className="flex items-center gap-2 text-muted-foreground"><MapPin className="size-4" />No address</p>}
              <p className="flex items-center gap-2 border-t border-border pt-2.5 text-muted-foreground"><UserRound className="size-4" />Created by <span className="font-medium text-foreground">{createdBy(o)}</span></p>
              {o.order_source && <p className="flex items-center gap-2 text-muted-foreground"><Globe className="size-4" />Source <span className="font-medium text-foreground">{o.order_source.name}</span></p>}
              {o.organisation_id && <p className="flex items-center gap-2 text-muted-foreground"><Building2 className="size-4" />Organisation <Link to={`/admin/users/${o.organisation_id}`} className="font-medium text-primary hover:underline">{o.organisation?.organisation?.name || 'Open'}</Link></p>}
              {o.guest_customer_id && <p className="flex items-center gap-2 text-muted-foreground"><UserRound className="size-4" />Guest customer <Link to={`/admin/guest-customers/${o.guest_customer_id}`} className="font-medium text-primary hover:underline">journey</Link></p>}
              {o.user && <p className="text-muted-foreground">{o.organisation_id ? 'Contact' : 'Account'}: <Link to={`/admin/users/${o.user.id}`} className="text-primary hover:underline">{o.user.email}</Link></p>}
              {o.vcard && <p className="text-muted-foreground">vCard: <a href={`${settings.app_url}/${o.vcard.url_alias}`} target="_blank" rel="noreferrer" className="text-primary hover:underline">/{o.vcard.url_alias}</a></p>}
            </CardBody>
          </Card>

          {o.fulfilment === 'collection' && (
            <Card className="border-info/30">
              <CardHeader icon={Store} title="Office collection" description="The customer collects this order from the office - no courier needed" />
              <CardBody className="text-sm text-muted-foreground">Move the order to <b className="text-foreground">Delivered</b> when it is collected{o.payment_type === 'collection' ? '; the payment is then marked as paid' : ''}.</CardBody>
            </Card>
          )}
          {o.fulfilment !== 'collection' && !(terminal && !o.tracking_number) && <Card>
            <CardHeader icon={Truck} title="Courier" description={o.courier === 'leopards' ? 'Leopards Courier' : 'Book with Leopards or enter a tracking number'} />
            <CardBody className="space-y-4">
              {o.tracking_number ? (
                <>
                  <div className="flex items-center justify-between rounded-2xl bg-muted/50 p-4">
                    <div><p className="text-xs text-muted-foreground">Tracking number</p><p className="font-mono text-lg font-semibold">{o.tracking_number}</p><p className="text-sm">{o.courier_status || '-'}{o.courier_status_at ? <span className="text-muted-foreground"> · {fmtDateTime(o.courier_status_at)}</span> : null}</p></div>
                    <Tip content="Copy"><Button variant="ghost" size="icon" onClick={() => copy(o.tracking_number)}><Copy /></Button></Tip>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {o.courier === 'leopards' && <Button size="sm" variant="outline" loading={busy === 'track'} onClick={() => act('track', () => run(api.post(`/admin/orders/${id}/courier/track`)))}><RefreshCw />Live status</Button>}
                    {o.courier_slip && <ButtonLink size="sm" variant="outline" href={o.courier_slip} target="_blank" rel="noreferrer"><Printer />Airway bill</ButtonLink>}
                    {o.courier === 'leopards' && o.order_status !== 'delivered' && <Button size="sm" variant="danger-soft" onClick={async () => { if (await confirm({ title: 'Cancel the Leopards booking?', confirmText: 'Cancel booking' })) act('cancel', () => run(api.post(`/admin/orders/${id}/courier/cancel`))); }}>Cancel booking</Button>}
                  </div>
                  {o.courier_history?.length > 0 && (
                    <ol className="relative ml-2 space-y-3 border-l border-border pl-5 text-sm">
                      {[...o.courier_history].reverse().slice(0, 12).map((h, i) => (
                        <li key={i}><span className={cn('absolute -left-1.5 mt-1 size-3 rounded-full border-2 border-card', i === 0 ? 'bg-primary' : 'bg-border')} /><p className="font-medium">{h.status}</p><p className="text-xs text-muted-foreground">{h.at}{h.reason ? ` · ${h.reason}` : ''}</p></li>
                      ))}
                    </ol>
                  )}
                </>
              ) : (
                <>
                  <Field label="Destination city (Leopards)" hint={cities === null ? 'Click to load the Leopards city list' : undefined}>
                    <div onFocusCapture={loadCities} onPointerDown={loadCities}>
                      <Select value={o.courier_city_id || ''} onChange={(v) => patch({ courier_city_id: v, city: cities?.find((c) => c.id === v)?.name || o.city }, 'City saved')} placeholder={o.city || 'Select city'} options={(cities || []).filter((c) => c.destination).map((c) => ({ value: c.id, label: c.name }))} />
                    </div>
                  </Field>
                  <Button className="w-full" loading={busy === 'book'} onClick={() => act('book', () => run(api.post(`/admin/orders/${id}/courier/book`, { stock_vendor_id: vendorId || undefined })))}><Truck />Book with Leopards &amp; dispatch</Button>
                  <ManualTracking onSave={(t, c) => patch({ tracking_number: t, courier: c || 'other' }, 'Tracking saved')} />
                </>
              )}
              <Field label="Courier charges (for profit)" hint="Filled from Leopards when available">
                <Input type="number" min="0" defaultValue={o.courier_charges} onBlur={(e) => Number(e.target.value) !== Number(o.courier_charges) && patch({ courier_charges: e.target.value }, 'Charges saved')} />
              </Field>
            </CardBody>
          </Card>}

          {d.movements.length > 0 && (
            <Card>
              <CardHeader icon={Boxes} title="Stock movements" />
              <CardBody className="space-y-1.5 text-sm">
                {d.movements.map((m) => <div key={m.id} className="flex justify-between"><span>{m.item?.name} <span className="text-muted-foreground">@ {m.location?.name || 'Main store'}</span></span><span className={Number(m.quantity) < 0 ? 'text-danger' : 'text-success'}>{Number(m.quantity) > 0 ? '+' : ''}{Number(m.quantity)}</span></div>)}
              </CardBody>
            </Card>
          )}
        </div>
      </div>
    </>
  );
}

function ManualTracking({ onSave }) {
  const [t, setT] = useState('');
  const [c, setC] = useState('');
  return (
    <div className="rounded-2xl border border-dashed border-border p-3">
      <p className="mb-2 text-xs font-medium text-muted-foreground">Other courier / manual</p>
      <div className="flex gap-2"><Input value={c} onChange={(e) => setC(e.target.value)} placeholder="Courier" className="w-28" /><Input value={t} onChange={(e) => setT(e.target.value)} placeholder="Tracking no." /><Button variant="outline" onClick={() => t && onSave(t, c)} disabled={!t}>Save</Button></div>
    </div>
  );
}

/* ================================================================ products */
/** what a product is sold as: decides the order type on the New order page */
const PRODUCT_KINDS = [
  { value: 'nfc_profile', label: 'NFC Business Card' }, { value: 'blank_card', label: 'Blank NFC card / tag' }, { value: 'printing', label: 'Printing only' }, { value: 'reprint', label: 'Card reprinting (metal / wood / PVC)' },
  { value: 'digital', label: 'Digital profile' }, { value: 'plan', label: 'Plan only (renewal / upgrade)' }, { value: 'social_static', label: 'Social card: static link' }, { value: 'social_dynamic', label: 'Social card: dynamic link' },
  { value: 'social_profile', label: 'Social profile (all-in-one)' }, { value: 'contact_tag', label: 'Car contact tag (number hidden)' }, { value: 'airport_tag', label: 'Airport tag (luggage)' },
];
const KIND_LABEL = Object.fromEntries(PRODUCT_KINDS.map((k) => [k.value, k.label]));
const blankProduct = { product_kind: '', order_source_id: '', discount_type: 'fixed', discount_value: '', plan_id: '', name: '', category: '', sku: '', price: '', compare_price: '', customization_price: 0, size_label: '', short_description: '', description: '', variants: [], featured: false, show_in_shop: true, status: true, sort: 0, weight_grams: 50, extra_cost: 0, track_stock: true, manage_stock: false, stock_qty: 0, low_stock_threshold: 2, allow_backorder: false, front_image: null, back_image: null };

/** same rules as the server (services/stock.js): what a product shows in the list */
export function stockInfo(p) {
  if (!p.manage_stock) return null;
  const vs = p.variants || []; const low = Number(p.low_stock_threshold) || 0;
  const seen = new Set(); // variations of one group ("Black / Ultra", "Black / Pro") are one stock: count it once
  const qs = vs.length ? vs.filter((v) => { if (!v.group) return true; if (seen.has(v.group)) return false; seen.add(v.group); return true; }).map((v) => Number(v.stock) || 0) : [Number(p.stock_qty) || 0];
  const total = qs.reduce((a, b) => a + b, 0);
  const status = qs.every((q) => q <= 0) ? 'out' : qs.some((q) => q > 0 && q <= low) ? 'low' : 'in';
  return { total, status };
}
const STOCK_TONE = { in: 'success', low: 'warning', out: 'danger', backorder: 'warning' };
const STOCK_LABEL = { in: 'In stock', low: 'Low stock', out: 'Out of stock', backorder: 'On backorder' };
/** every combination of the attributes: [[Black, White], [PVC, Metal]] -> Black / PVC, Black / Metal, White / PVC, White / Metal */
/** every combination as a list of values: [[Black, White], [Ultra, Pro]] -> [Black, Ultra], [Black, Pro], ... */
const comboParts = (lists) => lists.reduce((acc, vals) => acc.flatMap((a) => vals.map((v) => [...a, v])), [[]]);
const combos = (lists) => comboParts(lists).map((x) => x.join(' / '));
/** an attribute holds physical stock unless it is a plan (the plan is not a thing on a shelf) */

export function Products() {
  const [rows, setRows] = useState(null);
  const [q, setQ] = useState('');
  const [editing, setEditing] = useState(null);
  const [costing, setCosting] = useState(null);
  const [stocking, setStocking] = useState(null);
  const [page, setPage] = useState(1);
  const [source, setSource] = useState('');
  const [visibility, setVisibility] = useState('');
  const [meta, setMeta] = useState(null);
  const [totals, setTotals] = useState({ all: 0, shop: 0, synced: 0 });
  // the catalogue is paged and filtered on the server: a few hundred synced products must not load as one long page
  const load = () => api.get('/admin/nfc-cards', { params: { page, per_page: 24, search: q.replace(/['";`\\<>]|--/g, ' ').trim() || undefined, source: source || undefined, visibility: visibility || undefined } }).then(({ data }) => {
    if (!data.data.length && data.meta.last_page < page) { setPage(data.meta.last_page); return; }
    setRows(data.data); setMeta(data.meta); setTotals(data.totals || totals);
  }).catch(() => setRows([]));
  useEffect(() => { load(); }, [page, q, source, visibility]); // eslint-disable-line
  useEffect(() => { setPage(1); }, [q, source, visibility]);
  const toggle = async (p, k, v) => { setRows((r) => r.map((x) => (x.id === p.id ? { ...x, [k]: v } : x))); await run(api.put(`/admin/nfc-cards/${p.id}`, { [k]: v })).catch(load); };  // only the switch is sent: a stale copy must never overwrite the stock
  const remove = async (p) => { if (await confirm({ title: `Delete ${p.name}?` })) { await run(api.delete(`/admin/nfc-cards/${p.id}`)).catch(() => {}); load(); } };
  const shown = rows || [];
  return (
    <>
      <PageHeader title="Products" description="What you sell. These are the products you pick on the New order page.">
        <SearchInput value={q} onChange={setQ} placeholder="Search name, SKU or category..." />
        <Button onClick={() => setEditing(blankProduct)}><Plus />Add product</Button>
      </PageHeader>
      <Card>
        <DataTable loading={!rows} rows={shown} empty={<EmptyState icon={Package} title="No products" description="Add your products here. They are what you pick on the New order page." action={<Button onClick={() => setEditing(blankProduct)}><Plus />Add product</Button>} />} columns={[
          { key: 'name', label: 'Product', render: (p) => (
            <div className="flex min-w-0 items-center gap-3">
              <span className="grid size-11 shrink-0 place-items-center overflow-hidden rounded-xl bg-muted">{p.front_image ? <img src={p.front_image} alt="" loading="lazy" className="size-full object-cover" /> : <Nfc className="size-5 text-muted-foreground" />}</span>
              <div className="min-w-0"><p className="truncate font-medium">{p.name}</p><p className="truncate text-xs text-muted-foreground">{[p.category, p.sku].filter(Boolean).join(' · ') || '-'}</p></div>
            </div>) },
          { key: 'price', label: 'Price', render: (p) => (
            <div><span className="font-semibold">{p.variants?.length ? 'From ' : ''}{rs(p.price)}</span></div>) },
          { key: 'stock', label: 'Stock', render: (p) => { const si = stockInfo(p); return si ? (<button type="button" className="cursor-pointer text-left" onClick={() => setStocking(p)}><Badge tone={STOCK_TONE[si.status]}>{STOCK_LABEL[si.status]}</Badge><p className="mt-0.5 text-xs text-muted-foreground tabular-nums">{si.total} piece{si.total === 1 ? '' : 's'}{p.variants?.length ? ` · ${p.variants.length} variations` : ''}</p></button>) : <span className="text-xs text-muted-foreground">{p.variants?.length ? `${p.variants.length} variations · ` : ''}Not tracked</span>; } },
          { key: 'active', label: 'Active', render: (p) => <Tip content={p.status ? 'Can be ordered' : 'Hidden from orders'}><span><Switch size="sm" checked={!!p.status} onChange={(v) => toggle(p, 'status', v)} /></span></Tip> },
          { key: 'actions', label: '', align: 'right', render: (p) => (
            <div className="flex justify-end gap-0.5">
              {p.manage_stock && <Tip content="Stock: add, remove, history"><Button size="icon-sm" variant="ghost" onClick={() => setStocking(p)}><Boxes /></Button></Tip>}
              {MODULES.inventory && <Tip content="Costing: inventory components + printing cost"><Button size="icon-sm" variant="ghost" onClick={() => setCosting(p)}><Calculator /></Button></Tip>}
              <Tip content="Edit"><Button size="icon-sm" variant="ghost" onClick={() => setEditing(p)}><Pencil /></Button></Tip>
              <Tip content="Delete"><Button size="icon-sm" variant="ghost" onClick={() => remove(p)}><Trash2 /></Button></Tip>
            </div>) },
        ]} />
      </Card>
      {meta && meta.last_page > 1 && <Card className="mt-5"><Pagination meta={meta} onPage={(n) => { setPage(n); window.scrollTo({ top: 0, behavior: 'smooth' }); }} /></Card>}
      {editing && <ProductForm product={editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); load(); }} />}
      {stocking && <StockDialog product={stocking} onClose={() => setStocking(null)} onChanged={load} />}
      {costing && <ProductCosting product={costing} onClose={() => setCosting(null)} onSaved={load} />}
    </>
  );
}

function ProductForm({ product, onClose, onSaved }) {
  const form = useForm({ ...blankProduct, ...product, variants: (product.variants || []).map((x) => ({ ...x, price: x.price ?? (Number(product.price || 0) + Number(x.price_delta || 0)) })) });
  const [busy, setBusy] = useState(false);
  const [cats, setCats] = useState([]);
  const [plans, setPlans] = useState([]);
  const [attrs, setAttrs] = useState([]);
  useEffect(() => { api.get('/admin/product-categories', { params: { all: 1 } }).then(({ data }) => setCats(data.data.filter((c) => c.status).map((c) => ({ value: c.name, label: c.name })))).catch(() => {}); }, []);
  const v = form.values;
  const hasVars = v.variants.length > 0;
  const save = async () => {
    const clean = v.variants.filter((x) => String(x.name || '').trim());
    if (clean.some((x) => x.price === '' || x.price === undefined || Number(x.price) < 0)) { toast.error('Enter the price of every variation'); return; }
    setBusy(true);
    // images are uploaded after the product is saved (they need its id); _file / _remove are only for this form
    const body = { ...v, price: clean.length ? Math.min(...clean.map((x) => Number(x.price))) : v.price, variants: JSON.stringify(clean.map(({ _file, _remove, ...x }) => x)) };
    for (const k of ['front_image', 'back_image']) if (!(body[k] instanceof File)) delete body[k];
    for (const k of ['id', 'created_at', 'updated_at', 'components', 'images', 'slug', 'plan']) delete body[k];
    try {
      const out = await run(product.id ? api.put(`/admin/nfc-cards/${product.id}`, toFormData(body)) : api.post('/admin/nfc-cards', toFormData(body)));
      const pid = product.id || out?.data?.id;
      for (const x of clean) {
        const name = String(x.name).trim();
        if (pid && x._file) { const f = new FormData(); f.append('variant', name); f.append('image', x._file); await api.post(`/admin/nfc-cards/${pid}/variant-image`, f).catch((e) => toast.error(`${name}: ${e.message}`)); }
        else if (pid && x._remove && x.image) await api.delete(`/admin/nfc-cards/${pid}/variant-image`, { params: { variant: name } }).catch(() => {});
      }
      onSaved();
    } catch (e) { form.setErrors(e.errors || {}); } finally { setBusy(false); }
  };
  const valuesOf = (a) => a.values.split(',').map((x) => x.trim()).filter(Boolean);
  const generate = () => {
    const used = attrs.filter((a) => valuesOf(a).length);
    if (!used.length) return;
    const names = combos(used.map(valuesOf));
    const have = new Map(v.variants.map((x) => [x.name.toLowerCase(), x]));
    const made = names.map((name) => have.get(name.toLowerCase()) || { name, price: v.price || '', stock: 0 });
    form.set('variants', made.concat(v.variants.filter((x) => !names.some((n) => n.toLowerCase() === x.name.toLowerCase()))));
    form.set('manage_stock', true);
    toast.success(`${made.length} variations ready. Write the price and quantity of each. Plans are priced separately, on the order.`);
  };
  const addVariation = () => { form.set('variants', [...v.variants, { name: '', price: v.price || '', stock: 0 }]); form.set('manage_stock', true); };
  /** the quantity belongs to the whole group of variations that are the same physical piece */
  const setStock = (i, val) => form.set('variants', v.variants.map((x, j) => (j === i || (v.variants[i].group && x.group === v.variants[i].group) ? { ...x, stock: val } : x)));
  const setVar = (i, k, val) => form.set('variants', v.variants.map((x, j) => (j === i ? { ...x, [k]: val } : x)));
  const grid = 'sm:grid-cols-[3rem_1fr_7rem_5.5rem_2.5rem]';
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()} size="xl" icon={Package} title={product.id ? `Edit ${product.name}` : 'New product'}
      footer={<><Button variant="outline" onClick={onClose}>Cancel</Button><Button onClick={save} loading={busy}>Save product</Button></>}>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Name" required error={form.errors.name} className="sm:col-span-2"><Input {...form.input('name')} /></Field>
        <Field label="Category" hint={cats.length ? undefined : 'No categories yet. Add them under Sales > Categories.'}><Select value={v.category} onChange={(x) => form.set('category', x)} allowEmpty placeholder="Choose a category" options={cats} /></Field>
        {!hasVars
          ? <Field label="Price (Rs)" required error={form.errors.price}><Input {...form.input('price')} type="number" min="0" /></Field>
          : <Field label="Price" hint="Each variation has its own price below"><Input readOnly value={`From Rs ${Math.min(...v.variants.map((x) => Number(x.price) || 0)).toLocaleString('en-US')}`} /></Field>}
        <div className="space-y-3 rounded-2xl border border-border p-4 sm:col-span-2">
          <div><p className="text-sm font-semibold">Inventory</p><p className="text-xs text-muted-foreground">Count the pieces you have. Orders take them off, a cancelled order gives them back.</p></div>
          <SwitchRow title="Manage stock" description={hasVars ? 'Each variation below has its own quantity' : 'Track the quantity of this product'} {...{ checked: !!v.manage_stock, onChange: (x) => form.set('manage_stock', x) }} />
          {v.manage_stock && (
            <div className="grid gap-3 sm:grid-cols-3">
              {!hasVars && <Field label="Quantity in stock"><Input type="number" value={v.stock_qty} onChange={(e) => form.set('stock_qty', e.target.value)} /></Field>}
              <Field label="Low stock at" hint="Shown as low when this many are left"><Input type="number" min="0" value={v.low_stock_threshold} onChange={(e) => form.set('low_stock_threshold', e.target.value)} /></Field>
            </div>
          )}
        </div>
        <div className="space-y-3 rounded-2xl border border-border p-4 sm:col-span-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div><p className="text-sm font-semibold">Variations</p><p className="text-xs text-muted-foreground">Sizes, colours, materials. Each one has its own price and quantity; the SKU is written for you. Plans are priced separately, on the order.</p></div>
            <Button size="xs" variant="soft" onClick={addVariation}><Plus />Add variation</Button>
          </div>
          <div className="space-y-2 rounded-xl bg-muted/40 p-3">
            <p className="text-xs font-medium text-muted-foreground">Make them from attributes: give each attribute its values, separated by commas</p>
            {attrs.map((a, i) => (
              <div key={i} className="flex gap-2">
                <Input className="w-36 shrink-0" value={a.name} onChange={(e) => setAttrs(attrs.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))} placeholder="Colour" aria-label="Attribute" />
                <Input value={a.values} onChange={(e) => setAttrs(attrs.map((x, j) => (j === i ? { ...x, values: e.target.value } : x)))} placeholder="Black, Gold, Silver" aria-label="Values" />
                <Button variant="ghost" size="icon" onClick={() => setAttrs(attrs.filter((_, j) => j !== i))} aria-label="Remove attribute"><Trash2 /></Button>
              </div>
            ))}
            <div className="flex flex-wrap gap-2">
              <Button size="xs" variant="outline" onClick={() => setAttrs([...attrs, { name: '', values: '' }])}><Plus />Add attribute</Button>
              <Button size="xs" onClick={generate} disabled={!attrs.some((a) => valuesOf(a).length)}>Make variations</Button>
            </div>
          </div>
          {form.errors.variants && <p className="text-sm text-danger">{form.errors.variants}</p>}
          {hasVars && (
            <div className="space-y-2">
              <div className={cn('hidden gap-2 px-1 text-xs font-medium text-muted-foreground sm:grid', grid)}><span>Image</span><span>Variation</span><span>Price (Rs)</span><span>Qty</span><span /></div>
              {v.variants.map((x, i) => (
                <div key={i} className={cn('grid gap-2 sm:items-center', grid)}>
                  <div className="relative size-12">
                    <label className="grid size-12 cursor-pointer place-items-center overflow-hidden rounded-xl border border-dashed border-border bg-muted/40 text-muted-foreground hover:border-primary" title="Image of this variation">
                      {x._file || (x.image && !x._remove) ? <img src={x._file ? URL.createObjectURL(x._file) : x.image} alt="" className="size-full object-cover" /> : <Upload className="size-4" />}
                      <input type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" aria-label={`Image of ${x.name || 'variation'}`} onChange={async (e) => { const f = await editImage(e.target.files?.[0], { aspect: 1 }); if (f) { if (f.size > 4 * 1024 * 1024) toast.error('The image is over 4 MB'); else form.set('variants', v.variants.map((y, j) => (j === i ? { ...y, _file: f, _remove: false } : y))); } e.target.value = ''; }} />
                    </label>
                    {(x._file || (x.image && !x._remove)) && <button type="button" onClick={() => form.set('variants', v.variants.map((y, j) => (j === i ? { ...y, _file: undefined, _remove: !!y.image } : y)))} className="absolute -top-1.5 -right-1.5 grid size-5 cursor-pointer place-items-center rounded-full bg-danger text-white" aria-label="Remove image"><X className="size-3" /></button>}
                  </div>
                  <div className="min-w-0">
                    <Input value={x.name} onChange={(e) => setVar(i, 'name', e.target.value)} placeholder="e.g. Black / PVC" aria-label="Variation" />
                    {x.sku && <p className="mt-0.5 truncate px-1 font-mono text-[11px] text-muted-foreground">SKU {x.sku}</p>}
                  </div>
                  <Input type="number" min="0" value={x.price ?? ''} onChange={(e) => setVar(i, 'price', e.target.value)} placeholder="Price" aria-label="Price" />
                  {x.group && v.variants.findIndex((y) => y.group === x.group) !== i
                    ? <p className="px-1 text-xs text-muted-foreground" title="Shares the quantity of the first one">= {x.group} ({x.stock ?? 0})</p>
                    : <div><Input type="number" min="0" value={x.stock ?? 0} onChange={(e) => (x.group ? setStock(i, e.target.value) : setVar(i, 'stock', e.target.value))} aria-label="Quantity" />{x.group && <p className="mt-0.5 px-1 text-[11px] text-muted-foreground">all {x.group}</p>}</div>}
                  <Button variant="ghost" size="icon" onClick={() => form.set('variants', v.variants.filter((_, j) => j !== i))} aria-label="Remove variation"><Trash2 /></Button>
                </div>
              ))}
            </div>
          )}
        </div>
        <Field label="Customisation price" hint="0 = not offered"><Input {...form.input('customization_price')} type="number" min="0" /></Field>
        <Field label="Sort order"><Input {...form.input('sort')} type="number" /></Field>
        <Field label="Image" className="sm:col-span-2"><ImageUpload value={v.front_image} onChange={(f) => form.set('front_image', f)} /></Field>
        <div className="sm:col-span-2"><SwitchRow title="Active" description="Inactive products cannot be ordered" {...{ checked: v.status, onChange: (x) => form.set('status', x) }} /></div>
      </div>
    </Dialog>
  );
}

/** add or remove pieces (or count them again), and the history of every change */
function StockDialog({ product, onClose, onChanged }) {
  const [p, setP] = useState(product);
  const [log, setLog] = useState(null);
  const vs = p.variants || [];
  const [variant, setVariant] = useState(vs[0]?.name || '');
  const [mode, setMode] = useState('add');
  const [n, setN] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const loadLog = () => api.get(`/admin/nfc-cards/${p.id}/stock-log`).then(({ data }) => setLog(data.data)).catch(() => setLog([]));
  useEffect(() => { loadLog(); }, []); // eslint-disable-line
  const current = vs.length ? Number(vs.find((x) => x.name === variant)?.stock) || 0 : Number(p.stock_qty) || 0;
  const save = async () => {
    if (n === '' || Number.isNaN(Number(n))) { toast.error('Enter a number'); return; }
    setBusy(true);
    try {
      const body = { variant, note, ...(mode === 'set' ? { set: Number(n) } : { change: mode === 'remove' ? -Math.abs(Number(n)) : Math.abs(Number(n)) }) };
      const { data } = await api.post(`/admin/nfc-cards/${p.id}/stock`, body);
      setP((x) => ({ ...x, stock_qty: data.data.stock_qty, variants: data.data.variants })); setN(''); setNote(''); toast.success('Stock updated'); loadLog(); onChanged();
    } catch (e) { toast.error(e.message); } finally { setBusy(false); }
  };
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()} size="lg" icon={Boxes} title={`Stock: ${p.name}`} description="Orders take pieces off by themselves. Use this when you receive new pieces, lose some or count the shelf.">
      <div className="space-y-4">
        {vs.length > 0 && <Field label="Variation"><Select value={variant} onChange={setVariant} options={vs.filter((x, i) => !x.group || vs.findIndex((y) => y.group === x.group) === i).map((x) => ({ value: x.name, label: `${x.group || x.name} (${Number(x.stock) || 0} in stock)` }))} /></Field>}
        <div className="flex flex-wrap items-end gap-3">
          <Segmented id="stk-mode" value={mode} onChange={setMode} options={[{ value: 'add', label: 'Add' }, { value: 'remove', label: 'Remove' }, { value: 'set', label: 'Count' }]} />
          <Field label={mode === 'set' ? 'Pieces on the shelf' : 'Pieces'} hint={`Now ${current}`} className="w-40"><Input type="number" min="0" value={n} onChange={(e) => setN(e.target.value)} /></Field>
          <Field label="Note" className="min-w-40 flex-1"><Input value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. New delivery" maxLength={200} /></Field>
          <Button onClick={save} loading={busy}>Save</Button>
        </div>
        <div>
          <p className="mb-2 text-sm font-semibold">History</p>
          {!log ? <Skeleton className="h-24 rounded-xl" /> : !log.length ? <p className="text-sm text-muted-foreground">No changes yet.</p> : (
            <ul className="max-h-64 divide-y divide-border overflow-auto rounded-xl border border-border text-sm">
              {log.map((x) => (
                <li key={x.id} className="flex items-center justify-between gap-3 px-3 py-2">
                  <span className="min-w-0"><span className="font-medium">{x.variant ? `${x.variant} · ` : ''}{x.reason === 'order' ? `Order ${x.nfc_order?.order_number || ''}` : x.reason === 'cancel' ? `Back from ${x.nfc_order?.order_number || 'order'}` : x.reason === 'set' ? 'Counted' : 'Adjusted'}</span><span className="block truncate text-xs text-muted-foreground">{[x.note, x.creator && `${x.creator.first_name} ${x.creator.last_name}`.trim(), new Date(x.created_at).toLocaleString()].filter(Boolean).join(' · ')}</span></span>
                  <span className="shrink-0 tabular-nums"><b className={x.change < 0 ? 'text-danger' : 'text-success'}>{x.change > 0 ? '+' : ''}{x.change}</b> <span className="text-muted-foreground">→ {x.balance}</span></span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </Dialog>
  );
}

function ProductCosting({ product, onClose, onSaved }) {
  const [items, setItems] = useState([]);
  const [rows, setRows] = useState(null);
  const [extra, setExtra] = useState(product.extra_cost || 0);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    api.get('/admin/inventory/items').then(({ data }) => setItems(data.data));
    api.get(`/admin/nfc-cards/${product.id}/components`).then(({ data }) => setRows(data.data.map((c) => ({ inventory_item_id: c.inventory_item_id, quantity: Number(c.quantity) }))));
  }, [product.id]);
  const cost = useMemo(() => (rows || []).reduce((a, r) => a + Number(r.quantity || 0) * Number(items.find((i) => i.id === Number(r.inventory_item_id))?.purchase_price || 0), 0) + Number(extra || 0), [rows, items, extra]);
  const margin = Number(product.price) - cost;
  const save = async () => { setBusy(true); try { await run(api.put(`/admin/nfc-cards/${product.id}/components`, { components: rows, extra_cost: extra })); onSaved(); onClose(); } catch { /* toast */ } finally { setBusy(false); } };
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()} size="lg" icon={Calculator} title={`Costing · ${product.name}`} description="Inventory items used per unit (average landed cost) plus printing / labour. Drives stock deduction and profit analytics."
      footer={<><Button variant="outline" onClick={onClose}>Cancel</Button><Button onClick={save} loading={busy}>Save costing</Button></>}>
      {!rows ? <Skeleton className="h-40" /> : (
        <div className="space-y-3">
          {rows.map((r, i) => {
            const it = items.find((x) => x.id === Number(r.inventory_item_id));
            return (
              <div key={i} className="flex items-center gap-2">
                <Select className="flex-1" value={r.inventory_item_id} onChange={(val) => setRows(rows.map((x, j) => (j === i ? { ...x, inventory_item_id: val } : x)))} placeholder="Inventory item" options={items.map((x) => ({ value: x.id, label: `${x.name} · ${rs(x.purchase_price)}/${x.unit} · ${x.stock} in stock` }))} />
                <Input type="number" step="0.01" min="0" className="w-24" value={r.quantity} onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, quantity: e.target.value } : x)))} aria-label="Quantity per unit" />
                <span className="w-24 text-right text-sm text-muted-foreground">{rs(Number(r.quantity) * Number(it?.purchase_price || 0))}</span>
                <Button variant="ghost" size="icon" onClick={() => setRows(rows.filter((_, j) => j !== i))}><Trash2 /></Button>
              </div>
            );
          })}
          <Button size="sm" variant="soft" onClick={() => setRows([...rows, { inventory_item_id: '', quantity: 1 }])}><Plus />Add component</Button>
          <Field label="Printing / labour cost per unit (Rs)" hint="e.g. the vendor's printing rate"><Input type="number" min="0" value={extra} onChange={(e) => setExtra(e.target.value)} /></Field>
          <div className="grid grid-cols-3 gap-3 rounded-2xl bg-muted/50 p-4 text-center text-sm">
            <div><p className="text-xs text-muted-foreground">Unit cost</p><p className="text-lg font-bold">{rs(cost)}</p></div>
            <div><p className="text-xs text-muted-foreground">Sale price</p><p className="text-lg font-bold">{rs(product.price)}</p></div>
            <div><p className="text-xs text-muted-foreground">Margin</p><p className={cn('text-lg font-bold', margin >= 0 ? 'text-success' : 'text-danger')}>{rs(margin)} <span className="text-xs">({product.price > 0 ? Math.round((margin / product.price) * 100) : 0}%)</span></p></div>
          </div>
        </div>
      )}
    </Dialog>
  );
}


/* ================================================================ order sources: see OrderSources.jsx */
export { OrderSources } from './OrderSources';
