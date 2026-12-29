import { boxOf, compShape, pinPos, type Circuit, type CustomDef, type Wire } from '../project/model';
import type { Side } from '../components/types';
export type Pt = { x: number; y: number };
const DIR: Record<Side, [number, number]> = { L: [-1, 0], R: [1, 0], T: [0, -1], B: [0, 1] };
type EndP = Pt & { side: Side | null; box?: { x: number; y: number; w: number; h: number } };

const simplify = (p: Pt[]) => { const r: Pt[] = []; for (const q of p) { const n = r.length; if (n && r[n - 1].x === q.x && r[n - 1].y === q.y) continue; if (n > 1 && ((r[n - 2].x === r[n - 1].x && r[n - 1].x === q.x) || (r[n - 2].y === r[n - 1].y && r[n - 1].y === q.y))) r[n - 1] = q; else r.push(q); } return r; };
const crosses = (a: Pt, b: Pt, k: { x: number; y: number; w: number; h: number }) => Math.max(a.x, b.x) > k.x && Math.min(a.x, b.x) < k.x + k.w && Math.max(a.y, b.y) > k.y && Math.min(a.y, b.y) < k.y + k.h;

/** Ruta ortogonal entre dos terminales: evalúa varias formas y se queda con la más corta y limpia. */
export function routeEnds(a: EndP, b: EndP, pts: Pt[] = []): Pt[] {
  if (pts.length) {
    const all = [a as Pt, ...pts, b as Pt], out: Pt[] = [a]; let horiz = a.side ? a.side === 'L' || a.side === 'R' : Math.abs(pts[0].x - a.x) >= Math.abs(pts[0].y - a.y);
    for (let i = 1; i < all.length; i++) { const p = out[out.length - 1], q = all[i]; if (p.x !== q.x && p.y !== q.y) { const last = i === all.length - 1 && b.side, h = last ? !(b.side === 'L' || b.side === 'R') : horiz; out.push(h ? { x: q.x, y: p.y } : { x: p.x, y: q.y }); horiz = !h; } else horiz = p.y === q.y; out.push(q); }
    return simplify(out);
  }
  const s = (e: EndP): Pt => (e.side ? { x: e.x + DIR[e.side][0], y: e.y + DIR[e.side][1] } : e), p = s(a), q = s(b), mx = Math.round((p.x + q.x) / 2), my = Math.round((p.y + q.y) / 2), C: Pt[][] = [[{ x: q.x, y: p.y }], [{ x: p.x, y: q.y }]];
  const xs = [mx, p.x, q.x], ys = [my, p.y, q.y];
  for (const k of [a.box, b.box]) if (k) { xs.push(k.x - 1, k.x + k.w + 1); ys.push(k.y - 1, k.y + k.h + 1); }
  for (const x of xs) C.push([{ x, y: p.y }, { x, y: q.y }]); for (const y of ys) C.push([{ x: p.x, y }, { x: q.x, y }]);
  let best: Pt[] = [], cost = Infinity;
  for (const m of C) {
    const r = simplify([a, p, ...m, q, b]); let c = (r.length - 2) * 1.5;
    for (let i = 1; i < r.length; i++) { c += Math.abs(r[i].x - r[i - 1].x) + Math.abs(r[i].y - r[i - 1].y); for (const k of [a.box, b.box]) if (k && crosses(r[i - 1], r[i], k)) c += 40; }
    if (r.length > 1) { const d = (e: EndP, n: Pt) => (e.side && (Math.sign(n.x - e.x) === -DIR[e.side][0] && DIR[e.side][0] !== 0 || Math.sign(n.y - e.y) === -DIR[e.side][1] && DIR[e.side][1] !== 0) ? 60 : 0); c += d(a, r[1]) + d(b, r[r.length - 2]); }
    if (c < cost) { cost = c; best = r; }
  }
  return best;
}
const cache = new Map<string, Pt[]>();
export function routeWire(c: Circuit, w: Wire, customs: Record<string, CustomDef>): Pt[] {
  const end = (e: Wire['a']): EndP | null => { const k = c.comps[e.c]; if (!k) return null; const s = compShape(k, customs), p = pinPos(k, s, e.t); if (!p) return null; return k.kind === 'junction' ? { x: p.x, y: p.y, side: null } : { ...p, box: boxOf(k, s) }; };
  const a = end(w.a), b = end(w.b); if (!a || !b) return [];
  const f = (e: EndP) => `${e.x},${e.y},${e.side ?? '-'},${e.box ? [e.box.x, e.box.y, e.box.w, e.box.h].join() : ''}`, key = f(a) + '|' + f(b) + '|' + (w.pts ?? []).map(p => p.x + ',' + p.y).join(';');
  let r = cache.get(key); if (!r) { if (cache.size > 8000) cache.clear(); cache.set(key, r = routeEnds(a, b, w.pts)); } return r;
}
/** Distancia de un punto a una polilínea y tramo más cercano. */
export function distTo(path: Pt[], x: number, y: number): { d: number; seg: number; px: number; py: number } {
  let best = { d: Infinity, seg: -1, px: 0, py: 0 };
  for (let i = 1; i < path.length; i++) { const a = path[i - 1], b = path[i], l = (b.x - a.x) ** 2 + (b.y - a.y) ** 2, t = l ? Math.max(0, Math.min(1, ((x - a.x) * (b.x - a.x) + (y - a.y) * (b.y - a.y)) / l)) : 0, px = a.x + t * (b.x - a.x), py = a.y + t * (b.y - a.y), d = Math.hypot(x - px, y - py); if (d < best.d) best = { d, seg: i, px, py }; }
  return best;
}
