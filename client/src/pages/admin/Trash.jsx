/* Recently deleted: everything an admin deleted, kept for 30 days. One click restores the item with all that went with it. */
import { useEffect, useMemo, useState } from 'react';
import { ArchiveRestore, Trash2, Undo2 } from 'lucide-react';
import api from '@/lib/api';
import { fmtDateTime } from '@/lib/format';
import { PageHeader, TableCard, DataTable, Button, Badge, EmptyState, SearchInput, Select, run, confirm } from '@/components/ui';

const daysLeft = (d) => Math.max(0, Math.ceil((new Date(d) - Date.now()) / 864e5));

export default function Trash() {
  const [d, setD] = useState(null);
  const [q, setQ] = useState('');
  const [type, setType] = useState('');
  const [busy, setBusy] = useState('');
  const load = () => api.get('/admin/trash', { params: { q: q.replace(/['";`\\<>]/g, ' ').trim() || undefined, type: type || undefined } }).then(({ data }) => setD(data)).catch(() => setD({ data: [], types: [], keep_days: 30 }));
  useEffect(() => { load(); }, [q, type]); // eslint-disable-line
  const rows = d?.data || [];

  const restore = async (g) => {
    const rel = Object.entries(g.related || {}).map(([k, n]) => `${n} ${k.toLowerCase()}${n > 1 ? 's' : ''}`).join(', ');
    if (!(await confirm({ title: `Restore "${g.label}"?`, description: rel ? `It comes back together with everything deleted with it: ${rel}.` : 'It comes back exactly as it was.', confirmText: 'Restore', tone: 'primary' }))) return;
    setBusy(g.batch);
    try { await run(api.post(`/admin/trash/${g.batch}/restore`)); await load(); } catch { /* shown */ } finally { setBusy(''); }
  };
  const purge = async (g) => {
    if (!(await confirm({ title: `Delete "${g.label}" for good?`, description: 'It is removed with everything deleted with it, and its uploaded files. This cannot be undone.', confirmText: 'Delete for good', tone: 'danger' }))) return;
    setBusy(g.batch);
    try { await run(api.delete(`/admin/trash/${g.batch}`)); await load(); } catch { /* shown */ } finally { setBusy(''); }
  };
  const types = useMemo(() => [{ value: '', label: 'Everything' }, ...(d?.types || [])], [d]);

  return (
    <>
      <PageHeader title="Recently deleted" description={`Everything deleted in the admin panel is kept for ${d?.keep_days || 30} days. Restore brings the item back with all the users, links, invoices and data that were deleted with it.`} />
      <TableCard title="Deleted items" toolbar={<>
        <div className="w-48"><Select value={type} onChange={setType} options={types} /></div>
        <SearchInput value={q} onChange={setQ} placeholder="Search deleted items..." />
      </>}>
        <DataTable loading={!d} rows={rows} rowKey="batch" empty={<EmptyState icon={ArchiveRestore} title="Nothing deleted" description="Deleted orders, users, profiles, links, invoices and more show up here, ready to restore." />} columns={[
          { key: 't', label: 'Type', render: (g) => <Badge tone="neutral">{g.type}</Badge> },
          { key: 'l', label: 'Item', render: (g) => <span className="font-medium">{g.label}</span> },
          { key: 'r', label: 'Deleted with it', render: (g) => {
            const e = Object.entries(g.related || {});
            return e.length ? <div className="flex flex-wrap gap-1">{e.map(([k, n]) => <Badge key={k} tone="info">{n} {k.toLowerCase()}{n > 1 ? 's' : ''}</Badge>)}</div> : <span className="text-muted-foreground">-</span>;
          } },
          { key: 'b', label: 'Deleted by', render: (g) => <span className="text-sm">{g.deleted_by || '-'}</span> },
          { key: 'w', label: 'When', render: (g) => <span className="text-sm whitespace-nowrap text-muted-foreground">{fmtDateTime(g.deleted_at)}</span> },
          { key: 'x', label: 'Kept for', render: (g) => <Badge tone={daysLeft(g.expires_at) <= 3 ? 'warning' : 'neutral'}>{daysLeft(g.expires_at)} days</Badge> },
          { key: '_a', label: '', className: 'text-right', render: (g) => (
            <div className="flex justify-end gap-2">
              <Button size="sm" onClick={() => restore(g)} loading={busy === g.batch}><Undo2 />Restore</Button>
              <Button size="sm" variant="outline" className="text-danger" onClick={() => purge(g)} disabled={busy === g.batch} aria-label={`Delete ${g.label} for good`}><Trash2 /></Button>
            </div>
          ) },
        ]} />
      </TableCard>
    </>
  );
}
