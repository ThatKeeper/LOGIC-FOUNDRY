/**
 * Factorización LU dispersa con estructura fija.
 * El orden de eliminación (grado mínimo) y el relleno se calculan una sola vez;
 * después cada resolución recorre un programa lineal de operaciones.
 * No pivota: el análisis nodal con fuentes de Norton mantiene diagonales dominantes.
 */
export class SparseLU {
  readonly slots: number;
  private map: Map<number, number>;
  private prog: Int32Array;
  private back: Int32Array;
  readonly diag: Int32Array;
  vals: Float64Array; work: Float64Array;

  constructor(readonly n: number, pairs: Iterable<[number, number]>) {
    const adj: Set<number>[] = Array.from({ length: n }, () => new Set<number>());
    const map = this.map = new Map<number, number>();
    const slot = (i: number, j: number) => { const k = i * n + j; let s = map.get(k); if (s === undefined) map.set(k, s = map.size); return s; };
    this.diag = new Int32Array(n);
    for (let i = 0; i < n; i++) this.diag[i] = slot(i, i);
    for (const [i, j] of pairs) if (i !== j) { adj[i].add(j); adj[j].add(i); slot(i, j); slot(j, i); }
    const prog: number[] = [], back: number[] = [];
    const alive = new Set<number>(); for (let i = 0; i < n; i++) alive.add(i);
    while (alive.size) {
      let k = -1, best = Infinity;
      for (const i of alive) if (adj[i].size < best) { best = adj[i].size; k = i; if (best <= 1) break; }
      alive.delete(k);
      const nb = [...adj[k]];
      prog.push(k, slot(k, k), nb.length);
      for (const i of nb) {
        prog.push(i, slot(i, k), nb.length);
        for (const j of nb) { prog.push(slot(i, j), slot(k, j)); if (i !== j) adj[i].add(j); }
        adj[i].delete(k);
      }
      const b: number[] = [k, slot(k, k), nb.length];
      for (const j of nb) b.push(j, slot(k, j));
      back.unshift(...b);
    }
    this.prog = Int32Array.from(prog); this.back = Int32Array.from(back);
    this.slots = map.size; this.vals = new Float64Array(this.slots); this.work = new Float64Array(this.slots);
  }
  slotOf(i: number, j: number) { return this.map.get(i * this.n + j)!; }

  /** Resuelve A x = b. Conserva vals; escribe la solución en x. */
  solve(b: Float64Array, x: Float64Array) {
    const A = this.work, P = this.prog, B = this.back;
    A.set(this.vals); x.set(b);
    for (let p = 0; p < P.length;) {
      const k = P[p], piv = A[P[p + 1]], ni = P[p + 2]; p += 3;
      const xk = x[k];
      for (let c = 0; c < ni; c++) {
        const i = P[p], l = A[P[p + 1]] / piv, nj = P[p + 2]; p += 3;
        if (l !== 0) { for (let q = 0; q < nj; q++) A[P[p + 2 * q]] -= l * A[P[p + 2 * q + 1]]; x[i] -= l * xk; }
        p += 2 * nj;
      }
    }
    for (let p = 0; p < B.length;) {
      const k = B[p], piv = A[B[p + 1]], nj = B[p + 2]; p += 3;
      let s = x[k];
      for (let q = 0; q < nj; q++) s -= A[B[p + 2 * q + 1]] * x[B[p + 2 * q]];
      x[k] = s / piv; p += 2 * nj;
    }
  }
}
