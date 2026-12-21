/* Module x (view / add / edit / delete) permission grid, shared by admin staff and company members */
import { Eye, Plus, PenLine, Trash2 } from 'lucide-react';
import { cn } from '@/lib/cn';
import { Switch, Button, Tip } from '@/components/ui';

const ACTS = ['view', 'add', 'edit', 'delete'];
/** a role saved with the old "manage" switch means add, edit and delete too; all four on is stored as "manage" as well (what older checks look for) */
const expand = (list) => {
  const out = new Set(list || []);
  for (const k of list || []) { const [m, a] = k.split('.'); if (a === 'manage') ACTS.forEach((x) => out.add(`${m}.${x}`)); }
  return out;
};
const pack = (set, mods) => {
  const out = new Set(set);
  for (const m of mods) { out.delete(`${m}.manage`); if (ACTS.every((a) => out.has(`${m}.${a}`))) out.add(`${m}.manage`); }
  return [...out];
};

export default function PermissionMatrix({ modules, value, onChange, defaults }) {
  const set = expand(value);
  const mods = Object.keys(modules);
  const toggle = (mod, action, on) => {
    const next = new Set(set);
    if (on) { next.add(`${mod}.${action}`); if (action !== 'view') next.add(`${mod}.view`); } // adding, editing or deleting needs seeing
    else { next.delete(`${mod}.${action}`); if (action === 'view') ACTS.forEach((a) => next.delete(`${mod}.${a}`)); }
    onChange(pack(next, mods));
  };
  const row = (mod, on) => { const next = new Set(set); ACTS.forEach((a) => (on ? next.add(`${mod}.${a}`) : next.delete(`${mod}.${a}`))); onChange(pack(next, mods)); };
  const COLS = [['view', 'Can open and see', Eye, 'View'], ['add', 'Can create new ones', Plus, 'Add'], ['edit', 'Can change existing ones', PenLine, 'Edit'], ['delete', 'Can delete', Trash2, 'Delete']];
  return (
    <div className="rounded-2xl border border-border">
      <div className="flex items-center justify-between gap-2 border-b border-border px-4 py-2.5">
        <p className="text-sm font-semibold">Permissions</p>
        <div className="flex gap-1.5">
          {defaults && <Button size="xs" variant="ghost" onClick={() => onChange(pack(expand(defaults), mods))}>Role defaults</Button>}
          <Button size="xs" variant="ghost" onClick={() => onChange(pack(new Set(mods.flatMap((m) => ACTS.map((a) => `${m}.${a}`))), mods))}>All</Button>
          <Button size="xs" variant="ghost" onClick={() => onChange([])}>None</Button>
        </div>
      </div>
      <div className="overflow-x-auto">
        <div className="grid min-w-[26rem] grid-cols-[1fr_repeat(4,3.5rem)_3rem] items-center gap-x-3 gap-y-1 px-4 py-3 text-sm">
          <span className="text-xs font-medium text-muted-foreground">Module</span>
          {COLS.map(([k, tip, Icon, label]) => <Tip key={k} content={tip}><span className="flex items-center justify-center gap-1 text-xs font-medium text-muted-foreground"><Icon className="size-3.5" />{label}</span></Tip>)}
          <span className="text-center text-xs font-medium text-muted-foreground">All</span>
          {Object.entries(modules).map(([m, l]) => (
            <div key={m} className="contents">
              <span className={cn('py-1.5', set.has(`${m}.view`) ? 'text-foreground' : 'text-muted-foreground')}>{l}</span>
              {COLS.map(([k]) => <span key={k} className="flex justify-center"><Switch size="sm" label={`${l}: can ${k}`} checked={set.has(`${m}.${k}`)} onChange={(v) => toggle(m, k, v)} /></span>)}
              <span className="flex justify-center"><Switch size="sm" label={`${l}: everything`} checked={ACTS.every((a) => set.has(`${m}.${a}`))} onChange={(v) => row(m, v)} /></span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
