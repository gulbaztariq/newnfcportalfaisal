/* "Deactivated" view of admin lists: deleting only deactivates (the row stays in the database); this switch lists the deactivated rows of the open list so they can be reactivated. */
import { useSyncExternalStore } from 'react';
import { ArchiveRestore } from 'lucide-react';
import { cn } from '@/lib/cn';

let state = { on: false, url: null, entity: null };
const subs = new Set();
const emit = (next) => { state = { ...state, ...next }; subs.forEach((f) => f()); };
const subscribe = (f) => { subs.add(f); return () => subs.delete(f); };
const get = () => state;

export const useDeactivated = () => useSyncExternalStore(subscribe, get);
export const deactivatedState = get;
/** a list opens: the switch appears; a different list starts in the normal view */
export const registerList = (url) => { if (state.url !== url) emit({ url, on: false, entity: null }); };
export const unregisterList = (url) => { if (state.url === url) emit({ url: null, on: false, entity: null }); };
export const setEntity = (entity) => { if (entity !== state.entity) emit({ entity }); };
export const setDeactivated = (on) => emit({ on });

export function DeactivatedToggle() {
  const s = useDeactivated();
  if (!s.url || !s.url.startsWith('/admin')) return null;
  return (
    <button type="button" aria-pressed={s.on} onClick={() => setDeactivated(!s.on)}
      className={cn('flex h-9 shrink-0 cursor-pointer items-center gap-2 rounded-xl border px-3 text-sm transition', s.on ? 'border-warning bg-warning-soft font-medium text-warning' : 'border-border text-muted-foreground hover:bg-muted hover:text-foreground')}>
      <ArchiveRestore className="size-4" /><span className="hidden md:inline">{s.on ? 'Showing deactivated' : 'Deactivated'}</span>
    </button>
  );
}
