import { describe, expect, it } from 'vitest';
import { STARTERS } from '../../src/ui/starters';
import { BLUEPRINTS } from '../../src/core/cpu/blueprints';
import { Simulator } from '../../src/core/sim/simulator';
import { defaultSettings } from '../../src/core/project/model';
import { REGISTRY } from '../../src/core/components/registry';

const run = (id: string) => { const c = STARTERS.find(s => s.id === id)!.make().circuit, s = new Simulator({ circuit: c, customs: {}, damage: {}, settings: defaultSettings() }), id2 = (f: (k: any) => boolean) => Object.values(c.comps).find(f)!.id; return { c, s, id: id2 }; };
describe('circuitos de partida', () => {
  it('ninguno tiene conexiones dudosas', () => { for (const s of [...STARTERS.map(x => [x.id, x.make().circuit] as const), ...BLUEPRINTS.map(b => [b.id, b.build()] as const)]) { const m = new Simulator({ circuit: s[1], customs: {}, damage: {}, settings: defaultSettings() }); expect([s[0], m.nl.issues.filter(i => i.level === 'error').map(i => i.msg)]).toEqual([s[0], []]); } });
  it('la pila enciende el LED sin dañarlo', () => { const { s, id } = run('s-led'); s.setProps(id(k => k.kind === 'switch-e'), { on: true }); s.advance(3e9); const i = s.ecomp(id(k => k.kind === 'led-e'))!.i; expect(i).toBeGreaterThan(0.01); expect(i).toBeLessThan(0.02); expect(s.accidents).toHaveLength(0); });
  it('el transistor mueve el motor sin dañarse', () => { const { s, id } = run('s-motor'); s.setProps(id(k => k.kind === 'switch'), { on: true }); s.advance(4e9); expect(s.ecomp(id(k => k.kind === 'motor-e'))!.st.u).toBeGreaterThan(0.5); expect(s.accidents).toHaveLength(0); });
  it('el banco de quemaduras quema el LED y la resistencia', () => { const { s, id } = run('s-burn'); s.setProps(id(k => k.kind === 'psu-adj'), { on: true }); s.advance(2e10); const keys = Object.entries(s.health).filter(([, h]) => h.failMode).map(([k]) => k); expect(keys).toContain(id(k => k.kind === 'led-e')); expect(keys).toContain(id(k => k.kind === 'resistor')); });
  it('dos salidas enfrentadas terminan averiadas', () => { const { s } = run('s-clash'); s.advance(3e10); expect(s.accidents.some(a => a.cause === 'contention')).toBe(true); });
  it('las piezas del catálogo tienen terminales con nombre único', () => { for (const d of REGISTRY.values()) { const n = d.shape(Object.fromEntries(d.props.map(p => [p.key, structuredClone(p.def)]))).pins.map(p => p.name); expect(new Set(n).size).toBe(n.length); } });
});
