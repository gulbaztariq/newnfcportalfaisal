import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowRight, ArrowLeft, MailCheck, IdCard, Link2, Star, Car, Briefcase, Wifi, Stamp } from 'lucide-react';
import { toast } from 'sonner';
import api from '@/lib/api';
import { useAuth, homeFor } from '@/lib/auth';
import { Button, Input, Field } from '@/components/ui';
import { Shell } from './AuthPages';

const ICON = { vcard: IdCard, redirect: Link2, review: Star };
const ABOUT = {
  vcard: ['Create your digital business card', 'Enter your e-mail, confirm the code we send you, and this link becomes your card. You will land in your dashboard.'],
  redirect: ['Connect your link', 'Tell us where this link should open, then confirm your e-mail.'],
  review: ['Connect your Google reviews', 'Paste your business review link, then confirm your e-mail.'],
};
/* what a card link is for (from its plan): the wording on the claim page. Add a line here for each new kind of plan. */
const PURPOSE = {
  card: { label: 'Business card', title: 'Create your digital business card', sub: 'Enter your e-mail, confirm the code we send you, and this link becomes your card. You will land in your dashboard.', hello: 'this card is for you.', icon: IdCard },
  car: { label: 'Car sticker', title: 'Configure your car sticker', sub: 'Enter your e-mail, confirm the code we send you, and this sticker becomes yours. You will add your car details in your dashboard.', hello: 'this sticker is for you.', icon: Car },
  bag: { label: 'Luggage tag', title: 'Configure your luggage tag', sub: 'Enter your e-mail, confirm the code we send you, and this tag becomes yours. You will add your bag details in your dashboard.', hello: 'this tag is for you.', icon: Briefcase },
  wifi: { label: 'Wi-Fi page', title: 'Configure your Wi-Fi page', sub: 'Enter your e-mail, confirm the code we send you, and this link becomes your Wi-Fi page. You will add your network details in your dashboard.', hello: 'this Wi-Fi page is for you.', icon: Wifi },
  loyalty: { label: 'Loyalty card', title: 'Set up your loyalty card', sub: 'Enter your e-mail, confirm the code we send you, and this link becomes your loyalty card. You will land in your dashboard.', hello: 'this loyalty card is for you.', icon: Stamp },
};
const STATE_TEXT = {
  active: ['This link is already in use', 'It has been connected to an e-mail. You can open it from the link you were given.'],
  paused: ['This link is paused', 'Its owner has paused it for now.'],
  expired: ['This link has expired', 'Its plan has ended. Please contact its owner or our support.'],
  details_pending: ['This link is being set up', 'Its new owner is adding the details. Please check back soon.'],
};

/** The page opened by the first scan / tap of an unclaimed link: add the details, confirm an e-mail with a code, and the link is yours. */
export default function ClaimLink() {
  const { code } = useParams();
  const navigate = useNavigate();
  const { setUser } = useAuth();
  const [info, setInfo] = useState(null);
  const [missing, setMissing] = useState(false);
  const [step, setStep] = useState(0); // 0 details + e-mail, 1 the e-mailed code
  const [f, setF] = useState({ email: '', first_name: '', last_name: '', job_title: '', company: '', phone: '', url: '', code: '' });
  const [err, setErr] = useState({});
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => { setF((x) => ({ ...x, [k]: e.target.value })); setErr((x) => ({ ...x, [k]: undefined })); };
  useEffect(() => { api.get(`/public/links/${code}`).then(({ data }) => { setInfo(data.data); if (data.data.preset_url) setF((x) => ({ ...x, url: data.data.preset_url })); }).catch(() => setMissing(true)); }, [code]);

  const fail = (e) => { setErr(e.errors || {}); toast.error(e.errors ? Object.values(e.errors)[0] : e.message); };
  const details = () => (info.kind === 'vcard' ? {} : { url: f.url }); // a card needs only the e-mail and the code: the profile is completed in the dashboard
  const send = async () => {
    const bad = {};
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(f.email)) bad.email = 'Enter a valid e-mail address';
    if (info.kind !== 'vcard' && !f.url.trim()) bad.url = info.kind === 'review' ? 'Paste the Google review link' : 'Enter the web address';
    if (Object.keys(bad).length) { setErr(bad); toast.error(Object.values(bad)[0]); return; }
    setBusy(true);
    try { await api.post(`/public/links/${code}/claim/start`, { email: f.email }); setStep(1); setF((p) => ({ ...p, code: '' })); toast.success('We e-mailed you a code'); } catch (e) { fail(e); } finally { setBusy(false); }
  };
  const verify = async () => {
    setBusy(true);
    try {
      const { data } = await api.post(`/public/links/${code}/claim/verify`, { email: f.email, code: f.code, details: details() });
      setUser(data.user); toast.success(data.message);
      // a new card opens straight in its editor; other links go to the dashboard
      navigate(data.data?.kind === 'vcard' && data.data?.vcard_id ? `/user/profiles/${data.data.vcard_id}/edit` : homeFor(data.user), { replace: true });
    } catch (e) { fail(e); if (e.errors && !e.errors.code) setStep(0); } finally { setBusy(false); }
  };

  if (missing) return <Shell title="Link not found" subtitle="This link does not exist. Check the address and try again."><Link to="/" className="text-sm font-medium text-primary hover:underline">Go to the home page</Link></Shell>;
  if (!info) return <Shell title="One moment..." subtitle=" "><div className="h-24" /></Shell>;
  if (info.state !== 'unclaimed') {
    const [t, d] = STATE_TEXT[info.state] || ['This link is not available', 'Please try again later.'];
    return <Shell title={t} subtitle={d}><Link to="/login" className="text-sm font-medium text-primary hover:underline">Sign in to manage your links</Link></Shell>;
  }
  const P = info.kind === 'vcard' ? PURPOSE[info.purpose] || PURPOSE.card : null;
  const Icon = P ? P.icon : ICON[info.kind] || Link2;
  const [title, sub] = P ? [P.title, P.sub] : ABOUT[info.kind] || ABOUT.redirect;
  const planName = String(info.plan || '').replace(/\s+plan$/i, ''); // plans are often already called "... Plan"
  return (
    <Shell title={step ? 'Check your e-mail' : title} subtitle={step ? `We sent a 6-digit code to ${f.email}. Enter it to finish.` : sub}
      footer={<>Already have links? <Link to="/login" className="font-medium text-primary hover:underline">Sign in</Link></>}>
      {step === 0 ? (
        <form onSubmit={(e) => { e.preventDefault(); send(); }} noValidate className="space-y-4">
          <div className="flex items-center gap-3 rounded-2xl bg-primary-soft px-4 py-3 text-sm"><Icon className="size-5 text-primary" /><span><b>{P ? P.label : info.kind_label}</b>{planName ? <span className="text-muted-foreground"> · {planName} plan</span> : null}</span></div>
          {info.kind === 'vcard' ? (
            info.holder ? <p className="text-sm">Hello <b>{info.holder}</b>, {P.hello}</p> : null
          ) : (
            <Field label={info.kind === 'review' ? 'Google review link' : 'Where should this link open?'} required error={err.url} hint={info.kind === 'review' ? 'Open your business on Google and copy its "Get more reviews" link.' : 'You can change it later.'}>
              <Input value={f.url} onChange={set('url')} placeholder="https://" autoFocus inputMode="url" />
            </Field>
          )}
          <Field label="Your e-mail" required error={err.email} hint="This link will belong to this e-mail. We send a code to confirm it."><Input type="email" value={f.email} onChange={set('email')} placeholder="you@example.com" autoComplete="email" autoFocus={info.kind === 'vcard'} /></Field>
          <Button type="submit" size="lg" className="w-full" loading={busy}>Send me a code <ArrowRight /></Button>
        </form>
      ) : (
        <form onSubmit={(e) => { e.preventDefault(); verify(); }} noValidate className="space-y-4">
          <Field label="6-digit code" error={err.code}><Input value={f.code} onChange={set('code')} inputMode="numeric" autoComplete="one-time-code" maxLength={6} autoFocus className="text-center text-2xl tracking-[0.4em]" icon={MailCheck} /></Field>
          <Button type="submit" size="lg" className="w-full" loading={busy} disabled={f.code.length < 6}>Confirm and connect <ArrowRight /></Button>
          <div className="flex justify-between text-sm">
            <button type="button" onClick={() => setStep(0)} className="inline-flex cursor-pointer items-center gap-1 text-muted-foreground hover:text-foreground"><ArrowLeft className="size-4" />Back</button>
            <button type="button" onClick={send} className="cursor-pointer font-medium text-primary hover:underline">Send a new code</button>
          </div>
        </form>
      )}
    </Shell>
  );
}
