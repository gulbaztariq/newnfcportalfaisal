/* Organisation control for the organisation admin: bulk actions, groups, hand-over, messages, team leaderboard, activity,
 * approvals and team settings (card defaults, approval, report, join link). Used by Organisation.jsx. */
import { useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { Trophy, Download, Send, Mail, Users, ArrowRightLeft, FolderTree, Lock, LockOpen, Ban, Trash2, UserX, UserCheck, ShieldCheck, Link2, Copy, RefreshCw, Plus, X, CircleCheck, Activity, ClipboardCheck, Settings2, Eye, FileBarChart } from 'lucide-react';
import api from '@/lib/api';
import { cn } from '@/lib/cn';
import { fmtDate, fmtDateTime, fullName } from '@/lib/format';
import {
  Card, CardHeader, CardBody, Button, Field, Input, Textarea, Select, SwitchRow, Badge, EmptyState, Skeleton, Segmented, Dialog, TableCard, DataTable, UserCell, Avatar, run, confirm,
} from '@/components/ui';

const csvCell = (v) => (/[",\n]/.test(String(v ?? '')) ? `"${String(v).replace(/"/g, '""')}"` : String(v ?? ''));
function downloadCsv(name, header, rows) {
  const blob = new Blob([[header.join(','), ...rows.map((r) => r.map(csvCell).join(','))].join('\n')], { type: 'text/csv' });
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click(); URL.revokeObjectURL(a.href);
}
export const CARD_STATUS = { ok: ['Complete', 'success'], incomplete: ['Incomplete', 'warning'], unpublished: ['Not published', 'warning'], pending: ['Waiting for approval', 'info'], none: ['No card', 'danger'] };

/* ------------------------------------------------------------ bulk bar */
export function BulkBar({ ids, groups, canManager, onDone, onClear, onMessage }) {
  const [busy, setBusy] = useState(false);
  const [dlg, setDlg] = useState(null);
  const [value, setValue] = useState('');
  const go = async (action, val, ask) => {
    if (ask && !(await confirm({ ...ask, confirmText: ask.confirmText || 'Continue' }))) return;
    setBusy(true);
    try { await run(api.post('/user/organisation/members/bulk', { action, ids, value: val })); onDone(); } catch { /* shown */ } finally { setBusy(false); setDlg(null); }
  };
  const n = ids.length;
  return (
    <div className="mb-4 flex flex-wrap items-center gap-2 rounded-2xl border border-primary/30 bg-primary-soft p-3">
      <b className="mr-2 text-sm">{n} selected</b>
      <Button size="sm" variant="outline" loading={busy} onClick={() => go('lock', null, { title: `Lock ${n} user(s)?`, description: 'They are signed out and cannot sign in. Their cards stay online.', tone: 'danger', confirmText: 'Lock' })}><Lock />Lock</Button>
      <Button size="sm" variant="outline" loading={busy} onClick={() => go('unlock', null)}><LockOpen />Unlock</Button>
      <Button size="sm" variant="outline" loading={busy} onClick={() => go('block', null, { title: `Block ${n} user(s)?`, description: 'They cannot sign in and their cards are hidden from visitors.', tone: 'danger', confirmText: 'Block' })}><Ban />Block</Button>
      <Button size="sm" variant="outline" loading={busy} onClick={() => go('deactivate', null, { title: `Deactivate ${n} user(s)?`, description: 'For people who left. They cannot sign in and their cards go offline. Nothing is deleted: you can reactivate them later.', tone: 'danger', confirmText: 'Deactivate' })}><UserX />Deactivate</Button>
      <Button size="sm" variant="outline" loading={busy} onClick={() => go('activate', null)}><UserCheck />Reactivate</Button>
      <Button size="sm" variant="outline" onClick={() => { setValue('member'); setDlg('role'); }}><ShieldCheck />Role</Button>
      <Button size="sm" variant="outline" onClick={() => { setValue(''); setDlg('group'); }}><FolderTree />Group</Button>
      <Button size="sm" variant="outline" onClick={onMessage}><Mail />Message</Button>
      <Button size="sm" variant="outline" className="text-danger" loading={busy} onClick={() => go('remove', null, { title: `Remove ${n} user(s)?`, description: 'Their accounts and cards are deleted. This cannot be undone. To keep their work, hand it over to a colleague first.', tone: 'danger', confirmText: 'Remove' })}><Trash2 />Remove</Button>
      <Button size="sm" variant="ghost" className="ml-auto" onClick={onClear}><X />Clear</Button>
      {dlg === 'role' && (
        <Dialog open onOpenChange={(o) => !o && setDlg(null)} icon={ShieldCheck} title={`Change the role of ${n} user(s)`} footer={<><Button variant="outline" onClick={() => setDlg(null)}>Cancel</Button><Button loading={busy} onClick={() => go('role', value)}>Change role</Button></>}>
          <Field label="Role"><Select value={value} onChange={setValue} options={[{ value: 'member', label: 'Member (own cards only)' }, { value: 'supervisor', label: 'Supervisor' }, ...(canManager ? [{ value: 'manager', label: 'Manager' }] : [])]} /></Field>
        </Dialog>
      )}
      {dlg === 'group' && (
        <Dialog open onOpenChange={(o) => !o && setDlg(null)} icon={FolderTree} title={`Move ${n} user(s) to a group`} description="A group is a department or team, like Sales or HR. Leave it empty to take them out of their group." footer={<><Button variant="outline" onClick={() => setDlg(null)}>Cancel</Button><Button loading={busy} onClick={() => go('group', value)}>Save</Button></>}>
          <Field label="Group name"><Input value={value} onChange={(e) => setValue(e.target.value)} placeholder="e.g. Sales" list="org-groups" maxLength={60} /></Field>
          <datalist id="org-groups">{groups.map((g) => <option key={g} value={g} />)}</datalist>
        </Dialog>
      )}
    </div>
  );
}

/* ------------------------------------------------------------ message */
export function MessageDialog({ ids, groups, onClose }) {
  const [mode, setMode] = useState(ids.length ? 'users' : 'group');
  const [group, setGroup] = useState(groups[0] || '');
  const [subject, setSubject] = useState(''); const [body, setBody] = useState(''); const [busy, setBusy] = useState(false); const [err, setErr] = useState({});
  const send = async () => {
    setBusy(true);
    try { await run(api.post('/user/organisation/message', { subject, body: `<p>${body.split('\n').map((l) => l.replace(/[<>&]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;' }[c]))).join('</p><p>')}</p>`, ...(mode === 'users' ? { user_ids: ids } : { group }) })); onClose(); } catch (e) { setErr(e.errors || {}); } finally { setBusy(false); }
  };
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()} icon={Mail} title="Send a message" description="Sent by e-mail to the people you choose." footer={<><Button variant="outline" onClick={onClose}>Cancel</Button><Button onClick={send} loading={busy} disabled={!subject.trim() || !body.trim() || (mode === 'group' && !group)}><Send />Send</Button></>}>
      <div className="space-y-4">
        <Segmented id="msg-to" value={mode} onChange={setMode} options={[...(ids.length ? [{ value: 'users', label: `${ids.length} selected user(s)` }] : []), { value: 'group', label: 'A group' }]} />
        {mode === 'group' && <Field label="Group" error={err.user_ids}>{groups.length ? <Select value={group} onChange={setGroup} options={groups.map((g) => ({ value: g, label: g }))} /> : <p className="text-sm text-muted-foreground">No groups yet. Put users in a group first.</p>}</Field>}
        <Field label="Subject" error={err.subject}><Input value={subject} onChange={(e) => setSubject(e.target.value)} maxLength={200} /></Field>
        <Field label="Message" error={err.body}><Textarea rows={6} value={body} onChange={(e) => setBody(e.target.value)} /></Field>
      </div>
    </Dialog>
  );
}

/* ------------------------------------------------------------ hand over */
export function HandoverDialog({ member, members, onClose, onDone }) {
  const [to, setTo] = useState(''); const [off, setOff] = useState(true); const [busy, setBusy] = useState(false);
  const go = async () => { setBusy(true); try { await run(api.post(`/user/organisation/members/${member.id}/handover`, { to_user_id: to, deactivate: off })); onDone(); } catch { /* shown */ } finally { setBusy(false); } };
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()} icon={ArrowRightLeft} title={`Hand over ${fullName(member)}'s work`} description="Their cards (with the leads that came in) and their links move to a colleague." footer={<><Button variant="outline" onClick={onClose}>Cancel</Button><Button onClick={go} loading={busy} disabled={!to}>Hand over</Button></>}>
      <div className="space-y-4">
        <Field label="Give everything to"><Select value={to} onChange={setTo} placeholder="Choose a colleague" options={members.filter((m) => m.id !== member.id && m.is_active !== false).map((m) => ({ value: String(m.id), label: `${fullName(m)} (${m.email})` }))} /></Field>
        <SwitchRow title={`Deactivate ${member.first_name} afterwards`} description="They cannot sign in and nothing is deleted. You can reactivate them later." checked={off} onChange={setOff} />
      </div>
    </Dialog>
  );
}

/* ------------------------------------------------------------ team (leaderboard) */
export function TeamTab() {
  const [days, setDays] = useState('30'); const [d, setD] = useState(null);
  useEffect(() => { setD(null); api.get('/user/organisation/leaderboard', { params: { days } }).then(({ data }) => setD(data.data)).catch(() => setD({ rows: [] })); }, [days]);
  const rows = d?.rows || []; const max = Math.max(1, ...rows.map((r) => r.views));
  return (
    <TableCard title="Team leaderboard" description="Who gets seen and who gets leads. Ranked by views and leads in the period." toolbar={<>
      <Segmented size="sm" id="lb-days" value={days} onChange={setDays} options={[{ value: '7', label: '7 days' }, { value: '30', label: '30 days' }, { value: '90', label: '90 days' }, { value: '365', label: 'Year' }]} />
      <Button size="sm" variant="outline" disabled={!rows.length} onClick={() => downloadCsv(`team-${days}d.csv`, ['Rank', 'Name', 'E-mail', 'Group', 'Cards', 'Views', 'Leads', 'Total views', 'Last login'], rows.map((r) => [r.rank, r.name, r.email, r.group || '', r.cards, r.views, r.leads, r.total_views, r.last_login_at ? fmtDate(r.last_login_at) : '']))}><Download />Export</Button>
    </>}>
      <DataTable loading={!d} rows={rows} empty={<EmptyState icon={Trophy} title="No data yet" />} columns={[
        { key: 'r', label: '#', render: (r) => <span className={cn('grid size-7 place-items-center rounded-full text-xs font-bold', r.rank === 1 ? 'bg-amber-400 text-white' : r.rank <= 3 ? 'bg-primary-soft text-primary' : 'bg-muted text-muted-foreground')}>{r.rank}</span> },
        { key: 'n', label: 'Person', render: (r) => <UserCell user={{ first_name: r.name, last_name: '', email: r.email }} /> },
        { key: 'g', label: 'Group', render: (r) => (r.group ? <Badge tone="neutral">{r.group}</Badge> : <span className="text-muted-foreground">-</span>) },
        { key: 'c', label: 'Cards', render: (r) => r.cards },
        { key: 'v', label: 'Views', render: (r) => <div className="w-32"><span className="font-medium">{r.views}</span><div className="mt-1 h-1.5 overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full bg-primary" style={{ width: `${Math.round((r.views / max) * 100)}%` }} /></div></div> },
        { key: 'l', label: 'Leads', render: (r) => <span className="font-medium">{r.leads}</span> },
        { key: 'll', label: 'Last login', render: (r) => <span className="text-muted-foreground">{r.last_login_at ? fmtDate(r.last_login_at) : 'Never'}</span> },
      ]} />
    </TableCard>
  );
}

/* ------------------------------------------------------------ activity */
const KIND_TONE = { owner: 'primary', staff: 'info', manager: 'primary', supervisor: 'info', member: 'neutral', system: 'neutral' };
export function ActivityTab({ members }) {
  const [f, setF] = useState({ kind: '', user_id: '', from: '', to: '' }); const [rows, setRows] = useState(null);
  useEffect(() => {
    setRows(null);
    api.get('/user/organisation/activity', { params: Object.fromEntries(Object.entries(f).filter(([, v]) => v)) }).then(({ data }) => setRows(data.data)).catch(() => setRows([]));
  }, [f]);
  const set = (k, v) => setF((o) => ({ ...o, [k]: v }));
  return (
    <TableCard title="Activity" description="Who did what: card edits, sign-ins, locks, approvals and changes by the admins." toolbar={<>
      <Segmented size="sm" id="act-kind" value={f.kind} onChange={(v) => set('kind', v)} options={[{ value: '', label: 'All' }, { value: 'users', label: 'Users' }, { value: 'admin', label: 'Admins' }]} />
      <div className="w-48"><Select value={f.user_id} onChange={(v) => set('user_id', v)} placeholder="Everyone" allowEmpty options={members.map((m) => ({ value: String(m.id), label: fullName(m) }))} /></div>
      <Input type="date" value={f.from} onChange={(e) => set('from', e.target.value)} className="w-40" aria-label="From" />
      <Input type="date" value={f.to} onChange={(e) => set('to', e.target.value)} className="w-40" aria-label="To" />
      <Button size="sm" variant="outline" disabled={!rows?.length} onClick={() => downloadCsv('activity.csv', ['When', 'Who', 'Role', 'What'], rows.map((e) => [fmtDateTime(e.created_at), e.actor_name || '', e.actor_kind || '', e.message]))}><Download />Export</Button>
    </>}>
      <DataTable loading={!rows} rows={rows || []} empty={<EmptyState icon={Activity} title="Nothing in this period" />} columns={[
        { key: 'w', label: 'When', render: (e) => <span className="text-sm whitespace-nowrap text-muted-foreground">{fmtDateTime(e.created_at)}</span> },
        { key: 'a', label: 'Who', render: (e) => <div className="flex items-center gap-2"><span className="font-medium">{e.actor_name || 'System'}</span>{e.actor_kind && <Badge tone={KIND_TONE[e.actor_kind] || 'neutral'}>{e.actor_kind}</Badge>}</div> },
        { key: 'm', label: 'What', render: (e) => <span className="text-sm">{e.message}</span> },
      ]} />
    </TableCard>
  );
}

/* ------------------------------------------------------------ approvals */
export function ApprovalsTab({ onChanged }) {
  const [d, setD] = useState(null);
  const load = () => api.get('/user/organisation/approvals').then(({ data }) => setD(data.data)).catch(() => setD({ people: [], cards: [] }));
  useEffect(() => { load(); }, []);
  const act = (url, action) => run(api.post(url, { action })).then(() => { load(); onChanged?.(); }).catch(() => {});
  if (!d) return <Skeleton className="h-48 rounded-2xl" />;
  return (
    <div className="space-y-6">
      <TableCard title={`People who want to join (${d.people.length})`} description="They used your join link. They can sign in once you approve them.">
        <DataTable rows={d.people} empty={<EmptyState icon={Users} title="No requests" description="Share your join link from the Settings tab." />} columns={[
          { key: 'n', label: 'Person', render: (p) => <UserCell user={{ first_name: p.name, last_name: '', email: p.email }} /> },
          { key: 'd', label: 'Asked on', render: (p) => <span className="text-muted-foreground">{fmtDateTime(p.created_at)}</span> },
          { key: 'a', label: '', className: 'text-right', render: (p) => <div className="flex justify-end gap-2"><Button size="sm" onClick={() => act(`/user/organisation/approvals/people/${p.id}`, 'approve')}><CircleCheck />Approve</Button><Button size="sm" variant="outline" className="text-danger" onClick={() => act(`/user/organisation/approvals/people/${p.id}`, 'reject')}>Reject</Button></div> },
        ]} />
      </TableCard>
      <TableCard title={`Cards waiting for approval (${d.cards.length})`} description="New cards made by users while approval is switched on. They stay hidden until you approve them.">
        <DataTable rows={d.cards} empty={<EmptyState icon={ClipboardCheck} title="No cards waiting" />} columns={[
          { key: 'n', label: 'Card', render: (c) => <div><p className="font-medium">{c.name}</p><p className="text-xs text-muted-foreground">by {c.user}</p></div> },
          { key: 'p', label: 'Preview', render: (c) => <a className="text-primary hover:underline" href={`/${c.url_alias}?preview=1`} target="_blank" rel="noreferrer">Open</a> },
          { key: 'a', label: '', className: 'text-right', render: (c) => <div className="flex justify-end gap-2"><Button size="sm" onClick={() => act(`/user/organisation/approvals/cards/${c.id}`, 'approve')}><CircleCheck />Approve</Button><Button size="sm" variant="outline" className="text-danger" onClick={() => act(`/user/organisation/approvals/cards/${c.id}`, 'reject')}>Reject</Button></div> },
        ]} />
      </TableCard>
    </div>
  );
}

/* ------------------------------------------------------------ settings */
export function ControlTab({ isOwner }) {
  const [s, setS] = useState(null); const [busy, setBusy] = useState(false);
  const load = () => api.get('/user/organisation/settings').then(({ data }) => setS(data.data)).catch(() => setS(false));
  useEffect(() => { load(); }, []);
  if (s === false) return <EmptyState icon={Settings2} title="Could not load the settings" />;
  if (!s) return <Skeleton className="h-64 rounded-2xl" />;
  const save = async (patch) => { setBusy(true); try { const { data } = await run(api.put('/user/organisation/settings', patch)); setS(data.data); } catch { /* shown */ } finally { setBusy(false); } };
  const links = s.card_defaults.custom_links || []; const sections = s.card_defaults.sections || {};
  const setLinks = (next) => setS({ ...s, card_defaults: { ...s.card_defaults, custom_links: next } });
  const label = (k) => k.charAt(0).toUpperCase() + k.slice(1);
  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <Card>
        <CardHeader icon={ClipboardCheck} title="Approval" description="Keep control of what goes live" />
        <CardBody><SwitchRow title="New cards need my approval" description="A card made by a user stays hidden until you approve it in the Approvals tab. Managers and supervisors are not held back." checked={s.require_approval} onChange={(v) => save({ require_approval: v })} disabled={!isOwner} /></CardBody>
      </Card>
      <Card>
        <CardHeader icon={FileBarChart} title="Report by e-mail" description="A summary of views, leads and your top people" />
        <CardBody className="space-y-3">
          <Field label="Send me a report"><Select value={s.report_frequency} onChange={(v) => save({ report_frequency: v })} options={[{ value: 'off', label: 'Never' }, { value: 'weekly', label: 'Every week' }, { value: 'monthly', label: 'Every month' }]} /></Field>
          <Button size="sm" variant="outline" onClick={() => run(api.post('/user/organisation/report/send')).catch(() => {})}><Send />Send one now</Button>
        </CardBody>
      </Card>
      <Card className="lg:col-span-2">
        <CardHeader icon={Link2} title="Join link" description="Share it and people can ask to join. You approve each one." />
        <CardBody className="space-y-3">
          {s.join_url ? (
            <div className="flex flex-wrap items-center gap-2">
              <Input readOnly value={s.join_url} className="min-w-64 flex-1 font-mono text-xs" onFocus={(e) => e.target.select()} />
              <Button variant="outline" onClick={() => { navigator.clipboard?.writeText(s.join_url); toast.success('Link copied'); }}><Copy />Copy</Button>
              {isOwner && <Button variant="outline" onClick={() => run(api.post('/user/organisation/join-link', {})).then(load).catch(() => {})}><RefreshCw />New link</Button>}
              {isOwner && <Button variant="outline" className="text-danger" onClick={() => run(api.post('/user/organisation/join-link', { off: true })).then(load).catch(() => {})}>Switch off</Button>}
            </div>
          ) : <Button disabled={!isOwner} onClick={() => run(api.post('/user/organisation/join-link', {})).then(load).catch(() => {})}><Link2 />Create a join link</Button>}
        </CardBody>
      </Card>
      <Card className="lg:col-span-2">
        <CardHeader icon={Settings2} title="Default sections and links" description="What every new card starts with. Apply them to all existing cards in one click." />
        <CardBody className="space-y-5">
          <div>
            <p className="mb-2 text-sm font-medium">Sections</p>
            <div className="flex flex-wrap gap-2">
              {s.section_keys.map((k) => {
                const v = sections[k]; const next = v === undefined ? true : v === true ? false : undefined;
                return <button key={k} type="button" disabled={!isOwner} onClick={() => { const n = { ...sections }; if (next === undefined) delete n[k]; else n[k] = next; setS({ ...s, card_defaults: { ...s.card_defaults, sections: n } }); }} className={cn('rounded-full border px-3 py-1.5 text-xs font-medium transition', v === true ? 'border-primary bg-primary-soft text-primary' : v === false ? 'border-danger/40 bg-danger-soft text-danger line-through' : 'border-border text-muted-foreground')}>{label(k)}</button>;
              })}
            </div>
            <p className="mt-2 text-xs text-muted-foreground">Click a section: once = shown, twice = hidden, three times = leave as the user wants.</p>
          </div>
          <div className="space-y-2">
            <p className="text-sm font-medium">Links on every card</p>
            {links.map((l, i) => (
              <div key={i} className="grid gap-2 sm:grid-cols-[1fr_2fr_auto]">
                <Input value={l.label} placeholder="Label" onChange={(e) => setLinks(links.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)))} disabled={!isOwner} />
                <Input value={l.url} placeholder="https://..." onChange={(e) => setLinks(links.map((x, j) => (j === i ? { ...x, url: e.target.value } : x)))} disabled={!isOwner} />
                <Button size="icon" variant="ghost" aria-label="Remove link" onClick={() => setLinks(links.filter((_, j) => j !== i))} disabled={!isOwner}><Trash2 /></Button>
              </div>
            ))}
            {links.length < 12 && <Button size="sm" variant="outline" disabled={!isOwner} onClick={() => setLinks([...links, { label: '', url: '' }])}><Plus />Add a link</Button>}
          </div>
          {isOwner && <div className="flex flex-wrap gap-2 border-t border-border pt-4">
            <Button loading={busy} onClick={() => save({ card_defaults: s.card_defaults })}>Save defaults</Button>
            <Button variant="outline" onClick={async () => { if (await confirm({ title: 'Apply to all cards?', description: 'The saved sections and links are added to every existing card of your users. Links they already have are kept.', confirmText: 'Apply to all', tone: 'primary' })) run(api.post('/user/organisation/defaults/apply')).catch(() => {}); }}>Apply to all existing cards</Button>
          </div>}
        </CardBody>
      </Card>
    </div>
  );
}

/* ------------------------------------------------------------ read receipts */
export function ReadsDialog({ announcement, onClose }) {
  const [rows, setRows] = useState(null);
  useEffect(() => { api.get(`/user/organisation/announcements/${announcement.id}/reads`).then(({ data }) => setRows(data.data)).catch(() => setRows([])); }, [announcement.id]);
  const seen = (rows || []).filter((r) => r.seen_at).length;
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()} icon={Eye} title={announcement.title} description={rows ? `Seen by ${seen} of ${rows.length}` : 'Loading...'} footer={<Button onClick={onClose}>Close</Button>}>
      <div className="max-h-80 space-y-1 overflow-y-auto">
        {!rows ? <Skeleton className="h-24 rounded-xl" /> : rows.map((r) => (
          <div key={r.id} className="flex items-center justify-between gap-3 rounded-xl px-2 py-2 text-sm hover:bg-muted">
            <span className="flex min-w-0 items-center gap-2"><Avatar name={r.name} size={28} /><span className="truncate">{r.name}</span></span>
            {r.seen_at ? <Badge tone="success" dot>Seen {fmtDate(r.seen_at)}</Badge> : <Badge tone="neutral">Not seen</Badge>}
          </div>
        ))}
      </div>
    </Dialog>
  );
}

export const useGroups = (members) => useMemo(() => [...new Set((members || []).map((m) => m.org_group).filter(Boolean))].sort(), [members]);
