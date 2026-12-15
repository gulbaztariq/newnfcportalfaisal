import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { RotateCw, FlipHorizontal2, Maximize2, Minimize2, RotateCcw, ZoomIn, Crop } from 'lucide-react';
import { Dialog } from '@/components/ui/overlays';
import { Button } from '@/components/ui/primitives';
import { cn } from '@/lib/cn';

/*
 * Image editor shown after a photo is chosen, before it is uploaded: choose how the picture sits in its frame
 * (fill the frame = cover, or show the whole picture = contain), zoom, drag to move, rotate, flip, brightness and contrast.
 * `editImage(file, { aspect, round })` opens it from anywhere and resolves with the edited File (the original when skipped), or null when cancelled.
 */
let open = null;
export function editImage(file, opts = {}) {
  if (!file || !file.type || !/^image\/(png|jpe?g|webp)$/i.test(file.type) || !open) return Promise.resolve(file); // GIFs and anything else go up as they are
  return new Promise((resolve) => open({ file, opts, resolve }));
}
/** several pictures one after the other (a gallery): the ones the user cancels are left out */
export async function editMany(list, opts) {
  const out = [];
  for (const f of Array.from(list || [])) { const e = await editImage(f, opts); if (e) out.push(e); }
  return out;
}
/** "aspect-[3/1]", "aspect-video" or "aspect-square" (the classes the upload boxes use) as a width / height number */
export function aspectOf(cls) {
  if (typeof cls === 'number') return cls;
  const m = /aspect-\[(\d+(?:\.\d+)?)\/(\d+(?:\.\d+)?)\]/.exec(cls || '');
  if (m) return Number(m[1]) / Number(m[2]);
  if (/aspect-video/.test(cls || '')) return 16 / 9;
  if (/aspect-square/.test(cls || '')) return 1;
  return null;
}

const RATIOS = [['original', 'Original', null], ['1', '1:1', 1], ['4/3', '4:3', 4 / 3], ['16/9', '16:9', 16 / 9], ['3/1', 'Wide 3:1', 3], ['3/4', '3:4', 3 / 4]];
const MAX = 1920;

function load(file) {
  return new Promise((ok, no) => { const u = URL.createObjectURL(file); const i = new Image(); i.onload = () => ok({ img: i, url: u }); i.onerror = () => { URL.revokeObjectURL(u); no(new Error('load')); }; i.src = u; });
}

/** the picture turned and flipped, at its own size: cropping and drawing work from this */
function prepare(img, rot, flip) {
  const turned = rot % 180 !== 0;
  const c = document.createElement('canvas'); c.width = turned ? img.naturalHeight : img.naturalWidth; c.height = turned ? img.naturalWidth : img.naturalHeight;
  const x = c.getContext('2d');
  x.translate(c.width / 2, c.height / 2); x.rotate((rot * Math.PI) / 180); x.scale(flip ? -1 : 1, 1);
  x.drawImage(img, -img.naturalWidth / 2, -img.naturalHeight / 2);
  return c;
}
const FULL = { x: 0, y: 0, w: 1, h: 1 };
/** draws the (cropped) picture into the frame (W x H) with the current settings; the same code makes the preview and the saved file */
function draw(ctx, prep, crop, W, H, s) {
  ctx.clearRect(0, 0, W, H);
  const sx = crop.x * prep.width; const sy = crop.y * prep.height; const sw = crop.w * prep.width; const sh = crop.h * prep.height;
  const canFilter = 'filter' in ctx;
  const put = (scale, ox, oy, f) => {
    ctx.save();
    if (canFilter) ctx.filter = f || 'none';
    ctx.drawImage(prep, sx, sy, sw, sh, W / 2 + ox - (sw * scale) / 2, H / 2 + oy - (sh * scale) / 2, sw * scale, sh * scale);
    ctx.restore();
  };
  if (s.fit === 'contain' && s.bg === 'blur') put(Math.max(W / sw, H / sh) * 1.15, 0, 0, `blur(${Math.round(W / 28)}px) brightness(85%)`); // the picture again, big and blurred, behind it
  else if (s.fit === 'contain' && s.bg !== 'transparent') { ctx.fillStyle = s.bg; ctx.fillRect(0, 0, W, H); }
  const base = s.fit === 'contain' ? Math.min(W / sw, H / sh) : Math.max(W / sw, H / sh);
  put(base * s.zoom, s.x * W, s.y * H, canFilter ? `brightness(${s.bright}%) contrast(${s.contrast}%)` : 'none');
}

/** the crop box over the whole picture: drag it to move, drag a corner or an edge to resize */
function CropBox({ prep, crop, onChange, ratio }) {
  const box = useRef(null); const view = useRef(null); const drag = useRef(null);
  useEffect(() => { const c = view.current; if (!c) return; c.width = 640; c.height = Math.round((640 * prep.height) / prep.width); c.getContext('2d').drawImage(prep, 0, 0, c.width, c.height); }, [prep]);
  const MIN = 0.04;
  const down = (mode) => (e) => { e.stopPropagation(); drag.current = { mode, x: e.clientX, y: e.clientY, c: { ...crop } }; e.currentTarget.setPointerCapture(e.pointerId); };
  const move = (e) => {
    const d = drag.current; if (!d || !box.current) return;
    const r = box.current.getBoundingClientRect(); const dx = (e.clientX - d.x) / r.width; const dy = (e.clientY - d.y) / r.height; let { x, y, w, h } = d.c;
    if (d.mode === 'move') { x = Math.max(0, Math.min(1 - w, x + dx)); y = Math.max(0, Math.min(1 - h, y + dy)); }
    else {
      let x2 = x + w; let y2 = y + h;
      if (d.mode.includes('w')) x = Math.max(0, Math.min(x2 - MIN, x + dx));
      if (d.mode.includes('e')) x2 = Math.min(1, Math.max(x + MIN, x2 + dx));
      if (d.mode.includes('n')) y = Math.max(0, Math.min(y2 - MIN, y + dy));
      if (d.mode.includes('s')) y2 = Math.min(1, Math.max(y + MIN, y2 + dy));
      w = x2 - x; h = y2 - y;
      if (ratio) { // keep the shape: follow the width, fit the height inside the picture
        const want = (w * prep.width) / ratio / prep.height; // height as a fraction
        if (d.mode.includes('n')) y = Math.max(0, y2 - want); h = d.mode.includes('n') ? y2 - y : Math.min(want, 1 - y);
        if (h < want) w = (h * prep.height * ratio) / prep.width; // ran into the edge: shrink the width instead
        if (d.mode.includes('w')) x = x2 - w;
      }
    }
    onChange({ x, y, w, h });
  };
  const up = () => { drag.current = null; };
  const pct = (n) => `${n * 100}%`;
  const handles = [['nw', 0, 0], ['n', 0.5, 0], ['ne', 1, 0], ['e', 1, 0.5], ['se', 1, 1], ['s', 0.5, 1], ['sw', 0, 1], ['w', 0, 0.5]];
  const cur = { nw: 'nwse', se: 'nwse', ne: 'nesw', sw: 'nesw', n: 'ns', s: 'ns', e: 'ew', w: 'ew' };
  return (
    <div ref={box} className="relative w-full max-w-[28rem] touch-none select-none overflow-hidden rounded-xl" style={{ aspectRatio: prep.width / prep.height }} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
      <canvas ref={view} className="size-full" />
      <div className="absolute cursor-move border-2 border-white" style={{ left: pct(crop.x), top: pct(crop.y), width: pct(crop.w), height: pct(crop.h), boxShadow: '0 0 0 999px rgba(0,0,0,.55)' }} onPointerDown={down('move')}>
        <span className="pointer-events-none absolute inset-0 grid grid-cols-3 grid-rows-3 opacity-50">{Array.from({ length: 9 }).map((_, i) => <i key={i} className="border border-white/50" />)}</span>
        {handles.map(([k, hx, hy]) => <span key={k} onPointerDown={down(k)} className="absolute size-4 -translate-x-1/2 -translate-y-1/2 rounded-sm border-2 border-primary bg-white" style={{ left: pct(hx), top: pct(hy), cursor: `${cur[k]}-resize` }} />)}
      </div>
    </div>
  );
}

function Editor({ req, onClose }) {
  const { file, opts, resolve } = req;
  const lockedAspect = opts.aspect || null;
  const [src, setSrc] = useState(null);
  const [ratio, setRatio] = useState('original');
  const [s, setS] = useState({ fit: 'cover', zoom: 1, x: 0, y: 0, rot: 0, flip: false, bright: 100, contrast: 100, bg: '#ffffff' });
  const canvas = useRef(null); const frame = useRef(null); const drag = useRef(null);
  useEffect(() => { let url; load(file).then(({ img, url: u }) => { url = u; setSrc(img); }).catch(() => { resolve(file); onClose(); }); return () => url && URL.revokeObjectURL(url); }, []); // eslint-disable-line
  const [crop, setCrop] = useState(FULL); const [cropping, setCropping] = useState(false); const [draft, setDraft] = useState(FULL);
  const prep = useMemo(() => (src ? prepare(src, s.rot, s.flip) : null), [src, s.rot, s.flip]);
  const natural = prep ? (crop.w * prep.width) / (crop.h * prep.height) : 1;
  const aspect = lockedAspect || (RATIOS.find((r) => r[0] === ratio)?.[2] ?? natural);
  // a picture that is not the frame's shape starts as "show the whole picture" only if the user chooses it; the default fills the frame
  const set = (p) => setS((x) => ({ ...x, ...p }));
  const clamp = useCallback((x, y, st) => {
    if (!src) return { x, y };
    const W = 1000; const H = W / aspect;
    const iw = crop.w * prep.width; const ih = crop.h * prep.height;
    const base = st.fit === 'contain' ? Math.min(W / iw, H / ih) : Math.max(W / iw, H / ih); const w = iw * base * st.zoom; const h = ih * base * st.zoom;
    const lim = (size, frameSize) => (st.fit === 'cover' || size > frameSize ? Math.max(0, (size - frameSize) / 2) / frameSize : (frameSize - size) / 2 / frameSize);
    const mx = lim(w, W); const my = lim(h, H);
    return { x: Math.max(-mx, Math.min(mx, x)), y: Math.max(-my, Math.min(my, y)) };
  }, [src, prep, crop, aspect]);
  useEffect(() => { setS((x) => ({ ...x, ...clamp(x.x, x.y, x) })); }, [aspect, s.fit, s.zoom, s.rot, crop]); // eslint-disable-line
  useEffect(() => {
    if (!prep || !canvas.current || cropping) return;
    const c = canvas.current; const W = 640; const H = Math.round(W / aspect); c.width = W; c.height = H;
    draw(c.getContext('2d'), prep, crop, W, H, s);
  }, [prep, crop, s, aspect, cropping]);
  const down = (e) => { drag.current = { x: e.clientX, y: e.clientY, sx: s.x, sy: s.y }; e.currentTarget.setPointerCapture(e.pointerId); };
  const move = (e) => {
    const d = drag.current; if (!d || !frame.current) return;
    const r = frame.current.getBoundingClientRect();
    set(clamp(d.sx + (e.clientX - d.x) / r.width, d.sy + (e.clientY - d.y) / r.height, s));
  };
  const up = () => { drag.current = null; };
  const transparent = s.fit === 'contain' && s.bg === 'transparent';
  const save = async () => {
    const W = Math.min(MAX, Math.max(crop.w * prep.width, crop.h * prep.height)); // never bigger than needed
    const out = aspect >= 1 ? { w: W, h: Math.round(W / aspect) } : { w: Math.round(W * aspect), h: W };
    const c = document.createElement('canvas'); c.width = out.w; c.height = out.h;
    draw(c.getContext('2d'), prep, crop, out.w, out.h, s);
    const png = transparent || (/png/i.test(file.type) && s.fit === 'contain' && s.bg === 'transparent');
    const type = png ? 'image/png' : 'image/jpeg';
    const blob = await new Promise((ok) => c.toBlob(ok, type, 0.9));
    if (!blob) { resolve(file); onClose(); return; }
    const base = (file.name || 'photo').replace(/\.[^.]+$/, '');
    resolve(new File([blob], `${base}.${png ? 'png' : 'jpg'}`, { type }));
    onClose();
  };
  const cancel = () => { resolve(null); onClose(); };
  const useOriginal = () => { resolve(file); onClose(); };
  const changed = crop !== FULL || s.fit !== 'cover' || s.zoom !== 1 || s.rot || s.flip || s.bright !== 100 || s.contrast !== 100 || ratio !== 'original' || !!lockedAspect;
  const slider = (label, key, min, max, step, fmt) => (
    <label className="grid grid-cols-[5.5rem_minmax(0,1fr)_2.75rem] items-center gap-3 text-xs text-muted-foreground">
      {label}<input type="range" min={min} max={max} step={step} value={s[key]} onChange={(e) => set({ [key]: Number(e.target.value) })} className="accent-[var(--color-primary)]" />
      <span className="text-right tabular-nums">{fmt(s[key])}</span>
    </label>
  );
  return (
    <Dialog open onOpenChange={(o) => !o && cancel()} size="xl" title="Adjust your picture" description="Drag the picture to move it. Choose how it sits in the frame, then save."
      footer={<>
        <Button variant="ghost" onClick={cancel}>Cancel</Button>
        <Button variant="outline" onClick={useOriginal}>Use original</Button>
        <Button onClick={save} disabled={!src}>Save picture</Button>
      </>}>
      <div className="grid gap-5 md:grid-cols-[minmax(0,1fr)_16rem]">
        <div className="grid place-items-center rounded-2xl bg-[repeating-conic-gradient(#e5e7eb_0_25%,#f9fafb_0_50%)] bg-[length:16px_16px] p-3">
          {cropping && prep ? <CropBox prep={prep} crop={draft} onChange={setDraft} ratio={null} /> : (
          <div ref={frame} className="relative w-full max-w-[28rem] touch-none select-none overflow-hidden rounded-xl shadow-soft" style={{ aspectRatio: aspect, cursor: 'grab' }} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
              <canvas ref={canvas} className="size-full" />
              {opts.round && <div className="pointer-events-none absolute inset-0" style={{ boxShadow: '0 0 0 999px rgba(0,0,0,.45)', borderRadius: '50%' }} />}
            </div>
          )}
        </div>
        <div className="min-w-0 space-y-4">
          {cropping && (
            <div className="space-y-3">
              <p className="text-[13px] font-medium">Crop</p>
              <p className="text-xs text-muted-foreground">Drag the box to move it, drag a corner or an edge to resize it.</p>
              <div className="flex flex-wrap gap-2">
                <Button size="sm" onClick={() => { setCrop(draft); set({ x: 0, y: 0, zoom: 1 }); setCropping(false); }}>Apply crop</Button>
                <Button size="sm" variant="ghost" onClick={() => setCropping(false)}>Cancel</Button>
                <Button size="sm" variant="ghost" onClick={() => setDraft(FULL)}>Whole picture</Button>
              </div>
            </div>
          )}
          <div className={cropping ? 'hidden' : 'space-y-4'}>
          <div>
            <p className="mb-1.5 text-[13px] font-medium">How it sits</p>
            <div className="inline-flex rounded-xl bg-muted p-1">
              {[['cover', 'Fill frame', Maximize2], ['contain', 'Show all', Minimize2]].map(([k, l, I]) => (
                <button key={k} type="button" onClick={() => set({ fit: k, zoom: 1, x: 0, y: 0 })} className={cn('inline-flex cursor-pointer items-center gap-1.5 rounded-lg px-3 py-1 text-xs font-medium transition', s.fit === k ? 'bg-card text-foreground shadow-soft' : 'text-muted-foreground hover:text-foreground')}><I className="size-3.5" />{l}</button>
              ))}
            </div>
            <p className="mt-1.5 text-xs text-muted-foreground">{s.fit === 'cover' ? 'The picture fills the frame; the edges that do not fit are cropped.' : 'The whole picture is shown; the empty space gets a background.'}</p>
          </div>
          {s.fit === 'contain' && (
            <div>
              <p className="mb-1.5 text-[13px] font-medium">Background</p>
              <div className="flex flex-wrap gap-2">
                {[['#ffffff', 'White'], ['#000000', 'Black'], ['blur', 'Blurred'], ['transparent', 'None']].map(([k, l]) => (
                  <button key={k} type="button" onClick={() => set({ bg: k })} className={cn('cursor-pointer rounded-lg border px-2.5 py-1 text-xs font-medium', s.bg === k ? 'border-primary bg-primary-soft text-primary' : 'border-border hover:bg-muted')}>{l}</button>
                ))}
              </div>
            </div>
          )}
          {!lockedAspect && (
            <div>
              <p className="mb-1.5 text-[13px] font-medium">Shape</p>
              <div className="flex flex-wrap gap-2">
                {RATIOS.map(([k, l]) => <button key={k} type="button" onClick={() => { setRatio(k); set({ x: 0, y: 0 }); }} className={cn('cursor-pointer rounded-lg border px-2.5 py-1 text-xs font-medium', ratio === k ? 'border-primary bg-primary-soft text-primary' : 'border-border hover:bg-muted')}>{l}</button>)}
              </div>
            </div>
          )}
          <div className="space-y-2.5">
            {slider(<span className="flex items-center gap-1.5"><ZoomIn className="size-3.5" />Zoom</span>, 'zoom', s.fit === 'contain' ? 0.3 : 1, 4, 0.01, (n) => `${Math.round(n * 100)}%`)}
            {slider('Brightness', 'bright', 50, 150, 1, (n) => `${n}%`)}
            {slider('Contrast', 'contrast', 50, 150, 1, (n) => `${n}%`)}
          </div>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="outline" onClick={() => { setDraft(crop); setCropping(true); }}><Crop />Crop</Button>
            <Button size="sm" variant="outline" onClick={() => { setCrop(FULL); set({ rot: (s.rot + 90) % 360, x: 0, y: 0 }); }}><RotateCw />Rotate</Button>
            <Button size="sm" variant="outline" onClick={() => { setCrop(FULL); set({ flip: !s.flip }); }}><FlipHorizontal2 />Flip</Button>
            {changed && <Button size="sm" variant="ghost" onClick={() => { setS({ fit: 'cover', zoom: 1, x: 0, y: 0, rot: 0, flip: false, bright: 100, contrast: 100, bg: '#ffffff' }); setCrop(FULL); setRatio('original'); }}><RotateCcw />Reset</Button>}
          </div>
          </div>
        </div>
      </div>
    </Dialog>
  );
}

/** mounted once in the app: shows the editor for whoever called editImage() */
export function ImageEditorHost() {
  const [req, setReq] = useState(null);
  useEffect(() => { open = (r) => setReq((cur) => { cur?.resolve(null); return r; }); return () => { open = null; }; }, []);
  return req ? <Editor key={req.file.name + req.file.size + req.file.lastModified} req={req} onClose={() => setReq(null)} /> : null;
}
