import { SparseLU } from './matrix';
import type { ElectricalModel, Props } from '../components/types';

/** Componente visto por el motor eléctrico. */
export interface EComp {
  comp: number;               // índice en la netlist
  model: ElectricalModel;
  props: Props;
  n: Int32Array;              // nodo global de cada terminal
  st: any;
  /** Corriente principal (A) y potencia disipada (W) de la última solución. */
  i: number; p: number;
  fault: 0 | 1 | 2;
  failMode: 'open' | 'short' | 'dead' | null;
  integrity: number;
  slots: Int32Array;          // k*k -> hueco de la matriz (-1 si no existe)
}

export const GMIN = 1e-9;
export const GOFF = 1e-9;

/** Interfaz de estampado en coordenadas locales del componente. */
export class Stamper {
  e!: EComp;
  constructor(private s: ElectricalSolver) {}
  /** Tensión del terminal local i en la iteración actual. */
  v(i: number) { return this.s.x[this.e.n[i]]; }
  add(i: number, j: number, g: number) { this.s.lu.vals[this.e.slots[i * this.e.n.length + j]] += g; }
  rhs(i: number, a: number) { this.s.b[this.e.n[i]] += a; }
  /** Conductancia entre dos terminales. */
  cond(i: number, j: number, g: number) {
    if (this.e.n[i] === this.e.n[j]) return;
    this.add(i, i, g); this.add(j, j, g); this.add(i, j, -g); this.add(j, i, -g);
  }
  /** Conductancia hacia un potencial absoluto. */
  tie(i: number, v: number, g: number) { this.add(i, i, g); this.rhs(i, g * v); }
  /** Fuente de corriente que extrae I de i y la entrega en j. */
  cur(i: number, j: number, I: number) { this.rhs(i, -I); this.rhs(j, I); }
  /** Fuente de tensión v(p)-v(m)=E con resistencia interna 1/g. */
  vsrc(p: number, m: number, E: number, g: number) { if (this.e.n[p] === this.e.n[m]) return; this.cond(p, m, g); this.cur(m, p, g * E); }
  /** Elemento no lineal linealizado: I(v)≈I0 + g(v-v0), de i a j. */
  nl(i: number, j: number, I0: number, g: number, v0: number) { if (this.e.n[i] === this.e.n[j]) return; this.cond(i, j, g); this.cur(i, j, I0 - g * v0); }
}

export interface EWire { a: number; b: number; r: number; g: number; i: number; p: number; broken: boolean; wire: number; slots: [number, number, number, number] }

/**
 * Análisis nodal cuasiestático con iteración de Newton.
 * Los cables son resistencias, de modo que cada uno tiene su propia corriente y calentamiento.
 */
export class ElectricalSolver {
  readonly lu: SparseLU;
  x: Float64Array; b: Float64Array;
  private prev: Float64Array;
  private stamper = new Stamper(this);
  iterations = 0; converged = true;
  /** true si el nodo tiene camino conductor hacia una fuente o a masa. */
  driven: Uint8Array;
  /** Subcircuitos sin masa: un nodo de cada uno se toma como referencia. */
  refNode: Uint8Array;

  constructor(readonly nNodes: number, readonly comps: EComp[], readonly wires: EWire[], groundNodes: number[]) {
    const pairs: [number, number][] = [];
    for (const e of comps) {
      const k = e.n.length, ps = e.model.pairs?.(e.props);
      if (ps) for (const [i, j] of ps) pairs.push([e.n[i], e.n[j]]);
      else for (let i = 0; i < k; i++) for (let j = i + 1; j < k; j++) pairs.push([e.n[i], e.n[j]]);
    }
    for (const w of wires) pairs.push([w.a, w.b]);
    this.lu = new SparseLU(nNodes, pairs);
    this.x = new Float64Array(nNodes); this.b = new Float64Array(nNodes); this.prev = new Float64Array(nNodes);
    this.driven = new Uint8Array(nNodes); this.refNode = new Uint8Array(nNodes);
    for (const e of comps) {
      const k = e.n.length; e.slots = new Int32Array(k * k).fill(-1);
      for (let i = 0; i < k; i++) for (let j = 0; j < k; j++) { const s = this.lu.slotOf(e.n[i], e.n[j]); if (s !== undefined) e.slots[i * k + j] = s; }
    }
    for (const w of wires) if (w.a !== w.b) w.slots = [this.lu.slotOf(w.a, w.a), this.lu.slotOf(w.b, w.b), this.lu.slotOf(w.a, w.b), this.lu.slotOf(w.b, w.a)];
    // Islas eléctricas: la que no tenga masa recibe una referencia en su primera fuente (o en su primer nodo).
    const uf = Int32Array.from({ length: nNodes }, (_, i) => i);
    const find = (i: number): number => { while (uf[i] !== i) i = uf[i] = uf[uf[i]]; return i; };
    for (const [a, b] of pairs) uf[find(a)] = find(b);
    const grounded = new Set(groundNodes.map(find));
    const ref = (n: number) => { const r = find(n); if (!grounded.has(r)) { grounded.add(r); this.refNode[n] = 1; } };
    for (const e of comps) if (e.model.source) ref(e.n[e.n.length - 1]);
    for (let i = 0; i < nNodes; i++) ref(i);
  }

  private stampAll() {
    const { lu, b } = this;
    lu.vals.fill(0); b.fill(0);
    for (let i = 0; i < this.nNodes; i++) lu.vals[lu.diag[i]] = this.refNode[i] ? 1 : GMIN;
    for (const w of this.wires) {
      if (w.a === w.b) continue;
      const g = w.broken ? GOFF : 1 / w.r; w.g = g;
      lu.vals[w.slots[0]] += g; lu.vals[w.slots[1]] += g; lu.vals[w.slots[2]] -= g; lu.vals[w.slots[3]] -= g;
    }
    for (const e of this.comps) { this.stamper.e = e; e.model.stamp(this.stamper, e); }
  }

  solve(maxIter = 80): boolean {
    const nl = this.comps.some(c => c.model.nonlinear);
    this.converged = false;
    let it = 0;
    for (; it < maxIter; it++) {
      this.prev.set(this.x);
      this.stampAll();
      this.lu.solve(this.b, this.x);
      let worst = 0;
      const lim = it < 8 ? Infinity : it < 30 ? 2 : 0.3; // amortiguación progresiva
      for (let i = 0; i < this.nNodes; i++) {
        let d = this.x[i] - this.prev[i];
        if (!Number.isFinite(d)) { this.x[i] = this.prev[i]; d = 1; }
        if (Math.abs(d) > lim) this.x[i] = this.prev[i] + Math.sign(d) * lim;
        const e = Math.abs(d) / (1 + Math.abs(this.x[i]));
        if (e > worst) worst = e;
      }
      if (!nl || (it > 0 && worst < 1e-5)) { this.converged = true; break; }
    }
    this.iterations = it + 1;
    for (const w of this.wires) {
      const dv = this.x[w.a] - this.x[w.b];
      w.i = w.a === w.b ? 0 : dv * w.g; w.p = Math.abs(dv * w.i);
    }
    for (const e of this.comps) e.model.post(e, i => this.x[e.n[i]]);
    this.markDriven();
    return this.converged;
  }

  private markDriven() {
    const uf = this.ufBuf ??= new Int32Array(this.nNodes), d = this.driven;
    for (let i = 0; i < this.nNodes; i++) uf[i] = i;
    const find = (i: number): number => { while (uf[i] !== i) i = uf[i] = uf[uf[i]]; return i; };
    for (const w of this.wires) if (!w.broken) uf[find(w.a)] = find(w.b);
    const src: number[] = [];
    for (const e of this.comps) {
      const cs = e.model.conducts?.(e);
      if (cs) for (const [i, j, g] of cs) if (g > 1e-7) uf[find(e.n[i])] = find(e.n[j]);
      if (e.model.drives) for (const i of e.model.drives(e)) src.push(e.n[i]);
      else if (e.model.source) for (const n of e.n) src.push(n);
    }
    const ok = new Uint8Array(this.nNodes);
    for (const n of src) ok[find(n)] = 1;
    for (let i = 0; i < this.nNodes; i++) d[i] = ok[find(i)];
  }
  private ufBuf: Int32Array | null = null;

  /**
   * Óhmetro: resistencia equivalente entre dos nodos con todas las fuentes apagadas.
   * Inyecta una corriente de prueba pequeña sobre una copia del estado.
   */
  resistance(a: number, b: number): number {
    if (a === b) return 0;
    const keepX = this.x.slice(), { lu } = this;
    lu.vals.fill(0); this.b.fill(0);
    for (let i = 0; i < this.nNodes; i++) lu.vals[lu.diag[i]] = GMIN / 100;
    lu.vals[lu.diag[b]] += 1;
    for (const w of this.wires) if (w.a !== w.b) { const g = w.broken ? GOFF / 100 : 1 / w.r; lu.vals[w.slots[0]] += g; lu.vals[w.slots[1]] += g; lu.vals[w.slots[2]] -= g; lu.vals[w.slots[3]] -= g; }
    for (const e of this.comps) { this.stamper.e = e; for (const [i, j, g] of (e.model.rest ?? e.model.conducts)?.(e) ?? []) this.stamper.cond(i, j, g); }
    const I = 1e-3; this.b[a] = I; this.b[b] = -I;
    lu.solve(this.b, this.x);
    const r = (this.x[a] - this.x[b]) / I;
    this.x.set(keepX);
    return r > 2e7 ? Infinity : Math.max(0, r);
  }
}
