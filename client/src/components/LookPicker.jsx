/* 15 premium restaurant templates, shared by the stamp card and the Google review page. Choosing one hands its values to the page's form. */
import { useEffect, useState } from 'react';
import { Check } from 'lucide-react';
import api from '@/lib/api';
import { cn } from '@/lib/cn';

let cache = null;
export function useLooks() {
  const [looks, setLooks] = useState(cache || []);
  useEffect(() => { if (cache) return; api.get('/user/looks').then(({ data }) => { cache = data.data; setLooks(cache); }).catch(() => {}); }, []);
  return looks;
}

/** a little card drawn in the look's own colours, font and corner size */
function Swatch({ l, stamps }) {
  const R = { sharp: 6, soft: 12, round: 18 }[l.corners] || 12;
  const dotR = { circle: '50%', rounded: '28%', square: '8%' }[l.stamp] || '50%';
  const font = { serif: 'Georgia,serif', elegant: "'Palatino Linotype',Palatino,serif", bold: "'Arial Black',Arial,sans-serif", rounded: 'ui-rounded,system-ui,sans-serif', system: 'system-ui,sans-serif' }[l.font];
  return (
    <div className="overflow-hidden border" style={{ background: l.bg, borderRadius: R, borderColor: `${l.text}22`, fontFamily: font }}>
      <div className="px-2.5 py-2 text-[11px] leading-tight font-bold" style={{ background: l.hero, color: l.hero_text }}>{l.name}</div>
      <div className="p-2" style={{ background: l.card, color: l.text }}>
        {stamps ? (
          <div className="grid grid-cols-5 gap-1">{Array.from({ length: 10 }, (_, i) => <i key={i} className="block aspect-square" style={{ borderRadius: dotR, background: i < 6 ? l.color : 'transparent', border: `1.5px ${i < 6 ? 'solid' : 'dashed'} ${l.color}` }} />)}</div>
        ) : (
          <div className="flex justify-center gap-0.5 text-[15px] leading-none" style={{ color: '#f59e0b' }}>{'★★★★★'}</div>
        )}
        <div className="mt-1.5 h-4 text-center text-[9px] leading-4 font-bold text-white" style={{ background: l.color, borderRadius: R / 2 }}>{stamps ? 'Free meal' : 'Share on Google'}</div>
      </div>
    </div>
  );
}

export function LookPicker({ value, onPick, stamps = false, locked = false }) {
  const looks = useLooks();
  if (!looks.length) return null;
  return (
    <div>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-5">
        {looks.map((l) => {
          const on = value === l.key;
          return (
            <button key={l.key} type="button" disabled={locked} aria-pressed={on} title={l.blurb} onClick={() => onPick(l)} className={cn('relative cursor-pointer rounded-2xl p-1 text-left transition outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:cursor-not-allowed disabled:opacity-50', on ? 'ring-2 ring-primary' : 'hover:ring-1 hover:ring-border')}>
              <Swatch l={l} stamps={stamps} />
              <p className="mt-1.5 truncate px-1 text-xs text-muted-foreground">{l.blurb}</p>
              {on && <span className="absolute top-3 right-3 grid size-5 place-items-center rounded-full bg-primary text-white"><Check className="size-3" /></span>}
            </button>
          );
        })}
      </div>
    </div>
  );
}
