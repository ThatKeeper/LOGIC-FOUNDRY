import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode, type ButtonHTMLAttributes } from 'react';
import { GLYPHS, type IconName } from './icons';
import { act, useStore } from './store';
import { audio } from '../platform/audio';
import { drawComp } from '../render/scene';
import { g2d, U } from '../render/pixel';
import { boxOf, compShape, makeComp, type CustomDef } from '../core/project/model';

/** Dibuja el icono como SVG de rectángulos para que siempre caiga en píxeles enteros. */
export function Icon({ n, s = 2 }: { n: IconName; s?: number }) {
  const rows = GLYPHS[n], r: string[] = []; rows.forEach((v, y) => { for (let x = 0; x < 9; x++) if ((v >> (8 - x)) & 1) { let e = x; while (e < 8 && (v >> (7 - e)) & 1) e++; r.push(`M${x} ${y}h${e - x + 1}v1H${x}z`); x = e; } });
  return <svg className="icon" width={9 * s} height={9 * s} viewBox="0 0 9 9" shapeRendering="crispEdges" aria-hidden><path d={r.join('')} fill="currentColor" /></svg>;
}
type KeyProps = ButtonHTMLAttributes<HTMLButtonElement> & { icon?: IconName; on?: boolean; tone?: 'go' | 'warn' | 'bad'; small?: boolean; tip?: string; quiet?: boolean };
/** Tecla mecánica: el botón de toda la interfaz. */
export function Key({ icon, on, tone, small, tip, quiet, children, className = '', onClick, ...p }: KeyProps) {
  return <button type="button" className={`key ${small ? 'sm' : ''} ${tone ?? ''} ${on ? 'on' : ''} ${children ? '' : 'sq'} ${className}`} title={tip} aria-label={children ? undefined : tip} aria-pressed={on} onClick={e => { if (!quiet) audio.play('click'); onClick?.(e); }} {...p}>{icon && <Icon n={icon} s={small ? 1.5 : 2} />}{children && <span>{children}</span>}</button>;
}
/** Etiqueta de cinta rotulada en relieve. */
export const Tape = ({ children, c = 'teal' }: { children: ReactNode; c?: 'teal' | 'red' | 'black' | 'amber' }) => <span className={`tape ${c}`}>{children}</span>;
export function Panel({ title, children, className = '', right, tape, style }: { title?: ReactNode; children?: ReactNode; className?: string; right?: ReactNode; tape?: 'teal' | 'red' | 'black' | 'amber'; style?: CSSProperties }) {
  return <section className={`panel ${className}`} style={style}>{title !== undefined && <header><h2><Tape c={tape}>{title}</Tape></h2>{right}</header>}<div className="body">{children}</div></section>;
}
export const Lamp = ({ on, c = 'on', blink }: { on: boolean; c?: 'on' | 'accent' | 'bad'; blink?: boolean }) => <i className={`lamp ${on ? c : ''} ${on && blink ? 'blink' : ''}`} aria-hidden />;
export function Toggle({ v, set, label }: { v: boolean; set: (v: boolean) => void; label: ReactNode }) { return <button type="button" className="toggle" role="switch" aria-checked={v} onClick={() => { audio.play(v ? 'switchOff' : 'switchOn'); set(!v); }}><i className={v ? 'on' : ''}><b /></i><span>{label}</span></button>; }
export function Slider({ v, set, min, max, step = 1, label, fmt }: { v: number; set: (v: number) => void; min: number; max: number; step?: number; label: string; fmt?: (v: number) => string }) { return <label className="slider"><span>{label}<b>{fmt ? fmt(v) : v}</b></span><input type="range" value={v} min={min} max={max} step={step} onChange={e => set(+e.target.value)} /></label>; }
/** Número con validación al salir del campo: nunca deja un valor fuera de rango. */
export function Num({ v, set, min = -Infinity, max = Infinity, int, unit, label }: { v: number; set: (v: number) => void; min?: number; max?: number; int?: boolean; unit?: string; label?: string }) {
  const [t, setT] = useState<string | null>(null); const done = () => { if (t === null) return; const s = t.trim().toLowerCase().replace(',', '.'), m = /^(0x[0-9a-f]+|0b[01]+|-?[\d.]+(?:e-?\d+)?)\s*([kmu]?)$/.exec(s), mul = m ? ({ k: 1e3, m: t.trim().endsWith('M') ? 1e6 : 1e-3, u: 1e-6 } as Record<string, number>)[m[2]] ?? 1 : 1; let n = m ? Number(m[1]) * mul : NaN; if (Number.isFinite(n)) { n = Math.min(max, Math.max(min, int ? Math.round(n) : n)); if (n !== v) set(n); } setT(null); };
  return <span className="num"><input aria-label={label} value={t ?? String(+v.toPrecision(9))} onChange={e => setT(e.target.value)} onFocus={e => e.target.select()} onBlur={done} onKeyDown={e => { if (e.key === 'Enter') { done(); (e.target as HTMLElement).blur(); } if (e.key === 'Escape') { setT(null); e.stopPropagation(); } if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { e.preventDefault(); const d = (e.key === 'ArrowUp' ? 1 : -1) * (e.shiftKey ? 10 : 1); set(Math.min(max, Math.max(min, v + d))); setT(null); } }} />{unit && <em>{unit}</em>}</span>;
}
/** Texto que se confirma al salir o con Intro. */
export function Txt({ v, set, label, long, ph }: { v: string; set: (v: string) => void; label?: string; long?: boolean; ph?: string }) { const [t, setT] = useState(v); useEffect(() => setT(v), [v]); const p = { 'aria-label': label, value: t, placeholder: ph, onChange: (e: any) => setT(e.target.value), onBlur: () => t !== v && set(t) }; return long ? <textarea {...p} rows={3} /> : <input {...p} onKeyDown={e => { if (e.key === 'Enter') (e.target as HTMLElement).blur(); }} />; }
export const Sel = <T extends string | number>({ v, set, opts, label }: { v: T; set: (v: T) => void; opts: [T, string][]; label?: string }) => <select aria-label={label} value={String(v)} onChange={e => { audio.play('click'); set(opts.find(o => String(o[0]) === e.target.value)![0]); }}>{opts.map(([a, l]) => <option key={a} value={a}>{l}</option>)}</select>;
export const Row = ({ l, children }: { l: ReactNode; children: ReactNode }) => <div className="row"><span>{l}</span><div>{children}</div></div>;
export const Empty = ({ icon, children }: { icon?: IconName; children: ReactNode }) => <div className="empty">{icon && <Icon n={icon} s={3} />}<p>{children}</p></div>;

/** Lienzo de píxeles que se redibuja con la función dada. */
export function Pix({ w, h, s = 2, draw, deps, live, className, label, fill }: { w: number; h: number; s?: number; draw: (g: CanvasRenderingContext2D, t: number) => void; deps?: any[]; live?: boolean; className?: string; label?: string; fill?: boolean }) {
  const r = useRef<HTMLCanvasElement>(null), f = useRef(draw); f.current = draw;
  const paint = (t: number) => { const c = r.current; if (!c) return; const g = g2d(c); g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, w, h); f.current(g, t); };
  useLayoutEffect(() => { paint(performance.now()); }, deps ? [...deps, w, h] : undefined);
  useEffect(() => { if (!live) return; let id = 0, last = 0; const k = (t: number) => { id = requestAnimationFrame(k); if (t - last > 40) { last = t; paint(t); } }; id = requestAnimationFrame(k); return () => cancelAnimationFrame(id); }, [live, w, h]);
  return <canvas ref={r} width={w} height={h} className={`pix ${className ?? ''}`} style={fill ? { width: '100%' } : { width: w * s, height: h * s }} role={label ? 'img' : undefined} aria-label={label} />;
}
/** Sprite de un componente tal como se ve en la mesa, ajustado a un recuadro. */
export function Sprite({ kind, props, customs, max = 88, s = 1 }: { kind: string; props?: any; customs?: Record<string, CustomDef>; max?: number; s?: number }) {
  const cs = customs ?? {}, k = makeComp(kind, 0, 0, cs, props, 'sprite'), b = boxOf(k, compShape(k, cs)), w = b.w * U + 24, h = b.h * U + 24, fit = Math.min(s, max / w, max / h), z = fit >= 1 ? Math.floor(fit) : fit;
  return <Pix w={w} h={h} s={z} deps={[kind, JSON.stringify(props ?? 0), cs]} draw={g => { g.translate(12, 12); drawComp(g, k, cs); }} />;
}
export function DialogHost() {
  const d = useStore(s => s.dialog), [v, setV] = useState<Record<string, string>>({}), ref = useRef<HTMLFormElement>(null);
  useEffect(() => { if (d) { setV(Object.fromEntries((d.fields ?? []).map(f => [f.key, f.value]))); setTimeout(() => ref.current?.querySelector<HTMLElement>('input,textarea,button.go,button.bad')?.focus(), 0); } }, [d]);
  if (!d) return null; const close = () => useStore.setState({ dialog: null });
  return <div className="veil" onPointerDown={e => e.target === e.currentTarget && close()} onKeyDown={e => { if (e.key === 'Escape') { e.stopPropagation(); close(); } }}><form ref={ref} className="panel dialog" role="dialog" aria-modal aria-label={d.title} onSubmit={e => { e.preventDefault(); close(); d.run(v); }}>
    <header><h2><Tape c={d.danger ? 'red' : 'teal'}>{d.title}</Tape></h2></header><div className="body">{d.body && <p>{d.body}</p>}{d.fields?.map(f => <label key={f.key} className="field"><span>{f.label}</span>{f.long ? <textarea rows={3} value={v[f.key] ?? ''} onChange={e => setV({ ...v, [f.key]: e.target.value })} /> : <input value={v[f.key] ?? ''} onChange={e => setV({ ...v, [f.key]: e.target.value })} />}</label>)}
      <div className="btns"><Key onClick={close}>Cancelar</Key><Key type="submit" tone={d.danger ? 'bad' : 'go'}>{d.ok}</Key></div></div></form></div>;
}
export const askNew = () => act.ask({ title: 'Circuito nuevo', fields: [{ key: 'name', label: 'Nombre', value: 'Circuito sin título' }], ok: 'Crear circuito', run: v => void act.create(v.name.trim() || 'Circuito sin título') });
export const when = (iso: string | null) => (!iso ? '' : new Date(iso).toLocaleString('es', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }));
export const simTime = (ns: number) => (ns < 1e3 ? `${ns.toFixed(0)} ns` : ns < 1e6 ? `${(ns / 1e3).toFixed(2)} µs` : ns < 1e9 ? `${(ns / 1e6).toFixed(3)} ms` : `${(ns / 1e9).toFixed(3)} s`);
