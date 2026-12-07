import { useState } from 'react';
import { toast } from 'sonner';
import { CalendarClock, Check, X, Eye, Nfc, Paperclip, Receipt, Banknote, ArrowLeftRight, Network, Wallet, Package } from 'lucide-react';
import api from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { fmtDate, fmtDateTime, money, label, fullName } from '@/lib/format';
import { PageHeader, TableCard, DataTable, SearchInput, FilterSelect, Action, Actions, Dialog, Button, Field, Input, Textarea, Badge, StatusBadge, UserCell, EmptyState, Select, useList, run, confirm, promptText } from '@/components/ui';

const statusOpts = (arr) => arr.map((v) => ({ value: v, label: label(v) }));
const Detail = ({ rows }) => (
  <dl className="divide-y divide-border rounded-2xl border border-border">
    {rows.filter((r) => r && r[1] !== undefined && r[1] !== null && r[1] !== '' && r[1] !== false).map(([k, v]) => <div key={k} className="grid grid-cols-3 gap-4 px-4 py-3 text-sm"><dt className="text-muted-foreground">{k}</dt><dd className="col-span-2 break-words whitespace-pre-wrap">{v || '-'}</dd></div>)}
  </dl>
);

/* --------------------------------------------------------- subscriptions */
export function Subscriptions() {
  const list = useList('/admin/subscriptions');
  const [edit, setEdit] = useState(null);
  const save = async () => { await run(api.put(`/admin/subscriptions/${edit.id}`, edit)).then(() => { setEdit(null); list.reload(); }).catch(() => {}); };
  const add = (years) => setEdit((e) => { const [y, m, dd] = (e.ends_at || new Date().toISOString().slice(0, 10)).split('-').map(Number); const d = new Date(Date.UTC(y + years, m - 1, dd)); return { ...e, ends_at: d.toISOString().slice(0, 10) }; });
  return (
    <>
      <PageHeader title="Subscriptions" description="Plans subscribed by users. You can extend or shorten any subscription. A Pending subscription is waiting for its payment to be approved: until then the user keeps the plan they run now, including a plan from an activation link." />
      <TableCard title="Subscribed user plans" list={list} toolbar={<>
        <FilterSelect value={list.params.status} onChange={(v) => list.set({ status: v })} placeholder="All statuses" options={statusOpts(['active', 'inactive', 'pending'])} />
        <SearchInput value={list.params.search} onChange={(search) => list.set({ search })} placeholder="Search user..." />
      </>}>
        <DataTable loading={list.loading} rows={list.rows} empty={<EmptyState icon={Receipt} title="No subscriptions" />} columns={[
          { key: 'user', label: 'User', render: (s) => <UserCell user={s.user} /> },
          { key: 'plan', label: 'Plan', render: (s) => <div><p className="font-medium">{s.plan?.name}</p><p className="text-xs text-muted-foreground">{label(s.plan_frequency)}</p></div> },
          { key: 'amt', label: 'Paid', render: (s) => <div><p className="font-semibold">{money(s.payable_amount, s.plan?.currency)}</p>{Number(s.discount) > 0 && <p className="text-xs text-success">-{money(s.discount, s.plan?.currency)} coupon</p>}</div> },
          { key: 'type', label: 'Method', render: (s) => <Badge tone="outline">{label(s.payment_type || '-')}</Badge> },
          { key: 'period', label: 'Period', render: (s) => <div className="text-xs"><p>{s.starts_at ? fmtDate(s.starts_at) : <span className="text-muted-foreground">Starts on approval</span>}</p><p className="text-muted-foreground">→ {fmtDate(s.ends_at)}{s.trial_ends_at && ' (trial)'}</p></div> },
          { key: 'status', label: 'Status', render: (s) => (s.status === 'active' && new Date(s.ends_at) < new Date() ? <StatusBadge value="expired" /> : <StatusBadge value={s.status} />) },
          { key: '_a', label: '', className: 'text-right', render: (s) => <Actions><Action icon={CalendarClock} label="Change end date" tone="info" onClick={() => setEdit({ id: s.id, name: fullName(s.user), plan: s.plan?.name, ends_at: String(s.ends_at).slice(0, 10), notes: s.notes || '' })} /></Actions> },
        ]} />
      </TableCard>
      <Dialog open={!!edit} onOpenChange={(o) => !o && setEdit(null)} icon={CalendarClock} title="Change subscription end date" description={edit && `${edit.name} · ${edit.plan}`}
        footer={<><Button variant="outline" onClick={() => setEdit(null)}>Cancel</Button><Button onClick={save} disabled={!edit?.ends_at || edit.ends_at < new Date().toISOString().slice(0, 10)}>Save</Button></>}>
        {edit && (
          <div className="space-y-4">
            <Field label="End date" hint="A plan always has an end date. It cannot be left empty: use End today to stop it now, or the buttons below to extend it." error={edit.ends_at && edit.ends_at < new Date().toISOString().slice(0, 10) ? 'The end date cannot be in the past' : undefined}><Input type="date" min={new Date().toISOString().slice(0, 10)} value={edit.ends_at} onChange={(e) => setEdit({ ...edit, ends_at: e.target.value })} /></Field>
            <div className="flex flex-wrap gap-2"><Button size="sm" variant="outline" onClick={() => setEdit({ ...edit, ends_at: new Date().toISOString().slice(0, 10) })}>End today</Button>{[1, 2, 3, 5].map((y) => <Button key={y} size="sm" variant="soft" onClick={() => add(y)}>+{y} year{y > 1 ? 's' : ''}</Button>)}</div>
            <Field label="Notes"><Textarea rows={2} value={edit.notes} onChange={(e) => setEdit({ ...edit, notes: e.target.value })} /></Field>
          </div>
        )}
      </Dialog>
    </>
  );
}

/* ---------------------------------------------------------- cash payments */
const txMoney = (t) => money(t.amount, t.subscription?.plan?.currency);
/** opens the invoice of a subscription payment (made on first view) */
const openInvoice = async (t) => {
  const win = window.open('', '_blank'); // opened first, in the click, so the browser does not block it as a pop-up
  try {
    const { data } = await api.post(`/admin/transactions/${t.id}/invoice-link`);
    if (win && data?.url) { win.opener = null; win.location.href = data.url; } else if (data?.url) window.location.href = data.url;
  } catch (e) { win?.close(); toast.error(e.message || 'Could not open the invoice'); }
};
function TransactionView({ t, onClose }) {
  return (
    <Dialog open={!!t} onOpenChange={(o) => !o && onClose()} icon={Receipt} title={t ? `Transaction #${String(t.id).padStart(6, '0')}` : ''} description={t && label(t.purpose)}
      footer={<><Button variant="outline" onClick={onClose}>Close</Button>{t?.purpose === 'subscription' && <Button onClick={() => openInvoice(t)}><Receipt />View invoice</Button>}</>}>
      {t && <Detail rows={[['User', `${fullName(t.user)} (${t.user?.email || '-'})`], ['Plan', t.subscription?.plan?.name], ['Amount', txMoney(t)], ['Gateway', label(t.type)], ['Status', label(t.status)], ['Gateway reference', t.transaction_id], ['Notes', t.notes], ['Receipt', t.attachment && <a href={t.attachment} target="_blank" rel="noreferrer" className="text-primary hover:underline">Open receipt</a>], ['Created', fmtDateTime(t.created_at)]]} />}
    </Dialog>
  );
}

export function CashPayments() {
  const list = useList('/admin/transactions', { type: 'manual' });
  const [view, setView] = useState(null);
  const decide = async (t, status) => {
    const ok = await confirm(status === 'paid'
      ? { title: 'Approve this payment?', description: 'The plan or NFC order will be activated and the user notified.', confirmText: 'Approve', tone: 'primary' }
      : { title: 'Reject this payment?', description: 'The user will be notified by e-mail.', confirmText: 'Reject' });
    if (!ok) return;
    await run(api.patch(`/admin/transactions/${t.id}/status`, { status })).catch(() => {}); list.reload();
  };
  return (
    <>
      <PageHeader title="Cash Payments" description="Manual bank transfers and cash payments waiting for your approval." />
      <TableCard title="Manual payments" list={list} toolbar={<FilterSelect value={list.params.status} onChange={(v) => list.set({ status: v })} placeholder="All statuses" options={statusOpts(['pending', 'paid', 'rejected'])} />}>
        <DataTable loading={list.loading} rows={list.rows} empty={<EmptyState icon={Banknote} title="No manual payments" description="Payments made with the manual method appear here." />} columns={[
          { key: 'user', label: 'User', render: (t) => <UserCell user={t.user} /> },
          { key: 'for', label: 'For', render: (t) => (t.purpose === 'subscription' ? <div><p className="font-medium">{t.subscription?.plan?.name || 'Plan'}</p><p className="text-xs text-muted-foreground">Subscription</p></div> : <Badge tone="info"><Nfc className="size-3" />NFC order</Badge>) },
          { key: 'amount', label: 'Amount', render: (t) => <span className="font-semibold">{txMoney(t)}</span> },
          { key: 'notes', label: 'Notes', render: (t) => <span className="block max-w-56 truncate text-xs text-muted-foreground">{t.notes || '-'}</span> },
          { key: 'att', label: 'Receipt', render: (t) => (t.attachment ? <a href={t.attachment} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-sm text-primary hover:underline"><Paperclip className="size-3.5" />View</a> : '-') },
          { key: 'date', label: 'Date', render: (t) => <span className="text-muted-foreground">{fmtDateTime(t.created_at)}</span> },
          { key: 'status', label: 'Status', render: (t) => <StatusBadge value={t.status}>{t.status === 'paid' ? 'Approved' : undefined}</StatusBadge> },
          {
            key: '_a', label: '', className: 'text-right', render: (t) => (
              <div className="flex justify-end gap-1.5">
                <Button size="xs" variant="soft" onClick={() => setView(t)}><Eye />Details</Button>
                {t.status === 'pending' && <><Button size="xs" variant="success-soft" onClick={() => decide(t, 'paid')}><Check />Approve</Button><Button size="xs" variant="danger-soft" onClick={() => decide(t, 'rejected')}><X />Reject</Button></>}
              </div>
            ),
          },
        ]} />
      </TableCard>
      <TransactionView t={view} onClose={() => setView(null)} />
    </>
  );
}

/* ----------------------------------------------------------- transactions */
export function Transactions() {
  const list = useList('/admin/transactions');
  const [view, setView] = useState(null);
  return (
    <>
      <PageHeader title="Transactions" description="Every payment across all gateways." />
      <TableCard title="All transactions" list={list} toolbar={<>
        <FilterSelect value={list.params.type} onChange={(v) => list.set({ type: v })} placeholder="All gateways" options={statusOpts(['stripe', 'paypal', 'razorpay', 'flutterwave', 'paystack', 'phonepe', 'manual'])} />
        <FilterSelect value={list.params.status} onChange={(v) => list.set({ status: v })} placeholder="All statuses" options={statusOpts(['pending', 'paid', 'rejected'])} />
      </>}>
        <DataTable loading={list.loading} rows={list.rows} empty={<EmptyState icon={ArrowLeftRight} title="No transactions yet" />} columns={[
          { key: 'ref', label: 'Reference', render: (t) => <div><button type="button" onClick={() => setView(t)} className="font-mono text-xs font-semibold text-primary hover:underline">#{String(t.id).padStart(6, '0')}</button>{t.transaction_id && <p className="max-w-40 truncate text-xs text-muted-foreground">{t.transaction_id}</p>}</div> },
          { key: 'user', label: 'User', render: (t) => <UserCell user={t.user} /> },
          { key: 'purpose', label: 'Purpose', render: (t) => label(t.purpose) },
          { key: 'type', label: 'Gateway', render: (t) => <Badge tone="outline">{label(t.type)}</Badge> },
          { key: 'amount', label: 'Amount', render: (t) => <span className="font-semibold">{txMoney(t)}</span> },
          { key: 'date', label: 'Date', render: (t) => <span className="text-muted-foreground">{fmtDateTime(t.created_at)}</span> },
          { key: 'status', label: 'Status', render: (t) => <StatusBadge value={t.status} /> },
        ]} />
      </TableCard>
      <TransactionView t={view} onClose={() => setView(null)} />
    </>
  );
}

/* ----------------------------------------------------------- affiliations */
export function Affiliations() {
  const list = useList('/admin/affiliations');
  const set = async (a, status) => { await run(api.patch(`/admin/affiliations/${a.id}`, { status })).catch(() => {}); list.reload(); };
  return (
    <>
      <PageHeader title="Affiliations" description="Referral earnings. Approve them to make the amount withdrawable." />
      <TableCard title="Affiliation users" list={list} toolbar={<FilterSelect value={list.params.status} onChange={(v) => list.set({ status: v })} placeholder="All statuses" options={statusOpts(['pending', 'approved', 'rejected'])} />}>
        <DataTable loading={list.loading} rows={list.rows} empty={<EmptyState icon={Network} title="No referrals yet" />} columns={[
          { key: 'by', label: 'Referred by', render: (a) => <UserCell user={a.affiliator} /> },
          { key: 'user', label: 'New user', render: (a) => <UserCell user={a.referred} /> },
          { key: 'amount', label: 'Earning', render: (a) => <span className="font-semibold">{money(a.amount)}</span> },
          { key: 'date', label: 'Date', render: (a) => <span className="text-muted-foreground">{fmtDate(a.created_at)}</span> },
          { key: 'status', label: 'Status', render: (a) => <StatusBadge value={a.status} /> },
          {
            key: '_a', label: '', className: 'text-right', render: (a) => (a.status === 'pending' ? (
              <Actions><Action icon={Check} label="Approve" tone="success" onClick={() => set(a, 'approved')} /><Action icon={X} label="Reject" tone="danger" onClick={() => set(a, 'rejected')} /></Actions>
            ) : null),
          },
        ]} />
      </TableCard>
    </>
  );
}

export function Withdrawals() {
  const list = useList('/admin/withdrawals');
  const [view, setView] = useState(null);
  const approve = async (w) => {
    if (!(await confirm({ title: 'Mark as paid?', description: `Confirm ${money(w.amount)} was paid to ${w.email}.`, confirmText: 'Mark paid', tone: 'primary' }))) return;
    await run(api.patch(`/admin/withdrawals/${w.id}`, { status: 'approved', paid_by: 'manual' })).catch(() => {}); list.reload();
  };
  const reject = async (w) => {
    const note = await promptText({ title: 'Reject withdrawal', description: 'Give a reason. The user will see it.', placeholder: 'Reason...', confirmText: 'Reject' });
    if (!note) return;
    await run(api.patch(`/admin/withdrawals/${w.id}`, { status: 'rejected', rejection_note: note })).catch(() => {}); list.reload();
  };
  return (
    <>
      <PageHeader title="Withdrawals" description="Affiliate payout requests." />
      <TableCard title="Withdrawal requests" list={list} toolbar={<FilterSelect value={list.params.status} onChange={(v) => list.set({ status: v })} placeholder="All statuses" options={statusOpts(['pending', 'approved', 'rejected'])} />}>
        <DataTable loading={list.loading} rows={list.rows} empty={<EmptyState icon={Wallet} title="No withdrawal requests" />} columns={[
          { key: 'user', label: 'User', render: (w) => <UserCell user={w.user} /> },
          { key: 'email', label: 'Payout e-mail', render: (w) => w.email },
          { key: 'amount', label: 'Amount', render: (w) => <span className="font-semibold">{money(w.amount)}</span> },
          { key: 'date', label: 'Requested', render: (w) => <span className="text-muted-foreground">{fmtDate(w.created_at)}</span> },
          { key: 'status', label: 'Status', render: (w) => <StatusBadge value={w.status} /> },
          {
            key: '_a', label: '', className: 'text-right', render: (w) => (
              <Actions>
                <Action icon={Eye} label="Details" onClick={() => setView(w)} />
                {w.status === 'pending' && <><Action icon={Check} label="Mark paid" tone="success" onClick={() => approve(w)} /><Action icon={X} label="Reject" tone="danger" onClick={() => reject(w)} /></>}
              </Actions>
            ),
          },
        ]} />
      </TableCard>
      <Dialog open={!!view} onOpenChange={(o) => !o && setView(null)} icon={Wallet} title="Withdrawal details">
        {view && <Detail rows={[['Amount', money(view.amount)], ['E-mail', view.email], ['Bank details', view.bank_details], view.rejection_note && ['Rejection note', view.rejection_note]]} />}
      </Dialog>
    </>
  );
}

/* ------------------------------------------------------------ NFC orders */
const ORDER_STATUSES = ['pending', 'processing', 'ready', 'shipped', 'delivered', 'cancelled'];
export function NfcOrders() {
  const list = useList('/admin/nfc-orders');
  const { settings } = useAuth();
  const [view, setView] = useState(null);
  const setStatus = async (o, order_status) => { o.order_status = order_status; await run(api.patch(`/admin/nfc-orders/${o.id}`, { order_status }), `Order marked ${order_status}`).catch(() => {}); list.reload(); };
  const writeNfc = async (o) => {
    const url = `${settings.app_url}/${o.vcard?.url_alias}`;
    if (!('NDEFReader' in window)) {
      try { await navigator.clipboard.writeText(url); } catch { /* ignore */ }
      toast.info('Web NFC works in Chrome on Android. The card URL was copied so you can use any NFC writer app.', { description: url });
      return;
    }
    try {
      const ndef = new window.NDEFReader();
      toast.loading('Hold the NFC card near your phone...', { id: 'nfc' });
      await ndef.write({ records: [{ recordType: 'url', data: url }] });
      await api.patch(`/admin/nfc-orders/${o.id}`, { nfc_written: true });
      toast.success('NFC card written', { id: 'nfc' }); list.reload();
    } catch (e) { toast.error(`NFC write failed: ${e.message}`, { id: 'nfc' }); }
  };
  return (
    <>
      <PageHeader title="NFC Orders" description="Physical NFC card orders. Update their status or write the cards directly." />
      <TableCard title="Orders" list={list} toolbar={<>
        <FilterSelect value={list.params.order_status} onChange={(v) => list.set({ order_status: v })} placeholder="Order status" options={statusOpts(ORDER_STATUSES)} />
        <FilterSelect value={list.params.payment_status} onChange={(v) => list.set({ payment_status: v })} placeholder="Payment" options={statusOpts(['pending', 'paid', 'rejected'])} />
        <SearchInput value={list.params.search} onChange={(search) => list.set({ search })} placeholder="Order no, name..." />
      </>}>
        <DataTable loading={list.loading} rows={list.rows} empty={<EmptyState icon={Nfc} title="No NFC orders yet" />} columns={[
          { key: 'no', label: 'Order', render: (o) => <div><p className="font-mono text-xs font-semibold text-primary">{o.order_number}</p><p className="text-xs text-muted-foreground">{fmtDate(o.created_at)}</p></div> },
          { key: 'cust', label: 'Customer', render: (o) => <div><p className="font-medium">{o.name}</p><p className="text-xs text-muted-foreground">{o.email}</p></div> },
          { key: 'card', label: 'Card', render: (o) => <div><p>{o.nfc_card?.name}</p><p className="text-xs text-muted-foreground">x{o.quantity} · {money(o.amount)}</p></div> },
          { key: 'pay', label: 'Payment', render: (o) => <StatusBadge value={o.payment_status} /> },
          { key: 'st', label: 'Status', render: (o) => <div className="w-36"><Select value={o.order_status} onChange={(v) => setStatus(o, v)} options={statusOpts(ORDER_STATUSES)} className="h-8 rounded-lg text-xs" /></div> },
          { key: 'nfc', label: 'NFC', render: (o) => (o.nfc_written ? <StatusBadge value="written" /> : <Badge>Not written</Badge>) },
          {
            key: '_a', label: '', className: 'text-right', render: (o) => (
              <Actions><Action icon={Eye} label="Details" onClick={() => setView(o)} /><Action icon={Nfc} label="Write NFC card" tone="success" onClick={() => writeNfc(o)} /></Actions>
            ),
          },
        ]} />
      </TableCard>
      <Dialog open={!!view} onOpenChange={(o) => !o && setView(null)} size="lg" icon={Package} title={view ? `Order ${view.order_number}` : ''}>
        {view && (
          <div className="grid gap-4 md:grid-cols-2">
            <Detail rows={[['Name', view.name], ['Designation', view.designation], ['Company', view.company_name], ['E-mail', view.email], ['Phone', `${view.region_code ? `+${view.region_code} ` : ''}${view.phone}`], ['Address', view.address]]} />
            <div className="space-y-4">
              <Detail rows={[['Card', view.nfc_card?.name], ['Quantity', `${view.quantity} x ${money(view.unit_price)}`], ['Total', money(view.amount)], ['Payment', label(view.payment_type)], ['Profile', view.vcard && `/${view.vcard.url_alias}`]]} />
              {view.logo && <img src={view.logo} alt="Logo" className="max-h-32 rounded-2xl border border-border" />}
            </div>
          </div>
        )}
      </Dialog>
    </>
  );
}
