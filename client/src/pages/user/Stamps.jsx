/* User portal: stamp cards (loyalty) for restaurants and shops. Overview + share, customers, settings. */
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import { Building2, Eye, Gem, Crown, Star, Trophy, Stamp, Gift, Coffee, Flame, Heart, Leaf, CakeSlice, UtensilsCrossed, Check, Users, QrCode, Copy, Download, Plus, Settings2, ExternalLink, Trash2, Smartphone, LockKeyhole, Sparkles, LayoutDashboard, Pencil, History as HistoryIcon, BarChart3, UserCog, Undo2, ImagePlus, MapPin } from 'lucide-react';
import api from '@/lib/api';
import StampTheme, { themeOf } from './StampTheme';
import { fmtDateTime } from '@/lib/format';
import {
  PageHeader, Card, CardHeader, CardBody, Button, ButtonLink, Field, Input, Textarea, Select, SwitchRow, ColorInput, Dialog, EmptyState, Skeleton, Badge, StatCard,
  TableCard, DataTable, Action, Actions, SearchInput, FilterSelect, Segmented, useList, useForm, run, confirm,
} from '@/components/ui';
import { LookPicker, useLooks } from '@/components/LookPicker';
import { editImage } from '@/components/ImageEditor';

const copy = (text, what) => navigator.clipboard?.writeText(text).then(() => toast.success(`${what} copied`)).catch(() => toast.error('Could not copy'));
/* the five ready-made designs: same names, icons and colours as the public pages (server/src/services/stamps.js) */
export const DESIGNS = {
  classic: { name: 'Classic', color: '#e11d48', icon: Check, gift: Gift, shape: '50%', hero: 'solid' },
  cafe: { name: 'Café', color: '#8a5a3c', icon: Coffee, gift: Gift, shape: '50%', hero: 'solid' },
  grill: { name: 'Grill', color: '#ea580c', icon: Flame, gift: UtensilsCrossed, shape: '16%', hero: 'dark' },
  sweet: { name: 'Sweet', color: '#db2777', icon: Heart, gift: CakeSlice, shape: '50%', hero: 'soft' },
  fresh: { name: 'Fresh', color: '#16a34a', icon: Leaf, gift: Gift, shape: '30%', hero: 'gradient' },
  onyx: { name: 'Onyx Gold', color: '#b8892b', icon: Gem, gift: Crown, shape: '50%', hero: 'onyx' },
  ivory: { name: 'Ivory', color: '#8b6b3e', icon: Star, gift: Gift, shape: '50%', hero: 'ivory' },
  royal: { name: 'Royal Navy', color: '#c9a227', icon: Crown, gift: Trophy, shape: '14px', hero: 'royal' },
  rose: { name: 'Rosé', color: '#b76e79', icon: Heart, gift: Gift, shape: '50%', hero: 'rose' },
  emerald: { name: 'Emerald Luxe', color: '#d4af37', icon: Sparkles, gift: Gem, shape: '30%', hero: 'emerald' },
};
const heroStyle = (kind) => ({
  solid: { background: 'var(--p)', color: '#fff' },
  dark: { background: '#1c1917', color: '#fff', borderBottom: '4px solid var(--p)' },
  soft: { background: 'color-mix(in srgb, var(--p) 13%, #fff)', color: 'var(--p)' },
  gradient: { background: 'linear-gradient(135deg, var(--p), color-mix(in srgb, var(--p) 50%, #022c22))', color: '#fff' },
  onyx: { background: 'linear-gradient(160deg, #1a1814, #050505)', color: '#f3e3b3', borderBottom: '3px solid var(--p)' },
  ivory: { background: '#faf6ee', color: '#3b2f1e', border: '1px solid color-mix(in srgb, var(--p) 40%, #fff)' },
  royal: { background: 'linear-gradient(150deg, #16264f, #0a1230)', color: '#fff', borderBottom: '3px solid var(--p)' },
  rose: { background: 'linear-gradient(135deg, #f6d9dd, #ecc0c8)', color: '#6b2f3a' },
  emerald: { background: 'linear-gradient(150deg, #0f4a38, #052e22)', color: '#f3ecd0', borderBottom: '3px solid var(--p)' },
}[kind]);
const phoneShow = (p) => (p ? `+${p}` : '');
const eventText = (e) => ({
  stamp: `got ${e.qty} stamp${e.qty > 1 ? 's' : ''}`, redeem: 'claimed the reward', reverse: 'stamp or reward undone', bonus: `got ${e.qty} birthday bonus stamp${e.qty > 1 ? 's' : ''}`, blocked: 'stamp refused (too soon)', join: 'joined',
}[e.type] || `stamps set (${e.qty > 0 ? '+' : ''}${e.qty})`);

/* ------------------------------------------------------------ settings / setup form */
function ProgramForm({ program, onSaved, create = false, onCancel, meta = {}, seed = null }) {
  const editing = !!program;
  const [imgs, setImgs] = useState({ stamp: program?.stamp_image || '', reward: program?.reward_image || '' });
  const [busy, setBusy] = useState('');
  const pick = async (kind, file) => {
    if (!file) return;
    const fd = new FormData(); fd.append('image', file); setBusy(kind);
    try { const data = await run(api.post(`/user/stamps/image/${kind}`, fd, { headers: { 'Content-Type': 'multipart/form-data' } })); setImgs((i) => ({ ...i, [kind]: data?.program?.[`${kind}_image`] || '' })); toast.success('Image saved'); } catch { /* run shows the error */ } finally { setBusy(''); }
  };
  const drop = async (kind) => { try { await run(api.delete(`/user/stamps/image/${kind}`)); setImgs((i) => ({ ...i, [kind]: '' })); } catch { /* shown */ } };
  const here = () => navigator.geolocation?.getCurrentPosition((pos) => { form.set('latitude', Number(pos.coords.latitude.toFixed(6))); form.set('longitude', Number(pos.coords.longitude.toFixed(6))); }, () => toast.error('Location is blocked in your browser'), { timeout: 15000 });
  const form = useForm({
    name: program?.name || '', reward: program?.reward || '', stamps_required: program?.stamps_required ?? 8, max_per_visit: program?.max_per_visit ?? 1, cooldown_minutes: program?.cooldown_minutes ?? 30,
    id_mode: program?.id_mode || 'phone', theme: themeOf(program?.theme), design: program?.design || (Array.isArray(meta.designs) && !meta.designs.includes('classic') ? meta.designs[0] : 'classic'), color: program?.color || '#e11d48', message: program?.message || '', terms: program?.terms || '', pin: '', product: program?.product || '', reward_note: program?.reward_note || '', expiry_note: program?.expiry_note || '', refund_note: program?.refund_note || '', branches: (program?.branches || seed?.branches || []).join('\n'), social_links: { ...(program?.social_links || {}) }, contact_phone: program?.contact_phone || '', whatsapp: program?.whatsapp || '', address: program?.address || '', hours: program?.hours || '', offers: program?.offers || '', latitude: program?.latitude ?? '', longitude: program?.longitude ?? '', nearby_on: !!program?.nearby_on, nearby_meters: program?.nearby_meters ?? 300, birthday_bonus: program?.birthday_bonus ?? 0, notify_reward: !!program?.notify_reward, winback_days: program?.winback_days ?? 0, winback_text: program?.winback_text || '', status: program?.status ?? true,
  });
  const [saving, setSaving] = useState(false);
  const v = form.values;
  const save = async () => {
    if (!form.validate({ name: 'required|max:120', reward: 'required|max:160', message: 'max:300', terms: 'max:500' }, { name: 'Business name', reward: 'Reward' })) return;
    setSaving(true);
    try { const data = await run((create ? api.post : api.put)(create ? '/user/stamps/campaigns' : '/user/stamps', { ...v, theme: meta.branding === false ? undefined : v.theme, branches: v.branches.split('\n').map((x) => x.trim()).filter(Boolean) })); form.set('pin', ''); onSaved(data); } catch (e) { form.setErrors(e.errors); } finally { setSaving(false); }
  };
  const looks = useLooks();
  const num = (k) => ({ ...form.input(k), type: 'number', inputMode: 'numeric', onChange: (e) => form.set(k, e.target.value) });
  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_320px]">
      <div className="space-y-6">
        <Card>
          <CardHeader icon={Stamp} title="Your stamp card" description="What customers see on their phone" />
          <CardBody className="grid gap-4 sm:grid-cols-2">
            <Field label="Business name" required error={form.errors.name} className="sm:col-span-2"><Input {...form.input('name')} maxLength={120} placeholder="e.g. Karachi Grill House" /></Field>
            <Field label="Reward" required error={form.errors.reward} hint="What the customer gets when the card is full" className="sm:col-span-2"><Input {...form.input('reward')} maxLength={160} placeholder="e.g. Free dessert" /></Field>
            <Field label="Stamps needed for the reward" error={form.errors.stamps_required}><Input {...num('stamps_required')} min={2} max={30} /></Field>
            <div className="sm:col-span-2">
              <p className="mb-2 text-sm font-medium">Card design</p>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
                {Object.entries(DESIGNS).map(([key, d]) => {
                  const Icon = d.icon; const on = v.design === key; const locked = Array.isArray(meta.designs) && !meta.designs.includes(key) && key !== program?.design;
                  return (
                    <div key={key} className="relative">
                      <button type="button" aria-pressed={on} disabled={locked} title={locked ? 'Not in your plan' : undefined} onClick={() => { form.set('design', key); form.set('color', d.color); }}
                        className={`block w-full overflow-hidden rounded-2xl border-2 bg-card text-left transition ${locked ? 'cursor-not-allowed' : 'cursor-pointer hover:-translate-y-0.5 hover:shadow-md'} ${on ? 'border-primary shadow-md ring-4 ring-primary/15' : 'border-border hover:border-primary/40'}`}>
                        <span className={`grid h-20 place-items-center ${locked ? 'opacity-35 grayscale' : ''}`} style={{ '--p': d.color, ...heroStyle(d.hero) }}>
                          <span className="grid size-9 place-items-center bg-white/90 shadow-sm" style={{ borderRadius: d.shape }}><Icon className="size-[18px]" style={{ color: d.color }} /></span>
                        </span>
                        <span className="flex items-center justify-between gap-2 px-3 py-2.5">
                          <span className={`truncate text-sm font-medium ${locked ? 'text-muted-foreground' : ''}`}>{d.name}</span>
                          {on ? <span className="grid size-5 shrink-0 place-items-center rounded-full bg-primary text-primary-foreground"><Check className="size-3" /></span>
                            : locked ? <LockKeyhole className="size-3.5 shrink-0 text-muted-foreground" /> : null}
                        </span>
                      </button>
                      <a href={`/stamps/preview/${key}`} target="_blank" rel="noreferrer" aria-label={`Preview the ${d.name} design`} title="Preview this design" className="absolute top-2 right-2 grid size-7 place-items-center rounded-full bg-white/90 text-zinc-600 shadow-sm backdrop-blur transition hover:scale-110 hover:text-primary"><Eye className="size-3.5" /></a>
                    </div>
                  );
                })}
              </div>
              {form.errors.design && <p className="mt-1 text-xs text-danger">{form.errors.design}</p>}
              <p className="mt-1.5 text-xs text-muted-foreground">Picking a design sets its suggested colour. You can change the colour below.</p>
            </div>
            <ColorInput label="Card colour" value={v.color} onChange={(c) => form.set('color', c)} />
            <Field label="Short message" error={form.errors.message} hint="Shown at the top of the card" className="sm:col-span-2"><Input {...form.input('message')} maxLength={300} placeholder="e.g. Every 8th visit is on us" /></Field>
            <Field label="Terms" error={form.errors.terms} hint="Optional, shown under the card" className="sm:col-span-2"><Textarea {...form.input('terms')} rows={2} maxLength={500} placeholder="e.g. One stamp per bill of Rs 1,000 or more." /></Field>
          </CardBody>
        </Card>
        <Card>
          <CardHeader icon={Sparkles} title="Premium restaurant templates" description="One tap sets the colours, font, corners and stamp shape. You can still fine-tune everything below." />
          <CardBody>
            <LookPicker stamps locked={meta.branding === false} value={looks.find((l) => l.color === v.color && l.bg === v.theme?.bg && l.hero === v.theme?.hero)?.key || null} onPick={(l) => { form.set('design', l.design); form.set('color', l.color); form.set('theme', { ...v.theme, bg: l.bg, card: l.card, text: l.text, hero: l.hero, hero_text: l.hero_text, font: l.font, corners: l.corners, stamp: l.stamp }); }} />
            {meta.branding === false && <p className="mt-3 text-xs text-muted-foreground">Templates are part of the loyalty plans. Upgrade your plan to use them.</p>}
          </CardBody>
        </Card>
        <StampTheme value={v.theme} onChange={(t) => form.set('theme', t)} color={v.color} shape={DESIGNS[v.design]?.shape} branding={meta.branding !== false} />
        <Card>
          <CardHeader icon={Gift} title="Programme rules" description="Shown to customers on their card, so everyone knows how it works" />
          <CardBody className="grid gap-4 sm:grid-cols-2">
            <Field label="What earns a stamp" error={form.errors.product} hint="The purchase that qualifies" className="sm:col-span-2"><Input {...form.input('product')} maxLength={160} placeholder="e.g. Any coffee, or a bill of Rs 1,000 or more" /></Field>
            <Field label="About the reward" error={form.errors.reward_note} hint="What it includes and any limits" className="sm:col-span-2"><Input {...form.input('reward_note')} maxLength={300} placeholder="e.g. One regular coffee, dine-in only" /></Field>
            <Field label="Expiry rule" error={form.errors.expiry_note} hint="Optional. Say when stamps or the reward expire, if they do." className="sm:col-span-2"><Input {...form.input('expiry_note')} maxLength={300} placeholder="e.g. Stamps expire 6 months after your last visit" /></Field>
            <Field label="Refund rule" error={form.errors.refund_note} hint="What happens to a stamp when a purchase is refunded" className="sm:col-span-2"><Input {...form.input('refund_note')} maxLength={300} placeholder="e.g. A refunded purchase loses its stamp" /></Field>
            <Field label="Branches" error={form.errors.branches} hint={`One per line, up to ${meta.branch_limit || 10}. You can also add branches with their city and address in the Branches tab. Each staff account can be tied to a branch, and stamps are recorded with it.`} className="sm:col-span-2"><Textarea value={v.branches} onChange={(e) => form.set('branches', e.target.value)} rows={3} placeholder={'Gulberg\nDHA'} /></Field>
          </CardBody>
        </Card>
        <Card>
          <CardHeader icon={Smartphone} title="Information on the customer's card" description="Customers see this under their stamps. They can message you on WhatsApp straight from it." />
          <CardBody className="grid gap-4 sm:grid-cols-2">
            <Field label="Offers" error={form.errors.offers} hint="Menu highlights or current deals" className="sm:col-span-2"><Textarea {...form.input('offers')} rows={2} maxLength={500} placeholder="e.g. Two for one on Tuesdays" /></Field>
            <Field label="Opening hours" error={form.errors.hours}><Input {...form.input('hours')} maxLength={200} placeholder="e.g. 9am to 11pm, every day" /></Field>
            <Field label="Address" error={form.errors.address}><Input {...form.input('address')} maxLength={200} placeholder="e.g. 12 Main Boulevard, Lahore" /></Field>
            <Field label="Phone" error={form.errors.contact_phone}><Input {...form.input('contact_phone')} type="tel" placeholder="0300 1234567" /></Field>
            <Field label="WhatsApp number" error={form.errors.whatsapp} hint="With country code, e.g. +92 300 1234567"><Input {...form.input('whatsapp')} type="tel" placeholder="+92 300 1234567" /></Field>
                      {meta.can_social && (
              <div className="sm:col-span-2">
                <p className="mb-2 text-sm font-medium">Social links</p>
                <div className="grid gap-3 sm:grid-cols-2">
                  {[['instagram', 'Instagram', 'instagram.com/yourshop'], ['facebook', 'Facebook', 'facebook.com/yourshop'], ['tiktok', 'TikTok', 'tiktok.com/@yourshop'], ['youtube', 'YouTube', 'youtube.com/@yourshop'], ['x', 'X', 'x.com/yourshop'], ['website', 'Website', 'yourshop.com']].map(([k, l, ph]) => (
                    <Field key={k} label={l} error={form.errors[`social_${k}`]}><Input value={v.social_links?.[k] || ''} onChange={(e) => form.set('social_links', { ...v.social_links, [k]: e.target.value })} placeholder={ph} /></Field>
                  ))}
                </div>
              </div>
            )}
          </CardBody>
        </Card>
        <Card>
          <CardHeader icon={ImagePlus} title="Your own stamp designs" description="Use your logo as the stamp and a picture of the reward. A little celebration plays when a card is full." />
          <CardBody className="grid gap-4 sm:grid-cols-2">
            {!editing ? <p className="text-sm text-muted-foreground sm:col-span-2">Save your stamp card first, then add your images here.</p>
              : meta.branding === false ? <p className="text-sm text-muted-foreground sm:col-span-2">Custom stamp images are not in your plan. <Link to="/user/plans?kind=loyalty" className="font-semibold text-primary hover:underline">See loyalty plans</Link></p>
              : [['stamp', 'Stamp image', 'Shown in each collected stamp. A square logo works best.'], ['reward', 'Reward image', 'Shown on the last circle and beside the reward.']].map(([k, label, hint]) => (
                <Field key={k} label={label} hint={hint}>
                  <div className="flex items-center gap-3">
                    <div className="grid size-14 shrink-0 place-items-center overflow-hidden rounded-2xl border border-border bg-muted">{imgs[k] ? <img src={imgs[k]} alt="" className="size-full object-cover" /> : <ImagePlus className="size-5 text-muted-foreground" />}</div>
                    <label className="inline-flex h-9 cursor-pointer items-center rounded-xl border border-border px-3 text-sm font-medium hover:bg-muted">{busy === k ? 'Uploading…' : imgs[k] ? 'Change' : 'Upload'}<input type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" onChange={(e) => { const fl = e.target.files?.[0]; e.target.value = ''; editImage(fl, {}).then((f) => f && pick(k, f)); }} /></label>
                    {imgs[k] && <Button size="sm" variant="ghost" onClick={() => drop(k)}>Remove</Button>}
                  </div>
                </Field>
              ))}
          </CardBody>
        </Card>
        <Card>
          <CardHeader icon={MapPin} title="Nearby reminder" description="Customers can choose to see a message on their card when they are close to your shop" />
          <CardBody className="grid gap-4 sm:grid-cols-2">
            <Field label="Shop latitude" error={form.errors.latitude}><Input {...num('latitude')} type="number" step="any" placeholder="31.5204" /></Field>
            <Field label="Shop longitude" error={form.errors.longitude}><Input {...num('longitude')} type="number" step="any" placeholder="74.3587" /></Field>
            <div className="sm:col-span-2"><Button type="button" size="sm" variant="outline" onClick={here}><MapPin />Use my current location</Button></div>
            <Field label="Close means within (metres)" error={form.errors.nearby_meters} hint="Between 50 and 5000"><Input {...num('nearby_meters')} min={50} max={5000} /></Field>
            <div className="sm:col-span-2"><SwitchRow id="sp-nearby" title="Show the nearby reminder on the card" description="Works only while the customer has their card open, and only after they agree to share location. Their location never leaves their phone." checked={!!v.nearby_on} onChange={(x) => form.set('nearby_on', x)} /></div>
          </CardBody>
        </Card>
        <Card>
          <CardHeader icon={Sparkles} title="Birthdays and messages" description="Messages go out by WhatsApp or e-mail when your platform has them switched on" />
          <CardBody className="grid gap-4 sm:grid-cols-2">
            <Field label="Birthday bonus stamps" error={form.errors.birthday_bonus} hint="Extra stamps on the first visit on a customer's birthday. 0 = off. Customers add their birthday on their card."><Input {...num('birthday_bonus')} min={0} max={5} /></Field>
            <Field label="Win-back after (days)" error={form.errors.winback_days} hint="Nudge customers who have not visited for this long. 0 = off. Only customers who ticked 'send me offers' get it, once per period."><Input {...num('winback_days')} min={0} max={365} /></Field>
            <Field label="Win-back message" error={form.errors.winback_text} hint="Their card link is added for you" className="sm:col-span-2"><Input {...form.input('winback_text')} maxLength={300} placeholder="e.g. We miss you! Your next coffee is on us." /></Field>
            <div className="sm:col-span-2"><SwitchRow id="sp-notify" title="Tell customers when their reward is ready" description="Sent once when a card becomes full" checked={!!v.notify_reward} onChange={(x) => form.set('notify_reward', x)} /></div>
          </CardBody>
        </Card>
        <Card>
          <CardHeader icon={LockKeyhole} title="Counter and staff" description="Staff add stamps on the counter page with a PIN. Add named staff accounts on the Staff tab." />
          <CardBody className="grid gap-4 sm:grid-cols-2">
            <Field label="Identify customers by" error={form.errors.id_mode} className="sm:col-span-2" hint={v.id_mode === 'cnic'
              ? 'Customers give their CNIC and e-mail. Staff check the original CNIC, and every stamp and reward is confirmed with a code e-mailed to the customer. Only the last 4 digits of a CNIC are kept visible.'
              : 'Customers join with a mobile number. The quickest option.'}>
              <div className={editing && program?.locked_mode ? 'pointer-events-none opacity-60' : ''}><Segmented id="idmode" value={v.id_mode} onChange={(x) => form.set('id_mode', x)} options={[{ value: 'phone', label: 'Mobile number' }, { value: 'cnic', label: 'CNIC + e-mail code' }]} /></div>
              {editing && program?.locked_mode && <p className="mt-1 text-xs text-muted-foreground">Locked: customers have already joined this way.</p>}
            </Field>
            <Field label={editing ? 'New staff PIN' : 'Staff PIN'} required={!editing} error={form.errors.pin} hint={editing ? 'Leave empty to keep the current PIN. Changing it signs every counter out.' : '4 to 8 digits. Share it only with your staff.'}>
              <Input {...form.input('pin')} type="password" inputMode="numeric" maxLength={8} autoComplete="new-password" placeholder="••••" onChange={(e) => form.set('pin', e.target.value.replace(/\D/g, ''))} />
            </Field>
            <Field label="Stamps per visit (most)" error={form.errors.max_per_visit} hint="Most stamps staff can give at once"><Input {...num('max_per_visit')} min={1} max={10} /></Field>
            <Field label="Wait between stamps (minutes)" error={form.errors.cooldown_minutes} hint="Stops the same customer being stamped twice on one bill. 0 = no wait." className="sm:col-span-2"><Input {...num('cooldown_minutes')} min={0} max={1440} /></Field>
            {editing && <div className="sm:col-span-2"><SwitchRow id="sp-status" title="Stamp card is active" description="Turn off to pause it: the customer link shows 'not available'" checked={!!v.status} onChange={(x) => form.set('status', x)} /></div>}
          </CardBody>
        </Card>
        <div className="flex justify-end gap-2">{onCancel && <Button variant="outline" onClick={onCancel}>Cancel</Button>}<Button onClick={save} loading={saving}>{editing ? 'Save changes' : create ? 'Create campaign' : 'Create my stamp card'}</Button></div>
      </div>
      <div className="lg:sticky lg:top-24 lg:self-start">
        <p className="mb-2 text-sm font-medium text-muted-foreground">Preview</p>
        <Preview v={v} />
      </div>
    </div>
  );
}

function Preview({ v }) {
  const n = Math.min(Math.max(parseInt(v.stamps_required, 10) || 8, 2), 30);
  const cols = n <= 5 ? n : 5;
  const filled = Math.min(3, n - 1);
  const d = DESIGNS[v.design] || DESIGNS.classic; const StampIcon = d.icon; const GiftIcon = d.gift;
  return (
    <div className="overflow-hidden rounded-3xl border border-border bg-card shadow-sm" style={{ '--p': /^#[0-9a-f]{6}$/i.test(v.color) ? v.color : '#e11d48' }}>
      <div className="px-5 py-5 text-center" style={heroStyle(d.hero)}>
        <p className="font-display text-lg font-bold">{v.name || 'Your business'}</p>
        <p className="mt-1 text-sm opacity-90">{v.message || 'Collect stamps, get rewarded.'}</p>
      </div>
      <div className="p-5">
        <div className="mb-4 flex items-center gap-3 rounded-2xl p-3" style={{ background: 'color-mix(in srgb, var(--p) 10%, transparent)' }}>
          <GiftIcon className="size-6" style={{ color: 'var(--p)' }} />
          <div><p className="text-[11px] uppercase tracking-wide text-muted-foreground">Your reward</p><p className="font-semibold">{v.reward || 'A free reward'}</p></div>
        </div>
        <div className="grid gap-2" style={{ gridTemplateColumns: `repeat(${cols}, 1fr)` }}>
          {Array.from({ length: n }).map((_, i) => (
            <div key={i} className="grid aspect-square place-items-center border-2 text-xs" style={{ borderRadius: d.shape, ...(i < filled ? { background: 'var(--p)', borderColor: 'var(--p)', color: '#fff' } : { borderStyle: i === n - 1 || v.design === 'grill' ? 'solid' : 'dashed', borderColor: 'color-mix(in srgb, var(--p) 45%, #d6d3d1)', color: 'color-mix(in srgb, var(--p) 30%, transparent)' }) }}>
              {i === n - 1 ? <GiftIcon className="size-3.5" style={i < filled ? undefined : { color: 'var(--p)' }} /> : <StampIcon className="size-3.5" />}
            </div>
          ))}
        </div>
        <p className="mt-3 text-sm text-muted-foreground"><b className="text-foreground">{filled}</b> of {n} stamps</p>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------ overview */
function Overview({ d, goCustomers, onChanged }) {
  const undo = async (e) => { if (await confirm({ title: e.type === 'stamp' ? 'Undo this stamp?' : 'Undo this reward?', description: 'Use this for a refunded purchase or a wrong tap. The record keeps both lines.' })) { await run(api.post(`/user/stamps/events/${e.id}/reverse`, {})).catch(() => {}); onChanged(); } };
  const p = d.program; const s = d.stats;
  const steps = [
    [QrCode, 'Put the QR on your counter or table', (p.id_mode === 'cnic' ? 'Customers scan it, enter their name, CNIC and e-mail, confirm the e-mailed code and get their card. No app to install.' : 'Customers scan it, enter their mobile number and get their card. No app to install.')],
    [Smartphone, 'Staff add stamps at the counter', p.id_mode === 'cnic' ? 'Open the counter link, enter the PIN once, check the original CNIC and type its number. A code is e-mailed to the customer: they read it out and staff confirm.' : 'Open the counter link on a phone or tablet, enter the PIN once, then type the customer\'s number.'],
    [Gift, 'Customers claim their reward', 'When the card is full the customer shows it, staff tap "Give reward".'],
  ];
  const room = d.room;
  const banner = room?.full
    ? <div className="mb-4 rounded-2xl border border-danger/40 bg-danger-soft px-4 py-3 text-sm">Your plan's customer limit ({room.limit.toLocaleString()}) is reached, so new customers cannot register. Existing customers can still collect stamps and claim rewards. <Link to="/user/plans?kind=loyalty" className="font-semibold text-primary hover:underline">Upgrade your loyalty plan</Link> to add more.</div>
    : room?.limit && s.customers >= room.limit * 0.9
      ? <div className="mb-4 rounded-2xl border border-warning/40 bg-warning-soft px-4 py-3 text-sm">You have used {s.customers} of {room.limit.toLocaleString()} customer places. <Link to="/user/plans?kind=loyalty" className="font-semibold text-primary hover:underline">Upgrade your loyalty plan</Link> before it fills up.</div>
      : null;
  return (
    <div className="space-y-6">
      {banner}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard index={0} icon={Users} color="violet" label="Customers" value={d.room?.limit ? `${s.customers} / ${d.room.limit.toLocaleString()}` : s.customers} hint={d.room?.limit ? `${Math.max(0, d.room.limit - s.customers).toLocaleString()} places left in your plan` : `${s.new_this_week} new this week`} />
        <StatCard index={1} icon={Stamp} color="sky" label="Stamps given" value={s.stamps} />
        <StatCard index={2} icon={Gift} color="emerald" label="Rewards given" value={s.redeemed} />
        <StatCard index={3} icon={Sparkles} color="amber" label="Rewards waiting" value={s.rewards_waiting} hint="Customers with a full card" />
      </div>
      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader icon={QrCode} title="Share your stamp card" description="Print the QR code, or put the link on your NFC card" />
          <CardBody className="grid gap-5 sm:grid-cols-[180px_1fr]">
            <div className="space-y-2">
              <img src={d.qr} alt="QR code of your stamp card" className="w-full rounded-2xl border border-border bg-white p-2" />
              <a href={d.qr} download={`${p.slug}-stamp-card-qr.png`} className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-border py-2 text-sm font-medium hover:bg-muted"><Download className="size-4" />Download QR</a>
            </div>
            <div className="min-w-0 space-y-4">
              <div>
                <p className="mb-1 text-[13px] font-medium">Customer link</p>
                <div className="flex gap-2"><Input readOnly value={p.public_url} onFocus={(e) => e.target.select()} /><Button variant="outline" size="icon" onClick={() => copy(p.public_url, 'Link')} aria-label="Copy customer link"><Copy /></Button></div>
                <a href={p.public_url} target="_blank" rel="noreferrer" className="mt-1 inline-flex items-center gap-1 text-xs text-primary hover:underline"><ExternalLink className="size-3" />Open as a customer</a>
              </div>
              <div>
                <p className="mb-1 text-[13px] font-medium">Counter link for staff</p>
                <div className="flex gap-2"><Input readOnly value={p.staff_url} onFocus={(e) => e.target.select()} /><Button variant="outline" size="icon" onClick={() => copy(p.staff_url, 'Link')} aria-label="Copy counter link"><Copy /></Button></div>
                <a href={p.staff_url} target="_blank" rel="noreferrer" className="mt-1 inline-flex items-center gap-1 text-xs text-primary hover:underline"><ExternalLink className="size-3" />Open the counter</a>
              </div>
              {!p.status && <Badge tone="warning">Paused: customers see "not available"</Badge>}
            </div>
          </CardBody>
        </Card>
        <Card>
          <CardHeader icon={LayoutDashboard} title="How it works" />
          <CardBody className="space-y-4">
            {steps.map(([I, t, x], i) => (
              <div key={t} className="flex gap-3"><span className="grid size-9 shrink-0 place-items-center rounded-xl bg-primary-soft text-primary"><I className="size-4.5" /></span><div><p className="text-sm font-semibold">{i + 1}. {t}</p><p className="text-sm text-muted-foreground">{x}</p></div></div>
            ))}
          </CardBody>
        </Card>
      </div>
      <Card>
        <CardHeader title="Recent activity" actions={<Button variant="ghost" size="sm" onClick={goCustomers}>All customers</Button>} />
        <CardBody>
          {d.recent.length ? (
            <ul className="divide-y divide-border">
              {d.recent.map((e) => (
                <li key={e.id} className="flex items-center justify-between gap-3 py-2.5 text-sm">
                  <span className="min-w-0 truncate"><b>{e.name || e.phone || 'Customer'}</b> <span className="text-muted-foreground">{eventText(e)}{e.staff ? ` · ${e.staff}` : ` · ${e.by}`}{e.branch ? ` · ${e.branch}` : ''}</span></span>
                  <span className="flex shrink-0 items-center gap-2 text-xs text-muted-foreground">{fmtDateTime(e.at)}{(e.type === 'stamp' || e.type === 'redeem') && !e.reversed && <button type="button" onClick={() => undo(e)} className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-border px-2 py-1 font-medium text-foreground hover:bg-muted"><Undo2 className="size-3" />Undo</button>}{e.reversed && <Badge tone="outline">Undone</Badge>}</span>
                </li>
              ))}
            </ul>
          ) : <p className="py-6 text-center text-sm text-muted-foreground">Nothing yet. Stamps and rewards will show here.</p>}
        </CardBody>
      </Card>
    </div>
  );
}

/* ------------------------------------------------------------ customers */
function Customers({ program, onChanged }) {
  const list = useList('/user/stamps/customers');
  const [adding, setAdding] = useState(false);
  const [adjust, setAdjust] = useState(null);
  const [hist, setHist] = useState(null);
  const openHistory = (c) => { setHist({ loading: true, name: c.name || c.ident || phoneShow(c.phone), id: c.id }); api.get(`/user/stamps/customers/${c.id}/history`).then(({ data }) => setHist((h) => ({ ...h, ...data, loading: false }))).catch(() => setHist(null)); };
  const undoEvent = async (e) => { if (await confirm({ title: e.type === 'stamp' ? 'Undo this stamp?' : 'Undo this reward?', description: 'Use this for a refunded purchase or a wrong tap.' })) { await run(api.post(`/user/stamps/events/${e.id}/reverse`, {})).catch(() => {}); openHistory({ id: hist.id, name: hist.name }); list.reload(); onChanged(); } };
  const cnic = program.id_mode === 'cnic';
  const blank = { name: '', phone: '', cnic: '', email: '' };
  const form = useForm(blank);
  const act = async (promise) => { await run(promise).catch(() => {}); list.reload(); onChanged(); };
  const add = async () => {
    if (!(cnic ? form.validate({ name: 'required', cnic: 'required', email: 'required' }, { name: 'Name', cnic: 'CNIC', email: 'E-mail' }) : form.validate({ phone: 'required' }, { phone: 'Mobile number' }))) return;
    try { await run(api.post('/user/stamps/customers', form.values)); setAdding(false); form.setValues(blank); list.reload(); onChanged(); } catch (e) { form.setErrors(e.errors); }
  };
  const remove = async (c) => { if (await confirm({ title: `Remove ${c.name || c.ident || phoneShow(c.phone)}?`, description: 'Their card and stamps are deleted. This cannot be undone.' })) act(api.delete(`/user/stamps/customers/${c.id}`)); };
  return (
    <>
      <TableCard title="Customers" list={list} toolbar={<>
        <FilterSelect value={list.params.filter} onChange={(f) => list.set({ filter: f })} placeholder="All customers" options={[{ value: 'ready', label: 'Reward ready' }]} />
        <SearchInput value={list.params.search} onChange={(search) => list.set({ search })} placeholder={cnic ? 'Name, e-mail or last 4 of CNIC' : 'Name or number'} />
        <a href={`/api/user/stamps/export?campaign=${program.id}`} className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-border px-3 text-sm font-medium hover:bg-muted"><Download className="size-4" />Export</a>
        <Button size="sm" onClick={() => setAdding(true)}><Plus />Add customer</Button>
      </>}>
        <DataTable loading={list.loading} rows={list.rows} empty={<EmptyState icon={Users} title="No customers yet" description="Customers appear when they scan your QR code and join, or when staff stamp a new number." />} columns={[
          { key: 'c', label: 'Customer', render: (c) => <div><p className="font-medium">{c.name || 'No name'}</p><p className="text-xs text-muted-foreground">{cnic ? c.ident : phoneShow(c.phone)}{cnic && c.email ? ` · ${c.email}` : ''}</p></div> },
          { key: 's', label: 'Stamps', render: (c) => <span className="tabular-nums"><b>{c.rewards_ready ? program.stamps_required : c.stamps}</b> / {program.stamps_required}</span> },
          { key: 'r', label: 'Rewards', render: (c) => <div className="flex items-center gap-2">{c.rewards_ready > 0 && <Badge tone="success">{c.rewards_ready} ready</Badge>}<span className="text-xs text-muted-foreground">{c.rewards_redeemed} used</span></div> },
          { key: 'l', label: 'Last stamp', render: (c) => <span className="text-muted-foreground">{c.last_stamp_at ? fmtDateTime(c.last_stamp_at) : '-'}</span> },
          { key: '_a', label: '', className: 'text-right', render: (c) => (
            <Actions>
              <Action icon={HistoryIcon} label="History and visits" tone="info" onClick={() => openHistory(c)} />
              <Action icon={Plus} label="Add a stamp" tone="success" onClick={() => act(api.post(`/user/stamps/customers/${c.id}/stamp`, { qty: 1 }))} />
              {c.rewards_ready > 0 && <Action icon={Gift} label="Give the reward" tone="warning" onClick={() => act(api.post(`/user/stamps/customers/${c.id}/redeem`, {}))} />}
              <Action icon={Pencil} label="Correct the stamps" tone="info" onClick={() => setAdjust({ id: c.id, name: c.name || c.ident || phoneShow(c.phone), stamps: c.stamps })} />
              <Action icon={Trash2} label="Remove" tone="danger" onClick={() => remove(c)} />
            </Actions>
          ) },
        ]} />
      </TableCard>
      <Dialog open={adding} onOpenChange={(o) => !o && setAdding(false)} icon={Users} title="Add a customer" description="They get a card straight away; they can open it from the link you share."
        footer={<><Button variant="outline" onClick={() => setAdding(false)}>Cancel</Button><Button onClick={add}>Add customer</Button></>}>
        <div className="space-y-4">
          <Field label={cnic ? 'Name (as on the CNIC)' : 'Name'} required={cnic} error={form.errors.name}><Input {...form.input('name')} maxLength={100} /></Field>
          {cnic ? <>
            <Field label="CNIC number" required error={form.errors.cnic} hint="Check the original CNIC. Only the last 4 digits are kept visible."><Input {...form.input('cnic')} inputMode="numeric" maxLength={15} placeholder="35202-1234567-1" /></Field>
            <Field label="E-mail" required error={form.errors.email} hint="Codes for every stamp and reward go here."><Input {...form.input('email')} type="email" placeholder="name@example.com" /></Field>
            <Field label="Mobile number" error={form.errors.phone}><Input {...form.input('phone')} type="tel" placeholder="0300 1234567 (optional)" /></Field>
          </> : <Field label="Mobile number" required error={form.errors.phone}><Input {...form.input('phone')} type="tel" placeholder="0300 1234567" /></Field>}
        </div>
      </Dialog>
      <Dialog open={!!hist} onOpenChange={(o) => !o && setHist(null)} size="md" icon={HistoryIcon} title="Stamp history" description={hist?.name}
        footer={<Button variant="outline" onClick={() => setHist(null)}>Close</Button>}>
        {hist?.loading ? <Skeleton className="h-32 rounded-2xl" /> : hist && (
          <div className="space-y-4">
            <div className="grid grid-cols-3 gap-3 text-center">
              <div className="rounded-2xl bg-muted/50 p-3"><p className="text-lg font-semibold tabular-nums">{hist.visits}</p><p className="text-xs text-muted-foreground">Visit days</p></div>
              <div className="rounded-2xl bg-muted/50 p-3"><p className="text-lg font-semibold tabular-nums">{hist.avg_days_between ?? '-'}</p><p className="text-xs text-muted-foreground">Days between visits</p></div>
              <div className="rounded-2xl bg-muted/50 p-3"><p className="text-lg font-semibold tabular-nums">{hist.customer?.rewards_redeemed ?? 0}</p><p className="text-xs text-muted-foreground">Rewards used</p></div>
            </div>
            <ul className="max-h-80 divide-y divide-border overflow-y-auto">
              {hist.events.filter((e) => e.type !== 'join').map((e) => (
                <li key={e.id} className="flex items-center justify-between gap-3 py-2 text-sm">
                  <span className={`min-w-0 ${e.reversed ? 'text-muted-foreground line-through' : ''}`}>{eventText(e)}<span className="text-muted-foreground">{e.staff ? ` · ${e.staff}` : ` · ${e.by}`}{e.branch ? ` · ${e.branch}` : ''}</span></span>
                  <span className="flex shrink-0 items-center gap-2 text-xs text-muted-foreground">{fmtDateTime(e.at)}{(e.type === 'stamp' || e.type === 'redeem') && !e.reversed && <button type="button" onClick={() => undoEvent(e)} className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-border px-2 py-1 font-medium text-foreground hover:bg-muted"><Undo2 className="size-3" />Undo</button>}</span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </Dialog>
      <Dialog open={!!adjust} onOpenChange={(o) => !o && setAdjust(null)} icon={Pencil} title="Correct the stamps" description={adjust?.name}
        footer={<><Button variant="outline" onClick={() => setAdjust(null)}>Cancel</Button><Button onClick={async () => { await act(api.post(`/user/stamps/customers/${adjust.id}/adjust`, { stamps: adjust.stamps })); setAdjust(null); }}>Save</Button></>}>
        {adjust && <Field label="Stamps now" hint="Use this to fix a mistake. It is recorded in the activity."><Input type="number" min={0} value={adjust.stamps} onChange={(e) => setAdjust({ ...adjust, stamps: e.target.value })} /></Field>}
      </Dialog>
    </>
  );
}

/* ------------------------------------------------------------ analytics */
export function Analytics() {
  const [days, setDays] = useState(30);
  const [a, setA] = useState(null);
  const [fb, setFb] = useState(null);
  useEffect(() => { api.get('/user/stamps/feedback').then(({ data }) => setFb(data)).catch(() => {}); }, []);
  useEffect(() => { setA(null); api.get(`/user/stamps/analytics?days=${days}`).then(({ data }) => setA(data)).catch((e) => toast.error(e.message)); }, [days]);
  const range = <Segmented id="an-days" value={days} onChange={setDays} options={[{ value: 7, label: '7 days' }, { value: 30, label: '30 days' }, { value: 90, label: '90 days' }]} />;
  if (!a) return <div className="space-y-4"><div className="flex justify-end">{range}</div><div className="grid gap-4 sm:grid-cols-4">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-32 rounded-3xl" />)}</div></div>;
  const max = Math.max(1, ...a.series.map((x) => x.stamps));
  const bars = (rows, empty) => (rows.length ? <ul className="space-y-2.5">{rows.map((r) => <li key={r.name} className="text-sm"><div className="mb-1 flex justify-between"><span className="truncate font-medium">{r.name}</span><span className="tabular-nums text-muted-foreground">{r.stamps}</span></div><div className="h-2 overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full bg-primary" style={{ width: `${(r.stamps / rows[0].stamps) * 100}%` }} /></div></li>)}</ul> : <p className="py-4 text-center text-sm text-muted-foreground">{empty}</p>);
  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between gap-3"><p className="text-sm text-muted-foreground">Numbers for the last {a.days} days unless marked as total.</p>{range}</div>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard index={0} icon={Users} color="violet" label="Customers" value={a.customers} hint={`${a.new_customers} new in this period`} />
        <StatCard index={1} icon={Stamp} color="sky" label="Stamps given" value={a.stamps_period} hint={`${a.stamps_total} in total`} />
        <StatCard index={2} icon={Gift} color="emerald" label="Rewards given" value={a.rewards_redeemed} hint={`${a.redemption_rate}% of rewards earned (total)`} />
        <StatCard index={3} icon={Sparkles} color="amber" label="Returning customers" value={a.returning_customers} hint={`${a.one_visit_customers} came only once`} />
      </div>
      <Card>
        <CardHeader icon={BarChart3} title="Stamps per day" />
        <CardBody>
          <div className="flex h-32 items-end gap-[3px]" role="img" aria-label="Stamps given per day">
            {a.series.map((x) => <div key={x.date} title={`${x.date}: ${x.stamps}`} className="min-w-0 flex-1 rounded-t bg-primary/80" style={{ height: `${Math.max(x.stamps ? 6 : 2, (x.stamps / max) * 100)}%`, opacity: x.stamps ? 1 : 0.25 }} />)}
          </div>
          <div className="mt-2 flex justify-between text-xs text-muted-foreground"><span>{a.series[0]?.date}</span><span>{a.series[a.series.length - 1]?.date}</span></div>
        </CardBody>
      </Card>
      <div className="grid gap-6 lg:grid-cols-2">
        <Card><CardHeader title="Stamps by branch" /><CardBody>{bars(a.by_branch, 'No stamps in this period.')}</CardBody></Card>
        <Card><CardHeader title="Stamps by staff member" /><CardBody>{bars(a.by_staff, 'No stamps in this period.')}</CardBody></Card>
      </div>
      <Card>
        <CardHeader icon={Heart} title="Customer feedback" description={fb?.total ? `${fb.total} response${fb.total > 1 ? 's' : ''}, ${fb.average} out of 5 on average. Anonymous.` : 'Anonymous notes customers send from their card'} />
        <CardBody>
          {fb?.data?.length ? <ul className="divide-y divide-border">{fb.data.map((f) => <li key={f.id} className="flex items-start justify-between gap-3 py-2.5 text-sm"><span className="min-w-0"><b className="text-amber-500">{'★'.repeat(f.rating)}</b><span className="text-muted-foreground">{'★'.repeat(5 - f.rating)}</span> {f.message && <span className="ml-1">{f.message}</span>}</span><span className="shrink-0 text-xs text-muted-foreground">{fmtDateTime(f.at)}</span></li>)}</ul> : <p className="py-4 text-center text-sm text-muted-foreground">No feedback yet.</p>}
        </CardBody>
      </Card>
      <div className="grid gap-4 sm:grid-cols-2">
        <StatCard index={4} icon={Undo2} color="rose" label="Stamps or rewards undone" value={a.undone} hint="Refunds and corrections" />
        <StatCard index={5} icon={LockKeyhole} color="pink" label="Refused attempts" value={a.refused} hint="A stamp tried again too soon" />
      </div>
    </div>
  );
}

/* ------------------------------------------------------------ staff accounts */
function StaffTab({ program, limit }) {
  const [rows, setRows] = useState(null);
  const [edit, setEdit] = useState(null);
  const [branches, setBranches] = useState(program.branches || []);
  const load = () => api.get('/user/stamps/staff').then(({ data }) => { setRows(data.data); setBranches(data.branches || []); }).catch((e) => toast.error(e.message));
  useEffect(() => { load(); }, []);
  const form = useForm({ name: '', role: 'sales', branch: '', pin: '' });
  const open = (row) => { form.setValues(row ? { name: row.name, role: row.role, branch: row.branch || '', pin: '' } : { name: '', role: 'sales', branch: '', pin: '' }); form.setErrors({}); setEdit(row || {}); };
  const save = async () => {
    if (!form.validate({ name: 'required|max:80' }, { name: 'Name' })) return;
    try { await run(edit.id ? api.put(`/user/stamps/staff/${edit.id}`, form.values) : api.post('/user/stamps/staff', form.values)); setEdit(null); load(); } catch (e) { form.setErrors(e.errors); }
  };
  const toggle = async (r) => { await run(api.put(`/user/stamps/staff/${r.id}`, { active: !r.active })).catch(() => {}); load(); };
  const remove = async (r) => { if (await confirm({ title: `Remove ${r.name}?`, description: 'Their PIN stops working. Stamps they gave keep their name in the records.' })) { await run(api.delete(`/user/stamps/staff/${r.id}`)).catch(() => {}); load(); } };
  return (
    <>
      <Card>
        <CardHeader icon={UserCog} title="Staff accounts" description={`Each person gets their own PIN. Every stamp records who gave it and at which branch.${limit ? ` Your plan allows ${limit} per campaign.` : ""}`} actions={<Button size="sm" onClick={() => open(null)}><Plus />Add staff member</Button>} />
        <CardBody>
          {!rows ? <Skeleton className="h-24 rounded-2xl" /> : !rows.length ? <EmptyState icon={UserCog} title="No staff accounts yet" description="Until you add some, everyone uses the shared PIN from Settings and stamps are recorded as 'Counter'." /> : (
            <ul className="divide-y divide-border">
              {rows.map((r) => (
                <li key={r.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                  <div className="min-w-0"><p className="font-medium">{r.name} {!r.active && <Badge tone="warning">Paused</Badge>}</p><p className="text-xs text-muted-foreground">{r.role === 'manager' ? 'Branch manager: can also undo stamps and rewards' : 'Salesperson: adds stamps and gives rewards'}{r.branch ? ` · ${r.branch}` : ''}</p></div>
                  <Actions><Action icon={Pencil} label="Edit" tone="info" onClick={() => open(r)} /><Action icon={LockKeyhole} label={r.active ? 'Pause this account' : 'Turn this account on'} tone="warning" onClick={() => toggle(r)} /><Action icon={Trash2} label="Remove" tone="danger" onClick={() => remove(r)} /></Actions>
                </li>
              ))}
            </ul>
          )}
        </CardBody>
      </Card>
      <Dialog open={!!edit} onOpenChange={(o) => !o && setEdit(null)} icon={UserCog} title={edit?.id ? 'Edit staff member' : 'Add staff member'}
        footer={<><Button variant="outline" onClick={() => setEdit(null)}>Cancel</Button><Button onClick={save}>Save</Button></>}>
        <div className="space-y-4">
          <Field label="Name" required error={form.errors.name}><Input {...form.input('name')} maxLength={80} /></Field>
          <Field label="Role" error={form.errors.role}><Segmented id="st-role" value={form.values.role} onChange={(x) => form.set('role', x)} options={[{ value: 'sales', label: 'Salesperson' }, { value: 'manager', label: 'Branch manager' }]} /></Field>
          <Field label="Branch" error={form.errors.branch} hint={branches.length ? 'Where this person works' : 'Add a branch in the Branches tab first to choose one here'}>
            <Select allowEmpty placeholder="No branch" value={form.values.branch} onChange={(x) => form.set('branch', x)} options={branches.map((b) => ({ value: b, label: b }))} />
          </Field>
          <Field label={edit?.id ? 'New PIN' : 'PIN'} required={!edit?.id} error={form.errors.pin} hint={edit?.id ? 'Leave empty to keep the current PIN' : '4 to 8 digits, different from everyone else\'s'}>
            <Input {...form.input('pin')} type="password" inputMode="numeric" maxLength={8} autoComplete="new-password" onChange={(e) => form.set('pin', e.target.value.replace(/\D/g, ''))} />
          </Field>
        </div>
      </Dialog>
    </>
  );
}

function BranchesTab({ campaigns, limit, onNewCampaign, canAddCampaign, onChanged }) {
  const [rows, setRows] = useState(null);
  const [all, setAll] = useState([]);
  const [edit, setEdit] = useState(null);
  const [staffFor, setStaffFor] = useState(null);
  const apply = (data) => { setRows(data.data); setAll(data.campaigns || []); if (onChanged) onChanged(); };
  const load = () => api.get('/user/stamps/branches').then(({ data }) => { setRows(data.data); setAll(data.campaigns || []); }).catch((e) => toast.error(e.message));
  useEffect(() => { load(); }, []);
  const form = useForm({ name: '', city: '', address: '', phone: '', campaign_ids: [] });
  const sform = useForm({ campaign_id: '', name: '', role: 'sales', pin: '' });
  const openEdit = (b) => { form.setValues(b ? { name: b.name, city: b.city, address: b.address, phone: b.phone, campaign_ids: b.campaigns.map((c) => c.id) } : { name: '', city: '', address: '', phone: '', campaign_ids: all.length === 1 ? [all[0].id] : [] }); form.setErrors({}); setEdit(b || {}); };
  const save = async () => {
    if (!form.validate({ name: 'required|max:60' }, { name: 'Branch name' })) return;
    try { const data = await run(edit.id ? api.put(`/user/stamps/branches/${edit.id}`, form.values) : api.post('/user/stamps/branches', form.values)); apply(data); setEdit(null); } catch (e) { form.setErrors(e.errors); }
  };
  const remove = async (b) => { if (await confirm({ title: `Remove the branch "${b.name}"?`, description: 'It is taken off its campaigns and its staff are left without a branch. Past stamps keep the branch name.' })) { const data = await run(api.delete(`/user/stamps/branches/${b.id}`)).catch(() => null); if (data) apply(data); } };
  const openStaff = (b) => { sform.setValues({ campaign_id: b.campaigns[0]?.id || (all[0]?.id ?? ''), name: '', role: 'sales', pin: '' }); sform.setErrors({}); setStaffFor(b); };
  const saveStaff = async () => {
    if (!sform.validate({ name: 'required|max:80' }, { name: 'Name' })) return;
    try { const data = await run(api.post(`/user/stamps/branches/${staffFor.id}/staff`, sform.values)); apply(data); setStaffFor(null); } catch (e) { sform.setErrors(e.errors); }
  };
  const toggleCamp = (id) => form.set('campaign_ids', form.values.campaign_ids.includes(id) ? form.values.campaign_ids.filter((x) => x !== id) : [...form.values.campaign_ids, id]);
  return (
    <>
      <Card>
        <CardHeader icon={Building2} title="Branches" description={`Your shop locations. Add a branch with its city, then add campaigns and staff straight from it.${limit ? ` Your plan allows ${limit}.` : ''}`} actions={<Button size="sm" onClick={() => openEdit(null)}><Plus />Add branch</Button>} />
        <CardBody>
          {!rows ? <Skeleton className="h-24 rounded-2xl" /> : !rows.length ? <EmptyState icon={MapPin} title="No branches yet" description="Add your first branch, for example Gulberg in Lahore. Staff can then be tied to it and every stamp records where it was given." /> : (
            <div className="grid gap-4 lg:grid-cols-2">
              {rows.map((b) => (
                <div key={b.id} className="rounded-2xl border border-border p-4">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="flex items-center gap-1.5 font-semibold"><MapPin className="size-4 shrink-0 text-primary" /><span className="truncate">{b.name}</span></p>
                      <p className="mt-0.5 text-xs text-muted-foreground">{[b.city, b.address, b.phone].filter(Boolean).join(' · ') || 'No city or address yet'}</p>
                    </div>
                    <Actions><Action icon={Pencil} label="Edit" tone="info" onClick={() => openEdit(b)} /><Action icon={Trash2} label="Remove" tone="danger" onClick={() => remove(b)} /></Actions>
                  </div>
                  <div className="mt-3 grid gap-2 text-sm">
                    <div><span className="text-xs text-muted-foreground">Campaigns</span><div className="mt-1 flex flex-wrap gap-1.5">{b.campaigns.length ? b.campaigns.map((c) => <Badge key={c.id}>{c.name}</Badge>) : <span className="text-xs text-muted-foreground">None yet</span>}</div></div>
                    <div><span className="text-xs text-muted-foreground">Staff</span><div className="mt-1 flex flex-wrap gap-1.5">{b.staff.length ? b.staff.map((a) => <Badge key={a.id} tone={a.active ? undefined : 'warning'}>{a.name}{a.role === 'manager' ? ' (manager)' : ''}{all.length > 1 && a.campaign ? ` · ${a.campaign}` : ''}</Badge>) : <span className="text-xs text-muted-foreground">None yet</span>}</div></div>
                  </div>
                  <div className="mt-4 flex flex-wrap gap-2">
                    <Button size="sm" variant="outline" disabled={!canAddCampaign} onClick={() => onNewCampaign(b.name)}><Plus />New campaign here</Button>
                    <Button size="sm" variant="outline" disabled={!all.length} onClick={() => openStaff(b)}><Plus />Add staff</Button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardBody>
      </Card>
      <Dialog open={!!edit} onOpenChange={(o) => !o && setEdit(null)} icon={MapPin} title={edit?.id ? 'Edit branch' : 'Add branch'}
        footer={<><Button variant="outline" onClick={() => setEdit(null)}>Cancel</Button><Button onClick={save}>Save</Button></>}>
        <div className="space-y-4">
          <Field label="Branch name" required error={form.errors.name}><Input {...form.input('name')} maxLength={60} placeholder="Gulberg" /></Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="City" error={form.errors.city}><Input {...form.input('city')} maxLength={80} placeholder="Lahore" /></Field>
            <Field label="Phone" error={form.errors.phone}><Input {...form.input('phone')} maxLength={30} /></Field>
          </div>
          <Field label="Address" error={form.errors.address}><Input {...form.input('address')} maxLength={255} /></Field>
          {all.length > 0 && (
            <Field label="Campaigns running here" hint="Tick every campaign this branch takes part in">
              <div className="flex flex-wrap gap-2">{all.map((c) => { const on = form.values.campaign_ids.includes(c.id); return <button key={c.id} type="button" aria-pressed={on} onClick={() => toggleCamp(c.id)} className={`inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-xl border px-3 text-sm font-medium transition ${on ? 'border-primary bg-primary-soft text-primary' : 'border-border hover:bg-muted'}`}>{on && <Check className="size-3.5" />}{c.name}</button>; })}</div>
            </Field>
          )}
        </div>
      </Dialog>
      <Dialog open={!!staffFor} onOpenChange={(o) => !o && setStaffFor(null)} icon={UserCog} title={`Add staff to ${staffFor?.name || ''}`}
        footer={<><Button variant="outline" onClick={() => setStaffFor(null)}>Cancel</Button><Button onClick={saveStaff}>Save</Button></>}>
        <div className="space-y-4">
          <Field label="Campaign" required error={sform.errors.campaign_id} hint="The stamp card this person gives stamps on"><Select value={sform.values.campaign_id} onChange={(x) => sform.set('campaign_id', x)} options={all.map((c) => ({ value: c.id, label: c.name }))} /></Field>
          <Field label="Name" required error={sform.errors.name}><Input {...sform.input('name')} maxLength={80} /></Field>
          <Field label="Role" error={sform.errors.role}><Segmented id="bst-role" value={sform.values.role} onChange={(x) => sform.set('role', x)} options={[{ value: 'sales', label: 'Salesperson' }, { value: 'manager', label: 'Branch manager' }]} /></Field>
          <Field label="PIN" required error={sform.errors.pin} hint="4 to 8 digits, different from everyone else's">
            <Input {...sform.input('pin')} type="password" inputMode="numeric" maxLength={8} autoComplete="new-password" onChange={(e) => sform.set('pin', e.target.value.replace(/\D/g, ''))} />
          </Field>
        </div>
      </Dialog>
    </>
  );
}

/* ------------------------------------------------------------ page */
export default function UserStamps() {
  const [d, setD] = useState(null);
  const [tab, setTab] = useState('overview');
  const [cid, setCid] = useState(null);
  const [creating, setCreating] = useState(false);
  const [seed, setSeed] = useState(null); // a new campaign started from a branch begins with that branch
  /* every stamp request names the campaign being looked at (the server reads X-Campaign); the header is dropped when leaving the page */
  const load = (id = cid) => {
    if (id) api.defaults.headers.common['X-Campaign'] = String(id); else delete api.defaults.headers.common['X-Campaign'];
    return api.get('/user/stamps').then(({ data }) => { setD(data); setCid(data.program ? data.program.id : null); }).catch((e) => toast.error(e.message));
  };
  useEffect(() => { load(null); return () => { delete api.defaults.headers.common['X-Campaign']; }; }, []); // eslint-disable-line
  const switchTo = (id) => { if (id === cid) return; setCreating(false); setTab('overview'); setD(null); load(id); };
  const removeCampaign = async () => {
    if (!(await confirm({ title: `Delete the campaign "${d.program.name}"?`, description: 'Its customers, stamps, staff accounts and feedback are deleted for good, and its QR code and link stop working. This cannot be undone.' }))) return;
    await run(api.delete(`/user/stamps/campaigns/${d.program.id}`)).catch(() => null);
    setTab('overview'); setD(null); load(null);
  };
  const header = <PageHeader title="Stamp cards" description="A digital loyalty card for your restaurant or shop. Customers collect stamps and earn a reward, with no app to install." />;
  if (!d) return <>{header}<div className="grid gap-4 sm:grid-cols-4">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-32 rounded-3xl" />)}</div></>;
  if (!d.program && !d.enabled) {
    return (
      <>{header}
        <Card><CardBody><EmptyState icon={Stamp} title="Stamp cards are not in your plan" description="Upgrade to a plan that includes stamp cards to start a loyalty programme for your customers." action={<ButtonLink as={Link} to="/user/plans?kind=loyalty">See loyalty plans</ButtonLink>} /></CardBody></Card>
      </>
    );
  }
  if (!d.program) return <>{header}<ProgramForm program={null} meta={d} onSaved={() => load(null)} /></>;
  const camps = d.campaigns || [];
  const canAdd = d.campaign_limit === null || camps.length < d.campaign_limit;
  const switcher = (
    <div className="mb-5 flex flex-wrap items-center gap-2">
      {camps.length > 1 && camps.map((c) => (
        <button key={c.id} type="button" aria-pressed={c.id === d.program.id && !creating} onClick={() => switchTo(c.id)}
          className={`inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-xl border px-3 text-sm font-medium transition ${c.id === d.program.id && !creating ? 'border-primary bg-primary-soft text-primary' : 'border-border hover:bg-muted'}`}>
          <Stamp className="size-3.5" />{c.name}{!c.status && <span className="text-xs text-muted-foreground">(paused)</span>}
        </button>
      ))}
      <Button size="sm" variant="outline" onClick={() => { setCreating(false); setTab('branches'); }}><MapPin />Branches</Button>
      {canAdd
        ? <Button size="sm" variant="outline" onClick={() => setCreating(true)}><Plus />New campaign</Button>
        : <span className="text-xs text-muted-foreground">Your plan allows {d.campaign_limit} campaign{d.campaign_limit === 1 ? '' : 's'}. <Link to="/user/plans?kind=loyalty" className="font-semibold text-primary hover:underline">Upgrade</Link> to run more.</span>}
    </div>
  );
  if (creating) return <>{header}{switcher}<ProgramForm key="new" create program={null} seed={seed} meta={d} onCancel={() => { setCreating(false); setSeed(null); }} onSaved={(data) => { setCreating(false); setSeed(null); setTab('branches'); setD(null); load(data?.program?.id ?? null); }} /></>;
  return (
    <>
      {header}
      {!d.enabled && <div className="mb-4 rounded-2xl border border-warning/40 bg-warning-soft px-4 py-3 text-sm">Your current plan no longer includes stamp cards, so customers see "not available". <Link to="/user/plans?kind=loyalty" className="font-semibold text-primary hover:underline">Choose a loyalty plan</Link> to turn it back on.</div>}
      {switcher}
      <div className="mb-5 max-w-full overflow-x-auto pb-1"><Segmented id="stamp-tab" value={tab} onChange={setTab} options={[{ value: 'overview', label: 'Overview', icon: LayoutDashboard }, { value: 'customers', label: 'Customers', icon: Users }, ...(d.can_analytics === false ? [] : [{ value: 'analytics', label: 'Analytics', icon: BarChart3 }]), { value: 'branches', label: 'Branches', icon: MapPin }, { value: 'staff', label: 'Staff', icon: UserCog }, { value: 'settings', label: 'Settings', icon: Settings2 }]} /></div>
      {tab === 'overview' && <Overview key={cid} d={d} goCustomers={() => setTab('customers')} onChanged={() => load()} />}
      {tab === 'customers' && <Customers key={cid} program={d.program} onChanged={() => load()} />}
      {tab === 'analytics' && <Analytics key={cid} />}
      {tab === 'branches' && <BranchesTab key={cid} campaigns={camps} limit={d.branch_limit} canAddCampaign={canAdd} onChanged={() => load()} onNewCampaign={(name) => { setSeed({ branches: [name] }); setCreating(true); }} />}
      {tab === 'staff' && <StaffTab key={cid} program={d.program} limit={d.staff_limit} />}
      {tab === 'settings' && <>
        <ProgramForm key={cid} program={d.program} meta={d} onSaved={() => load()} />
        <Card className="mt-6"><CardHeader icon={Trash2} title="Delete this campaign" description="Removes its customers, stamps, staff accounts and feedback, and its QR code and link stop working." actions={<Button variant="outline" onClick={removeCampaign}>Delete campaign</Button>} /></Card>
      </>}
    </>
  );
}
