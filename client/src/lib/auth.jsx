import { createContext, useContext, useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import api from './api';
import { setDefaultCurrencyIcon } from './format';

const AuthCtx = createContext(null);

export function AuthProvider({ children }) {
  const [state, setState] = useState({ user: null, settings: {}, loading: true });
  const refresh = async () => {
    const [me, s] = await Promise.all([api.get('/auth/me'), api.get('/public/settings')]);
    setDefaultCurrencyIcon(s.data.data?.shop_currency_icon);
    setState({ user: me.data.user, settings: s.data.data, loading: false });
  };
  useEffect(() => { refresh().catch(() => setState((x) => ({ ...x, loading: false }))); }, []);
  const setUser = (user) => setState((x) => ({ ...x, user }));
  // another tab can sign in as someone else, start or leave an impersonation: when this tab's screen no longer matches the server's
  // session (checked when the tab is shown again, or after a 403), reload into the right place instead of failing with "not allowed"
  const shown = useRef(null); shown.current = state.user;
  useEffect(() => {
    let busy = false;
    const check = async () => {
      if (busy || !shown.current) return; busy = true;
      try {
        const me = (await api.get('/auth/me')).data.user; const was = shown.current;
        if (!me) window.location.href = '/login';
        else if (me.id !== was.id || !!me.impersonating !== !!was.impersonating) window.location.href = homeFor(me);
      } catch { /* offline: keep what is shown */ } finally { busy = false; }
    };
    // a tab left open for hours keeps running old code after a release: offer a reload when the site's build changed
    const mine = [...document.scripts].map((x) => x.src.match(/build\/index-[^/]+\.js/)?.[0]).find(Boolean);
    const version = async () => {
      if (!mine) return;
      try { const html = await (await fetch('/', { cache: 'no-store' })).text(); const now = html.match(/build\/index-[^"']+\.js/)?.[0]; if (now && now !== mine) toast('A new version of the site is available', { id: 'new-version', duration: Infinity, action: { label: 'Reload', onClick: () => window.location.reload() } }); } catch { /* offline */ }
    };
    const onShow = () => { if (!document.hidden) { check(); version(); } };
    document.addEventListener('visibilitychange', onShow); window.addEventListener('focus', onShow); window.addEventListener('auth:check', check);
    return () => { document.removeEventListener('visibilitychange', onShow); window.removeEventListener('focus', onShow); window.removeEventListener('auth:check', check); };
  }, []);
  // Settings > General > Panel colour: the super admin's brand colour for buttons, links and highlights
  useEffect(() => {
    const c = state.settings?.panel_color; const root = document.documentElement.style;
    if (/^#[0-9a-f]{6}$/i.test(c || '')) { root.setProperty('--primary', c); root.setProperty('--primary-soft', `color-mix(in oklab, ${c} 13%, var(--background))`); } else { root.removeProperty('--primary'); root.removeProperty('--primary-soft'); }
  }, [state.settings?.panel_color]);
  return <AuthCtx.Provider value={{ ...state, refresh, setUser }}>{children}</AuthCtx.Provider>;
}
export const useAuth = () => useContext(AuthCtx);
export const homeFor = (user) => (!user ? '/login' : user.role === 'user' ? '/user/dashboard' : '/admin/dashboard');
