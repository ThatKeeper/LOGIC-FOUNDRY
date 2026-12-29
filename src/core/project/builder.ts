import { compShape, emptyCircuit, makeComp, pinPos, type Circuit, type CustomDef } from './model';
import type { Props } from '../components/types';

/** Construye circuitos por código (plantillas, planos, retos y pruebas) con identificadores estables. */
export class Builder {
  c: Circuit = emptyCircuit(); private n = 0;
  constructor(readonly customs: Record<string, CustomDef> = {}, private pre = '') {}
  add(kind: string, x: number, y: number, props: Props = {}, label?: string, rot: 0 | 1 | 2 | 3 = 0): string {
    const id = this.pre + 'c' + ++this.n, k = makeComp(kind, x, y, this.customs, props, id); k.rot = rot; if (label) k.label = label; this.c.comps[id] = k; return id;
  }
  wire(a: string, at: string, b: string, bt: string, pts?: [number, number][]): string {
    for (const [c, t] of [[a, at], [b, bt]]) if (!compShape(this.c.comps[c], this.customs).pins.some(p => p.name === t)) throw new Error(`${this.c.comps[c].kind} no tiene el terminal ${t}`);
    const id = this.pre + 'w' + ++this.n; this.c.wires[id] = { id, a: { c: a, t: at }, b: { c: b, t: bt }, ...(pts ? { pts: pts.map(([x, y]) => ({ x, y })) } : {}) }; return id;
  }
  pos(id: string, t: string) { const c = this.c.comps[id]; const p = pinPos(c, compShape(c, this.customs), t); if (!p) throw new Error(`Sin terminal ${t}`); return p; }
  /** Etiqueta de red pegada a un terminal. */
  tag(id: string, t: string, net: string, gap = 1): string {
    const p = this.pos(id, t), k = this.c.comps[id], w = compShape(k, this.customs).pins.find(q => q.name === t)!.width;
    const rot = ({ R: 0, B: 1, L: 2, T: 3 } as const)[p.side], probe = makeComp('label', 0, 0, this.customs, { net, width: w }); probe.rot = rot;
    const o = pinPos(probe, compShape(probe, this.customs), 'N')!, dx = p.side === 'R' ? gap : p.side === 'L' ? -gap : 0, dy = p.side === 'B' ? gap : p.side === 'T' ? -gap : 0;
    const l = this.add('label', p.x + dx - o.x, p.y + dy - o.y, { net, width: w }, undefined, rot); this.wire(id, t, l, 'N'); return l;
  }
  /** Unión en una posición, para derivar cables. */
  dot(x: number, y: number, width = 1) { return this.add('junction', x, y, { width }); }
}
