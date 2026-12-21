import { Children, isValidElement, useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { motion, AnimatePresence } from 'motion/react';
import { toast } from 'sonner';
import { ArchiveRestore, ChevronLeft, ChevronRight, Inbox, MoreHorizontal, Search, TrendingUp } from 'lucide-react';
import api from '@/lib/api';
import { cn } from '@/lib/cn';
import { fullName } from '@/lib/format';
import { Avatar, Card, Skeleton } from './primitives';
import { Tip, Menu, MenuTrigger, MenuContent, MenuItem, MenuSeparator } from './overlays';
import { CountUp } from './motion';
import { useDeactivated, registerList, unregisterList, setEntity } from '@/lib/deactivated';

/* ------------------------------------------------------------ page header */
export function PageHeader({ title, description, children, eyebrow }) {
  useEffect(() => { document.title = title; }, [title]);
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div className="min-w-0">
        {eyebrow && <p className="mb-1 text-xs font-semibold tracking-wider text-primary uppercase">{eyebrow}</p>}
        <h1 className="font-display text-2xl font-bold tracking-tight md:text-[28px]">{title}</h1>
        {description && <p className="mt-1 max-w-2xl text-sm text-muted-foreground">{description}</p>}
      </div>
      {children && <div className="flex max-w-full min-w-0 flex-wrap items-center gap-2">{children}</div>}
    </div>
  );
}

/* ------------------------------------------------------------- list hook */
export function useList(url, initial = {}) {
  const [params, setParams] = useState({ page: 1, search: '', ...initial });
  const [state, setState] = useState({ rows: [], meta: null, loading: true });
  const seq = useRef(0); const lastUrl = useRef(url);
  const dz = useDeactivated(); const showOff = dz.on && dz.url === url; // the "Deactivated" switch of an admin list
  useEffect(() => { registerList(url); return () => unregisterList(url); }, [url]);
  const load = useCallback(async () => {
    const mine = ++seq.current; // only the newest request may fill the table: an older, slower answer must not overwrite it
    // another list (a different page of the panel): drop the previous rows at once instead of showing them under the new title
    if (lastUrl.current !== url) { lastUrl.current = url; setState({ rows: [], meta: null, loading: true }); } else setState((s) => ({ ...s, loading: true }));
    try {
      const clean = { ...params };
      // search text goes to the server as plain words: quotes, semicolons, comment marks and angle brackets only trigger the web server's firewall
      if (typeof clean.search === 'string') clean.search = clean.search.replace(/['";`\\<>]|--|\/\*|\*\//g, ' ').replace(/\s+/g, ' ').trim().slice(0, 100);
      if (showOff) clean.deactivated = 1;
      const { data } = await api.get(url, { params: clean });
      if (mine !== seq.current) return;
      if (showOff) setEntity(data.entity || null);
      // the last row of the last page was deleted: step back to the last page that still has rows
      if (!data.data.length && data.meta?.last_page && params.page > data.meta.last_page && data.meta.last_page >= 1) { setParams((x) => ({ ...x, page: data.meta.last_page })); return; }
      setState({ rows: data.data, meta: data.meta, loading: false, extra: data });
    } catch (e) { if (mine !== seq.current) return; toast.error(e.message); setState((s) => ({ ...s, loading: false })); }
  }, [url, showOff, JSON.stringify(params)]); // eslint-disable-line
  useEffect(() => { load(); }, [load]);
  useEffect(() => { const f = () => load(); window.addEventListener('deactivated:changed', f); return () => window.removeEventListener('deactivated:changed', f); }, [load]);
  return { ...state, params, set: (p) => setParams((x) => ({ ...x, page: 1, ...p })), setPage: (page) => setParams((x) => ({ ...x, page })), reload: load };
}

/** Run an API call with toast feedback; rethrows so callers can read validation errors */
export async function run(promise, success) {
  try {
    const { data } = await promise;
    toast.success(success || data.message || 'Done');
    return data;
  } catch (e) {
    toast.error(Object.values(e.errors || {})[0] || e.message);
    throw e;
  }
}

/* --------------------------------------------------------------- search */
export function SearchInput({ value, onChange, placeholder = 'Search...', className }) {
  const [v, setV] = useState(value || '');
  useEffect(() => { const t = setTimeout(() => v !== (value || '') && onChange(v), 350); return () => clearTimeout(t); }, [v]); // eslint-disable-line
  return (
    <div className={cn('relative', className)}>
      <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
      <input value={v} onChange={(e) => setV(e.target.value)} placeholder={placeholder} className="h-9 w-full min-w-52 rounded-xl border border-input bg-card pr-3 pl-9 text-sm outline-none transition focus:border-primary focus:ring-4 focus:ring-primary/15" />
    </div>
  );
}

/** Small native select used in toolbars */
export function FilterSelect({ value, onChange, options, placeholder }) {
  return (
    <select aria-label={placeholder || 'Filter'} value={value ?? ''} onChange={(e) => onChange(e.target.value)} className="h-9 cursor-pointer rounded-xl border border-input bg-card px-3 text-sm outline-none focus:border-primary">
      <option value="">{placeholder}</option>
      {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
    </select>
  );
}

/* ---------------------------------------------------------------- empty */
export function EmptyState({ icon: Icon = Inbox, title = 'Nothing here yet', description, action }) {
  return (
    <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="flex flex-col items-center justify-center px-6 py-14 text-center">
      <div className="relative mb-4">
        <div className="absolute inset-0 animate-ping rounded-3xl bg-primary/10 [animation-duration:2.5s]" />
        <span className="relative grid size-16 place-items-center rounded-3xl bg-primary-soft text-primary"><Icon className="size-7" /></span>
      </div>
      <p className="font-display text-base font-semibold">{title}</p>
      {description && <p className="mt-1 max-w-sm text-sm text-muted-foreground">{description}</p>}
      {action && <div className="mt-5">{action}</div>}
    </motion.div>
  );
}

/* ----------------------------------------------------------------- table */
/**
 * columns: [{ key, label, render(row), className }]
 */
export function DataTable({ columns: cols0, rows, loading, empty, onRowClick, rowKey = 'id', selected, onSelect: onSelect0 }) {
  const dz = useDeactivated();
  const off = dz.on && dz.entity; // the list shows deactivated rows: no selection, one Reactivate button per row
  const onSelect = off ? undefined : onSelect0;
  const cols = off ? [...cols0, { key: '_react', label: '', className: 'text-right', render: (r) => (
    <button type="button" className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-border px-2.5 py-1.5 text-xs font-medium text-primary transition hover:bg-primary-soft"
      onClick={async (e) => { e.stopPropagation(); try { const { data } = await api.post(`/admin/reactivate/${dz.entity}`, { ids: [r[rowKey]] }); toast.success(data.message || 'Reactivated'); window.dispatchEvent(new Event('deactivated:changed')); } catch (err) { toast.error(err.message); } }}><ArchiveRestore className="size-3.5" />Reactivate</button>) }] : cols0;
  const columns = onSelect ? [{
    key: '_sel', className: 'w-10 pr-0',
    label: <input type="checkbox" aria-label="Select all" className="size-5 cursor-pointer accent-[var(--primary)]" checked={rows.length > 0 && rows.every((r) => selected.includes(r[rowKey]))} onChange={(e) => onSelect(e.target.checked ? [...new Set([...selected, ...rows.map((r) => r[rowKey])])] : selected.filter((id) => !rows.some((r) => r[rowKey] === id)))} />,
    render: (r) => <input type="checkbox" aria-label="Select row" className="size-5 cursor-pointer accent-[var(--primary)]" checked={selected.includes(r[rowKey])} onClick={(e) => e.stopPropagation()} onChange={(e) => onSelect(e.target.checked ? [...selected, r[rowKey]] : selected.filter((id) => id !== r[rowKey]))} />,
  }, ...cols] : cols;
  if (loading && !rows.length) {
    return (
      <div className="divide-y divide-border">
        {Array.from({ length: 5 }).map((_, i) => (
          <div key={i} className="flex items-center gap-4 px-5 py-4"><Skeleton className="size-9 rounded-full" /><Skeleton className="h-4 w-1/4" /><Skeleton className="h-4 w-1/6" /><Skeleton className="ml-auto h-4 w-16" /></div>
        ))}
      </div>
    );
  }
  if (!rows.length) return empty || <EmptyState />;
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-border bg-muted/40">
            {columns.map((c) => <th key={c.key || String(c.label)} className={cn('px-3 py-3 text-left text-xs font-semibold tracking-wide whitespace-nowrap 2xl:px-5 text-muted-foreground uppercase', c.className, c.key === '_a' && 'sticky right-0 z-10 bg-muted shadow-[inset_0_-1px_0_var(--border)] backdrop-blur')}>{c.label}</th>)}
          </tr>
        </thead>
        <tbody className={cn('divide-y divide-border transition-opacity', loading && 'opacity-60')}>
          <AnimatePresence initial={false}>
            {rows.map((row, i) => (
              <motion.tr key={row[rowKey] ?? i} initial={{ opacity: 0 }} animate={{ opacity: 1, transition: { delay: Math.min(i * 0.025, 0.25) } }} exit={{ opacity: 0 }}
                onClick={onRowClick ? () => onRowClick(row) : undefined} className={cn('group transition-colors hover:bg-muted/40', onRowClick && 'cursor-pointer')}>
                {columns.map((c) => <td key={c.key || c.label} className={cn('px-3 py-3.5 2xl:px-5', c.key === '_a' ? 'whitespace-nowrap' : 'whitespace-normal break-words', c.className, c.key === '_a' && 'sticky right-0 z-10 bg-card/95 shadow-[-8px_0_8px_-8px_rgba(0,0,0,0.15)] [tbody_tr:not(:first-child)_&]:shadow-[-8px_0_8px_-8px_rgba(0,0,0,0.15),inset_0_1px_0_var(--border)] backdrop-blur group-hover:bg-muted')}>{c.render ? c.render(row) : row[c.key]}</td>)}
              </motion.tr>
            ))}
          </AnimatePresence>
        </tbody>
      </table>
    </div>
  );
}

export function Pagination({ meta, onPage }) {
  if (!meta) return null;
  const { page, last_page: last, total, per_page: per } = meta;
  const from = total ? (page - 1) * per + 1 : 0;
  const to = Math.min(total, page * per);
  const pages = [];
  for (let p = Math.max(1, page - 2); p <= Math.min(last, page + 2); p++) pages.push(p);
  const btn = 'grid size-8 place-items-center rounded-lg text-sm transition disabled:opacity-40 cursor-pointer disabled:cursor-default';
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border px-5 py-3">
      <p className="text-xs text-muted-foreground">Showing <b className="text-foreground">{from}-{to}</b> of <b className="text-foreground">{total}</b></p>
      {last > 1 && (
        <div className="flex items-center gap-1">
          <button aria-label="Previous page" className={cn(btn, 'hover:bg-muted')} disabled={page <= 1} onClick={() => onPage(page - 1)}><ChevronLeft className="size-4" /></button>
          {pages.map((p) => (
            <button key={p} aria-label={`Page ${p}`} aria-current={p === page ? 'page' : undefined} onClick={() => onPage(p)} className={cn(btn, 'relative font-medium', p === page ? 'text-primary-foreground' : 'hover:bg-muted')}>
              {p === page && <motion.span layoutId="page-pill" className="absolute inset-0 rounded-lg bg-primary" />}
              <span className="relative">{p}</span>
            </button>
          ))}
          <button aria-label="Next page" className={cn(btn, 'hover:bg-muted')} disabled={page >= last} onClick={() => onPage(page + 1)}><ChevronRight className="size-4" /></button>
        </div>
      )}
    </div>
  );
}

/** Card with toolbar + table + pagination */
export function TableCard({ title, description, toolbar, children, list }) {
  return (
    <Card className="overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
        <div>
          <h2 className="font-display text-[15px] font-semibold">{title} {list?.meta && <span className="ml-1 rounded-full bg-muted px-2 py-0.5 text-xs font-medium text-muted-foreground">{list.meta.total}</span>}</h2>
          {description && <p className="mt-0.5 text-[13px] text-muted-foreground">{description}</p>}
        </div>
        {toolbar && <div className="flex flex-wrap items-center gap-2">{toolbar}</div>}
      </div>
      <div className="border-t border-border">{children}</div>
      {list && <Pagination meta={list.meta} onPage={list.setPage} />}
    </Card>
  );
}

/* ------------------------------------------------------------------ cells */
export function UserCell({ user, sub, to }) {
  const inner = (
    <div className="flex items-center gap-3">
      <Avatar src={user?.avatar} name={fullName(user)} size={36} />
      <div className="min-w-0">
        <p className="truncate font-medium text-foreground">{fullName(user)}</p>
        <p className="truncate text-xs text-muted-foreground">{sub ?? user?.email}</p>
      </div>
    </div>
  );
  return to ? <Link to={to} className="hover:opacity-80">{inner}</Link> : inner;
}

const ACTION = {
  primary: 'hover:bg-primary-soft hover:text-primary',
  info: 'hover:bg-info-soft hover:text-info',
  success: 'hover:bg-success-soft hover:text-success',
  warning: 'hover:bg-warning-soft hover:text-warning',
  danger: 'hover:bg-danger-soft hover:text-danger',
};
/** Icon-only row action with tooltip */
export function Action({ icon: Icon, label, tone = 'primary', onClick, to, href, pin, hidden, ...rest }) { // eslint-disable-line no-unused-vars
  const dz = useDeactivated();
  if (hidden || dz.on) return null; // the deactivated view only offers Reactivate (hooks first: same order on every render) // an action the person's role does not allow
  const cls = cn('grid size-8 place-items-center rounded-lg text-muted-foreground transition cursor-pointer', ACTION[tone]);
  const el = to ? <Link to={to} className={cls} aria-label={label}><Icon className="size-4" /></Link>
    : href ? <a href={href} className={cls} aria-label={label} {...rest}><Icon className="size-4" /></a>
      : <button type="button" onClick={onClick} className={cls} aria-label={label}><Icon className="size-4" /></button>;
  return <Tip content={label}>{el}</Tip>;
}
/**
 * Row actions. With more than `max` actions the row keeps a few icons (the ones marked `pin`, else the first ones) and puts the
 * rest in a "more" menu with their labels, so a table never grows a wide strip of icons. Dangerous actions go last, after a line.
 */
export function Actions({ children, max = 3 }) {
  const navigate = useNavigate();
  const dz = useDeactivated();
  const items = Children.toArray(children).filter((el) => isValidElement(el) && !el.props.hidden);
  if (dz.on) return null; // deactivated view: Reactivate is the only action
  if (items.length <= max || !items.every((el) => el.type === Action)) return <div className="flex items-center justify-end gap-0.5">{items}</div>;
  const pinned = items.filter((el) => el.props.pin);
  const inline = (pinned.length ? pinned : items.slice(0, max - 1)).slice(0, max - 1);
  const rest = items.filter((el) => !inline.includes(el));
  const safe = rest.filter((el) => el.props.tone !== 'danger'); const danger = rest.filter((el) => el.props.tone === 'danger');
  const run = (p) => (p.to ? navigate(p.to) : p.href ? window.open(p.href, p.target || '_self', p.target === '_blank' ? 'noopener' : undefined) : p.onClick?.());
  const item = (el) => <MenuItem key={el.key} icon={el.props.icon} danger={el.props.tone === 'danger'} onSelect={() => run(el.props)}>{el.props.label}</MenuItem>;
  return (
    <div className="flex items-center justify-end gap-0.5">
      {inline}
      <Menu>
        <Tip content="More actions"><MenuTrigger asChild><button type="button" className="grid size-8 cursor-pointer place-items-center rounded-lg text-muted-foreground transition hover:bg-muted hover:text-foreground" aria-label="More actions"><MoreHorizontal className="size-4" /></button></MenuTrigger></Tip>
        <MenuContent className="max-w-72">{safe.map(item)}{safe.length > 0 && danger.length > 0 && <MenuSeparator />}{danger.map(item)}</MenuContent>
      </Menu>
    </div>
  );
}

/* ------------------------------------------------------------ stat card */
const TILE = {
  violet: 'from-violet-500 to-indigo-500 shadow-violet-500/30',
  pink: 'from-fuchsia-500 to-pink-500 shadow-pink-500/30',
  sky: 'from-sky-500 to-cyan-500 shadow-sky-500/30',
  emerald: 'from-emerald-500 to-teal-500 shadow-emerald-500/30',
  amber: 'from-amber-500 to-orange-500 shadow-amber-500/30',
  rose: 'from-rose-500 to-red-500 shadow-rose-500/30',
};
export function StatCard({ icon: Icon, label, value, format, color = 'violet', hint, to, index = 0 }) {
  const body = (
    <motion.div className="h-full min-w-0" initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: index * 0.07, duration: 0.5, ease: [0.16, 1, 0.3, 1] }}>
      <Card hover className="group relative flex h-full min-h-[8.25rem] min-w-0 flex-col overflow-hidden p-4 sm:p-5">
        <div className={cn('pointer-events-none absolute -top-10 -right-10 size-32 rounded-full bg-linear-to-br opacity-10 blur-2xl transition-opacity duration-500 group-hover:opacity-25', TILE[color])} />
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[13px] font-medium text-muted-foreground">{label}</p>
            <p className="mt-2 break-words font-display text-2xl sm:text-3xl font-bold tracking-tight">{typeof value === 'number' ? <CountUp value={value} format={format} /> : value}</p>
          </div>
          <span className={cn('grid size-11 place-items-center rounded-2xl bg-linear-to-br text-white shadow-lg transition-transform duration-500 group-hover:scale-110 group-hover:rotate-6', TILE[color])}><Icon className="size-5" /></span>
        </div>
        {/* the hint row is always reserved, so cards with and without a hint line up in a grid */}
        <p className="mt-auto flex min-h-4 items-center gap-1.5 pt-3 text-xs text-muted-foreground">{hint ? <><TrendingUp className="size-3.5 shrink-0 text-success" /><span className="truncate">{hint}</span></> : <span aria-hidden="true">&nbsp;</span>}</p>
      </Card>
    </motion.div>
  );
  return to ? <Link to={to} className="block h-full min-w-0">{body}</Link> : body;
}
