import { Builder } from '../../src/core/project/builder';
import { foundry8 } from '../../src/core/cpu/blueprints';
import { newProject } from '../../src/core/project/model';
import { FOUNDRY8, type Isa } from '../../src/core/cpu/isa';
import { assemble } from '../../src/core/cpu/assembler';
import game from '../../docs/tetris/tetris.asm?raw';
import tables from '../../docs/tetris/tablas.asm?raw';
const A = [['CO', 'MI'], ['RO', 'MI', 'CE']];
export const ISA: Isa = { ...structuredClone(FOUNDRY8), name: 'Foundry-8 Tetris', signals: [...FOUNDRY8.signals, 'DR', 'DW'], ops: [...structuredClone(FOUNDRY8.ops),
  { code: 0x50, mn: 'LDX', arg: 'none', steps: [['AO', 'MI'], ['DR', 'AI']], desc: 'A ← datos[A]' },
  { code: 0x51, mn: 'STX', arg: 'addr', steps: [...A, ['RO', 'BI'], ['AO', 'MI'], ['BO', 'DW']], desc: 'datos[A] ← memoria[dirección] (usa B)' },
  { code: 0x52, mn: 'ICM', arg: 'addr', steps: [...A, ['RO', 'AI'], ['EO', 'AI', 'FI', 'ALU:9'], ['AO', 'RI']], desc: 'Suma 1 a memoria[dirección] y a A' },
  { code: 0x53, mn: 'DCM', arg: 'addr', steps: [...A, ['RO', 'AI'], ['EO', 'AI', 'FI', 'ALU:10'], ['AO', 'RI']], desc: 'Resta 1 a memoria[dirección] y a A' }] };
export function machine(source = game, hz = 20000) {
  const g = assemble(source, ISA), d = assemble(tables, ISA); if (!g.ok || !d.ok) throw new Error(JSON.stringify([g.errors, d.errors]));
  const c = foundry8(g.bytes, hz, ISA), b = new Builder({}, 't'); b.c = c; const L = (n: string) => Object.values(c.comps).find(k => k.label === n)!.id;
  // Los botones ocupan el sitio de la entrada hexadecimal y heredan su etiqueta ENTRADA.
  const inp = L('Entrada'), old = Object.values(c.wires).find(w => w.b.c !== inp && w.a.c === inp)!, ent = old.b.c; delete c.wires[old.id]; delete c.comps[inp];
  b.tag(L('MAR'), 'Q', 'DIR'); b.tag(L('Control'), 'DR', 'DR'); b.tag(L('Control'), 'DW', 'DW');
  const dat = b.add('ram-bus', 150, 0, { data: d.bytes }, 'DATOS'), sp = b.add('split', 164, 21, { chunk: 4 }), dec = b.add('decoder', 176, 8, { sel: 4 }, 'PAGINA'), v = b.add('regfile', 196, 10, { sel: 4 }, 'VIDEO');
  for (const [k, t, n] of [[dat, 'A', 'DIR'], [dat, 'WE', 'DW'], [dat, 'OE', 'DR'], [dat, 'CLK', 'CLK'], [dat, 'DATA', 'BUS'], [sp, 'BUS', 'DIR'], [dec, 'EN', 'DW'], [v, 'D', 'BUS'], [v, 'CLK', 'CLK']]) b.tag(k, t, n);
  const sc = b.add('clock', 190, 36, { hz: 800 }, 'BARRIDO'), nt = b.add('not', 199, 36), ct = b.add('counter', 208, 28, {}, 'FILA'), rom = b.add('rom', 222, 32, { abits: 4, width: 16, data: Array.from({ length: 16 }, (_, i) => 1 << i) }, 'SELECTOR'), rs = b.add('split', 234, 33, { width: 16, chunk: 8 }), m1 = b.add('matrix', 246, 20, {}, 'ARRIBA'), m2 = b.add('matrix', 246, 31, {}, 'ABAJO');
  const bt = ['IZQUIERDA', 'DERECHA', 'GIRAR', 'BAJAR'].map((n, i) => b.add('button', 232, 46 + i * 6, {}, n)), mg = b.add('merge', 246, 48), z = b.add('const', 238, 70, { value: 0 }); Object.assign(c.comps[ent], { x: 253, y: 55 });
  for (const [f, ft, t, tt] of [[sp, '7:4', dec, 'A'], [sp, '3:0', v, 'WA'], [dec, 'Y3', v, 'WE'], [sc, 'CLK', nt, 'A'], [nt, 'Y', ct, 'CLK'], [ct, 'Q', rom, 'A'], [sc, 'CLK', rom, 'OE'], [ct, 'Q', v, 'RA'], [v, 'RA', v, 'RB'], [rom, 'DO', rs, 'BUS'], [rs, '7:0', m1, 'ROW'], [rs, '15:8', m2, 'ROW'], [v, 'QA', m1, 'COL'], [v, 'QA', m2, 'COL'], ...bt.map((k, i) => [k, 'Y', mg, '' + i]), ...[4, 5, 6, 7].map(i => [z, 'Q', mg, '' + i]), [mg, 'OUT', ent, 'N']]) b.wire(f, ft, t, tt);
  return { c, L, bytes: g.bytes, sym: g.symbols, bt, m1, m2, v, dat };
}
/** Proyecto completo, tal como se entrega en docs/tetris/tetris.foundry. */
export function project() {
  return { ...newProject('Tetris', '2026-12-29T00:00:00.000Z'), id: 'tetris-foundry8', description: 'Tetris de 8 × 16 sobre la Foundry-8 ampliada. Guía: docs/GUIA_TETRIS.md', circuit: machine().c, program: { source: game, target: machine().L('RAM') } };
}
