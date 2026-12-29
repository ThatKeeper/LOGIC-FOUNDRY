import type { ComponentDef, ElectricalModel, FailMode, LimitCheck, PinDef, Props, ThermalSpec } from './types';
import { twoTerm } from './types';
import { junction } from '../electrical/junction';
import { GOFF, type EComp } from '../electrical/solver';

const lim = (param: string, value: number, limit: number, unit: string, cause: LimitCheck['cause']): LimitCheck => ({ param, value, limit, unit, cause });
/** Corriente excesiva: se llama cortocircuito cuando la carga vista es casi nula. */
const iLim = (i: number, max: number, vLoad = Infinity) => lim('Corriente', Math.abs(i), max, 'A', Math.abs(i) > max && vLoad / Math.max(Math.abs(i), 1e-9) < 0.6 ? 'short' : 'overcurrent');
const e = (name: string, x: number, y: number, side: PinDef['side'], hint?: string): PinDef => ({ name, dir: 'e', width: 1, x, y, side, hint });

/** Resistencia efectiva de un bipolo óhmico según su avería. */
const ohmic = (r: (p: Props, c: EComp) => number, extra: Partial<ElectricalModel> = {}): ElectricalModel => {
  const R = (c: EComp) => c.failMode === 'open' ? 1 / GOFF : c.failMode === 'short' ? 0.05 : Math.max(1e-3, r(c.props, c));
  return {
    stamp: (s, c) => s.cond(0, 1, 1 / R(c)),
    post: (c, v) => { const dv = v(0) - v(1); c.i = dv / R(c); c.p = dv * c.i; },
    conducts: c => [[0, 1, 1 / R(c)]],
    ...extra,
  };
};

export const LED_COLORS: Record<string, { l: string; vf: number; rgb: string }> = {
  red: { l: 'Rojo', vf: 1.8, rgb: '#ff4a3d' }, green: { l: 'Verde', vf: 2.1, rgb: '#5dff7a' }, yellow: { l: 'Ámbar', vf: 2.0, rgb: '#ffc13d' },
  blue: { l: 'Azul', vf: 3.0, rgb: '#4aa8ff' }, white: { l: 'Blanco', vf: 3.1, rgb: '#e8f4ff' },
};
export const pColor = { key: 'color', label: 'Color', type: 'select' as const, def: 'red', options: Object.entries(LED_COLORS).map(([v, c]) => ({ v, l: c.l })) };

/** Diodo genérico con ruptura inversa. */
const diode = (par: (p: Props) => { Is: number; nVt: number; Rs: number; vbr: number; imax: number }, fail: (cause: string) => FailMode): ElectricalModel => {
  const ig = (c: EComp, V: number) => {
    if (c.failMode === 'open') return { i: V * GOFF, g: GOFF };
    if (c.failMode === 'short') return { i: V / 0.2, g: 5 };
    const q = par(c.props);
    if (V < -q.vbr) { const r = 5 + q.Rs; return { i: (V + q.vbr) / r - q.Is, g: 1 / r }; }
    return junction(V, q.Is, q.nVt, q.Rs);
  };
  return {
    nonlinear: true, init: () => ({ g: 0 }),
    stamp: (s, c) => { const V = s.v(0) - s.v(1), r = ig(c, V); s.nl(0, 1, r.i, r.g, V); },
    post: (c, v) => { const V = v(0) - v(1), r = ig(c, V); c.i = r.i; c.p = Math.abs(V * r.i); c.st.g = Math.abs(V) > 1e-3 ? r.i / V : 0; c.st.v = V; },
    conducts: c => [[0, 1, c.st.g]],
    rest: c => c.failMode === 'short' ? [[0, 1, 5]] : [],
    limits: (c, v) => { const q = par(c.props), V = v(0) - v(1); return [iLim(c.i, q.imax), lim('Tensión inversa', Math.max(0, -V), q.vbr, 'V', q.vbr < 10 ? 'polarity' : 'overvoltage')]; },
    failMode: cause => fail(cause),
  };
};

const RES_THERMAL = (p: Props): ThermalSpec => ({ rth: 70 / p.power, c: 0.08 * p.power, tWarn: 110, tDamage: 165, tFail: 300, tDestroy: 420 });

/** Transistor bipolar (Ebers-Moll de transporte). sign=1 NPN, -1 PNP. Terminales: B, C, E. */
const bjt = (sign: 1 | -1): ElectricalModel => {
  const Is = 1e-13, nVt = 0.0262, Rs = 0.4, bR = 3;
  const calc = (c: EComp, vb: number, vc: number, ve: number) => {
    const f = junction(sign * (vb - ve), Is, nVt, Rs), r = junction(sign * (vb - vc), Is, nVt, Rs), bF = Math.max(5, c.props.beta * c.integrity);
    return { f, r, bF, ic: sign * (f.i - r.i * (1 + 1 / bR)), ib: sign * (f.i / bF + r.i / bR) };
  };
  return {
    nonlinear: true, init: () => ({ g: 0 }),
    stamp: (s, c) => {
      if (c.failMode === 'short') { s.cond(1, 2, 5); s.cond(0, 2, 1); return; }
      if (c.failMode) { s.cond(1, 2, GOFF); s.cond(0, 2, GOFF); return; }
      const vb = s.v(0), vc = s.v(1), ve = s.v(2), q = calc(c, vb, vc, ve), { f, r, bF } = q;
      // Derivadas respecto a vb, vc, ve (el signo se cancela al derivar)
      const dIc = [f.g - r.g * (1 + 1 / bR), r.g * (1 + 1 / bR), -f.g], dIb = [f.g / bF + r.g / bR, -r.g / bR, -f.g / bF];
      const V = [vb, vc, ve];
      let kc = q.ic, kb = q.ib;
      for (let j = 0; j < 3; j++) { s.add(1, j, dIc[j]); s.add(0, j, dIb[j]); s.add(2, j, -dIc[j] - dIb[j]); kc -= dIc[j] * V[j]; kb -= dIb[j] * V[j]; }
      s.rhs(1, -kc); s.rhs(0, -kb); s.rhs(2, kc + kb);
      s.cond(1, 2, 1e-8); s.cond(0, 2, 1e-8);
    },
    post: (c, v) => {
      const vb = v(0), vc = v(1), ve = v(2);
      if (c.failMode) { c.i = c.failMode === 'short' ? (vc - ve) * 5 : 0; c.p = Math.abs((vc - ve) * c.i); c.st.g = c.failMode === 'short' ? 5 : 0; c.st.ib = 0; return; }
      const q = calc(c, vb, vc, ve); c.i = q.ic; c.st.ib = q.ib; c.p = Math.abs(q.ic * (vc - ve)) + Math.abs(q.ib * (vb - ve)); c.st.g = Math.abs(q.ic) / Math.max(0.01, Math.abs(vc - ve));
    },
    conducts: c => [[1, 2, c.st.g], [0, 2, Math.abs(c.st.ib ?? 0)]],
    rest: c => c.failMode === 'short' ? [[1, 2, 5]] : [],
    limits: (c, v) => [iLim(c.i, c.props.imax), lim('Corriente de base', Math.abs(c.st.ib ?? 0), 0.1, 'A', 'overcurrent'), lim('Tensión C-E', Math.abs(v(1) - v(2)), 45, 'V', 'overvoltage'), lim('Tensión inversa B-E', Math.max(0, -sign * (v(0) - v(2))), 6, 'V', 'polarity')],
    failMode: cause => (cause === 'overcurrent' ? 'open' : 'short'),
  };
};

const nmos: ElectricalModel = {
  nonlinear: true, init: () => ({ g: 0 }),
  // Terminales: G, D, S. Modelo cuadrático de nivel 1 más diodo de cuerpo.
  stamp: (s, c) => {
    if (c.failMode) { s.cond(1, 2, c.failMode === 'short' ? 5 : GOFF); return; }
    const m = mos(c, s.v(0), s.v(1), s.v(2)), V = [s.v(0), s.v(1), s.v(2)], d = [m.gm, m.gds, -m.gm - m.gds];
    if (m.sw) { d[1] = m.gm + m.gds; d[2] = -m.gds; d[0] = -m.gm; }
    let k = m.id;
    for (let j = 0; j < 3; j++) { s.add(1, j, d[j]); s.add(2, j, -d[j]); k -= d[j] * V[j]; }
    s.rhs(1, -k); s.rhs(2, k); s.cond(1, 2, 1e-8);
    const bd = junction(s.v(2) - s.v(1), 1e-10, 0.04, 0.1); s.nl(2, 1, bd.i, bd.g, s.v(2) - s.v(1));
  },
  post: (c, v) => {
    const dv = v(1) - v(2);
    if (c.failMode) { c.i = c.failMode === 'short' ? dv * 5 : 0; c.p = Math.abs(dv * c.i); c.st.g = c.failMode === 'short' ? 5 : 0; return; }
    c.i = mos(c, v(0), v(1), v(2)).id - junction(-dv, 1e-10, 0.04, 0.1).i; c.p = Math.abs(c.i * dv); c.st.g = Math.abs(c.i) / Math.max(0.01, Math.abs(dv));
  },
  conducts: c => [[1, 2, c.st.g]], rest: c => c.failMode === 'short' ? [[1, 2, 5]] : [],
  limits: (c, v) => [iLim(c.i, c.props.imax), lim('Tensión D-S', Math.abs(v(1) - v(2)), 55, 'V', 'overvoltage'), lim('Tensión G-S', Math.abs(v(0) - v(2)), 20, 'V', 'overvoltage')],
  failMode: cause => (cause === 'overcurrent' ? 'open' : 'short'),
};
function mos(c: EComp, vg: number, vd: number, vs: number) {
  const sw = vd < vs; if (sw) [vd, vs] = [vs, vd];
  const k = 0.8 * c.integrity, ov = vg - vs - 2, ds = vd - vs;
  let id = 0, gm = 0, gds = 1e-9;
  if (ov > 0) {
    if (ds < ov) { id = k * (ov * ds - ds * ds / 2); gm = k * ds; gds = k * (ov - ds) + 1e-9; }
    else { id = (k / 2) * ov * ov * (1 + 0.01 * (ds - ov)); gm = k * ov; gds = (k / 2) * ov * ov * 0.01 + 1e-9; }
  }
  return { id: sw ? -id : id, gm, gds, sw };
}

const BAT: Record<string, { l: string; v: number; r: number; imax: number; rth: number; c: number }> = {
  AA: { l: 'AA 1,5 V', v: 1.5, r: 0.2, imax: 2, rth: 22, c: 1.2 }, '9V': { l: 'Bloque 9 V', v: 9, r: 1.5, imax: 0.8, rth: 14, c: 2.2 },
  LiPo: { l: 'Li-Po 3,7 V', v: 3.7, r: 0.05, imax: 8, rth: 9, c: 3 }, SLA: { l: 'Plomo 12 V', v: 12, r: 0.04, imax: 30, rth: 1.2, c: 30 },
};
export const BATTERIES = BAT;
const batV = (c: EComp) => { const s = c.st.soc; return BAT[c.props.type].v * (s <= 0 ? 0 : 0.8 + 0.2 * Math.min(1, s * 1.2) - (s < 0.08 ? (0.08 - s) * 6 : 0)); };

const motorModel = (fan: boolean): ElectricalModel => {
  const R = (c: EComp) => c.failMode === 'open' ? 1 / GOFF : c.props.vn * c.props.vn / (fan ? 7 : 6);
  const emf = (c: EComp) => 0.85 * c.props.vn * c.st.u;
  return {
    nonlinear: fan, init: () => ({ u: 0, ang: 0 }),
    stamp: (s, c) => {
      if (fan && s.v(0) - s.v(1) < 0) { s.cond(0, 1, 1e-6); return; } // electrónica de conmutación: no conduce al revés
      const g = 1 / R(c); s.cond(0, 1, g); s.cur(1, 0, c.failMode ? 0 : g * emf(c));
    },
    post: (c, v) => {
      const V = v(0) - v(1);
      c.i = c.failMode || (fan && V < 0) ? 0 : (V - emf(c)) / R(c);
      const over = Math.max(0, Math.abs(c.st.u) - 1.3);
      c.p = c.i * c.i * R(c) + 5 * over * over;
      if (c.failMode) c.p = 0;
    },
    step: (c, dt) => {
      const iRun = 0.15 * c.props.vn / R(c), u = c.st.u, jam = c.props.jam && !fan;
      const drag = 0.3 * Math.tanh(u * 40) + 0.7 * u, drive = (c.i / iRun) * Math.max(0.3, c.integrity);
      let nu = jam || c.failMode ? u * Math.exp(-dt * (jam ? 200 : 3)) : u + (dt / 0.9) * (Math.abs(u) < 0.01 && Math.abs(drive) < 0.35 ? -u : drive - drag);
      if (Math.abs(nu) < 1e-4) nu = 0;
      c.st.u = Math.max(-4, Math.min(4, nu)); c.st.ang = (c.st.ang + c.st.u * dt * 4) % 1;
      return Math.abs(nu - u) > 1e-5 * dt * 1e3;
    },
    conducts: c => [[0, 1, 1 / R(c)]],
    limits: (c, v) => {
      const V = v(0) - v(1), l = [iLim(c.i, 0.7 * c.props.vn / R(c)), lim('Tensión', Math.abs(V), c.props.vn * 1.5, 'V', 'overvoltage')];
      if (fan) l.push(lim('Tensión inversa', Math.max(0, -V), 0.5, 'V', 'polarity'));
      return l;
    },
    failMode: () => 'open',
  };
};

const psuModel = (adj: boolean): ElectricalModel => ({
  source: true, nonlinear: true, init: () => ({ cc: false }),
  stamp: (s, c) => {
    if (c.failMode || (adj && !c.props.on)) { s.cond(0, 1, 1e-4); return; }
    const V = s.v(0) - s.v(1), g = 1 / 0.03, L = adj ? c.props.ilim : c.props.imax * 6, I = (c.props.volts - V) * g;
    if (!c.st.cc && I > L * 1.0001) c.st.cc = true; else if (c.st.cc && V >= c.props.volts) c.st.cc = false;
    if (c.st.cc) { s.cond(0, 1, 1e-3); s.cur(1, 0, L + 1e-3 * 0); } else s.vsrc(0, 1, c.props.volts, g);
  },
  post: (c, v) => {
    const V = v(0) - v(1);
    if (c.failMode || (adj && !c.props.on)) { c.i = 0; c.p = 0; return; }
    c.i = c.st.cc ? (adj ? c.props.ilim : c.props.imax * 6) - V * 1e-3 : (c.props.volts - V) / 0.03;
    const x = c.i / (adj ? 20 : c.props.imax); c.p = adj ? 0.5 : 0.5 + 6 * x * x;
    c.st.v = V;
  },
  conducts: () => [], rest: () => [],
  limits: (c, v) => adj ? [] : [iLim(c.i, c.props.imax, Math.abs(v(0) - v(1)))],
  failMode: () => 'dead',
});

const pcbPairs = (p: Props) => { const r: [number, number][] = []; for (let y = 0; y < p.rows; y++) for (let x = 0; x < p.cols - 1; x++) r.push([y * p.cols + x, y * p.cols + x + 1]); return r; };
const TRACK_R = 0.015;

const N = (key: string, label: string, def: number, min: number, max: number, unit = '', step?: number) => ({ key, label, type: 'number' as const, def, min, max, unit, step });

export const ELECTRICAL: ComponentDef[] = [
  {
    kind: 'gnd', name: 'Masa (GND)', category: 'electrical', desc: 'Referencia de 0 V. Todas las tensiones se miden respecto a ella.',
    help: 'Un circuito eléctrico necesita un camino de ida y otro de vuelta. Colocar masa en el polo negativo permite comparar tensiones entre partes distintas.',
    props: [], shape: () => ({ w: 2, h: 2, pins: [e('GND', 1, 0, 'T')] }),
    electrical: { source: true, stamp: s => s.tie(0, 0, 1e3), post: c => { c.i = 0; c.p = 0; }, conducts: () => [] },
  },
  {
    kind: 'vcc', name: 'Raíl de alimentación', category: 'electrical', desc: 'Terminal de tensión fija respecto a masa. Práctico para no cablear la fuente a cada punto.',
    props: [N('volts', 'Tensión', 5, 0, 48, 'V')], shape: () => ({ w: 2, h: 2, pins: [e('V+', 1, 2, 'B')] }),
    electrical: { source: true, stamp: (s, c) => s.tie(0, c.failMode ? 0 : c.props.volts, c.failMode ? GOFF : 20), post: (c, v) => { c.i = c.failMode ? 0 : (c.props.volts - v(0)) * 20; c.p = c.i * c.i * 0.05; }, conducts: () => [], limits: (c, v) => [iLim(c.i, 5, Math.abs(v(0)))], failMode: () => 'dead' },
    thermal: { rth: 40, c: 0.4, tWarn: 70, tDamage: 110, tFail: 180 }, failures: 'Se funde si entrega mucho más de 5 A de forma sostenida.',
  },
  {
    kind: 'psu', name: 'Fuente de alimentación', category: 'electrical', desc: 'Fuente fija sin protección electrónica: puede entregar hasta seis veces su corriente nominal antes de averiarse.',
    props: [N('volts', 'Tensión', 5, 1, 48, 'V'), N('imax', 'Corriente nominal', 3, 0.1, 20, 'A')],
    shape: () => ({ w: 8, h: 6, pins: [e('+', 8, 2, 'R'), e('-', 8, 4, 'R')] }), electrical: psuModel(false),
    thermal: { rth: 12, c: 0.5, tWarn: 65, tDamage: 90, tFail: 140 }, failures: 'Un cortocircuito sostenido la recalienta y deja de entregar tensión.',
  },
  {
    kind: 'psu-adj', name: 'Fuente regulable', category: 'electrical', desc: 'Fuente de laboratorio con tensión y límite de corriente ajustables. Al alcanzar el límite pasa a corriente constante (CC).',
    help: 'Es la forma segura de probar un montaje: con el límite bajo, un cortocircuito no llega a quemar nada.',
    props: [N('volts', 'Tensión', 5, 0, 30, 'V', 0.1), N('ilim', 'Límite de corriente', 0.5, 0.01, 10, 'A', 0.01), { key: 'on', label: 'Salida activa', type: 'bool', def: true }],
    shape: () => ({ w: 10, h: 6, pins: [e('+', 10, 2, 'R'), e('-', 10, 4, 'R')] }), electrical: psuModel(true), interactive: true,
    thermal: { rth: 6, c: 1, tWarn: 65, tDamage: 95, tFail: 140 }, failures: 'Está protegida: limita la corriente en lugar de averiarse.',
  },
  {
    kind: 'battery', name: 'Batería', category: 'electrical', desc: 'Fuente con resistencia interna y carga finita. La tensión cae al agotarse o al exigirle demasiada corriente.',
    props: [{ key: 'type', label: 'Tipo', type: 'select', def: '9V', options: Object.entries(BAT).map(([v, b]) => ({ v, l: b.l })) }, N('mah', 'Capacidad', 500, 1, 50000, 'mAh'), N('charge', 'Carga inicial', 100, 0, 100, '%')],
    shape: () => ({ w: 6, h: 4, pins: [e('+', 6, 1, 'R'), e('-', 6, 3, 'R')] }),
    electrical: {
      source: true, init: p => ({ soc: p.charge / 100 }),
      stamp: (s, c) => c.failMode ? s.cond(0, 1, 1e-3) : s.vsrc(0, 1, batV(c), 1 / BAT[c.props.type].r),
      post: (c, v) => { if (c.failMode) { c.i = 0; c.p = 0; return; } const r = BAT[c.props.type].r; c.i = (batV(c) - (v(0) - v(1))) / r; c.p = c.i * c.i * r; },
      step: (c, dt) => { const old = batV(c); c.st.soc = Math.max(0, Math.min(1, c.st.soc - (c.i * dt) / (c.props.mah * 3.6))); if (Math.abs(batV(c) - (c.st.v0 ?? old)) > 0.002) { c.st.v0 = batV(c); return true; } c.st.v0 ??= old; return false; },
      conducts: () => [], limits: (c, v) => [iLim(c.i, BAT[c.props.type].imax, Math.abs(v(0) - v(1))), lim('Corriente de carga', Math.max(0, -c.i), 0.5, 'A', 'polarity')], failMode: () => 'dead',
    },
    thermal: p => ({ rth: BAT[p.type].rth, c: BAT[p.type].c * 0.3, tWarn: 55, tDamage: 75, tFail: 120, tDestroy: 200 }), failures: 'En cortocircuito se calienta por su resistencia interna hasta hincharse.',
  },
  {
    kind: 'resistor', name: 'Resistencia', category: 'electrical', desc: 'Limita la corriente. Disipa calor según P = I²·R.',
    help: 'Para un LED: R = (Vfuente − Vled) / Iled. Con 5 V, un LED rojo de 1,8 V y 15 mA salen unos 220 Ω.',
    props: [N('ohms', 'Resistencia', 330, 0.1, 1e7, 'Ω'), { key: 'power', label: 'Potencia nominal', type: 'select', def: 0.25, options: [{ v: 0.25, l: '1/4 W' }, { v: 0.5, l: '1/2 W' }, { v: 1, l: '1 W' }, { v: 5, l: '5 W' }] }],
    shape: () => twoTerm('A', 'B'),
    electrical: ohmic((p, c) => p.ohms * (1 + (1 - c.integrity) * 1.5), { limits: c => [lim('Potencia', c.p, c.props.power, 'W', 'overload')], failMode: () => 'open' }),
    thermal: RES_THERMAL, failures: 'Por encima de su potencia se oscurece y su valor sube; si persiste, se abre.',
  },
  {
    kind: 'capacitor', name: 'Capacitor', category: 'electrical', desc: 'Almacena carga. Los electrolíticos tienen polaridad.',
    props: [N('uf', 'Capacidad', 100, 0.001, 1e5, 'µF'), N('vmax', 'Tensión máxima', 16, 1, 450, 'V'), { key: 'type', label: 'Tipo', type: 'select', def: 'elec', options: [{ v: 'elec', l: 'Electrolítico' }, { v: 'cer', l: 'Cerámico' }] }],
    shape: () => twoTerm('+', '-', 4),
    electrical: {
      nonlinear: true, init: () => ({ vc: 0, dt: 1e-3 }),
      stamp: (s, c) => {
        if (c.failMode) { s.cond(0, 1, c.failMode === 'short' ? 2 : GOFF); return; }
        const C = c.props.uf * 1e-6 * Math.max(0.05, c.integrity), g = 1 / (0.05 + c.st.dt / C), V = s.v(0) - s.v(1), l = capLeak(c, V);
        s.cond(0, 1, g); s.cur(1, 0, g * c.st.vc); s.nl(0, 1, l.i, l.g, V);
      },
      post: (c, v) => {
        const V = v(0) - v(1);
        if (c.failMode) { c.i = c.failMode === 'short' ? V * 2 : 0; c.p = Math.abs(V * c.i); return; }
        const C = c.props.uf * 1e-6 * Math.max(0.05, c.integrity), l = capLeak(c, V); c.st.ic = (V - c.st.vc) / (0.05 + c.st.dt / C); c.i = c.st.ic + l.i; c.p = c.st.ic * c.st.ic * 0.05 + Math.abs(V * l.i);
      },
      step: (c, dt) => { if (c.failMode) return false; const d = (c.st.ic * dt) / (c.props.uf * 1e-6 * Math.max(0.05, c.integrity)); c.st.vc += d; return Math.abs(d) > 1e-6; },
      conducts: c => [[0, 1, c.failMode === 'open' ? 0 : 1e-3]], rest: c => c.failMode === 'short' ? [[0, 1, 2]] : [],
      limits: (c, v) => { const V = v(0) - v(1), l = [lim('Tensión', Math.abs(V), c.props.vmax, 'V', 'overvoltage')]; if (c.props.type === 'elec') l.push(lim('Tensión inversa', Math.max(0, -V), 1, 'V', 'polarity')); return l; },
      failMode: cause => (cause === 'overvoltage' ? 'short' : 'open'),
    },
    thermal: { rth: 60, c: 0.05, tWarn: 60, tDamage: 85, tFail: 130, tDestroy: 165 }, failures: 'Con exceso de tensión o polaridad invertida aumenta la fuga, pierde capacidad y acaba reventando la válvula.',
  },
  {
    kind: 'diode', name: 'Diodo', category: 'electrical', desc: 'Conduce en un solo sentido, de ánodo (A) a cátodo (K).',
    props: [N('imax', 'Corriente máxima', 1, 0.05, 10, 'A'), N('vr', 'Tensión inversa máx.', 50, 2, 1000, 'V')], shape: () => twoTerm('A', 'K', 4),
    electrical: diode(p => ({ Is: 1e-9, nVt: 0.045, Rs: 0.08 / p.imax, vbr: p.vr, imax: p.imax }), c => (c === 'overvoltage' ? 'short' : 'open')),
    thermal: p => ({ rth: 75 / p.imax, c: 0.03 * p.imax, tWarn: 95, tDamage: 140, tFail: 210, tDestroy: 320 }), failures: 'Sobretensión inversa: queda en corto. Sobrecorriente: se abre.',
  },
  {
    kind: 'zener', name: 'Diodo Zener', category: 'electrical', desc: 'Conduce en inversa a una tensión precisa. Se usa como referencia o protección.',
    props: [N('vz', 'Tensión Zener', 5.1, 2, 50, 'V'), N('imax', 'Corriente máxima', 0.1, 0.01, 2, 'A')], shape: () => twoTerm('A', 'K', 4),
    electrical: { ...diode(p => ({ Is: 1e-9, nVt: 0.045, Rs: 0.3, vbr: p.vz, imax: p.imax }), () => 'short'), limits: c => [iLim(c.i, c.props.imax)] },
    thermal: { rth: 180, c: 0.015, tWarn: 95, tDamage: 140, tFail: 210, tDestroy: 320 }, failures: 'Por sobrecorriente termina en cortocircuito.',
  },
  {
    kind: 'led-e', name: 'Diodo LED', category: 'electrical', desc: 'LED real: necesita limitar su corriente. Trabaja bien entre 5 y 20 mA; el máximo es 30 mA.',
    help: 'Un LED no limita su propia corriente. Conectado directamente a una batería se quema en décimas de segundo: añade una resistencia en serie.',
    props: [pColor], shape: () => twoTerm('A', 'K', 4),
    electrical: diode(p => ({ Is: 0.01 / Math.exp(LED_COLORS[p.color].vf / 0.05), nVt: 0.05, Rs: 8, vbr: 5, imax: 0.03 }), () => 'open'),
    thermal: { rth: 620, c: 0.0035, tWarn: 75, tDamage: 95, tFail: 170, tDestroy: 700 }, failures: 'Por sobrecorriente pierde brillo y se funde. No soporta más de 5 V en inversa.',
  },
  {
    kind: 'lamp', name: 'Lámpara', category: 'electrical', desc: 'Bombilla incandescente. Brilla según la potencia que recibe.',
    props: [N('vn', 'Tensión nominal', 6, 1, 48, 'V'), N('watts', 'Potencia', 1.5, 0.1, 40, 'W')], shape: () => twoTerm('A', 'B', 4),
    electrical: ohmic(p => p.vn * p.vn / p.watts, { limits: (c, v) => [lim('Tensión', Math.abs(v(0) - v(1)), c.props.vn * 1.25, 'V', 'overvoltage')], failMode: () => 'open' }),
    thermal: p => ({ rth: 90 / p.watts, c: 0.006 * p.watts, tWarn: 150, tDamage: 190, tFail: 330 }), failures: 'Con sobretensión se rompe el filamento.',
  },
  {
    kind: 'npn', name: 'Transistor NPN', category: 'electrical', desc: 'Una corriente pequeña en la base controla otra mayor entre colector y emisor.',
    props: [N('beta', 'Ganancia β', 150, 10, 800), N('imax', 'Ic máxima', 0.6, 0.05, 15, 'A')], shape: () => ({ w: 4, h: 4, pins: [e('B', 0, 2, 'L'), e('C', 3, 0, 'T'), e('E', 3, 4, 'B')] }), electrical: bjt(1),
    thermal: p => ({ rth: 120 / Math.sqrt(p.imax), c: 0.02, tWarn: 85, tDamage: 125, tFail: 180, tDestroy: 280 }), failures: 'Por calor o sobretensión queda en corto C-E; por exceso de corriente se abre.',
  },
  {
    kind: 'pnp', name: 'Transistor PNP', category: 'electrical', desc: 'Complementario del NPN: conduce de emisor a colector cuando la base está por debajo del emisor.',
    props: [N('beta', 'Ganancia β', 150, 10, 800), N('imax', 'Ic máxima', 0.6, 0.05, 15, 'A')], shape: () => ({ w: 4, h: 4, pins: [e('B', 0, 2, 'L'), e('C', 3, 4, 'B'), e('E', 3, 0, 'T')] }), electrical: bjt(-1),
    thermal: p => ({ rth: 120 / Math.sqrt(p.imax), c: 0.02, tWarn: 85, tDamage: 125, tFail: 180, tDestroy: 280 }), failures: 'Igual que el NPN.',
  },
  {
    kind: 'nmos', name: 'MOSFET canal N', category: 'electrical', desc: 'Se controla por tensión de puerta (umbral 2 V). La puerta no consume corriente en continua.',
    props: [N('imax', 'Id máxima', 3, 0.1, 30, 'A')], shape: () => ({ w: 4, h: 4, pins: [e('G', 0, 2, 'L'), e('D', 3, 0, 'T'), e('S', 3, 4, 'B')] }), electrical: nmos,
    thermal: { rth: 60, c: 0.05, tWarn: 85, tDamage: 130, tFail: 180, tDestroy: 280 }, failures: 'El modo de fallo habitual es el cortocircuito drenador-surtidor.',
  },
  {
    kind: 'switch-e', name: 'Interruptor eléctrico', category: 'electrical', desc: 'Contacto mecánico de dos terminales.',
    props: [{ key: 'on', label: 'Cerrado', type: 'bool', def: false }, { key: 'momentary', label: 'Pulsador', type: 'bool', def: false }, N('imax', 'Corriente máxima', 3, 0.1, 30, 'A')],
    shape: () => twoTerm('A', 'B', 4), interactive: true,
    electrical: ohmic((p, c) => (p.on ? 0.02 + (1 - c.integrity) * 2 : 1 / GOFF), { limits: c => [iLim(c.i, c.props.imax)], failMode: () => 'open' }),
    thermal: p => ({ rth: 60 / (p.imax * p.imax * 0.02) / 1.6, c: 0.05 * p.imax * p.imax * 0.02, tWarn: 80, tDamage: 120, tFail: 200 }), failures: 'Los contactos se carbonizan con exceso de corriente.',
  },
  {
    kind: 'relay', name: 'Relé', category: 'electrical', desc: 'La bobina (A1-A2) mueve un contacto conmutado: COM con NC en reposo, con NO al activarse.',
    props: [N('ohms', 'Resistencia de bobina', 100, 10, 5000, 'Ω'), N('ion', 'Corriente de activación', 25, 1, 500, 'mA'), N('imax', 'Corriente de contacto', 5, 0.1, 30, 'A')],
    shape: () => ({ w: 8, h: 6, pins: [e('A1', 0, 1, 'L'), e('A2', 0, 5, 'L'), e('COM', 8, 3, 'R'), e('NO', 8, 1, 'R'), e('NC', 8, 5, 'R')] }),
    electrical: {
      init: () => ({ on: false }), pairs: () => [[0, 1], [2, 3], [2, 4]],
      stamp: (s, c) => { s.cond(0, 1, c.failMode ? GOFF : 1 / c.props.ohms); s.cond(2, 3, c.st.on ? 50 : GOFF); s.cond(2, 4, c.st.on ? GOFF : 50); },
      post: (c, v) => { c.st.icoil = c.failMode ? 0 : (v(0) - v(1)) / c.props.ohms; const dv = c.st.on ? v(2) - v(3) : v(2) - v(4); c.i = dv * 50; c.p = c.st.icoil ** 2 * c.props.ohms + dv * c.i; },
      step: c => { const i = Math.abs(c.st.icoil) * 1000, on = c.st.on ? i > c.props.ion * 0.4 : i >= c.props.ion; if (on === c.st.on) return false; c.st.on = on; return true; },
      conducts: c => [[0, 1, 1 / c.props.ohms], [2, c.st.on ? 3 : 4, 50]], limits: (c, v) => [iLim(c.i, c.props.imax), lim('Potencia de bobina', c.st.icoil ** 2 * c.props.ohms, 1, 'W', 'overvoltage')].concat(v(0) === v(0) ? [] : []), failMode: () => 'open',
    },
    thermal: { rth: 45, c: 0.2, tWarn: 70, tDamage: 105, tFail: 160 }, failures: 'La bobina se quema con sobretensión; los contactos, con sobrecorriente.',
  },
  {
    kind: 'fuse', name: 'Fusible', category: 'electrical', desc: 'Protege el circuito: su filamento se funde al superar la corriente nominal.',
    help: 'Colócalo en serie junto a la fuente. Cuanto mayor es el exceso de corriente, antes actúa.',
    props: [N('imax', 'Corriente nominal', 0.5, 0.01, 30, 'A')], shape: () => twoTerm('A', 'B', 4),
    electrical: ohmic(() => 0.05, { limits: c => [iLim(c.i, c.props.imax)], failMode: () => 'open' }),
    thermal: p => { const q = p.imax * p.imax * 0.05; return { rth: 175 / (1.82 * q), c: 0.0057 * q, tWarn: 110, tDamage: 199, tFail: 200, sacrificial: true }; }, failures: 'Fundirse es su trabajo. Cámbialo después de corregir la causa.',
  },
  {
    kind: 'regulator', name: 'Regulador de voltaje', category: 'electrical', desc: 'Regulador lineal: entrega una tensión fija mientras la entrada la supere en 1,5 V. El sobrante se convierte en calor.',
    props: [N('volts', 'Salida', 5, 1.2, 24, 'V'), N('vmax', 'Entrada máxima', 25, 5, 60, 'V'), N('imax', 'Corriente máxima', 1.5, 0.05, 5, 'A')],
    shape: () => ({ w: 6, h: 4, pins: [e('IN', 0, 2, 'L'), e('OUT', 6, 2, 'R'), e('GND', 3, 4, 'B')] }),
    electrical: {
      nonlinear: true, init: () => ({ cc: false }),
      stamp: (s, c) => {
        s.cond(0, 2, 1e-4); s.cond(1, 2, 1e-7);
        if (c.failMode === 'short') { s.cond(0, 1, 5); return; } if (c.failMode) return;
        const vin = s.v(0) - s.v(2), vo = s.v(1) - s.v(2), drop = vin - 1.5, L = c.props.imax * 1.3, g = 20;
        if (drop <= 0) return;
        const vt = Math.min(c.props.volts, drop), I = g * (vt - vo);
        let released = false;
        if (!c.st.cc && I > L) c.st.cc = true; else if (c.st.cc && vo >= vt) { c.st.cc = false; released = true; }
        if (c.st.cc) { s.cur(0, 1, L); return; }
        if (I < -L && !released) return; // otra fuente empuja la salida por encima: el regulador no absorbe corriente
        // I = g (vt - vo): sale de IN y entra en OUT
        s.add(0, 1, -g); s.add(0, 2, g); s.add(1, 1, g); s.add(1, 2, -g);
        if (drop < c.props.volts) { s.add(0, 0, g); s.add(0, 2, -g); s.add(1, 0, -g); s.add(1, 2, g); s.rhs(0, 1.5 * g); s.rhs(1, -1.5 * g); }
        else { s.rhs(0, -g * vt); s.rhs(1, g * vt); }
      },
      post: (c, v) => {
        const vin = v(0) - v(2), vo = v(1) - v(2), vt = Math.min(c.props.volts, vin - 1.5);
        c.i = c.failMode === 'short' ? (vin - vo) * 5 : c.failMode ? 0 : vt <= 0 ? 0 : c.st.cc ? c.props.imax * 1.3 : Math.max(0, 20 * (vt - vo));
        c.p = Math.abs((vin - vo) * c.i) + Math.max(0, vin) * 1e-4 * vin + (vin > c.props.vmax ? (vin - c.props.vmax) * 0.4 : 0) + (vin < -0.7 ? -vin * 0.5 : 0); c.st.vin = vin; c.st.vo = vo;
      },
      conducts: c => [[0, 2, 1e-4], [0, 1, c.i > 1e-6 ? 1 : 0]], rest: c => c.failMode === 'short' ? [[0, 1, 5], [0, 2, 1e-4]] : [[0, 2, 1e-4]],
      limits: c => [iLim(c.i, c.props.imax), lim('Tensión de entrada', c.st.vin ?? 0, c.props.vmax, 'V', 'overvoltage'), lim('Tensión inversa', Math.max(0, -(c.st.vin ?? 0)), 0.7, 'V', 'polarity'), lim('Potencia', c.p, 2.2, 'W', 'overload')],
      failMode: cause => (cause === 'overvoltage' || cause === 'overload' ? 'short' : 'open'),
    },
    thermal: { rth: 38, c: 0.09, tWarn: 85, tDamage: 125, tFail: 175, tDestroy: 320 }, failures: 'Atención: puede fallar en cortocircuito y pasar toda la tensión de entrada a la salida.',
  },
  {
    kind: 'motor-e', name: 'Motor CC', category: 'electrical', desc: 'Motor con escobillas. Al girar genera una tensión que reduce su consumo; bloqueado, consume el máximo y se calienta.',
    props: [N('vn', 'Tensión nominal', 6, 1, 48, 'V'), { key: 'jam', label: 'Eje bloqueado', type: 'bool', def: false }], shape: () => ({ w: 6, h: 4, pins: [e('+', 0, 1, 'L'), e('-', 0, 3, 'L')] }), electrical: motorModel(false),
    thermal: { rth: 20, c: 0.35, tWarn: 70, tDamage: 95, tFail: 150 }, failures: 'Se quema el bobinado si trabaja bloqueado o con mucha sobretensión.',
  },
  {
    kind: 'fan-e', name: 'Ventilador', category: 'electrical', desc: 'Refrigera los componentes cercanos en proporción a su velocidad. Tiene polaridad.',
    props: [N('vn', 'Tensión nominal', 5, 3, 48, 'V'), N('radius', 'Alcance', 12, 4, 30, 'celdas')], shape: () => ({ w: 6, h: 6, pins: [e('+', 0, 2, 'L'), e('-', 0, 4, 'L')] }), electrical: motorModel(true),
    thermal: { rth: 18, c: 0.3, tWarn: 65, tDamage: 95, tFail: 140 }, failures: 'Su motor se quema con sobretensión. Invertido no gira.',
  },
  {
    kind: 'connector', name: 'Conector', category: 'electrical', desc: 'Bornera de varias vías. Une cada terminal izquierdo con su derecho.',
    props: [N('ways', 'Vías', 2, 1, 8), N('imax', 'Corriente por vía', 5, 0.5, 30, 'A')],
    shape: p => ({ w: 4, h: p.ways * 2, pins: Array.from({ length: p.ways }, (_, i) => [e('L' + (i + 1), 0, i * 2 + 1, 'L'), e('R' + (i + 1), 4, i * 2 + 1, 'R')]).flat() }),
    electrical: {
      pairs: p => Array.from({ length: p.ways }, (_, i) => [i * 2, i * 2 + 1] as [number, number]),
      stamp: (s, c) => { for (let i = 0; i < c.props.ways; i++) s.cond(i * 2, i * 2 + 1, c.failMode ? GOFF : 100 * c.integrity); },
      post: (c, v) => { c.i = 0; c.p = 0; for (let i = 0; i < c.props.ways; i++) { const dv = v(i * 2) - v(i * 2 + 1), I = c.failMode ? 0 : dv * 100 * c.integrity; c.p += dv * I; if (Math.abs(I) > Math.abs(c.i)) c.i = I; } },
      conducts: c => Array.from({ length: c.props.ways }, (_, i) => [i * 2, i * 2 + 1, c.failMode ? 0 : 100]), limits: c => [iLim(c.i, c.props.imax)], failMode: () => 'open',
    },
    thermal: p => ({ rth: 35 / (p.imax * p.imax * 0.01), c: 0.1 * p.imax * p.imax * 0.01, tWarn: 70, tDamage: 105, tFail: 180 }), failures: 'El plástico se funde y el terminal deja de hacer contacto.',
  },
  {
    kind: 'pcb', name: 'Placa de circuito impreso', category: 'electrical', desc: 'Placa con pistas de cobre horizontales. Todos los terminales de una misma fila están unidos por la pista.',
    props: [N('cols', 'Terminales por pista', 5, 2, 10), N('rows', 'Pistas', 3, 1, 8), N('imax', 'Corriente por pista', 2, 0.2, 20, 'A')],
    shape: p => ({ w: p.cols * 2 + 2, h: p.rows * 2 + 2, pins: Array.from({ length: p.rows * p.cols }, (_, k) => { const x = k % p.cols, y = Math.floor(k / p.cols); return { name: 'ABCDEFGH'[y] + (x + 1), dir: 'e' as const, width: 1, x: x * 2 + 2, y: y * 2 + 2, side: 'T' as const }; }) }),
    electrical: {
      pairs: pcbPairs, init: () => ({ row: 0, burnt: [] as number[] }),
      stamp: (s, c) => { for (const [i, j] of pcbPairs(c.props)) s.cond(i, j, (c.st.burnt as number[]).includes(Math.floor(i / c.props.cols)) ? GOFF : 1 / TRACK_R); },
      post: (c, v) => { c.i = 0; c.p = 0; for (const [i, j] of pcbPairs(c.props)) { const row = Math.floor(i / c.props.cols); if (c.st.burnt.includes(row)) continue; const dv = v(i) - v(j), I = dv / TRACK_R; c.p += dv * I; if (Math.abs(I) > Math.abs(c.i)) { c.i = I; c.st.row = row; } } },
      conducts: c => pcbPairs(c.props).map(([i, j]) => [i, j, c.st.burnt.includes(Math.floor(i / c.props.cols)) ? 0 : 1 / TRACK_R]), limits: c => [iLim(c.i, c.props.imax)], failMode: () => 'open',
    },
    thermal: p => ({ rth: 60 / (p.imax * p.imax * TRACK_R * 2), c: 0.1 * p.imax * p.imax * TRACK_R, tWarn: 85, tDamage: 125, tFail: 210 }), failures: 'Se quema la pista que lleva más corriente; las demás siguen sirviendo.',
  },
  {
    kind: 'voltmeter', name: 'Voltímetro de panel', category: 'electrical', desc: 'Indicador fijo. Se conecta en paralelo; su resistencia interna es de 10 MΩ.',
    props: [], shape: () => ({ w: 6, h: 6, pins: [e('+', 2, 6, 'B'), e('-', 4, 6, 'B')] }), electrical: { ...ohmic(() => 1e7), post: (c, v) => { c.st = { v: v(0) - v(1) }; c.i = c.st.v / 1e7; c.p = 0; } },
  },
  {
    kind: 'ammeter', name: 'Amperímetro de panel', category: 'electrical', desc: 'Indicador fijo. Se conecta en serie; su resistencia interna es de 10 mΩ.',
    help: 'Un amperímetro es casi un cable: en paralelo con una fuente provoca un cortocircuito.',
    props: [N('imax', 'Corriente máxima', 10, 0.1, 50, 'A')], shape: () => ({ w: 6, h: 6, pins: [e('+', 2, 6, 'B'), e('-', 4, 6, 'B')] }), electrical: ohmic(() => 0.01, { limits: c => [iLim(c.i, c.props.imax)], failMode: () => 'open' }),
    thermal: p => ({ rth: 60 / (p.imax * p.imax * 0.01), c: 0.02 * p.imax * p.imax * 0.01, tWarn: 80, tDamage: 110, tFail: 170 }), failures: 'Se funde el derivador interno con exceso de corriente.',
  },
  {
    kind: 'buzzer-e', name: 'Zumbador eléctrico', category: 'electrical', desc: 'Zumbador activo con polaridad. Suena a partir de 3 V.',
    props: [N('vmax', 'Tensión máxima', 12, 3, 48, 'V')], shape: () => twoTerm('+', '-', 4),
    electrical: ohmic(() => 400, { limits: (c, v) => [lim('Tensión', v(0) - v(1), c.props.vmax, 'V', 'overvoltage'), lim('Tensión inversa', Math.max(0, v(1) - v(0)), 5, 'V', 'polarity')], failMode: () => 'open' }), thermal: { rth: 150, c: 0.02, tWarn: 80, tDamage: 110, tFail: 170 }, failures: 'Se quema su oscilador interno.',
  },
  {
    kind: 'pot', name: 'Potenciómetro', category: 'inputs', desc: 'Divisor de tensión variable. El cursor (W) se mueve entre A y B.',
    props: [N('ohms', 'Resistencia total', 10000, 10, 1e6, 'Ω'), N('pos', 'Posición', 50, 0, 100, '%', 1)], shape: () => ({ w: 4, h: 4, pins: [e('A', 0, 1, 'L'), e('B', 0, 3, 'L'), e('W', 4, 2, 'R')] }), interactive: true,
    electrical: {
      stamp: (s, c) => { const t = potSplit(c); s.cond(0, 2, 1 / t[0]); s.cond(2, 1, 1 / t[1]); },
      post: (c, v) => { const t = potSplit(c), i1 = (v(0) - v(2)) / t[0], i2 = (v(2) - v(1)) / t[1]; c.i = Math.abs(i1) > Math.abs(i2) ? i1 : i2; c.p = i1 * i1 * t[0] + i2 * i2 * t[1]; },
      conducts: c => { const t = potSplit(c); return [[0, 2, 1 / t[0]], [2, 1, 1 / t[1]]]; }, limits: c => [lim('Potencia', c.p, 0.5, 'W', 'overload')], failMode: () => 'open',
    },
    thermal: { rth: 140, c: 0.04, tWarn: 80, tDamage: 120, tFail: 200 }, failures: 'La pista de carbón se quema, sobre todo cerca de los extremos.',
  },
  {
    kind: 'siggen', name: 'Fuente de señal', category: 'inputs', desc: 'Generador de funciones: seno, cuadrada, triangular o diente de sierra. Salida de 50 Ω.',
    props: [{ key: 'wave', label: 'Forma', type: 'select', def: 'sine', options: [{ v: 'sine', l: 'Seno' }, { v: 'square', l: 'Cuadrada' }, { v: 'tri', l: 'Triangular' }, { v: 'saw', l: 'Sierra' }] }, N('hz', 'Frecuencia', 2, 0.01, 1000, 'Hz'), N('amp', 'Amplitud', 2.5, 0, 24, 'V'), N('off', 'Desplazamiento', 2.5, -24, 24, 'V')],
    shape: () => ({ w: 6, h: 6, pins: [e('OUT', 6, 2, 'R'), e('GND', 6, 4, 'R')] }),
    electrical: {
      source: true, init: () => ({ v: 0 }), stamp: (s, c) => s.vsrc(0, 1, c.failMode ? 0 : c.st.v, c.failMode ? 1e-6 : 1 / 50), post: (c, v) => { c.i = c.failMode ? 0 : (c.st.v - (v(0) - v(1))) / 50; c.p = c.i * c.i * 50; },
      step: (c, _dt, _v, t) => { const ph = (t * c.props.hz) % 1, w = c.props.wave, y = w === 'sine' ? Math.sin(ph * 2 * Math.PI) : w === 'square' ? (ph < 0.5 ? 1 : -1) : w === 'tri' ? 1 - 4 * Math.abs(((ph + 0.25) % 1) - 0.5) : 2 * ph - 1; const nv = c.props.off + c.props.amp * y, ch = nv !== c.st.v; c.st.v = nv; return ch; },
      conducts: () => [], limits: c => [iLim(c.i, 0.25)], failMode: () => 'dead',
    },
    thermal: { rth: 25, c: 0.3, tWarn: 65, tDamage: 95, tFail: 150 }, failures: 'La etapa de salida se quema si se cortocircuita a gran amplitud.',
  },
];

function capLeak(c: EComp, V: number) {
  const g = 0.05; let i = V * 1e-7, gg = 1e-7;
  if (Math.abs(V) > c.props.vmax * 1.05) { i += Math.sign(V) * (Math.abs(V) - c.props.vmax * 1.05) * g; gg += g; }
  if (c.props.type === 'elec' && V < -1) { i += (V + 1) * g; gg += g; }
  return { i, g: gg };
}
function potSplit(c: EComp): [number, number] {
  const x = c.props.pos / 100, R = c.props.ohms;
  return c.failMode ? [1 / GOFF, 1 / GOFF] : [Math.max(1, R * x), Math.max(1, R * (1 - x))];
}
