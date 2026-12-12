import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { motion, AnimatePresence } from 'motion/react';
import { ArrowRight, Eye, EyeOff, Lock, Mail, User, CheckCircle2, ShieldCheck, Nfc, QrCode, Share2, Phone, Sparkles, KeyRound, MailCheck, Smartphone } from 'lucide-react';
import api from '@/lib/api';
import { check } from '@/lib/validate';
import { useAuth, homeFor } from '@/lib/auth';
import Logo from '@/components/Logo';
import { recaptchaToken, googleEnabled, renderGoogleButton, facebookEnabled, facebookLogin } from '@/lib/thirdparty';
import { Button, Input, Field, Checkbox, Ripples, Aurora } from '@/components/ui';

/* ------------------------------------------------------------- showcase */
const CARDS = [
  { name: 'Sarah Malik', role: 'Interior Designer', grad: 'from-fuchsia-500 to-violet-600', initials: 'SM' },
  { name: 'Zayn Ahmed', role: 'Software Engineer', grad: 'from-emerald-500 to-teal-600', initials: 'ZA' },
  { name: 'Dr. Maya Sheikh', role: 'Dentist', grad: 'from-sky-500 to-indigo-600', initials: 'MS' },
];
function MiniCard({ c, className, delay }) {
  return (
    <motion.div initial={{ opacity: 0, y: 40, rotate: 0 }} animate={{ opacity: 1, y: 0 }} transition={{ delay, duration: 0.9, ease: [0.16, 1, 0.3, 1] }} className={className}>
      <div className="animate-float w-60 rounded-3xl border border-white/15 bg-white/10 p-4 shadow-2xl backdrop-blur-xl" style={{ animationDelay: `${delay * 2}s` }}>
        <div className={`h-16 rounded-2xl bg-linear-to-br ${c.grad}`} />
        <div className="-mt-7 ml-3 grid size-14 place-items-center rounded-2xl border-4 border-zinc-900/40 bg-white font-display text-lg font-bold text-zinc-900">{c.initials}</div>
        <p className="mt-2 font-display font-semibold text-white">{c.name}</p>
        <p className="text-xs text-white/60">{c.role}</p>
        <div className="mt-3 grid grid-cols-3 gap-2">
          {[Phone, Mail, Share2].map((I, i) => <span key={i} className="grid h-9 place-items-center rounded-xl bg-white/10 text-white/80"><I className="size-4" /></span>)}
        </div>
      </div>
    </motion.div>
  );
}

function Showcase() {
  return (
    <div className="relative hidden overflow-hidden bg-zinc-950 lg:flex lg:flex-col">
      <Aurora />
      <div className="bg-grid mask-radial absolute inset-0 opacity-40" />
      <div className="relative flex flex-1 items-center justify-center">
        <div className="relative size-[460px] scale-[.8] xl:scale-100">
          <div className="absolute top-1/2 left-1/2 size-40 -translate-x-1/2 -translate-y-1/2"><Ripples color="bg-violet-400/20" /></div>
          <div className="absolute top-1/2 left-1/2 grid size-20 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full bg-linear-to-br from-violet-500 to-fuchsia-500 shadow-[0_0_60px_-5px] shadow-violet-500"><Nfc className="size-9 text-white" /></div>
          <MiniCard c={CARDS[0]} delay={0.2} className="absolute top-0 left-0 -rotate-6" />
          <MiniCard c={CARDS[1]} delay={0.35} className="absolute top-16 right-0 rotate-6" />
          <MiniCard c={CARDS[2]} delay={0.5} className="absolute bottom-0 left-16 rotate-2" />
        </div>
      </div>
      <div className="relative space-y-4 p-10">
        <div className="flex flex-wrap gap-2">
          {[[Nfc, 'NFC tap'], [QrCode, 'QR code'], [Share2, 'Share link'], [ShieldCheck, 'Secure']].map(([I, t]) => (
            <span key={t} className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-white/5 px-3 py-1 text-xs text-white/70"><I className="size-3.5" />{t}</span>
          ))}
        </div>
        <p className="max-w-md font-display text-2xl leading-snug font-semibold text-white">&ldquo;Your whole professional identity, one tap away.&rdquo;</p>
      </div>
    </div>
  );
}

export function Shell({ title, subtitle, children, footer }) {
  useEffect(() => { document.title = title; }, [title]);
  const { settings } = useAuth();
  const theme = settings?.auth_theme || 'split';
  if (theme === 'centered' || theme === 'minimal') {
    // one centred column: "centered" sits in a card on a soft colour wash, "minimal" is plain
    return (
      <div className={`flex min-h-screen flex-col items-center px-5 py-10 ${theme === 'centered' ? 'bg-linear-to-br from-primary-soft via-background to-primary-soft' : 'bg-background'}`}>
        <Link to="/" className="mb-8"><Logo /></Link>
        <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.5 }} className={`w-full max-w-md ${theme === 'centered' ? 'rounded-3xl border border-border bg-card p-8 shadow-lift' : 'p-2'}`}>
          <h1 className="font-display text-3xl font-bold tracking-tight">{title}</h1>
          <p className="mt-2 text-sm text-muted-foreground">{subtitle}</p>
          <div className="mt-8">{children}</div>
          {footer && <div className="mt-8 text-center text-sm text-muted-foreground">{footer}</div>}
        </motion.div>
        <p className="mt-8 text-xs text-muted-foreground">© {new Date().getFullYear()} {settings?.app_name || 'NFC Profile'} · <Link to="/privacy-policy" className="hover:text-foreground">Privacy</Link> · <Link to="/terms-conditions" className="hover:text-foreground">Terms</Link></p>
      </div>
    );
  }
  return (
    <div className="grid min-h-screen lg:grid-cols-[1fr_1.05fr]">
      <div className="relative flex flex-col px-6 py-8 sm:px-12 lg:px-16">
        <Link to="/" className="w-fit"><Logo /></Link>
        <div className="flex flex-1 items-center">
          <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.6, ease: [0.16, 1, 0.3, 1] }} className="mx-auto w-full max-w-sm py-10">
            <h1 className="font-display text-3xl font-bold tracking-tight">{title}</h1>
            <p className="mt-2 text-sm text-muted-foreground">{subtitle}</p>
            <div className="mt-8">{children}</div>
            {footer && <div className="mt-8 text-center text-sm text-muted-foreground">{footer}</div>}
          </motion.div>
        </div>
        <p className="text-xs text-muted-foreground">© {new Date().getFullYear()} NFC Profile · <Link to="/privacy-policy" className="hover:text-foreground">Privacy</Link> · <Link to="/terms-conditions" className="hover:text-foreground">Terms</Link></p>
      </div>
      <Showcase />
    </div>
  );
}

function PasswordInput({ value, onChange, id, placeholder = '••••••••', invalid, autoComplete = 'current-password' }) {
  const [show, setShow] = useState(false);
  return (
    <Input id={id} icon={Lock} type={show ? 'text' : 'password'} value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} aria-invalid={invalid || undefined} autoComplete={autoComplete}
      suffix={<button type="button" onClick={() => setShow(!show)} className="grid size-8 cursor-pointer place-items-center rounded-lg text-muted-foreground hover:bg-muted" aria-label="Show password">{show ? <EyeOff className="size-4" /> : <Eye className="size-4" />}</button>} />
  );
}

const Alert = ({ tone = 'danger', children }) => (
  <AnimatePresence>
    {children && (
      <motion.div initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: 0 }} className="overflow-hidden">
        <div className={`mb-5 rounded-xl px-4 py-3 text-sm ${tone === 'danger' ? 'bg-danger-soft text-danger' : 'bg-success-soft text-success'}`}>{children}</div>
      </motion.div>
    )}
  </AnimatePresence>
);

function GoogleSignIn({ text, referral, kind, onError }) {
  const { settings, setUser } = useAuth();
  const navigate = useNavigate();
  const ref = useRef(null);
  const [challenge, setChallenge] = useState(null);
  useEffect(() => {
    if (!googleEnabled(settings)) return;
    renderGoogleButton(ref.current, settings, async (credential) => {
      try {
        const { data } = await api.post('/auth/google', { credential, referral, ...(kind === 'loyalty' ? { signup_kind: 'loyalty' } : {}) });
        if (data.setup_required) return setChallenge({ setup: data.setup_token });
        if (data.two_factor) return setChallenge({ id: data.challenge, method: data.method, hint: data.email_hint, minutes: data.code_minutes });
        setUser(data.user); navigate(afterLogin(data.user));
      } catch (ex) { onError?.(ex.message); }
    }, text).catch(() => {});
  }, [settings.google_client_id]); // eslint-disable-line
  const fb = facebookEnabled(settings);
  const [fbBusy, setFbBusy] = useState(false);
  const withFacebook = async () => {
    setFbBusy(true);
    try {
      const access_token = await facebookLogin(settings);
      const { data } = await api.post('/auth/facebook', { access_token, referral, ...(kind === 'loyalty' ? { signup_kind: 'loyalty' } : {}) });
      if (data.setup_required) return setChallenge({ setup: data.setup_token });
      if (data.two_factor) return setChallenge({ id: data.challenge, method: data.method, hint: data.email_hint, minutes: data.code_minutes });
      setUser(data.user); navigate(afterLogin(data.user));
    } catch (ex) { onError?.(ex.message); } finally { setFbBusy(false); }
    return undefined;
  };
  if (!googleEnabled(settings) && !fb) return null;
  if (challenge?.setup) return <SetupAuthenticator token={challenge.setup} onBack={() => setChallenge(null)} />;
  if (challenge) return <TwoFactorStep challenge={challenge.id} method={challenge.method} hint={challenge.hint} minutes={challenge.minutes} onBack={() => setChallenge(null)} />;
  return (
    <div className="mt-6">
      <div className="relative mb-6 text-center text-xs text-muted-foreground"><span className="absolute inset-x-0 top-1/2 h-px bg-border" /><span className="relative bg-background px-3">or continue with</span></div>
      {googleEnabled(settings) && <div ref={ref} className="flex min-h-11 justify-center" />}
      {fb && <Button type="button" variant="outline" className="mt-3 w-full" onClick={withFacebook} loading={fbBusy}><span className="grid size-5 place-items-center rounded-full bg-[#1877f2] text-xs font-bold text-white">f</span>Continue with Facebook</Button>}
    </div>
  );
}

/** First sign-in of staff and company admins: connect an authenticator app, save the recovery codes, then continue */
function SetupAuthenticator({ token, onBack }) {
  const { setUser } = useAuth();
  const navigate = useNavigate();
  const [info, setInfo] = useState(null);
  const [code, setCode] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(null); // { user, codes }
  const [saved, setSaved] = useState(false);
  useEffect(() => { api.post('/auth/2fa/setup-login', { setup_token: token }).then(({ data }) => setInfo(data)).catch((ex) => setErr(ex.message)); }, [token]);
  const submit = async (e) => {
    e.preventDefault(); setBusy(true); setErr('');
    try { const { data } = await api.post('/auth/2fa/enable-login', { setup_token: token, code }); setDone({ user: data.user, codes: data.recovery_codes }); } catch (ex) { setErr(ex.errors?.code || ex.message); } finally { setBusy(false); }
  };
  if (done) {
    const text = done.codes.join('\n');
    return (
      <motion.div initial={{ opacity: 0, x: 20 }} animate={{ opacity: 1, x: 0 }}>
        <div className="mb-5 flex items-start gap-3 rounded-2xl bg-success-soft p-4 text-sm text-success"><CheckCircle2 className="mt-0.5 size-5 shrink-0" />Authenticator connected. Save these recovery codes now. Each one signs you in once if you lose your phone, and they are shown only this once.</div>
        <div className="grid grid-cols-2 gap-2 rounded-2xl border border-border bg-muted/40 p-4 font-mono text-sm">{done.codes.map((c) => <span key={c}>{c}</span>)}</div>
        <div className="mt-3 flex gap-2">
          <Button type="button" variant="outline" size="sm" onClick={() => navigator.clipboard?.writeText(text)}>Copy</Button>
          <Button type="button" variant="outline" size="sm" onClick={() => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type: 'text/plain' })); a.download = 'recovery-codes.txt'; a.click(); }}>Download</Button>
        </div>
        <label className="mt-5 flex cursor-pointer items-start gap-2 text-sm"><input type="checkbox" checked={saved} onChange={(e) => setSaved(e.target.checked)} className="mt-1" />I have saved my recovery codes somewhere safe</label>
        <Button size="lg" className="mt-5 w-full" disabled={!saved} onClick={() => { setUser(done.user); navigate(afterLogin(done.user)); }}>Continue <ArrowRight /></Button>
      </motion.div>
    );
  }
  return (
    <motion.div initial={{ opacity: 0, x: 20 }} animate={{ opacity: 1, x: 0 }}>
      <div className="mb-5 flex items-start gap-3 rounded-2xl bg-primary-soft p-4 text-sm text-primary"><ShieldCheck className="mt-0.5 size-5 shrink-0" />Your role needs an extra layer of protection. Scan this with an authenticator app (Google Authenticator, Microsoft Authenticator, Authy), then type the 6-digit code it shows.</div>
      <Alert>{err}</Alert>
      {info && (
        <form onSubmit={submit} noValidate className="space-y-5">
          <div className="flex flex-col items-center gap-2"><img src={info.qr} alt="QR code to add this account to your authenticator app" className="size-48 rounded-xl border border-border bg-white p-2" /><p className="text-xs text-muted-foreground">Cannot scan? Enter this key: <span className="font-mono text-foreground">{info.secret}</span></p></div>
          <Field label="Code from the app" htmlFor="setup-code"><Input id="setup-code" value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))} inputMode="numeric" autoComplete="one-time-code" placeholder="123456" className="text-center font-mono text-lg tracking-[0.5em]" autoFocus /></Field>
          <Button type="submit" size="lg" className="w-full" loading={busy} disabled={code.length !== 6}>Turn on and continue <ArrowRight /></Button>
        </form>
      )}
      <div className="mt-5 text-right text-sm"><button type="button" onClick={onBack} className="cursor-pointer text-muted-foreground hover:text-foreground">Back</button></div>
    </motion.div>
  );
}

function TwoFactorStep({ challenge: firstChallenge, method: firstMethod = 'totp', hint, minutes = 5, onBack }) {
  const { setUser } = useAuth();
  const [step, setStep] = useState({ challenge: firstChallenge, method: firstMethod }); // the e-mailed code can be followed by the authenticator code
  const [setupToken, setSetupToken] = useState(null);
  const { challenge, method } = step;
  const navigate = useNavigate();
  const [code, setCode] = useState('');
  const [recovery, setRecovery] = useState(false);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(0);
  const [passed, setPassed] = useState(false); // the e-mailed code was accepted, now the authenticator step
  const email = method === 'email';
  const resend = async () => { try { await api.post('/auth/two-factor/resend', { challenge }); setSent(Date.now()); setErr(''); setCode(''); } catch (ex) { setErr(ex.message); } };
  const submit = async (e) => {
    e.preventDefault(); setBusy(true); setErr('');
    try {
      const { data } = await api.post('/auth/two-factor', { challenge, code });
      if (data.setup_required) { setSetupToken(data.setup_token); setBusy(false); return; }
      if (data.two_factor) { setStep({ challenge: data.challenge, method: data.method }); setCode(''); setRecovery(false); setPassed(true); setBusy(false); return; }
      setUser(data.user); navigate(afterLogin(data.user));
    } catch (ex) { setErr(ex.errors?.code || ex.message); setBusy(false); }
  };
  if (setupToken) return <SetupAuthenticator token={setupToken} onBack={onBack} />;
  return (
    <motion.div key={method} initial={{ opacity: 0, x: 20 }} animate={{ opacity: 1, x: 0 }}>
      {passed && !email && <div className="mb-4 flex items-center gap-3 rounded-2xl bg-success-soft p-4 text-sm font-medium text-success"><CheckCircle2 className="size-5 shrink-0" />E-mail code accepted. One more step.</div>}
      {email ? (
        <div className="mb-6 flex items-center gap-3 rounded-2xl bg-primary-soft p-4 text-sm text-primary"><Mail className="size-5 shrink-0" />{`We e-mailed a 6-digit sign-in code to ${hint || 'your address'}. It expires in ${minutes} minute${minutes === 1 ? '' : 's'}.`}</div>
      ) : (
        <div className="mb-6 text-center">
          <div className="mx-auto mb-3 grid size-14 place-items-center rounded-2xl bg-primary-soft text-primary">{recovery ? <KeyRound className="size-7" /> : <Smartphone className="size-7" />}</div>
          <h2 className="text-lg font-semibold">{recovery ? 'Use a recovery code' : 'Open your authenticator app'}</h2>
          <p className="mt-1 text-sm text-muted-foreground">{recovery ? 'Enter one of your saved recovery codes.' : 'Type the 6-digit code it shows for this account. It changes every 30 seconds.'}</p>
        </div>
      )}
      <Alert>{err}</Alert>
      <form onSubmit={submit} noValidate className="space-y-5">
        <Field label={email ? 'Code from your e-mail' : recovery ? 'Recovery code' : 'Authentication code'} htmlFor="otp">
          {recovery
            ? <Input id="otp" icon={KeyRound} value={code} onChange={(e) => setCode(e.target.value.trim())} placeholder="xxxxx-xxxxx" autoComplete="off" autoFocus />
            : <Input id="otp" value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))} inputMode="numeric" autoComplete="one-time-code" placeholder="123456" className="text-center font-mono text-lg tracking-[0.5em]" autoFocus />}
        </Field>
        <Button type="submit" size="lg" className="w-full" loading={busy} disabled={recovery ? code.length < 8 : code.length !== 6}>Verify <ArrowRight /></Button>
      </form>
      <div className="mt-5 flex justify-between text-sm">
        {email
          ? <button type="button" onClick={resend} disabled={Date.now() - sent < 30000} className="cursor-pointer font-medium text-primary hover:underline disabled:cursor-default disabled:opacity-50">{sent ? 'Code sent again' : 'Send a new code'}</button>
          : <button type="button" onClick={() => { setRecovery(!recovery); setCode(''); setErr(''); }} className="cursor-pointer font-medium text-primary hover:underline">{recovery ? 'Use authenticator code' : 'Use a recovery code'}</button>}
        <button type="button" onClick={onBack} className="cursor-pointer text-muted-foreground hover:text-foreground">Back</button>
      </div>
    </motion.div>
  );
}

const safeRedirect = () => { const r = new URLSearchParams(window.location.search).get('redirect') || ''; return /^\/(?!\/)[\w\-/?=&.%]*$/.test(r) ? r : null; };
const afterLogin = (u) => (u.role === 'user' && safeRedirect()) || homeFor(u);

export function Login() {
  const { user, loading, setUser, settings } = useAuth();
  const navigate = useNavigate();
  const [f, setF] = useState({ email: '', password: '' });
  const [err, setErr] = useState({ message: '', errors: {} });
  const [busy, setBusy] = useState(false);
  const [challenge, setChallenge] = useState(null);
  const [unverified, setUnverified] = useState(false);
  const [setup, setSetup] = useState(null);
  const [pwFallback, setPwFallback] = useState(false); // only when the server cannot e-mail codes (mail not set up yet)
  const [usePw, setUsePw] = useState(true); // the person chose to sign in with a password instead of an e-mailed code
  const canCode = settings.email_login !== false && !pwFallback;
  const emailMode = canCode && !usePw; // default: e-mail, then the code we send; both ways stay available
  useEffect(() => { if (!loading && user) navigate(afterLogin(user), { replace: true }); }, [user, loading]); // eslint-disable-line
  const submit = async (e) => {
    e.preventDefault(); setUnverified(false);
    const bad = check(f, emailMode ? { email: 'required|email' } : { email: 'required|email', password: 'required' });
    if (Object.keys(bad).length) { setErr({ message: '', errors: bad }); return; }
    setBusy(true);
    try {
      const { data } = await api.post(emailMode ? '/auth/login-code' : '/auth/login', emailMode ? { email: f.email } : f);
      if (data.setup_required) { setSetup(data.setup_token); setBusy(false); return; }
      if (data.two_factor) { setChallenge({ id: data.challenge, method: data.method, hint: data.email_hint, minutes: data.code_minutes }); setBusy(false); return; }
      setUser(data.user); navigate(afterLogin(data.user));
    } catch (ex) {
      if (emailMode && ex.response?.status === 503) { setPwFallback(true); setErr({ message: 'E-mail sign-in is not available right now. Please sign in with your password.', errors: {} }); setBusy(false); return; }
      setErr({ message: ex.message, errors: ex.errors }); setUnverified(/verif/i.test(ex.message)); setBusy(false);
    }
  };
  const resend = async () => { try { const { data } = await api.post('/auth/resend-verification', { email: f.email }); setErr({ message: '', errors: {} }); setUnverified(false); setOk(data.message); } catch (ex) { setErr({ message: ex.message, errors: ex.errors || {} }); } };
  const [ok, setOk] = useState('');
  if (setup) return <Shell title="Secure your account" subtitle="One-time setup for administrator accounts."><SetupAuthenticator token={setup} onBack={() => setSetup(null)} /></Shell>;
  if (challenge) return <Shell title={emailMode && challenge.method === 'email' ? 'Check your e-mail' : 'Two-step verification'} subtitle={emailMode && challenge.method === 'email' ? 'Enter the code we just sent to sign in. No password needed.' : 'One more step to keep your account safe.'}><TwoFactorStep challenge={challenge.id} method={challenge.method} hint={challenge.hint} minutes={challenge.minutes} onBack={() => setChallenge(null)} /></Shell>;
  return (
    <Shell title="Welcome back" subtitle={emailMode ? 'Enter your e-mail and we will send you a sign-in code.' : 'Sign in to manage your digital business cards.'}
      footer={<>{settings.register_enable !== '0' && <>Don&apos;t have an account? <Link to="/register" className="inline-flex min-h-8 items-center font-medium text-primary hover:underline">Create one free</Link></>}{emailMode && <span className="mt-2 block text-xs text-muted-foreground">No password to remember: we e-mail you a one-time code each time you sign in. Added by your team? Just use the e-mail they registered.</span>}</>}>
      <Alert tone="success">{ok}</Alert>
      <Alert>{err.message !== 'Validation failed' && err.message && <>{err.message}{unverified && f.email && <button type="button" onClick={resend} className="ml-1 cursor-pointer font-semibold underline">Resend link</button>}</>}</Alert>
      <form onSubmit={submit} noValidate className="space-y-5">
        {canCode && (
          <div role="tablist" aria-label="Sign-in method" className="grid grid-cols-2 gap-1 rounded-xl bg-muted p-1 text-sm font-medium">
            {[[true, 'Password', KeyRound], [false, 'E-mail code', Mail]].map(([pw, label, Ico]) => (
              <button key={label} type="button" role="tab" aria-selected={usePw === pw} onClick={() => { setUsePw(pw); setErr({ message: '', errors: {} }); }}
                className={`inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-lg px-3 py-2 transition-colors ${usePw === pw ? 'bg-background text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'}`}><Ico className="size-4" />{label}</button>
            ))}
          </div>
        )}
        <Field label="E-mail" htmlFor="email" error={err.errors.email}>
          <Input id="email" icon={Mail} type="email" autoComplete="username" autoFocus placeholder="you@company.com" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} aria-invalid={!!err.errors.email || undefined} />
        </Field>
        {!emailMode && <Field label={<span className="flex w-full justify-between">Password <Link to="/forgot-password" className="text-xs font-medium text-primary hover:underline">Forgot password?</Link></span>} htmlFor="pw" error={err.errors.password}>
          <PasswordInput id="pw" value={f.password} onChange={(v) => setF({ ...f, password: v })} invalid={!!err.errors.password} />
        </Field>}
        <Button type="submit" size="lg" className="w-full" loading={busy}>{emailMode ? 'Send me a code' : 'Sign in'} <ArrowRight /></Button>
      </form>
      <GoogleSignIn onError={(m) => setErr({ message: m, errors: {} })} />
    </Shell>
  );
}

export function Register({ kind }) {
  const loyalty = kind === 'loyalty';
  const [params] = useSearchParams();
  const { setUser, settings } = useAuth();
  const navigate = useNavigate();
  const [f, setF] = useState({ first_name: '', last_name: '', email: '', contact: '', password: '', password_confirmation: '', terms: false, referral: params.get('ref') || '' });
  const [done, setDone] = useState('');
  const [err, setErr] = useState({ message: '', errors: {} });
  const [busy, setBusy] = useState(false);
  const set = (k, v) => { setF((x) => ({ ...x, [k]: v })); setErr((e) => ({ ...e, errors: { ...e.errors, [k]: undefined } })); };
  const submit = async (e) => {
    e.preventDefault();
    const bad = check(f, { first_name: 'required|max:100', last_name: 'required|max:100', email: 'required|email|max:191', contact: settings.mobile_validation === '1' ? 'required|phone' : 'phone', password: 'required|min:8|max:100', password_confirmation: 'required|same:password' }, { contact: 'Phone number' });
    if (!f.terms) bad.terms = 'You must accept the Terms and Privacy Policy to create an account';
    if (Object.keys(bad).length) { setErr({ message: '', errors: bad }); return; }
    setBusy(true);
    try {
      const { data } = await api.post('/auth/register', { ...f, ...(loyalty ? { signup_kind: 'loyalty' } : {}), recaptcha_token: await recaptchaToken(settings, 'register') });
      if (data.verify) { setDone(data.message); setBusy(false); return; }
      setUser(data.user); navigate(loyalty ? '/user/plans?kind=loyalty' : '/user/dashboard');
    } catch (ex) { setErr({ message: ex.message, errors: ex.errors }); setBusy(false); }
  };
  if (settings.register_enable === '0') return <Shell title="Registration closed" subtitle="New sign-ups are currently disabled."><Link to="/login" className="text-primary">Back to sign in</Link></Shell>;
  if (done) return (
    <Shell title="Check your inbox" subtitle={f.email}>
      <motion.div initial={{ scale: 0.9, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} className="rounded-3xl border border-border p-6 text-center">
        <span className="mx-auto grid size-14 place-items-center rounded-2xl bg-success-soft text-success"><MailCheck className="size-7" /></span>
        <p className="mt-4 text-sm text-muted-foreground">{done}</p>
        <Link to="/login" className="mt-5 inline-flex text-sm font-medium text-primary hover:underline">Go to sign in</Link>
      </motion.div>
    </Shell>
  );
  const strength = [/.{8,}/, /[A-Z]/, /[0-9]/, /[^A-Za-z0-9]/].filter((r) => r.test(f.password)).length;
  return (
    <Shell title={loyalty ? 'Start your loyalty programme' : 'Create your account'} subtitle={loyalty ? 'Create your account, then choose a loyalty plan to start giving stamps.' : 'Your first digital card is ready in under a minute.'} footer={<>Already have an account? <Link to="/login" className="inline-flex min-h-8 items-center font-medium text-primary hover:underline">Sign in</Link></>}>
      <Alert>{err.message !== 'Validation failed' && err.message}</Alert>
      <form onSubmit={submit} noValidate className="space-y-4">
        <div className="grid grid-cols-2 gap-3">
          <Field label="First name" htmlFor="fn" error={err.errors.first_name}><Input id="fn" icon={User} value={f.first_name} onChange={(e) => set('first_name', e.target.value)} aria-invalid={!!err.errors.first_name || undefined} /></Field>
          <Field label="Last name" htmlFor="ln" error={err.errors.last_name}><Input id="ln" value={f.last_name} onChange={(e) => set('last_name', e.target.value)} aria-invalid={!!err.errors.last_name || undefined} /></Field>
        </div>
        <Field label="E-mail" htmlFor="em" error={err.errors.email}><Input id="em" icon={Mail} type="email" value={f.email} onChange={(e) => set('email', e.target.value)} placeholder="you@company.com" aria-invalid={!!err.errors.email || undefined} /></Field>
        <Field label={settings.mobile_validation === '1' ? 'Phone number' : 'Phone (optional)'} required={settings.mobile_validation === '1'} htmlFor="ph" error={err.errors.contact}><Input id="ph" icon={Phone} type="tel" value={f.contact} onChange={(e) => set('contact', e.target.value)} placeholder="+44 7700 900123" autoComplete="tel" /></Field>
        <Field label="Password" htmlFor="p1" error={err.errors.password}>
          <PasswordInput id="p1" value={f.password} onChange={(v) => set('password', v)} invalid={!!err.errors.password} autoComplete="new-password" />
          <div className="mt-2 flex gap-1">{[0, 1, 2, 3].map((i) => <motion.span key={i} animate={{ backgroundColor: i < strength ? ['#ef4444', '#f59e0b', '#84cc16', '#22c55e'][strength - 1] : 'var(--muted)' }} className="h-1 flex-1 rounded-full" />)}</div>
        </Field>
        <Field label="Confirm password" htmlFor="p2" error={err.errors.password_confirmation}><PasswordInput id="p2" value={f.password_confirmation} onChange={(v) => set('password_confirmation', v)} invalid={!!err.errors.password_confirmation} autoComplete="new-password" /></Field>
        <div>
          <Checkbox id="terms" checked={f.terms} onChange={(v) => set('terms', v)} label={<span className="text-muted-foreground">I agree to the <a href="/terms-conditions" target="_blank" className="text-primary hover:underline">Terms</a> and <a href="/privacy-policy" target="_blank" className="text-primary hover:underline">Privacy Policy</a></span>} />
          {err.errors.terms && <p className="mt-1.5 text-xs text-danger">{err.errors.terms}</p>}
        </div>
        <Button type="submit" size="lg" className="w-full" loading={busy}><Sparkles />Create account</Button>
        {settings.recaptcha_enable === '1' && <p className="text-center text-[11px] text-muted-foreground">Protected by reCAPTCHA. Google&apos;s Privacy Policy and Terms apply.</p>}
      </form>
      <GoogleSignIn text="signup_with" referral={f.referral} kind={kind} onError={(m) => setErr({ message: m, errors: {} })} />
    </Shell>
  );
}

/** the join link of an organisation: ask to join, sign in once the organisation approves */
export function JoinOrganisation() {
  const { code } = useParams();
  const { settings } = useAuth();
  const [org, setOrg] = useState(null);
  const [f, setF] = useState({ first_name: '', last_name: '', email: '', password: '', password_confirmation: '' });
  const [done, setDone] = useState('');
  const [err, setErr] = useState({ message: '', errors: {} });
  const [busy, setBusy] = useState(false);
  useEffect(() => { api.get(`/auth/join/${code}`).then(({ data }) => setOrg(data.data)).catch(() => setOrg(false)); }, [code]);
  const set = (k, v) => { setF((x) => ({ ...x, [k]: v })); setErr((e) => ({ ...e, errors: { ...e.errors, [k]: undefined } })); };
  const submit = async (e) => {
    e.preventDefault();
    const bad = check(f, { first_name: 'required|max:100', last_name: 'max:100', email: 'required|email|max:191', password: 'required|min:8|max:100' });
    if (f.password !== f.password_confirmation) bad.password_confirmation = 'Passwords do not match';
    if (Object.keys(bad).length) { setErr({ message: '', errors: bad }); return; }
    setBusy(true);
    try { const { data } = await api.post(`/auth/join/${code}`, { ...f, recaptcha_token: await recaptchaToken(settings, 'register') }); setDone(data.message); } catch (ex) { setErr({ message: ex.message, errors: ex.errors }); } finally { setBusy(false); }
  };
  if (org === null) return <Shell title="Join" subtitle="One moment..."><span /></Shell>;
  if (org === false) return <Shell title="This link is not valid" subtitle="Ask your organisation for a new join link."><Link to="/login" className="text-primary">Go to sign in</Link></Shell>;
  if (done) return <Shell title="Request sent" subtitle={org.name}><div className="rounded-3xl border border-border p-6 text-center"><span className="mx-auto grid size-14 place-items-center rounded-2xl bg-success-soft text-success"><MailCheck className="size-7" /></span><p className="mt-4 text-sm text-muted-foreground">{done}</p><Link to="/login" className="mt-5 inline-flex text-sm font-medium text-primary hover:underline">Go to sign in</Link></div></Shell>;
  return (
    <Shell title={`Join ${org.name}`} subtitle="Create your account. The organisation approves you before you can sign in.">
      <Alert>{err.message !== 'Validation failed' && err.message}</Alert>
      <form onSubmit={submit} noValidate className="space-y-4">
        <div className="grid grid-cols-2 gap-3">
          <Field label="First name" htmlFor="jfn" error={err.errors.first_name}><Input id="jfn" icon={User} value={f.first_name} onChange={(e) => set('first_name', e.target.value)} /></Field>
          <Field label="Last name" htmlFor="jln" error={err.errors.last_name}><Input id="jln" value={f.last_name} onChange={(e) => set('last_name', e.target.value)} /></Field>
        </div>
        <Field label="E-mail" htmlFor="jem" error={err.errors.email}><Input id="jem" icon={Mail} type="email" value={f.email} onChange={(e) => set('email', e.target.value)} placeholder="you@company.com" /></Field>
        <Field label="Password" htmlFor="jp1" error={err.errors.password}><PasswordInput id="jp1" value={f.password} onChange={(v) => set('password', v)} invalid={!!err.errors.password} autoComplete="new-password" /></Field>
        <Field label="Confirm password" htmlFor="jp2" error={err.errors.password_confirmation}><PasswordInput id="jp2" value={f.password_confirmation} onChange={(v) => set('password_confirmation', v)} invalid={!!err.errors.password_confirmation} autoComplete="new-password" /></Field>
        <Button type="submit" size="lg" className="w-full" loading={busy}><Sparkles />Ask to join</Button>
      </form>
    </Shell>
  );
}

export function ForgotPassword() {
  const [email, setEmail] = useState('');
  const [msg, setMsg] = useState({});
  const [busy, setBusy] = useState(false);
  const submit = async (e) => {
    e.preventDefault();
    const bad = check({ email }, { email: 'required|email' });
    if (bad.email) { setMsg({ err: bad.email }); return; }
    setBusy(true);
    try { const { data } = await api.post('/auth/forgot-password', { email }); setMsg({ ok: data.message }); } catch (ex) { setMsg({ err: Object.values(ex.errors)[0] || ex.message }); } finally { setBusy(false); }
  };
  return (
    <Shell title="Forgot password?" subtitle="Enter your e-mail and we'll send you a secure reset link." footer={<Link to="/login" className="inline-flex min-h-8 items-center font-medium text-primary hover:underline">Back to sign in</Link>}>
      <Alert tone="success">{msg.ok && <span className="flex items-center gap-2"><CheckCircle2 className="size-4" />{msg.ok}</span>}</Alert>
      <Alert>{msg.err}</Alert>
      <form onSubmit={submit} noValidate className="space-y-5">
        <Field label="E-mail" htmlFor="fe"><Input id="fe" icon={Mail} type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@company.com" /></Field>
        <Button type="submit" size="lg" className="w-full" loading={busy}>Send reset link</Button>
      </form>
    </Shell>
  );
}

export function ResetPassword() {
  const [params] = useSearchParams();
  const [f, setF] = useState({ password: '', password_confirmation: '' });
  const [msg, setMsg] = useState({ errors: {} });
  const invite = params.get('invite') === '1'; // first-time link from an invitation e-mail
  const submit = async (e) => {
    e.preventDefault();
    const bad = check(f, { password: 'required|min:8|max:100', password_confirmation: 'required|same:password' });
    if (Object.keys(bad).length) { setMsg({ errors: bad }); return; }
    try { const { data } = await api.post('/auth/reset-password', { ...f, token: params.get('token'), email: params.get('email') }); setMsg({ ok: invite ? 'Your password is set. You can sign in now.' : data.message, errors: {}, done: true }); } catch (ex) { setMsg({ err: ex.message === 'Validation failed' ? '' : ex.message, errors: ex.errors }); }
  };
  return (
    <Shell title={invite ? 'Welcome! Create your password' : 'Set a new password'} subtitle={invite ? `Your account is ready${params.get('email') ? ` for ${params.get('email')}` : ''}. Choose a password to finish. You will sign in with your e-mail and this password.` : "Choose a strong password you don't use elsewhere."} footer={<Link to="/login" className="inline-flex min-h-8 items-center font-medium text-primary hover:underline">Back to sign in</Link>}>
      <Alert tone="success">{msg.ok}</Alert><Alert>{msg.err}</Alert>
      <form onSubmit={submit} noValidate className="space-y-5">
        <Field label="New password" htmlFor="n1" error={msg.errors.password}><PasswordInput id="n1" value={f.password} onChange={(v) => setF({ ...f, password: v })} autoComplete="new-password" /></Field>
        <Field label="Confirm password" htmlFor="n2" error={msg.errors.password_confirmation}><PasswordInput id="n2" value={f.password_confirmation} onChange={(v) => setF({ ...f, password_confirmation: v })} autoComplete="new-password" /></Field>
        {msg.done ? <Button as={Link} to="/login" size="lg" className="w-full">Go to sign in</Button> : <Button type="submit" size="lg" className="w-full">{invite ? 'Create password' : 'Save password'}</Button>}
      </form>
    </Shell>
  );
}

export function VerifyEmail() {
  const [params] = useSearchParams();
  const [state, setState] = useState({ busy: true });
  useEffect(() => {
    // a link without its token or e-mail cannot be verified: say so without calling the server
    if (!params.get('token') || !params.get('email')) { setState({ err: 'This verification link is incomplete. Open the link from your e-mail again.' }); return; }
    api.post('/auth/verify-email', { email: params.get('email'), token: params.get('token') })
      .then(({ data }) => setState({ ok: data.message }))
      .catch((ex) => setState({ err: ex.message === 'Validation failed' ? 'This verification link is incomplete.' : ex.message }));
  }, []); // eslint-disable-line
  return (
    <Shell title="E-mail verification" subtitle={params.get('email') || ''} footer={<Link to="/login" className="inline-flex min-h-8 items-center font-medium text-primary hover:underline">Go to sign in</Link>}>
      {state.busy ? <div className="skeleton h-24 rounded-3xl" /> : (
        <motion.div initial={{ scale: 0.9, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} className="rounded-3xl border border-border p-6 text-center">
          <span className={`mx-auto grid size-14 place-items-center rounded-2xl ${state.ok ? 'bg-success-soft text-success' : 'bg-danger-soft text-danger'}`}>{state.ok ? <CheckCircle2 className="size-7" /> : <MailCheck className="size-7" />}</span>
          <p className="mt-4 text-sm">{state.ok || state.err}</p>
        </motion.div>
      )}
    </Shell>
  );
}

export default Login;
