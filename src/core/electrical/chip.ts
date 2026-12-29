import type { ElectricalModel, LimitCheck, PinDef } from '../components/types';
import { CHIP } from '../components/types';
import type { EComp, Stamper } from './solver';

/**
 * Modelo eléctrico de un circuito integrado digital.
 * - Salida a 1/0: resistencia hacia su alimentación/masa.
 * - Entrada: alta impedancia, con diodos de protección que conducen fuera de los raíles.
 * - Alimentación por pines opcional; si no, se supone un raíl ideal de 5 V.
 * st.a/st.b guardan el nivel lógico que cada salida quiere imponer.
 */
export interface ChipState { pins: PinDef[]; vcc: number; gnd: number; a: number[]; b: number[]; v: number; imax: number; vload: number; vin: number }
const G = 1 / CHIP.rout, GC = 1 / 50;

export const chipModel: ElectricalModel = {
  nonlinear: true,
  stamp(s: Stamper, e: EComp) {
    const t = e.st as ChipState, rail = t.vcc < 0;
    const hi = (i: number, g: number) => (rail ? s.tie(i, CHIP.vNominal, g) : s.cond(i, t.vcc, g)), lo = (i: number, g: number) => (rail ? s.tie(i, 0, g) : s.cond(i, t.gnd, g));
    const V = rail ? CHIP.vNominal : s.v(t.vcc) - s.v(t.gnd), g0 = rail ? 0 : s.v(t.gnd);
    if (!rail) {
      s.cond(t.vcc, t.gnd, e.failMode ? 1e-6 : CHIP.iq / CHIP.vNominal);
      if (!e.failMode) {
        if (V > CHIP.vMax + 1) s.nl(t.vcc, t.gnd, (V - CHIP.vMax - 1) * 0.1, 0.1, V);
        else if (V < -0.6) s.nl(t.vcc, t.gnd, (V + 0.6) * 0.3, 0.3, V);
      }
    }
    t.pins.forEach((p, i) => {
      if (i === t.vcc || i === t.gnd) return;
      const z = !t.a[i] && t.b[i];
      if (p.dir !== 'in' && !z && !e.failMode && (rail || V > 0.5)) { if (t.b[i]) { hi(i, 5e-4); lo(i, 5e-4); } else if (t.a[i]) hi(i, G); else lo(i, G); return; }
      if (e.failMode) return;
      const v = s.v(i) - g0, vd = Math.max(0, V);
      if (v > vd + 0.5) { if (rail) s.tie(i, vd + 0.5, GC); else { s.cond(i, t.vcc, GC); s.cur(t.vcc, i, 0.5 * GC); } }
      else if (v < -0.5) { if (rail) s.tie(i, -0.5, GC); else { s.cond(i, t.gnd, GC); s.cur(i, t.gnd, 0.5 * GC); } }
    });
  },
  post(e, v) {
    const t = e.st as ChipState, rail = t.vcc < 0, V = rail ? CHIP.vNominal : v(t.vcc) - v(t.gnd), g0 = rail ? 0 : v(t.gnd), top = g0 + V;
    let p = rail ? CHIP.vNominal * CHIP.iq : 0; t.imax = 0; t.vload = 0; t.vin = 0; t.v = V;
    if (!rail) p += V * V * (e.failMode ? 1e-6 : CHIP.iq / CHIP.vNominal);
    if (!e.failMode && !rail) { if (V > CHIP.vMax + 1) p += V * (V - CHIP.vMax - 1) * 0.1; else if (V < -0.6) p += V * (V + 0.6) * 0.3; }
    t.pins.forEach((q, i) => {
      if (i === t.vcc || i === t.gnd || e.failMode) return;
      const x = v(i), z = !t.a[i] && t.b[i];
      if (q.dir !== 'in' && !z && (rail || V > 0.5)) {
        const d = t.b[i] ? 0 : t.a[i] ? top - x : x - g0, I = d * G; p += Math.abs(d * I);
        if (Math.abs(I) > t.imax) { t.imax = Math.abs(I); t.vload = t.a[i] ? x - g0 : top - x; }
      } else { const over = Math.max(x - top - 0.5, g0 - 0.5 - x); if (over > 0) { t.vin = Math.max(t.vin, Math.abs(x - g0)); p += over * GC * Math.max(over, Math.abs(x - g0)); } }
    });
    e.i = t.imax; e.p = p;
  },
  limits(e): LimitCheck[] {
    const t = e.st as ChipState, l: LimitCheck[] = [
      { param: 'Corriente de salida', value: t.imax, limit: 0.025, unit: 'A', cause: t.imax > 0.025 && t.vload / t.imax < 5 ? 'short' : 'overcurrent' },
      { param: 'Tensión en una entrada', value: t.vin, limit: Math.max(0.5, t.v + 0.5), unit: 'V', cause: 'incompatible' },
    ];
    if (t.vcc >= 0) l.push({ param: 'Tensión de alimentación', value: t.v, limit: CHIP.vMax, unit: 'V', cause: 'overvoltage' }, { param: 'Alimentación invertida', value: Math.max(0, -t.v), limit: 0.6, unit: 'V', cause: 'polarity' });
    return l;
  },
  drives(e) { const t = e.st as ChipState, r: number[] = []; if (e.failMode) return r; t.pins.forEach((p, i) => { if ((p.dir === 'out' || p.dir === 'io') && (t.a[i] || !t.b[i]) && t.v > 0.5) r.push(i); }); return r; },
  conducts(e) { const t = e.st as ChipState; return t.vcc < 0 ? [] : [[t.vcc, t.gnd, CHIP.iq / CHIP.vNominal]]; },
};
