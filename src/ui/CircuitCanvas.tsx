import { useEffect, useRef } from 'react';
import { SceneRenderer, type Ghost, type ProbeMark, type Scene } from '../render/scene';
import { g2d, U } from '../render/pixel';
import { boxOf, compShape, isCustom, makeComp, pinPos, uid, type Circuit, type End } from '../core/project/model';
import { addComp, boundsOf, connect, expandGroups, hitComp, hitPin, moveComps, splitWire } from '../core/editor/ops';
import { distTo, routeEnds, routeWire, type Pt } from '../core/editor/route';
import { act, currentCircuit, toast, useStore } from './store';
import { lookOf } from './settings';
import { rt } from './runtime';
import { press, wheelOn } from './interact';
import { audio } from '../platform/audio';

export const ZOOMS = [0.25, 0.5, 1, 2, 3, 4, 5];
export const PROBE_COLORS = ['#ffd23e', '#4ad8ff', '#ff7ad0', '#8dff6a', '#ff9a4a', '#b99aff', '#ffffff', '#6affd8'];
interface View { cam: Pt; w?: number; h?: number; zoom: number }
const views = new Map<string, View>();
/** Acciones del lienzo visible, para botones y atajos externos. */
export const canvasApi: { fit(): void; zoom(d: number): void; center(): Pt; focus(ids: string[]): void; rotateGhost(): boolean; cancel(): boolean; /** Celda a coordenadas de la ventana. */ screen(x: number, y: number): Pt; pin(id: string, t: string): Pt; box(id: string): { x: number; y: number; w: number; h: number } } = { fit() {}, zoom() {}, center: () => ({ x: 0, y: 0 }), focus() {}, rotateGhost: () => false, cancel: () => false, screen: (x, y) => ({ x, y }), pin: () => ({ x: 0, y: 0 }), box: () => ({ x: 0, y: 0, w: 0, h: 0 }) };

type Drag = { k: 'pan'; x: number; y: number; cam: Pt } | { k: 'box'; a: Pt; b: Pt; add: Set<string> } | { k: 'move'; a: Pt; base: Circuit; ids: Set<string>; moved: boolean; dx: number; dy: number; copy: boolean } | { k: 'wire'; from: End; at: Pt; side: any; pts: Pt[]; sticky: boolean; x0: number; y0: number; base: Circuit | null } | { k: 'bend'; id: string; i: number; base: Circuit; moved: boolean };

export function CircuitCanvas({ mode }: { mode: 'edit' | 'run' }) {
  const host = useRef<HTMLDivElement>(null), cv = useRef<HTMLCanvasElement>(null), tip = useRef<HTMLDivElement>(null);
  const modeRef = useRef(mode); modeRef.current = mode;
  useEffect(() => {
    const c = cv.current!, h = host.current!, R = new SceneRenderer(); let raf = 0, drag: Drag | null = null, release: (() => void) | null = null, mouse: Pt = { x: 0, y: 0 }, inside = false, hover: string | null = null, rot: 0 | 1 | 2 | 3 = 0, cw = 0, ch = 0, ghost: Ghost = {}, lastFrame = 0, sigs: any[] = [], shift = false;
    const S = () => useStore.getState(), key = () => { const s = S(); return (s.project?.id ?? '') + (s.editDef ?? ''); }, circ = () => currentCircuit()!, cust = () => S().project?.customs ?? {};
    const view = (): View => { let v = views.get(key()); if (!v) { views.set(key(), v = { cam: { x: 0, y: 0 }, zoom: S().settings.defaultZoom, w: cw, h: ch }); fit(v); shown = key(); } return v; };
    let shown = '';
    /** Conserva el centro si cambia el tamaño. Al entrar en una sala de otro tamaño, vuelve a encajar el circuito. */
    const size = () => { const w = h.clientWidth, t = h.clientHeight; if (!w) return; const v = views.get(key()); cw = w; ch = t; if (v?.w && (v.w !== w || v.h !== t)) { if (shown !== key() && Object.keys(circ().comps).length) fit(v); else { v.cam = { x: v.cam.x - (w - v.w) / 2 / v.zoom, y: v.cam.y - (t - v.h!) / 2 / v.zoom }; } } if (v) { v.w = w; v.h = t; shown = key(); } };
    const local = (e: { clientX: number; clientY: number }): Pt => { const r = c.getBoundingClientRect(), k = h.clientWidth / (h.getBoundingClientRect().width || 1); return { x: (e.clientX - r.left) * k, y: (e.clientY - r.top) * k }; };
    const world = (p: Pt): Pt => { const v = view(); return { x: (v.cam.x + p.x / v.zoom) / U, y: (v.cam.y + p.y / v.zoom) / U }; };
    const snap = (p: Pt): Pt => { const g = S().settings.gridStep; return { x: Math.round(p.x / g) * g, y: Math.round(p.y / g) * g }; };
    const fit = (v: View, ids?: string[]) => { const q = currentCircuit(); if (!q || !cw) return; const list = ids?.filter(i => q.comps[i]) ?? Object.keys(q.comps); if (!list.length) { v.zoom = S().settings.defaultZoom; v.cam = { x: -cw / v.zoom / 2, y: -ch / v.zoom / 2 }; return; } const pad = mode === 'edit' ? 56 : 0, b = boundsOf(q, list, cust())!, w = (b.w + 4) * U, hh = (b.h + 5) * U; v.zoom = Math.min(ids ? 3 : 4, [...ZOOMS].reverse().find(z => w * z <= cw - pad && hh * z <= ch) ?? ZOOMS[0]); v.cam = { x: (b.x + b.w / 2) * U - (cw + pad) / v.zoom / 2, y: (b.y + b.h / 2) * U - ch / v.zoom / 2 }; };
    const zoomAt = (d: number, p: Pt) => { const v = view(), i = ZOOMS.indexOf(v.zoom), z = ZOOMS[Math.max(0, Math.min(ZOOMS.length - 1, (i < 0 ? 3 : i) + d))]; if (z === v.zoom) return; v.cam = { x: v.cam.x + p.x / v.zoom - p.x / z, y: v.cam.y + p.y / v.zoom - p.y / z }; v.zoom = z; useStore.setState(s => ({ tick: s.tick + 1 })); };
    const wireAt = (p: Pt): string | null => { const q = circ(); let best: string | null = null, bd = Math.max(0.55, 5 / view().zoom / U); for (const w of Object.values(q.wires)) { const d = distTo(routeWire(q, w, cust()), p.x, p.y).d; if (d < bd) { bd = d; best = w.id; } } return best; };
    const pinR = () => Math.max(0.7, 8 / view().zoom / U);
    const sideOf = (e: End) => { const k = circ().comps[e.c]; return k.kind === 'junction' ? null : pinPos(k, compShape(k, cust()), e.t)!.side; };
    const canEdit = () => modeRef.current === 'edit';
    const finish = (d: Extract<Drag, { k: 'wire' }>, p: Pt) => {
      const pin = hitPin(circ(), p.x, p.y, pinR(), cust(), d.from), pts = d.pts.length ? d.pts : undefined; let base = circ(), to: End | null = pin;
      if (!pin) { const w = wireAt(p); if (w) { const at = distTo(routeWire(base, base.wires[w], cust()), p.x, p.y), r = splitWire(base, w, Math.round(at.px), Math.round(at.py), cust()); base = r.circuit; to = r.end; } }
      if (!to) return false; const r = connect(base, d.from, { c: to.c, t: to.t }, cust(), pts); if (r.error) { toast(r.error, 'warn'); audio.play('error'); return true; }
      act.edit(r.circuit!, 'Cable conectado', { base: d.base ?? undefined }); audio.play('wire'); return true;
    };
    const place = (p: Pt, keep: boolean) => { const t = S().tool; if (t.t !== 'place') return; if (isCustom(t.kind)) { act.importDef(t.kind.slice(7)); if (S().editDef && t.kind === 'custom:' + S().editDef) { toast('Un componente no puede contenerse a sí mismo', 'bad'); return; } } const k = ghostComp(p); if (!k) return; const n = { ...k, id: uid() }; act.edit(addComp(circ(), n), 'Componente añadido', { sel: new Set([n.id]) }); audio.play('place'); if (!keep) useStore.setState({ tool: { t: 'select' } }); };
    const ghostComp = (p: Pt) => { const t = S().tool; if (t.t !== 'place') return undefined; try { const k = makeComp(t.kind, 0, 0, { ...S().library, ...cust() }, t.props, 'ghost'); k.rot = rot; const b = boxOf(k, compShape(k, { ...S().library, ...cust() })), q = snap({ x: p.x - b.w / 2, y: p.y - b.h / 2 }); return { ...k, x: q.x, y: q.y }; } catch { return undefined; } };
    const attach = (p: Pt): boolean => {
      const s = S(), t = s.tool.t, pin = hitPin(circ(), p.x, p.y, pinR() * 1.4, cust()), w = pin ? null : wireAt(p), end = pin ? { c: pin.c, t: pin.t } : w ? circ().wires[w].a : null, m = s.meter;
      if (t === 'red' || t === 'black') { if (!end) return false; useStore.setState({ meter: { ...m, [t]: end } }); audio.play('click'); return true; }
      if (t === 'clamp') { if (!w) { toast('La pinza se coloca sobre un cable'); return true; } useStore.setState({ meter: { ...m, wire: w } }); audio.play('click'); return true; }
      if (t === 'thermo') { const id = hitComp(circ(), p.x, p.y, cust()); if (!id) return false; useStore.setState({ meter: { ...m, thermo: id } }); audio.play('beep'); return true; }
      if (t === 'scope' || t === 'logic') { if (!end) return false; if (s.editDef) { toast('Cierra el componente antes de colocar sondas'); return true; } const ps = s.project!.probes, same = ps.filter(q => q.tool === t); if (same.length >= (t === 'scope' ? 4 : 16)) { toast('Todos los canales están ocupados', 'warn'); return true; } const l = circ().comps[end.c], nm = circ().wires[w ?? '']?.label || l.props.net || l.label || end.t; act.probes([...ps, { id: uid('q'), kind: 'net', c: end.c, t: end.t, name: String(nm).slice(0, 12), tool: t }]); audio.play('click'); return true; }
      return false;
    };
    const down = (e: PointerEvent) => {
      if (!S().project) return; const lp = local(e), p = world(lp), s = S(); mouse = lp; (document.activeElement as HTMLElement)?.blur?.(); audio.unlock();
      if (e.button === 1 || e.button === 2 || (e.button === 0 && (s.tool.t === 'pan' || e.altKey && false))) { if (e.button === 2 && (drag || s.tool.t !== 'select')) { canvasApi.cancel(); return; } drag = { k: 'pan', x: lp.x, y: lp.y, cam: { ...view().cam } }; c.setPointerCapture(e.pointerId); e.preventDefault(); return; }
      if (e.button) return; c.setPointerCapture(e.pointerId);
      if (drag?.k === 'wire' && drag.sticky) { if (finish(drag, p)) drag = null; else drag.pts.push(snap(p)); return; }
      if (s.tool.t === 'place') { place(p, true); return; }
      if (s.tool.t !== 'select' && s.tool.t !== 'wire') { if (!attach(p)) toast('Ahí no hay ningún punto de medida'); return; }
      const q = circ(), pin = canEdit() ? hitPin(q, p.x, p.y, pinR(), cust()) : null;
      if (pin && !(q.comps[pin.c].kind === 'junction' && s.tool.t === 'select' && s.sel.has(pin.c))) { drag = { k: 'wire', from: { c: pin.c, t: pin.t }, at: { x: pin.x, y: pin.y }, side: sideOf(pin), pts: [], sticky: false, x0: lp.x, y0: lp.y, base: null }; return; }
      const id = hitComp(q, p.x, p.y, cust()), k = id ? q.comps[id] : null, w = id && k!.kind !== 'pcb' ? null : wireAt(p);
      if (canEdit() && w && (s.tool.t === 'wire' || e.altKey)) { const at = distTo(routeWire(q, q.wires[w], cust()), p.x, p.y), r = splitWire(q, w, Math.round(at.px), Math.round(at.py), cust()); act.preview(r.circuit); drag = { k: 'wire', from: r.end, at: { x: Math.round(at.px), y: Math.round(at.py) }, side: null, pts: [], sticky: false, x0: lp.x, y0: lp.y, base: q }; return; }
      if (modeRef.current === 'run') { if (k) { release = press(k, p.x, p.y, cust(), e.shiftKey); act.select(new Set([k.id])); } else if (w) act.select(new Set([w])); else { act.select(new Set()); drag = { k: 'pan', x: lp.x, y: lp.y, cam: { ...view().cam } }; } return; }
      if (k && !w) { let sel = s.sel; const g = expandGroups(q, new Set([k.id])); if (e.shiftKey) { sel = new Set(sel); if (sel.has(k.id)) g.forEach(i => sel.delete(i)); else g.forEach(i => sel.add(i)); act.select(sel); if (!sel.has(k.id)) return; } else if (!sel.has(k.id)) act.select(sel = g); if (k.kind === 'button' || k.kind === 'keypad') release = press(k, p.x, p.y, cust(), false); const ids = new Set([...sel].filter(i => q.comps[i])); drag = { k: 'move', a: p, base: q, ids, moved: false, dx: 0, dy: 0, copy: e.ctrlKey || e.metaKey }; return; }
      if (w) { act.select(e.shiftKey ? new Set([...s.sel, w]) : new Set([w])); const path = routeWire(q, q.wires[w], cust()), at = distTo(path, p.x, p.y), pts = q.wires[w].pts ?? []; let i = pts.findIndex(z => Math.hypot(z.x - p.x, z.y - p.y) < 1); if (i < 0) { i = pts.filter(z => distTo(path, z.x, z.y).seg <= at.seg && (distTo(path, z.x, z.y).seg < at.seg || Math.hypot(z.x - path[at.seg - 1].x, z.y - path[at.seg - 1].y) < Math.hypot(at.px - path[at.seg - 1].x, at.py - path[at.seg - 1].y))).length; drag = { k: 'bend', id: w, i: -1 - i, base: q, moved: false }; } else drag = { k: 'bend', id: w, i, base: q, moved: false }; return; }
      if (!e.shiftKey) act.select(new Set()); drag = { k: 'box', a: p, b: p, add: e.shiftKey ? s.sel : new Set() };
    };
    const move = (e: PointerEvent) => {
      shift = e.shiftKey; const lp = local(e), r = c.getBoundingClientRect(); inside = e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom && (e.target === c || !!drag || S().tool.t === 'place'); mouse = lp; const d = drag; if (!S().project) return; if (!d) return; const p = world(lp);
      if (d.k === 'pan') { const v = view(); v.cam = { x: d.cam.x - (lp.x - d.x) / v.zoom, y: d.cam.y - (lp.y - d.y) / v.zoom }; }
      else if (d.k === 'box') d.b = p;
      else if (d.k === 'move') { const q = snap({ x: p.x - d.a.x, y: p.y - d.a.y }); if (!d.moved && Math.hypot(p.x - d.a.x, p.y - d.a.y) < 0.4) return; d.moved = true; release?.(); release = null; if (q.x !== d.dx || q.y !== d.dy) { d.dx = q.x; d.dy = q.y; if (!d.copy) act.preview(moveComps(d.base, d.ids, q.x, q.y)); } }
      else if (d.k === 'bend') { const q = snap(p), w = d.base.wires[d.id], pts = [...(w.pts ?? [])]; if (!d.moved && !Math.hypot(lp.x, lp.y)) return; if (d.i < 0) { const path = routeWire(d.base, w, cust()); if (!d.moved && distTo(path, p.x, p.y).d < 0.5) return; pts.splice(-1 - d.i, 0, q); } else pts[d.i] = q; d.moved = true; act.preview({ ...d.base, wires: { ...d.base.wires, [d.id]: { ...w, pts } } }); }
    };
    const up = (e: PointerEvent) => {
      const s = S(); if (s.tool.t === 'place' && inside && e.button === 0 && dragOut) { place(world(local(e)), false); } dragOut = false;
      const d = drag; if (release && !(d?.k === 'move' && d.moved)) { release(); release = null; } if (!d) return; const p = world(local(e));
      if (d.k === 'wire') { if (d.sticky) return; const lp = local(e); if (Math.hypot(lp.x - d.x0, lp.y - d.y0) < 5) { d.sticky = true; return; } if (!finish(d, p) && d.base) act.preview(d.base); drag = null; return; }
      drag = null;
      if (d.k === 'box') { const x0 = Math.min(d.a.x, d.b.x), x1 = Math.max(d.a.x, d.b.x), y0 = Math.min(d.a.y, d.b.y), y1 = Math.max(d.a.y, d.b.y), q = circ(), sel = new Set(d.add); if (x1 - x0 > 0.3 || y1 - y0 > 0.3) { for (const k of Object.values(q.comps)) { const b = boxOf(k, compShape(k, cust())); if (b.x < x1 && b.x + b.w > x0 && b.y < y1 && b.y + b.h > y0 || (k.kind === 'junction' && k.x >= x0 && k.x <= x1 && k.y >= y0 && k.y <= y1)) sel.add(k.id); } for (const w of Object.values(q.wires)) if (sel.has(w.a.c) && sel.has(w.b.c)) sel.add(w.id); act.select(expandGroups(q, sel)); } }
      if (d.k === 'move') { if (d.moved && (d.dx || d.dy)) { if (d.copy) { act.preview(d.base); act.copySel(); act.pasteClip(undefined, d.dx, d.dy, 'Componentes duplicados'); } else act.edit(circ(), 'Componentes movidos', { base: d.base }); } else if (!d.moved && d.ids.size) { const id = [...d.ids].find(i => { const k = d.base.comps[i], b = boxOf(k, compShape(k, cust())); return p.x >= b.x && p.x <= b.x + b.w && p.y >= b.y && p.y <= b.y + b.h; }), k = id ? circ().comps[id] : null; if (k && k.kind !== 'button' && k.kind !== 'keypad' && !e.shiftKey && d.ids.size === 1) press(k, p.x, p.y, cust(), false); } }
      if (d.k === 'bend' && d.moved) act.edit(circ(), 'Cable recolocado', { base: d.base });
    };
    let dragOut = false; const startOut = (e: PointerEvent) => { dragOut = !!(e.target as HTMLElement).closest?.('[data-place]'); };
    const wheel = (e: WheelEvent) => { e.preventDefault(); if (!S().project) return; const lp = local(e), p = world(lp), id = hitComp(circ(), p.x, p.y, cust()); if (id && !e.ctrlKey && S().sel.has(id) && wheelOn(circ().comps[id], e.deltaY)) return; if (e.shiftKey) { const v = view(); v.cam = { x: v.cam.x + (e.deltaY || e.deltaX) / v.zoom, y: v.cam.y }; return; } acc += e.deltaY; if (Math.abs(acc) < 40) return; zoomAt(acc > 0 ? -1 : 1, lp); acc = 0; }; let acc = 0;
    const dbl = (e: MouseEvent) => { if (!S().project || !canEdit()) return; const p = world(local(e)), id = hitComp(circ(), p.x, p.y, cust()), k = id && circ().comps[id]; if (k && isCustom(k.kind)) act.editInner(k.kind.slice(7)); else if (!k) { const w = wireAt(p), pts = w && circ().wires[w].pts; if (w && pts) { const i = pts.findIndex(z => Math.hypot(z.x - p.x, z.y - p.y) < 1); if (i >= 0) act.edit({ ...circ(), wires: { ...circ().wires, [w]: { ...circ().wires[w], pts: pts.filter((_, j) => j !== i) } } }, 'Cable recolocado'); } } };
    const menu = (e: Event) => e.preventDefault(), leave = () => { inside = false; };
    Object.assign(canvasApi, { screen: (x: number, y: number) => { const v = view(), r = c.getBoundingClientRect(), z = r.width / cw; return { x: r.left + (x * U - v.cam.x) * v.zoom * z, y: r.top + (y * U - v.cam.y) * v.zoom * z }; }, pin: (id: string, t: string) => { const k = circ().comps[id]; return pinPos(k, compShape(k, cust()), t)!; }, box: (id: string) => { const k = circ().comps[id]; return boxOf(k, compShape(k, cust())); }, fit: () => { size(); fit(view()); }, zoom: (d: number) => zoomAt(d, { x: cw / 2, y: ch / 2 }), center: () => world({ x: cw / 2, y: ch / 2 }), focus: (ids: string[]) => { size(); fit(view(), ids); }, rotateGhost: () => { if (S().tool.t !== 'place') return false; rot = ((rot + 1) % 4) as any; return true; }, cancel: () => { if (drag) { if (drag.k === 'wire' && drag.base) act.preview(drag.base); if (drag.k === 'move' || drag.k === 'bend') act.preview(drag.base); drag = null; return true; } if (S().tool.t !== 'select') { rot = 0; useStore.setState({ tool: { t: 'select' } }); return true; } if (S().sel.size) { act.select(new Set()); return true; } return false; } });

    const frame = (t: number) => {
      raf = requestAnimationFrame(frame); const s = S(), q = currentCircuit(s); if (!q || !cw) return; const run = s.running, idle = !run && !drag && !rt.fx.length && s.project === sigs[0] && s.sel === sigs[1] && s.settings === sigs[2] && s.tick === sigs[3]; if ((s.settings.perf || idle) && t - lastFrame < (idle ? 60 : 33)) return; lastFrame = t; sigs = [s.project, s.sel, s.settings, s.tick];
      const v = view(), cs = cust(), p = world(mouse); ghost = {}; let cursor = 'default', pinTip: any = null; hover = null;
      if (inside) {
        const pin = hitPin(q, p.x, p.y, pinR(), cs, drag?.k === 'wire' ? drag.from : undefined), T = s.tool.t;
        if (T === 'place') { ghost.comp = ghostComp(p); cursor = 'copy'; } else if (T === 'pan' || drag?.k === 'pan') cursor = 'grabbing';
        else if (drag?.k === 'wire') { const to = pin ? { x: pin.x, y: pin.y, side: q.comps[pin.c].kind === 'junction' ? null : sideOf(pin) } : { ...snap(p), side: null as any }; ghost.wire = { from: drag.from, to, pts: routeEnds({ ...drag.at, side: drag.side }, to, drag.pts), ok: !!pin || !!wireAt(p) }; if (pin) ghost.hoverPin = pin; cursor = 'crosshair'; }
        else if (!drag) { if (pin && (canEdit() || T !== 'select')) { ghost.hoverPin = pin; cursor = 'crosshair'; } pinTip = pin; hover = hitComp(q, p.x, p.y, cs); if (!hover || q.comps[hover].kind === 'pcb') hover = wireAt(p) ?? hover; if (hover && !pin) cursor = 'pointer'; if (T !== 'select') { cursor = 'crosshair'; ghost.cursor = snap(p); } }
        if (drag?.k === 'box') ghost.box = { x: Math.min(drag.a.x, drag.b.x), y: Math.min(drag.a.y, drag.b.y), w: Math.abs(drag.a.x - drag.b.x), h: Math.abs(drag.a.y - drag.b.y) };
      }
      c.style.cursor = cursor; const probes: ProbeMark[] = [], at = (e: End | null, color: string, label: string) => { const k = e && q.comps[e.c], z = k && pinPos(k, compShape(k, cs), e!.t); if (z) probes.push({ x: z.x, y: z.y, color, label }); };
      if (!s.editDef) for (const tool of ['scope', 'logic'] as const) s.project!.probes.filter(z => z.tool === tool).forEach((z, i) => z.kind === 'net' && at({ c: z.c, t: z.t! }, tool === 'scope' ? PROBE_COLORS[i] : '#9fd0ff', z.name)); at(s.meter.red, '#ff5a4a', '+'); at(s.meter.black, '#8a98a0', 'COM');
      if (s.meter.wire && q.wires[s.meter.wire]) { const r = routeWire(q, q.wires[s.meter.wire], cs), m = r[r.length >> 1]; if (m) probes.push({ ...m, color: '#ffb52e', label: 'A' }); }
      const z = v.zoom, W = Math.ceil(z >= 1 ? cw / z : cw), H = Math.ceil(z >= 1 ? ch / z : ch); if (c.width !== W || c.height !== H) { c.width = W; c.height = H; } c.style.width = (z >= 1 ? W * z : W) + 'px'; c.style.height = (z >= 1 ? H * z : H) + 'px';
      const sc: Scene = { circuit: q, customs: s.tool.t === 'place' && isCustom(s.tool.kind) ? { ...s.library, ...cs } : cs, damage: rt.sim?.health ?? s.project!.damage, sim: rt.sim, running: run, sel: s.sel, hover, ghost, probes, look: lookOf(s.settings), thermal: s.thermal, focus: s.focus ?? undefined };
      for (const f of rt.fx) R.effect(f, sc); rt.fx.length = 0; R.draw(g2d(c), W, H, v.cam, z, sc, t); showTip(pinTip, p);
    };
    const showTip = (pin: any, _p: Pt) => { const el = tip.current; if (!el) return; const s = S(); if (!pin || !rt.sim || drag) { el.style.display = 'none'; return; } const n = rt.sim.nodeOf(pin.c, pin.t), k = circ().comps[pin.c], d = compShape(k, cust()).pins.find(x => x.name === pin.t); if (n < 0) { el.style.display = 'none'; return; } const l = rt.sim.logic(n), a = rt.sim.isAnalog(n), vt = rt.sim.voltage(n); el.style.display = ''; el.style.transform = `translate(${Math.min(mouse.x + 16, cw - 220)}px,${mouse.y + 18}px)`; el.textContent = `${k.props.net ?? pin.t}  ${rt.sim.conflicted(n) ? 'conflicto' : a ? (vt === null || !rt.sim.isDriven(n) ? 'flotante' : vt.toFixed(2) + ' V') : l.b ? (l.a & l.b ? 'X' : 'Z') : l.w > 1 ? `${l.a >>> 0} (0x${(l.a >>> 0).toString(16).toUpperCase()})` : l.a}${d?.hint ? '\n' + d.hint : ''}${d && d.width > 1 ? `\nBus de ${d.width} bits` : ''}`; void s; };
    size(); const ro = new ResizeObserver(() => { const first = !cw; size(); if (first) views.delete(key()); lastFrame = 0; sigs = []; }); ro.observe(h);
    c.addEventListener('pointerdown', down); window.addEventListener('pointerdown', startOut, true); window.addEventListener('pointermove', move); window.addEventListener('pointerup', up); c.addEventListener('wheel', wheel, { passive: false }); c.addEventListener('dblclick', dbl); c.addEventListener('contextmenu', menu); h.addEventListener('pointerleave', leave); raf = requestAnimationFrame(frame);
    void shift; return () => { cancelAnimationFrame(raf); ro.disconnect(); release?.(); window.removeEventListener('pointerdown', startOut, true); window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); };
  }, []);
  return <div className="stage" ref={host}><canvas ref={cv} className="pix" aria-label="Mesa del circuito" /><div ref={tip} className="pintip" style={{ display: 'none' }} /></div>;
}
