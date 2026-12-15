/* User portal: Google Review page. A rating page (QR / NFC link) that sends every customer on to the owner's Google review form. */
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import { ImagePlus, X, Star, MessageSquareText, MousePointerClick, TrendingUp, QrCode, Copy, Download, ExternalLink, Settings2, Sparkles, LayoutDashboard, Inbox, Check, Trash2, Undo2, ShieldCheck } from 'lucide-react';
import api from '@/lib/api';
import { fmtDateTime } from '@/lib/format';
import {
  PageHeader, Card, CardHeader, CardBody, Button, ButtonLink, Field, Input, Textarea, SwitchRow, ColorInput, EmptyState, Skeleton, Badge, StatCard,
  TableCard, DataTable, Action, Actions, FilterSelect, Segmented, useList, useForm, run, confirm,
} from '@/components/ui';
import { LookPicker, useLooks } from '@/components/LookPicker';
import { editImage } from '@/components/ImageEditor';

const copy = (text, what) => navigator.clipboard?.writeText(text).then(() => toast.success(`${what} copied`)).catch(() => toast.error('Could not copy'));
const Stars = ({ n, className = 'size-4' }) => <span className="inline-flex" aria-label={`${n} stars`}>{[1, 2, 3, 4, 5].map((i) => <Star key={i} className={`${className} ${i <= n ? 'fill-amber-400 text-amber-400' : 'text-muted-foreground/30'}`} />)}</span>;

/* ------------------------------------------------------------ settings / setup form */
function PageForm({ page, onSaved }) {
  const form = useForm({
    name: page?.name || '', google_url: page?.google_url || '', headline: page?.headline || '', thank_you: page?.thank_you || '',
    color: page?.color || '#f59e0b', look: page?.look || '', private_enabled: page?.private_enabled ?? true, status: page?.status ?? true,
  });
  const [saving, setSaving] = useState(false);
  const v = form.values;
  const looks = useLooks(); const lk = looks.find((l) => l.key === v.look);
  const [logo, setLogo] = useState(page?.logo || ''); const [busy, setBusy] = useState(false);
  const pickLogo = async (file) => {
    if (!file) return;
    const fd = new FormData(); fd.append('image', file); setBusy(true);
    try { const data = await run(api.post('/user/reviews/logo', fd, { headers: { 'Content-Type': 'multipart/form-data' } })); setLogo(data?.page?.logo || ''); } catch { /* shown by run */ } finally { setBusy(false); }
  };
  const dropLogo = async () => { try { await run(api.delete('/user/reviews/logo')); setLogo(''); } catch { /* shown by run */ } };
  const [removing, setRemoving] = useState(false);
  const remove = async () => {
    if (!(await confirm({ title: 'Delete your review page?', description: 'The page, its QR link, every rating and every private message are removed for good. Printed QR codes and NFC cards pointing to it will stop working. This cannot be undone.', confirmText: 'Delete review page' }))) return;
    setRemoving(true);
    try { await run(api.delete('/user/reviews')); onSaved({}); } catch { /* shown by run */ } finally { setRemoving(false); }
  };
  const save = async () => {
    if (!form.validate({ name: 'required|max:120', google_url: 'required', headline: 'max:160', thank_you: 'max:300' }, { name: 'Business name', google_url: 'Google review link' })) return;
    setSaving(true);
    try { const data = await run(api.put('/user/reviews', v)); onSaved(data); } catch (e) { form.setErrors(e.errors); } finally { setSaving(false); }
  };
  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_320px]">
      <div className="space-y-6">
        <Card>
          <CardHeader icon={Star} title="Your review page" description="What customers see when they scan your QR code or tap your NFC card" />
          <CardBody className="grid gap-4 sm:grid-cols-2">
            <Field label="Business name" required error={form.errors.name} className="sm:col-span-2"><Input {...form.input('name')} maxLength={120} placeholder="e.g. Karachi Grill House" /></Field>
            <div className="sm:col-span-2">
              <p className="mb-1.5 text-sm font-medium">Logo</p>
              {!page ? <p className="text-sm text-muted-foreground">Save your review page first, then add your logo here.</p> : (
                <div className="flex items-center gap-4">
                  <span className="grid size-20 shrink-0 place-items-center overflow-hidden rounded-2xl border border-border bg-muted">{logo ? <img src={logo} alt="Your logo" className="size-full object-contain p-1.5" /> : <ImagePlus className="size-6 text-muted-foreground" />}</span>
                  <div className="flex flex-wrap items-center gap-2">
                    <label className={`inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-xl border border-border px-3 text-sm font-medium hover:bg-muted ${busy ? 'pointer-events-none opacity-60' : ''}`}>
                      <ImagePlus className="size-4" />{busy ? 'Uploading…' : logo ? 'Change logo' : 'Upload logo'}
                      <input type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" onChange={(e) => { const fl = e.target.files?.[0]; e.target.value = ''; editImage(fl, {}).then((f) => f && pickLogo(f)); }} />
                    </label>
                    {logo && <Button size="sm" variant="outline" onClick={dropLogo}><X />Remove</Button>}
                    <span className="text-xs text-muted-foreground">PNG, JPG or WEBP up to 2 MB. Square works best.</span>
                  </div>
                </div>
              )}
            </div>
            <Field label="Google review link" required error={form.errors.google_url} className="sm:col-span-2" hint="In Google Business Profile choose “Ask for reviews” and copy the link (it looks like https://g.page/r/…/review).">
              <Input {...form.input('google_url')} maxLength={500} inputMode="url" placeholder="https://g.page/r/…/review" />
            </Field>
            <Field label="Headline" error={form.errors.headline} hint="Optional. Leave empty for “How was your experience with …?”" className="sm:col-span-2"><Input {...form.input('headline')} maxLength={160} /></Field>
            <Field label="Thank-you line" error={form.errors.thank_you} className="sm:col-span-2"><Textarea {...form.input('thank_you')} rows={2} maxLength={300} placeholder="Your rating means a lot to us." /></Field>
            <ColorInput label="Page colour" value={v.color} onChange={(c) => form.set('color', c)} />
          </CardBody>
        </Card>
        <Card>
          <CardHeader icon={Sparkles} title="Premium restaurant templates" description="Pick a look for your review page. The page colour follows the template; choose “Plain” to use your own colour." />
          <CardBody className="space-y-3">
            <LookPicker value={v.look} onPick={(l) => { form.set('look', l.key); form.set('color', l.color); }} />
            {v.look && <Button variant="outline" size="sm" onClick={() => form.set('look', '')}>Plain page (no template)</Button>}
          </CardBody>
        </Card>
        <Card>
          <CardHeader icon={ShieldCheck} title="Fair by design" description="How low ratings are handled" />
          <CardBody className="space-y-4">
            <SwitchRow id="rv-private" title="Let 1 to 3 star customers also send you a private note" description="They can tell you what went wrong. Google is still offered to everyone, whatever they rate: nobody is filtered or hidden." checked={v.private_enabled} onChange={(x) => form.set('private_enabled', x)} />
            <SwitchRow id="rv-status" title="Page is live" description="Turn off to pause the page; the link then says it is not available." checked={v.status} onChange={(x) => form.set('status', x)} />
            <p className="rounded-xl bg-muted px-3 py-2 text-xs text-muted-foreground">Google's rules ask businesses not to hold back or hide reviews, and not to give rewards for them. This page asks every customer for a review and gives no reward.</p>
          </CardBody>
        </Card>
        {page && (
          <Card>
            <CardHeader icon={Trash2} title="Delete review page" description="Remove the page and everything collected on it" />
            <CardBody className="flex flex-wrap items-center justify-between gap-3">
              <p className="max-w-xl text-sm text-muted-foreground">Ratings, private messages and the QR link are deleted. If you only want a break, turn off “Page is live” above instead.</p>
              <Button variant="danger-soft" onClick={remove} loading={removing}><Trash2 />Delete review page</Button>
            </CardBody>
          </Card>
        )}
        <div className="flex justify-end"><Button onClick={save} loading={saving}>{page ? 'Save changes' : 'Create my review page'}</Button></div>
      </div>
      <div className="lg:sticky lg:top-24 lg:self-start">
        <p className="mb-2 text-sm font-medium text-muted-foreground">Preview</p>
        <div className="overflow-hidden rounded-3xl border border-border bg-card shadow-sm" style={{ '--p': v.color, ...(lk ? { background: lk.card, color: lk.text, borderRadius: { sharp: 8, soft: 18, round: 28 }[lk.corners] } : {}) }}>
          <div className="px-5 py-6 text-center text-white" style={{ background: lk ? lk.hero : 'var(--p)', color: lk ? lk.hero_text : undefined }}>
            <div className="mx-auto mb-3 grid size-12 place-items-center rounded-2xl bg-white/20"><Star className="size-6 fill-white" /></div>
            <p className="text-lg font-bold leading-tight">{v.headline || `How was your experience with ${v.name || 'your business'}?`}</p>
            <p className="mt-1 text-sm opacity-90">Tap a star to rate your visit.</p>
          </div>
          <div className="space-y-3 p-5 text-center"><Stars n={4} className="size-8" /><div className="rounded-xl border border-border py-3 text-sm font-semibold" style={lk ? { background: lk.color, borderColor: lk.color, color: '#fff' } : undefined}>Share this on Google</div></div>
        </div>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------ overview */
function Overview({ d }) {
  const p = d.page; const s = d.stats;
  const max = Math.max(1, ...s.distribution);
  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard index={0} icon={Star} color="amber" label="Average rating" value={s.ratings ? s.average.toFixed(1) : '-'} hint={`${s.ratings} ratings, ${s.this_week} this week`} />
        <StatCard index={1} icon={MousePointerClick} color="sky" label="Sent to Google" value={s.google_clicks} hint={s.ratings ? `${Math.round((s.google_clicks / s.ratings) * 100)}% of ratings` : undefined} />
        <StatCard index={2} icon={MessageSquareText} color="violet" label="Private notes" value={s.messages} hint={s.new_messages ? `${s.new_messages} new` : 'None waiting'} />
        <StatCard index={3} icon={TrendingUp} color="emerald" label="Happy customers" value={s.ratings ? `${Math.round(((s.distribution[3] + s.distribution[4]) / s.ratings) * 100)}%` : '-'} hint="Gave 4 or 5 stars" />
      </div>
      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader icon={QrCode} title="Share your review page" description="Print the QR code, or put the link on your NFC card" />
          <CardBody className="grid gap-5 sm:grid-cols-[180px_1fr]">
            <div className="space-y-2">
              <img src={d.qr} alt="QR code of your review page" className="w-full rounded-2xl border border-border bg-white p-2" />
              <a href={d.qr} download={`${p.slug}-review-qr.png`} className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-border py-2 text-sm font-medium hover:bg-muted"><Download className="size-4" />Download QR</a>
            </div>
            <div className="min-w-0 space-y-4">
              <div>
                <p className="mb-1 text-[13px] font-medium">Review link</p>
                <div className="flex gap-2"><Input readOnly value={p.public_url} onFocus={(e) => e.target.select()} /><Button variant="outline" size="icon" onClick={() => copy(p.public_url, 'Link')} aria-label="Copy review link"><Copy /></Button></div>
                <a href={p.public_url} target="_blank" rel="noreferrer" className="mt-1 inline-flex items-center gap-1 text-xs text-primary hover:underline"><ExternalLink className="size-3" />Open as a customer</a>
              </div>
              <p className="text-sm text-muted-foreground">Track where reviews come from: add <code className="rounded bg-muted px-1">?t=table-4</code> (or <code className="rounded bg-muted px-1">?t=front-desk</code>) to the link and print a separate QR for each place.</p>
            </div>
          </CardBody>
        </Card>
        <Card>
          <CardHeader icon={Star} title="Ratings" description="How customers rated you" />
          <CardBody className="space-y-2">
            {[5, 4, 3, 2, 1].map((n) => (
              <div key={n} className="flex items-center gap-3 text-sm"><span className="w-12 shrink-0"><b>{n}</b> star</span>
                <div className="h-2.5 flex-1 overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full bg-amber-400" style={{ width: `${(s.distribution[n - 1] / max) * 100}%` }} /></div>
                <span className="w-8 text-right tabular-nums text-muted-foreground">{s.distribution[n - 1]}</span></div>
            ))}
            {d.tags.length > 0 && <div className="mt-4 border-t border-border pt-3"><p className="mb-2 text-[13px] font-medium">By place</p>
              {d.tags.map((t) => <div key={t.tag} className="flex items-center justify-between py-1 text-sm"><span>{t.tag}</span><span className="text-muted-foreground"><b className="text-foreground">{t.average.toFixed(1)}</b> avg · {t.ratings} ratings</span></div>)}</div>}
          </CardBody>
        </Card>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------ private notes */
function Messages({ onChanged }) {
  const list = useList('/user/reviews/messages');
  const act = async (promise) => { await run(promise).catch(() => {}); list.reload(); onChanged(); };
  return (
    <TableCard title="Private notes" list={list} toolbar={<FilterSelect value={list.params.filter} onChange={(f) => list.set({ filter: f })} placeholder="All notes" options={[{ value: 'new', label: 'New' }, { value: 'done', label: 'Done' }]} />}>
      <DataTable loading={list.loading} rows={list.rows} empty={<EmptyState icon={Inbox} title="No private notes yet" description="Customers who rate 1 to 3 stars can leave you a private note. It appears here." />} columns={[
        { key: 's', label: 'Rating', render: (m) => <Stars n={m.stars} /> },
        { key: 'm', label: 'Note', render: (m) => <div className="max-w-md"><p className="whitespace-pre-wrap">{m.message}</p><p className="mt-1 text-xs text-muted-foreground">{[m.name, m.contact].filter(Boolean).join(' · ') || 'Anonymous'}</p></div> },
        { key: 'd', label: 'When', render: (m) => <span className="text-muted-foreground">{fmtDateTime(m.created_at)}</span> },
        { key: 'st', label: 'Status', render: (m) => <Badge tone={m.status === 'new' ? 'warning' : 'success'}>{m.status === 'new' ? 'New' : 'Done'}</Badge> },
        { key: '_a', label: '', className: 'text-right', render: (m) => (
          <Actions>
            {m.status === 'new' ? <Action icon={Check} label="Mark as done" tone="success" onClick={() => act(api.patch(`/user/reviews/messages/${m.id}`, { status: 'done' }))} /> : <Action icon={Undo2} label="Mark as new" tone="info" onClick={() => act(api.patch(`/user/reviews/messages/${m.id}`, { status: 'new' }))} />}
            <Action icon={Trash2} label="Delete" tone="danger" onClick={async () => { if (await confirm({ title: 'Delete this note?', description: 'This cannot be undone.' })) act(api.delete(`/user/reviews/messages/${m.id}`)); }} />
          </Actions>
        ) },
      ]} />
    </TableCard>
  );
}

/* ------------------------------------------------------------ page */
export default function UserReviews() {
  const [d, setD] = useState(null);
  const [tab, setTab] = useState('overview');
  const load = () => api.get('/user/reviews').then(({ data }) => setD(data)).catch((e) => toast.error(e.message));
  useEffect(() => { load(); }, []);
  const header = <PageHeader title="Google reviews" description="A rating page for your QR code or NFC card. Customers tap a star and go on to your Google review form in seconds." />;
  if (!d) return <>{header}<div className="grid gap-4 sm:grid-cols-4">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-32 rounded-3xl" />)}</div></>;
  if (!d.page && !d.enabled) {
    return <>{header}<Card><CardBody><EmptyState icon={Star} title="Google reviews are not in your plan" description="Upgrade to a plan that includes the Google reviews page to get more reviews from your customers." action={<ButtonLink as={Link} to="/user/plans">See plans</ButtonLink>} /></CardBody></Card></>;
  }
  if (!d.page) return <>{header}<PageForm page={null} onSaved={() => load()} /></>;
  return (
    <>
      {header}
      {!d.enabled && <div className="mb-4 rounded-2xl border border-warning/40 bg-warning-soft px-4 py-3 text-sm">Your current plan no longer includes the Google reviews page, so customers see "not available". <Link to="/user/plans" className="font-semibold text-primary hover:underline">Choose a plan</Link> to turn it back on.</div>}
      <div className="mb-5"><Segmented id="review-tab" value={tab} onChange={setTab} options={[{ value: 'overview', label: 'Overview', icon: LayoutDashboard }, { value: 'messages', label: d.stats.new_messages ? `Private notes (${d.stats.new_messages})` : 'Private notes', icon: Inbox }, { value: 'settings', label: 'Settings', icon: Settings2 }]} /></div>
      {tab === 'overview' && <Overview d={d} />}
      {tab === 'messages' && <Messages onChanged={load} />}
      {tab === 'settings' && <PageForm page={d.page} onSaved={() => load()} />}
    </>
  );
}
