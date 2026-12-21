import { useEffect, useState } from 'react';
import { useOffList } from '@/lib/deactivated';
import { MODULES } from '@/lib/modules';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { motion } from 'motion/react';
import { toast } from 'sonner';
import { Link2, MailX, ArrowRightLeft, QrCode, Copy, Plus, Eye, Pencil, Trash2, UserCog, ShieldCheck, Users as UsersIcon, MailCheck, Send, ArrowLeft, LogOut, ExternalLink, Calendar, Clock, Phone, IdCard, Package, Building2, Globe, MapPin, Mail, Armchair, Route, Upload, ShoppingBag, Lock, LockOpen, Ban, KeyRound, Megaphone, UserPlus, UserMinus, FileSpreadsheet, Sparkles } from 'lucide-react';
import { ImportUsers } from '@/pages/user/Organisation';
import { GenerateLinksDialog, ResetMoveDialog, StateBadge, kindLabel } from './LinkGenerator';
import { cn } from '@/lib/cn';
import api, { toFormData } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { can, allow } from '@/lib/perms';
import { fmtDate, fmtDateTime, fullName, label } from '@/lib/format';
import PermissionMatrix from '@/components/PermissionMatrix';
import StaffRoles from './StaffRoles';
import ExportMenu from '@/components/ExportMenu';
import {
  PageHeader, TableCard, DataTable, SearchInput, FilterSelect, Action, Actions, Dialog, Button, ButtonLink, Field, Input, Select, Switch, ImageUpload, Badge, StatusBadge,
  UserCell, Avatar, Tip, Card, CardHeader, CardBody, EmptyState, Skeleton, Segmented, Checkbox, Textarea, useList, useForm, run, confirm,
} from '@/components/ui';

const blank = { first_name: '', last_name: '', email: '', contact: '', region_code: '', password: '', password_confirmation: '', is_active: true, plan_id: '', avatar: null, role: 'manager', permissions: null, access: 'custom' };
// organisation accounts: the owner's user fields + company details
const orgBlank = { is_organisation: false, org_name: '', org_website: '', org_email: '', org_phone: '', org_address: '', org_city: '', org_country: '', logo: null };
const orgValues = (o = {}) => ({ org_name: o.name || '', org_website: o.website || '', org_email: o.email || '', org_phone: o.phone || '', org_address: o.address || '', org_city: o.city || '', org_country: o.country || '', logo: o.logo || null });
const ROLE_INFO = { admin: 'Full access to the admin panel (except staff management)', manager: 'Only the modules you allow below', supervisor: 'Only the modules you allow below (usually order handling)' };

function SectionTitle({ icon: Icon, title, hint }) {
  return (
    <div className="flex items-center gap-3 border-b border-border pb-2 sm:col-span-2 [&:not(:first-child)]:mt-2">
      <span className="grid size-8 place-items-center rounded-xl bg-primary-soft text-primary"><Icon className="size-4" /></span>
      <div><p className="text-sm font-semibold">{title}</p>{hint && <p className="text-xs text-muted-foreground">{hint}</p>}</div>
    </div>
  );
}

export default function Users({ role = 'user', orgOnly = false }) {
  const { user: me } = useAuth();
  const cAdd = can(me, 'users.add'); const cEdit = can(me, 'users.edit'); const cDel = can(me, 'users.delete');
  const canManage = cEdit; // view-only staff see the list and details, not the actions that change users
  const isAdmin = role === 'admin';
  const endpoint = isAdmin ? '/admin/admins' : '/admin/users';
  const singular = isAdmin ? 'Staff member' : 'User';
  const [meta, setMeta] = useState(null);
  useEffect(() => { if (isAdmin) api.get('/admin/roles/meta').then(({ data }) => setMeta({ ...data, modules: Object.fromEntries(Object.entries(data.modules || {}).filter(([k]) => !(k === 'inventory' && !MODULES.inventory) && !(k === 'shortlinks' && !MODULES.shortLinksMenu))) })); }, [isAdmin]);
  // staff have roles, not plans: the roles the super admin made, plus the built-in full-access Admin
  const [roles, setRoles] = useState(null);
  const [tab, setTab] = useState('staff');
  const loadRoles = () => api.get('/admin/admins/roles').then(({ data }) => setRoles(data.data)).catch(() => setRoles([]));
  const offRoles = useOffList('/admin/admins/roles'); // the Deactivated view also lists deactivated staff roles
  useEffect(() => { if (isAdmin) loadRoles(); }, [offRoles]); // eslint-disable-line
  useEffect(() => { const f = () => loadRoles(); window.addEventListener('deactivated:changed', f); return () => window.removeEventListener('deactivated:changed', f); }, []); // eslint-disable-line
  useEffect(() => { if (isAdmin) loadRoles(); }, [isAdmin, tab]); // eslint-disable-line -- the counts follow staff added or removed on the other tab
  const navigate = useNavigate();
  const list = useList(endpoint, orgOnly ? { type: 'organisation' } : {});
  const [promoting, setPromoting] = useState(false);
  const [assignTo, setAssignTo] = useState(null); // organisation owner to put users into
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [plans, setPlans] = useState([]);
  const [saving, setSaving] = useState(false);
  const [selected, setSelected] = useState([]);
  const form = useForm({ ...blank, ...orgBlank });
  const isOrg = !isAdmin && form.values.is_organisation;
  useEffect(() => { if (!isAdmin) api.get('/admin/lookups').then(({ data }) => setPlans(data.plans.map((p) => ({ value: p.id, label: `${p.name} (${p.frequency})${p.kind === 'loyalty' ? ' · Loyalty' : ''}` })))); }, [isAdmin]);

  const openForm = (row, asOrg = false) => {
    setEditing(row || null); form.setErrors({});
    const base = row ? { ...blank, ...Object.fromEntries(Object.keys(blank).map((k) => [k, row[k] ?? blank[k]])), password: '', password_confirmation: '' } : blank;
    form.setValues({ ...base, ...orgBlank, is_organisation: row ? !!row.is_organisation : asOrg, ...(row?.is_organisation ? orgValues(row.organisation || {}) : {}) });
    if (isAdmin && row && !Array.isArray(row.permissions) && meta) form.set('permissions', meta.defaults[row.role] || null);
    if (isAdmin) form.set('access', row ? (row.role === 'admin' ? 'admin' : row.staff_role_id ? `role:${row.staff_role_id}` : 'custom') : roles?.[0] ? `role:${roles[0].id}` : 'custom');
    setOpen(true);
  };
  const save = async (e) => {
    e?.preventDefault();
    if (!form.validate({ first_name: 'required|max:100', last_name: 'max:100', email: 'required|email|max:191', contact: 'phone', password: 'min:6|max:100', password_confirmation: form.values.password ? 'required|same:password' : '' })) return;
    setSaving(true);
    const v = { ...form.values }; if (!(v.avatar instanceof File)) delete v.avatar;
    if (!(v.logo instanceof File)) delete v.logo;
    if (!v.is_organisation) for (const k of Object.keys(orgBlank)) delete v[k]; else v.is_organisation = '1';
    if (isAdmin) {
      if (v.access === 'admin') { v.role = 'admin'; v.staff_role_id = ''; delete v.permissions; }
      else if (String(v.access).startsWith('role:')) { v.staff_role_id = v.access.slice(5); delete v.role; delete v.permissions; }
      else { v.staff_role_id = ''; if (v.role === 'admin' || !v.role) v.role = 'manager'; v.permissions = JSON.stringify(Array.isArray(v.permissions) ? v.permissions : meta?.defaults.manager || []); }
    } else { delete v.role; delete v.permissions; }
    delete v.access; if (isAdmin) delete v.plan_id;
    try { const res = await run(editing ? api.put(`${endpoint}/${editing.id}`, toFormData(v)) : api.post(endpoint, toFormData(v))); setOpen(false); list.reload(); if (res?.invite_url && !res.invite_sent) setInvite({ name: fullName(res.data), url: res.invite_url }); } catch (ex) { form.setErrors(ex.errors); } finally { setSaving(false); }
  };
  const remove = async (u) => { if (await confirm({ title: `Delete ${fullName(u)}?`, description: isAdmin ? 'This admin will lose access immediately.' : 'The user and all of their profiles will be permanently deleted.' })) { await run(api.delete(`${endpoint}/${u.id}`)).catch(() => {}); list.reload(); } };
  const status = async (u, v) => { u.is_active = v; await run(api.patch(`${endpoint}/${u.id}/status`, { is_active: v })).catch(() => { u.is_active = !v; }); list.reload(); };
  const removeMany = async () => {
    if (!(await confirm({ title: `Delete ${selected.length} users?`, description: 'The users and all of their profiles will be permanently deleted.' }))) return;
    await run(api.post('/admin/users/bulk-delete', { ids: selected })).catch(() => {}); setSelected([]); list.reload();
  };
  const resetAuth = async (u) => { if (await confirm({ title: `Reset ${fullName(u)}'s authenticator?`, description: 'They are signed out and must set up a new authenticator app at their next sign-in. Use this when they lost their phone and recovery codes.', confirmText: 'Reset', tone: 'primary' })) await run(api.post(`${endpoint}/${u.id}/reset-authenticator`)).then(() => list.reload()).catch(() => {}); };
  const signOut = async (u) => { if (await confirm({ title: `Sign ${fullName(u)} out everywhere?`, description: 'Every device they are signed in on is logged out immediately.', confirmText: 'Sign out', tone: 'primary' })) await run(api.post(`${endpoint}/${u.id}/sign-out`)).catch(() => {}); };
  const [linkFor, setLinkFor] = useState(null);
  const [assign, setAssign] = useState(null); const [assignPlan, setAssignPlan] = useState('');
  const doAssign = async () => {
    if (!assignPlan) return toast.error('Select a plan');
    await run(api.post(`/admin/users/${assign.id}/plan`, { plan_id: assignPlan })).then(() => { setAssign(null); list.reload(); }).catch(() => {});
  };
  const [invite, setInvite] = useState(null); // invitation link to share when e-mail could not be sent
  const reinvite = async (u) => { const res = await run(api.post(`${endpoint}/${u.id}/resend-invite`)).catch(() => null); if (res?.invite_url && !res.invite_sent) setInvite({ name: fullName(u), url: res.invite_url }); };
  const dissolveOrg = async (u) => {
    if (!(await confirm({ title: `Delete the organisation ${u.organisation?.name || fullName(u)}?`, description: `${fullName(u)} and the organisation's users become individual users again. Accounts, plans and cards are kept; only the organisation is removed.`, confirmText: 'Delete organisation', tone: 'danger' }))) return;
    await run(api.delete(`/admin/users/${u.id}/organisation`)).then(() => list.reload()).catch(() => {});
  };
  const resend = (u) => run(api.post(`/admin/users/${u.id}/resend-verification`)).catch(() => {});
  const verify = async (u) => { await run(api.patch(`${endpoint}/${u.id}/verify-email`)).catch(() => {}); list.reload(); };
  const impersonate = async (u) => {
    if (!(await confirm({ title: `Log in as ${fullName(u)}?`, description: isAdmin ? 'You will see the admin panel exactly as this staff member does, with only their permissions. Use the banner to come back.' : 'You will see the portal exactly as this user does. Use the banner to come back.', confirmText: 'Impersonate', tone: 'primary' }))) return;
    await run(api.post(`${endpoint}/${u.id}/impersonate`)).then(() => { window.location.href = isAdmin ? '/admin/dashboard' : '/user/dashboard'; }).catch(() => {});
  };

  const columns = [
    { key: 'user', label: singular, className: 'max-w-[240px]', render: (u) => <UserCell user={u} /> },
    !isAdmin && {
      key: 'type', label: 'Account', render: (u) => (u.is_organisation ? (
        <div className="flex items-center gap-2">
          {u.organisation?.logo ? <img src={u.organisation.logo} alt="" className="size-7 rounded-lg border border-border object-contain" /> : <span className="grid size-7 place-items-center rounded-lg bg-primary-soft text-primary"><Building2 className="size-3.5" /></span>}
          <div className="min-w-0"><p className="truncate text-sm font-medium">{u.organisation?.name || 'Organisation'}</p><p className="text-xs text-muted-foreground">{u.members_count} {u.members_count === 1 ? 'user' : 'users'}</p></div>
        </div>
      ) : u.organisation_id ? <div><Badge tone="info">{label(u.company_role || 'member')}</Badge><p className="mt-0.5 truncate text-xs text-muted-foreground">{u.organisation_name || 'Organisation'}</p></div>
        : <span className="text-xs text-muted-foreground">Individual</span>),
    },
    isAdmin && { key: 'role', label: 'Role', render: (u) => <Badge tone={u.role === 'admin' || u.role === 'super_admin' ? 'primary' : u.staff_role_name ? 'info' : 'neutral'}>{u.role === 'super_admin' ? 'Super admin' : u.role === 'admin' ? 'Admin' : u.staff_role_name || 'Custom access'}</Badge> },
    isAdmin && { key: 'perm', label: 'Access', render: (u) => <span className="text-xs text-muted-foreground">{u.role === 'admin' || u.role === 'super_admin' ? 'Everything' : `${(() => { const p = Array.isArray(u.permissions) ? u.permissions : meta?.defaults[u.role] || []; return Object.keys(meta?.modules || {}).filter((m) => p.some((k) => k.startsWith(`${m}.`))).length; })()} modules`}</span> },
    !isAdmin && { key: 'plan', label: 'Plan', render: (u) => (u.plan || u.loyalty_plan ? <span className="flex flex-wrap gap-1">{u.plan && <Badge tone="primary">{u.plan.name}{u.plan_via_link ? ' (via card link)' : ''}</Badge>}{u.loyalty_plan && <Badge tone="info">{u.loyalty_plan.name}</Badge>}</span> : <span className="text-muted-foreground">-</span>) },
    !isAdmin && !orgOnly && { key: 'vcards', label: 'Profiles', render: (u) => <span className="font-medium">{u.vcards_count}</span> },
    orgOnly && { key: 'ocards', label: 'Cards', render: (u) => <span className="text-sm"><b className="font-medium">{u.org_stats?.live_cards ?? 0}</b> live<span className="block text-xs text-muted-foreground">of {u.org_stats?.cards ?? 0}</span></span> },
    orgOnly && { key: 'olinks', label: 'Links', render: (u) => <span className="font-medium">{u.org_stats?.links ?? 0}</span> },
    orgOnly && { key: 'oviews', label: 'Views', render: (u) => <span className="font-medium">{u.org_stats?.views ?? 0}</span> },
    orgOnly && { key: 'ostate', label: 'State', render: (u) => (u.org_stats?.suspended ? <Badge tone="danger" dot>Suspended</Badge> : <Badge tone="success" dot>Active</Badge>) },
    orgOnly && { key: 'orenew', label: 'Renewal', render: (u) => (u.org_stats?.contract_renewal ? <span className={cn('text-sm whitespace-nowrap', new Date(u.org_stats.contract_renewal) < new Date() ? 'text-danger' : 'text-muted-foreground')}>{fmtDate(u.org_stats.contract_renewal)}</span> : <span className="text-muted-foreground">-</span>) },
    isAdmin && { key: 'signin', label: 'Sign-in', render: (u) => <div className="text-xs"><Badge tone={u.two_factor_enabled ? 'success' : 'warning'}>{u.two_factor_enabled ? 'Authenticator on' : 'Authenticator not set'}</Badge><p className="mt-1 text-muted-foreground">{u.last_login_at ? `Last: ${fmtDateTime(u.last_login_at)}` : 'Never signed in'}</p></div> },
    { key: 'verified', label: 'E-mail', render: (u) => (u.email_verified_at ? <Tip content="E-mail verified"><span className="inline-grid size-7 place-items-center rounded-full bg-success-soft text-success"><MailCheck className="size-4" /></span></Tip> : <div className="flex gap-1"><Button size="xs" variant="soft" onClick={() => verify(u)}><MailCheck />Verify</Button>{!isAdmin && <Button size="xs" variant="ghost" onClick={() => resend(u)} title="Resend verification e-mail"><Send /></Button>}</div>) },
    { key: 'created', label: 'Joined', className: 'hidden whitespace-nowrap 2xl:table-cell', render: (u) => <span className="text-muted-foreground">{fmtDate(u.created_at)}</span> },
    { key: 'active', label: 'Active', render: (u) => <Switch size="sm" disabled={u.role === 'super_admin'} checked={u.is_active} onChange={(v) => status(u, v)} /> },
    {
      key: '_a', label: '', className: 'text-right', render: (u) => (u.role === 'super_admin' ? <span className="text-xs text-muted-foreground">{u.id === me?.id ? 'This is you · edit it in My account' : 'Super admin account'}</span> : (
        <Actions>
          {!isAdmin && <Action pin icon={Eye} label="View details" onClick={() => navigate(`/admin/users/${u.id}`)} />}
          {allow('organisations', 'edit') && u.is_organisation && <Action icon={UserPlus} label="Assign users to this organisation" tone="success" onClick={() => setAssignTo(u.id)} />}
          {allow('organisations', 'delete') && u.is_organisation && <Action icon={Building2} label="Delete organisation (the admin and users become individual users)" tone="danger" onClick={() => dissolveOrg(u)} />}
          {canManage && !isAdmin && <Action icon={Link2} label="Generate links for this user" tone="success" onClick={() => setLinkFor(u)} />}
          {canManage && !isAdmin && <Action icon={Package} label="Assign plan" tone="success" onClick={() => { setAssignPlan(''); setAssign(u); }} />}
          {canManage && (!isAdmin || u.is_active) && <Action icon={UserCog} label={isAdmin ? 'Log in as this staff member' : 'Impersonate'} tone="warning" onClick={() => impersonate(u)} />}
          {canManage && <Action icon={Send} label="Send invitation again (sets a new password link)" onClick={() => reinvite(u)} />}
          {isAdmin && <Action icon={ShieldCheck} label="Reset authenticator (lost phone)" tone="warning" onClick={() => resetAuth(u)} />}
          {isAdmin && <Action icon={LogOut} label="Sign out of every device" tone="warning" onClick={() => signOut(u)} />}
          {canManage && <Action pin icon={Pencil} label="Edit" tone="info" onClick={() => openForm(u)} />}
          {cDel && <Action icon={Trash2} label="Delete" tone="danger" onClick={() => remove(u)} />}
        </Actions>
      )),
    },
  ].filter(Boolean);

  return (
    <>
      <PageHeader title={isAdmin ? 'Staff & roles' : orgOnly ? 'Organisations' : 'Users'} description={orgOnly ? 'Companies with their own users. Make an existing user the organisation admin, then assign existing users to it. Users keep their own plans. The organisation admin adds more users, makes managers and supervisors and chooses what each can do.' : isAdmin ? 'The people who run the admin panel. Staff have a role with permissions, not a plan: make roles on the Roles tab, then give each person one. Staff sign in with an e-mailed code, then a code from their authenticator app (set up on their first sign-in). Add someone with just a name and e-mail; they get an invitation. Lost phone? Reset their authenticator from this list.' : 'Everyone who has an account on the platform.'}>
        {!isAdmin && canManage && <ExportMenu what="users" base="/api/admin/export" />}
        {!isAdmin && MODULES.organisation && cAdd && <Button variant={orgOnly ? 'primary' : 'outline'} onClick={() => setPromoting(true)}><Building2 />Add organisation</Button>}
        {cAdd && !orgOnly && isAdmin && <Button onClick={() => openForm()}><Plus />Add {singular.toLowerCase()}</Button>} {/* staff only: customers are added by orders, organisations and sign-up */}
      </PageHeader>
      {isAdmin && <div className="mb-5"><Segmented id="staff-tab" value={tab} onChange={setTab} options={[{ value: 'staff', label: 'Staff' }, { value: 'roles', label: `Roles${roles ? ` (${roles.length})` : ''}` }]} /></div>}
      {isAdmin && tab === 'roles' && meta && <StaffRoles roles={roles} modules={meta.modules} reload={() => { loadRoles(); list.reload(); }} />}
      <div className={isAdmin && tab === 'roles' ? 'hidden' : undefined}>
      <TableCard title={orgOnly ? 'All organisations' : `All ${isAdmin ? 'staff' : 'users'}`} list={list} toolbar={<>
        {selected.length > 0 && <Button size="sm" variant="danger-soft" onClick={removeMany}><Trash2 />Delete {selected.length}</Button>}
        {!isAdmin && !orgOnly && MODULES.organisation && <FilterSelect value={list.params.type} onChange={(v) => list.set({ type: v })} placeholder="All accounts" options={[{ value: 'organisation', label: 'Organisations' }, { value: 'member', label: 'Organisation users' }, { value: 'individual', label: 'Individuals' }]} />}
        <FilterSelect value={list.params.status} onChange={(v) => list.set({ status: v })} placeholder="All statuses" options={[{ value: 'active', label: 'Active' }, { value: 'inactive', label: 'Deactivated' }]} />
        <SearchInput value={list.params.search} onChange={(search) => list.set({ search })} placeholder="Search name or e-mail..." />
      </>}>
        <DataTable loading={list.loading} rows={list.rows} columns={columns} selected={selected} onSelect={isAdmin || !cDel ? undefined : setSelected}
          empty={<EmptyState icon={isAdmin ? ShieldCheck : UsersIcon} title={`No ${isAdmin ? 'admins' : 'users'} found`} action={isAdmin ? <Button onClick={() => openForm()}><Plus />Add {singular.toLowerCase()}</Button> : undefined} />} />
      </TableCard>
      </div>

      {promoting && <PromoteDialog onClose={() => setPromoting(false)} onSaved={(id) => { list.reload(); setAssignTo(id); }} />}
      {assignTo && <AssignUsers ownerId={assignTo} onClose={() => setAssignTo(null)} onSaved={() => list.reload()} />}
      <Dialog open={open} onOpenChange={setOpen} size="lg" icon={isAdmin ? ShieldCheck : isOrg ? Building2 : UsersIcon} title={`${editing ? 'Edit' : 'New'} ${isOrg ? 'organisation' : singular.toLowerCase()}`}
        description={editing ? undefined : isOrg ? 'The organisation owner signs in with the login below and manages their users. Login details are e-mailed automatically.' : 'Login details are e-mailed to the new account automatically.'}
        footer={<><Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button><Button onClick={save} loading={saving}>{editing ? 'Save changes' : `Create ${isOrg ? 'organisation' : singular.toLowerCase()}`}</Button></>}>
        <form onSubmit={save} className="grid gap-4 sm:grid-cols-2">
          {isOrg && (
            <>
              <SectionTitle icon={Building2} title="Company" hint="Shown to the organisation's users and copied onto their new cards" />
              <Field label="Company name" htmlFor="f-org_name" required error={form.errors.org_name}><Input {...form.input('org_name')} /></Field>
              <Field label="Website / domain" htmlFor="f-org_website" error={form.errors.org_website}><Input {...form.input('org_website')} icon={Globe} placeholder="company.com" /></Field>
              <Field label="Business e-mail" htmlFor="f-org_email" error={form.errors.org_email}><Input {...form.input('org_email')} type="email" icon={Mail} /></Field>
              <Field label="Business phone" htmlFor="f-org_phone" error={form.errors.org_phone}><Input {...form.input('org_phone')} icon={Phone} /></Field>
              <Field label="Business address" htmlFor="f-org_address" className="sm:col-span-2" error={form.errors.org_address}><Input {...form.input('org_address')} icon={MapPin} /></Field>
              <Field label="City" htmlFor="f-org_city"><Input {...form.input('org_city')} /></Field>
              <Field label="Country" htmlFor="f-org_country"><Input {...form.input('org_country')} /></Field>
              
              <Field label="Company logo"><ImageUpload value={form.values.logo} onChange={(v) => form.set('logo', v)} hint="PNG, JPG or WEBP up to 2 MB" /></Field>
              <SectionTitle icon={UserCog} title="Organisation owner" hint="Full access to the organisation: users, roles, locks and announcements" />
            </>
          )}
          <Field label="First name" htmlFor="f-first_name" required error={form.errors.first_name}><Input {...form.input('first_name')} /></Field>
          <Field label="Last name" htmlFor="f-last_name" error={form.errors.last_name}><Input {...form.input('last_name')} /></Field>
          <Field label="E-mail" htmlFor="f-email" required error={form.errors.email}><Input {...form.input('email')} type="email" /></Field>
          <Field label="Phone" htmlFor="f-contact" error={form.errors.contact}>
            <div className="flex gap-2"><Input aria-label="Country code" className="w-20" placeholder="+1" value={form.values.region_code || ''} onChange={(e) => form.set('region_code', e.target.value.replace(/\D/g, ''))} /><Input aria-label="Phone number" {...form.input('contact')} className="flex-1" /></div>
          </Field>
          <Field label="Password" htmlFor="f-password" error={form.errors.password} hint={editing ? 'Leave empty to keep the current password' : 'Leave empty (recommended): they get an e-mail link to choose their own password'}><Input {...form.input('password')} type="password" autoComplete="new-password" /></Field>
          <Field label="Confirm password" htmlFor="f-password_confirmation" error={form.errors.password_confirmation}><Input {...form.input('password_confirmation')} type="password" autoComplete="new-password" /></Field>
          {MODULES.organisation && !isAdmin && editing && !editing.is_organisation && !editing.organisation_id && (
            <label className="flex cursor-pointer items-center justify-between rounded-2xl border border-border p-4 sm:col-span-2"><span><span className="block text-sm font-medium">Organisation account</span><span className="text-xs text-muted-foreground">Turn this user into an organisation that manages its own users</span></span><Switch checked={form.values.is_organisation} onChange={(v) => { form.set('is_organisation', v); if (v && !form.values.org_name) form.set('org_name', `${form.values.first_name} ${form.values.last_name}`.trim()); }} /></label>
          )}
          {!isAdmin && !editing && <Field label="Plan" className="sm:col-span-2" hint={isOrg ? 'The organisation and all of its users work with this plan' : 'Leave empty to give the default plan'}><Select value={form.values.plan_id} onChange={(v) => form.set('plan_id', v)} options={plans} placeholder="Default plan" allowEmpty /></Field>}
          {isAdmin && (
            <div className="space-y-3 sm:col-span-2">
              <Field label="Role" required hint={form.values.access === 'admin' ? 'Full access to the admin panel (except staff and roles)' : form.values.access === 'custom' ? 'Pick the modules for this person only' : (roles || []).find((x) => `role:${x.id}` === form.values.access)?.description || 'Access comes from this role. Edit the role to change it for everyone who has it.'} error={form.errors.staff_role_id}>
                <Select value={form.values.access} onChange={(v) => form.set('access', v)} options={[...(roles || []).map((x) => ({ value: `role:${x.id}`, label: x.name })), { value: 'admin', label: 'Admin (full access)' }, { value: 'custom', label: 'Custom access (this person only)' }]} />
              </Field>
              {String(form.values.access).startsWith('role:') && meta && (() => { const sr = (roles || []).find((x) => `role:${x.id}` === form.values.access); return sr ? <p className="rounded-2xl bg-muted/50 p-3 text-xs text-muted-foreground"><b className="text-foreground">Can open:</b> {Object.entries(meta.modules).filter(([m]) => sr.permissions.includes(`${m}.view`) || sr.permissions.includes(`${m}.manage`)).map(([m, l]) => `${l}${sr.permissions.includes(`${m}.manage`) ? '' : ' (view only)'}`).join(', ')}</p> : null; })()}
              {form.values.access === 'custom' && meta && <PermissionMatrix modules={meta.modules} value={Array.isArray(form.values.permissions) ? form.values.permissions : meta.defaults.manager} defaults={meta.defaults.manager} onChange={(p) => form.set('permissions', p)} />}
            </div>
          )}
          <Field label="Profile photo" className="sm:col-span-2"><ImageUpload value={form.values.avatar} onChange={(v) => form.set('avatar', v)} round /></Field>
          <label className="flex cursor-pointer items-center justify-between rounded-2xl border border-border p-4 sm:col-span-2"><span><span className="block text-sm font-medium">Active</span><span className="text-xs text-muted-foreground">Inactive accounts cannot sign in</span></span><Switch checked={form.values.is_active} onChange={(v) => form.set('is_active', v)} /></label>
          <button type="submit" className="hidden" />
        </form>
      </Dialog>
      <GenerateLinksDialog open={!!linkFor} user={linkFor} onClose={() => setLinkFor(null)} />
      <Dialog open={!!assign} onOpenChange={(o) => !o && setAssign(null)} size="md" icon={Package} title={`Assign a plan to ${assign ? fullName(assign) : ''}`} description="A business card plan replaces their current card plan. A loyalty plan runs alongside it. The plan starts today for its full period, with no payment recorded."
        footer={<><Button variant="outline" onClick={() => setAssign(null)}>Cancel</Button><Button onClick={doAssign}>Assign plan</Button></>}>
        <Field label="Plan"><Select value={assignPlan} onChange={setAssignPlan} placeholder="Select a plan" options={plans} /></Field>
      </Dialog>
      <Dialog open={!!invite} onOpenChange={(o) => !o && setInvite(null)} size="md" icon={Send} title="Share the invitation link" description={`E-mail is not set up, so ${invite?.name || 'the user'} did not get a message. Send them this link (works once, 7 days):`}
        footer={<Button onClick={() => setInvite(null)}>Done</Button>}>
        <div className="flex gap-2"><Input readOnly value={invite?.url || ''} onFocus={(e) => e.target.select()} className="flex-1 font-mono text-xs" /><Button variant="outline" onClick={() => { navigator.clipboard?.writeText(invite.url); }}>Copy</Button></div>
      </Dialog>
    </>
  );
}

export function UserDetail() {
  const { id } = useParams();
  const { settings } = useAuth();
  const [u, setU] = useState(null);
  const load = () => api.get(`/admin/users/${id}`).then(({ data }) => setU(data.data));
  useEffect(() => { load(); }, [id]); // eslint-disable-line
  if (!u) return <div className="space-y-4"><Skeleton className="h-48 rounded-3xl" /><Skeleton className="h-64 rounded-2xl" /></div>;
  const sub = u.subscription;
  const days = sub ? Math.max(0, Math.ceil((new Date(sub.ends_at) - Date.now()) / 864e5)) : 0;
  return (
    <>
      <Link to="/admin/users" className="mb-4 inline-flex min-h-6 items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="size-4" />All users</Link>
      <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }}>
        <Card className="overflow-hidden">
          <div className="relative h-36 bg-linear-to-br from-violet-600 via-fuchsia-600 to-orange-400"><div className="bg-grid absolute inset-0 opacity-25" /></div>
          <div className="flex flex-wrap items-end gap-5 px-6 pb-6">
            <Avatar src={u.avatar} name={fullName(u)} size={96} className="-mt-12 border-4 border-card shadow-lift" />
            <div className="min-w-0 flex-1 pt-3">
              <h1 className="font-display text-2xl font-bold">{fullName(u)}</h1>
              <p className="text-sm text-muted-foreground">{u.email}</p>
            </div>
            <div className="flex flex-wrap gap-2 pt-3"><StatusBadge value={u.is_active ? 'active' : 'inactive'} />{u.email_verified_at && <StatusBadge value="verified">E-mail verified</StatusBadge>}</div>
          </div>
          <div className="grid border-t border-border sm:grid-cols-4">
            {[[Calendar, 'Joined', fmtDate(u.created_at)], [Clock, 'Last login', fmtDate(u.last_login_at)], [Phone, 'Phone', u.contact ? `+${u.region_code || ''} ${u.contact}` : '-'], [IdCard, 'Profiles', u.vcards.length]].map(([I, l, v], i) => (
              <div key={l} className={`flex items-center gap-3 px-6 py-4 ${i ? 'border-t border-border sm:border-t-0 sm:border-l' : ''}`}>
                <span className="grid size-9 place-items-center rounded-xl bg-muted text-muted-foreground"><I className="size-4" /></span>
                <div><p className="text-xs text-muted-foreground">{l}</p><p className="text-sm font-medium">{v}</p></div>
              </div>
            ))}
          </div>
        </Card>
      </motion.div>
      {MODULES.organisation && u.organisation_profile && <OrganisationCard u={u} onChanged={load} />}
      <UserLinks user={u} />
      <div className="mt-6 grid gap-6 lg:grid-cols-3">
        <Card>
          <CardHeader icon={Package} title="Subscription" />
          <CardBody>
            {sub ? (
              <>
                <p className="font-display text-2xl font-bold">{sub.plan?.name}</p>
                <p className="text-sm text-muted-foreground">{fmtDate(sub.starts_at)} → {fmtDate(sub.ends_at)}</p>
                <div className="mt-5 h-2 overflow-hidden rounded-full bg-muted"><motion.div initial={{ width: 0 }} animate={{ width: `${Math.min(100, (days / 365) * 100)}%` }} transition={{ duration: 1, ease: [0.16, 1, 0.3, 1] }} className="h-full rounded-full bg-linear-to-r from-violet-500 to-fuchsia-500" /></div>
                <p className="mt-2 text-xs text-muted-foreground">{days} days remaining</p>
              </>
            ) : <EmptyState icon={Package} title="No plan of their own" description={u.link_plans?.length || u.loyalty_subscription ? undefined : 'No active subscription'} />}
            {u.loyalty_subscription && (
              <div className={sub ? 'mt-5 border-t border-border pt-4' : 'mt-2'}>
                <p className="text-xs font-medium text-muted-foreground uppercase">Loyalty plan</p>
                <p className="font-display text-lg font-bold">{u.loyalty_subscription.plan?.name}</p>
                <p className="text-sm text-muted-foreground">{fmtDate(u.loyalty_subscription.starts_at)} → {fmtDate(u.loyalty_subscription.ends_at)}</p>
              </div>
            )}
            {u.link_plans?.length > 0 && (
              <div className={sub ? 'mt-5 border-t border-border pt-4' : 'mt-2'}>
                <p className="mb-2 text-[13px] font-medium">Plans from activated links</p>
                {u.link_plans.map((l) => <p key={l.code} className="flex items-center justify-between text-sm"><span><b>{l.plan}</b> <span className="text-muted-foreground">/{l.code}</span></span><span className={l.expired ? 'text-danger' : 'text-muted-foreground'}>{l.expires_at ? `${l.expired ? 'Expired' : 'Until'} ${fmtDate(l.expires_at)}` : 'No expiry'}</span></p>)}
              </div>
            )}
          </CardBody>
        </Card>
        <Card className="overflow-hidden lg:col-span-2">
          <CardHeader icon={IdCard} title={`Profiles (${u.vcards.length})`} />
          <DataTable rows={u.vcards} empty={<EmptyState icon={IdCard} title="No profiles yet" />} columns={[
            { key: 'name', label: 'Profile', render: (v) => <div><p className="font-medium">{v.name}</p><p className="text-xs text-muted-foreground">{v.occupation}</p></div> },
            { key: 'url', label: 'Link', render: (v) => <a href={`${settings.app_url}/${v.url_alias}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-primary hover:underline">/{v.url_alias}<ExternalLink className="size-3" /></a> },
            { key: 'views', label: 'Views', render: (v) => <span className="font-medium">{v.views}</span> },
            { key: 'status', label: 'Status', render: (v) => <StatusBadge value={v.status ? 'active' : 'inactive'} /> },
          ]} />
        </Card>
      </div>
    </>
  );
}

/** the links generated for this user and the links their e-mail owns: add more, reset the e-mail, move to another e-mail */
function UserLinks({ user }) {
  const [rows, setRows] = useState(null);
  const [adding, setAdding] = useState(false);
  const [act, setAct] = useState(null); // { link, mode }
  const load = () => api.get('/admin/short-links', { params: { for_user: user.id, per_page: 100 } }).then(({ data }) => setRows(data.data));
  useEffect(() => { load(); }, [user.id]); // eslint-disable-line
  return (
    <Card className="mt-6 overflow-hidden">
      <CardHeader icon={Link2} title={`Links${rows ? ` (${rows.length})` : ''}`} description="Business cards, redirect links and review links for this customer. Each has its own plan."
        actions={<Button size="sm" onClick={() => setAdding(true)}><Plus />Add link</Button>} />
      <DataTable loading={!rows} rows={rows || []} empty={<EmptyState icon={Link2} title="No links yet" description="Generate a link; whoever opens it first attaches it to their e-mail." />} columns={[
        { key: 'link', label: 'Link', render: (l) => <div><button type="button" onClick={() => { navigator.clipboard?.writeText(l.short_url); toast.success('Copied'); }} className="cursor-pointer font-mono text-xs font-semibold text-primary hover:underline">{l.short_url.replace(/^https?:\/\//, '')}</button><p className="text-xs text-muted-foreground">{kindLabel(l.kind) || 'Manual link'}</p></div> },
        { key: 'plan', label: 'Plan', render: (l) => <div><p className="text-sm font-medium">{l.plan_name || '-'}</p><p className="text-xs text-muted-foreground">{l.expires_at ? `until ${fmtDate(l.expires_at)}` : l.kind ? 'starts when claimed' : ''}</p></div> },
        { key: 'owner', label: 'Attached to', render: (l) => (l.claimed_email ? <span className="text-sm">{l.claimed_email}</span> : <span className="text-xs text-muted-foreground">Not claimed yet</span>) },
        { key: 'state', label: 'Status', render: (l) => <StateBadge state={l.state} /> },
        { key: '_a', label: '', className: 'text-right', render: (l) => (
          <Actions>
            <Action icon={QrCode} label="Download QR" href={`/api/admin/short-links/${l.id}/qrcode?size=800`} />
            {l.kind && l.claimed_at && <Action icon={MailX} label="Reset the e-mail (back to unclaimed)" tone="warning" onClick={() => setAct({ link: l, mode: 'reset' })} />}
            {l.kind && l.claimed_at && <Action icon={ArrowRightLeft} label="Move to another e-mail" tone="info" onClick={() => setAct({ link: l, mode: 'move' })} />}
          </Actions>
        ) },
      ]} />
      <GenerateLinksDialog open={adding} user={user} onClose={() => setAdding(false)} onDone={load} />
      <ResetMoveDialog link={act?.link} mode={act?.mode} onClose={() => setAct(null)} onDone={load} />
    </Card>
  );
}

/** pick existing individual users (search by name or e-mail) */
function UserPicker({ value, onChange, exclude = [] }) {
  const [q, setQ] = useState(''); const [rows, setRows] = useState([]);
  useEffect(() => { const t = setTimeout(() => api.get('/admin/users', { params: { type: 'individual', search: q.replace(/['";`\\<>]/g, ' ').trim().slice(0, 100), per_page: 8 } }).then(({ data }) => setRows(data.data.filter((u) => !exclude.includes(u.id)))).catch(() => setRows([])), 250); return () => clearTimeout(t); }, [q]); // eslint-disable-line
  return (
    <div className="space-y-2">
      <SearchInput value={q} onChange={setQ} placeholder="Search users by name or e-mail..." />
      <div className="max-h-64 divide-y divide-border overflow-auto rounded-2xl border border-border">
        {!rows.length ? <p className="p-4 text-sm text-muted-foreground">No individual users found.</p> : rows.map((u) => {
          const on = value.some((x) => x.id === u.id);
          return (
            <label key={u.id} className="flex cursor-pointer items-center gap-3 p-3 hover:bg-muted/50">
              <input type="checkbox" checked={on} onChange={() => onChange(on ? value.filter((x) => x.id !== u.id) : [...value, u])} />
              <span className="min-w-0 flex-1"><span className="block truncate text-sm font-medium">{fullName(u)}</span><span className="block truncate text-xs text-muted-foreground">{u.email}</span></span>
              {u.plan && <Badge tone="primary">{u.plan.name}</Badge>}
            </label>
          );
        })}
      </div>
      {value.length > 0 && <p className="text-xs text-muted-foreground">{value.length} selected: {value.map((u) => fullName(u)).join(', ')}</p>}
    </div>
  );
}

/** make an existing user the admin of a new organisation: no new account, no e-mail, no plan */
function PromoteDialog({ onClose, onSaved }) {
  const f = useForm({ org_name: '' });
  const [picked, setPicked] = useState([]); const [saving, setSaving] = useState(false);
  const save = async () => {
    if (picked.length !== 1) return toast.error('Choose the user who will be the organisation admin');
    setSaving(true);
    try { await run(api.post(`/admin/users/${picked[0].id}/organisation/promote`, f.values)); onSaved(picked[0].id); onClose(); } catch (ex) { f.setErrors(ex.errors); } finally { setSaving(false); }
  };
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()} icon={Building2} title="Add organisation" description="Pick an existing user to be the organisation admin. They sign in as usual and keep their own plan; the organisation itself has no plan."
      footer={<><Button variant="outline" onClick={onClose}>Cancel</Button><Button onClick={save} loading={saving}>Make organisation</Button></>}>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Organisation name" htmlFor="f-org_name" required error={f.errors.org_name} className="sm:col-span-2"><Input {...f.input('org_name')} /></Field>
        <div className="sm:col-span-2"><p className="mb-2 text-sm font-medium">Organisation admin</p><UserPicker value={picked} onChange={(v) => setPicked(v.slice(-1))} /></div>
      </div>
    </Dialog>
  );
}

/** put existing users into an organisation; they keep their own plans */
export function AssignUsers({ ownerId, onClose, onSaved }) {
  const [picked, setPicked] = useState([]); const [role, setRole] = useState('member'); const [saving, setSaving] = useState(false);
  const save = async () => {
    if (!picked.length) return toast.error('Choose at least one user');
    setSaving(true);
    try { await run(api.post(`/admin/users/${ownerId}/organisation/assign`, { user_ids: picked.map((u) => u.id), company_role: role })); onSaved(); onClose(); } catch { /* shown */ } finally { setSaving(false); }
  };
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()} icon={UserPlus} title="Assign users" description="Pick existing users to put in this organisation. They keep their own plan."
      footer={<><Button variant="outline" onClick={onClose}>Cancel</Button><Button onClick={save} loading={saving}>Assign {picked.length || ''}</Button></>}>
      <div className="space-y-4">
        <UserPicker value={picked} onChange={setPicked} />
        <Field label="Role" hint="The organisation admin chooses what managers and supervisors can do."><Select value={role} onChange={setRole} options={[{ value: 'member', label: 'Member (own cards only)' }, { value: 'supervisor', label: 'Supervisor' }, { value: 'manager', label: 'Manager' }]} /></Field>
      </div>
    </Dialog>
  );
}

/* staff only: suspend, allowances, contract and notes. The organisation never sees this card */
function OrgControlCard({ ownerId, profile, onSaved }) {
  const [f, setF] = useState({ max_users: String(profile.max_users || 0), max_cards: String(profile.max_cards || 0), contact_person: profile.contact_person || '', contract_renewal: profile.contract_renewal || '', notes: profile.notes || '' });
  const [busy, setBusy] = useState(false); const [errs, setErrs] = useState({});
  const set = (k, v) => setF((x) => ({ ...x, [k]: v }));
  const save = async (extra = {}) => { setBusy(true); setErrs({}); try { await run(api.patch(`/admin/users/${ownerId}/organisation/control`, { ...f, ...extra })); onSaved(); } catch (e) { setErrs(e.errors || {}); } finally { setBusy(false); } };
  const toggle = async () => {
    const on = !profile.suspended;
    if (on && !(await confirm({ title: 'Suspend this organisation?', description: 'Every card of the organisation (its admin and all its users) goes offline for visitors. Nothing is deleted and you can reactivate it at any time.', confirmText: 'Suspend', tone: 'danger' }))) return;
    await save({ suspended: on });
  };
  return (
    <Card className="lg:col-span-3">
      <CardHeader icon={ShieldCheck} title="Staff controls" description="Only staff see this: limits, contract and notes" actions={!allow('organisations', 'edit') ? null : <Button size="sm" variant={profile.suspended ? 'primary' : 'outline'} className={profile.suspended ? '' : 'text-danger'} onClick={toggle} loading={busy}>{profile.suspended ? 'Reactivate organisation' : 'Suspend organisation'}</Button>} />
      <CardBody className="space-y-4">
        {profile.suspended && <p className="rounded-xl bg-danger-soft p-3 text-sm text-danger">This organisation is suspended: all its cards are offline.</p>}
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Field label="Most users" hint="0 = no limit" error={errs.max_users}><Input type="number" min="0" value={f.max_users} onChange={(e) => set('max_users', e.target.value)} /></Field>
          <Field label="Most cards per user" hint="0 = the user's plan decides" error={errs.max_cards}><Input type="number" min="0" value={f.max_cards} onChange={(e) => set('max_cards', e.target.value)} /></Field>
          <Field label="Contact person" error={errs.contact_person}><Input value={f.contact_person} onChange={(e) => set('contact_person', e.target.value)} placeholder="Who handles this account" /></Field>
          <Field label="Contract renewal" error={errs.contract_renewal}><Input type="date" value={f.contract_renewal} onChange={(e) => set('contract_renewal', e.target.value)} /></Field>
        </div>
        <Field label="Notes" hint="Contract terms, agreements, anything to remember"><Textarea rows={3} value={f.notes} onChange={(e) => set('notes', e.target.value)} /></Field>
        {allow('organisations', 'edit') && <div className="flex justify-end"><Button onClick={() => save()} loading={busy}>Save</Button></div>}
      </CardBody>
    </Card>
  );
}

const ORG_ROLES = [{ value: 'member', label: 'User (own cards)' }, { value: 'supervisor', label: 'Supervisor' }, { value: 'manager', label: 'Admin (manager)' }];

/* the organisation's links: the super admin ticks the generated links that belong to it; its admin sees them in a table */
function OrgLinks({ ownerId, onSaved }) {
  const [rows, setRows] = useState(null);
  const [q, setQ] = useState('');
  const [sel, setSel] = useState(null); // id -> link
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    api.get(`/admin/users/${ownerId}/organisation/links`, { params: { q } }).then(({ data }) => {
      setRows(data.data);
      setSel((cur) => cur || new Map(data.data.filter((l) => l.selected).map((l) => [l.id, l])));
    }).catch(() => setRows([]));
  }, [ownerId, q]);
  const toggle = (l, on) => setSel((m) => { const n = new Map(m); if (on) n.set(l.id, l); else n.delete(l.id); return n; });
  const save = async () => { setSaving(true); try { await run(api.put(`/admin/users/${ownerId}/organisation/links`, { link_ids: [...sel.keys()] })); onSaved(); setOpen(false); } catch { /* shown */ } finally { setSaving(false); } };
  const name = (l) => `"${l.title || l.short_url || l.code}"`;
  const who = (l) => (l.claimed_email ? `${l.owner_name || l.claimed_email} claimed this link` : 'Not claimed yet');
  const chosen = sel ? [...sel.values()] : [];
  return (
    <Card className="overflow-hidden lg:col-span-3">
      <CardHeader icon={Link2} title={`Organisation links (${chosen.length})`} description="Tick the links that belong to this organisation. Its admin sees them in a table." actions={<Button size="sm" onClick={save} loading={saving} disabled={!sel}>Save links</Button>} />
      <CardBody className="space-y-4">
        <div className="relative">
          <button type="button" onClick={() => setOpen((o) => !o)} className="flex h-11 w-full items-center justify-between rounded-xl border border-input bg-card px-3 text-left text-sm" aria-expanded={open}>
            <span className="truncate">{chosen.length ? `${chosen.length} link(s) selected` : 'Select links...'}</span><Plus className={cn('size-4 transition', open && 'rotate-45')} />
          </button>
          {open && (
            <div className="absolute inset-x-0 top-12 z-30 rounded-2xl border border-border bg-card p-2 shadow-xl">
              <SearchInput value={q} onChange={setQ} placeholder="Search by link, title or e-mail..." />
              <div className="mt-2 max-h-80 overflow-y-auto">
                {!rows ? <Skeleton className="h-24 rounded-xl" /> : !rows.length ? <p className="p-3 text-sm text-muted-foreground">No links found. Generate links from an order or Links first.</p> : rows.map((l) => (
                  <div key={l.id} className="rounded-xl px-2 py-2 hover:bg-muted">
                    <Checkbox id={`ol-${l.id}`} checked={sel?.has(l.id)} onChange={(v) => toggle(l, v)} label={<span className="min-w-0"><b className="font-medium">{name(l)}</b> <span className="text-muted-foreground">{who(l)}.</span></span>} />
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
        <DataTable rows={chosen} empty={<EmptyState icon={Link2} title="No links yet" description="Select the links of this organisation above, then save." />} columns={[
          { key: 'l', label: 'Link', render: (l) => <div className="min-w-0"><p className="truncate font-medium">{l.title || l.code}</p><a href={l.short_url} target="_blank" rel="noreferrer" className="text-xs text-primary">{l.short_url}</a></div> },
          { key: 'k', label: 'Type', render: (l) => <Badge tone="neutral">{kindLabel(l.kind)}</Badge> },
          { key: 'c', label: 'Claimed by', render: (l) => (l.claimed_email ? <span>{l.owner_name ? <><b className="font-medium">{l.owner_name}</b> · </> : null}{l.claimed_email}</span> : <span className="text-muted-foreground">Not claimed yet</span>) },
          { key: 'x', label: '', render: (l) => <Action icon={Trash2} label="Deselect" tone="danger" onClick={() => toggle(l, false)} /> },
        ]} />
      </CardBody>
    </Card>
  );
}

const ORG_STATUS_TONE = { active: 'success', locked: 'warning', blocked: 'danger' };
function OrganisationCard({ u, onChanged }) {
  const o = u.organisation_profile;
  const [importing, setImporting] = useState(false);
  const [adding, setAdding] = useState(false);
  const [rev, setRev] = useState(0);
  const navigate = useNavigate();
  const dissolve = async () => {
    if (!(await confirm({ title: `Delete the organisation ${o.name}?`, description: `${fullName(u)} and its ${o.members.length} user(s) become individual users again. Their accounts, plans and cards are kept; the company profile is deleted and the organisation's links are released.`, confirmText: 'Delete organisation', tone: 'danger' }))) return;
    await run(api.delete(`/admin/users/${u.id}/organisation`)).then(() => onChanged()).catch(() => {});
  };
  const makeOwner = async (m) => {
    if (!(await confirm({ title: `Make ${fullName(m)} the organisation admin?`, description: `${fullName(m)} manages ${o.name} from now on. ${fullName(u)} stays in the organisation as a normal user (remove them afterwards if they should leave).`, confirmText: 'Make admin' }))) return;
    await run(api.post(`/admin/users/${u.id}/organisation/transfer`, { user_id: m.id })).then(() => navigate(`/admin/users/${m.id}`)).catch(() => {});
  };
  if (o.member_of) {
    return (
      <Card className="mt-6 flex flex-wrap items-center gap-3 p-5">
        <span className="grid size-10 place-items-center rounded-xl bg-primary-soft text-primary"><Building2 className="size-5" /></span>
        <div className="flex-1"><p className="text-xs text-muted-foreground">Organisation user</p><p className="font-medium">{o.name}</p></div>
        <Badge tone="info">{label(u.company_role || 'member')}</Badge>
        <Badge tone={ORG_STATUS_TONE[u.org_status || 'active']} dot>{label(u.org_status || 'active')}</Badge>
        <ButtonLink as={Link} to={`/admin/users/${o.member_of.id}`} variant="outline" size="sm">Open organisation</ButtonLink>
      </Card>
    );
  }
  const rows = [[Globe, 'Website', o.website], [Mail, 'E-mail', o.email], [Phone, 'Phone', o.phone], [MapPin, 'Address', [o.address, o.city, o.country].filter(Boolean).join(', ')]].filter(([, , v]) => v);
  return (
    <div className="mt-6 grid gap-6 lg:grid-cols-3">
      <Card>
        <CardHeader icon={Building2} title="Organisation" actions={allow('organisations', 'delete') ? <Button size="sm" variant="outline" className="text-danger" onClick={dissolve}><Trash2 />Delete organisation</Button> : null} />
        <CardBody className="space-y-4">
          <div className="flex items-center gap-3">
            {o.logo ? <img src={o.logo} alt="" className="size-14 rounded-2xl border border-border object-contain p-1" /> : <span className="grid size-14 place-items-center rounded-2xl bg-primary-soft text-primary"><Building2 className="size-6" /></span>}
            <div><p className="font-display text-lg font-bold">{o.name}</p><p className="text-sm text-muted-foreground">{o.members.length} {o.members.length === 1 ? 'user' : 'users'}</p></div>
          </div>
          
          {rows.map(([I, l, v]) => (
            <div key={l} className="flex items-start gap-3 text-sm"><I className="mt-0.5 size-4 shrink-0 text-muted-foreground" /><div className="min-w-0"><p className="text-xs text-muted-foreground">{l}</p><p className="break-words">{l === 'Website' ? <a href={v} target="_blank" rel="noreferrer" className="text-primary hover:underline">{v.replace(/^https?:\/\//, '')}</a> : v}</p></div></div>
          ))}
        </CardBody>
      </Card>
      <Card className="overflow-hidden lg:col-span-2">
        <CardHeader icon={UsersIcon} title={`Users (${o.members.length})`} actions={<div className="flex gap-2">
          {allow('orders', 'add') && <ButtonLink as={Link} to={`/admin/orders/new?organisation=${u.id}`} size="sm" variant="outline"><ShoppingBag />New order</ButtonLink>}
          {allow('organisations', 'edit') && <Button size="sm" variant="outline" onClick={() => setImporting(true)}><Upload />Import CSV</Button>}
          {allow('organisations', 'edit') && <Button size="sm" onClick={() => setAdding(true)}><UserPlus />Assign users</Button>}
        </div>} />
        <DataTable rows={o.members} empty={<EmptyState icon={UsersIcon} title="No users yet" description="Import them from a CSV file, or the organisation adds them from its own portal." />} columns={[
          { key: 'u', label: 'User', render: (m) => <UserCell user={m} to={`/admin/users/${m.id}`} /> },
          { key: 'r', label: 'Role', render: (m) => <div className="w-44"><Select aria-label={`Role of ${fullName(m)}`} value={m.company_role || 'member'} options={ORG_ROLES} onChange={(v) => run(api.patch(`/admin/users/${u.id}/organisation/members/${m.id}`, { company_role: v })).then(() => { onChanged(); setRev((r) => r + 1); }).catch(() => {})} /></div> },
          { key: 's', label: 'Status', render: (m) => <Badge tone={ORG_STATUS_TONE[m.org_status || 'active']} dot>{label(m.org_status || 'active')}</Badge> },
          { key: 'l', label: 'Last login', render: (m) => <span className="text-muted-foreground">{fmtDate(m.last_login_at)}</span> },
          { key: 'a', label: '', render: (m) => <Actions>
            <Action icon={UserCog} label="Impersonate" tone="warning" hidden={!allow('users', 'edit')} onClick={() => run(api.post(`/admin/users/${m.id}/impersonate`)).then(() => { window.location.href = '/user/dashboard'; }).catch(() => {})} />
            <Action icon={ShieldCheck} label="Make this user the organisation admin" tone="success" hidden={!allow('organisations', 'edit')} onClick={() => makeOwner(m)} />
            <Action icon={UserMinus} label="Remove from organisation" tone="danger" hidden={!allow('organisations', 'edit')} onClick={async () => { if (await confirm({ title: `Remove ${fullName(m)}?`, description: 'They become an individual user again and keep their plan and cards.' })) { await run(api.delete(`/admin/users/${u.id}/organisation/members/${m.id}`)).catch(() => {}); onChanged(); setRev((r) => r + 1); } }} />
          </Actions> },
        ]} />
      </Card>
      <OrgControlCard ownerId={u.id} profile={o} onSaved={() => { onChanged(); setRev((r) => r + 1); }} />
      <OrgLinks ownerId={u.id} onSaved={() => setRev((r) => r + 1)} />
      <OrganisationJourney ownerId={u.id} rev={rev} />
      {adding && <AssignUsers ownerId={u.id} onClose={() => setAdding(false)} onSaved={() => { onChanged(); setRev((r) => r + 1); }} />}
      {importing && <ImportUsers meta={{ is_owner: true }} endpoint={`/admin/users/${u.id}/organisation/import`} onClose={() => setImporting(false)} onSaved={() => { onChanged(); setRev((r) => r + 1); }} />}
    </div>
  );
}

/* organisation journey: who did what, when (orders, users, access, locks, announcements...) */
const EVENT = {
  organisation_created: [Sparkles, 'bg-violet-500'], profile_updated: [Building2, 'bg-slate-500'], seats_changed: [Armchair, 'bg-slate-500'],
  order: [ShoppingBag, 'bg-emerald-500'], member_added: [UserPlus, 'bg-sky-500'], members_imported: [FileSpreadsheet, 'bg-sky-500'], links_changed: [Link2, 'bg-violet-500'], owner_changed: [ShieldCheck, 'bg-emerald-500'], organisation_deleted: [Trash2, 'bg-rose-500'], member_removed: [UserMinus, 'bg-rose-500'],
  role_changed: [ShieldCheck, 'bg-indigo-500'], permissions_changed: [ShieldCheck, 'bg-indigo-500'], locks_changed: [Lock, 'bg-amber-500'], details_updated: [Pencil, 'bg-slate-500'],
  member_locked: [Lock, 'bg-amber-500'], member_blocked: [Ban, 'bg-rose-500'], member_unlocked: [LockOpen, 'bg-emerald-500'], member_activated: [LockOpen, 'bg-emerald-500'], member_deactivated: [Ban, 'bg-rose-500'],
  password_reset: [KeyRound, 'bg-amber-500'], announcement_sent: [Megaphone, 'bg-fuchsia-500'],
};
const GROUPS = { all: () => true, orders: (e) => e.type === 'order', people: (e) => /member|role|permission|lock|password|details/.test(e.type), company: (e) => /organisation|profile|seats|announcement/.test(e.type) };
const KIND = { staff: 'staff', owner: 'owner', manager: 'manager', supervisor: 'supervisor', member: 'member' };
function OrganisationJourney({ ownerId, rev }) {
  const [items, setItems] = useState(null);
  const [group, setGroup] = useState('all');
  const [all, setAll] = useState(false);
  useEffect(() => { api.get(`/admin/users/${ownerId}/timeline`).then(({ data }) => setItems(data.data)).catch(() => setItems([])); }, [ownerId, rev]);
  const shown = (items || []).filter(GROUPS[group]);
  return (
    <Card className="lg:col-span-3">
      <CardHeader icon={Route} title="Journey" description="Everything that happened with this organisation, newest first: who ordered, who was given access, locks, announcements..."
        actions={<div className="flex flex-wrap gap-1">{[['all', 'All'], ['orders', 'Orders'], ['people', 'Users & access'], ['company', 'Company']].map(([k, l]) => (
          <button key={k} type="button" onClick={() => setGroup(k)} className={cn('cursor-pointer rounded-full border px-3 py-1 text-xs font-medium transition', group === k ? 'border-primary bg-primary text-primary-foreground' : 'border-border text-muted-foreground hover:text-foreground')}>{l}</button>
        ))}</div>} />
      <CardBody>
        {!items ? <div className="space-y-3"><Skeleton className="h-12" /><Skeleton className="h-12" /></div> : !shown.length ? <EmptyState icon={Route} title="Nothing here yet" /> : (
          <ol className="relative ml-3 space-y-4 border-l-2 border-border pl-7">
            {(all ? shown : shown.slice(0, 25)).map((e, i) => {
              const [I, bg] = EVENT[e.type] || [Clock, 'bg-slate-500'];
              return (
                <motion.li key={e.id} initial={{ opacity: 0, x: -6 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: Math.min(i * 0.03, 0.3) }} className="relative">
                  <span className={cn('absolute top-0.5 -left-[2.3rem] grid size-6 place-items-center rounded-full border-2 border-card text-white', bg)}><I className="size-3" /></span>
                  <p className="text-sm">{e.message}{e.meta?.order_id && <Link to={`/admin/orders/${e.meta.order_id}`} className="ml-1.5 text-primary hover:underline">Open</Link>}</p>
                  <p className="mt-0.5 text-xs text-muted-foreground">{fmtDateTime(e.at)}{e.actor_name ? ` · ${e.actor_name}` : ''}{KIND[e.actor_kind] ? ` (${KIND[e.actor_kind]})` : ''}{e.meta?.amount ? ` · Rs ${Number(e.meta.amount).toLocaleString('en-US')}` : ''}</p>
                </motion.li>
              );
            })}
          </ol>
        )}
        {shown.length > 25 && !all && <Button variant="ghost" size="sm" className="mt-4" onClick={() => setAll(true)}>Show all {shown.length}</Button>}
      </CardBody>
    </Card>
  );
}

export { ButtonLink };
