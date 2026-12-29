import type { ComponentDef } from '../core/components/types';
import type { Simulator, Fx } from '../core/sim/simulator';
import { boxOf, compShape, isCustom, pinPos, type Circuit, type Comp, type CustomDef, type End, type ProbeDef } from '../core/project/model';
import { routeWire, type Pt } from '../core/editor/route';
import type { Shape } from '../core/components/types';
import { defOf } from '../core/project/model';
import { defaults } from '../core/components/types';
import type { Health } from '../core/damage/damage';
import { wireKey } from '../core/sim/simulator';
import { C, Pen, U, dither, g2d, glow, hash, mix, mkCanvas, text, textW, type G } from './pixel';
import { idleLive, painter, powerPins, type Ctx, type GlowOp, type Live, type TextOp } from './sprites';

export interface Look { signal: { zero: string; one: string; z: string; x: string; short: string; broken: string }; light: number; particles: number; anim: boolean; perf: boolean; patterns: boolean; board: string; grid: boolean; gridStep: number; pinNames: boolean }
export interface Ghost { comp?: Comp; ok?: boolean; wire?: { from: End; to: Pt; pts: Pt[]; ok: boolean }; box?: { x: number; y: number; w: number; h: number }; hoverPin?: { x: number; y: number }; cursor?: Pt }
export interface ProbeMark { x: number; y: number; color: string; label: string }
export interface Scene { circuit: Circuit; customs: Record<string, CustomDef>; damage: Record<string, Health>; sim: Simulator | null; running: boolean; sel: Set<string>; hover: string | null; ghost: Ghost; probes: ProbeMark[]; look: Look; thermal: boolean; focus?: Set<string> }
interface Part { x: number; y: number; vx: number; vy: number; life: number; max: number; kind: 'smoke' | 'spark' | 'heat' | 'flash'; s: number }

const bases = new Map<string, { c: HTMLCanvasElement; txt: TextOp[] }>();
const M = 12; // margen del lienzo auxiliar para lo que sobresale del cuerpo
const custOf = (k: Comp, cs: Record<string, CustomDef>) => (isCustom(k.kind) ? cs[k.kind.slice(7)] : undefined);
/** Parte fija del sprite, guardada por tipo y propiedades visibles. */
function baseOf(k: Comp, s: Shape, props: any, cs: Record<string, CustomDef>) {
  const cu = custOf(k, cs), vis = Object.entries(props).filter(([a]) => !['data', 'isa', 'value', 'on', 'pressed', 'key', 'pos', 'delay', 'run', 'init'].includes(a)), key = k.kind + (cu ? cu.icon + cu.color + cu.name : '') + JSON.stringify(vis) + (k.kind === 'const' ? props.value : '') + s.w + 'x' + s.h;
  let b = bases.get(key); if (b) return b;
  const c = mkCanvas(s.w * U + 2 * M, s.h * U + 2 * M), g = g2d(c), txt: TextOp[] = []; g.translate(M, M);
  const cx: Ctx = { p: new Pen(g), w: s.w * U, h: s.h * U, s, pr: props, T: (...a) => txt.push(a), L: idleLive(), glow: () => {} }; painter(k.kind, cu).base(cx); if (props.power === 'pins') powerPins(cx);
  if (bases.size > 600) bases.clear(); bases.set(key, b = { c, txt }); return b;
}
const drawText = (g: G, t: TextOp, rot: number) => { const [s, x, y, col, al = 'l'] = t; if (rot !== 2) { text(g, s, x, y, col, al); return; } const w = textW(s), l = al === 'l' ? x : al === 'c' ? x - w / 2 : x - w; g.save(); g.translate(Math.round(l + w), Math.round(y + 5)); g.rotate(Math.PI); text(g, s, 0, 0, col); g.restore(); };
const orient = (g: G, k: { x: number; y: number; rot: number }, s: Shape) => { g.translate(k.x * U, k.y * U); if (k.rot === 1) { g.translate(s.h * U, 0); g.rotate(Math.PI / 2); } else if (k.rot === 2) { g.translate(s.w * U, s.h * U); g.rotate(Math.PI); } else if (k.rot === 3) { g.translate(0, s.w * U); g.rotate(-Math.PI / 2); } };

const fulls = new WeakMap<object, { d: unknown; p: any }>(), fullProps = (d: ComponentDef, k: Comp) => { let h = fulls.get(k.props); if (h?.d !== d) fulls.set(k.props, h = { d, p: { ...defaults(d), ...k.props } }); return h!.p; };
/** Dibuja un componente suelto (biblioteca, fantasma, iconos). */
export function drawComp(g: G, k: Comp, cs: Record<string, CustomDef>, live: Live = idleLive(), h?: Health | null, look?: Pick<Look, 'light'>, glows?: { x: number; y: number; r: number; c: string; k: number }[]) {
  const def = defOf(k.kind, cs); if (!def) return; const props = fullProps(def, k), s = compShape(k, cs);
  if (k.kind === 'junction') return;
  const b = baseOf(k, s, props, cs), P = painter(k.kind, custOf(k, cs)), ops: TextOp[] = [], lit: GlowOp[] = [];
  const paint = (q: G) => { q.drawImage(b.c, -M, -M); P.live?.({ p: new Pen(q), w: s.w * U, h: s.h * U, s, pr: props, T: (...a) => ops.push(a), L: live, glow: (...a) => lit.push(a) }); for (const t of b.txt) drawText(q, t, k.rot); for (const t of ops) drawText(q, t, k.rot); };
  g.save(); orient(g, k, s);
  const heat = h ? Math.max(0, Math.min(1, (h.temp - 60) / 200)) : 0, sc = h?.scorch ?? 0;
  if (heat > 0.02 || sc > 0.02 || h?.destroyed) {
    // El calor y las quemaduras se componen sobre la silueta exacta del sprite
    const W = s.w * U + 2 * M, H = s.h * U + 2 * M, t = tmpCanvas(W, H), q = g2d(t); q.setTransform(1, 0, 0, 1, 0, 0); q.globalCompositeOperation = 'source-over'; q.clearRect(0, 0, t.width, t.height); q.translate(M, M); paint(q); q.globalCompositeOperation = 'source-atop';
    if (sc > 0.02) { const n = seedOf(k.id); q.fillStyle = '#0d0907'; for (let y = 0; y < s.h * U; y++) for (let x = 0; x < s.w * U; x++) { const d = Math.hypot((x - s.w * 4) / (s.w * 4), (y - s.h * 4) / (s.h * 4)), v = sc * (1.25 - d) * 0.75 + (hash(x >> 1, y >> 1, n) - 0.5) * 0.45 * sc; if (dither(x, y, v)) q.fillRect(x, y, 1, 1); } }
    if (h?.destroyed) { const cx = s.w * 4, cy = s.h * 4, n = seedOf(k.id), p = new Pen(q); for (let a = 0; a < 7; a++) { let x = cx, y = cy, ang = a * 0.9 + hash(a, n) * 0.8; for (let i = 0; i < 5 + s.w; i++) { const nx = x + Math.cos(ang) * 3, ny = y + Math.sin(ang) * 3; p.line(x, y, nx, ny, '#050404'); x = nx; y = ny; ang += (hash(i, a, n) - 0.5) * 1.6; } } p.disc(cx, cy, Math.min(7, s.h * 2), '#050404', '#3a1d10'); }
    if (heat > 0.02) { q.fillStyle = heat > 0.6 ? '#ff7a2a' : '#ff4a1e'; q.globalAlpha = heat * 0.5; q.fillRect(-M, -M, W, H); q.globalAlpha = 1; }
    q.globalCompositeOperation = 'source-over'; g.drawImage(t, 0, 0, W, H, -M, -M, W, H);
  } else paint(g);
  if (k.kind !== 'label' && look && glows) for (const [x, y, r, c, a] of lit) { const m = g.getTransform(); const p = new DOMPoint(x, y).matrixTransform(m); glows.push({ x: p.x / (m.a ** 2 + m.b ** 2) ** 0.5, y: p.y / (m.a ** 2 + m.b ** 2) ** 0.5, r, c, k: a * look.light }); }
  g.restore();
}
let tmp: HTMLCanvasElement | null = null; const tmpCanvas = (w: number, h: number) => { if (!tmp || tmp.width < w || tmp.height < h) tmp = mkCanvas(Math.max(w, tmp?.width ?? 0), Math.max(h, tmp?.height ?? 0)); return tmp; };
const seedOf = (s: string) => { let h = 7; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) & 0xffff; return h; };

export class SceneRenderer {
  private parts: Part[] = []; private frame = 0; private tile: HTMLCanvasElement | null = null; private tileKey = ''; private flow = new Map<string, number>(); private last = 0; private heatAcc = 0;
  flash = 0;
  /** Traduce los sucesos del motor en partículas. */
  effect(f: Fx, sc: Scene) {
    let x = 0, y = 0; if (f.wire) { const w = sc.circuit.wires[f.path.split('/')[0]]; if (w) { const r = routeWire(sc.circuit, w, sc.customs), m = r[r.length >> 1]; if (!m) return; x = m.x * U; y = m.y * U; } else { const k = sc.circuit.comps[f.path.split('/')[0]]; if (!k) return; x = k.x * U + 16; y = k.y * U + 16; } } else { const k = sc.circuit.comps[f.path.split('/')[0]]; if (!k) return; const b = boxOf(k, compShape(k, sc.customs)); x = (b.x + b.w / 2) * U; y = (b.y + b.h / 2) * U; }
    const n = sc.look.particles, add = (q: Omit<Part, 'x' | 'y'>) => this.parts.length < 400 && this.parts.push({ x: x + (Math.random() - 0.5) * 6, y: y + (Math.random() - 0.5) * 4, ...q });
    if (f.type === 'spark' || f.type === 'pop' || f.type === 'melt') { const c = Math.round((f.type === 'pop' ? 26 : f.type === 'spark' ? 11 : 5) * n); for (let i = 0; i < c; i++) { const a = Math.random() * 6.28, v = 20 + Math.random() * (f.type === 'pop' ? 90 : 55); add({ vx: Math.cos(a) * v, vy: Math.sin(a) * v - 25, life: 0, max: 0.25 + Math.random() * 0.45, kind: 'spark', s: 1 }); } if (n > 0) add({ vx: 0, vy: 0, life: 0, max: 0.09, kind: 'flash', s: f.type === 'pop' ? 34 : f.type === 'spark' ? 18 : 10 }); }
    if (f.type === 'smoke') for (let i = 0; i < 16 * n; i++) this.parts.push({ x: x + (Math.random() - 0.5) * 8, y, vx: (Math.random() - 0.5) * 7, vy: -9 - Math.random() * 9, life: -Math.random() * 2.2, max: 1.6 + Math.random() * 1.4, kind: 'smoke', s: 2 + Math.random() * 3 });
  }

  /** Dibuja la escena completa. cam está en píxeles del mundo; g ya trabaja a un píxel por píxel de sprite. */
  draw(g: CanvasRenderingContext2D, W: number, H: number, cam: Pt, zoom: number, sc: Scene, now: number) {
    const dt = Math.min(0.1, (now - this.last) / 1000 || 0); this.last = now; this.frame = Math.floor(now / 33); const { look, sim, circuit, customs } = sc, live = !!sim, glows: { x: number; y: number; r: number; c: string; k: number }[] = [];
    g.setTransform(zoom < 1 ? zoom : 1, 0, 0, zoom < 1 ? zoom : 1, 0, 0); const vw = zoom < 1 ? W / zoom : W, vh = zoom < 1 ? H / zoom : H; this.board(g, cam, vw, vh, look, zoom);
    g.translate(-Math.round(cam.x), -Math.round(cam.y)); const view = { x: cam.x / U - 3, y: cam.y / U - 3, w: vw / U + 6, h: vh / U + 6 }, seen = (b: { x: number; y: number; w: number; h: number }) => b.x < view.x + view.w && b.x + b.w > view.x && b.y < view.y + view.h && b.y + b.h > view.y;
    const comps = Object.values(circuit.comps).map(k => { const s = compShape(k, customs); return { k, s, b: boxOf(k, s) }; }), vis = comps.filter(c => seen(c.b));
    for (const { k, b } of vis) { const sc0 = sc.damage[k.id]?.scorch ?? 0; if (sc0 > 0.45) this.burn(g, (b.x + b.w / 2) * U, (b.y + b.h / 2) * U, (b.w + b.h) * 2.6 + 4, sc0, seedOf(k.id)); }
    for (const c of vis) if (c.k.kind === 'pcb') this.comp(g, c.k, sc, glows, now);
    // Sombras de contacto, para separar las piezas de la mesa
    g.fillStyle = 'rgba(4,10,12,.45)'; for (const { k, b } of vis) if (!['pcb', 'junction', 'label', 'gnd', 'vcc'].includes(k.kind)) g.fillRect(b.x * U + 6, (b.y + b.h) * U - 2, b.w * U - 8, 3);
    for (const w of Object.values(circuit.wires)) { const path = routeWire(circuit, w, customs); if (path.length < 2) continue; let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; for (const p of path) { x0 = Math.min(x0, p.x); y0 = Math.min(y0, p.y); x1 = Math.max(x1, p.x); y1 = Math.max(y1, p.y); } if (seen({ x: x0, y: y0, w: x1 - x0, h: y1 - y0 })) this.wire(g, w.id, path, sc, dt, zoom); if (w.label && zoom >= 1) { const m = path[Math.max(1, path.length >> 1)], n = path[Math.max(0, (path.length >> 1) - 1)], tx = ((m.x + n.x) / 2) * U, ty = ((m.y + n.y) / 2) * U, tw = textW(w.label) + 6; g.fillStyle = C.ink; g.fillRect(Math.round(tx - tw / 2), ty - 5, tw, 9); text(g, w.label, tx, ty - 3, C.amber, 'c'); } }
    for (const c of vis) if (c.k.kind !== 'pcb') this.comp(g, c.k, sc, glows, now);
    for (const { k, s } of vis) this.pins(g, k, s, sc, zoom);
    if (!look.perf && glows.length) { g.save(); g.setTransform(zoom < 1 ? zoom : 1, 0, 0, zoom < 1 ? zoom : 1, 0, 0); for (const l of glows) glow(g, l.x, l.y, l.r, l.c, l.k); g.restore(); }
    for (const { k, b } of vis) this.badges(g, k, b, sc, zoom, now);
    if (live && look.particles > 0 && !look.perf) { this.heatAcc += dt; if (this.heatAcc > 0.12) { this.heatAcc = 0; if (sc.running) for (const { k, b } of vis) { const h = sim!.topHealth(k.id); if (h && h.temp > 85 && Math.random() < Math.min(0.9, (h.temp - 70) / 160) * look.particles) this.parts.push({ x: (b.x + Math.random() * b.w) * U, y: b.y * U + 2, vx: (Math.random() - 0.5) * 4, vy: -12 - Math.random() * 8, life: 0, max: 0.8, kind: h.temp > 150 ? 'smoke' : 'heat', s: 2 }); } } }
    this.particles(g, dt, look); this.selection(g, sc, zoom, comps);
    for (const p of sc.probes) { const x = p.x * U, y = p.y * U; new Pen(g).line(x + 1, y - 1, x + 7, y - 9, p.color).line(x + 2, y - 1, x + 8, y - 9, p.color).r(x - 1, y - 1, 3, 3, '#ffffff'); const w = textW(p.label) + 5; g.fillStyle = p.color; g.fillRect(x + 6, y - 17, w, 9); text(g, p.label, x + 9, y - 15, C.ink); }
    if (sc.thermal && live) this.thermal(g, vis, sc);
  }
  private board(g: G, cam: Pt, w: number, h: number, look: Look, zoom: number) {
    const key = look.board + look.grid + look.gridStep; if (key !== this.tileKey) { const n = 128, t = mkCanvas(n, n), q = g2d(t), base = look.board; q.fillStyle = base; q.fillRect(0, 0, n, n); for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const r = hash(x, y, 3); if (r > 0.965) { q.fillStyle = mix(base, '#ffffff', 0.045); q.fillRect(x, y, 1, 1); } else if (r < 0.03) { q.fillStyle = mix(base, '#000000', 0.14); q.fillRect(x, y, 1, 1); } } if (look.grid) { const st = U * look.gridStep; for (let y = 0; y < n; y += st) for (let x = 0; x < n; x += st) { const M = (x % 64 === 0 && y % 64 === 0); q.fillStyle = mix(base, '#9fe0d8', M ? 0.34 : 0.15); q.fillRect(x, y, 1, 1); if (M) { q.fillRect(x - 1, y, 3, 1); q.fillRect(x, y - 1, 1, 3); } } } this.tile = t; this.tileKey = key; }
    const T = this.tile!, n = 128, ox = -(((Math.round(cam.x) % n) + n) % n), oy = -(((Math.round(cam.y) % n) + n) % n); if (zoom < 0.5) { g.fillStyle = look.board; g.fillRect(0, 0, w, h); return; } for (let y = oy; y < h; y += n) for (let x = ox; x < w; x += n) g.drawImage(T, x, y);
  }
  private burn(g: G, cx: number, cy: number, r: number, k: number, seed: number) { r = Math.round(r); const key = 'b' + r + '_' + (seed & 15) + Math.round(k * 4); let c = burns.get(key); if (!c) { c = mkCanvas(r * 2, r * 2); const q = g2d(c); for (let y = 0; y < r * 2; y++) for (let x = 0; x < r * 2; x++) { const a = Math.atan2(y - r, x - r), rr = r * (0.72 + 0.28 * hash(Math.floor(a * 5), seed)), d = Math.hypot(x - r, y - r) / rr; if (d < 1 && dither(x, y, (1 - d) * 1.5 * k)) { q.fillStyle = d < 0.55 ? '#0a0705' : '#23160e'; q.fillRect(x, y, 1, 1); } } burns.set(key, c); } g.drawImage(c, Math.round(cx - r), Math.round(cy - r)); }
  private comp(g: CanvasRenderingContext2D, k: Comp, sc: Scene, glows: any[], now: number) {
    const s = sc.sim, h = s?.topHealth(k.id) ?? sc.damage[k.id] ?? null, L: Live = { on: !!s, t: s?.time ?? 0, frame: sc.look.anim ? Math.floor(now / 33) : 0, st: s?.unitState(k.id), e: s?.ecomp(k.id) ?? null, dead: !!h?.failMode, hot: h?.temp ?? 25, anim: sc.look.anim && sc.running, level: p => { if (!s) return null; const n = s.nodeOf(k.id, p); return n < 0 ? null : s.logic(n); }, volt: p => (s ? s.voltage(s.nodeOf(k.id, p)) : null) };
    drawComp(g, k, sc.customs, L, h, sc.look, glows);
  }
  private wire(g: G, id: string, path: Pt[], sc: Scene, dt: number, zoom: number) {
    const { sim, look } = sc, w = sc.circuit.wires[id], h = sc.damage[wireKey(id)], bus = Math.max(1, sim ? sim.logic(sim.nodeOf(w.a.c, w.a.t)).w : 1), node = sim ? sim.nodeOf(w.a.c, w.a.t) : -1, ew = sim?.wire(id), broken = !!h?.failMode; let col = '#5d7274', st = 'n', flow = 0;
    if (sim && node >= 0) { const l = sim.logic(node); if (ew) { const v = sim.voltage(node) ?? 0; const hot = sim.thermals.get(wireKey(id)); if (!sim.isDriven(node)) { st = 'z'; col = look.signal.z; } else { st = 'e'; col = mix(look.signal.zero, look.signal.one, Math.max(0, Math.min(1, Math.abs(v) / 5))); } if (hot && Math.abs(ew.i) > w_imax(w) * 1.0001) { st = 's'; col = look.signal.short; } flow = Math.abs(ew.i) < 2e-4 ? 0 : Math.sign(ew.i) * Math.min(90, 14 + 22 * Math.log10(1 + Math.abs(ew.i) * 1000)); } else if (sim.conflicted(node)) { st = 's'; col = look.signal.short; } else if (l.b === 0) { st = l.a ? '1' : '0'; col = l.a ? look.signal.one : look.signal.zero; flow = l.a ? this.dir(sim, w) * 34 : 0; } else { st = l.a & l.b ? 'x' : 'z'; col = l.a & l.b ? look.signal.x : look.signal.z; } }
    if (h && !broken && h.integrity < 0.95) col = mix(col, '#1a100b', 0.5); if (broken) { st = 'b'; col = look.signal.broken; }
    if (st === 's' && look.anim && (this.frame >> 2) & 1) col = mix(col, '#ffffff', 0.35);
    const t = bus > 1 ? 4 : 2, o = t / 2, seg = (c: string, e: number) => { g.fillStyle = c; for (let i = 1; i < path.length; i++) { const a = path[i - 1], b = path[i], x = Math.min(a.x, b.x) * U - o - e, y = Math.min(a.y, b.y) * U - o - e; g.fillRect(x, y, Math.abs(a.x - b.x) * U + t + 2 * e, Math.abs(a.y - b.y) * U + t + 2 * e); } };
    if (sc.sel.has(id)) seg('#ffffff', 2); else if (sc.hover === id) seg('#9fc8c4', 2); seg(C.ink, 1); seg(col, 0); if (bus > 1) { g.fillStyle = mix(col, '#ffffff', 0.45); for (let i = 1; i < path.length; i++) { const a = path[i - 1], b = path[i]; g.fillRect(Math.min(a.x, b.x) * U - 1, Math.min(a.y, b.y) * U - 1, Math.max(1, Math.abs(a.x - b.x) * U), Math.max(1, Math.abs(a.y - b.y) * U)); } }
    const walk = (step: number, off: number, f: (x: number, y: number, hz: boolean) => void) => { let d = ((off % step) + step) % step; for (let i = 1; i < path.length; i++) { const a = path[i - 1], b = path[i], L = (Math.abs(a.x - b.x) + Math.abs(a.y - b.y)) * U, dx = Math.sign(b.x - a.x), dy = Math.sign(b.y - a.y); while (d < L) { f(a.x * U + dx * d, a.y * U + dy * d, dx !== 0); d += step; } d -= L; } };
    if (zoom >= 0.5 && look.patterns && (st === 'z' || st === 'x')) { g.fillStyle = C.ink; walk(st === 'z' ? 6 : 12, 0, (x, y, hz) => g.fillRect(x - (hz ? 0 : o), y - (hz ? o : 0), hz ? (st === 'z' ? 3 : 2) : t, hz ? t : st === 'z' ? 3 : 2)); }
    if (flow && zoom >= 1 && look.anim && !look.perf) { const p = ((this.flow.get(id) ?? 0) + (sc.running ? flow * dt : 0)) % 960; this.flow.set(id, p); const c = mix(col, '#ffffff', 0.75); g.fillStyle = c; walk(16, p, (x, y, hz) => g.fillRect(Math.round(x) - (hz ? 1 : o), Math.round(y) - (hz ? o : 1), hz ? 3 : t, hz ? t : 3)); }
    if (broken || (h && h.scorch > 0.3)) { const i = Math.max(1, path.length >> 1), a = path[i - 1], b = path[i], x = Math.round(((a.x + b.x) / 2) * U), y = Math.round(((a.y + b.y) / 2) * U), hz = a.y === b.y; if (broken) { g.fillStyle = look.board; g.fillRect(x - (hz ? 4 : o + 1), y - (hz ? o + 1 : 4), hz ? 8 : t + 2, hz ? t + 2 : 8); const p = new Pen(g); for (const s of [-1, 1]) for (let q = -1; q < 3; q++) p.r(x + (hz ? s * (4 + ((q + 3) % 2)) : q - 1), y + (hz ? q - 1 : s * (4 + ((q + 3) % 2))), 1, 1, C.copper2); } for (let q = 0; q < 26; q++) { const r = 4 + hash(q, seedOf(id)) * 7, u = hash(q, 3, seedOf(id)) * 6.28; g.fillStyle = '#120b07'; g.fillRect(Math.round(x + Math.cos(u) * r * (hz ? 1.3 : 0.5)), Math.round(y + Math.sin(u) * r * (hz ? 0.5 : 1.3)), 1, 1); } }
  }
  private dirs = new WeakMap<object, number>();
  /** Sentido de la animación: desde el lado que contiene la salida que gobierna la red. */
  private dir(sim: Simulator, w: { id: string; a: End; b: End }) { const v = this.dirs.get(w); if (v) return v; const nl = sim.nl, n = nl.nodeNet[sim.nodeOf(w.a.c, w.a.t)], drv = nl.nets[n]?.terms.filter(([c, p]) => nl.comps[c].pins[p].dir === 'out').map(([c, p]) => nl.comps[c].node[p]); let r = 1; if (drv?.length) { const start = sim.nodeOf(w.a.c, w.a.t), target = new Set(drv), seen = new Set([start]), q = [start]; let found = target.has(start); while (q.length && !found) { const x = q.pop()!; for (const e of adj(sim).get(x) ?? []) { if (e.path === w.id) continue; if (!seen.has(e.to)) { seen.add(e.to); if (target.has(e.to)) { found = true; break; } q.push(e.to); } } } r = found ? 1 : -1; } this.dirs.set(w, r); return r; }
  private pins(g: G, k: Comp, s: Shape, sc: Scene, zoom: number) {
    const sim = sc.sim, L = sc.look.signal; for (const p of s.pins) { const q = pinPos(k, s, p.name)!, x = q.x * U, y = q.y * U; let c = C.steel3; if (sim) { const n = sim.nodeOf(k.id, p.name); if (n >= 0) { const l = sim.logic(n); c = sim.conflicted(n) ? L.short : l.b ? (l.a & l.b ? L.x : L.z) : l.a ? L.one : L.zero; } } const r = p.width > 1 ? 3 : 2; if (k.kind === 'junction') { g.fillStyle = C.ink; g.fillRect(x - r - 1, y - r - 1, 2 * r + 2, 2 * r + 2); g.fillStyle = c; g.fillRect(x - r, y - r, 2 * r, 2 * r); if (sc.sel.has(k.id)) new Pen(g).o(x - r - 2, y - r - 2, 2 * r + 4, 2 * r + 4, '#ffffff'); } else if (zoom >= 1) { g.fillStyle = C.ink; g.fillRect(x - 2, y - 2, 4, 4); g.fillStyle = c; g.fillRect(x - 1, y - 1, 2, 2); if (p.width > 1) { g.fillStyle = C.blue; g.fillRect(x - 2, y - 2, 4, 1); } } }
  }
  private badges(g: G, k: Comp, b: { x: number; y: number; w: number; h: number }, sc: Scene, zoom: number, now: number) {
    if (zoom < 1) return; if (k.label && !k.kind.startsWith('port-') && k.kind !== 'label') text(g, k.label, (b.x + b.w / 2) * U, (b.y + b.h) * U + 3, '#a9c4bd', 'c');
    const h = sc.sim?.topHealth(k.id) ?? sc.damage[k.id]; if (!h || h.stage < 1) return; const x = (b.x + b.w) * U - 5, y = b.y * U - 6, p = new Pen(g), bl = !sc.look.anim || (now >> 8) & 1; if (h.stage >= 5) { p.box(x, y, 9, 9, C.red2); p.line(x + 2, y + 2, x + 6, y + 6, C.bone).line(x + 6, y + 2, x + 2, y + 6, C.bone); } else if (bl || h.stage > 2) { p.blob(x - 1, y - 1, 11, 10, (a, c) => c >= Math.abs(a - 5.5) * 1.7, h.stage >= 3 ? C.red : C.amber); p.r(x + 4, y + 3, 1, 3, C.ink).r(x + 4, y + 7, 1, 1, C.ink); }
  }
  private particles(g: G, dt: number, look: Look) {
    let n = 0; for (const p of this.parts) { p.life += dt; if (p.life >= p.max) continue; this.parts[n++] = p; if (p.life < 0) continue; const f = p.life / p.max; p.x += p.vx * dt; p.y += p.vy * dt; if (p.kind === 'spark') { p.vy += 170 * dt; g.fillStyle = f < 0.35 ? '#fff6cf' : f < 0.7 ? C.amber : '#c4461c'; g.fillRect(Math.round(p.x), Math.round(p.y), f < 0.3 ? 2 : 1, 1); } else if (p.kind === 'flash') { glow(g, p.x, p.y, Math.round(p.s), '#fff0c0', look.light * (1 - f)); } else if (p.kind === 'heat') { g.fillStyle = C.amber; if (f < 0.7) g.fillRect(Math.round(p.x + Math.sin(p.life * 9) * 2), Math.round(p.y), 1, 2); } else { const s = Math.round(p.s + f * 4), X = Math.round(p.x + Math.sin(p.life * 2 + p.s) * 3), Y = Math.round(p.y); g.fillStyle = f < 0.3 ? '#8b908c' : '#6a716f'; for (let j = 0; j < s; j++) for (let i = 0; i < s; i++) if (dither(X + i, Y + j, (1 - f) * 0.75) && !((i === 0 || i === s - 1) && (j === 0 || j === s - 1))) g.fillRect(X + i, Y + j, 1, 1); } } this.parts.length = n;
  }
  private selection(g: G, sc: Scene, zoom: number, all: { k: Comp; b: any }[]) {
    const p = new Pen(g), corner = (b: any, c: string) => { const x = b.x * U - 3, y = b.y * U - 3, w = b.w * U + 6, h = b.h * U + 6, l = 5; for (const [X, Y, sx, sy] of [[x, y, 1, 1], [x + w - 1, y, -1, 1], [x, y + h - 1, 1, -1], [x + w - 1, y + h - 1, -1, -1]]) { p.r(sx > 0 ? X : X - l + 1, Y, l, 1, c); p.r(X, sy > 0 ? Y : Y - l + 1, 1, l, c); } }; void zoom;
    for (const { k, b } of all) { if (k.kind === 'junction') continue; if (sc.sel.has(k.id)) corner(b, '#ffffff'); else if (sc.hover === k.id) corner(b, '#8fbcb8'); if (sc.focus?.has(k.id)) p.o(b.x * U - 5, b.y * U - 5, b.w * U + 10, b.h * U + 10, C.amber); }
    const G0 = sc.ghost; if (G0.comp) { g.save(); (g as CanvasRenderingContext2D).globalAlpha = 0.75; drawComp(g, G0.comp, sc.customs); g.restore(); corner(boxOf(G0.comp, compShape(G0.comp, sc.customs)), G0.ok === false ? C.red : C.amber); }
    if (G0.wire) { const pts = G0.wire.pts, c = G0.wire.ok ? C.amber : '#9fb8b4'; for (let i = 1; i < pts.length; i++) { const a = pts[i - 1], b = pts[i]; p.r(Math.min(a.x, b.x) * U - 1, Math.min(a.y, b.y) * U - 1, Math.abs(a.x - b.x) * U + 2, Math.abs(a.y - b.y) * U + 2, c); } }
    if (G0.hoverPin) { p.o(G0.hoverPin.x * U - 5, G0.hoverPin.y * U - 5, 10, 10, C.amber); } if (G0.cursor) { p.r(G0.cursor.x * U - 3, G0.cursor.y * U, 7, 1, '#ffffff').r(G0.cursor.x * U, G0.cursor.y * U - 3, 1, 7, '#ffffff'); }
    if (G0.box) { const b = G0.box; for (let i = 0; i < b.w * U; i += 4) p.r(b.x * U + i, b.y * U, 2, 1, C.bone).r(b.x * U + i, (b.y + b.h) * U, 2, 1, C.bone); for (let i = 0; i < b.h * U; i += 4) p.r(b.x * U, b.y * U + i, 1, 2, C.bone).r((b.x + b.w) * U, b.y * U + i, 1, 2, C.bone); }
  }
  private thermal(g: CanvasRenderingContext2D, vis: { k: Comp; b: any }[], sc: Scene) { g.globalAlpha = 0.62; for (const { k, b } of vis) { const h = sc.sim!.topHealth(k.id); if (!h) continue; g.fillStyle = heatColor(h.temp); g.fillRect(b.x * U, b.y * U, b.w * U, b.h * U); } g.globalAlpha = 1; for (const { k, b } of vis) { const h = sc.sim!.topHealth(k.id); if (h) text(g, Math.round(h.temp) + '°', (b.x + b.w / 2) * U, (b.y + b.h / 2) * U - 2, '#ffffff', 'c'); } }
}
const w_imax = (w: { imax?: number }) => w.imax ?? 3;
const burns = new Map<string, HTMLCanvasElement>();
const adjCache = new WeakMap<object, Map<number, { to: number; path: string }[]>>();
const adj = (sim: Simulator) => { let m = adjCache.get(sim.nl); if (!m) { m = new Map(); const add = (a: number, b: number, path: string) => { const l = m!.get(a) ?? []; l.push({ to: b, path }); m!.set(a, l); }; for (const w of sim.nl.wires) { add(w.a, w.b, w.path); add(w.b, w.a, w.path); } adjCache.set(sim.nl, m); } return m; };
export const heatColor = (t: number) => { const s: [number, string][] = [[20, '#1b2a7a'], [45, '#5a2a9a'], [75, '#c43a6a'], [110, '#f0742a'], [170, '#ffd24a'], [300, '#ffffff']]; for (let i = 1; i < s.length; i++) if (t <= s[i][0]) return mix(s[i - 1][1], s[i][1], Math.max(0, (t - s[i - 1][0]) / (s[i][0] - s[i - 1][0]))); return '#ffffff'; };
export type { ProbeDef };
