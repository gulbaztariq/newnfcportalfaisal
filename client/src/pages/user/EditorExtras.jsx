/* Extra Profile editor tabs: media & embeds, payment links, legal pages, QR code, appointments, products, blog, custom pages, advanced */
import { lazy, Suspense, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { motion, AnimatePresence } from 'motion/react';
import { toast } from 'sonner';
import { Youtube as YtIcon, Instagram as InstaIcon, Linkedin as LinkedIcon } from '@/components/BrandIcons';
import {
  Film, Image as ImageIcon, Code2, MapPin, Plus, Trash2, Wallet, FileText, QrCode, Download,
  CalendarClock, Package, Copy, Landmark, Smartphone, Pencil, Newspaper, FileStack, X, Globe2, Upload, CheckCircle2, Clock3, ShieldCheck, Wifi, Car, Briefcase,
} from 'lucide-react';
import api, { toFormData } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { cn } from '@/lib/cn';
import { PK_BANKS, PK_WALLETS, kindOf } from '@/lib/pkBanks';
import { Card, CardHeader, CardBody, Button, ButtonLink, Field, Input, Textarea, Select, Switch, SwitchRow, ImageUpload, ColorInput, Dialog, EmptyState, Skeleton, Badge, Segmented, run, confirm, useForm } from '@/components/ui';
import AiButton from '@/components/AiButton';

const RichText = lazy(() => import('@/components/ui/RichText'));
const Editor = (p) => <Suspense fallback={<Skeleton className="h-48 rounded-xl" />}><RichText {...p} /></Suspense>;
const DAYS = [['mon', 'Monday'], ['tue', 'Tuesday'], ['wed', 'Wednesday'], ['thu', 'Thursday'], ['fri', 'Friday'], ['sat', 'Saturday'], ['sun', 'Sunday']];
export const LANGUAGES = [['en', 'English'], ['ar', 'Arabic (RTL)'], ['ur', 'Urdu (RTL)'], ['fa', 'Persian (RTL)'], ['hi', 'Hindi'], ['fr', 'French'], ['es', 'Spanish'], ['de', 'German'], ['pt', 'Portuguese'], ['it', 'Italian'], ['tr', 'Turkish'], ['ru', 'Russian'], ['zh', 'Chinese'], ['vi', 'Vietnamese']];

/* ------------------------------------------------------------- car details (car sticker profiles) */
export function CarTab({ v, form, locked, Upgrade, vcardId }) {
  const c = (v.extras || {}).car || {};
  const set = (patch) => form.set('extras', { ...(v.extras || {}), car: { enabled: true, ...c, ...patch } });
  const [busy, setBusy] = useState(false);
  if (locked('car_details')) return <Card><CardHeader icon={Car} title="Car details" /><CardBody><Upgrade what="Car details" /></CardBody></Card>;
  const upload = async (file) => {
    if (!file) return;
    setBusy(true);
    try { const fd = new FormData(); fd.append('photo', file); const d = await run(api.post(`/user/vcards/${vcardId}/car-photo`, fd), 'Car photo saved'); set({ photo: d.data.photo }); } catch { /* run() already showed the error */ } finally { setBusy(false); }
  };
  const drop = async () => { try { await run(api.delete(`/user/vcards/${vcardId}/car-photo`), 'Car photo removed'); set({ photo: '' }); } catch { /* shown */ } };
  const T = (key, label, props = {}) => <Field label={label} error={form.errors[`car_${key}`]}><Input value={c[key] || ''} onChange={(e) => set({ [key]: e.target.value })} {...props} /></Field>;
  return (
    <>
      <Card>
        <CardHeader icon={Car} title="Car details" description="Shown on your sticker page: the number plate, the car and its photo." />
        <CardBody className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            {T('reg', 'Number plate', { maxLength: 20, placeholder: 'e.g. ABC 123', className: 'uppercase' })}
            {T('make', 'Make', { maxLength: 40, placeholder: 'Toyota' })}
            {T('model', 'Model', { maxLength: 40, placeholder: 'Corolla' })}
            {T('color', 'Colour', { maxLength: 30, placeholder: 'White' })}
            {T('year', 'Year', { maxLength: 4, inputMode: 'numeric', placeholder: '2022' })}
          </div>
          <Field label="Car photo" hint="A clear picture helps people confirm they are scanning the right car (up to 5 MB)">
            <div className="flex items-center gap-3">
              {c.photo && <img src={c.photo} alt="" className="h-20 w-32 rounded-xl border object-cover" />}
              <label className={cn('inline-flex h-9 cursor-pointer items-center gap-2 rounded-xl bg-primary px-4 text-sm font-medium text-primary-foreground', busy && 'pointer-events-none opacity-60')}><Upload className="size-4" />{c.photo ? 'Change photo' : 'Upload photo'}<input type="file" accept="image/*" className="sr-only" onChange={(e) => { upload(e.target.files?.[0]); e.target.value = ''; }} /></label>
              {c.photo && <Button type="button" variant="outline" onClick={drop}>Remove</Button>}
            </div>
          </Field>
        </CardBody>
      </Card>
      <Card>
        <CardHeader icon={ShieldCheck} title="Emergency information" description="Shown to anyone who scans the sticker, so add only what you are happy to share." />
        <CardBody className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Blood group"><Select value={c.blood_group || ''} allowEmpty placeholder="Not shown" onChange={(x) => set({ blood_group: x })} options={['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'].map((b) => ({ value: b, label: b }))} /></Field>
            {T('insurance', 'Insurance company', { maxLength: 80 })}
            {T('emergency_name', 'Emergency contact 1 name', { maxLength: 60 })}
            {T('emergency_phone', 'Emergency contact 1 phone', { maxLength: 25, inputMode: 'tel' })}
            {T('emergency2_name', 'Emergency contact 2 name', { maxLength: 60 })}
            {T('emergency2_phone', 'Emergency contact 2 phone', { maxLength: 25, inputMode: 'tel' })}
          </div>
          <Field label="Note for first responders"><Textarea rows={3} maxLength={300} value={c.note || ''} onChange={(e) => set({ note: e.target.value })} /></Field>
        </CardBody>
      </Card>
    </>
  );
}

/* ------------------------------------------------------------- luggage details (lost baggage tag profiles) */
export function BagTab({ v, form, locked, Upgrade, vcardId }) {
  const c = (v.extras || {}).bag || {};
  const set = (patch) => form.set('extras', { ...(v.extras || {}), bag: { enabled: true, ...c, ...patch } });
  const [busy, setBusy] = useState(false);
  if (locked('bag_details')) return <Card><CardHeader icon={Briefcase} title="Luggage details" /><CardBody><Upgrade what="Luggage details" /></CardBody></Card>;
  const upload = async (file) => {
    if (!file) return;
    setBusy(true);
    try { const fd = new FormData(); fd.append('photo', file); const d = await run(api.post(`/user/vcards/${vcardId}/bag-photo`, fd), 'Bag photo saved'); set({ photo: d.data.photo }); } catch { /* run() already showed the error */ } finally { setBusy(false); }
  };
  const drop = async () => { try { await run(api.delete(`/user/vcards/${vcardId}/bag-photo`), 'Bag photo removed'); set({ photo: '' }); } catch { /* shown */ } };
  const T = (key, label, props = {}) => <Field label={label}><Input value={c[key] || ''} onChange={(e) => set({ [key]: e.target.value })} {...props} /></Field>;
  return (
    <>
      <Card>
        <CardHeader icon={Briefcase} title="Luggage details" description="Shown on your bag tag page so whoever finds the bag can recognise it and reach you." />
        <CardBody className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            {T('tag', 'Tag number', { maxLength: 30, placeholder: 'e.g. NFC-1042', className: 'uppercase' })}
            {T('brand', 'Brand', { maxLength: 40, placeholder: 'Samsonite' })}
            {T('kind', 'Type of bag', { maxLength: 40, placeholder: 'Suitcase, backpack...' })}
            {T('color', 'Colour', { maxLength: 30, placeholder: 'Blue' })}
            {T('size', 'Size', { maxLength: 30, placeholder: 'Large / 28 in' })}
            {T('trip', 'Trip (optional)', { maxLength: 80, placeholder: 'Lahore to Dubai, 14 Jan' })}
            {T('reward', 'Reward (optional)', { maxLength: 80, placeholder: 'Reward for returning it' })}
          </div>
          <Field label="Bag photo" hint="A clear picture helps staff match the bag quickly (up to 5 MB)">
            <div className="flex items-center gap-3">
              {c.photo && <img src={c.photo} alt="" className="h-20 w-32 rounded-xl border object-cover" />}
              <label className={cn('inline-flex h-9 cursor-pointer items-center gap-2 rounded-xl bg-primary px-4 text-sm font-medium text-primary-foreground', busy && 'pointer-events-none opacity-60')}><Upload className="size-4" />{c.photo ? 'Change photo' : 'Upload photo'}<input type="file" accept="image/*" className="sr-only" onChange={(e) => { upload(e.target.files?.[0]); e.target.value = ''; }} /></label>
              {c.photo && <Button type="button" variant="outline" onClick={drop}>Remove</Button>}
            </div>
          </Field>
          <Field label="Message to the finder"><Textarea rows={3} maxLength={300} value={c.note || ''} onChange={(e) => set({ note: e.target.value })} /></Field>
        </CardBody>
      </Card>
      <Card>
        <CardHeader icon={ShieldCheck} title="Other people to call" description="If you cannot answer, the finder can call these people. Add only numbers you are happy to share." />
        <CardBody className="grid gap-4 sm:grid-cols-2">
          {T('contact_name', 'Contact 1 name', { maxLength: 60 })}
          {T('contact_phone', 'Contact 1 phone', { maxLength: 25, inputMode: 'tel' })}
          {T('contact2_name', 'Contact 2 name', { maxLength: 60 })}
          {T('contact2_phone', 'Contact 2 phone', { maxLength: 25, inputMode: 'tel' })}
        </CardBody>
      </Card>
    </>
  );
}

/* ------------------------------------------------------------- media */
export function MediaTab({ v, form, locked, Upgrade, vcardId, onVideo }) {
  const [uploading, setUploading] = useState(false);
  const uploadVideo = async (file) => {
    if (!file) return;
    setUploading(true);
    try { const d = await run(api.post(`/user/vcards/${vcardId}/cover-video`, toFormData({ video: file }))); onVideo(d.data); } catch { /* toast shown */ } finally { setUploading(false); }
  };
  const list = (k) => v[k] || [];
  return (
    <>
      <Card>
        <CardHeader icon={Film} title="Cover media" description="Show an image, a looping video or a YouTube video at the top of your card" />
        <CardBody className="space-y-4">
          <Segmented id="cover" value={v.cover_type || 'image'} onChange={(x) => form.set('cover_type', x)} options={[{ value: 'image', label: 'Image', icon: ImageIcon }, { value: 'video', label: 'Video', icon: Film }, { value: 'youtube', label: 'YouTube', icon: YtIcon }]} />
          <AnimatePresence mode="wait">
            <motion.div key={v.cover_type || 'image'} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}>
              {(v.cover_type || 'image') === 'image' && <p className="text-sm text-muted-foreground">Upload the cover image in <b>Basic details</b>.</p>}
              {v.cover_type === 'video' && (
                <div className="space-y-3">
                  {v.cover_video && <video src={v.cover_video} className="aspect-[3/1] w-full rounded-2xl object-cover" autoPlay muted loop playsInline />}
                  <label className="flex cursor-pointer items-center gap-3 rounded-2xl border-2 border-dashed border-border p-4 transition hover:border-primary/50">
                    <input type="file" accept="video/mp4,video/webm" className="sr-only" onChange={(e) => uploadVideo(e.target.files[0])} />
                    <span className="grid size-10 place-items-center rounded-xl bg-primary-soft text-primary"><Upload className="size-4.5" /></span>
                    <span className="text-sm"><b>{uploading ? 'Uploading...' : v.cover_video ? 'Replace video' : 'Upload a video'}</b><span className="block text-xs text-muted-foreground">MP4 or WebM, up to 25 MB. Plays muted with a sound toggle.</span></span>
                  </label>
                </div>
              )}
              {v.cover_type === 'youtube' && (
                <Field label="YouTube link" error={form.errors.youtube_link} hint="Plays muted in a loop as your cover">
                  <Input icon={YtIcon} value={v.youtube_link || ''} onChange={(e) => form.set('youtube_link', e.target.value)} placeholder="https://youtube.com/watch?v=..." />
                </Field>
              )}
            </motion.div>
          </AnimatePresence>
        </CardBody>
      </Card>
      <Card>
        <CardHeader icon={Code2} title="Embeds" description="Show social posts, videos or any web page inside your card" />
        <CardBody className="space-y-4">
          {locked('instagram_embed') ? <Upgrade what="Instagram embed" /> : <Field label="Instagram post or reel" error={form.errors.instagram_embed}><Input icon={InstaIcon} value={v.instagram_embed || ''} onChange={(e) => form.set('instagram_embed', e.target.value)} placeholder="https://www.instagram.com/p/..." /></Field>}
          {locked('linkedin_embed') ? <Upgrade what="LinkedIn embed" /> : <Field label="LinkedIn post" error={form.errors.linkedin_embed} hint="Paste the post URL or its Embed code"><Input icon={LinkedIcon} value={v.linkedin_embed || ''} onChange={(e) => form.set('linkedin_embed', e.target.value)} placeholder="https://www.linkedin.com/posts/..." /></Field>}
          {locked('iframes') ? <Upgrade what="iFrames" /> : (
            <div>
              <div className="mb-2 flex items-center justify-between"><p className="text-[13px] font-medium">iFrames (https only, up to 5)</p><Button size="xs" variant="soft" onClick={() => form.set('iframes', [...list('iframes'), { title: '', url: '' }])} disabled={list('iframes').length >= 5}><Plus />Add</Button></div>
              <div className="space-y-2">
                {list('iframes').map((f, i) => (
                  <div key={i} className="flex gap-2">
                    <Input className="w-40" placeholder="Title" value={f.title} onChange={(e) => form.set('iframes', list('iframes').map((x, j) => (j === i ? { ...x, title: e.target.value } : x)))} />
                    <Input className="flex-1" placeholder="https://..." value={f.url} onChange={(e) => form.set('iframes', list('iframes').map((x, j) => (j === i ? { ...x, url: e.target.value } : x)))} />
                    <Button variant="danger-soft" size="icon" onClick={() => form.set('iframes', list('iframes').filter((_, j) => j !== i))} aria-label="Remove"><Trash2 /></Button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </CardBody>
      </Card>
      <Card>
        <CardHeader icon={MapPin} title="Location map" description='In Google Maps choose Share → "Embed a map" and paste the code here' />
        <CardBody className="space-y-3">
          <Field error={form.errors.location_embed}><Textarea rows={2} value={v.location_embed || ''} onChange={(e) => form.set('location_embed', e.target.value)} placeholder='<iframe src="https://www.google.com/maps/embed?pb=..."></iframe>' /></Field>
          {/^https:\/\/(www\.)?google\.[a-z.]+\/maps\/embed/.test(v.location_embed || '') && <iframe title="map preview" src={v.location_embed} className="h-56 w-full rounded-2xl border border-border" loading="lazy" />}
        </CardBody>
      </Card>
    </>
  );
}

/* ------------------------------------------------------ payment links */
const PAY_TYPES = [{ value: 'link', label: 'Payment link' }, { value: 'paypal', label: 'PayPal' }, { value: 'upi', label: 'UPI / wallet' }, { value: 'bank', label: 'Bank' }, { value: 'crypto', label: 'Crypto' }];
/** bank & wallet accounts: as many as wanted; the card shows each with Copy buttons so the number can be pasted into a banking app */
/** bank / wallet name: type freely, or pick from a list that opens on focus and narrows while typing */
function NameSuggest({ value, onChange }) {
  const [open, setOpen] = useState(false);
  const q = (value || '').trim().toLowerCase();
  const opts = [...PK_BANKS, ...PK_WALLETS].filter((n) => !q || n.toLowerCase().includes(q)).slice(0, 8);
  return (
    <div className="relative">
      <Input placeholder="Choose or type a name" value={value} autoComplete="off" onFocus={() => setOpen(true)} onBlur={() => setTimeout(() => setOpen(false), 120)} onChange={(e) => { onChange(e.target.value); setOpen(true); }} />
      {open && opts.length > 0 && !opts.some((n) => n.toLowerCase() === q) && (
        <ul role="listbox" className="absolute top-full right-0 left-0 z-30 mt-1 max-h-56 overflow-auto rounded-xl border border-border bg-card p-1 shadow-lift">
          {opts.map((n) => <li key={n} role="option" aria-selected="false" onMouseDown={(e) => { e.preventDefault(); onChange(n); setOpen(false); }} className="cursor-pointer rounded-lg px-3 py-1.5 text-sm hover:bg-muted">{n}</li>)}
        </ul>
      )}
    </div>
  );
}

function BankAccountsCard({ v, form }) {
  const list = v.bank_accounts || [];
  const upd = (i, patch) => form.set('bank_accounts', list.map((x, j) => (j === i ? { ...x, ...patch } : x)));
  return (
    <Card>
      <CardHeader icon={Landmark} title="Bank & wallet accounts" description="Add as many accounts as you like. Visitors get a Copy button for each number, ready to paste into their banking app."
        actions={<Button size="sm" onClick={() => form.set('bank_accounts', [...list, { kind: 'bank', name: '', title: '', account: '', iban: '', note: '' }])}><Plus />Add account</Button>} />
      <CardBody>
        {!list.length ? <EmptyState icon={Landmark} title="No accounts yet" description="Add a bank account, Easypaisa, JazzCash or any other wallet." /> : (
          <div className="space-y-3">
            {list.map((a, i) => (
              <motion.div layout key={i} className="space-y-3 rounded-2xl border border-border p-3.5">
                <div className="flex flex-wrap items-end gap-3">
                  <Field label="Bank or wallet" className="min-w-52 flex-[2]" hint="Pick from the list or type your own">
                    <NameSuggest value={a.name || ''} onChange={(name) => upd(i, { name, kind: kindOf(name) })} />
                  </Field>
                  <Segmented size="sm" id={`bk-${i}`} value={a.kind || 'bank'} onChange={(x) => upd(i, { kind: x })} options={[{ value: 'bank', label: 'Bank', icon: Landmark }, { value: 'wallet', label: 'Wallet', icon: Smartphone }]} />
                  <Button variant="danger-soft" size="icon" onClick={() => form.set('bank_accounts', list.filter((_, j) => j !== i))} aria-label="Remove account"><Trash2 /></Button>
                </div>
                <div className="grid gap-3 sm:grid-cols-2">
                  <Field label="Account title"><Input placeholder="Name on the account" value={a.title || ''} onChange={(e) => upd(i, { title: e.target.value })} /></Field>
                  <Field label={a.kind === 'wallet' ? 'Mobile / account number' : 'Account number'}><Input inputMode="text" placeholder={a.kind === 'wallet' ? '03XX XXXXXXX' : 'Account number'} value={a.account || ''} onChange={(e) => upd(i, { account: e.target.value })} /></Field>
                  <Field label="IBAN (optional)"><Input placeholder="PK00 XXXX 0000 0000 0000 0000" value={a.iban || ''} onChange={(e) => upd(i, { iban: e.target.value })} /></Field>
                  <Field label="Note (optional)"><Input placeholder="Branch, purpose, e.g. for invoices" value={a.note || ''} onChange={(e) => upd(i, { note: e.target.value })} /></Field>
                </div>
                {(a.account || a.iban) && (
                  <div className="flex flex-wrap gap-2">
                    {a.account && <Button size="sm" variant="outline" onClick={() => { navigator.clipboard?.writeText(a.account); toast.success('Number copied'); }}><Copy />Copy number</Button>}
                    {a.iban && <Button size="sm" variant="outline" onClick={() => { navigator.clipboard?.writeText(String(a.iban).replace(/\s+/g, '')); toast.success('IBAN copied'); }}><Copy />Copy IBAN</Button>}
                  </div>
                )}
              </motion.div>
            ))}
          </div>
        )}
        {list.some((a) => !(a.name && (a.account || a.iban))) && <p className="mt-3 rounded-xl bg-warning-soft px-3.5 py-2.5 text-sm text-warning">Some accounts are not shown on your card yet: each one needs a bank or wallet name and an account number or IBAN.</p>}
        <p className="mt-3 text-xs text-muted-foreground">Accounts appear in the "Pay Me" section of your card. An account needs a name and an account number or IBAN to be shown.</p>
      </CardBody>
    </Card>
  );
}

export function PaymentLinksTab({ v, form, locked, Upgrade }) {
  const list = v.payment_links || [];
  const upd = (i, patch) => form.set('payment_links', list.map((x, j) => (j === i ? { ...x, ...patch } : x)));
  return (
    <>
    {v.sections?.payments === false && <div className="rounded-2xl border border-warning/30 bg-warning-soft p-4 text-sm">The <b>Pay Me</b> section is switched off, so nothing here is shown on your card. Turn it on under <b>Design &rsaquo; Sections</b>.</div>}
    <BankAccountsCard v={v} form={form} />
    <Card>
      <CardHeader icon={Wallet} title="Payment links" description="Let people pay you straight from your card (PayPal.me, Stripe links, UPI...)"
        actions={!locked('payment_links') && <Button size="sm" onClick={() => form.set('payment_links', [...list, { label: '', url: '', type: 'link' }])}><Plus />Add</Button>} />
      <CardBody>
        {locked('payment_links') ? <Upgrade what="Payment links" /> : !list.length ? <EmptyState icon={Wallet} title="No payment links yet" /> : (
          <div className="space-y-2">
            {list.map((l, i) => (
              <motion.div layout key={i} className="flex flex-wrap items-center gap-2 rounded-2xl border border-border p-3">
                <div className="w-40"><Select value={l.type} onChange={(x) => upd(i, { type: x })} options={PAY_TYPES} /></div>
                <Input className="min-w-36 flex-1" placeholder="Label, e.g. Pay with PayPal" value={l.label} onChange={(e) => upd(i, { label: e.target.value })} />
                <Input className="min-w-52 flex-[2]" placeholder="https://" value={l.url} onChange={(e) => upd(i, { url: e.target.value })} />
                <Button variant="danger-soft" size="icon" onClick={() => form.set('payment_links', list.filter((_, j) => j !== i))} aria-label="Remove"><Trash2 /></Button>
              </motion.div>
            ))}
          </div>
        )}
      </CardBody>
    </Card>
    </>
  );
}

/* ----------------------------------------------------------- legal */
/** Wi-Fi: a Connect button on the card that shows the network, its password and a QR code phones can scan to join */
export function WifiTab({ v, form, locked, Upgrade }) {
  const w = (v.extras || {}).wifi || { enabled: false, ssid: '', security: 'WPA', password: '', hidden: false };
  const set = (patch) => form.set('extras', { ...(v.extras || {}), wifi: { ...w, ...patch } });
  const [show, setShow] = useState(false);
  if (locked('wifi')) return <Card><CardHeader icon={Wifi} title="Wi-Fi" /><CardBody><Upgrade what="The Wi-Fi connect button" /></CardBody></Card>;
  const open = w.security === 'nopass';
  return (
    <Card>
      <CardHeader icon={Wifi} title="Wi-Fi" description="A Wi-Fi button appears on your card. Visitors tap it to see the network, copy the password or scan a QR code to join." />
      <CardBody className="space-y-4">
        <SwitchRow id="wf-on" title="Show the Wi-Fi button on my card" description="Anyone who opens your card can see this network and password, so use a guest network." checked={!!w.enabled} onChange={(on) => set({ enabled: on })} />
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Network name" required={!!w.enabled} error={form.errors.wifi_ssid} hint="Exactly as it appears on phones (up to 32 characters)"><Input value={w.ssid || ''} maxLength={32} autoComplete="off" onChange={(e) => set({ ssid: e.target.value })} placeholder="e.g. Cafe Guest" /></Field>
          <Field label="Security"><Select value={w.security || 'WPA'} onChange={(x) => set({ security: x, ...(x === 'nopass' ? { password: '' } : {}) })} options={[{ value: 'WPA', label: 'WPA / WPA2 / WPA3 (most networks)' }, { value: 'WEP', label: 'WEP (old)' }, { value: 'nopass', label: 'Open, no password' }]} /></Field>
          {!open && (
            <Field label="Password" required={!!w.enabled} error={form.errors.wifi_password} hint="8 to 63 characters">
              <div className="flex gap-2"><Input type={show ? 'text' : 'password'} value={w.password || ''} maxLength={63} autoComplete="off" onChange={(e) => set({ password: e.target.value })} /><Button type="button" variant="outline" onClick={() => setShow((x) => !x)}>{show ? 'Hide' : 'Show'}</Button></div>
            </Field>
          )}
        </div>
        <SwitchRow id="wf-hid" title="Hidden network" description="Turn on if the network name is not broadcast" checked={!!w.hidden} onChange={(on) => set({ hidden: on })} />
      </CardBody>
    </Card>
  );
}

export function LegalTab({ v, form }) {
  return (
    <>
      <Card><CardHeader icon={FileText} title="Terms & Conditions" description="Linked in your card's footer when filled" /><CardBody><Editor value={v.terms_conditions || ''} onChange={(x) => form.set('terms_conditions', x)} height={200} /></CardBody></Card>
      <Card><CardHeader icon={ShieldCheck} title="Privacy Policy" /><CardBody><Editor value={v.privacy_policy || ''} onChange={(x) => form.set('privacy_policy', x)} height={200} /></CardBody></Card>
    </>
  );
}

/* ------------------------------------------------------------ QR */
/** PNG of the saved QR. A styled code only exists as SVG on the server, so it is drawn to a canvas here. */
async function downloadQrPng(vcardId, alias, size) {
  try {
    const r = await fetch(`/api/user/vcards/${vcardId}/qrcode?inline=1&size=${size}`, { credentials: 'include' });
    const blob = await r.blob();
    let out = blob;
    if (blob.type.includes('svg')) {
      const img = new Image(); const u = URL.createObjectURL(blob);
      await new Promise((ok, no) => { img.onload = ok; img.onerror = no; img.src = u; });
      const c = document.createElement('canvas'); c.width = size; c.height = size; c.getContext('2d').drawImage(img, 0, 0, size, size); URL.revokeObjectURL(u);
      out = await new Promise((ok) => c.toBlob(ok, 'image/png'));
    }
    const a = document.createElement('a'); a.href = URL.createObjectURL(out); a.download = `${alias || 'card'}-qr.png`; a.click(); toast.success('QR code downloaded'); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  } catch { toast.error('Could not make the PNG. Save the card first, then try again.'); }
}

export function QrTab({ v, form, locked, vcardId, alias, rev }) {
  const q = v.qr_settings || {};
  const set = (k, x) => form.set('qr_settings', { ...q, [k]: x });
  const [link, setLink] = useState(null);
  useEffect(() => { if (vcardId) api.get(`/user/vcards/${vcardId}/short-link`).then(({ data }) => setLink(data.data)).catch(() => {}); }, [vcardId]);
  return (
    <Card>
      <CardHeader icon={QrCode} title="QR code" description="Colours apply after saving" />
      <CardBody className="grid gap-6">
        <div className="space-y-4">
          {link && (
            <div className="rounded-2xl border border-primary/30 bg-primary-soft/50 p-4 text-sm">
              <p className="font-medium">This QR code opens your dynamic link</p>
              <div className="mt-2 flex items-center gap-2">
                <code className="min-w-0 flex-1 truncate rounded-lg bg-card px-2.5 py-1.5 text-xs">{link.short_url}</code>
                <Button size="sm" variant="outline" onClick={() => { navigator.clipboard?.writeText(link.short_url); toast.success('Link copied'); }}>Copy</Button>
              </div>
              <p className="mt-2 text-xs text-muted-foreground">It points to this card now; you can send it somewhere else later without reprinting. <Link to="/user/short-links" className="font-medium text-primary hover:underline">Manage links</Link> · {link.clicks} scans</p>
            </div>
          )}
          {locked('custom_qrcode') ? <p className="rounded-xl bg-warning-soft px-4 py-3 text-sm text-warning">Custom QR colours need a plan with the Custom QR code feature.</p> : (
            <div className="grid gap-4 sm:grid-cols-2">
              <ColorInput label="Foreground" value={q.fg || v.theme?.primary || '#000000'} onChange={(x) => set('fg', x)} />
              <ColorInput label="Background" value={q.bg || '#ffffff'} onChange={(x) => set('bg', x)} />
            </div>
          )}
          {!locked('custom_qrcode') && (
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Dot style"><Select value={q.style || 'square'} onChange={(x) => set('style', x)} options={[{ value: 'square', label: 'Squares (classic)' }, { value: 'rounded', label: 'Rounded' }, { value: 'dots', label: 'Dots' }]} /></Field>
              <Field label="Corner (eye) style"><Select value={q.eye || 'square'} onChange={(x) => set('eye', x)} options={[{ value: 'square', label: 'Square' }, { value: 'rounded', label: 'Rounded' }, { value: 'circle', label: 'Circle' }]} /></Field>
            </div>
          )}
          <Field label={`Download size: ${q.size || 600}px`}><input type="range" min="200" max="1200" step="50" value={q.size || 600} onChange={(e) => set('size', Number(e.target.value))} className="w-full accent-[var(--primary)]" /></Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Error correction" hint="Higher survives print damage and logos"><Select value={q.ec || 'M'} onChange={(x) => set('ec', x)} options={[{ value: 'L', label: 'Low (7%)' }, { value: 'M', label: 'Medium (15%)' }, { value: 'Q', label: 'Quartile (25%)' }, { value: 'H', label: 'High (30%)' }]} /></Field>
            <Field label="Quiet zone"><Select value={String(q.margin ?? 2)} onChange={(x) => set('margin', Number(x))} options={[0, 1, 2, 4, 6].map((m) => ({ value: String(m), label: `${m} modules` }))} /></Field>
          </div>
          <SwitchRow id="showqr" title="Show QR code on the card" checked={v.show_qr_code} onChange={(x) => form.set('show_qr_code', x)} />
        </div>
        <div className="mx-auto w-full max-w-[240px] text-center">
          <div className="rounded-3xl border border-border bg-white p-4 shadow-soft"><img key={rev} src={`/api/user/vcards/${vcardId}/qrcode?size=400&inline=1&r=${rev}`} alt="QR code" className="mx-auto aspect-square w-full" /></div>
          <div className="mt-3 grid gap-2">
            <Button variant="outline" size="sm" onClick={() => downloadQrPng(vcardId, alias, q.size || 600)}><Download />PNG</Button>
            <ButtonLink href={`/api/user/vcards/${vcardId}/qrcode?format=svg`} onClick={() => toast.success('QR code (SVG) download started')} variant="outline" size="sm"><Download />SVG (print)</ButtonLink>
          </div>
        </div>
      </CardBody>
    </Card>
  );
}

/* --------------------------------------------------- appointments */
export function AppointmentsTab({ v, form, locked, Upgrade }) {
  const a = { duration: 30, slots: {}, blocked: [], ...(v.appointment_settings || {}) };
  const set = (patch) => form.set('appointment_settings', { ...a, ...patch });
  const setDay = (d, rows) => set({ slots: { ...a.slots, [d]: rows } });
  const [block, setBlock] = useState('');
  if (locked('appointments')) return <Upgrade what="Appointments" />;
  return (
    <>
      <Card>
        <CardHeader icon={CalendarClock} title="Appointment booking" description="Visitors pick a free slot on your card; you confirm it in Appointments"
          actions={<ButtonLink as={Link} to="/user/appointments" size="sm" variant="outline">View bookings</ButtonLink>} />
        <CardBody className="space-y-4">
          <SwitchRow id="ap-on" title="Accept appointments" description="Shows a booking widget on your card" checked={!!a.enabled} onChange={(x) => set({ enabled: x })} />
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Slot length"><Select value={String(a.duration)} onChange={(x) => set({ duration: Number(x) })} options={[15, 20, 30, 45, 60, 90, 120].map((m) => ({ value: String(m), label: `${m} minutes` }))} /></Field>
            <Field label="Paid appointments"><div className="flex h-10 items-center"><Switch checked={!!a.paid} onChange={(x) => set({ paid: x })} /></div></Field>
            {a.paid && <Field label="Price per appointment"><Input type="number" min="0" step="0.01" value={a.price || ''} onChange={(e) => set({ price: e.target.value })} /></Field>}
          </div>
          <SwitchRow id="ap-svc" title="Book by service" description="Visitors choose one of your services when booking" checked={!!a.by_service} onChange={(x) => set({ by_service: x })} />
        </CardBody>
      </Card>
      <Card>
        <CardHeader icon={Clock3} title="Weekly availability" actions={<Button size="xs" variant="outline" onClick={() => set({ slots: Object.fromEntries(DAYS.map(([d], i) => [d, i < 5 ? [{ from: '09:00', to: '17:00' }] : []])) })}>Mon-Fri 9-5</Button>} />
        <CardBody className="space-y-2">
          {DAYS.map(([d, l]) => {
            const rows = a.slots?.[d] || [];
            return (
              <div key={d} className="flex flex-wrap items-start gap-3 rounded-2xl border border-border p-3">
                <span className="w-28 pt-2 text-sm font-medium">{l}</span>
                <div className="flex-1 space-y-2">
                  {!rows.length && <p className="pt-2 text-sm text-muted-foreground">Unavailable</p>}
                  {rows.map((r, i) => (
                    <div key={i} className="flex items-center gap-2">
                      <Input type="time" className="w-32" value={r.from} onChange={(e) => setDay(d, rows.map((x, j) => (j === i ? { ...x, from: e.target.value } : x)))} />
                      <span className="text-muted-foreground">to</span>
                      <Input type="time" className="w-32" value={r.to} onChange={(e) => setDay(d, rows.map((x, j) => (j === i ? { ...x, to: e.target.value } : x)))} />
                      <Button variant="ghost" size="icon-sm" onClick={() => setDay(d, rows.filter((_, j) => j !== i))} aria-label="Remove"><X /></Button>
                    </div>
                  ))}
                </div>
                <Button variant="soft" size="sm" onClick={() => setDay(d, [...rows, { from: '09:00', to: '12:00' }])}><Plus />Hours</Button>
              </div>
            );
          })}
        </CardBody>
      </Card>
      <Card>
        <CardHeader title="Unavailable dates" description="Holidays or days off - no slots are offered on these dates" />
        <CardBody>
          <div className="flex gap-2"><Input type="date" value={block} onChange={(e) => setBlock(e.target.value)} className="w-48" /><Button variant="soft" onClick={() => { if (block && !a.blocked.includes(block)) set({ blocked: [...a.blocked, block].sort() }); setBlock(''); }}><Plus />Add date</Button></div>
          <div className="mt-3 flex flex-wrap gap-2">{a.blocked.map((d) => <Badge key={d} tone="outline" className="gap-2">{d}<button type="button" className="cursor-pointer" onClick={() => set({ blocked: a.blocked.filter((x) => x !== d) })}><X className="size-3" /></button></Badge>)}</div>
        </CardBody>
      </Card>
    </>
  );
}

/* -------------------------------------------------------- products */
export function ProductsTab({ vcardId, locked, Upgrade, onChanged }) {
  const [rows, setRows] = useState(null);
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [files, setFiles] = useState([]);
  const [keep, setKeep] = useState([]);
  const [busy, setBusy] = useState(false);
  const form = useForm({ name: '', description: '', price: '', currency_code: 'PKR', product_url: '', in_stock: true, sort: 0 });
  const [defCur, setDefCur] = useState('PKR');
  useEffect(() => { api.get('/user/settings').then(({ data }) => { setDefCur(data.data.currency_code || 'PKR'); form.set('currency_code', data.data.currency_code || 'PKR'); }).catch(() => {}); }, []); // eslint-disable-line
  const load = () => api.get(`/user/vcards/${vcardId}/products`).then(({ data }) => setRows(data.data));
  useEffect(() => { load(); }, [vcardId]); // eslint-disable-line
  if (locked('products')) return <Upgrade what="Products" />;
  const openForm = (p) => {
    setEditing(p || null); setFiles([]); setKeep(p?.images || []); form.setErrors({});
    form.setValues(p ? { name: p.name, description: p.description || '', price: p.price ?? '', currency_code: p.currency_code || defCur, product_url: p.product_url || '', in_stock: p.in_stock, sort: p.sort } : { name: '', description: '', price: '', currency_code: defCur, product_url: '', in_stock: true, sort: (rows?.length || 0) });
    setOpen(true);
  };
  const save = async () => {
    setBusy(true);
    const fd = toFormData({ ...form.values, in_stock: form.values.in_stock ? '1' : '0', keep_images: editing ? JSON.stringify(keep) : undefined });
    files.forEach((f) => fd.append('images', f));
    try { await run(editing ? api.put(`/user/vcards/${vcardId}/products/${editing.id}`, fd) : api.post(`/user/vcards/${vcardId}/products`, fd)); setOpen(false); load(); onChanged(); } catch (e) { form.setErrors(e.errors || {}); } finally { setBusy(false); }
  };
  const remove = async (p) => { if (await confirm({ title: `Delete ${p.name}?` })) { await run(api.delete(`/user/vcards/${vcardId}/products/${p.id}`)).catch(() => {}); load(); onChanged(); } };
  return (
    <>
      <Card>
        <CardHeader icon={Package} title={`Products (${rows?.length ?? 0})`} description="Showcase items with photos, prices and a buy or enquire button" actions={<Button size="sm" onClick={() => openForm()}><Plus />Add product</Button>} />
        <CardBody>
          {!rows ? <Skeleton className="h-40 rounded-2xl" /> : !rows.length ? <EmptyState icon={Package} title="No products yet" action={<Button variant="soft" onClick={() => openForm()}><Plus />Add your first product</Button>} /> : (
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {rows.map((p) => (
                <motion.div layout key={p.id} className="group overflow-hidden rounded-2xl border border-border bg-card">
                  <div className="relative aspect-[4/3] bg-muted">{p.images?.[0] ? <img src={p.images[0]} alt="" className="size-full object-cover transition duration-500 group-hover:scale-105" /> : <Package className="absolute inset-0 m-auto size-8 text-muted-foreground" />}
                    {p.images?.length > 1 && <Badge className="absolute right-2 bottom-2 bg-zinc-900/70 text-white">+{p.images.length - 1}</Badge>}
                    {!p.in_stock && <Badge tone="danger" className="absolute top-2 left-2">Out of stock</Badge>}</div>
                  <div className="flex items-center gap-2 p-3">
                    <div className="min-w-0 flex-1"><p className="truncate font-medium">{p.name}</p><p className="text-sm font-semibold text-primary">{p.price !== null && p.price !== undefined ? `${p.currency_code || ''} ${Number(p.price).toFixed(2)}` : '—'}</p></div>
                    <Button variant="ghost" size="icon-sm" onClick={() => openForm(p)} aria-label="Edit"><Pencil /></Button>
                    <Button variant="danger-soft" size="icon-sm" onClick={() => remove(p)} aria-label="Delete"><Trash2 /></Button>
                  </div>
                </motion.div>
              ))}
            </div>
          )}
        </CardBody>
      </Card>
      <Dialog open={open} onOpenChange={setOpen} size="lg" icon={Package} title={editing ? 'Edit product' : 'Add product'} footer={<><Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button><Button onClick={save} loading={busy}>Save product</Button></>}>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Name" required error={form.errors.name} className="sm:col-span-2"><Input {...form.input('name')} /></Field>
          <Field label={<span className="flex w-full items-center justify-between">Description <AiButton kind="product" title={form.values.name} details={form.values.description} onResult={(t) => form.set('description', t)} /></span>} className="sm:col-span-2"><Textarea {...form.input('description')} rows={3} /></Field>
          <Field label="Price" error={form.errors.price}><Input {...form.input('price')} type="number" min="0" step="0.01" /></Field>
          <Field label="Currency"><Input {...form.input('currency_code')} maxLength={10} placeholder={defCur} /></Field>
          <Field label="Buy link (optional)" className="sm:col-span-2"><Input {...form.input('product_url')} placeholder="https://your-shop.com/product" /></Field>
          <Field label="Sort order"><Input {...form.input('sort')} type="number" /></Field>
          <Field label="In stock"><div className="flex h-10 items-center"><Switch checked={form.values.in_stock} onChange={(x) => form.set('in_stock', x)} /></div></Field>
          <div className="sm:col-span-2">
            <p className="mb-1.5 text-[13px] font-medium">Photos (up to 6)</p>
            <div className="flex flex-wrap gap-2">
              {keep.map((u) => <div key={u} className="relative"><img src={u} alt="" className="size-20 rounded-xl object-cover" /><button type="button" onClick={() => setKeep(keep.filter((x) => x !== u))} className="absolute -top-2 -right-2 grid size-6 cursor-pointer place-items-center rounded-full bg-danger text-white"><X className="size-3" /></button></div>)}
              {files.map((f, i) => <div key={i} className="relative"><img src={URL.createObjectURL(f)} alt="" className="size-20 rounded-xl object-cover ring-2 ring-primary" /><button type="button" onClick={() => setFiles(files.filter((_, j) => j !== i))} className="absolute -top-2 -right-2 grid size-6 cursor-pointer place-items-center rounded-full bg-danger text-white"><X className="size-3" /></button></div>)}
              {keep.length + files.length < 6 && (
                <label className="grid size-20 cursor-pointer place-items-center rounded-xl border-2 border-dashed border-border text-muted-foreground transition hover:border-primary hover:text-primary">
                  <input type="file" accept="image/png,image/jpeg,image/webp" multiple className="sr-only" onChange={(e) => setFiles([...files, ...Array.from(e.target.files)].slice(0, 6 - keep.length))} /><Plus className="size-5" />
                </label>
              )}
            </div>
          </div>
        </div>
      </Dialog>
    </>
  );
}

/* ------------------------------------------ blog posts / custom pages */
function ContentList({ vcardId, kind, alias, locked, Upgrade, onChanged }) {
  const isBlog = kind === 'blogs';
  const feature = isBlog ? 'blog' : 'custom_pages';
  const [rows, setRows] = useState(null);
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [busy, setBusy] = useState(false);
  const blank = { title: '', slug: '', body: '', status: true, image: null };
  const form = useForm(blank);
  const load = () => api.get(`/user/vcards/${vcardId}/${kind}`).then(({ data }) => setRows(data.data));
  useEffect(() => { load(); }, [vcardId]); // eslint-disable-line
  if (locked(feature)) return <Upgrade what={isBlog ? 'Blog' : 'Custom pages'} />;
  const openForm = (x) => { setEditing(x || null); form.setErrors({}); form.setValues(x ? { title: x.title, slug: x.slug, body: (isBlog ? x.description : x.content) || '', status: x.status, image: x.image || null } : blank); setOpen(true); };
  const save = async () => {
    setBusy(true);
    const v = form.values;
    const payload = { title: v.title, slug: v.slug, status: v.status ? '1' : '0', [isBlog ? 'description' : 'content']: v.body };
    if (isBlog && v.image instanceof File) payload.image = v.image;
    const body = isBlog ? toFormData(payload) : payload;
    try { await run(editing ? api.put(`/user/vcards/${vcardId}/${kind}/${editing.id}`, body) : api.post(`/user/vcards/${vcardId}/${kind}`, body)); setOpen(false); load(); onChanged(); } catch (e) { form.setErrors(e.errors || {}); } finally { setBusy(false); }
  };
  const remove = async (x) => { if (await confirm({ title: `Delete "${x.title}"?` })) { await run(api.delete(`/user/vcards/${vcardId}/${kind}/${x.id}`)).catch(() => {}); load(); onChanged(); } };
  const Icon = isBlog ? Newspaper : FileStack;
  const path = (x) => `/${alias}/${isBlog ? 'blog' : 'p'}/${x.slug}`;
  return (
    <>
      <Card>
        <CardHeader icon={Icon} title={isBlog ? 'Blog posts' : 'Custom pages'} description={isBlog ? 'Share news and articles on your card' : 'Extra pages linked in your card footer (menu, FAQ, policies...)'} actions={<Button size="sm" onClick={() => openForm()}><Plus />{isBlog ? 'New post' : 'New page'}</Button>} />
        <CardBody>
          {!rows ? <Skeleton className="h-32 rounded-2xl" /> : !rows.length ? <EmptyState icon={Icon} title={isBlog ? 'No posts yet' : 'No pages yet'} /> : (
            <div className="space-y-2">
              {rows.map((x) => (
                <motion.div layout key={x.id} className="flex items-center gap-3 rounded-2xl border border-border p-3">
                  {isBlog && (x.image ? <img src={x.image} alt="" className="size-12 rounded-xl object-cover" /> : <span className="grid size-12 place-items-center rounded-xl bg-primary-soft text-primary"><Newspaper className="size-5" /></span>)}
                  <div className="min-w-0 flex-1"><p className="truncate font-medium">{x.title}</p><a href={path(x)} target="_blank" rel="noreferrer" className="text-xs text-primary hover:underline">{path(x)}</a></div>
                  {x.status ? <Badge tone="success" dot>Published</Badge> : <Badge>Draft</Badge>}
                  <Button variant="ghost" size="icon-sm" onClick={() => openForm(x)} aria-label="Edit"><Pencil /></Button>
                  <Button variant="danger-soft" size="icon-sm" onClick={() => remove(x)} aria-label="Delete"><Trash2 /></Button>
                </motion.div>
              ))}
            </div>
          )}
        </CardBody>
      </Card>
      <Dialog open={open} onOpenChange={setOpen} size="xl" icon={Icon} title={editing ? 'Edit' : isBlog ? 'New blog post' : 'New page'} footer={<><Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button><Button onClick={save} loading={busy}>Save</Button></>}>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Title" required error={form.errors.title}><Input {...form.input('title')} /></Field>
          <Field label="URL slug" hint="Leave empty to generate from the title"><Input {...form.input('slug')} placeholder="my-post" /></Field>
          {isBlog && <Field label="Cover image" className="sm:col-span-2"><ImageUpload value={form.values.image} onChange={(x) => form.set('image', x)} aspect="aspect-video" /></Field>}
          <Field label={<span className="flex w-full items-center justify-between">Content {isBlog && <AiButton kind="blog post" title={form.values.title} onResult={(t) => form.set('body', `${form.values.body || ''}<p>${t}</p>`)} label="AI intro" />}</span>} error={form.errors.description || form.errors.content} className="sm:col-span-2">
            <Editor value={form.values.body} onChange={(x) => form.set('body', x)} height={260} />
          </Field>
          <SwitchRow id="pub" className="sm:col-span-2" title="Published" checked={form.values.status} onChange={(x) => form.set('status', x)} />
        </div>
      </Dialog>
    </>
  );
}
export const BlogTab = (p) => <ContentList {...p} kind="blogs" />;
export const PagesTab = (p) => <ContentList {...p} kind="pages" />;

/* -------------------------------------------------- advanced extras */
const DOB_ICONS = [['', 'Cake (default)'], ['ri-gift-line', 'Gift'], ['ri-calendar-event-line', 'Calendar'], ['ri-star-smile-line', 'Star'], ['ri-heart-3-line', 'Heart'], ['ri-emotion-happy-line', 'Smile']];
function CardExtras({ v, form }) {
  const x = v.extras || {}; const bn = x.banner || {};
  const set = (patch) => form.set('extras', { ...x, ...patch });
  const setBn = (patch) => set({ banner: { ...bn, ...patch } });
  const [stores, setStores] = useState([]);
  useEffect(() => { api.get('/user/stores', { params: { limit: 100 } }).then(({ data }) => setStores(data.data || [])).catch(() => {}); }, []);
  return (
    <>
      <Field label="WhatsApp opening message" hint="Optional. When someone taps your WhatsApp button the chat opens with this text already typed, e.g. Hi, I saw your card and would like to know more."><Input value={x.whatsapp_text || ''} maxLength={300} onChange={(e) => set({ whatsapp_text: e.target.value })} /></Field>
      <SwitchRow id="shr" title="Share menu" description="The Share button opens WhatsApp, Facebook, X, LinkedIn, Telegram, Snapchat, e-mail and copy link" checked={x.share_sheet !== false} onChange={(val) => set({ share_sheet: val })} />
      <SwitchRow id="trm" title="Ask visitors to accept your terms" description="Adds a checkbox to the enquiry and appointment forms. Needs Terms or a Privacy policy on the Legal tab." checked={!!x.terms_checkbox} onChange={(val) => set({ terms_checkbox: val })} />
      <SwitchRow id="bnr" title="Popup banner" description="A message with a button, shown once when someone opens your card" checked={!!bn.enabled} onChange={(val) => setBn({ enabled: val })} />
      {bn.enabled && (
        <div className="grid gap-3 rounded-2xl border border-border p-4 sm:grid-cols-2">
          <Field label="Banner title" required error={!String(bn.title || '').trim() ? 'Banner title is required' : form.errors.banner_title}><Input value={bn.title || ''} maxLength={80} onChange={(e) => setBn({ title: e.target.value })} placeholder="Eid sale: 20% off" /></Field>
          <Field label="Button text"><Input value={bn.button || ''} maxLength={30} onChange={(e) => setBn({ button: e.target.value })} placeholder="Shop now" /></Field>
          <div className="sm:col-span-2"><Field label="Banner text"><Textarea rows={2} value={bn.text || ''} maxLength={300} onChange={(e) => setBn({ text: e.target.value })} /></Field></div>
          <div className="sm:col-span-2"><Field label="Button link" error={form.errors.banner_url}><Input type="url" value={bn.url || ''} onChange={(e) => setBn({ url: e.target.value })} placeholder="https://" /></Field></div>
        </div>
      )}
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Birthday icon" hint="Shown next to your date of birth"><Select value={x.dob_icon || ''} onChange={(val) => set({ dob_icon: val })} options={DOB_ICONS.map(([value, label]) => ({ value, label }))} /></Field>
        <Field label="Show a WhatsApp store on this card" hint={stores.length ? 'Adds a Shop section that opens your store' : 'Create a WhatsApp store first'}><Select value={x.store_id ? String(x.store_id) : ''} onChange={(val) => set({ store_id: val ? Number(val) : null })} allowEmpty placeholder="No store" options={stores.map((st) => ({ value: String(st.id), label: st.name }))} /></Field>
      </div>
    </>
  );
}

export function AdvancedExtras({ v, form, locked, data }) {
  const { settings } = useAuth();
  const statusTone = { approved: 'success', pending: 'warning', rejected: 'danger' }[data.custom_domain_status];
  return (
    <>
      <Card>
        <CardHeader icon={Globe2} title="Experience" />
        <CardBody className="space-y-3">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Card language" hint="Labels on your card; Arabic, Urdu and Persian switch to right-to-left"><Select value={v.default_language || 'en'} onChange={(x) => form.set('default_language', x)} options={LANGUAGES.map(([value, label]) => ({ value, label }))} /></Field>
            <Field label="Week starts on"><Select value={v.week_format || 'mon'} onChange={(x) => form.set('week_format', x)} options={[{ value: 'mon', label: 'Monday' }, { value: 'sun', label: 'Sunday' }]} /></Field>
          </div>
          <SwitchRow id="sticky" title="Sticky quick-action bar" description="Floating call / WhatsApp / save buttons at the bottom" checked={v.sticky_bar !== false} onChange={(x) => form.set('sticky_bar', x)} />
          <SwitchRow id="ask" title="Ask for details before saving the contact" description="Visitors leave their name before downloading your contact file - you get them as leads" checked={!!v.ask_before_contact} onChange={(x) => form.set('ask_before_contact', x)} />
          <SwitchRow id="att" title="Allow attachments in enquiries" description="Visitors can attach an image or PDF (max 5 MB)" checked={!!v.enquiry_attachment} onChange={(x) => form.set('enquiry_attachment', x)} />
          <CardExtras v={v} form={form} />
          <SwitchRow id="nl" title="Newsletter popup" description={locked('newsletter') ? 'Not included in your plan' : 'Collect e-mail subscribers with a friendly popup'} checked={!!v.newsletter_popup} disabled={locked('newsletter')} onChange={(x) => form.set('newsletter_popup', x)} />
          <SwitchRow id="pwa" title="Installable app (PWA)" description={locked('pwa') ? 'Not included in your plan' : 'Visitors can add your card to their home screen'} checked={!!v.pwa_enable} disabled={locked('pwa')} onChange={(x) => form.set('pwa_enable', x)} />
          {settings.business_directory_enable !== '0' && <SwitchRow id="dir" title="List in the business directory" description={locked('business_directory') ? 'Not included in your plan' : 'Appear on the public directory so new clients can find you'} checked={!!v.business_directory} disabled={locked('business_directory')} onChange={(x) => form.set('business_directory', x)} />}
        </CardBody>
      </Card>
      <Card>
        <CardHeader icon={Globe2} title="Custom domain" description="Open this card on your own domain, e.g. card.yourcompany.com" />
        <CardBody className="space-y-3">
          {locked('allow_custom_domain') ? <p className="rounded-xl bg-warning-soft px-4 py-3 text-sm text-warning">Custom domains need a plan with the Custom domain feature.</p> : (
            <>
              <Field error={form.errors.custom_domain}><Input icon={Globe2} value={v.custom_domain || ''} onChange={(e) => form.set('custom_domain', e.target.value)} placeholder="card.yourcompany.com" /></Field>
              {data.custom_domain && <p className="flex items-center gap-2 text-sm">Status: <Badge tone={statusTone} dot>{data.custom_domain_status}</Badge></p>}
              <div className="rounded-2xl bg-muted/60 p-4 text-sm text-muted-foreground">
                <p className="mb-1 font-medium text-foreground">How to connect</p>
                1. Add a <b>CNAME</b> record for your domain pointing to <code className="rounded bg-card px-1.5">{(settings.app_url || '').replace(/^https?:\/\//, '')}</code>. 2. Save here - an admin approves the domain and adds it to the server. 3. Your card opens on your domain.
              </div>
            </>
          )}
        </CardBody>
      </Card>
    </>
  );
}

export { CheckCircle2 };
