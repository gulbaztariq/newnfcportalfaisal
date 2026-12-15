/* User: the shop page (loyalty): one link / QR with rating, stamp cards, menu, Wi-Fi and social links. */
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import { Store, ImagePlus, X, Plus, Trash2, Copy, Download, ExternalLink, Wifi, UtensilsCrossed, Share2, Star, Stamp } from 'lucide-react';
import api from '@/lib/api';
import { PageHeader, Card, CardHeader, CardBody, Button, ButtonLink, Field, Input, Textarea, SwitchRow, ColorInput, EmptyState, Skeleton, useForm, run, confirm } from '@/components/ui';
import { editImage } from '@/components/ImageEditor';

const copy = (text, what) => navigator.clipboard?.writeText(text).then(() => toast.success(`${what} copied`)).catch(() => toast.error('Could not copy'));
const SOCIALS = [['instagram', 'Instagram', 'instagram.com/yourshop'], ['facebook', 'Facebook', 'facebook.com/yourshop'], ['tiktok', 'TikTok', 'tiktok.com/@yourshop'], ['youtube', 'YouTube', 'youtube.com/@yourshop'], ['whatsapp', 'WhatsApp', 'wa.me/923001234567'], ['x', 'X', 'x.com/yourshop'], ['linkedin', 'LinkedIn', 'linkedin.com/company/yourshop'], ['website', 'Website', 'yourshop.com']];

function PdfImport({ has, onMenu }) {
  const [busy, setBusy] = useState(false);
  const pick = async (e) => {
    const file = e.target.files?.[0]; e.target.value = '';
    if (!file) return;
    if (has && !(await confirm({ title: 'Replace your menu?', description: 'The menu in this PDF will replace what is below. You can check it before saving.', confirmText: 'Replace' }))) return;
    const fd = new FormData(); fd.append('pdf', file); setBusy(true);
    try { const data = await run(api.post('/user/hub/menu/import', fd, { headers: { 'Content-Type': 'multipart/form-data' }, timeout: 180000 })); if (data?.menu) onMenu(data.menu); } catch { /* shown by run */ } finally { setBusy(false); }
  };
  return (
    <div className="mb-4 flex flex-wrap items-center gap-3 rounded-2xl border border-dashed border-border bg-muted/40 p-4">
      <div className="min-w-0 flex-1 text-sm"><b>Have a PDF menu?</b> Upload it and we fill in the categories, items, prices and diet tags for you.</div>
      <label className={`inline-flex h-9 cursor-pointer items-center gap-2 rounded-lg bg-primary px-4 text-sm font-medium text-primary-foreground ${busy ? 'pointer-events-none opacity-60' : ''}`}>
        <Download className="size-4 rotate-180" />{busy ? 'Reading your menu…' : 'Upload PDF'}
        <input type="file" accept="application/pdf,.pdf" className="sr-only" disabled={busy} onChange={pick} />
      </label>
    </div>
  );
}

function MenuEditor({ value, onChange, tags }) {
  const cats = value || [];
  const setCat = (ci, patch) => onChange(cats.map((c, i) => (i === ci ? { ...c, ...patch } : c)));
  const setItem = (ci, ii, patch) => setCat(ci, { items: cats[ci].items.map((x, i) => (i === ii ? { ...x, ...patch } : x)) });
  return (
    <div className="space-y-4">
      {cats.map((c, ci) => (
        <div key={ci} className="rounded-2xl border border-border p-4">
          <div className="flex items-center gap-2">
            <Input value={c.name} onChange={(e) => setCat(ci, { name: e.target.value })} maxLength={60} placeholder="Category, e.g. Burgers" className="font-semibold" />
            <Button variant="outline" size="icon" aria-label="Remove category" onClick={() => onChange(cats.filter((_, i) => i !== ci))}><Trash2 className="size-4" /></Button>
          </div>
          <div className="mt-3 space-y-3">
            {c.items.map((it, ii) => (
              <div key={ii} className="rounded-xl bg-muted/50 p-3">
                <div className="grid gap-2 sm:grid-cols-[1fr_9rem_auto]">
                  <Input value={it.name} onChange={(e) => setItem(ci, ii, { name: e.target.value })} maxLength={80} placeholder="Item name" />
                  <Input value={it.price} onChange={(e) => setItem(ci, ii, { price: e.target.value })} maxLength={20} placeholder="Rs. 550" />
                  <Button variant="outline" size="icon" aria-label="Remove item" onClick={() => setCat(ci, { items: c.items.filter((_, i) => i !== ii) })}><X className="size-4" /></Button>
                </div>
                <Input className="mt-2" value={it.desc} onChange={(e) => setItem(ci, ii, { desc: e.target.value })} maxLength={160} placeholder="Short description (optional)" />
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {tags.map((t) => { const on = it.tags.includes(t); return <button key={t} type="button" aria-pressed={on} onClick={() => setItem(ci, ii, { tags: on ? it.tags.filter((x) => x !== t) : [...it.tags, t] })} className={`h-7 cursor-pointer rounded-full border px-2.5 text-xs font-medium transition ${on ? 'border-primary bg-primary-soft text-primary' : 'border-border hover:bg-muted'}`}>{t}</button>; })}
                </div>
              </div>
            ))}
            <Button size="sm" variant="outline" onClick={() => setCat(ci, { items: [...c.items, { name: '', price: '', desc: '', tags: [] }] })}><Plus />Add item</Button>
          </div>
        </div>
      ))}
      <Button size="sm" variant="outline" onClick={() => onChange([...cats, { name: '', items: [{ name: '', price: '', desc: '', tags: [] }] }])}><Plus />Add category</Button>
    </div>
  );
}

export default function ShopPage() {
  useEffect(() => { document.title = 'Shop page'; }, []);
  const [d, setD] = useState(null);
  const load = () => api.get('/user/hub').then(({ data }) => setD(data)).catch((e) => toast.error(e.message));
  useEffect(() => { load(); }, []);
  const header = <PageHeader title="Shop page" description="One link and QR for your customers: rate you, collect stamps, see your menu, get the Wi-Fi and follow you." />;
  if (!d) return <>{header}<Skeleton className="h-96 rounded-3xl" /></>;
  if (!d.enabled) return <>{header}<Card><CardBody><EmptyState icon={Store} title="The shop page is not in your plan" description="Upgrade to a loyalty plan to get your own shop page." action={<ButtonLink as={Link} to="/user/plans?kind=loyalty">See plans</ButtonLink>} /></CardBody></Card></>;
  return <>{header}<Editor key={d.page.id} d={d} onSaved={(page) => setD((x) => ({ ...x, page }))} /></>;
}

function Editor({ d, onSaved }) {
  const p = d.page;
  const form = useForm({ name: p.name, tagline: p.tagline, color: p.color, show_rating: p.show_rating, show_stamps: p.show_stamps, show_menu: p.show_menu, show_wifi: p.show_wifi, wifi_ssid: p.wifi_ssid, wifi_password: p.wifi_password, menu: p.menu, social_links: { ...p.social_links }, status: p.status });
  const v = form.values;
  const [saving, setSaving] = useState(false); const [logo, setLogo] = useState(p.logo || ''); const [busy, setBusy] = useState(false);
  const save = async () => {
    if (!form.validate({ name: 'required|max:120' }, { name: 'Business name' })) return;
    setSaving(true);
    try { const data = await run(api.put('/user/hub', v)); onSaved(data.page); } catch (e) { form.setErrors(e.errors); } finally { setSaving(false); }
  };
  const pickLogo = async (file) => {
    if (!file) return; const fd = new FormData(); fd.append('image', file); setBusy(true);
    try { const data = await run(api.post('/user/hub/logo', fd, { headers: { 'Content-Type': 'multipart/form-data' } })); setLogo(data?.page?.logo || ''); } catch { /* shown by run */ } finally { setBusy(false); }
  };
  const dropLogo = async () => { try { await run(api.delete('/user/hub/logo')); setLogo(''); } catch { /* shown by run */ } };
  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_320px]">
      <div className="space-y-6">
        <Card>
          <CardHeader icon={Store} title="Your page" description="The top of the page your customers see" />
          <CardBody className="grid gap-4 sm:grid-cols-2">
            <Field label="Business name" required error={form.errors.name} className="sm:col-span-2"><Input {...form.input('name')} maxLength={120} /></Field>
            <Field label="Tagline" error={form.errors.tagline} className="sm:col-span-2"><Input {...form.input('tagline')} maxLength={200} placeholder="e.g. Burgers, fries and good vibes" /></Field>
            <div className="sm:col-span-2">
              <p className="mb-1.5 text-sm font-medium">Logo</p>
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
            </div>
            <ColorInput label="Page colour" value={v.color} onChange={(c) => form.set('color', c)} />
          </CardBody>
        </Card>
        <Card>
          <CardHeader icon={Share2} title="What customers see" description="Switch each part on or off" />
          <CardBody className="space-y-3">
            <SwitchRow id="hb-rating" title="Star rating" description="Customers tap a star. 4 and 5 stars go to your Google review link, lower ratings can leave you a note. Needs your Google review page to be set up." checked={v.show_rating} onChange={(x) => form.set('show_rating', x)} />
            <SwitchRow id="hb-stamps" title="Stamp card" description="A button to your stamp card (one per campaign)." checked={v.show_stamps} onChange={(x) => form.set('show_stamps', x)} />
            <SwitchRow id="hb-menu" title="Menu" description="Your menu with prices and diet tags. Fill it in below." checked={v.show_menu} onChange={(x) => form.set('show_menu', x)} />
            <SwitchRow id="hb-wifi" title="Wi-Fi" description={d.can_wifi === false ? 'Wi-Fi is not in your plan. Upgrade to show a Wi-Fi button.' : 'A button that shows your Wi-Fi name and password.'} checked={v.show_wifi && d.can_wifi !== false} disabled={d.can_wifi === false} onChange={(x) => form.set('show_wifi', x)} />
            <SwitchRow id="hb-live" title="Page is live" description="Turn off to pause the page. Your QR code and link stop working until you turn it on." checked={v.status} onChange={(x) => form.set('status', x)} />
          </CardBody>
        </Card>
        {v.show_wifi && d.can_wifi !== false && (
          <Card>
            <CardHeader icon={Wifi} title="Wi-Fi" description="Shown when a customer taps the Wi-Fi button" />
            <CardBody className="grid gap-4 sm:grid-cols-2">
              <Field label="Network name" error={form.errors.wifi_ssid}><Input {...form.input('wifi_ssid')} maxLength={64} /></Field>
              <Field label="Password" hint="Leave empty for an open network"><Input {...form.input('wifi_password')} maxLength={64} autoComplete="off" /></Field>
            </CardBody>
          </Card>
        )}
        <Card>
          <CardHeader icon={UtensilsCrossed} title="Menu" description="Categories and items with price and diet tags (Vegetarian, Vegan, Halal, Gluten, Dairy)" />
          <CardBody><PdfImport has={(v.menu || []).length > 0} onMenu={(m) => form.set('menu', m)} /><MenuEditor value={v.menu} onChange={(m) => form.set('menu', m)} tags={d.tags} /></CardBody>
        </Card>
        {d.can_social ? (
          <Card>
            <CardHeader icon={Share2} title="Social links" description="Round icons at the bottom of the page" />
            <CardBody className="grid gap-3 sm:grid-cols-2">
              {SOCIALS.map(([k, l, ph]) => <Field key={k} label={l} error={form.errors[`social_${k}`]}><Input value={v.social_links?.[k] || ''} onChange={(e) => form.set('social_links', { ...v.social_links, [k]: e.target.value })} placeholder={ph} /></Field>)}
            </CardBody>
          </Card>
        ) : <p className="text-sm text-muted-foreground">Social links are not in your plan. <Link to="/user/plans?kind=loyalty" className="font-semibold text-primary hover:underline">Upgrade</Link> to add them.</p>}
        <div className="flex justify-end"><Button onClick={save} loading={saving}>Save shop page</Button></div>
      </div>
      <div className="space-y-6">
        <Card>
          <CardHeader icon={Star} title="Your link and QR" description="Print the QR or put it on your NFC card" />
          <CardBody className="space-y-3">
            <img src={d.qr} alt="QR code of your shop page" className="mx-auto size-48 rounded-xl border border-border bg-white p-2" />
            <div className="flex gap-2"><Input readOnly value={p.public_url} onFocus={(e) => e.target.select()} /><Button variant="outline" size="icon" onClick={() => copy(p.public_url, 'Link')} aria-label="Copy link"><Copy className="size-4" /></Button></div>
            <div className="flex flex-wrap gap-2">
              <a href={p.public_url} target="_blank" rel="noreferrer" className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-border px-3 text-sm font-medium hover:bg-muted"><ExternalLink className="size-4" />Open as a customer</a>
              <a href={d.qr} download="shop-qr.png" className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-border px-3 text-sm font-medium hover:bg-muted"><Download className="size-4" />QR</a>
            </div>
            <p className="text-xs text-muted-foreground">Save your changes, then open the page to see them. The Google review and stamp card pages keep working too, and customers reach both from here.</p>
          </CardBody>
        </Card>
      </div>
    </div>
  );
}
