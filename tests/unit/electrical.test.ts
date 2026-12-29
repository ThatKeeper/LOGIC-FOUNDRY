import { describe, expect, it } from 'vitest';
import { Builder, ms, read, sec, sim, us } from '../helpers';
import { SparseLU } from '../../src/core/electrical/matrix';
import { junction } from '../../src/core/electrical/junction';

const loop = (kind: string, props: any, src: any = { volts: 5, ilim: 5 }, a = 'A', k = 'K', r?: number) => {
  const b = new Builder(), p = b.add('psu-adj', 0, 0, src), d = b.add(kind, 20, 0, props), g = b.add('gnd', 5, 10); b.wire(p, '-', g, 'GND');
  let R: string | null = null; if (r) { R = b.add('resistor', 12, 0, { ohms: r, power: 5 }); b.wire(p, '+', R, 'A'); b.wire(R, 'B', d, a); } else b.wire(p, '+', d, a); b.wire(d, k, p, '-'); return { b, p, d, R };
};
describe('solucionador', () => {
  it('LU dispersa coincide con la solución exacta', () => {
    const n = 12, pairs: [number, number][] = []; for (let i = 0; i < n; i++) pairs.push([i, (i + 1) % n], [i, (i * 5 + 2) % n]);
    const lu = new SparseLU(n, pairs), A = Array.from({ length: n }, () => Array(n).fill(0)); let k = 1;
    for (const [i, j] of pairs) if (i !== j) { const g = 1 + (k++ % 7); lu.vals[lu.slotOf(i, i)] += g; lu.vals[lu.slotOf(j, j)] += g; lu.vals[lu.slotOf(i, j)] -= g; lu.vals[lu.slotOf(j, i)] -= g; A[i][i] += g; A[j][j] += g; A[i][j] -= g; A[j][i] -= g; }
    lu.vals[lu.slotOf(0, 0)] += 1; A[0][0] += 1;
    const want = Array.from({ length: n }, (_, i) => i * 1.5 - 3), rhs = Float64Array.from(A, r => r.reduce((s, x, j) => s + x * want[j], 0)), x = new Float64Array(n); lu.solve(rhs, x); want.forEach((w, i) => expect(x[i]).toBeCloseTo(w, 9));
  });
  it('unión PN: cumple V = Vd + I·Rs', () => { const { i } = junction(3, 1e-12, 0.026, 10); expect(0.026 * Math.log(i / 1e-12 + 1) + 10 * i).toBeCloseTo(3, 8); });
  it('ley de Ohm y divisor de tensión', () => {
    const b = new Builder(), p = b.add('psu-adj', 0, 0, { volts: 9, ilim: 1 }), r1 = b.add('resistor', 10, 0, { ohms: 1000 }), r2 = b.add('resistor', 20, 0, { ohms: 2000 }), g = b.add('gnd', 5, 10);
    b.wire(p, '+', r1, 'A'); b.wire(r1, 'B', r2, 'A'); b.wire(r2, 'B', g, 'GND'); const w = b.wire(p, '-', g, 'GND'); const s = sim(b); s.advance(5 * ms);
    expect(s.voltage(s.nodeOf(r2, 'A'))).toBeCloseTo(6, 2); expect(s.ecomp(r1)!.i).toBeCloseTo(3e-3, 5); expect(Math.abs(s.wire(w)!.i)).toBeCloseTo(3e-3, 5);
  });
  it('un circuito sin masa también se resuelve', () => { const b = new Builder(), p = b.add('battery', 0, 0), r = b.add('resistor', 10, 0, { ohms: 100 }); b.wire(p, '+', r, 'A'); b.wire(r, 'B', p, '-'); const s = sim(b); s.advance(ms); expect(s.ecomp(r)!.i).toBeCloseTo(9 / 101.5, 3); });
});
describe('componentes', () => {
  it('LED con resistencia: corriente esperada', () => { const { b, d } = loop('led-e', {}, undefined, 'A', 'K', 220), s = sim(b); s.advance(5 * ms); expect(s.ecomp(d)!.i).toBeGreaterThan(0.012); expect(s.ecomp(d)!.i).toBeLessThan(0.016); });
  it('diodo en inversa no conduce', () => { const { b, d } = loop('diode', {}, undefined, 'K', 'A', 100), s = sim(b); s.advance(ms); expect(Math.abs(s.ecomp(d)!.i)).toBeLessThan(1e-6); });
  it('Zener estabiliza', () => { const { b, d } = loop('zener', { vz: 5.1 }, { volts: 12, ilim: 1 }, 'K', 'A', 330), s = sim(b); s.advance(ms); expect(s.voltage(s.nodeOf(d, 'K'))).toBeCloseTo(5.2, 0); });
  it('carga RC: 63 % en una constante de tiempo', () => { const { b, d } = loop('capacitor', { uf: 100 }, undefined, '+', '-', 1000), s = sim(b); s.advance(100 * ms); expect(s.voltage(s.nodeOf(d, '+'))).toBeCloseTo(5 * (1 - Math.exp(-1)), 1); s.advance(sec); expect(s.voltage(s.nodeOf(d, '+'))).toBeCloseTo(5, 1); });
  it('fuente regulable limita la corriente', () => { const { b, p, d } = loop('resistor', { ohms: 1, power: 5 }, { volts: 5, ilim: 0.5 }, 'A', 'B'), s = sim(b); s.advance(ms); expect(s.ecomp(d)!.i).toBeCloseTo(0.5, 2); expect(s.ecomp(p)!.st.cc).toBe(true); });
  it('NPN en conmutación satura', () => {
    const b = new Builder(), v = b.add('vcc', 0, 0), g = b.add('gnd', 0, 20), rc = b.add('resistor', 5, 0, { ohms: 220 }), rb = b.add('resistor', 5, 8, { ohms: 4700 }), q = b.add('npn', 15, 6); b.wire(v, 'V+', rc, 'A'); b.wire(rc, 'B', q, 'C'); b.wire(v, 'V+', rb, 'A'); b.wire(rb, 'B', q, 'B'); b.wire(q, 'E', g, 'GND');
    const s = sim(b); s.advance(ms); expect(s.solver!.converged).toBe(true); expect(s.voltage(s.nodeOf(q, 'C'))!).toBeLessThan(0.25); expect(s.ecomp(q)!.i).toBeGreaterThan(0.02);
  });
  it('PNP y NMOS conmutan', () => {
    const b = new Builder(), v = b.add('vcc', 0, 0), g = b.add('gnd', 0, 20), rl = b.add('resistor', 5, 0, { ohms: 100, power: 1 }), rb = b.add('resistor', 5, 8, { ohms: 2200 }), q = b.add('pnp', 15, 6), m = b.add('nmos', 25, 6), r2 = b.add('resistor', 30, 0, { ohms: 100, power: 1 });
    b.wire(v, 'V+', q, 'E'); b.wire(q, 'C', rl, 'A'); b.wire(rl, 'B', g, 'GND'); b.wire(q, 'B', rb, 'A'); b.wire(rb, 'B', g, 'GND'); b.wire(v, 'V+', r2, 'A'); b.wire(r2, 'B', m, 'D'); b.wire(m, 'S', g, 'GND'); b.wire(v, 'V+', m, 'G');
    const s = sim(b); s.advance(ms); expect(s.voltage(s.nodeOf(q, 'C'))!).toBeGreaterThan(4.7); expect(s.voltage(s.nodeOf(m, 'D'))!).toBeLessThan(0.3);
  });
  it('regulador: 5 V estables desde 9 V y caída si la entrada es insuficiente', () => {
    const f = (vin: number) => { const b = new Builder(), p = b.add('psu-adj', 0, 0, { volts: vin, ilim: 2 }), g = b.add('gnd', 5, 20), r = b.add('regulator', 15, 0), l = b.add('resistor', 25, 0, { ohms: 50, power: 1 }); b.wire(p, '-', g, 'GND'); b.wire(p, '+', r, 'IN'); b.wire(r, 'GND', g, 'GND'); b.wire(r, 'OUT', l, 'A'); b.wire(l, 'B', g, 'GND'); const s = sim(b); s.advance(ms); return { v: s.voltage(s.nodeOf(l, 'A'))!, iin: s.ecomp(p)!.i, conv: s.solver!.converged }; };
    const a = f(9); expect(a.conv).toBe(true); expect(a.v).toBeCloseTo(5, 1); expect(a.iin).toBeCloseTo(0.1, 1); expect(f(5).v).toBeCloseTo(3.5, 1);
  });
  it('motor: arranca, consume menos en régimen y se para sin tensión', () => { const { b, p, d } = loop('motor-e', { vn: 6 }, { volts: 6, ilim: 3 }, '+', '-'), s = sim(b); s.advance(ms); const i0 = s.ecomp(d)!.i; s.advance(5 * sec); expect(s.ecomp(d)!.st.u).toBeCloseTo(1, 1); expect(s.ecomp(d)!.i).toBeLessThan(i0 * 0.3); s.setProps(p, { on: false }); s.advance(8 * sec); expect(Math.abs(s.ecomp(d)!.st.u)).toBeLessThan(0.05); });
  it('relé conmuta', () => { const b = new Builder(), v = b.add('vcc', 0, 0), g = b.add('gnd', 0, 20), sw = b.add('switch-e', 5, 0), r = b.add('relay', 15, 0), l = b.add('lamp', 30, 0); b.wire(v, 'V+', sw, 'A'); b.wire(sw, 'B', r, 'A1'); b.wire(r, 'A2', g, 'GND'); b.wire(v, 'V+', r, 'COM'); b.wire(r, 'NO', l, 'A'); b.wire(l, 'B', g, 'GND'); const s = sim(b); s.advance(10 * ms); expect(s.ecomp(l)!.i).toBeLessThan(1e-6); s.setProps(sw, { on: true }); s.advance(10 * ms); expect(s.ecomp(l)!.i).toBeGreaterThan(0.1); expect(s.fx.some(f => f.type === 'relay')).toBe(true); });
  it('óhmetro: serie, paralelo y circuito abierto', () => { const b = new Builder(), r1 = b.add('resistor', 0, 0, { ohms: 100 }), r2 = b.add('resistor', 10, 0, { ohms: 100 }), r3 = b.add('resistor', 30, 0, { ohms: 50 }); b.wire(r1, 'B', r2, 'A'); const s = sim(b); s.advance(ms); expect(s.resistance(s.nodeOf(r1, 'A'), s.nodeOf(r2, 'B'))).toBeCloseTo(200, 0); expect(s.resistance(s.nodeOf(r1, 'A'), s.nodeOf(r3, 'A'))).toBe(Infinity); });
});
describe('frontera digital-eléctrica', () => {
  it('una compuerta enciende un LED real y lee una tensión', () => {
    const b = new Builder(), sw = b.add('switch', 0, 0, { on: true }), n = b.add('buffer', 6, 0), r = b.add('resistor', 14, 0, { ohms: 220 }), l = b.add('led-e', 22, 0), g = b.add('gnd', 30, 5); b.wire(sw, 'Y', n, 'A'); b.wire(n, 'Y', r, 'A'); b.wire(r, 'B', l, 'A'); b.wire(l, 'K', g, 'GND');
    const s = sim(b); s.advance(5 * ms); expect(s.ecomp(l)!.i).toBeGreaterThan(0.008); s.setProps(sw, { on: false }); s.advance(us); expect(s.ecomp(l)!.i).toBeLessThan(1e-6);
  });
  it('umbral: bajo, indeterminado, alto y flotante', () => {
    const b = new Builder(), p = b.add('psu-adj', 0, 0, { volts: 5, ilim: 1 }), g = b.add('gnd', 0, 10), sw = b.add('switch-e', 10, 0, { on: true }), n = b.add('not', 20, 0); b.wire(p, '-', g, 'GND'); b.wire(p, '+', sw, 'A'); b.wire(sw, 'B', n, 'A'); const s = sim(b); const at = (v: number) => { s.setProps(p, { volts: v }); s.advance(ms); return read(s, n, 'Y'); };
    expect(at(5)).toBe(0); expect(at(1)).toBe(1); expect(at(2.2)).toBe('X'); s.setProps(sw, { on: false }); s.advance(ms); expect(read(s, n, 'Y')).toBe('X'); expect(s.isDriven(s.nodeOf(n, 'A'))).toBe(false);
  });
  it('chip con pines de alimentación: sin tensión no responde', () => {
    const b = new Builder(), p = b.add('psu-adj', 0, 0, { volts: 5, ilim: 1 }), g = b.add('gnd', 0, 10), n = b.add('not', 20, 0, { power: 'pins' }), sw = b.add('switch', 12, 0); b.wire(p, '-', g, 'GND'); b.wire(p, '+', n, 'VCC'); b.wire(n, 'GND', g, 'GND'); b.wire(sw, 'Y', n, 'A'); const s = sim(b); s.advance(ms); expect(read(s, n, 'Y')).toBe(1); s.setProps(p, { on: false }); s.advance(ms); expect(read(s, n, 'Y')).toBe('Z');
  });
});
