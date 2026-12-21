import axios from 'axios';

import { deactivatedState } from './deactivatedStore';

const api = axios.create({ baseURL: '/api', withCredentials: true, headers: { 'X-Requested-With': 'XMLHttpRequest' } });

/* the "Deactivated" view: the open admin list asks for its deactivated rows, and the answer says what they are (so Reactivate knows the entity) */
api.interceptors.request.use((c) => {
  const d = deactivatedState();
  if (d.on && c.method === 'get' && d.urls.includes(c.url)) c.params = { ...(c.params || {}), deactivated: 1 };
  return c;
});
api.interceptors.response.use(
  (r) => r,
  (err) => {
    const status = err.response?.status;
    if (status === 401 && !String(err.config?.url).includes('/auth/')) window.location.href = '/login';
    if (status === 403 && /not allowed/i.test(err.response?.data?.message || '') && !String(err.config?.url).includes('/auth/')) window.dispatchEvent(new Event('auth:check')); // the session may have changed in another tab
    err.message = err.response?.data?.message || (status === 403 ? 'This request was blocked. If you typed special characters, remove them and try again.' : status === 429 ? 'Too many requests. Please wait a moment and try again.' : status >= 500 ? 'Something went wrong on the server. Please try again.' : err.message);
    err.errors = err.response?.data?.errors || {};
    return Promise.reject(err);
  },
);

/** Build FormData from a plain object (arrays/objects are JSON-encoded, File values appended as-is). */
export function toFormData(obj) {
  const fd = new FormData();
  for (const [k, v] of Object.entries(obj)) {
    if (v === undefined || v === null) continue;
    if (v instanceof File || v instanceof Blob) fd.append(k, v);
    else if (typeof v === 'object') fd.append(k, JSON.stringify(v));
    else fd.append(k, v);
  }
  return fd;
}

export default api;
