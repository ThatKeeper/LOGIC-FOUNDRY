import { describe, expect, it } from 'vitest';
import { Builder, ms, read, sec, sim } from '../helpers';
import { stepTemperature } from '../../src/core/thermal/thermal';
import { repair, toolsFor } from '../../src/core/damage/repair';
import { DIGITAL_THERMAL } from '../../src/core/components/types';

const bat = (kind: string, props = {}, a = 'A', k = 'K', src: any = { type: '9V' }, sk = 'battery') => { const b = new Builder(), p = b.add(sk, 0, 0, src), d = b.add(kind, 12, 0, props), w = b.wire(p, '+', d, a); b.wire(d, k, p, '-'); return { b, p, d, w }; };
describe('modelo térmico', () => {
  it('converge a Tamb + P·Rth y es independiente del paso', () => { const s = DIGITAL_THERMAL; let a = 25, b = 25; a = stepTemperature(a, 0.3, 25, s, 2); for (let i = 0; i < 2000; i++) b = stepTemperature(b, 0.3, 25, s, 0.001); expect(a).toBeCloseTo(b, 6); expect(stepTemperature(25, 0.3, 25, s, 1e3)).toBeCloseTo(25 + 0.3 * s.rth, 6); });
});
describe('accidentes', () => {
  it('LED directo a 9 V: se calienta progresivamente y se funde, con registro', () => {
    const { b, d } = bat('led-e'), s = sim(b), stages = new Set<number>(); for (let i = 0; i < 300; i++) { s.advance(10 * ms); stages.add(s.health[d]?.stage ?? s.topHealth(d)!.stage); }
    expect(s.health[d].failMode).toBe('open'); expect(s.ecomp(d)!.i).toBeLessThan(1e-6); expect([...stages].length).toBeGreaterThan(3); const a = s.accidents.find(x => x.path === d)!; expect(['overcurrent', 'short']).toContain(a.cause); expect(a.value).toBeGreaterThan(0.03); expect(a.thermal.length).toBeGreaterThan(3); expect(a.t).toBeGreaterThan(0.05); expect(a.consequences.length).toBeGreaterThan(0);
  });
  it('con resistencia adecuada no hay daños en 60 s', () => { const b = new Builder(), p = b.add('battery', 0, 0), r = b.add('resistor', 10, 0, { ohms: 560 }), d = b.add('led-e', 20, 0); b.wire(p, '+', r, 'A'); b.wire(r, 'B', d, 'A'); b.wire(d, 'K', p, '-'); const s = sim(b); s.advance(60 * sec); expect(s.accidents).toEqual([]); expect(s.health).toEqual({}); });
  it('fusible: aguanta su nominal, abre con exceso y protege', () => {
    const f = (ohms: number) => { const b = new Builder(), p = b.add('psu', 0, 0), u = b.add('fuse', 10, 0, { imax: 0.5 }), r = b.add('resistor', 20, 0, { ohms, power: 5 }); b.wire(p, '+', u, 'A'); b.wire(u, 'B', r, 'A'); b.wire(r, 'B', p, '-'); const s = sim(b); s.advance(20 * sec); return { h: s.health[u], s, u }; };
    expect(f(11).h).toBeUndefined(); const x = f(2); expect(x.h.failMode).toBe('open'); expect(x.h.scorch).toBe(0); expect(x.s.accidents[0].cause).toBe('overcurrent');
  });
  it('resistencia sobrecargada: deriva su valor antes de abrirse', () => { const { b, d } = bat('resistor', { ohms: 18, power: 0.25 }, 'A', 'B', { volts: 5, imax: 3 }, 'psu'), s = sim(b); let drift = false; for (let i = 0; i < 600 && !s.health[d]?.failMode; i++) { s.advance(50 * ms); if (s.health[d] && !s.health[d].failMode && s.ecomp(d)!.i < 0.25) drift = true; } expect(drift).toBe(true); expect(s.health[d].failMode).toBe('open'); expect(s.accidents[0].cause).toBe('overload'); });
  it('capacitor electrolítico invertido', () => { const { b, d } = bat('capacitor', {}, '-', '+'), s = sim(b); s.advance(20 * sec); expect(s.health[d].failMode).toBe('open'); expect(s.accidents.find(a => a.path === d)!.cause).toBe('polarity'); });
  it('cortocircuito franco: el cable se quema', () => { const b = new Builder(), p = b.add('battery', 0, 0, { type: 'SLA' }), g = b.add('gnd', 10, 0); b.wire(p, '-', g, 'GND'); const w = b.wire(p, '+', g, 'GND'); const s = sim(b); s.advance(3 * sec); expect(s.health['w:' + w].failMode).toBe('open'); expect(s.accidents.some(a => a.target === 'wire')).toBe(true); });
  it('fuente limitada en corriente: el mismo corto no daña nada', () => { const { b } = bat('switch-e', { on: true }, 'A', 'B', { volts: 5, ilim: 0.5 }, 'psu-adj'), s = sim(b); s.advance(30 * sec); expect(s.accidents).toEqual([]); });
  it('chip a 12 V se destruye y deja de responder; invertido también falla', () => {
    for (const inv of [false, true]) { const b = new Builder(), p = b.add('psu', 0, 0, { volts: inv ? 5 : 12 }), g = b.add('gnd', 0, 10), n = b.add('not', 20, 0, { power: 'pins' }), sw = b.add('switch', 12, 0), n2 = b.add('not', 30, 0); b.wire(p, '-', g, 'GND'); b.wire(p, '+', n, inv ? 'GND' : 'VCC'); b.wire(n, inv ? 'VCC' : 'GND', g, 'GND'); b.wire(sw, 'Y', n, 'A'); b.wire(n, 'Y', n2, 'A'); const s = sim(b); s.advance(10 * sec); expect(s.health[n].stage).toBeGreaterThanOrEqual(5); expect(s.accidents.find(a => a.path === n)!.cause).toBe(inv ? 'polarity' : 'overvoltage'); expect(read(s, n, 'Y')).toBe('Z'); }
  });
  it('dos salidas de 8 bits enfrentadas se queman; una de 1 bit sólo se calienta', () => {
    const f = (w: number) => { const b = new Builder(), a = b.add('const', 0, 0, { width: w, value: 255 }), c = b.add('const', 0, 5, { width: w, value: 0 }); b.wire(a, 'Q', c, 'Q'); const s = sim(b); s.advance(20 * sec); return s; };
    expect(f(1).accidents).toEqual([]); const s = f(8); expect(s.accidents[0].cause).toBe('contention');
  });
  it('regulador con exceso de carga falla en corto y arrastra a lo que alimenta', () => {
    const b = new Builder(), p = b.add('psu', 0, 0, { volts: 24 }), g = b.add('gnd', 0, 12), r = b.add('regulator', 12, 0), l = b.add('resistor', 22, 0, { ohms: 10, power: 5 }), n = b.add('not', 30, 0, { power: 'pins' }); b.wire(p, '-', g, 'GND'); b.wire(p, '+', r, 'IN'); b.wire(r, 'GND', g, 'GND'); b.wire(r, 'OUT', l, 'A'); b.wire(l, 'B', g, 'GND'); b.wire(r, 'OUT', n, 'VCC'); b.wire(n, 'GND', g, 'GND'); const s = sim(b); s.advance(30 * sec); expect(s.health[r].failMode).toBe('short'); expect(s.health[n].failMode).toBe('dead');
  });
  it('un ventilador cercano evita el sobrecalentamiento', () => { const f = (fan: boolean) => { const b = new Builder(), p = b.add('psu', 0, 0, { volts: 5, imax: 5 }), r = b.add('resistor', 20, 0, { ohms: 40, power: 0.25 }); b.wire(p, '+', r, 'A'); b.wire(r, 'B', p, '-'); if (fan) { const x = b.add('fan-e', 20, 3); b.wire(p, '+', x, '+'); b.wire(x, '-', p, '-'); } const s = sim(b); s.advance(20 * sec); return s.topHealth(r)!.temp; }; expect(f(true)).toBeLessThan(130); expect(f(false)).toBeGreaterThan(165); });
});
describe('persistencia y reparación', () => {
  it('el daño sobrevive a recargar y sólo se quita reparando, sin borrar el historial', () => {
    const { b, d } = bat('led-e'), s = sim(b); s.advance(5 * sec); const damage = JSON.parse(JSON.stringify(s.health)), acc = s.accidents;
    const s2 = sim(b, {}, {}, damage); s2.advance(100 * ms); expect(s2.ecomp(d)!.i).toBeLessThan(1e-6);
    expect(toolsFor('led-e', damage[d])).toContain('replace'); expect(repair(damage, acc, d, 'led-e', 'replace', 'hoy')).toBe(true); s2.refreshHealth(d); s2.advance(ms); expect(s2.ecomp(d)!.i).toBeGreaterThan(0.1); expect(acc.find(a => a.path === d)!.repair!.tool).toBe('Componente sustituido');
  });
  it('placa: se quema una pista, se resuelda y vuelve a conducir', () => { const b = new Builder(), p = b.add('battery', 0, 0, { type: 'SLA' }), c = b.add('pcb', 10, 0, { imax: 1 }), r = b.add('resistor', 26, 0, { ohms: 2, power: 5 }); b.wire(p, '+', c, 'A1'); b.wire(c, 'A5', r, 'A'); b.wire(r, 'B', p, '-'); const s = sim(b); s.advance(10 * sec); expect(s.health[c].extra.burnt).toEqual([0]); expect(s.health[c].failMode).toBe(null); expect(repair(s.health, s.accidents, c, 'pcb', 'solder', 'hoy')).toBe(true); s.refreshHealth(c); s.advance(ms); expect(s.ecomp(r)!.i).toBeGreaterThan(1); });
});
