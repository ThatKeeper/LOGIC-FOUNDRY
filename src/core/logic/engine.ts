import { maskOf } from './value';

/** Componente ya compilado, tal como lo ve el motor lógico. */
export interface LogicUnit {
  /** Red leída por cada pin (-1 = sin conectar). */
  inNet: Int32Array;
  /** Driver escrito por cada pin (-1 = el pin no escribe). */
  outDrv: Int32Array;
  widths: Int32Array;
  /** Valor asumido si el pin está flotante: 0, 1 (a todos los bits) o -1 (se queda en Z). */
  pull: Int32Array;
  delay: number;
  state: any;
  props: Record<string, any>;
  evaluate: (c: EvalCtx) => void;
  /** 0 sano, 1 fallo parcial, 2 sin respuesta. */
  fault: 0 | 1 | 2;
  /** Multiplicador de retardo (degradación, tensión insuficiente). */
  slow: number;
  powered: boolean;
}

/** API que recibe la función evaluate de cada componente. Se reutiliza una sola instancia. */
export class EvalCtx {
  u!: LogicUnit;
  idx = 0;
  wakeTag = -1;
  constructor(private e: LogicEngine) {}
  get time() { return this.e.time; }
  get s() { return this.u.state; }
  get p() { return this.u.props; }
  w(i: number) { return this.u.widths[i]; }
  a(i: number) {
    const n = this.u.inNet[i], m = maskOf(this.u.widths[i]), pull = this.u.pull[i];
    if (n < 0) return pull === 1 ? m : 0;
    const a = this.e.netA[n], b = this.e.netB[n];
    return pull === 1 ? a | (~a & b & m) : a;
  }
  b(i: number) {
    const n = this.u.inNet[i], pull = this.u.pull[i];
    if (n < 0) return pull >= 0 ? 0 : maskOf(this.u.widths[i]);
    const a = this.e.netA[n], b = this.e.netB[n];
    return pull >= 0 ? b & a : b;
  }
  /** Valor conocido (sin signo) o -1 si algún bit es X o Z. */
  num(i: number) { return this.b(i) !== 0 ? -1 : this.a(i) >>> 0; }
  /** Bit único: 0, 1 o -1. */
  bit(i: number) { return this.b(i) & 1 ? -1 : this.a(i) & 1; }
  /** Detecta flanco comparando con el último valor muestreado del pin. */
  edge(i: number, rising = true) {
    const now = this.bit(i), key = '_e' + i, prev = this.s[key];
    this.s[key] = now;
    return rising ? prev === 0 && now === 1 : prev === 1 && now === 0;
  }
  out(i: number, a: number, b = 0, extraDelay = 0) {
    const d = this.u.outDrv[i];
    if (d < 0) return;
    const m = maskOf(this.u.widths[i]);
    if (this.u.fault === 2 || !this.u.powered) { a = 0; b = m; }
    else if (this.u.fault === 1) { a &= ~1; b &= ~1; } // una salida deteriorada deja su bit bajo pegado a 0
    this.e.schedule(d, a & m, b & m, Math.max(1, Math.round((this.u.delay + extraDelay) * this.u.slow)));
  }
  num2(i: number, n: number) { if (n < 0) this.x(i); else this.out(i, n); }
  x(i: number) { const m = maskOf(this.u.widths[i]); this.out(i, m, m); }
  z(i: number) { this.out(i, 0, maskOf(this.u.widths[i])); }
  /** Pide volver a ser evaluado dentro de dt ns. */
  wake(dt: number, tag = 0) { this.e.wake(this.idx, dt, tag); }
}

export interface EngineTopology {
  units: LogicUnit[];
  netWidth: Int32Array;
  drvNet: Int32Array;
}

export interface EngineSnapshot {
  time: number; seq: number;
  drvA: number[]; drvB: number[]; netA: number[]; netB: number[]; conflict: number[]; pending: number[];
  states: any[];
  heap: number[][];
}

/**
 * Motor lógico dirigido por eventos. El tiempo es un entero en nanosegundos.
 * Los empates se resuelven por orden de creación, así que es determinista.
 * Retardo inercial: una salida sólo tiene un cambio pendiente; el nuevo reemplaza al anterior.
 */
export class LogicEngine {
  time = 0;
  netA: Int32Array; netB: Int32Array; conflict: Int32Array;
  drvA: Int32Array; drvB: Int32Array;
  readonly netWidth: Int32Array;
  readonly drvNet: Int32Array;
  readonly units: LogicUnit[];
  netDrivers: number[][]; netSinks: number[][];
  toggles: Uint32Array;
  events = 0;
  /** Se invoca cuando una red cambia de valor (lo usan las sondas y el dominio eléctrico). */
  onNet: ((net: number) => void) | null = null;
  private pending: Float64Array;
  private pendA: Int32Array; private pendB: Int32Array;
  private seq = 0;
  // Montículo binario en arrays paralelos: tiempo, secuencia, objetivo, a, b
  private hT: number[] = []; private hS: number[] = []; private hK: number[] = []; private hA: number[] = []; private hB: number[] = [];
  private ctx: EvalCtx;
  private dirtyUnit: Uint8Array; private dirtyNet: Uint8Array;
  private unitQ: number[] = []; private netQ: number[] = [];

  constructor(t: EngineTopology) {
    this.units = t.units; this.netWidth = t.netWidth; this.drvNet = t.drvNet;
    const n = t.netWidth.length, d = t.drvNet.length;
    this.netA = new Int32Array(n); this.netB = new Int32Array(n); this.conflict = new Int32Array(n);
    this.toggles = new Uint32Array(n);
    for (let i = 0; i < n; i++) this.netB[i] = maskOf(t.netWidth[i]);
    this.drvA = new Int32Array(d); this.drvB = new Int32Array(d);
    this.pending = new Float64Array(d); this.pendA = new Int32Array(d); this.pendB = new Int32Array(d);
    this.netDrivers = Array.from({ length: n }, () => []); this.netSinks = Array.from({ length: n }, () => []);
    for (let i = 0; i < d; i++) { this.drvB[i] = maskOf(t.netWidth[t.drvNet[i]]); this.netDrivers[t.drvNet[i]].push(i); }
    t.units.forEach((u, i) => {
      for (const x of new Set(u.inNet)) if (x >= 0) this.netSinks[x].push(i);
    });
    this.dirtyUnit = new Uint8Array(t.units.length); this.dirtyNet = new Uint8Array(n);
    this.ctx = new EvalCtx(this);
  }

  /** Evalúa todos los componentes una vez en el instante actual. */
  start() { for (let i = 0; i < this.units.length; i++) this.evalUnit(i, -1); }

  evalUnit(i: number, tag = -1) {
    const u = this.units[i];
    this.ctx.u = u; this.ctx.idx = i; this.ctx.wakeTag = tag;
    u.evaluate(this.ctx);
  }

  schedule(drv: number, a: number, b: number, delay: number) {
    if (this.pending[drv] > 0) {
      if (this.pendA[drv] === a && this.pendB[drv] === b) return;
      this.pending[drv] = 0; // cancela el cambio pendiente (retardo inercial)
    }
    if (this.drvA[drv] === a && this.drvB[drv] === b) return;
    const s = ++this.seq;
    this.pending[drv] = s; this.pendA[drv] = a; this.pendB[drv] = b;
    this.push(this.time + delay, s, drv, a, b);
  }
  wake(unit: number, dt: number, tag: number) { this.push(this.time + Math.max(1, Math.round(dt)), ++this.seq, -1 - unit, tag, 0); }

  /** Fuerza un driver externo (muestras del dominio eléctrico). Efecto inmediato en el próximo flush. */
  force(drv: number, a: number, b: number) {
    if (this.drvA[drv] === a && this.drvB[drv] === b) return;
    this.drvA[drv] = a; this.drvB[drv] = b; this.touchNet(this.drvNet[drv]);
  }
  private touchNet(n: number) { if (!this.dirtyNet[n]) { this.dirtyNet[n] = 1; this.netQ.push(n); } }

  /** Resuelve redes modificadas y evalúa a quienes dependen de ellas. */
  flush() {
    for (const n of this.netQ) {
      this.dirtyNet[n] = 0;
      if (this.resolve(n)) {
        this.toggles[n]++;
        for (const u of this.netSinks[n]) if (!this.dirtyUnit[u]) { this.dirtyUnit[u] = 1; this.unitQ.push(u); }
        this.onNet?.(n);
      }
    }
    this.netQ.length = 0;
    const q = this.unitQ; this.unitQ = [];
    for (const u of q) { this.dirtyUnit[u] = 0; this.evalUnit(u); }
  }

  private resolve(n: number) {
    const m = maskOf(this.netWidth[n]), ds = this.netDrivers[n];
    let a: number, b: number, conf = 0;
    if (ds.length === 1) { a = this.drvA[ds[0]]; b = this.drvB[ds[0]]; }
    else {
      let one = 0, zero = 0, x = 0;
      for (const d of ds) { const da = this.drvA[d], db = this.drvB[d]; one |= da & ~db; zero |= ~da & ~db; x |= da & db; }
      conf = one & zero & m; x = (x | conf) & m; one &= m & ~x; zero &= m & ~x;
      const z = m & ~(one | zero | x);
      a = one | x; b = x | z;
    }
    this.conflict[n] = conf;
    if (a === this.netA[n] && b === this.netB[n]) return false;
    this.netA[n] = a; this.netB[n] = b;
    return true;
  }

  get nextTime() { this.dropStale(); return this.hT.length ? this.hT[0] : Infinity; }
  private dropStale() { while (this.hT.length && this.hK[0] >= 0 && this.pending[this.hK[0]] !== this.hS[0]) this.pop(); }

  /** Procesa todos los eventos del próximo instante. Devuelve cuántos. */
  stepEvent(): number {
    const t = this.nextTime;
    if (t === Infinity) return 0;
    this.time = t;
    let c = 0;
    const wakes: number[] = [];
    while (this.hT.length && this.hT[0] === t) {
      const k = this.hK[0], s = this.hS[0], a = this.hA[0], b = this.hB[0];
      this.pop();
      if (k >= 0) {
        if (this.pending[k] !== s) continue;
        this.pending[k] = 0; this.drvA[k] = a; this.drvB[k] = b; this.touchNet(this.drvNet[k]); c++;
      } else { wakes.push(-1 - k, a); c++; }
    }
    this.flush();
    for (let i = 0; i < wakes.length; i += 2) this.evalUnit(wakes[i], wakes[i + 1]);
    this.events += c;
    return c;
  }

  /** Avanza hasta t (incluido) o hasta agotar el presupuesto de eventos. */
  runUntil(t: number, budget = Infinity): number {
    let used = 0;
    while (used < budget && this.nextTime <= t) used += this.stepEvent();
    if (this.nextTime > t) this.time = Math.max(this.time, t);
    return used;
  }

  private push(t: number, s: number, k: number, a: number, b: number) {
    const { hT, hS, hK, hA, hB } = this;
    let i = hT.length;
    hT.push(t); hS.push(s); hK.push(k); hA.push(a); hB.push(b);
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (hT[p] < t || (hT[p] === t && hS[p] < s)) break;
      hT[i] = hT[p]; hS[i] = hS[p]; hK[i] = hK[p]; hA[i] = hA[p]; hB[i] = hB[p]; i = p;
    }
    hT[i] = t; hS[i] = s; hK[i] = k; hA[i] = a; hB[i] = b;
  }
  private pop() {
    const { hT, hS, hK, hA, hB } = this;
    const t = hT.pop()!, s = hS.pop()!, k = hK.pop()!, a = hA.pop()!, b = hB.pop()!, n = hT.length;
    if (!n) return;
    let i = 0;
    for (;;) {
      let c = 2 * i + 1;
      if (c >= n) break;
      if (c + 1 < n && (hT[c + 1] < hT[c] || (hT[c + 1] === hT[c] && hS[c + 1] < hS[c]))) c++;
      if (t < hT[c] || (t === hT[c] && s < hS[c])) break;
      hT[i] = hT[c]; hS[i] = hS[c]; hK[i] = hK[c]; hA[i] = hA[c]; hB[i] = hB[c]; i = c;
    }
    hT[i] = t; hS[i] = s; hK[i] = k; hA[i] = a; hB[i] = b;
  }

  snapshot(): EngineSnapshot {
    return {
      time: this.time, seq: this.seq, drvA: [...this.drvA], drvB: [...this.drvB], netA: [...this.netA], netB: [...this.netB],
      conflict: [...this.conflict], pending: [...this.pending], states: this.units.map(u => structuredClone(u.state)),
      heap: this.hT.map((t, i) => [t, this.hS[i], this.hK[i], this.hA[i], this.hB[i]]),
    };
  }
  restore(s: EngineSnapshot): boolean {
    if (s.drvA.length !== this.drvA.length || s.netA.length !== this.netA.length || s.states.length !== this.units.length) return false;
    this.time = s.time; this.seq = s.seq;
    this.drvA.set(s.drvA); this.drvB.set(s.drvB); this.netA.set(s.netA); this.netB.set(s.netB); this.conflict.set(s.conflict); this.pending.set(s.pending);
    this.units.forEach((u, i) => { u.state = structuredClone(s.states[i]); });
    this.hT = s.heap.map(h => h[0]); this.hS = s.heap.map(h => h[1]); this.hK = s.heap.map(h => h[2]); this.hA = s.heap.map(h => h[3]); this.hB = s.heap.map(h => h[4]);
    for (const [, sq, k, a, b] of s.heap) if (k >= 0 && this.pending[k] === sq) { this.pendA[k] = a; this.pendB[k] = b; }
    return true;
  }
}
