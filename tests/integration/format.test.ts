import { describe, expect, it } from 'vitest';
import { parse, serialize } from '../../src/core/project/format';
import { newProject } from '../../src/core/project/model';
import { BLUEPRINTS } from '../../src/core/cpu/blueprints';
import { Simulator } from '../../src/core/sim/simulator';
const file = (o: any) => JSON.stringify({ ...newProject('x'), ...o });
describe('archivos hostiles o dañados', () => {
  it('ida y vuelta conserva el circuito', () => { for (const b of BLUEPRINTS) { const p = { ...newProject(b.name), circuit: b.build() }; const r = parse(serialize(p)); expect(r.warnings).toEqual([]); expect(r.project.circuit).toEqual(JSON.parse(JSON.stringify(p.circuit))); } });
  it('un identificador con ruta se sustituye', () => { expect(parse(file({ id: '../../x' })).project.id).toMatch(/^p\w+$/); });
  it('un componente que se contiene a sí mismo no cuelga el simulador', () => {
    const d = { id: 'a', name: 'A', desc: '', icon: 'chip', color: 'teal', updated: '', circuit: { comps: { i: { id: 'i', kind: 'custom:a', x: 0, y: 0, rot: 0, props: {} } }, wires: {} } }, { project: p } = parse(file({ customs: { a: d }, circuit: { comps: { k: { id: 'k', kind: 'custom:a', x: 0, y: 0, rot: 0, props: {} } }, wires: {} } }));
    const s = new Simulator({ circuit: p.circuit, customs: p.customs, damage: {}, settings: p.settings }); s.advance(1e6); expect(s.nl.issues.length).toBeGreaterThan(0);
  });
  it('versiones sin circuito y cables colgantes se descartan', () => { const r = parse(file({ versions: [{ id: 'v' }, { id: 'w', circuit: { comps: {}, wires: { q: { a: { c: 'z', t: 'A' }, b: { c: 'y', t: 'A' } } } } }] })); expect(r.project.versions).toHaveLength(1); expect(r.project.versions[0].circuit.wires).toEqual({}); });
});
