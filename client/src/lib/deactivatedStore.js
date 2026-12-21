/* state of the "Deactivated" view of the open admin page (no React here: the api client reads it too). A page can show several lists; the switch applies to all of them. */
let state = { on: false, urls: [] };
const subs = new Set();
const emit = (next) => { state = { ...state, ...next }; subs.forEach((f) => f()); };
export const subscribe = (f) => { subs.add(f); return () => subs.delete(f); };
export const deactivatedState = () => state;
export const registerList = (url) => { if (!state.urls.includes(url)) emit({ urls: [...state.urls, url] }); };
export const unregisterList = (url) => { if (!state.urls.includes(url)) return; const urls = state.urls.filter((u) => u !== url); emit({ urls, on: urls.length ? state.on : false }); };
export const setDeactivated = (on) => emit({ on });
