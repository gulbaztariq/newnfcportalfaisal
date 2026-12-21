import { useEffect, useState } from 'react';
import { useOffList, ReactivateButton } from '@/lib/deactivated';
import { allow } from '@/lib/perms';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { motion } from 'motion/react';
import { Plus, Pencil, Trash2, Star, Package, Check, ArrowLeft, Users, IdCard, Clock, HardDrive, Eye, Download, Store, Receipt, Stamp } from 'lucide-react';
import api from '@/lib/api';
import { cn } from '@/lib/cn';
import { money, label, formatDays } from '@/lib/format';
import { PageHeader, Card, CardHeader, CardBody, Button, ButtonLink, Field, Input, Select, Switch, Badge, Segmented, Skeleton, EmptyState, Tip, useForm, run, confirm } from '@/components/ui';

import { FEATURE_LABELS, CARD_FEATURE_LABELS, LOYALTY_FEATURES, FEATURE_GROUPS } from '@/lib/features';
import { DESIGNS as STAMP_DESIGNS } from '../user/Stamps';
const ALL_DESIGNS = Object.keys(STAMP_DESIGNS);

export { FEATURE_LABELS };

export default function Plans() {
  const [all, setAll] = useState(null);
  const [kind, setKind] = useState('cards');
  const load = () => api.get('/admin/plans').then(({ data }) => setAll(data.data));
  const setRows = (fn) => setAll((r) => fn(r));
  const rows = all && all.filter((p) => (p.kind || 'cards') === kind);
  const off = useOffList('/admin/plans'); // the Deactivated view
  useEffect(() => { load(); }, [off]); // eslint-disable-line
  useEffect(() => { const f = () => load(); window.addEventListener('deactivated:changed', f); return () => window.removeEventListener('deactivated:changed', f); }, []); // eslint-disable-line
  const makeDefault = async (p) => { await run(api.patch(`/admin/plans/${p.id}/default`)).catch(() => {}); load(); };
  const status = async (p, v) => { setRows((r) => r.map((x) => (x.id === p.id ? { ...x, status: v } : x))); await run(api.patch(`/admin/plans/${p.id}/status`, { status: v })).catch(load); };
  const remove = async (p) => { if (await confirm({ title: `Delete the plan "${p.name}"?` })) { await run(api.delete(`/admin/plans/${p.id}`)).catch(() => {}); load(); } };
  return (
    <>
      <PageHeader title="Plans" description={kind === 'loyalty' ? 'Loyalty plans for restaurants and shops: stamp cards with a limit on how many customers can register. Held alongside a business card plan.' : 'Subscription plans, pricing and the features each plan unlocks.'}>
        {allow('plans', 'add') && <ButtonLink as={Link} to={`/admin/plans/create?kind=${kind}`}><Plus />{kind === 'loyalty' ? 'New loyalty plan' : 'New plan'}</ButtonLink>}
      </PageHeader>
      <Segmented id="plankind" className="mb-5" value={kind} onChange={setKind} options={[{ value: 'cards', label: 'Business card plans' }, { value: 'loyalty', label: 'Loyalty plans' }]} />
      {!rows ? <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-4">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-96 rounded-3xl" />)}</div> : !rows.length ? <Card><EmptyState icon={Package} title={kind === 'loyalty' ? 'No loyalty plans yet' : 'No plans yet'} description={kind === 'loyalty' ? 'Create one, for example "Starter: up to 100 customers".' : undefined} /></Card> : (
        <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-4">
          {rows.map((p, i) => {
            const feats = Object.entries(kind === 'loyalty' ? Object.fromEntries(Object.entries(LOYALTY_FEATURES).map(([k, [l]]) => [k, l])) : CARD_FEATURE_LABELS).filter(([k]) => p.features?.[k]);
            return (
              <motion.div key={p.id} initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.07 }}>
                <Card hover className={cn('relative flex h-full flex-col p-6', p.is_default && 'border-beam border-transparent', !p.status && 'opacity-60')}>
                  <div className="flex items-start justify-between">
                    <div>
                      <div className="flex items-center gap-2"><h3 className="font-display text-lg font-bold">{p.name}</h3>{p.is_default && <Badge tone="primary"><Star className="size-3 fill-current" />Default</Badge>}</div>
                      <p className="text-xs text-muted-foreground">{p.frequency === 'unlimited' ? 'One-time, no expiry' : Number(p.custom_duration_days) > 0 ? `Valid for ${formatDays(p.custom_duration_days)}` : label(p.frequency)}</p>
                    </div>
                    <Switch size="sm" checked={p.status} disabled={p.is_default} onChange={(v) => status(p, v)} />
                  </div>
                  <p className="mt-5 font-display text-4xl font-extrabold tracking-tight">{money(p.price, p.currency)}</p>
                  {Number(p.tax_rate) > 0 && <p className="mt-1 text-xs text-muted-foreground">{[Number(p.tax_rate) > 0 && `+ ${p.tax_name || 'tax'} ${Number(p.tax_rate)}%`].filter(Boolean).join(' · ')}</p>}
                  {kind !== 'loyalty' && Number(p.no_of_vcards) === 0 && p.features?.stamp_cards && <p className="mt-3 rounded-lg bg-warning-soft px-2.5 py-1.5 text-xs">This plan only has stamp cards. Open Edit and set Plan type to Loyalty so it appears under Loyalty plans.</p>}
                  <div className="mt-5 grid grid-cols-2 gap-2 text-xs">
                    {(kind === 'loyalty' ? [[Stamp, Number(p.max_customers) > 0 ? `${Number(p.max_customers).toLocaleString()} customers` : 'Unlimited customers'], [Clock, `${p.trial_days || 0}d trial`], [Users, `${p.subscribers} active`]] : [[IdCard, `${p.no_of_vcards} ${Number(p.no_of_vcards) === 1 ? 'profile' : 'profiles'}`], [Clock, `${p.trial_days || 0}d trial`], [HardDrive, `${p.storage_limit} MB`], [Users, `${p.subscribers} active`]]).map(([I, t]) => (
                      <span key={t} className="flex items-center gap-1.5 rounded-xl bg-muted px-2.5 py-2 text-muted-foreground"><I className="size-3.5" />{t}</span>
                    ))}
                  </div>
                  <ul className="mt-5 flex-1 space-y-2 text-sm">
                    {kind === 'loyalty' && [
                      [Number(p.max_campaigns) > 0 ? `${Number(p.max_campaigns)} stamp ${Number(p.max_campaigns) === 1 ? 'campaign' : 'campaigns'}` : 'Unlimited campaigns'],
                      [Number(p.max_branches) > 0 ? `${Number(p.max_branches)} ${Number(p.max_branches) === 1 ? 'branch' : 'branches'} per campaign` : 'Unlimited branches'],
                      [Number(p.max_staff) > 0 ? `${Number(p.max_staff)} staff ${Number(p.max_staff) === 1 ? 'account' : 'accounts'} per campaign` : 'Unlimited staff accounts'],
                      [Array.isArray(p.stamp_designs) ? `${p.stamp_designs.length} stamp card designs` : 'All stamp card designs'],
                    ].map(([l]) => <li key={l} className="flex items-center gap-2"><Check className="size-4 text-success" /><b className="font-semibold">{l}</b></li>)}
                    {feats.slice(0, 6).map(([k, l]) => <li key={k} className="flex items-center gap-2"><Check className="size-4 text-success" />{l}</li>)}
                    {feats.length > 6 && <li className="text-xs text-muted-foreground">+{feats.length - 6} more features</li>}
                    {kind !== 'loyalty' && <li className="flex items-center gap-2 text-muted-foreground"><Check className="size-4 text-success" />{p.templates.length} templates</li>}
                  </ul>
                  {p.__entity ? <div className="mt-6 flex justify-end border-t border-border pt-4"><ReactivateButton row={p} /></div> : <div className="mt-6 flex items-center gap-2 border-t border-border pt-4">
                    <ButtonLink as={Link} to={`/admin/plans/${p.id}/edit`} variant="soft" size="sm" className="flex-1"><Pencil />Edit</ButtonLink>
                    <Tip content="Download PDF"><a href={`/api/admin/plans/${p.id}/pdf`} className="grid size-8 place-items-center rounded-xl border border-border text-muted-foreground transition hover:border-primary hover:text-primary"><Download className="size-4" /></a></Tip>
                    {!p.is_default && kind !== 'loyalty' && <Tip content="Make default"><Button variant="outline" size="icon-sm" onClick={() => makeDefault(p)}><Star /></Button></Tip>}
                    {!p.is_default && allow('plans', 'delete') && <Tip content="Delete"><Button variant="danger-soft" size="icon-sm" onClick={() => remove(p)}><Trash2 /></Button></Tip>}
                  </div>}
                </Card>
              </motion.div>
            );
          })}
        </div>
      )}
    </>
  );
}

export function PlanForm() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [lookups, setLookups] = useState(null);
  const [missing, setMissing] = useState(false);
  const [tplShow, setTplShow] = useState('all'); // 'all' | 'car' | 'bag': which templates the picker lists
  const [saving, setSaving] = useState(false);
  const [qs] = useSearchParams();
  const form = useForm({ kind: qs.get('kind') === 'loyalty' ? 'loyalty' : 'cards', stamp_designs: ALL_DESIGNS, max_customers: 100, max_campaigns: 1, max_branches: 0, max_staff: 0, name: '', currency_id: '', price: '', frequency: 'monthly', trial_days: 0, no_of_vcards: 1, storage_limit: 100, status: true, custom_select: false, features: qs.get('kind') === 'loyalty' ? { stamp_cards: true, google_reviews: true, stamp_branding: true, analytics: true, social_links: true } : {}, template_ids: [], tax_name: '', tax_rate: 0, no_of_visitors: 0, no_of_organization_users: 0, no_of_whatsapp_stores: 0, no_of_short_links: 0, custom_duration_days: '' });
  useEffect(() => {
    api.get('/admin/lookups').then(({ data }) => setLookups(data));
    if (id) api.get(`/admin/plans/${id}`).then(({ data }) => form.setValues({ ...data.data, kind: data.data.kind || 'cards', max_customers: data.data.max_customers || 0, max_campaigns: data.data.max_campaigns ?? 1, max_branches: data.data.max_branches ?? 0, max_staff: data.data.max_staff ?? 0, stamp_designs: data.data.stamp_designs?.length ? data.data.stamp_designs : ALL_DESIGNS, tax_name: data.data.tax_name || '', custom_duration_days: data.data.custom_duration_days || '', template_ids: data.data.templates.map((t) => t.id) })).catch(() => setMissing(true));
  }, [id]); // eslint-disable-line
  if (missing) return <><Link to="/admin/plans" className="mb-4 inline-flex min-h-6 items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="size-4" />All plans</Link><Card><EmptyState icon={Package} title="Plan not found" description="This plan does not exist or was deleted." /></Card></>;
  if (!lookups) return <Skeleton className="h-[600px] rounded-3xl" />;
  const v = form.values;
  const toggleTpl = (tid) => form.set('template_ids', v.template_ids.includes(tid) ? v.template_ids.filter((x) => x !== tid) : [...v.template_ids, tid]);
  const save = async () => { setSaving(true); try { await run(id ? api.put(`/admin/plans/${id}`, v) : api.post('/admin/plans', v)); navigate('/admin/plans'); } catch (e) { form.setErrors(e.errors); } finally { setSaving(false); } };
  const loyalty = v.kind === 'loyalty';
  const allOn = Object.keys(CARD_FEATURE_LABELS).every((k) => v.features[k]);
  return (
    <>
      <Link to="/admin/plans" className="mb-4 inline-flex min-h-6 items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="size-4" />All plans</Link>
      <PageHeader title={id ? `Edit ${v.name || 'plan'}` : 'New plan'} description={loyalty ? 'A loyalty plan: stamp cards for a restaurant or shop, limited by the number of customers who can register.' : 'Set pricing, limits, features and the templates included.'}>
        <Button variant="outline" onClick={() => navigate('/admin/plans')}>Cancel</Button>
        <Button onClick={save} loading={saving}>Save plan</Button>
      </PageHeader>
      <div className="grid gap-6 xl:grid-cols-[1fr_1.1fr]">
        <div className="min-w-0 space-y-6">
          <Card>
            <CardHeader icon={Package} title="Plan details" />
            <CardBody className="grid gap-4 sm:grid-cols-2">
              <Field label="Plan type" error={form.errors.kind} className="sm:col-span-2" hint={id ? 'The type of an existing plan is fixed. To change it, make a new plan.' : loyalty ? 'Loyalty plans are sold separately from business card plans and can be held together with one.' : undefined}>
                <Segmented id="kind" value={v.kind} onChange={(x) => form.set('kind', x)} options={[{ value: 'cards', label: 'Business cards', disabled: !!id && v.kind !== 'cards' }, { value: 'loyalty', label: 'Loyalty (stamp cards)', disabled: !!id && v.kind !== 'loyalty' }]} />
              </Field>
              <Field label="Plan name" required error={form.errors.name} className="sm:col-span-2"><Input {...form.input('name')} placeholder={loyalty ? 'e.g. Loyalty Starter (100 customers)' : 'e.g. Professional'} /></Field>
              <Field label="Billing" className="sm:col-span-2" error={form.errors.frequency}>
                <Segmented id="freq" value={v.frequency} onChange={(x) => form.set('frequency', x)} options={[{ value: 'monthly', label: 'Monthly' }, { value: 'yearly', label: 'Yearly' }, { value: 'unlimited', label: 'Lifetime' }]} />
              </Field>
              <Field label="Currency" required error={form.errors.currency_id}><Select value={v.currency_id} onChange={(x) => form.set('currency_id', x)} options={lookups.currencies.map((c) => ({ value: c.id, label: `${c.currency_code} (${c.currency_icon})` }))} invalid={!!form.errors.currency_id} /></Field>
              <Field label="Price" required error={form.errors.price}><Input {...form.input('price')} type="number" min="0" step="0.01" /></Field>
              {loyalty
                ? <Field label="Customers who can register" required error={form.errors.max_customers} hint="For example 100 or 1000. Existing customers keep their cards; new sign-ups stop at the limit."><Input {...form.input('max_customers')} type="number" min="1" /></Field>
                : <Field label="Number of profiles" required error={form.errors.no_of_vcards}><Input {...form.input('no_of_vcards')} type="number" min="0" /></Field>}
              {loyalty && <Field label="Campaigns allowed" error={form.errors.max_campaigns} hint="Stamp card campaigns the owner can run at once, each with its own link, customers and staff. 0 = no limit. The customer limit above is shared by all of them."><Input {...form.input('max_campaigns')} type="number" min="0" /></Field>}
              {loyalty && <Field label="Branches allowed" error={form.errors.max_branches} hint="Branches an owner can list on each campaign. 0 = up to 10."><Input {...form.input('max_branches')} type="number" min="0" /></Field>}
              {loyalty && <Field label="Staff accounts allowed" error={form.errors.max_staff} hint="Named staff accounts per campaign. 0 = up to 20."><Input {...form.input('max_staff')} type="number" min="0" /></Field>}
              <Field label="Trial days" hint="0 = no trial"><Input {...form.input('trial_days')} type="number" min="0" /></Field>
              {!loyalty && <>
              <Field label="Storage limit (MB)"><Input {...form.input('storage_limit')} type="number" min="1" /></Field>
              <Field label="Custom duration (days)" hint="Optional, overrides the billing period (e.g. 730 = 2 years)"><Input {...form.input('custom_duration_days')} type="number" min="1" placeholder="-" /></Field>
              <Field label="Monthly profile visitors" hint="0 = unlimited"><Input {...form.input('no_of_visitors')} type="number" min="0" /></Field>
              <Field label="WhatsApp stores" hint="Needs the WhatsApp store feature"><Input {...form.input('no_of_whatsapp_stores')} type="number" min="0" /></Field>
              <Field label="Organisation members" hint="Needs the organisation feature"><Input {...form.input('no_of_organization_users')} type="number" min="0" /></Field>
              <Field label="Dynamic links" hint="Extra QR / redirect links, 0 = unlimited (needs the feature)"><Input {...form.input('no_of_short_links')} type="number" min="0" /></Field>
              </>}
              <Field label="Tax name" hint="e.g. VAT, GST"><Input {...form.input('tax_name')} placeholder="-" /></Field>
              <Field label="Tax rate (%)" error={form.errors.tax_rate}><Input {...form.input('tax_rate')} type="number" min="0" max="100" step="0.01" /></Field>
              <div className="space-y-3 sm:col-span-2">
                <label className="flex cursor-pointer items-center justify-between rounded-2xl border border-border p-4"><span className="text-sm font-medium">Active (visible to users)</span><Switch checked={v.status} onChange={(x) => form.set('status', x)} /></label>
                {!loyalty && <label className="flex cursor-pointer items-center justify-between rounded-2xl border border-border p-4"><span className="text-sm font-medium">Allow switching between all plan templates</span><Switch checked={v.custom_select} onChange={(x) => form.set('custom_select', x)} /></label>}
              </div>
            </CardBody>
          </Card>
          {loyalty && <Card>
            <CardHeader title="Features" description="What owners on this loyalty plan can use" />
            <CardBody className="grid gap-2">
              {Object.entries(LOYALTY_FEATURES).map(([k, [l, hint]]) => {
                const locked = k === 'stamp_cards'; const on = locked || !!v.features[k];
                return (
                  <label key={k} className={cn('flex items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5 text-sm transition', locked ? 'cursor-default' : 'cursor-pointer', on ? 'border-primary/40 bg-primary-soft/60' : 'border-border hover:bg-muted/50')}>
                    <span><span className="font-medium">{l}</span><span className="block text-xs text-muted-foreground">{hint}</span></span>
                    <Switch size="sm" checked={on} disabled={locked} onChange={(x) => form.set('features', { ...v.features, [k]: x })} />
                  </label>
                );
              })}
            </CardBody>
          </Card>}
          {!loyalty && <Card>
            <CardHeader title="Features" description="What users on this plan can use"
              actions={<Button size="xs" variant="outline" onClick={() => form.set('features', Object.fromEntries(Object.keys(CARD_FEATURE_LABELS).map((k) => [k, !allOn])))}>{allOn ? 'Clear all' : 'Select all'}</Button>} />
            <CardBody className="space-y-6">
              {[...FEATURE_GROUPS, ['Other', Object.keys(CARD_FEATURE_LABELS).filter((k) => !FEATURE_GROUPS.some(([, ks]) => ks.includes(k)))]].map(([title, keys]) => {
                const ks = keys.filter((k) => CARD_FEATURE_LABELS[k]);
                if (!ks.length) return null;
                const all = ks.every((k) => v.features[k]);
                return (
                  <section key={title}>
                    <div className="mb-2 flex items-center justify-between">
                      <h4 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{title}</h4>
                      <button type="button" className="cursor-pointer text-xs font-medium text-primary hover:underline" onClick={() => form.set('features', { ...v.features, ...Object.fromEntries(ks.map((k) => [k, !all])) })}>{all ? 'Clear group' : 'Select group'}</button>
                    </div>
                    <div className="grid gap-2 sm:grid-cols-2">
                      {ks.map((k) => (
                        <label key={k} className={cn('flex cursor-pointer items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5 text-sm transition', v.features[k] ? 'border-primary/40 bg-primary-soft/60' : 'border-border hover:bg-muted/50')}>
                          {CARD_FEATURE_LABELS[k]}<Switch size="sm" checked={!!v.features[k]} onChange={(x) => form.set('features', { ...v.features, [k]: x })} />
                        </label>
                      ))}
                    </div>
                  </section>
                );
              })}
            </CardBody>
          </Card>}
        </div>
        {loyalty && <Card className="h-fit xl:sticky xl:top-24">
          <CardHeader title={`Card designs (${v.stamp_designs.length} selected)`} description="The stamp card designs an owner on this plan can choose from"
            actions={<><Button size="xs" variant="outline" onClick={() => form.set('stamp_designs', ALL_DESIGNS)}>All</Button><Button size="xs" variant="ghost" onClick={() => form.set('stamp_designs', [])}>None</Button></>} />
          <CardBody className="space-y-2">
            {!v.stamp_designs.length && <p className="rounded-xl bg-warning-soft px-3 py-2 text-sm">Choose at least one design. With none selected, all of them are allowed.</p>}
            {ALL_DESIGNS.map((k) => {
              const d = STAMP_DESIGNS[k]; const Icon = d.icon; const on = v.stamp_designs.includes(k);
              return (
                <div key={k} className="flex items-center gap-2">
                <button type="button" aria-pressed={on} onClick={() => form.set('stamp_designs', on ? v.stamp_designs.filter((x) => x !== k) : [...v.stamp_designs, k])}
                  className={cn('flex min-w-0 flex-1 cursor-pointer items-center gap-3 rounded-xl border-2 p-2.5 text-left transition', on ? 'border-primary bg-primary-soft/60' : 'border-border hover:border-primary/40')}>
                  <span className="grid size-10 shrink-0 place-items-center rounded-lg" style={{ background: d.color }}><span className="grid size-6 place-items-center bg-white/90" style={{ borderRadius: d.shape }}><Icon className="size-3.5" style={{ color: d.color }} /></span></span>
                  <span className="flex-1 text-sm font-medium">{d.name}</span>
                  <span className={cn('grid size-5 place-items-center rounded-full', on ? 'bg-primary text-primary-foreground' : 'border border-border')}>{on && <Check className="size-3" />}</span>
                </button>
                <a href={`/stamps/preview/${k}`} target="_blank" rel="noreferrer" aria-label={`Preview the ${d.name} design`} title="Preview" className="grid size-10 shrink-0 place-items-center rounded-xl border border-border text-muted-foreground transition hover:border-primary hover:text-primary"><Eye className="size-4" /></a>
                </div>
              );
            })}
          </CardBody>
        </Card>}
        {!loyalty && <Card className="h-fit xl:sticky xl:top-24">
          <CardHeader title={`Templates (${v.template_ids.length} selected)`} description={Number(v.no_of_vcards) > 0 ? 'Templates available on this plan' : 'Not needed: this plan includes no profiles (for example a stamp-cards-only plan)'}
            actions={<><Button size="xs" variant="outline" onClick={() => form.set('template_ids', lookups.templates.map((t) => t.id))}>All</Button><Button size="xs" variant="outline" onClick={() => { setTplShow('car'); form.set('template_ids', lookups.templates.filter((t) => /Car sticker/i.test(t.profession || '')).map((t) => t.id)); }}>Car stickers only</Button><Button size="xs" variant="outline" onClick={() => { setTplShow('bag'); form.set('template_ids', lookups.templates.filter((t) => /Luggage tag/i.test(t.profession || '')).map((t) => t.id)); }}>Luggage tags only</Button><Button size="xs" variant="ghost" onClick={() => form.set('template_ids', [])}>None</Button></>} />
          <CardBody>
            <div className="mb-3 flex gap-2">{[['all', 'All templates'], ['car', 'Car stickers'], ['bag', 'Luggage tags']].map(([k, l]) => <Button key={k} size="xs" variant={tplShow === k ? 'default' : 'outline'} onClick={() => setTplShow(k)}>{l}</Button>)}</div>
            {form.errors.template_ids && <p className="mb-3 rounded-xl bg-danger-soft px-3 py-2 text-sm text-danger">{form.errors.template_ids}</p>}
            <div className="grid max-h-[640px] gap-2 overflow-y-auto pr-1 sm:grid-cols-2">
              {lookups.templates.filter((t) => tplShow === 'all' || (tplShow === 'car' ? /Car sticker/i : /Luggage tag/i).test(t.profession || '')).map((t) => {
                const on = v.template_ids.includes(t.id);
                return (
                  <div key={t.id} className={cn('group relative flex items-center rounded-xl border transition', on ? 'border-primary bg-primary-soft/60' : 'border-border hover:border-primary/40')}>
                    <button type="button" role="checkbox" aria-checked={on} onClick={() => toggleTpl(t.id)} className="flex min-w-0 flex-1 cursor-pointer items-center gap-3 rounded-xl p-3 text-left">
                      <span className={cn('grid size-5 shrink-0 place-items-center rounded-md border transition', on ? 'border-primary bg-primary text-primary-foreground' : 'border-input')}>{on && <Check className="size-3.5" strokeWidth={3} />}</span>
                      <span className="min-w-0 flex-1"><span className="block truncate text-sm font-medium">{t.name}</span><span className="block truncate text-xs text-muted-foreground">{t.profession}</span></span>
                    </button>
                    <a href={`/t/preview/${t.slug}`} target="_blank" rel="noreferrer" aria-label={`Preview template ${t.name || t.slug}`} className="mr-2 grid size-8 shrink-0 place-items-center rounded-lg text-muted-foreground opacity-0 transition group-hover:opacity-100 focus-visible:opacity-100 hover:text-primary"><Eye className="size-4" /></a>
                  </div>
                );
              })}
            </div>
          </CardBody>
        </Card>}
      </div>
    </>
  );
}
