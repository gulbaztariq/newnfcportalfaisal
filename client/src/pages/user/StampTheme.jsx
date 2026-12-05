/* Stamp cards: the owner designs the customer card — colours, font, corners, stamp shape and the order of the sections (drag and drop). */
import { useState } from 'react';
import { Gift, GripVertical, Eye, EyeOff, ChevronUp, ChevronDown, RotateCcw, Palette, Lock } from 'lucide-react';
import { Card, CardHeader, CardBody, ColorInput, Button } from '@/components/ui';
import { Link } from 'react-router-dom';

/* same choices as server/src/services/stamps.js (THEME_*, SECTIONS) */
export const FONTS = {
  default: { name: 'Design default', css: "system-ui,-apple-system,'Segoe UI',Roboto,sans-serif" },
  system: { name: 'Modern', css: "system-ui,-apple-system,'Segoe UI',Roboto,sans-serif" },
  rounded: { name: 'Friendly', css: "ui-rounded,'Nunito','Trebuchet MS',system-ui,sans-serif" },
  serif: { name: 'Classic serif', css: "Georgia,'Times New Roman',serif" },
  elegant: { name: 'Elegant', css: "'Palatino Linotype',Palatino,'Book Antiqua',Georgia,serif" },
  bold: { name: 'Bold', css: "'Arial Black','Helvetica Neue',Arial,sans-serif" },
  mono: { name: 'Typewriter', css: 'ui-monospace,SFMono-Regular,Menlo,Consolas,monospace' },
};
const CORNERS = { default: ['Design default', '26px'], sharp: ['Sharp', '6px'], soft: ['Soft', '16px'], round: ['Round', '26px'] };
const STAMPS = { default: ['Design default', null], circle: ['Circle', '50%'], rounded: ['Rounded', '28%'], square: ['Square', '8%'] };
export const SECTIONS = {
  reward: 'Your reward', stamps: 'Stamp grid (always shown)', nearby: 'Nearby reminder', who: 'Customer and rewards used', rules: 'Programme rules', terms: 'Terms', info: 'Contact details and feedback',
};
export const defaultTheme = () => ({ bg: null, card: null, text: null, hero: null, hero_text: null, font: 'default', corners: 'default', stamp: 'default', sections: Object.keys(SECTIONS).map((id) => ({ id, show: true })) });
export const themeOf = (t) => {
  const d = defaultTheme(); if (!t) return d;
  const have = new Set((t.sections || []).map((s) => s.id));
  return { ...d, ...t, sections: [...(t.sections || []).filter((s) => SECTIONS[s.id]), ...d.sections.filter((s) => !have.has(s.id))] };
};

const Pick = ({ value, onChange, options, render }) => (
  <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
    {Object.entries(options).map(([k, o]) => (
      <button key={k} type="button" aria-pressed={value === k} onClick={() => onChange(k)}
        className={`cursor-pointer rounded-xl border-2 px-2 py-2 text-center text-xs font-medium transition ${value === k ? 'border-primary bg-primary/5' : 'border-border hover:border-primary/40'}`}>{render(k, o)}</button>
    ))}
  </div>
);

function Preview({ t, color, shape, required = 8 }) {
  const bg = t.bg || '#f6f4f1'; const card = t.card || '#ffffff'; const tx = t.text || '#1c1917';
  const rad = CORNERS[t.corners][1]; const dot = t.stamp === 'default' ? shape : STAMPS[t.stamp][1];
  const muted = `color-mix(in srgb, ${tx} 62%, ${card})`; const line = `color-mix(in srgb, ${tx} 16%, ${card})`;
  const blocks = {
    reward: <div key="reward" className="flex items-center gap-2 rounded-lg p-2" style={{ background: `color-mix(in srgb, ${color} 10%, transparent)` }}><Gift className="size-4" style={{ color }} /><div><div className="text-[9px] uppercase" style={{ color: muted }}>Your reward</div><b className="text-xs">Free coffee</b></div></div>,
    stamps: <div key="stamps"><div className="grid grid-cols-4 gap-1.5">{Array.from({ length: Math.min(required, 8) }, (_, i) => <span key={i} className="aspect-square" style={{ borderRadius: dot, background: i < 3 ? color : 'transparent', border: `2px ${i < 3 ? 'solid' : 'dashed'} ${i < 3 ? color : `color-mix(in srgb, ${color} 45%, ${line})`}` }} />)}</div><div className="mt-1 text-[10px]" style={{ color: muted }}><b style={{ color: tx }}>3</b> of {required} stamps</div></div>,
    nearby: <div key="nearby" className="rounded-lg p-2 text-[10px]" style={{ background: `color-mix(in srgb, ${color} 12%, transparent)` }}>Remind me when I'm near</div>,
    who: <div key="who" className="flex justify-between border-t pt-1.5 text-[10px]" style={{ borderColor: line, color: muted }}><span>Customer name</span><span>Rewards used <b style={{ color: tx }}>1</b></span></div>,
    rules: <div key="rules" className="text-[10px]" style={{ color: muted }}>Earn a stamp with any coffee</div>,
    terms: <div key="terms" className="text-[9px]" style={{ color: muted }}>Show this card when you pay.</div>,
    info: <div key="info" className="rounded-lg border p-2 text-[10px]" style={{ borderColor: line, color: muted }}>Open 9am to 10pm · Call us</div>,
  };
  return (
    <div className="mx-auto w-full max-w-[240px] overflow-hidden rounded-[22px] border p-2.5 shadow-sm" style={{ background: bg, color: tx, fontFamily: FONTS[t.font].css }}>
      <div className="px-3 py-3 text-center" style={{ background: t.hero || color, color: t.hero_text || '#fff', borderRadius: `${rad} ${rad} 0 0` }}><b className="text-sm">Your cafe</b><div className="text-[10px] opacity-90">Every 8th coffee is on us</div></div>
      <div className="space-y-2.5 border p-3" style={{ background: card, borderColor: line, borderRadius: `0 0 ${rad} ${rad}` }}>
        {t.sections.filter((s) => s.show).map((s) => blocks[s.id])}
      </div>
    </div>
  );
}

export default function StampTheme({ value, onChange, color, shape = '50%', branding = true }) {
  const t = themeOf(value); const set = (k, v) => onChange({ ...t, [k]: v });
  const [drag, setDrag] = useState(null); const [over, setOver] = useState(null);
  const move = (from, to) => { if (from === to || to < 0 || to >= t.sections.length) return; const a = [...t.sections]; const [x] = a.splice(from, 1); a.splice(to, 0, x); set('sections', a); };
  const toggle = (i) => set('sections', t.sections.map((s, j) => (j === i ? { ...s, show: !s.show } : s)));
  const colour = (k, label, def) => (
    <div>
      <ColorInput label={label} value={t[k] || ''} onChange={(c) => set(k, c || null)} />
      <button type="button" onClick={() => set(k, null)} className={`mt-1 cursor-pointer text-xs text-muted-foreground underline ${t[k] ? '' : 'invisible'}`}>Use the design colour ({def})</button>
    </div>
  );
  return (
    <Card>
      <CardHeader icon={Palette} title="Card look" description="Colours, font and the order of the sections on your customers' card"
        actions={branding ? <Button type="button" variant="outline" size="sm" onClick={() => onChange(defaultTheme())}><RotateCcw className="size-3.5" /> Reset</Button> : null} />
      <CardBody>
        {!branding && <p className="mb-4 flex items-center gap-2 rounded-xl bg-muted p-3 text-sm text-muted-foreground"><Lock className="size-4" /> Custom card looks are not in your plan. <Link to="/user/plans?kind=loyalty" className="font-semibold text-primary underline">See loyalty plans</Link></p>}
        <fieldset disabled={!branding} className={`grid gap-6 lg:grid-cols-[1fr_250px] ${branding ? '' : 'pointer-events-none opacity-50'}`}>
          <div className="space-y-6">
            <div className="grid gap-4 sm:grid-cols-2">
              {colour('bg', 'Page background', 'light')}
              {colour('card', 'Card background', 'white')}
              {colour('text', 'Text colour', 'dark')}
              {colour('hero', 'Banner colour', 'card colour')}
              {colour('hero_text', 'Banner text', 'white')}
            </div>
            <div><p className="mb-2 text-sm font-medium">Font</p><Pick value={t.font} onChange={(v) => set('font', v)} options={FONTS} render={(k, o) => <><span className="block text-lg leading-tight" style={{ fontFamily: o.css }}>Aa</span>{o.name}</>} /></div>
            <div><p className="mb-2 text-sm font-medium">Corners</p><Pick value={t.corners} onChange={(v) => set('corners', v)} options={CORNERS} render={(k, o) => o[0]} /></div>
            <div><p className="mb-2 text-sm font-medium">Stamp shape</p><Pick value={t.stamp} onChange={(v) => set('stamp', v)} options={STAMPS} render={(k, o) => o[0]} /></div>
            <div>
              <p className="mb-1 text-sm font-medium">Sections</p>
              <p className="mb-2 text-xs text-muted-foreground">Drag to reorder, or use the arrows. The eye hides a section from the card.</p>
              <ul className="space-y-1.5">
                {t.sections.map((s, i) => (
                  <li key={s.id} draggable onDragStart={(e) => { setDrag(i); e.dataTransfer.effectAllowed = 'move'; try { e.dataTransfer.setData('text/plain', s.id); } catch { /* old browsers */ } }}
                    onDragOver={(e) => { e.preventDefault(); setOver(i); }} onDragEnd={() => { setDrag(null); setOver(null); }}
                    onDrop={(e) => { e.preventDefault(); if (drag !== null) move(drag, i); setDrag(null); setOver(null); }}
                    className={`flex items-center gap-2 rounded-xl border bg-card px-2 py-2 text-sm transition ${over === i && drag !== i ? 'border-primary bg-primary/5' : 'border-border'} ${drag === i ? 'opacity-50' : ''} ${s.show ? '' : 'text-muted-foreground'}`}>
                    <GripVertical className="size-4 shrink-0 cursor-grab text-muted-foreground" aria-hidden="true" />
                    <span className="flex-1">{SECTIONS[s.id]}</span>
                    <button type="button" aria-label="Move up" disabled={i === 0} onClick={() => move(i, i - 1)} className="cursor-pointer rounded p-1 hover:bg-muted disabled:opacity-30"><ChevronUp className="size-4" /></button>
                    <button type="button" aria-label="Move down" disabled={i === t.sections.length - 1} onClick={() => move(i, i + 1)} className="cursor-pointer rounded p-1 hover:bg-muted disabled:opacity-30"><ChevronDown className="size-4" /></button>
                    <button type="button" aria-label={s.show ? `Hide ${SECTIONS[s.id]}` : `Show ${SECTIONS[s.id]}`} disabled={s.id === 'stamps'} onClick={() => toggle(i)} className="cursor-pointer rounded p-1 hover:bg-muted disabled:opacity-30">{s.show ? <Eye className="size-4" /> : <EyeOff className="size-4" />}</button>
                  </li>
                ))}
              </ul>
            </div>
          </div>
          <div className="lg:sticky lg:top-20 lg:self-start"><p className="mb-2 text-center text-xs font-medium text-muted-foreground">Preview</p><Preview t={t} color={color} shape={shape} /></div>
        </fieldset>
      </CardBody>
    </Card>
  );
}
