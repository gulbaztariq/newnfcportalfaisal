/* "Deactivated" view of admin lists: deleting only deactivates (the row stays in the database); this switch lists the deactivated rows of the open list so they can be reactivated. */
import { useEffect, useSyncExternalStore } from 'react';
import { toast } from 'sonner';
import api from '@/lib/api';
import { ArchiveRestore } from 'lucide-react';
import { cn } from '@/lib/cn';

import { subscribe, deactivatedState as get, registerList, unregisterList, setDeactivated } from './deactivatedStore';

export { registerList, unregisterList, setDeactivated, get as deactivatedState };
export const useDeactivated = () => useSyncExternalStore(subscribe, get);
/** a list page that loads its own data: registers the list's url; true while its Deactivated view is on (load again when it changes) */
export function useOffList(url) {
  const s = useDeactivated();
  useEffect(() => { if (!url) return undefined; registerList(url); return () => unregisterList(url); }, [url]);
  return !!url && s.on && s.urls.includes(url);
}
/** the Reactivate button for one row of a deactivated list */
export async function reactivate(entity, id) {
  const { data } = await api.post(`/admin/reactivate/${entity}`, { ids: [id] });
  window.dispatchEvent(new Event('deactivated:changed'));
  return data.message || 'Reactivated';
}

/** Reactivate for one row of a custom (card) list; shows only when the row came from the Deactivated view */
export function ReactivateButton({ row, onDone }) {
  if (!row?.__entity) return null;
  return (
    <button type="button" onClick={async (e) => { e.stopPropagation(); try { toast.success(await reactivate(row.__entity, row.id)); onDone?.(); } catch (err) { toast.error(err.message); } }}
      className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-border px-2.5 py-1.5 text-xs font-medium text-primary transition hover:bg-primary-soft"><ArchiveRestore className="size-3.5" />Reactivate</button>
  );
}

export function DeactivatedToggle() {
  const s = useDeactivated();
  if (!s.urls.some((u) => u.startsWith('/admin'))) return null;
  return (
    <button type="button" aria-pressed={s.on} onClick={() => setDeactivated(!s.on)}
      className={cn('flex h-9 shrink-0 cursor-pointer items-center gap-2 rounded-xl border px-3 text-sm transition', s.on ? 'border-warning bg-warning-soft font-medium text-warning' : 'border-border text-muted-foreground hover:bg-muted hover:text-foreground')}>
      <ArchiveRestore className="size-4" /><span className="hidden md:inline">{s.on ? 'Showing deactivated' : 'Deactivated'}</span>
    </button>
  );
}
