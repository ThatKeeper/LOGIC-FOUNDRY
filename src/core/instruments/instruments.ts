import type { Simulator, Trace } from '../sim/simulator';
import type { End } from '../project/model';

export type MeterMode = 'V' | 'A' | 'R' | 'CONT';
export interface Reading { text: string; unit: string; note: string; value: number | null; beep?: boolean }
const pre: [number, string][] = [[1e6, 'M'], [1e3, 'k'], [1, ''], [1e-3, 'm'], [1e-6, 'µ'], [1e-9, 'n']];
/** Notación de ingeniería con cuatro cifras, como la pantalla de un multímetro. */
export function eng(v: number, unit: string): [string, string] {
  const a = Math.abs(v); if (a < 1e-10) return ['0.000', unit]; const [m, p] = pre.find(([m]) => a >= m * 0.9995) ?? pre[pre.length - 1], x = v / m, d = Math.abs(x) >= 99.95 ? 1 : Math.abs(x) >= 9.995 ? 2 : 3; return [x.toFixed(d), p + unit];
}
const none = (note: string): Reading => ({ text: '----', unit: '', note, value: null });

/** Mide entre dos puntas. Usa los datos del motor: nunca inventa un valor. */
export function measure(sim: Simulator, mode: MeterMode, red: End | null, black: End | null, wire?: string | null): Reading {
  if (mode === 'A') {
    if (!wire) return none('Coloca la pinza sobre un cable');
    const w = sim.wire(wire); if (!w) return none('Este cable sólo lleva señal digital: su corriente es despreciable');
    const [text, unit] = eng(w.i, 'A'); return { text, unit, value: w.i, note: w.broken ? 'El cable está cortado' : 'Positiva en el sentido en que se dibujó el cable' };
  }
  if (!red) return none('Coloca la punta roja en un terminal'); const a = sim.nodeOf(red.c, red.t); if (a < 0) return none('La punta roja ya no toca ningún terminal');
  const b = black ? sim.nodeOf(black.c, black.t) : -1; if (black && b < 0) return none('La punta negra ya no toca ningún terminal');
  if (mode === 'V') { const va = sim.voltage(a), vb = black ? sim.voltage(b) : 0; if (va === null || vb === null) return none('Punto flotante: no hay tensión definida'); const v = va - vb, [text, unit] = eng(v, 'V'); return { text, unit, value: v, note: !sim.isDriven(a) ? 'Punto flotante: la lectura no es fiable' : black ? '' : 'Respecto a masa' }; }
  if (!black) return none('Coloca también la punta negra');
  const r = sim.resistance(a, b);
  if (mode === 'CONT') return { text: r < 50 ? r.toFixed(1) : 'O.L', unit: r < 50 ? 'Ω' : '', value: r, note: r < 50 ? 'Hay continuidad' : 'Sin continuidad', beep: r < 50 };
  if (r === Infinity) return { text: 'O.L', unit: '', value: Infinity, note: 'Circuito abierto' }; const [text, unit] = eng(r, 'Ω'); return { text, unit, value: r, note: 'Medido con las fuentes apagadas' };
}

/** Valor de una traza en un instante, con búsqueda binaria. */
export function traceAt(t: Trace, time: number): number { let lo = 0, hi = t.t.length - 1; if (hi < 0 || t.t[0] > time) return -1; while (lo < hi) { const m = (lo + hi + 1) >> 1; if (t.t[m] <= time) lo = m; else hi = m - 1; } return lo; }
export interface TraceStats { min: number; max: number; pp: number; mean: number; freq: number | null; duty: number | null }
export function stats(t: Trace, from: number, to: number, scale = 1): TraceStats | null {
  const i0 = Math.max(0, traceAt(t, from)); let min = Infinity, max = -Infinity, area = 0, last = from; const val = (i: number) => (t.b[i] & 1 ? 0 : t.v[i] * scale); if (!t.t.length || to <= from) return null;
  for (let i = i0; i < t.t.length && t.t[i] <= to; i++) { const v = val(i); min = Math.min(min, v); max = Math.max(max, v); const e = i + 1 < t.t.length ? Math.min(to, t.t[i + 1]) : to, s = Math.max(last, t.t[i]); if (e > s) { area += v * (e - s); last = e; } }
  if (min === Infinity) return null; const mid = (min + max) / 2, ups: number[] = []; let p = val(i0);
  if (max - min > 0.05) for (let i = i0 + 1; i < t.t.length && t.t[i] <= to; i++) { const v = val(i); if (p < mid && v >= mid) ups.push(t.t[i]); p = v; }
  const span = ups.length > 1 ? ups[ups.length - 1] - ups[0] : 0;
  let hi = 0; if (span) { let q = traceAt(t, ups[0]); for (; q < t.t.length && t.t[q] < ups[ups.length - 1]; q++) if (val(q) >= mid) hi += Math.min(ups[ups.length - 1], t.t[q + 1] ?? to) - t.t[q]; }
  return { min, max, pp: max - min, mean: area / (to - from), freq: span ? ((ups.length - 1) * 1e9) / span : null, duty: span ? hi / span : null };
}
/** Último flanco de subida antes de un instante: sirve de disparo al osciloscopio. */
export function lastEdge(t: Trace, level: number, before: number, scale = 1): number | null { for (let i = traceAt(t, before); i > 0; i--) if (t.v[i] * scale >= level && t.v[i - 1] * scale < level) return t.t[i]; return null; }
export function temperature(sim: Simulator, id: string) { const h = sim.topHealth(id); return h ? h.temp : null; }
