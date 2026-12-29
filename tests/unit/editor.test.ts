import { describe, expect, it } from 'vitest';
import { Builder, read, sim, us } from '../helpers';
import { align, connect, copy, createCustom, expandCustom, group, expandGroups, paste, remove, rotateComps, splitWire } from '../../src/core/editor/ops';
import { routeWire } from '../../src/core/editor/route';
import { compShape, newProject, pinPos, type Circuit, type CustomDef } from '../../src/core/project/model';
import { parse, serialize, FormatError } from '../../src/core/project/format';
import { Simulator } from '../../src/core/sim/simulator';
import { defaultSettings } from '../../src/core/project/model';
import { REGISTRY, shapeOf } from '../../src/core/components/registry';
import { defaults } from '../../src/core/components/types';
import { rippleAdder } from '../../src/core/cpu/blueprints';

const S = (c: Circuit, customs: Record<string, CustomDef> = {}) => new Simulator({ circuit: c, customs, damage: {}, settings: defaultSettings() });
describe('editor', () => {
  const base = () => { const b = new Builder(), a = b.add('switch', 0, 0, { on: true }), n = b.add('not', 10, 0), l = b.add('led', 20, 1), w = b.wire(a, 'Y', n, 'A'); b.wire(n, 'Y', l, 'A'); return { b, a, n, l, w }; };
  it('rechaza conexiones ambiguas', () => { const { b, a, n } = base(), h = b.add('hex-in', 0, 9); expect(connect(b.c, { c: h, t: 'D' }, { c: n, t: 'A' }, {}).error).toMatch(/anchos/); expect(connect(b.c, { c: a, t: 'Y' }, { c: n, t: 'A' }, {}).error).toMatch(/ya están/); expect(connect(b.c, { c: a, t: 'Y' }, { c: a, t: 'Y' }, {}).error).toBeTruthy(); });
  it('los cables empiezan y acaban exactamente en sus terminales, también al rotar', () => { const { b, n, w } = base(); let c = b.c; for (let i = 0; i < 4; i++) { const p = routeWire(c, c.wires[w], {}), k = c.wires[w]; for (const [e, q] of [[k.a, p[0]], [k.b, p[p.length - 1]]] as const) { const t = pinPos(c.comps[e.c], compShape(c.comps[e.c], {}), e.t)!; expect([q.x, q.y]).toEqual([t.x, t.y]); } for (let j = 1; j < p.length; j++) expect(p[j].x === p[j - 1].x || p[j].y === p[j - 1].y).toBe(true); c = rotateComps(c, new Set([n]), {}); } expect(c.comps[n].rot).toBe(0); });
  it('bifurcar y deshacer la bifurcación conserva el circuito', () => { const { b, n, w } = base(), r = splitWire(b.c, w, 7, 2, {}), x = connect({ ...r.circuit, comps: { ...r.circuit.comps, z: { id: 'z', kind: 'led', x: 20, y: 8, rot: 0, props: {} } } }, r.end, { c: 'z', t: 'A' }, {}).circuit!; const s = S(x); s.advance(us); expect(read(s, 'z', 'A')).toBe(1); expect(read(s, n, 'Y')).toBe(0); const y = remove(x, new Set(['z'])); expect(Object.values(y.comps).some(k => k.kind === 'junction')).toBe(false); expect(Object.keys(y.wires).length).toBe(2); });
  it('copiar, pegar, agrupar y alinear', () => { const { b, a, n, l } = base(), g = group(b.c, new Set([a, n])); expect([...expandGroups(g, new Set([a]))].sort()).toEqual([a, n].sort()); const p = paste(g, copy(g, new Set([a, n]), {}).circuit, 0, 20); expect(p.ids.size).toBe(2); expect(Object.keys(p.circuit.wires).length).toBe(3); const al = align(b.c, new Set([a, n, l]), 'top', {}); expect(new Set(Object.values(al.comps).map(k => k.y)).size).toBe(1); });
});
describe('componentes personalizados', () => {
  it('Adder_4bit a partir de un circuito completo, reutilizado y expandido', () => {
    const c = rippleAdder(4), r = createCustom(c, new Set(Object.keys(c.comps)), {}, { name: 'Adder_4bit', desc: '', icon: 'sum', color: 'teal' }); if ('error' in r) throw new Error(r.error); const cs = { [r.def.id]: r.def }, pins = compShape(r.circuit.comps[r.instance], cs).pins.map(p => p.name).sort(); expect(pins).toEqual(['A', 'Acarreo', 'B', 'Suma']);
    const b = new Builder(cs), x = b.add('hex-in', 0, 0, { width: 4, value: 9 }), y = b.add('hex-in', 0, 6, { width: 4, value: 8 }), k = b.add('custom:' + r.def.id, 12, 0); b.wire(x, 'D', k, 'A'); b.wire(y, 'D', k, 'B'); const s = sim(b); s.advance(us); expect(read(s, k, 'Suma')).toBe(1); expect(read(s, k, 'Acarreo')).toBe(1);
    const o = b.add('hexdisp', 40, 0, { width: 4 }); b.wire(k, 'Suma', o, 'D'); const e = expandCustom(b.c, k, cs), s2 = S(e, cs); s2.advance(us); expect(read(s2, o, 'D')).toBe(1);
  });
  it('una selección parcial crea puertos en su borde y conserva el comportamiento', () => { const b = new Builder(), A = b.add('switch', 0, 0), B = b.add('switch', 0, 6), g = b.add('nand', 10, 0), n = b.add('not', 20, 0), l = b.add('led', 30, 0); b.wire(A, 'Y', g, 'A'); b.wire(B, 'Y', g, 'B'); b.wire(g, 'Y', n, 'A'); b.wire(n, 'Y', l, 'A'); const r = createCustom(b.c, new Set([g, n]), {}, { name: 'Y', desc: '', icon: '', color: '' }); if ('error' in r) throw new Error(r.error); const s = S(r.circuit, { [r.def.id]: r.def }); for (let i = 0; i < 4; i++) { s.setProps(A, { on: !!(i & 1) }); s.setProps(B, { on: !!(i & 2) }); s.advance(us); expect(read(s, l, 'A')).toBe(i === 3 ? 1 : 0); } });
});
describe('formato de archivo', () => {
  it('ida y vuelta sin pérdidas', () => { const p = newProject('x'); p.circuit = rippleAdder(2); p.damage = { c1: { integrity: 0, temp: 30, stage: 5, failMode: 'dead', destroyed: false, scorch: 1 } }; const q = parse(serialize(p)); expect(q.warnings).toEqual([]); expect(q.project).toEqual(JSON.parse(serialize(p))); });
  it('rechaza lo que no entiende con un mensaje claro', () => { expect(() => parse('nada')).toThrow(FormatError); expect(() => parse('{"format":"otro"}')).toThrow(/no es un proyecto/); expect(() => parse('{"format":"logic-foundry","version":99}')).toThrow(/más reciente/); });
  it('migra la versión 0 y omite lo dañado', () => { const q = parse(JSON.stringify({ format: 'logic-foundry', version: 0, name: 'v', comps: [{ id: 'a', kind: 'and', x: 0, y: 0 }, { id: 'b', kind: 'marciano', x: 0, y: 0 }], wires: [{ id: 'w', a: { c: 'a', t: 'Y' }, b: { c: 'b', t: 'A' } }] })); expect(Object.keys(q.project.circuit.comps)).toEqual(['a']); expect(q.warnings.length).toBe(2); });
});
describe('catálogo', () => {
  it('cada componente tiene ficha, forma coherente y simula sin errores', () => { for (const d of REGISTRY.values()) for (const power of d.chip ? ['rail', 'pins'] : ['rail']) { const p = { ...defaults(d), power }, s = shapeOf(d, p); expect(d.desc.length, d.kind).toBeGreaterThan(10); const at = new Set<string>(), nm = new Set<string>(); for (const q of s.pins) { expect(q.x >= 0 && q.y >= 0 && q.x <= s.w && q.y <= s.h && Number.isInteger(q.x) && Number.isInteger(q.y), d.kind + q.name).toBe(true); at.add(q.x + ',' + q.y); nm.add(q.name); } expect(at.size, d.kind).toBe(s.pins.length); expect(nm.size).toBe(s.pins.length); const b = new Builder(); b.add(d.kind, 0, 0, p); const m = sim(b); m.advance(5e6); } });
  it('cubre el catálogo pedido', () => { for (const k of 'and or not nand nor xor xnor buffer switch button slide clock bin-in hex-in keypad pot siggen led seg7 hexdisp bindisp matrix buzzer beacon vmotor half full mux demux decoder encoder comparator adder sub sr dlatch dff jk tff reg counter shift ram rom psu battery psu-adj resistor capacitor diode led-e npn pnp switch-e fuse regulator motor-e fan-e connector pcb alu control gpr regfile ram-bus io-port split merge'.split(' ')) expect(REGISTRY.has(k), k).toBe(true); });
});
