import { describe, expect, it } from 'vitest';
import { Simulator } from '../../src/core/sim/simulator';
import { assemble, disassemble, SAMPLE_PROGRAMS } from '../../src/core/cpu/assembler';
import { FOUNDRY8, validateIsa } from '../../src/core/cpu/isa';
import { BLUEPRINTS, foundry8, rippleAdder } from '../../src/core/cpu/blueprints';
import { defaultSettings, type Circuit } from '../../src/core/project/model';

const mk = (c: Circuit, electrical = true) => new Simulator({ circuit: c, customs: {}, damage: {}, settings: { ...defaultSettings(), electrical } });
const id = (c: Circuit, label: string) => Object.values(c.comps).find(k => k.label === label)!.id;
function run(src: string, maxCycles = 60000, input = 0) {
  const r = assemble(src, FOUNDRY8); expect(r.errors).toEqual([]); const c = foundry8(r.bytes, 1e6); c.comps[id(c, 'Entrada')].props.value = input; const s = mk(c, false), t = id(c, 'Terminal'), cu = id(c, 'Control'); let text = '', last = 0;
  for (let i = 0; i < maxCycles / 50 && !s.unitState(cu).halt; i++) { s.advance(50e3); const st = s.unitState(t); if (st.count !== last) { last = st.count; } }
  text = s.unitState(t).lines.join(''); return { s, c, text, halt: s.unitState(cu).halt };
}
describe('ensamblador', () => {
  it('el microcódigo de referencia es válido', () => expect(validateIsa(FOUNDRY8)).toEqual([]));
  it('etiquetas, .equ, .org, expresiones y textos', () => { const r = assemble('.equ K 0x10\n LDI K+1\n JMP fin ; salto\n.org 8\nfin: HLT\n.byte "AB", \'C\', %101', FOUNDRY8); expect(r.errors).toEqual([]); expect(r.bytes).toEqual([1, 17, 0x30, 8, 0, 0, 0, 0, 0xff, 65, 66, 67, 5]); expect(disassemble(r.bytes, FOUNDRY8, 0).text).toBe('LDI 17'); });
  it('informa de errores con su línea', () => { const r = assemble('LDX 3\nLDI\nLDI 300\nJMP nada', FOUNDRY8); expect(r.ok).toBe(false); expect(r.errors.map(e => e.line)).toEqual([1, 2, 3, 4]); });
});
describe('computadora Foundry-8 construida con componentes', () => {
  it('Fibonacci', () => { const r = run(SAMPLE_PROGRAMS[0].src); expect(r.halt).toBe(true); expect(r.text.endsWith('55 89 144 233 ')).toBe(true); });
  it('Multiplicar 13 × 11', () => { const r = run(SAMPLE_PROGRAMS[1].src); expect(r.halt).toBe(true); expect(r.text).toBe('143 '); });
  it('Cuenta atrás', () => { expect(run(SAMPLE_PROGRAMS[2].src).text).toBe('10 9 8 7 6 5 4 3 2 1 0 '); });
  it('texto con puntero', () => { const r = run(SAMPLE_PROGRAMS[3].src); expect(r.halt).toBe(true); expect(r.text).toBe([...'HOLA, TALLER'].map(c => c.charCodeAt(0) + ' ').join('').slice(-r.text.length)); });
  it('Primos', () => { const r = run(SAMPLE_PROGRAMS[4].src, 400000); expect(r.halt).toBe(true); expect(r.text.endsWith('43 47 53 59 ')).toBe(true); });
  it('entrada, comparación y saltos condicionales', () => { const p = 'IN\nCPI 10\nJC mayor\nLDI 1\nOUT\nHLT\nmayor: LDI 2\nOUT\nHLT'; expect(run(p, 5000, 9).text).toBe('1 '); expect(run(p, 5000, 10).text).toBe('2 '); });
  it('no finge: si se quita el cable del bus a A, el programa deja de funcionar', () => { const c = foundry8(assemble(SAMPLE_PROGRAMS[2].src, FOUNDRY8).bytes, 1e6), a = id(c, 'A'); for (const w of Object.values(c.wires)) if (w.b.c === a && w.b.t === 'BUS') delete c.wires[w.id]; const s = mk(c, false); s.advance(2e6); expect(s.unitState(id(c, 'Terminal')).lines.join('')).not.toContain('10 9'); });
  it('funciona en modo eléctrico sin dañarse', () => { const c = foundry8(assemble(SAMPLE_PROGRAMS[2].src, FOUNDRY8).bytes, 1000), s = mk(c); s.advance(1.2e9); expect(s.unitState(id(c, 'Terminal')).lines.join('')).toBe('10 9 8 7 6 5 4 3 2 1 0 '); expect(s.accidents).toEqual([]); });
});
describe('planos', () => {
  it('todos compilan sin errores ni salidas enfrentadas', () => { for (const b of BLUEPRINTS) { const s = mk(b.build()); expect(s.nl.issues.filter(i => i.level !== 'info'), b.id).toEqual([]); s.advance(1e6); } });
  it('sumador y restador de 4 bits: todos los casos', () => {
    for (const sub of [false, true]) { const c = rippleAdder(4, sub), s = mk(c, false), a = id(c, 'A'), b = id(c, 'B'), o = id(c, 'Suma'), k = id(c, 'Acarreo'); if (sub) s.setProps(id(c, 'Restar'), { on: true });
      for (let i = 0; i < 256; i++) { s.setProps(a, { value: i & 15 }); s.setProps(b, { value: i >> 4 }); s.advance(1000); const v = s.logic(s.nodeOf(o, 'D')), cy = s.logic(s.nodeOf(k, 'A')); expect(v.b).toBe(0); expect((cy.a << 4) | v.a).toBe(sub ? (i & 15) + (15 - (i >> 4)) + 1 : (i & 15) + (i >> 4)); } }
  });
});
