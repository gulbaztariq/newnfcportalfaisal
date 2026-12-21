import { useEffect, useRef, useState } from 'react';
import { allow } from '@/lib/perms';
import { motion } from 'motion/react';
import { toast } from 'sonner';
import { Eye, Copy, Trash2, BadgeCheck, IdCard, LayoutTemplate, ExternalLink, CopyPlus, Plus } from 'lucide-react';
import api from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { cn } from '@/lib/cn';
import { fmtDate, fullName } from '@/lib/format';
import { PageHeader, TableCard, DataTable, SearchInput, FilterSelect, Action, Actions, Switch, Badge, UserCell, EmptyState, Skeleton, Card, Segmented, Dialog, Button, Field, Input, Select, useList, run, confirm } from '@/components/ui';

/** Live, scaled preview of a template or profile */
export function Preview({ src, title, scale = 0.62, className }) {
  const [loaded, setLoaded] = useState(false);
  const [near, setNear] = useState(false); // the page is only fetched once the card is close to the screen: 100+ templates would otherwise load at once
  const box = useRef(null);
  useEffect(() => {
    const el = box.current; if (!el) return undefined;
    if (typeof IntersectionObserver === 'undefined') { setNear(true); return undefined; }
    const io = new IntersectionObserver(([e]) => { if (e.isIntersecting) { setNear(true); io.disconnect(); } }, { rootMargin: '300px' });
    io.observe(el); return () => io.disconnect();
  }, []);
  return (
    <div ref={box} className={cn('tpl-box', className)} style={{ '--tpl-scale': scale }}>
      {!loaded && <div className="skeleton absolute inset-0 rounded-none" />}
      {near && <iframe src={src} title={title} inert scrolling="no" onLoad={() => setLoaded(true)} className={cn('tpl-frame transition-opacity duration-500', loaded ? 'opacity-100' : 'opacity-0')} />}
    </div>
  );
}

export function Templates() {
  const [rows, setRows] = useState(null);
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState('all');
  const load = () => api.get('/admin/templates').then(({ data }) => setRows(data.data));
  useEffect(() => { load(); }, []);
  const toggle = async (t, v) => { setRows((r) => r.map((x) => (x.id === t.id ? { ...x, status: v } : x))); await run(api.patch(`/admin/templates/${t.id}`, { status: v }), v ? 'Template enabled' : 'Template disabled').catch(load); };
  const shown = (rows || []).filter((t) => (!q || `${t.name} ${t.profession}`.toLowerCase().includes(q.toLowerCase())) && (filter === 'all' || (filter === 'on' ? t.status : !t.status)));
  return (
    <>
      <PageHeader title="Profile Templates" description="Every template is fully customisable by users: colours, fonts and sections.">
        <Segmented id="tf" value={filter} onChange={setFilter} options={[{ value: 'all', label: 'All' }, { value: 'on', label: 'Enabled' }, { value: 'off', label: 'Disabled' }]} />
        <SearchInput value={q} onChange={setQ} placeholder="Search profession..." />
      </PageHeader>
      {!rows ? (
        <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">{Array.from({ length: 8 }).map((_, i) => <Skeleton key={i} className="h-96 rounded-3xl" />)}</div>
      ) : !shown.length ? <Card><EmptyState icon={LayoutTemplate} title="No templates match" /></Card> : (
        <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
          {shown.map((t, i) => (
            <motion.div key={t.id} initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: Math.min(i * 0.04, 0.4) }}>
              <Card hover className={cn('group overflow-hidden', !t.status && 'opacity-60')}>
                <div className="relative">
                  <Preview src={`/t/preview/${t.slug}`} title={t.name} />
                  <a href={`/t/preview/${t.slug}`} target="_blank" rel="noreferrer" className="absolute inset-0 grid place-items-center bg-zinc-950/0 opacity-0 transition duration-300 group-hover:bg-zinc-950/40 group-hover:opacity-100">
                    <span className="flex items-center gap-2 rounded-full bg-white px-4 py-2 text-sm font-medium text-zinc-900 shadow-lg"><ExternalLink className="size-4" />Open preview</span>
                  </a>
                  <Badge tone="primary" className="absolute top-3 left-3 shadow">{t.vcards_count} in use</Badge>
                </div>
                <div className="flex items-center justify-between gap-3 p-4">
                  <div className="min-w-0"><p className="truncate font-display font-semibold">{t.name}</p><p className="truncate text-xs text-muted-foreground">{t.profession}</p></div>
                  <Switch checked={t.status} onChange={(v) => toggle(t, v)} />
                </div>
              </Card>
            </motion.div>
          ))}
        </div>
      )}
    </>
  );
}

export function Vcards() {
  const list = useList('/admin/vcards');
  const { settings } = useAuth();
  const [templates, setTemplates] = useState([]);
  useEffect(() => { api.get('/admin/lookups').then(({ data }) => setTemplates(data.templates)); }, []);
  const url = (v) => `${settings.app_url}/${v.url_alias}`;
  const copy = async (v) => { try { await navigator.clipboard.writeText(url(v)); toast.success('Link copied'); } catch { toast.info(url(v)); } };
  const patch = async (v, data, msg) => { Object.assign(v, data); await run(api.patch(`/admin/vcards/${v.id}`, data), msg).catch(() => {}); list.reload(); };
  const remove = async (v) => { if (await confirm({ title: `Delete ${v.name}?`, description: 'The public link will stop working immediately.' })) { await run(api.delete(`/admin/vcards/${v.id}`)).catch(() => {}); list.reload(); } };
  const [selected, setSelected] = useState([]);
  const [cloning, setCloning] = useState(null);
  const [cloneTo, setCloneTo] = useState('');
  const [users, setUsers] = useState([]);
  const [busy, setBusy] = useState(false);
  const [adding, setAdding] = useState(false);
  const [addForm, setAddForm] = useState({ user_id: '', name: '', template_id: '' });
  const openAdd = () => { setAddForm({ user_id: '', name: '', template_id: '' }); setAdding(true); if (!users.length) api.get('/admin/users', { params: { per_page: 100, role: 'user' } }).then(({ data }) => setUsers(data.data.map((u) => ({ value: u.id, label: `${fullName(u)} (${u.email})` })))); };
  const addCard = async () => { setBusy(true); try { await run(api.post('/admin/vcards', addForm)); setAdding(false); list.reload(); } catch { /* toast */ } finally { setBusy(false); } };
  const removeMany = async () => {
    if (!(await confirm({ title: `Delete ${selected.length} ${selected.length === 1 ? 'profile' : 'profiles'}?`, description: 'Their public links stop working immediately.' }))) return;
    await run(api.post('/admin/vcards/bulk-delete', { ids: selected })).catch(() => {}); setSelected([]); list.reload();
  };
  const openClone = (v) => { setCloning(v); setCloneTo(v.user?.id || ''); if (!users.length) api.get('/admin/users', { params: { per_page: 100 } }).then(({ data }) => setUsers(data.data.map((u) => ({ value: u.id, label: `${fullName(u)} (${u.email})` })))); };
  const clone = async () => { setBusy(true); try { await run(api.post(`/admin/vcards/${cloning.id}/clone`, { user_id: cloneTo })); setCloning(null); list.reload(); } catch { /* toast */ } finally { setBusy(false); } };
  return (
    <>
      <PageHeader title="Profiles" description="Every digital card created on the platform.">{allow('vcards', 'add') && <Button onClick={openAdd}><Plus />Add Profile</Button>}</PageHeader>
      <TableCard title="All Profiles" list={list} toolbar={<>
        {allow('vcards', 'delete') && selected.length > 0 && <Button size="sm" variant="danger-soft" onClick={removeMany}><Trash2 />Delete {selected.length}</Button>}
        <FilterSelect value={list.params.template_id} onChange={(v) => list.set({ template_id: v })} placeholder="All templates" options={templates.map((t) => ({ value: t.id, label: templates.filter((x) => x.name === t.name).length > 1 ? `${t.name} (#${t.id})` : t.name }))} />
        <FilterSelect value={list.params.status} onChange={(v) => list.set({ status: v })} placeholder="All statuses" options={[{ value: '1', label: 'Active' }, { value: '0', label: 'Inactive' }]} />
        <SearchInput value={list.params.search} onChange={(search) => list.set({ search })} placeholder="Search profiles..." />
      </>}>
        <DataTable loading={list.loading} rows={list.rows} selected={selected} onSelect={setSelected} empty={<EmptyState icon={IdCard} title="No profiles yet" />} columns={[
          {
            key: 'name', label: 'Profile', render: (v) => (
              <div className="flex items-center gap-3">
                {v.profile_image ? <img src={v.profile_image} alt="" className="size-10 rounded-xl object-cover" /> : <span className="grid size-10 place-items-center rounded-xl bg-primary-soft text-primary"><IdCard className="size-4.5" /></span>}
                <div><p className="flex items-center gap-1 font-medium">{v.name}{v.is_verified && <BadgeCheck className="size-4 text-primary" />}</p><a href={url(v)} target="_blank" rel="noreferrer" className="text-xs text-primary hover:underline">/{v.url_alias}</a></div>
              </div>
            ),
          },
          { key: 'owner', label: 'Owner', render: (v) => <UserCell user={v.user} /> },
          { key: 'tpl', label: 'Template', render: (v) => <Badge tone="outline">{v.template?.name}</Badge> },
          { key: 'views', label: 'Views', render: (v) => <span className="font-semibold">{v.views.toLocaleString()}</span> },
          { key: 'verified', label: 'Verified', render: (v) => <Switch size="sm" checked={v.is_verified} onChange={(x) => patch(v, { is_verified: x }, x ? 'Verified badge added' : 'Verified badge removed')} /> },
          { key: 'status', label: 'Active', render: (v) => (
            <div className="flex items-center gap-2"><Switch size="sm" checked={v.status} onChange={(x) => patch(v, { status: x })} />
              {v.status && v.availability === 'owner_inactive' && <Badge tone="warning">Not public: owner is inactive</Badge>}{v.status && v.availability === 'plan_expired' && <Badge tone="warning">Not public: owner has no active plan</Badge>}</div>) },
          { key: 'created', label: 'Created', render: (v) => <span className="text-muted-foreground">{fmtDate(v.created_at)}</span> },
          {
            key: '_a', label: '', className: 'text-right', render: (v) => (
              <Actions>
                <Action icon={Eye} label="Preview" href={url(v)} target="_blank" rel="noreferrer" />
                <Action icon={Copy} label="Copy preview URL" tone="info" onClick={() => copy(v)} />
                <Action icon={CopyPlus} label="Clone" tone="success" onClick={() => openClone(v)} />
                <Action icon={Trash2} label="Delete" tone="danger" hidden={!allow('vcards', 'delete')} onClick={() => remove(v)} />
              </Actions>
            ),
          },
        ]} />
      </TableCard>
      <Dialog open={adding} onOpenChange={setAdding} size="sm" icon={Plus} title="Add a profile" description="Creates a new card and assigns it to a user. The card link is generated automatically and cannot be changed later. One user can own many cards under one login."
        footer={<><Button variant="outline" onClick={() => setAdding(false)}>Cancel</Button><Button onClick={addCard} loading={busy} disabled={!addForm.user_id}>Create and assign</Button></>}>
        <div className="grid gap-4">
          <Field label="Assign to" required><Select value={addForm.user_id} onChange={(x) => setAddForm((f) => ({ ...f, user_id: x }))} options={users} placeholder="Choose a user" /></Field>
          <Field label="Card name" hint="Optional. Defaults to the user's name."><Input value={addForm.name} onChange={(e) => setAddForm((f) => ({ ...f, name: e.target.value }))} placeholder="e.g. Sales team card" /></Field>
          <Field label="Template" hint="Optional. The default template is used if left empty."><Select value={addForm.template_id} onChange={(x) => setAddForm((f) => ({ ...f, template_id: x }))} allowEmpty placeholder="Default template" options={templates.map((t) => ({ value: t.id, label: t.name }))} /></Field>
        </div>
      </Dialog>
      <Dialog open={!!cloning} onOpenChange={(o) => !o && setCloning(null)} size="sm" icon={CopyPlus} title={`Clone ${cloning?.name || ''}`} description="Creates a copy with all sections. Pick who should own the copy."
        footer={<><Button variant="outline" onClick={() => setCloning(null)}>Cancel</Button><Button onClick={clone} loading={busy}>Clone Profile</Button></>}>
        <Field label="Owner"><Select value={cloneTo} onChange={setCloneTo} options={users.length ? users : cloning?.user ? [{ value: cloning.user.id, label: `${cloning.user.first_name} ${cloning.user.last_name}` }] : []} /></Field>
      </Dialog>
    </>
  );
}
