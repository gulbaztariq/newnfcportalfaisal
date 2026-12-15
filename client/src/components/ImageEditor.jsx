import { useCallback, useEffect, useRef, useState } from 'react';
import { RotateCw, FlipHorizontal2, Maximize2, Minimize2, RotateCcw, ZoomIn } from 'lucide-react';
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

/** draws the picture into the frame (W x H) with the current settings; the same code makes the preview and the saved file */
function draw(ctx, img, W, H, s) {
  ctx.clearRect(0, 0, W, H);
  const rot = s.rot % 180 !== 0;
  const iw = rot ? img.naturalHeight : img.naturalWidth; const ih = rot ? img.naturalWidth : img.naturalHeight; // size after turning
  const filter = `brightness(${s.bright}%) contrast(${s.contrast}%)`;
  const canFilter = 'filter' in ctx;
  const put = (scale, ox, oy, f) => {
    ctx.save();
    if (canFilter) ctx.filter = f || 'none';
    ctx.translate(W / 2 + ox, H / 2 + oy); ctx.rotate((s.rot * Math.PI) / 180); ctx.scale(s.flip ? -scale : scale, scale);
    ctx.drawImage(img, -img.naturalWidth / 2, -img.naturalHeight / 2); ctx.restore();
  };
  if (s.fit === 'contain' && s.bg === 'blur') { // the picture again, big and blurred, behind it
    const big = Math.max(W / iw, H / ih) * 1.15;
    put(big, 0, 0, `blur(${Math.round(W / 28)}px) brightness(85%)`);
  } else if (s.fit === 'contain' && s.bg !== 'transparent') { ctx.fillStyle = s.bg; ctx.fillRect(0, 0, W, H); }
  const base = s.fit === 'contain' ? Math.min(W / iw, H / ih) : Math.max(W / iw, H / ih);
  const scale = base * s.zoom;
  put(scale, s.x * W, s.y * H, canFilter ? filter : 'none');
  return { iw: iw * scale, ih: ih * scale };
}

function Editor({ req, onClose }) {
  const { file, opts, resolve } = req;
  const lockedAspect = opts.aspect || null;
  const [src, setSrc] = useState(null);
  const [ratio, setRatio] = useState('original');
  const [s, setS] = useState({ fit: 'cover', zoom: 1, x: 0, y: 0, rot: 0, flip: false, bright: 100, contrast: 100, bg: '#ffffff' });
  const canvas = useRef(null); const frame = useRef(null); const drag = useRef(null);
  useEffect(() => { let url; load(file).then(({ img, url: u }) => { url = u; setSrc(img); }).catch(() => { resolve(file); onClose(); }); return () => url && URL.revokeObjectURL(url); }, []); // eslint-disable-line
  const rotated = s.rot % 180 !== 0;
  const natural = src ? (rotated ? src.naturalHeight / src.naturalWidth : src.naturalWidth / src.naturalHeight) : 1;
  const aspect = lockedAspect || (RATIOS.find((r) => r[0] === ratio)?.[2] ?? natural);
  // a picture that is not the frame's shape starts as "show the whole picture" only if the user chooses it; the default fills the frame
  const set = (p) => setS((x) => ({ ...x, ...p }));
  const clamp = useCallback((x, y, st) => {
    if (!src) return { x, y };
    const W = 1000; const H = W / aspect; const rot = st.rot % 180 !== 0;
    const iw = rot ? src.naturalHeight : src.naturalWidth; const ih = rot ? src.naturalWidth : src.naturalHeight;
    const base = st.fit === 'contain' ? Math.min(W / iw, H / ih) : Math.max(W / iw, H / ih); const w = iw * base * st.zoom; const h = ih * base * st.zoom;
    const lim = (size, frameSize) => (st.fit === 'cover' || size > frameSize ? Math.max(0, (size - frameSize) / 2) / frameSize : (frameSize - size) / 2 / frameSize);
    const mx = lim(w, W); const my = lim(h, H);
    return { x: Math.max(-mx, Math.min(mx, x)), y: Math.max(-my, Math.min(my, y)) };
  }, [src, aspect]);
  useEffect(() => { setS((x) => ({ ...x, ...clamp(x.x, x.y, x) })); }, [aspect, s.fit, s.zoom, s.rot]); // eslint-disable-line
  useEffect(() => {
    if (!src || !canvas.current) return;
    const c = canvas.current; const W = 640; const H = Math.round(W / aspect); c.width = W; c.height = H;
    draw(c.getContext('2d'), src, W, H, s);
  }, [src, s, aspect]);
  const down = (e) => { drag.current = { x: e.clientX, y: e.clientY, sx: s.x, sy: s.y }; e.currentTarget.setPointerCapture(e.pointerId); };
  const move = (e) => {
    const d = drag.current; if (!d || !frame.current) return;
    const r = frame.current.getBoundingClientRect();
    set(clamp(d.sx + (e.clientX - d.x) / r.width, d.sy + (e.clientY - d.y) / r.height, s));
  };
  const up = () => { drag.current = null; };
  const transparent = s.fit === 'contain' && s.bg === 'transparent';
  const save = async () => {
    const W = Math.min(MAX, Math.max(src.naturalWidth, src.naturalHeight)); // never bigger than needed
    const out = aspect >= 1 ? { w: W, h: Math.round(W / aspect) } : { w: Math.round(W * aspect), h: W };
    const c = document.createElement('canvas'); c.width = out.w; c.height = out.h;
    draw(c.getContext('2d'), src, out.w, out.h, s);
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
  const changed = s.fit !== 'cover' || s.zoom !== 1 || s.rot || s.flip || s.bright !== 100 || s.contrast !== 100 || ratio !== 'original' || !!lockedAspect;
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
          <div ref={frame} className="relative w-full max-w-[28rem] touch-none select-none overflow-hidden rounded-xl shadow-soft" style={{ aspectRatio: aspect, cursor: 'grab' }} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
            <canvas ref={canvas} className="size-full" />
            {opts.round && <div className="pointer-events-none absolute inset-0" style={{ boxShadow: '0 0 0 999px rgba(0,0,0,.45)', borderRadius: '50%' }} />}
          </div>
        </div>
        <div className="min-w-0 space-y-4">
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
            <Button size="sm" variant="outline" onClick={() => set({ rot: (s.rot + 90) % 360, x: 0, y: 0 })}><RotateCw />Rotate</Button>
            <Button size="sm" variant="outline" onClick={() => set({ flip: !s.flip })}><FlipHorizontal2 />Flip</Button>
            {changed && <Button size="sm" variant="ghost" onClick={() => { setS({ fit: 'cover', zoom: 1, x: 0, y: 0, rot: 0, flip: false, bright: 100, contrast: 100, bg: '#ffffff' }); setRatio('original'); }}><RotateCcw />Reset</Button>}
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
