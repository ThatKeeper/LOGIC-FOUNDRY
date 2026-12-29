import { describe, expect, it } from 'vitest';
import { Builder, ms, read, sim, us } from '../helpers';

const truth: Record<string, (a: number, b: number) => number> = { and: (a, b) => a & b, or: (a, b) => a | b, nand: (a, b) => 1 - (a & b), nor: (a, b) => 1 - (a | b), xor: (a, b) => a ^ b, xnor: (a, b) => 1 - (a ^ b) };
describe('compuertas', () => {
  for (const [k, f] of Object.entries(truth)) it(k, () => {
    const b = new Builder(), A = b.add('switch', 0, 0), B = b.add('switch', 0, 6), g = b.add(k, 8, 0); b.wire(A, 'Y', g, 'A'); b.wire(B, 'Y', g, 'B');
    const s = sim(b);
    for (let i = 0; i < 4; i++) { s.setProps(A, { on: !!(i & 1) }); s.setProps(B, { on: !!(i & 2) }); s.advance(us); expect(read(s, g, 'Y')).toBe(f(i & 1, i >> 1)); }
  });
  it('un 0 domina en AND aunque la otra entrada flote; sin él la salida es X', () => {
    const b = new Builder(), A = b.add('switch', 0, 0), g = b.add('and', 8, 0); b.wire(A, 'Y', g, 'A'); const s = sim(b);
    s.advance(us); expect(read(s, g, 'Y')).toBe(0); s.setProps(A, { on: true }); s.advance(us); expect(read(s, g, 'Y')).toBe('X');
  });
  it('buses: opera los bits en paralelo', () => {
    const b = new Builder(), A = b.add('hex-in', 0, 0, { value: 0xf0 }), B = b.add('hex-in', 0, 6, { value: 0x3c }), g = b.add('xor', 8, 0, { width: 8 }); b.wire(A, 'D', g, 'A'); b.wire(B, 'D', g, 'B');
    const s = sim(b); s.advance(us); expect(read(s, g, 'Y')).toBe(0xcc);
  });
});
describe('tiempo y resolución de redes', () => {
  it('respeta el retardo de propagación', () => {
    const b = new Builder(), A = b.add('switch', 0, 0), n = b.add('not', 6, 0, { delay: 100 }); b.wire(A, 'Y', n, 'A'); const s = sim(b); s.advance(us);
    s.setProps(A, { on: true }); s.advance(50); expect(read(s, n, 'Y')).toBe(1); s.advance(60); expect(read(s, n, 'Y')).toBe(0);
  });
  it('triestado: comparte bus, flota y detecta contención', () => {
    const b = new Builder(); const a = b.add('hex-in', 0, 0, { value: 0xaa }), c = b.add('hex-in', 0, 8, { value: 0x55 }), e1 = b.add('switch', 0, 4), e2 = b.add('switch', 0, 12), t1 = b.add('tribuf', 10, 0), t2 = b.add('tribuf', 10, 8);
    b.wire(a, 'D', t1, 'A'); b.wire(c, 'D', t2, 'A'); b.wire(e1, 'Y', t1, 'OE'); b.wire(e2, 'Y', t2, 'OE'); b.wire(t1, 'Y', t2, 'Y');
    const s = sim(b); s.advance(us); expect(read(s, t1, 'Y')).toBe('Z');
    s.setProps(e1, { on: true }); s.advance(us); expect(read(s, t1, 'Y')).toBe(0xaa); expect(s.conflicted(s.nodeOf(t1, 'Y'))).toBe(false);
    s.setProps(e2, { on: true }); s.advance(us); expect(read(s, t1, 'Y')).toBe('X'); expect(s.conflicted(s.nodeOf(t1, 'Y'))).toBe(true);
  });
  it('oscilador en anillo: oscila y respeta el presupuesto de eventos', () => {
    const b = new Builder(), e = b.add('switch', 0, 0, { on: false }), g = b.add('nand', 6, 0); b.wire(e, 'Y', g, 'A'); b.wire(g, 'Y', g, 'B');
    const s = sim(b); s.advance(us); s.setProps(e, { on: true }); const used = s.advance(ms, 5000); expect(used).toBeGreaterThanOrEqual(5000); expect(s.lagging).toBe(true); expect(s.time).toBeLessThan(2 * ms);
  });
  it('las etiquetas unen puntos sin cable', () => {
    const b = new Builder(), A = b.add('switch', 0, 0, { on: true }), n = b.add('not', 20, 0); b.tag(A, 'Y', 'dato'); b.tag(n, 'A', 'DATO'); const s = sim(b); s.advance(us); expect(read(s, n, 'Y')).toBe(0);
  });
});
describe('secuencial', () => {
  it('flip-flops, contador, registro de desplazamiento y RAM', () => {
    const b = new Builder(), ck = b.add('switch', 0, 0), hi = b.add('const', 0, 5), t = b.add('tff', 10, 0), cnt = b.add('counter', 10, 10, { mod: 5 }), sh = b.add('shift', 10, 30, { width: 4 });
    for (const x of [t, cnt, sh]) b.wire(ck, 'Y', x, 'CLK'); b.wire(hi, 'Q', t, 'T'); b.wire(hi, 'Q', sh, 'SI');
    const s = sim(b); s.advance(us); const q: any[] = [];
    for (let i = 0; i < 6; i++) { s.setProps(ck, { on: true }); s.advance(us); s.setProps(ck, { on: false }); s.advance(us); q.push([read(s, t, 'Q'), read(s, cnt, 'Q'), read(s, sh, 'Q')]); }
    expect(q).toEqual([[1, 1, 1], [0, 2, 3], [1, 3, 7], [0, 4, 15], [1, 0, 15], [0, 1, 15]]);
  });
  it('latch SR hecho con dos NOR', () => {
    const b = new Builder(), S = b.add('switch', 0, 0), R = b.add('switch', 0, 8, { on: true }), n1 = b.add('nor', 8, 0), n2 = b.add('nor', 8, 8);
    b.wire(R, 'Y', n1, 'A'); b.wire(n2, 'Y', n1, 'B'); b.wire(S, 'Y', n2, 'B'); b.wire(n1, 'Y', n2, 'A'); const s = sim(b); s.advance(us); expect(read(s, n1, 'Y')).toBe(0);
    s.setProps(R, { on: false }); s.advance(us); expect(read(s, n1, 'Y')).toBe(0); s.setProps(S, { on: true }); s.advance(us); s.setProps(S, { on: false }); s.advance(us); expect(read(s, n1, 'Y')).toBe(1);
  });
  it('determinista: el troceado del avance no cambia el resultado', () => {
    const mk = () => { const b = new Builder(), c = b.add('clock', 0, 0, { hz: 12345 }), k = b.add('counter', 8, 0, { width: 16 }); b.wire(c, 'CLK', k, 'CLK'); return { s: sim(b), k }; };
    const p = mk(), q = mk(); p.s.advance(20 * ms); for (let i = 0; i < 2000; i++) q.s.advance(10 * us); expect(read(p.s, p.k, 'Q')).toBe(read(q.s, q.k, 'Q')); expect(read(p.s, p.k, 'Q')).toBe(247);
  });
  it('instantánea: restaurar y continuar da lo mismo', () => {
    const b = new Builder(), c = b.add('clock', 0, 0, { hz: 1000 }), k = b.add('counter', 8, 0, { width: 16 }); b.wire(c, 'CLK', k, 'CLK'); const s = sim(b); s.advance(7.3 * ms); const snap = JSON.parse(JSON.stringify(s.snapshot())); s.advance(50 * ms); const v = read(s, k, 'Q');
    expect(s.restore(snap)).toBe(true); expect(s.time).toBe(7.3 * ms); s.advance(50 * ms); expect(read(s, k, 'Q')).toBe(v);
  });
});
