import { GalleryMedia } from './EditorExtras2';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { motion, AnimatePresence, Reorder, useDragControls } from 'motion/react';
import { Car, Wifi, AtSign, ArrowLeft, ExternalLink, QrCode, Save, IdCard, Palette, Share2, Link2, Briefcase, Images, MessageSquareQuote, Clock, Settings2, Lock, Plus, Pencil, Trash2, ArrowUp, ArrowDown, RotateCcw, Smartphone, RefreshCw, Globe, MessageCircle, Music2, Send, Sparkles } from 'lucide-react';
import { Facebook, Instagram, Twitter, Linkedin, Youtube } from '@/components/BrandIcons';
import { Github, Dribbble } from '@/components/BrandIcons';
import { check } from '@/lib/validate';
import api, { toFormData } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { cn } from '@/lib/cn';
import { PageHeader, Card, CardHeader, CardBody, Button, ButtonLink, Field, Input, Textarea, Select, Switch, SwitchRow, ImageUpload, ColorInput, Dialog, EmptyState, Skeleton, Badge, Tip, useForm, run, confirm } from '@/components/ui';
import TemplateGallery from './TemplateGallery';
import CopyToCards from './CopyToCards';
import DesignStudio, { LivePreview, useDesignHistory, designOf, themePayload } from './DesignStudio';
import { toast } from 'sonner';
import AiButton from '@/components/AiButton';
import { MediaTab, PaymentLinksTab, LegalTab, WifiTab, CarTab, BagTab, QrTab, AppointmentsTab, ProductsTab, BlogTab, PagesTab, AdvancedExtras } from './EditorExtras';
import { GripVertical, Eye, EyeOff, BookOpen, Upload } from 'lucide-react';
import { Copy } from 'lucide-react';
import { Film, Package, CalendarClock, Newspaper, FileStack, Wallet as WalletIcon, QrCode as QrIcon, Scale, BarChart3 } from 'lucide-react';
import { editMany } from '@/components/ImageEditor';

const SOCIAL = [
  ['website', Globe, 'Website'], ['facebook', Facebook, 'Facebook'], ['instagram', Instagram, 'Instagram'], ['twitter', Twitter, 'X / Twitter'],
  ['linkedin', Linkedin, 'LinkedIn'], ['youtube', Youtube, 'YouTube'], ['whatsapp', MessageCircle, 'WhatsApp'], ['tiktok', Music2, 'TikTok'],
  ['github', Github, 'GitHub'], ['threads', AtSign, 'Threads'], ['telegram', Send, 'Telegram'], ['pinterest', Sparkles, 'Pinterest'], ['snapchat', Sparkles, 'Snapchat'],
  ['dribbble', Dribbble, 'Dribbble'], ['behance', Sparkles, 'Behance'], ['reddit', Sparkles, 'Reddit'], ['discord', MessageCircle, 'Discord'],
];
const DAYS = [['mon', 'Monday'], ['tue', 'Tuesday'], ['wed', 'Wednesday'], ['thu', 'Thursday'], ['fri', 'Friday'], ['sat', 'Saturday'], ['sun', 'Sunday']];
// every family the card renderer whitelists (server views/templates/render.js GOOGLE_FONTS)
const SANS = ['Inter', 'Poppins', 'Montserrat', 'Space Grotesk', 'Roboto', 'Open Sans', 'DM Sans', 'Outfit', 'Plus Jakarta Sans', 'Manrope', 'Sora', 'Syne', 'Quicksand', 'Urbanist', 'Rubik', 'Lexend', 'IBM Plex Sans', 'Figtree', 'Barlow', 'Unbounded', 'Chakra Petch', 'Libre Franklin', 'Nunito', 'Bricolage Grotesque', 'Archivo', 'Baloo 2'];
const SERIF = ['Playfair Display', 'Lora', 'Cormorant Garamond', 'Fraunces', 'Bitter', 'Bodoni Moda', 'EB Garamond', 'Libre Baskerville', 'Amiri'];
const MONO = ['JetBrains Mono', 'IBM Plex Mono'];
const FONTS = [...SANS.map((f) => `'${f}', system-ui, sans-serif`), ...SERIF.map((f) => `'${f}', Georgia, serif`), ...MONO.map((f) => `'${f}', ui-monospace, monospace`)];
const LINK_ICONS = [['ri-links-line', 'Link'], ['ri-book-open-line', 'Menu / catalogue'], ['ri-restaurant-2-line', 'Restaurant'], ['ri-shopping-bag-3-line', 'Shop'], ['ri-calendar-event-line', 'Booking'], ['ri-map-pin-2-line', 'Location'], ['ri-phone-line', 'Phone'], ['ri-mail-line', 'E-mail'], ['ri-file-text-line', 'Document'], ['ri-gift-line', 'Offer'], ['ri-star-line', 'Reviews'], ['ri-play-circle-line', 'Video'], ['ri-global-line', 'Website']].map(([value, label]) => ({ value, label }));
const RADII = [{ value: 'sharp', label: 'Sharp' }, { value: 'soft', label: 'Soft' }, { value: 'round', label: 'Round' }];
// [key, editor label, default heading on the card]; order = default order on the card
const SECTIONS = [['about', 'About', 'About'], ['contact', 'Contact details', 'Contact'], ['social', 'Social icons', 'Social'], ['links', 'Custom links', 'Links'], ['menu', 'Menu viewer', 'Menu'], ['services', 'Services', 'Services'], ['products', 'Products', 'Products'], ['store', 'WhatsApp store', 'Shop'], ['appointments', 'Appointments', 'Book an Appointment'], ['gallery', 'Gallery', 'Gallery'], ['testimonials', 'Testimonials', 'Testimonials'], ['payments', 'Payment links', 'Pay Me'], ['blog', 'Blog', 'Blog'], ['embeds', 'Embeds', 'Videos'], ['map', 'Map', 'Location'], ['hours', 'Business hours', 'Business Hours'], ['qr', 'QR code', 'QR Code'], ['enquiry', 'Enquiry form', 'Get in touch']];
const PALETTES = [['#6d5dfc', '#b44cf5'], ['#0ea5e9', '#22c55e'], ['#f43f5e', '#f59e0b'], ['#111827', '#d4af37'], ['#0f766e', '#84cc16'], ['#db2777', '#8b5cf6']];
const CODE_PLACEHOLDER = `<!doctype html>
<html>
<head><style>body{font-family:system-ui;text-align:center}</style></head>
<body>
  <img src="{{profile_image}}" width="120">
  <h1>{{name}}</h1>
  <p>{{occupation}} at {{company}}</p>
  <a href="{{vcf_url}}">Save contact</a>
</body>
</html>`;

const TABS = [
  ['basic', IdCard, 'Basic details'], ['design', Palette, 'Design'], ['menu', BookOpen, 'Menu / catalogue'], ['media', Film, 'Media & embeds'], ['social', Share2, 'Social links'],
  ['links', Link2, 'Custom links'], ['services', Briefcase, 'Services'], ['products', Package, 'Products'], ['gallery', Images, 'Gallery'],
  ['testimonials', MessageSquareQuote, 'Testimonials'], ['appointments', CalendarClock, 'Appointments'], ['blog', Newspaper, 'Blog'],
  ['pages', FileStack, 'Custom pages'], ['payments', WalletIcon, 'Payments & bank accounts'], ['hours', Clock, 'Business hours'], ['wifi', Wifi, 'Wi-Fi'], ['car', Car, 'Car details'], ['bag', Briefcase, 'Luggage details'], ['qr', QrIcon, 'QR code'],
  ['legal', Scale, 'Terms & privacy'], ['advanced', Settings2, 'Advanced & SEO'],
];

/* the plan feature each tab needs; tabs without an entry are always available */
const CONTACT_KEYS = ['whatsapp', 'website']; // set under Contact details in the plan; the other networks are Social links
const TAB_FEATURE = { menu: 'menu', links: 'custom_links', services: 'products_services', products: 'products', gallery: 'gallery', testimonials: 'testimonials', appointments: 'appointments', blog: 'blog', pages: 'custom_pages', payments: 'payment_links', wifi: 'wifi', car: 'car_details', bag: 'bag_details', hours: 'business_hours', qr: 'qr_code', legal: 'terms_privacy' };
/* tabs that are available when the plan has ANY of these (they hold several separate features) */
const TAB_ANY = {
  advanced: ['seo', 'password', 'custom_css', 'custom_code', 'pwa', 'allow_custom_domain', 'hide_branding', 'newsletter', 'business_directory', 'enquiry_form', 'sticky_bar', 'lead_capture', 'enquiry_attachments'],
  media: ['cover_video', 'instagram_embed', 'linkedin_embed', 'iframes'],
};
const CONTACT_FEATURE = { whatsapp: 'contact_phone', website: 'contact_website' }; // the two contact shortcuts that live with the social networks

export default function VcardEditor() {
  const { id } = useParams();
  const { settings, user } = useAuth();
  const [data, setData] = useState(null);
  const [features, setFeatures] = useState({});
  const [templates, setTemplates] = useState([]);
  const [params] = useSearchParams();
  const [tab, setTab] = useState(() => (TABS.some((t) => t[0] === params.get('tab')) ? params.get('tab') : 'basic'));
  const [rev, setRev] = useState(0);
  const [saving, setSaving] = useState(false);
  const [snapshot, setSnapshot] = useState('');
  const [schema, setSchema] = useState(null);
  const [bgFile, setBgFile] = useState(null);
  const [mobilePv, setMobilePv] = useState(false);
  const form = useForm({});
  // undo / redo over the design (template, theme, sections); must run on every render, before the loading return
  const history = useDesignHistory(form.values, (d) => form.setValues((x) => ({ ...x, ...d })), !!data);
  // unsaved text, links and accounts, sent to the live preview while typing
  const pvContent = useMemo(() => {
    const x = form.values;
    const pick = ['first_name', 'last_name', 'occupation', 'job_title', 'company', 'description', 'email', 'region_code', 'phone', 'alternative_email', 'alternative_phone', 'location', 'location_url', 'name', 'menu_title', 'menu_desc', 'social_links', 'custom_links', 'bank_accounts', 'payment_links', 'business_hours'];
    if (!data) return null;
    const out = Object.fromEntries(pick.filter((k) => x[k] !== undefined).map((k) => [k, x[k]]));
    for (const k of ['profile_image', 'cover_image']) if (data[k] && !x[k]) out[`${k}_removed`] = true; // removed here, not saved yet
    return out;
  }, [form.values, data]);
  const [pvSection, setPvSection] = useState('top');
  const [copying, setCopying] = useState(null);
  useEffect(() => { setPvSection({ basic: 'top', social: 'social', links: 'links', services: 'services', products: 'products', gallery: 'gallery', testimonials: 'testimonials', appointments: 'appointments', blog: 'blog', payments: 'payments', hours: 'hours', qr: 'qr', menu: 'menu', media: 'embeds' }[tab] || null); }, [tab]);

  const load = async () => {
    const [{ data: d }, { data: t }] = await Promise.all([api.get(`/user/vcards/${id}`), api.get(`/user/vcards/templates?vcard=${id}`)]);
    const v = { ...d.data, password: '', theme: d.data.theme || {}, social_links: d.data.social_links || {}, custom_links: d.data.custom_links || [], business_hours: d.data.business_hours || {}, sections: d.data.sections || {}, section_order: d.data.section_order || [], section_titles: d.data.section_titles || {}, iframes: d.data.iframes || [], payment_links: d.data.payment_links || [], bank_accounts: d.data.bank_accounts || [], qr_settings: d.data.qr_settings || {}, appointment_settings: d.data.appointment_settings || {}, extras: d.data.extras || {} };
    setData(d.data); setFeatures(d.features); setTemplates(t.data); setSchema(t.schema || null); form.setValues(v); setSnapshot(JSON.stringify(v));
  };
  useEffect(() => { load(); }, [id]); // eslint-disable-line
  const valuesRef = useRef(null); valuesRef.current = form.values;
  const dirty = useMemo(() => snapshot && (JSON.stringify(form.values) !== snapshot || !!bgFile), [form.values, snapshot, bgFile]);

  if (!data) return <div className="grid gap-6 xl:grid-cols-[220px_1fr_340px]"><Skeleton className="h-96 rounded-2xl" /><Skeleton className="h-[600px] rounded-2xl" /><Skeleton className="h-[640px] rounded-[3rem]" /></div>;
  const v = form.values;
  const link = `${settings.app_url}/${data.url_alias}`;
  const setIn = (key, k, val) => form.set(key, { ...v[key], [k]: val });
  // social accounts: the ones with a link first, in the owner's order; each can be switched off (kept in extras.social_order / social_off)
  const offSet = new Set(v.extras?.social_off || []);
  const savedOrder = v.extras?.social_order || [];
  const filledKeys = SOCIAL.map((x) => x[0]).filter((k) => v.social_links?.[k]).sort((a, b) => { const ra = savedOrder.indexOf(a); const rb = savedOrder.indexOf(b); return (ra < 0 ? 1e3 : ra) - (rb < 0 ? 1e3 : rb); });
  const filledCount = filledKeys.length;
  const socialRows = [...filledKeys.map((k) => SOCIAL.find((x) => x[0] === k)), ...SOCIAL.filter((x) => !v.social_links?.[x[0]])];
  const moveSocial = (k, d) => { const i = filledKeys.indexOf(k); const j = i + d; if (i < 0 || j < 0 || j >= filledKeys.length) return; const next = [...filledKeys]; [next[i], next[j]] = [next[j], next[i]]; form.set('extras', { ...v.extras, social_order: next }); };
  const toggleSocial = (k, on) => form.set('extras', { ...v.extras, social_order: v.extras?.social_order?.length ? v.extras.social_order : filledKeys, social_off: on ? (v.extras?.social_off || []).filter((x) => x !== k) : [...new Set([...(v.extras?.social_off || []), k])] });
  const locked = (f) => !features[f];
  const tabLocked = (k) => !!data && (k === 'social' ? locked('social_links') && locked('contact_phone') && locked('contact_website') : !!TAB_FEATURE[k] && !features[TAB_FEATURE[k]]) || (!!TAB_ANY[k] && !TAB_ANY[k].some((x) => features[x]));
  const tabList = [...TABS.filter(([k]) => !tabLocked(k)), ...TABS.filter(([k]) => tabLocked(k))]; // what the plan includes first, the rest after
  // fields locked by the user's organisation: read-only here (the server ignores changes to them as well)
  const orgLocks = new Set(user?.locked_fields || []);
  const lk = (k, node) => (orgLocks.has(k) ? <fieldset disabled className="contents">{node}</fieldset> : node);
  const ll = (text, k) => (orgLocks.has(k) ? <span className="inline-flex items-center gap-1.5">{text}<Lock className="size-3 text-warning" aria-label="Locked by your organisation" /></span> : text);

  const save = async () => {
    const v0 = form.values;
    const bad = check(v0, { name: 'required|max:120', url_alias: 'required|min:2|max:80', email: 'email|max:191', alternative_email: 'email|max:191', phone: 'phone', alternative_phone: 'phone', location_url: 'url' }, { name: 'Card name', url_alias: 'Card link', location_url: 'Google Maps link' });
    const emb = String(v0.location_embed || '').trim();
    if (emb) { const src = (emb.match(/src="([^"]+)"/) || [null, emb])[1]; if (!/^https:\/\/(www\.)?google\.[a-z.]+\/maps\/embed/.test(src)) bad.location_embed = 'The map embed is not valid. Paste the iframe code from Google Maps > Share > Embed a map, or clear the field.'; }
    if (Object.keys(bad).length) { form.setErrors(bad); toast.error(Object.values(bad)[0]); return; }
    setSaving(true);
    const fields = ['name', 'url_alias', 'occupation', 'description', 'first_name', 'last_name', 'email', 'region_code', 'phone', 'alternative_email', 'alternative_phone', 'location', 'location_url', 'company', 'job_title', 'dob', 'menu_title', 'menu_desc', 'default_language', 'template_id', 'theme', 'social_links', 'custom_links', 'business_hours', 'sections', 'section_order', 'section_titles', 'status', 'enable_enquiry_form', 'show_qr_code', 'hide_branding', 'custom_css', 'site_title', 'meta_keyword', 'meta_description', 'google_analytics', 'cover_type', 'youtube_link', 'instagram_embed', 'linkedin_embed', 'iframes', 'location_embed', 'payment_links', 'bank_accounts', 'terms_conditions', 'privacy_policy', 'sticky_bar', 'newsletter_popup', 'ask_before_contact', 'enquiry_attachment', 'pwa_enable', 'business_directory', 'week_format', 'qr_settings', 'appointment_settings', 'extras', 'custom_domain', 'custom_code', 'custom_code_enabled'];
    const payload = {};
    for (const f of fields) payload[f] = typeof v[f] === 'boolean' ? (v[f] ? '1' : '0') : v[f] ?? '';
    if (v.password || v.remove_password) payload.password = v.remove_password ? '' : v.password;
    for (const f of ['profile_image', 'cover_image']) if (v[f] instanceof File) payload[f] = v[f];
    payload.theme = themePayload(v.theme, schema?.keys); // every option is sent; '' puts an option back to the template default
    if (bgFile) payload.bg_image = bgFile;
    try {
      const d = await run(api.put(`/user/vcards/${id}`, toFormData(payload)), 'Card saved');
      const nv = { ...v, ...d.data, password: '', remove_password: false };
      setData((x) => ({ ...x, ...d.data })); form.setValues(nv); setSnapshot(JSON.stringify(nv)); setBgFile(null); setRev((r) => r + 1);
      // tabs may fill in their own defaults right after a save: the saved state is what is on screen a moment later, so the bar must not offer to discard it
      setTimeout(() => setSnapshot(JSON.stringify(valuesRef.current)), 400);
    } catch (e) { form.setErrors(e.errors); } finally { setSaving(false); }
  };
  const template = templates.find((t) => t.id === v.template_id);
  // switching template: the content stays, the colours and fonts follow the new design (Undo brings the old look back)
  const applyTemplate = (tid) => {
    const next = templates.find((t) => t.id === tid);
    if (!next || tid === v.template_id) return;
    if (next.allowed !== true) { toast.error('This template is not in your plan', { description: 'Upgrade your plan to use it.' }); return; }
    const before = designOf(v);
    form.setValues((x) => ({ ...x, template_id: tid, theme: { ...(next.defaults || {}) } }));
    toast.success(`${next.name} applied`, { description: 'Your content is unchanged. Colours and fonts now follow this template.', action: { label: 'Undo', onClick: () => form.setValues((x) => ({ ...x, ...before })) } });
  };
  const Upgrade = ({ what }) => (
    <div className="flex items-center gap-4 rounded-2xl border border-warning/30 bg-warning-soft p-4">
      <Lock className="size-5 text-warning" /><p className="flex-1 text-sm"><b>{what}</b> isn&apos;t included in your plan.</p>
      <ButtonLink as={Link} to="/user/plans" size="sm">Upgrade</ButtonLink>
    </div>
  );

  return (
    <>
      <Link to="/user/profiles" className="mb-4 inline-flex min-h-6 items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="size-4" />My Profiles</Link>
      <PageHeader title={data.name} description={<a href={link} target="_blank" rel="noreferrer" className="text-primary hover:underline">{link.replace(/^https?:\/\//, '')}</a>}>
        {!orgLocks.has('manage_cards') && <Button variant="outline" onClick={() => setCopying({ id: Number(id), name: data.name })}><Copy />Copy to my other cards</Button>}
        <ButtonLink as={Link} to={`/user/profiles/${id}/analytics`} variant="outline"><BarChart3 />Analytics</ButtonLink>
        <ButtonLink href={`/api/user/vcards/${id}/qrcode`} variant="outline"><QrCode />QR code</ButtonLink>
        <ButtonLink href={link} target="_blank" rel="noreferrer" variant="outline"><ExternalLink />Open</ButtonLink>
        <Button onClick={save} loading={saving} disabled={!dirty && !saving}><Save />Save</Button>
      </PageHeader>

      <CopyToCards card={copying} onClose={() => setCopying(null)} />
      {orgLocks.size > 0 && (
        <div className="mb-4 flex items-center gap-3 rounded-2xl border border-warning/30 bg-warning-soft p-4 text-sm">
          <Lock className="size-5 shrink-0 text-warning" />
          <p>Fields marked with <Lock className="inline size-3 text-warning" /> are managed by your organisation. Contact your organisation administrator to change them.</p>
        </div>
      )}
      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_350px] 2xl:grid-cols-[200px_minmax(0,1fr)_350px]">
        {/* section nav */}
        <Card className="scroll-fade h-fit min-w-0 p-2 xl:col-span-2 2xl:sticky 2xl:top-24 2xl:z-10 2xl:col-span-1 2xl:max-h-[calc(100vh-7rem)] 2xl:overflow-y-auto">
          <div className="flex flex-wrap gap-1 2xl:flex-col 2xl:flex-nowrap">
            {tabList.filter(([k]) => !tabLocked(k)).map(([k, I, l]) => (
              <button key={k} type="button" onClick={() => setTab(k)} className={cn('relative flex shrink-0 cursor-pointer items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm font-medium transition', tab === k ? 'text-primary' : 'text-muted-foreground hover:bg-muted hover:text-foreground', tabLocked(k) && tab !== k && 'opacity-60')}>
                {tab === k && <motion.span layoutId="ed-tab" className="absolute inset-0 rounded-xl bg-primary-soft" transition={{ type: 'spring', stiffness: 400, damping: 32 }} />}
                <I className="relative size-4" /><span className="relative">{l}</span>{tabLocked(k) && <Lock className="relative ml-auto size-3 text-warning" aria-label="Not in your plan" />}
              </button>
            ))}
          </div>
        </Card>

        <AnimatePresence mode="wait">
          <motion.div key={tab} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -10 }} transition={{ duration: 0.22 }} className="min-w-0 space-y-6" onFocusCapture={(e) => { const el = e.target.closest?.('[data-pv]'); if (el) setPvSection(el.dataset.pv); }}>
            {tab === 'basic' && (
              <>
                <Card>
                  <CardHeader icon={Link2} title="Your links" description="The short link is permanent and is what your QR code and NFC card use. Your own link can be renamed." />
                  <CardBody className="space-y-4">
                    {data.short_url && <Field label="Short link (locked)" hint="Printed on QR codes and NFC cards, so it never changes."><div className="flex items-center gap-2"><Input value={data.short_url.replace(/^https?:\/\//, '')} readOnly disabled className="font-mono" /><Lock className="size-4 shrink-0 text-muted-foreground" aria-hidden /></div></Field>}
                    <AliasField value={v.url_alias} saved={data.url_alias} id={id} base={`${(settings.app_url || data.app_url || '').replace(/^https?:\/\//, '')}/`} onChange={(x) => form.set('url_alias', x)} />
                  </CardBody>
                </Card>
                <Card data-pv="top">
                  <CardHeader icon={IdCard} title="Profile" description="Who you are and what you do" />
                  <CardBody className="grid gap-4 sm:grid-cols-2">
                    {lk('profile_image', <Field label={ll('Profile photo', 'profile_image')}><ImageUpload value={v.profile_image} onChange={(x) => form.set('profile_image', x)} round /></Field>)}
                    {lk('cover_image', <Field label={ll('Cover image', 'cover_image')} hint="Wide image, 1200x500"><ImageUpload value={v.cover_image} onChange={(x) => form.set('cover_image', x)} aspect="aspect-video" /></Field>)}
                    {lk('first_name', <Field label={ll('First name', 'first_name')}><Input {...form.input('first_name')} /></Field>)}
                    {lk('last_name', <Field label={ll('Last name', 'last_name')}><Input {...form.input('last_name')} /></Field>)}
                    {lk('occupation', <Field label={ll('Occupation', 'occupation')}><Input {...form.input('occupation')} /></Field>)}
                    {lk('job_title', <Field label={ll('Job title', 'job_title')}><Input {...form.input('job_title')} /></Field>)}
                    {lk('company', <Field label={ll('Company', 'company')} className="sm:col-span-2"><Input {...form.input('company')} /></Field>)}
                    <div data-pv="about" className="sm:col-span-2">{lk('description', <Field label={<span className="flex w-full items-center justify-between">{ll('About you', 'description')} <AiButton kind="vcard" title={`${v.first_name || ''} ${v.last_name || ''}, ${v.occupation || v.job_title || ''}`.trim()} details={[v.company, v.description].filter(Boolean).join('. ')} onResult={(t) => form.set('description', t)} /></span>} className="sm:col-span-2"><Textarea {...form.input('description')} rows={4} /></Field>)}</div>
                  </CardBody>
                </Card>
                {(!locked('contact_phone') || !locked('contact_email') || !locked('contact_location')) && <Card data-pv="contact">
                  <CardHeader title="Contact details" />
                  <CardBody className="grid gap-4 sm:grid-cols-2">
                    {!locked('contact_email') && lk('email', <Field label={ll('E-mail', 'email')} error={form.errors.email}><Input {...form.input('email')} type="email" /></Field>)}
                    {!locked('contact_phone') && lk('phone', <Field label={ll('Phone', 'phone')}><div className="flex gap-2"><Input aria-label="Country code" className="w-20" placeholder="+1" value={v.region_code || ''} onChange={(e) => form.set('region_code', e.target.value.replace(/\D/g, ''))} /><Input aria-label="Phone number" {...form.input('phone')} className="flex-1" /></div></Field>)}
                    {!locked('contact_email') && lk('alternative_email', <Field label={ll('Alternative e-mail', 'alternative_email')}><Input {...form.input('alternative_email')} type="email" /></Field>)}
                    {!locked('contact_phone') && lk('alternative_phone', <Field label={ll('Alternative phone', 'alternative_phone')}><Input {...form.input('alternative_phone')} /></Field>)}
                    {!locked('contact_location') && lk('location', <Field label={ll('Location', 'location')}><Input {...form.input('location')} /></Field>)}
                    {!locked('contact_location') && lk('location_url', <Field label={ll('Google Maps link', 'location_url')} error={form.errors.location_url}><Input {...form.input('location_url')} type="url" placeholder="https://maps.google.com/..." /></Field>)}
                    {!locked('contact_email') && <div className="sm:col-span-2"><SwitchRow id="hide_email" title="Hide my e-mail on the public card" description="Visitors will not see or save your e-mail addresses. Use this if the e-mail is a personal inbox." checked={!!v.extras?.hide_email} onChange={(x) => form.set('extras', { ...v.extras, hide_email: x })} /></div>}
                    <Field label="Birthday"><Input {...form.input('dob')} type="date" /></Field>
                  </CardBody>
                </Card>}
                <Card>
                  <CardHeader title="Card settings" />
                  <CardBody className="grid gap-4 sm:grid-cols-2">
                    {lk('name', <Field label={ll('Card name', 'name')} required error={form.errors.name}><Input {...form.input('name')} /></Field>)}
                    <Field label="Card link" hint="Fixed for the life of the card: it may already be printed on QR codes or written into NFC cards.">
                      <div className="flex items-center gap-2 rounded-xl border border-border bg-muted/50 px-3.5 py-2.5 text-sm"><Lock className="size-4 shrink-0 text-muted-foreground" /><span className="min-w-0 flex-1 truncate font-medium">{link.replace(/^https?:\/\//, '')}</span>
                        <button type="button" className="shrink-0 cursor-pointer text-xs font-medium text-primary hover:underline" onClick={() => { navigator.clipboard?.writeText(link); toast.success('Link copied'); }}>Copy</button></div>
                    </Field>
                    <SwitchRow className="sm:col-span-2" title="Published" description="Visitors can open this card" checked={v.status} onChange={(x) => form.set('status', x)} id="st" />
                  </CardBody>
                </Card>
              </>
            )}

            {tab === 'design' && (
              <>
                {orgLocks.has('theme') ? <div className="flex items-center gap-3 rounded-2xl border border-warning/30 bg-warning-soft p-4 text-sm"><Lock className="size-5 shrink-0 text-warning" />Colours, fonts and design options are managed by your organisation.</div>
                  : <DesignStudio v={v} form={form} template={template} schema={schema} history={history} bgFile={bgFile} onBgFile={setBgFile} />}
                <Card>
                  <CardHeader title="Sections" description="Drag to reorder, rename the headings, and show or hide each part of your card"
                    actions={<Button size="sm" variant="ghost" onClick={() => { form.set('section_order', []); form.set('section_titles', {}); }}><RotateCcw />Reset</Button>} />
                  <CardBody><SectionsEditor v={v} form={form} locked={locked} /></CardBody>
                </Card>
                {lk('template_id', <Card>
                  <CardHeader title={ll('Template', 'template_id')} description="Browse, preview and switch. Your content stays when you switch." />
                  <CardBody><TemplateGallery templates={templates} value={v.template_id} onChange={applyTemplate} /></CardBody>
                </Card>)}
              </>
            )}

            {tab === 'social' && lk('social_links',
              <Card>
                <CardHeader icon={Share2} title={ll('Social links', 'social_links')} description="Only filled-in networks appear on your card" />
                <CardBody>
                  {false ? null : (
                    <div className="space-y-3">
                      <p className="text-xs text-muted-foreground">Switch a network off to hide it without deleting the link, and use the arrows to put your accounts in the order you want visitors to see them.</p>
                      <div className="grid gap-3 sm:grid-cols-2">
                        {socialRows.filter(([k]) => !locked(CONTACT_FEATURE[k] || 'social_links')).map(([k, I, l], idx) => {
                          const has = !!v.social_links[k]; const off = offSet.has(k); const bad = has && !/^(https?:\/\/)?[^\s/]+\.[a-z]{2,}(\/\S*)?$/i.test(String(v.social_links[k]).trim());
                          return (
                            <div key={k} className={cn('flex items-center gap-2 rounded-2xl border p-2 pl-3 transition focus-within:border-primary', bad ? 'border-danger/60' : has && !off ? 'border-primary/30 bg-primary-soft/40' : 'border-border', off && 'opacity-60')}>
                              <span className={cn('grid size-9 shrink-0 place-items-center rounded-xl', has && !off ? 'bg-primary text-primary-foreground' : 'bg-muted text-muted-foreground')}><I className="size-4" /></span>
                              <div className="min-w-0 flex-1"><p className="text-xs text-muted-foreground">{l}{bad && <span className="ml-1 text-danger">needs a full web address</span>}</p><input value={v.social_links[k] || ''} onChange={(e) => setIn('social_links', k, e.target.value)} placeholder="https://" aria-label={`${l} link`} className="w-full bg-transparent text-sm outline-none" /></div>
                              {has && (
                                <>
                                  <Tip content="Move up"><button type="button" onClick={() => moveSocial(k, -1)} disabled={idx === 0} className="grid size-7 cursor-pointer place-items-center rounded-lg text-muted-foreground hover:bg-muted disabled:opacity-30" aria-label={`Move ${l} up`}><ArrowUp className="size-3.5" /></button></Tip>
                                  <Tip content="Move down"><button type="button" onClick={() => moveSocial(k, 1)} disabled={idx === filledCount - 1} className="grid size-7 cursor-pointer place-items-center rounded-lg text-muted-foreground hover:bg-muted disabled:opacity-30" aria-label={`Move ${l} down`}><ArrowDown className="size-3.5" /></button></Tip>
                                  <Tip content={off ? 'Hidden: tap to show' : 'Shown: tap to hide'}><span><Switch size="sm" checked={!off} onChange={(on) => toggleSocial(k, on)} /></span></Tip>
                                </>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </CardBody>
              </Card>,
            )}

            {tab === 'links' && lk('custom_links',
              <Card>
                <CardHeader icon={Link2} title={ll('Custom links', 'custom_links')} description="Big buttons, e.g. Portfolio, Book a meeting, Menu"
                  actions={!locked('custom_links') && <Button size="sm" onClick={() => form.set('custom_links', [...v.custom_links, { label: '', url: '', desc: '', badge: '', icon: '', featured: false }])}><Plus />Add link</Button>} />
                <CardBody>
                  {locked('custom_links') ? <Upgrade what="Custom links" /> : !v.custom_links.length ? <EmptyState icon={Link2} title="No links yet" /> : (
                    <div className="space-y-3">
                      <AnimatePresence initial={false}>
                        {v.custom_links.map((l, i) => {
                          const upd = (patch) => form.set('custom_links', v.custom_links.map((x, j) => (j === i ? { ...x, ...patch } : x)));
                          const move = (d) => { const a = [...v.custom_links]; const j = i + d; if (j < 0 || j >= a.length) return; [a[i], a[j]] = [a[j], a[i]]; form.set('custom_links', a); };
                          return (
                            <motion.div key={i} layout initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: 0 }} className="flex flex-wrap items-center gap-2 rounded-2xl border border-border p-3">
                              <Input className="min-w-40 flex-1" placeholder="Button text" value={l.label} onChange={(e) => upd({ label: e.target.value })} />
                              <Input className="min-w-56 flex-[2]" placeholder="https://" value={l.url} onChange={(e) => upd({ url: e.target.value })} />
                              <div className="flex w-full flex-wrap items-center gap-2">
                                <Input className="min-w-48 flex-[2]" placeholder="Description (shown under the title on card designs)" maxLength={90} value={l.desc || ''} onChange={(e) => upd({ desc: e.target.value })} />
                                <Input className="w-28" placeholder="Badge" maxLength={20} value={l.badge || ''} onChange={(e) => upd({ badge: e.target.value })} />
                                <Select className="w-40" value={l.icon} onChange={(x) => upd({ icon: x })} allowEmpty placeholder="Icon: auto" options={LINK_ICONS} />
                                <label className="flex cursor-pointer items-center gap-2 text-sm text-muted-foreground"><Switch size="sm" checked={!!l.featured} onChange={(x) => upd({ featured: x })} />Highlight</label>
                              </div>
                              <div className="flex gap-1">
                                <Button variant="ghost" size="icon-sm" onClick={() => move(-1)} aria-label="Up"><ArrowUp /></Button>
                                <Button variant="ghost" size="icon-sm" onClick={() => move(1)} aria-label="Down"><ArrowDown /></Button>
                                <Button variant="danger-soft" size="icon-sm" onClick={() => form.set('custom_links', v.custom_links.filter((_, j) => j !== i))} aria-label="Remove"><Trash2 /></Button>
                              </div>
                            </motion.div>
                          );
                        })}
                      </AnimatePresence>
                    </div>
                  )}
                </CardBody>
              </Card>,
            )}

            {tab === 'services' && (locked('products_services') ? <Upgrade what="Services" /> : (
              <SubItems vcardId={id} kind="services" title="Services" icon={Briefcase} items={data.services} onChange={(services) => { setData({ ...data, services }); setRev((r) => r + 1); }}
                fields={[['name', 'Service name', 'text', true], ['description', 'Description', 'textarea'], ['service_url', 'Link (optional)', 'url']]} />
            ))}
            {tab === 'testimonials' && (locked('testimonials') ? <Upgrade what="Testimonials" /> : (
              <SubItems vcardId={id} kind="testimonials" title="Testimonials" icon={MessageSquareQuote} items={data.testimonials} onChange={(testimonials) => { setData({ ...data, testimonials }); setRev((r) => r + 1); }}
                fields={[['name', 'Name', 'text', true], ['description', 'Testimonial', 'textarea', true]]} />
            ))}
            {tab === 'gallery' && (locked('gallery') ? <Upgrade what="Gallery" /> : (
              <><SubItems vcardId={id} kind="gallery" title="Gallery" icon={Images} items={data.gallery} onChange={(gallery) => { setData({ ...data, gallery }); setRev((r) => r + 1); }} fields={[['caption', 'Caption', 'text'], ['category', 'Category (optional, creates filter tabs)', 'text'], ['video_url', 'YouTube link (instead of an image)', 'url']]} />
              <GalleryMedia vcardId={id} items={data.gallery} onChange={(gallery) => { setData({ ...data, gallery }); setRev((r) => r + 1); }} /></>
            ))}

            {tab === 'hours' && (
              <Card>
                <CardHeader icon={Clock} title="Business hours" actions={<Button size="sm" variant="outline" onClick={() => form.set('business_hours', Object.fromEntries(DAYS.map(([d], i) => [d, { open: i < 5, from: '09:00', to: '17:00' }])))}>Mon-Fri 9-5</Button>} />
                <CardBody className="space-y-2">
                  {DAYS.map(([d, l]) => {
                    const h = v.business_hours[d] || { open: false, from: '09:00', to: '17:00' };
                    const upd = (p) => setIn('business_hours', d, { ...h, ...p });
                    return (
                      <div key={d} className={cn('flex flex-wrap items-center gap-3 rounded-2xl border p-3 transition', h.open ? 'border-border' : 'border-dashed border-border opacity-70')}>
                        <Switch checked={!!h.open} onChange={(x) => upd({ open: x })} />
                        <span className="w-28 text-sm font-medium">{l}</span>
                        {h.open ? (
                          <div className="flex items-center gap-2"><Input type="time" className="w-32" value={h.from} onChange={(e) => upd({ from: e.target.value })} /><span className="text-muted-foreground">to</span><Input type="time" className="w-32" value={h.to} onChange={(e) => upd({ to: e.target.value })} /></div>
                        ) : <Badge>Closed</Badge>}
                      </div>
                    );
                  })}
                </CardBody>
              </Card>
            )}

            {tab === 'menu' && (locked('menu') ? <Upgrade what="Menu / catalogue" /> : <MenuTab v={v} form={form} vcardId={id} pages={data.menu_pages || []} onPages={(pages) => setData((x) => ({ ...x, menu_pages: pages }))} />)}
            {tab === 'media' && <MediaTab v={v} form={form} locked={locked} Upgrade={Upgrade} vcardId={id} onVideo={(nd) => { setData((x) => ({ ...x, ...nd })); form.set('cover_video', nd.cover_video); form.set('cover_type', 'video'); setRev((r) => r + 1); }} />}
            {tab === 'products' && <ProductsTab vcardId={id} locked={locked} Upgrade={Upgrade} onChanged={() => setRev((r) => r + 1)} />}
            {tab === 'appointments' && <AppointmentsTab v={v} form={form} locked={locked} Upgrade={Upgrade} />}
            {tab === 'blog' && <BlogTab vcardId={id} alias={data.url_alias} locked={locked} Upgrade={Upgrade} onChanged={() => setRev((r) => r + 1)} />}
            {tab === 'pages' && <PagesTab vcardId={id} alias={data.url_alias} locked={locked} Upgrade={Upgrade} onChanged={() => setRev((r) => r + 1)} />}
            {tab === 'payments' && <PaymentLinksTab v={v} form={form} locked={locked} Upgrade={Upgrade} />}
            {tab === 'bag' && <BagTab v={v} form={form} locked={locked} Upgrade={Upgrade} vcardId={id} />}
            {tab === 'car' && <CarTab v={v} form={form} locked={locked} Upgrade={Upgrade} vcardId={id} />}
            {tab === 'wifi' && <WifiTab v={v} form={form} locked={locked} Upgrade={Upgrade} />}
            {tab === 'qr' && <QrTab v={v} form={form} locked={locked} vcardId={id} alias={data.url_alias} rev={rev} />}
            {tab === 'legal' && <LegalTab v={v} form={form} />}
            {tab === 'advanced' && <AdvancedExtras v={v} form={form} locked={locked} data={data} />}
            {tab === 'advanced' && (
              <>
                {(!locked('enquiry_form') || !locked('qr_code') || !locked('hide_branding')) && <Card>
                  <CardHeader icon={Settings2} title="Options" />
                  <CardBody className="space-y-3">
                    {!locked('enquiry_form') && <SwitchRow id="eq" title="Enquiry form" description="Let visitors send you a message" checked={v.enable_enquiry_form} onChange={(x) => form.set('enable_enquiry_form', x)} />}
                    {!locked('qr_code') && <SwitchRow id="qr" title="Show QR code" description="Display a downloadable QR code on the card" checked={v.show_qr_code} onChange={(x) => form.set('show_qr_code', x)} />}
                    {!locked('hide_branding') && <SwitchRow id="hb" title="Hide branding" description={`Remove "Made with ${settings.app_name}"`} checked={v.hide_branding} onChange={(x) => form.set('hide_branding', x)} />}
                  </CardBody>
                </Card>}
                {!locked('password') && <Card>
                  <CardHeader icon={Lock} title="Password protection" description="Visitors must enter a password to open the card" />
                  <CardBody>
                    {locked('password') ? <Upgrade what="Password protection" /> : (
                      <div className="space-y-3">
                        {data.has_password && <Badge tone="success" dot>This card is protected</Badge>}
                        <Field label={data.has_password ? 'New password' : 'Password'}><Input {...form.input('password')} type="password" autoComplete="new-password" /></Field>
                        {data.has_password && <SwitchRow id="rmpw" title="Remove password" checked={!!v.remove_password} onChange={(x) => form.set('remove_password', x)} />}
                      </div>
                    )}
                  </CardBody>
                </Card>}
                {!locked('seo') && <Card>
                  <CardHeader title="SEO" description="How your card appears in search and when shared" />
                  <CardBody>
                    {locked('seo') ? <Upgrade what="SEO" /> : (
                      <div className="grid gap-4">
                        <Field label="Page title"><Input {...form.input('site_title')} /></Field>
                        <Field label="Keywords"><Input {...form.input('meta_keyword')} /></Field>
                        <Field label="Description"><Textarea {...form.input('meta_description')} rows={2} /></Field>
                        <Field label="Google Analytics ID" error={form.errors.google_analytics}><Input {...form.input('google_analytics')} placeholder="G-XXXXXXX" /></Field>
                      </div>
                    )}
                  </CardBody>
                </Card>}
                {!locked('custom_css') && <Card>
                  <CardHeader title="Custom CSS" />
                  <CardBody>{locked('custom_css') ? <Upgrade what="Custom CSS" /> : <Textarea {...form.input('custom_css')} rows={6} className="font-mono text-xs" placeholder=".name { letter-spacing: 1px; }" />}</CardBody>
                </Card>}
                {!locked('custom_code') && <Card>
                  <CardHeader title="Your own design (HTML, CSS & JavaScript)" description="Replace the template with a page you coded yourself. It runs in a secure sandbox on your card link." />
                  <CardBody className="space-y-4">
                    {locked('custom_code') ? <Upgrade what="Custom code designs" /> : (
                      <>
                        <SwitchRow title="Use my own design instead of the template" description="Visitors see your code; switch off to go back to the template" checked={!!v.custom_code_enabled} onChange={(x) => form.set('custom_code_enabled', x)} />
                        <Textarea {...form.input('custom_code')} rows={16} spellCheck={false} className="font-mono text-xs leading-relaxed" placeholder={CODE_PLACEHOLDER} />
                        <p className="text-xs text-muted-foreground">Placeholders: {'{{name}} {{first_name}} {{last_name}} {{occupation}} {{company}} {{email}} {{phone}} {{location}} {{description}} {{profile_image}} {{cover_image}} {{vcf_url}} {{card_url}}'}. Any browser code works (HTML, CSS, JavaScript, CDN libraries). Server languages like PHP or Python cannot run here - paste their HTML output instead. Your code cannot read visitor or account data of this site.</p>
                      </>
                    )}
                  </CardBody>
                </Card>}
              </>
            )}
          </motion.div>
        </AnimatePresence>

        {/* live preview: the real card with the unsaved design */}
        <div className="hidden xl:block">
          <div className="sticky top-24">
            <LivePreview vcardId={id} design={designOf(v)} content={pvContent} section={pvSection} keys={schema?.keys} rev={rev} />
            <p className="mt-3 text-center text-xs text-muted-foreground">{dirty ? 'Changes show here as you type. Photos update after you save.' : 'This is how visitors see your card.'}</p>
          </div>
        </div>
      </div>

      {/* phones and tablets: preview in a bottom sheet */}
      <button type="button" onClick={() => setMobilePv(true)} className={cn('fixed left-4 z-30 flex cursor-pointer items-center gap-2 rounded-full bg-primary px-4 py-3 text-sm font-medium text-primary-foreground shadow-glow xl:hidden', dirty ? 'bottom-24' : 'bottom-5')}><Smartphone className="size-4" />Preview</button>
      <AnimatePresence>
        {mobilePv && (
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="fixed inset-0 z-50 flex items-end bg-zinc-950/60 backdrop-blur-sm xl:hidden" onClick={() => setMobilePv(false)}>
            <motion.div initial={{ y: '100%' }} animate={{ y: 0 }} exit={{ y: '100%' }} transition={{ type: 'spring', stiffness: 320, damping: 34 }} onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-label="Live preview"
              className="max-h-[92vh] w-full overflow-y-auto rounded-t-3xl bg-card p-4 pb-6 shadow-2xl">
              <div className="mx-auto mb-3 h-1.5 w-10 rounded-full bg-border" />
              <LivePreview vcardId={id} design={designOf(v)} content={pvContent} section={pvSection} keys={schema?.keys} rev={rev} tall />
              <div className="mt-4 flex justify-center gap-2"><Button variant="outline" onClick={() => setMobilePv(false)}>Back to editing</Button>{dirty && <Button onClick={save} loading={saving}><Save />Save</Button>}</div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {dirty && (
          <motion.div initial={{ y: 80, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: 80, opacity: 0 }} transition={{ type: 'spring', stiffness: 300, damping: 28 }}
            className="fixed inset-x-0 bottom-5 z-40 mx-auto flex w-[calc(100%-2rem)] max-w-md items-center justify-between gap-3 rounded-2xl bg-zinc-900 p-2 pl-5 text-white shadow-2xl dark:bg-white dark:text-zinc-900">
            <span className="flex items-center gap-2 text-sm font-medium"><span className="size-2 animate-pulse rounded-full bg-amber-400" />Unsaved changes</span>
            <div className="flex gap-2">
              <Button size="sm" variant="ghost" className="text-inherit hover:bg-white/10" onClick={() => { form.setErrors({}); form.setValues(JSON.parse(snapshot)); setBgFile(null); setRev((n) => n + 1); }}>Discard</Button>
              <Button size="sm" onClick={save} loading={saving}><Save />Save</Button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}

/** Services / testimonials / gallery with dialog form */
/** the card's own link (like /gulbaz): editable, with a check that the name is free */
function AliasField({ value, saved, id, base, onChange }) {
  const [state, setState] = useState(null); // null | 'checking' | 'free' | 'taken'
  const clean = String(value || '').toLowerCase();
  const changed = clean !== saved;
  const check = async () => {
    if (!/^[a-z0-9][a-z0-9-_]{1,79}$/.test(clean)) { setState('taken'); return; }
    setState('checking');
    try { const { data: d } = await api.get('/user/vcards/check-alias', { params: { alias: clean, id } }); setState(d.available ? 'free' : 'taken'); } catch { setState(null); toast.error('Could not check the link'); }
  };
  return (
    <Field label="Your link" hint="Letters, numbers, - and _ (2 to 80). Changing it means the old link stops opening this card; the short link and QR codes keep working.">
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex min-w-0 flex-1 items-center rounded-xl border border-border bg-background px-3 focus-within:ring-2 focus-within:ring-primary/30">
          <span className="shrink-0 text-sm text-muted-foreground">{base}</span>
          <input value={value || ''} onChange={(e) => { onChange(e.target.value.toLowerCase().replace(/[^a-z0-9-_]/g, '')); setState(null); }} maxLength={80} className="h-11 min-w-0 flex-1 bg-transparent text-sm outline-none" aria-label="Your link" />
        </div>
        <Button type="button" variant="outline" onClick={check} loading={state === 'checking'} disabled={!changed || clean.length < 2}>Check availability</Button>
      </div>
      {state === 'free' && <p className="mt-1.5 text-sm text-success">Available. Save to use it.</p>}
      {state === 'taken' && <p className="mt-1.5 text-sm text-danger">Not available. Try another name.</p>}
    </Field>
  );
}

/** Multi-page menu / catalogue: images shown full screen (swipe, zoom) behind the "View Full Menu" card */
function MenuTab({ v, form, vcardId, pages, onPages }) {
  const [busy, setBusy] = useState(false);
  const base = `/user/vcards/${vcardId}/menu`;
  const upload = async (files) => {
    if (!files.length) return;
    setBusy(true);
    try {
      for (let i = 0; i < files.length; i += 10) { // the server accepts 10 images per request
        const fd = new FormData(); files.slice(i, i + 10).forEach((f) => fd.append('pages', f));
        const d = await run(api.post(base, fd), i + 10 >= files.length ? 'Pages uploaded' : undefined);
        onPages(d.data.menu_pages);
      }
    } catch { /* run() already toasted the error */ } finally { setBusy(false); }
  };
  const persist = async (next) => { onPages(next); try { await run(api.put(base, { pages: next })); } catch { /* keep local order, error toasted */ } };
  return (
    <>
      <Card>
        <CardHeader icon={BookOpen} title="Full menu / catalogue" description="Upload the pages of your menu, price list or brochure. Visitors open them full screen from a button on your card, swipe between pages and tap to zoom." />
        <CardBody className="grid gap-4 sm:grid-cols-2">
          <Field label="Button title" hint="Shown on the card"><Input {...form.input('menu_title')} placeholder="View Full Menu" maxLength={80} /></Field>
          <Field label="Button description"><Input {...form.input('menu_desc')} placeholder="Burgers, pizzas and deals" maxLength={120} /></Field>
        </CardBody>
      </Card>
      <Card>
        <CardHeader title={`Pages (${pages.length}/30)`} description="Drag to reorder. Changes to pages are saved immediately."
          actions={<label className={cn('inline-flex h-9 cursor-pointer items-center gap-2 rounded-xl bg-primary px-4 text-sm font-medium text-primary-foreground', busy && 'pointer-events-none opacity-60')}><Upload className="size-4" />{busy ? 'Uploading...' : 'Add pages'}<input type="file" accept="image/jpeg,image/png,image/webp" multiple className="sr-only" disabled={busy || pages.length >= 30} onChange={async (e) => { const fl = [...e.target.files]; e.target.value = ''; upload(await editMany(fl, {})); }} /></label>} />
        <CardBody>
          {!pages.length ? <EmptyState icon={BookOpen} title="No pages yet" description="Add JPG, PNG or WebP images, one per page (up to 8 MB each)." /> : (
            <Reorder.Group axis="y" values={pages} onReorder={(o) => onPages(o)} className="space-y-2">
              {pages.map((u, i) => <MenuPage key={u} u={u} i={i} onDrop={() => persist(pages)} onRemove={() => persist(pages.filter((x) => x !== u))} />)}
            </Reorder.Group>
          )}
        </CardBody>
      </Card>
    </>
  );
}
function MenuPage({ u, i, onDrop, onRemove }) {
  const controls = useDragControls();
  return (
    <Reorder.Item value={u} dragListener={false} dragControls={controls} onDragEnd={onDrop} className="flex items-center gap-3 rounded-2xl border border-border bg-card p-2 pr-3 shadow-xs" whileDrag={{ scale: 1.02, boxShadow: '0 18px 40px -18px rgba(0,0,0,.35)' }}>
      <button type="button" onPointerDown={(e) => { e.preventDefault(); controls.start(e); }} className="grid size-9 shrink-0 cursor-grab touch-none place-items-center rounded-xl text-muted-foreground hover:bg-muted active:cursor-grabbing" aria-label={`Drag page ${i + 1}`}><GripVertical className="size-4" /></button>
      <img src={u} alt="" className="h-16 w-12 shrink-0 rounded-lg border border-border object-cover" />
      <p className="flex-1 text-sm font-medium">Page {i + 1}</p>
      <Button variant="danger-soft" size="icon-sm" onClick={onRemove} aria-label={`Remove page ${i + 1}`}><Trash2 /></Button>
    </Reorder.Item>
  );
}

/** Drag-and-drop list of card sections: order (section_order), heading (section_titles) and visibility (sections) */
/* the plan feature(s) each section needs: the section is listed when the plan has any of them */
const SECTION_FEATURE = { contact: ['contact_phone', 'contact_email', 'contact_location'], social: ['social_links', 'contact_phone', 'contact_website'], links: ['custom_links'], menu: ['menu'], services: ['products_services'], products: ['products'], store: ['whatsapp_store'], appointments: ['appointments'], gallery: ['gallery'], testimonials: ['testimonials'], payments: ['payment_links'], blog: ['blog'], embeds: ['instagram_embed', 'linkedin_embed', 'iframes', 'cover_video'], map: ['contact_location'], hours: ['business_hours'], qr: ['qr_code'], enquiry: ['enquiry_form'] };
function SectionsEditor({ v, form, locked }) {
  const keys = SECTIONS.map(([k]) => k).filter((k) => !SECTION_FEATURE[k] || SECTION_FEATURE[k].some((f) => !locked(f)));
  const order = [...new Set([...(v.section_order || []).filter((k) => keys.includes(k)), ...keys])];
  const setOrder = (o) => form.set('section_order', o);
  const move = (i, d) => { const o = [...order]; const j = i + d; if (j < 0 || j >= o.length) return; [o[i], o[j]] = [o[j], o[i]]; setOrder(o); };
  return (
    <Reorder.Group axis="y" values={order} onReorder={setOrder} className="space-y-2">
      {order.map((k, i) => <SectionRow key={k} k={k} i={i} last={i === order.length - 1} v={v} form={form} move={move} />)}
    </Reorder.Group>
  );
}
function SectionRow({ k, i, last, v, form, move }) {
  const controls = useDragControls();
  const [, label, heading] = SECTIONS.find(([x]) => x === k);
  const on = v.sections[k] !== false;
  return (
    <Reorder.Item value={k} dragListener={false} dragControls={controls} className={cn('flex items-center gap-2 rounded-2xl border border-border bg-card p-2 pr-3 shadow-xs', !on && 'opacity-60')}
      whileDrag={{ scale: 1.02, boxShadow: '0 18px 40px -18px rgba(0,0,0,.35)' }}>
      <button type="button" onPointerDown={(e) => { e.preventDefault(); controls.start(e); }} className="grid size-9 shrink-0 cursor-grab touch-none place-items-center rounded-xl text-muted-foreground hover:bg-muted active:cursor-grabbing" aria-label={`Drag ${label}`}><GripVertical className="size-4" /></button>
      <div className="min-w-0 flex-1">
        <p className="mb-1 text-xs font-medium text-muted-foreground">{label}</p>
        <Input value={v.section_titles?.[k] || ''} placeholder={heading} maxLength={60} className="h-9" onChange={(e) => form.set('section_titles', { ...v.section_titles, [k]: e.target.value })} aria-label={`${label} heading`} />
      </div>
      <div className="flex shrink-0 flex-col">
        <button type="button" disabled={i === 0} onClick={() => move(i, -1)} className="grid size-6 cursor-pointer place-items-center rounded-md text-muted-foreground hover:bg-muted disabled:opacity-30" aria-label="Move up"><ArrowUp className="size-3.5" /></button>
        <button type="button" disabled={last} onClick={() => move(i, 1)} className="grid size-6 cursor-pointer place-items-center rounded-md text-muted-foreground hover:bg-muted disabled:opacity-30" aria-label="Move down"><ArrowDown className="size-3.5" /></button>
      </div>
      <span className="hidden text-muted-foreground sm:block">{on ? <Eye className="size-4" /> : <EyeOff className="size-4" />}</span>
      <Switch id={`sec-${k}`} checked={on} onChange={(x) => form.set('sections', { ...v.sections, [k]: x })} />
    </Reorder.Item>
  );
}

function SubItems({ vcardId, kind, title, icon, items, onChange, fields, imageRequired }) {
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [busy, setBusy] = useState(false);
  const blank = { ...Object.fromEntries(fields.map((f) => [f[0], ''])), image: null };
  const form = useForm(blank);
  const openForm = (it) => { setEditing(it || null); form.setErrors({}); form.setValues(it ? { ...blank, ...it } : blank); setOpen(true); };
  const save = async () => {
    setBusy(true);
    const v = { ...form.values }; if (!(v.image instanceof File)) delete v.image;
    for (const k of ['id', 'vcard_id', 'created_at', 'updated_at']) delete v[k];
    if (kind === 'gallery') { v.type = v.video_url ? 'youtube' : 'image'; if (!v.video_url) delete v.video_url; }
    for (const k of Object.keys(v)) if (v[k] === null) delete v[k];
    try {
      const d = await run(editing ? api.put(`/user/vcards/${vcardId}/${kind}/${editing.id}`, toFormData(v)) : api.post(`/user/vcards/${vcardId}/${kind}`, toFormData(v)));
      onChange(editing ? items.map((i) => (i.id === editing.id ? d.data : i)) : [...items, d.data]); setOpen(false);
    } catch (e) { form.setErrors(e.errors); } finally { setBusy(false); }
  };
  const remove = async (it) => { if (await confirm({ title: 'Remove this item?' })) { await run(api.delete(`/user/vcards/${vcardId}/${kind}/${it.id}`), 'Removed').catch(() => {}); onChange(items.filter((i) => i.id !== it.id)); } };
  return (
    <>
      <Card>
        <CardHeader icon={icon} title={`${title} (${items.length})`} description="Changes here are saved instantly" actions={<Button size="sm" onClick={() => openForm()}><Plus />Add</Button>} />
        <CardBody>
          {!items.length ? <EmptyState icon={icon} title={`No ${title.toLowerCase()} yet`} action={<Button variant="soft" onClick={() => openForm()}><Plus />Add the first one</Button>} /> : kind === 'gallery' ? (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
              {items.filter((g) => !['audio', 'video', 'file'].includes(g.type)).map((g) => (
                <motion.div key={g.id} layout initial={{ opacity: 0, scale: 0.9 }} animate={{ opacity: 1, scale: 1 }} className="group relative overflow-hidden rounded-2xl">
                  <img src={g.type === 'youtube' ? `https://i.ytimg.com/vi/${g.video_url}/hqdefault.jpg` : g.image} alt={g.caption || ''} className="aspect-square w-full object-cover transition duration-500 group-hover:scale-105" />
                  {g.type === 'youtube' && <span className="absolute top-2 left-2 rounded-md bg-red-600 px-1.5 py-0.5 text-[10px] font-bold text-white">VIDEO</span>}
                  {g.category && <span className="absolute bottom-2 left-2 rounded-md bg-zinc-900/70 px-1.5 py-0.5 text-[10px] font-medium text-white">{g.category}</span>}
                  <button type="button" onClick={() => remove(g)} className="absolute top-2 right-2 grid size-8 cursor-pointer place-items-center rounded-lg bg-zinc-900/70 text-white opacity-0 backdrop-blur transition group-hover:opacity-100" aria-label="Delete"><Trash2 className="size-4" /></button>
                  {g.caption && <p className="absolute inset-x-0 bottom-0 bg-linear-to-t from-black/70 p-2 text-xs text-white">{g.caption}</p>}
                </motion.div>
              ))}
            </div>
          ) : (
            <div className="space-y-2">
              {items.map((it) => (
                <motion.div key={it.id} layout initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} className="group flex items-center gap-4 rounded-2xl border border-border p-3 transition hover:border-primary/30">
                  {it.image ? <img src={it.image} alt="" className="size-12 rounded-xl object-cover" /> : <span className="grid size-12 place-items-center rounded-xl bg-primary-soft text-primary">{(it.name || '?')[0]}</span>}
                  <div className="min-w-0 flex-1"><p className="font-medium">{it.name}</p><p className="truncate text-sm text-muted-foreground">{it.description}</p></div>
                  <div className="flex gap-1 opacity-60 transition group-hover:opacity-100">
                    <Button variant="ghost" size="icon-sm" onClick={() => openForm(it)} aria-label="Edit"><Pencil /></Button>
                    <Button variant="danger-soft" size="icon-sm" onClick={() => remove(it)} aria-label="Delete"><Trash2 /></Button>
                  </div>
                </motion.div>
              ))}
            </div>
          )}
        </CardBody>
      </Card>
      <Dialog open={open} onOpenChange={setOpen} icon={icon} title={`${editing ? 'Edit' : 'Add'} ${kind === 'gallery' ? 'photo' : title.toLowerCase().replace(/s$/, '')}`}
        footer={<><Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button><Button onClick={save} loading={busy}>Save</Button></>}>
        <div className="grid gap-4">
          {fields.map(([n, l, t, req]) => <Field key={n} label={n === 'description' && kind === 'services' ? <span className="flex w-full items-center justify-between">{l} <AiButton kind="service" title={form.values.name} onResult={(x) => form.set('description', x)} /></span> : l} required={req} error={form.errors[n]}>{t === 'textarea' ? <Textarea {...form.input(n)} rows={3} /> : <Input {...form.input(n)} type={t} />}</Field>)}
          {!(kind === 'gallery' && form.values.video_url) && <Field label="Image" required={imageRequired || (kind === 'gallery' && !editing)} error={form.errors.image}><ImageUpload value={form.values.image} onChange={(x) => form.set('image', x)} /></Field>}
        </div>
      </Dialog>
    </>
  );
}
