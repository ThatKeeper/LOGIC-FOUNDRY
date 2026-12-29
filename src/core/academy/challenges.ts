import { Builder } from '../project/builder';
import { defaultSettings, type Circuit, type CustomDef } from '../project/model';
import { Simulator } from '../sim/simulator';
import type { Accident, Health } from '../damage/damage';
import { foundry8, rippleAdder } from '../cpu/blueprints';
import { assemble } from '../cpu/assembler';
import { FOUNDRY8 } from '../cpu/isa';

export interface CheckRow { label: string; ok: boolean; detail?: string }
export interface Work { circuit: Circuit; customs: Record<string, CustomDef>; damage: Record<string, Health>; accidents: Accident[] }
export interface Challenge {
  id: string; title: string; track: 'Compuertas' | 'Álgebra booleana' | 'Sumadores' | 'Circuitos secuenciales' | 'Contadores' | 'Registros' | 'Memoria' | 'Electrónica' | 'Diagnóstico' | 'Computadoras';
  level: 1 | 2 | 3; brief: string; lesson: string; hints: string[];
  /** Reglas escritas para el usuario; check las comprueba. */
  rules?: string[];
  start: () => { circuit: Circuit; damage?: Record<string, Health>; program?: string };
  check: (w: Work) => CheckRow[];
  /** Una solución válida entre muchas: la usan las pruebas y el botón "Ver un ejemplo". */
  solution: () => { circuit: Circuit; damage?: Record<string, Health> };
}

/* ---------- Banco de pruebas: actúa sobre el circuito real del usuario ---------- */
export class Rig {
  sim: Simulator;
  constructor(readonly w: Work, electrical = true) { this.sim = new Simulator({ circuit: w.circuit, customs: w.customs, damage: structuredClone(w.damage), settings: { ...defaultSettings(), electrical } }); this.sim.advance(1e6); }
  id(label: string) { const l = label.toUpperCase(), k = Object.values(this.w.circuit.comps).find(c => (c.label ?? '').trim().toUpperCase() === l); if (!k) throw new Error(`No encuentro el componente "${label}". No borres ni renombres las piezas iniciales.`); return k.id; }
  set(label: string, v: number) { const id = this.id(label), k = this.w.circuit.comps[id]; this.sim.setProps(id, k.kind === 'switch' || k.kind === 'switch-e' ? { on: !!v } : k.kind === 'button' ? { pressed: !!v } : { value: v }); }
  run(ns = 2e6) { this.sim.advance(ns, 2e6); }
  get(label: string): number | null { const id = this.id(label), k = this.sim.nl.byPath.get(id)!, i = k.pins.findIndex(p => p.dir === 'in' || p.dir === 'e'), l = this.sim.logic(k.node[i]); return l.b ? null : l.a >>> 0; }
  pulse(label: string) { this.run(); this.set(label, 1); this.run(); this.set(label, 0); this.run(); }
  current(label: string) { return Math.abs(this.sim.ecomp(this.id(label))?.i ?? 0); }
}
const show = (v: number | null) => (v === null ? 'indefinido' : String(v));
const safe = (f: () => CheckRow[]): CheckRow[] => { try { return f(); } catch (e) { return [{ label: 'Circuito listo para probar', ok: false, detail: (e as Error).message }]; } };
/** Recorre todas las combinaciones de entrada y compara cada salida. */
function truth(w: Work, ins: [string, number][], outs: Record<string, (...v: number[]) => number>): CheckRow[] {
  return safe(() => {
    const r = new Rig(w), bits = ins.reduce((s, [, n]) => s + n, 0), bad: string[] = []; let n = 0;
    for (let i = 0; i < 1 << bits; i++) { let k = i; const v = ins.map(([, b]) => { const x = k & ((1 << b) - 1); k >>= b; return x; }); ins.forEach(([l], j) => r.set(l, v[j])); r.run(); for (const [o, f] of Object.entries(outs)) { const want = f(...v), got = r.get(o); if (got !== want) { n++; if (bad.length < 3) bad.push(`${ins.map(([l], j) => `${l}=${v[j]}`).join(' ')}: ${o} debía ser ${want} y es ${show(got)}`); } } }
    return [{ label: `Tabla de verdad (${1 << bits} combinaciones)`, ok: !n, detail: n ? `${n} fallos. ${bad.join('; ')}` : undefined }];
  });
}
const kinds = (w: Work) => { const r: string[] = []; const dig = (c: Circuit) => { for (const k of Object.values(c.comps)) if (k.kind.startsWith('custom:')) { const d = w.customs[k.kind.slice(7)]; if (d) dig(d.circuit); } else r.push(k.kind); }; dig(w.circuit); return r; };
const forbid = (w: Work, list: string[], label: string): CheckRow => { const f = kinds(w).filter(k => list.includes(k)); return { label, ok: !f.length, detail: f.length ? `Has usado: ${[...new Set(f)].join(', ')}` : undefined }; };
const only = (w: Work, list: string[], label: string): CheckRow => { const ok = new Set([...list, 'switch', 'button', 'led', 'label', 'junction', 'port-in', 'port-out', 'hex-in', 'hexdisp', 'bin-in', 'bindisp']); const f = kinds(w).filter(k => !ok.has(k)); return { label, ok: !f.length, detail: f.length ? `Sobra: ${[...new Set(f)].join(', ')}` : undefined }; };
const GATES = ['and', 'or', 'not', 'nand', 'nor', 'xor', 'xnor', 'buffer'];
const ADDERS = ['half', 'full', 'adder', 'sub', 'alu'], MEM = ['ram', 'rom', 'ram-bus', 'regfile'], REGS = ['reg', 'gpr', 'shift', 'counter', 'io-port'];
const io = (ins: string[], outs: string[], x = 44) => { const b = new Builder(), I = ins.map((l, i) => b.add('switch', 0, i * 7, {}, l)), O = outs.map((l, i) => b.add('led', x, i * 7 + 1, { color: 'green' }, l)); return { b, I, O }; };
const start = (ins: string[], outs: string[]) => () => ({ circuit: io(ins, outs).b.c });
const noDamage = (w: Work, r: Rig): CheckRow => { r.run(6e9); const a = r.sim.accidents, d = Object.values(w.damage).some(h => h.failMode); return { label: 'Nada se quema en 6 segundos de uso', ok: !a.length && !d, detail: a[0]?.summary ?? (d ? 'Hay componentes averiados sin reparar' : undefined) }; };

export const CHALLENGES: Challenge[] = [
  {
    id: 'and-led', title: 'Dos llaves', track: 'Compuertas', level: 1, brief: 'El piloto SALIDA debe encenderse sólo cuando A y B estén activados a la vez.', lesson: 'Una compuerta toma señales de 0 y 1 y produce otra. AND es la más estricta: exige que todas sus entradas valgan 1. Es la lógica de una caja fuerte con dos llaves.', hints: ['Arrastra una compuerta AND entre los interruptores y el piloto.', 'Tira de un cable desde el terminal Y de cada interruptor hasta una entrada.'],
    start: start(['A', 'B'], ['SALIDA']), check: w => truth(w, [['A', 1], ['B', 1]], { SALIDA: (a, b) => a & b }), solution: () => { const { b, I, O } = io(['A', 'B'], ['SALIDA']), g = b.add('and', 18, 2); b.wire(I[0], 'Y', g, 'A'); b.wire(I[1], 'Y', g, 'B'); b.wire(g, 'Y', O[0], 'A'); return { circuit: b.c }; },
  },
  {
    id: 'nand-or', title: 'Todo con NAND', track: 'Compuertas', level: 1, brief: 'Construye una OR usando únicamente compuertas NAND.', lesson: 'NAND es universal: cualquier función digital puede construirse sólo con ella. Los primeros ordenadores integrados aprovecharon esta propiedad para fabricar un único tipo de chip.', rules: ['Sólo se admiten compuertas NAND'], hints: ['Una NAND con sus dos entradas unidas es un NOT.', 'A + B = NOT(NOT A · NOT B).'],
    start: start(['A', 'B'], ['SALIDA']), check: w => [only(w, ['nand'], 'Sólo compuertas NAND'), ...truth(w, [['A', 1], ['B', 1]], { SALIDA: (a, b) => a | b })], solution: () => { const { b, I, O } = io(['A', 'B'], ['SALIDA']), n = [0, 1].map(i => { const g = b.add('nand', 12, i * 7); b.wire(I[i], 'Y', g, 'A'); b.wire(I[i], 'Y', g, 'B'); return g; }), g = b.add('nand', 26, 4); b.wire(n[0], 'Y', g, 'A'); b.wire(n[1], 'Y', g, 'B'); b.wire(g, 'Y', O[0], 'A'); return { circuit: b.c }; },
  },
  {
    id: 'xor-parts', title: 'El diferente', track: 'Compuertas', level: 2, brief: 'SALIDA debe valer 1 cuando A y B sean distintos. No uses XOR ni XNOR.', lesson: 'La función "o exclusivo" aparece en todas las sumas. Hay muchas formas de obtenerla: con AND, OR y NOT, con cuatro NAND, con un multiplexor…', rules: ['Sin XOR ni XNOR'], hints: ['A·NOT B + NOT A·B.', 'También sirve (A + B)·NAND(A, B).'],
    start: start(['A', 'B'], ['SALIDA']), check: w => [forbid(w, ['xor', 'xnor', ...ADDERS], 'Sin XOR, XNOR ni sumadores'), ...truth(w, [['A', 1], ['B', 1]], { SALIDA: (a, b) => a ^ b })], solution: () => { const { b, I, O } = io(['A', 'B'], ['SALIDA']), o = b.add('or', 12, 0), n = b.add('nand', 12, 7), g = b.add('and', 26, 3); for (const x of [o, n]) { b.wire(I[0], 'Y', x, 'A'); b.wire(I[1], 'Y', x, 'B'); } b.wire(o, 'Y', g, 'A'); b.wire(n, 'Y', g, 'B'); b.wire(g, 'Y', O[0], 'A'); return { circuit: b.c }; },
  },
  {
    id: 'majority', title: 'Votación', track: 'Álgebra booleana', level: 2, brief: 'Tres sensores votan. SALIDA vale 1 si al menos dos de A, B y C valen 1.', lesson: 'Los sistemas críticos triplican sus sensores y se fían de la mayoría. En forma algebraica: S = AB + AC + BC. Es también el acarreo de un sumador completo.', hints: ['Una AND por cada pareja y una OR de tres entradas.', 'La propiedad "Entradas" de las compuertas admite hasta 8.'],
    start: start(['A', 'B', 'C'], ['SALIDA']), check: w => truth(w, [['A', 1], ['B', 1], ['C', 1]], { SALIDA: (a, b, c) => (a + b + c > 1 ? 1 : 0) }), solution: () => { const { b, I, O } = io(['A', 'B', 'C'], ['SALIDA']), o = b.add('or', 28, 5, { inputs: 3 }); [[0, 1], [0, 2], [1, 2]].forEach(([p, q], i) => { const g = b.add('and', 12, i * 7); b.wire(I[p], 'Y', g, 'A'); b.wire(I[q], 'Y', g, 'B'); b.wire(g, 'Y', o, 'ABC'[i]); }); b.wire(o, 'Y', O[0], 'A'); return { circuit: b.c }; },
  },
  {
    id: 'simplify', title: 'Menos es más', track: 'Álgebra booleana', level: 2, brief: 'Implementa S = A·B + A·NOT B + NOT A·B con una sola compuerta.', lesson: 'Simplificar una expresión ahorra chips, retardo y calor. Aquí A·B + A·NOT B = A, y A + NOT A·B = A + B. Las leyes de De Morgan y la absorción son las herramientas básicas.', rules: ['Como máximo una compuerta'], hints: ['Escribe la tabla de verdad: ¿en cuántas filas vale 0?'],
    start: start(['A', 'B'], ['SALIDA']), check: w => { const n = kinds(w).filter(k => !['switch', 'led', 'label', 'junction'].includes(k)).length; return [{ label: 'Una compuerta como máximo', ok: n <= 1, detail: n > 1 ? `Hay ${n} componentes` : undefined }, ...truth(w, [['A', 1], ['B', 1]], { SALIDA: (a, b) => a | b })]; }, solution: () => { const { b, I, O } = io(['A', 'B'], ['SALIDA']), g = b.add('or', 18, 2); b.wire(I[0], 'Y', g, 'A'); b.wire(I[1], 'Y', g, 'B'); b.wire(g, 'Y', O[0], 'A'); return { circuit: b.c }; },
  },
  {
    id: 'half', title: 'Uno más uno', track: 'Sumadores', level: 1, brief: 'Suma dos bits: SUMA es el bit de resultado y ACARREO el que pasa a la columna siguiente.', lesson: 'En binario 1 + 1 = 10: resultado 0 y me llevo 1. El bit de suma es una XOR; el acarreo, una AND.', rules: ['Sin sumadores prefabricados'], hints: ['Las dos compuertas comparten las entradas A y B.'],
    start: start(['A', 'B'], ['SUMA', 'ACARREO']), check: w => [forbid(w, ADDERS, 'Sin sumadores prefabricados'), ...truth(w, [['A', 1], ['B', 1]], { SUMA: (a, b) => a ^ b, ACARREO: (a, b) => a & b })], solution: () => { const { b, I, O } = io(['A', 'B'], ['SUMA', 'ACARREO']); ['xor', 'and'].forEach((k, i) => { const g = b.add(k, 18, i * 7); b.wire(I[0], 'Y', g, 'A'); b.wire(I[1], 'Y', g, 'B'); b.wire(g, 'Y', O[i], 'A'); }); return { circuit: b.c }; },
  },
  {
    id: 'adder4', title: 'Sumador de cuatro bits', track: 'Sumadores', level: 3, brief: 'Suma los números A y B, de 4 bits. SUMA muestra el resultado y ACARREO el quinto bit.', lesson: 'Encadena cuatro sumadores completos: el acarreo de cada uno alimenta al siguiente. Convierte uno en componente personalizado y te bastará con repetirlo.', rules: ['Sin sumador de n bits, restador ni ALU'], hints: ['Separa cada bus en bits con un separador y reúne el resultado con un unificador.', 'El primer acarreo de entrada es 0.'],
    start: () => { const b = new Builder(); b.add('hex-in', 0, 0, { width: 4 }, 'A'); b.add('hex-in', 0, 10, { width: 4 }, 'B'); b.add('hexdisp', 60, 0, { width: 4 }, 'SUMA'); b.add('led', 60, 10, {}, 'ACARREO'); return { circuit: b.c }; }, check: w => [forbid(w, ['adder', 'sub', 'alu'], 'Sin sumador de n bits, restador ni ALU'), ...truth(w, [['A', 4], ['B', 4]], { SUMA: (a, b) => (a + b) & 15, ACARREO: (a, b) => (a + b) >> 4 })],
    solution: () => { const c = rippleAdder(4); for (const k of Object.values(c.comps)) if (k.label === 'Suma') k.label = 'SUMA'; else if (k.label === 'Acarreo') k.label = 'ACARREO'; return { circuit: c }; },
  },
  {
    id: 'mux', title: 'El guardagujas', track: 'Álgebra booleana', level: 2, brief: 'Si SEL vale 0, SALIDA copia A; si vale 1, copia B. Hazlo con compuertas.', lesson: 'Un multiplexor es un cambio de vías para datos. Toda CPU está llena de ellos: deciden qué registro llega a la ALU en cada ciclo.', rules: ['Sólo compuertas'], hints: ['S = A·NOT SEL + B·SEL.'],
    start: start(['A', 'B', 'SEL'], ['SALIDA']), check: w => [only(w, GATES, 'Sólo compuertas'), ...truth(w, [['A', 1], ['B', 1], ['SEL', 1]], { SALIDA: (a, b, s) => (s ? b : a) })], solution: () => { const { b, I, O } = io(['A', 'B', 'SEL'], ['SALIDA']), n = b.add('not', 10, 14), g = [0, 1].map(i => b.add('and', 20, i * 7)), o = b.add('or', 32, 3); b.wire(I[2], 'Y', n, 'A'); b.wire(I[0], 'Y', g[0], 'A'); b.wire(n, 'Y', g[0], 'B'); b.wire(I[1], 'Y', g[1], 'A'); b.wire(I[2], 'Y', g[1], 'B'); b.wire(g[0], 'Y', o, 'A'); b.wire(g[1], 'Y', o, 'B'); b.wire(o, 'Y', O[0], 'A'); return { circuit: b.c }; },
  },
  {
    id: 'latch', title: 'Un bit de memoria', track: 'Circuitos secuenciales', level: 2, brief: 'Un toque en PONER enciende Q; un toque en QUITAR lo apaga. Q debe conservar su estado entre toques.', lesson: 'Cuando la salida de una compuerta vuelve a su entrada, el circuito recuerda. Dos NOR realimentadas forman el latch SR: la memoria más pequeña posible.', rules: ['Sólo compuertas'], hints: ['La salida de cada NOR va a una entrada de la otra.', 'QUITAR entra en la NOR cuya salida es Q.'],
    start: () => { const b = new Builder(); b.add('button', 0, 0, {}, 'QUITAR'); b.add('button', 0, 10, {}, 'PONER'); b.add('led', 44, 1, { color: 'green' }, 'Q'); return { circuit: b.c }; },
    check: w => [only(w, GATES, 'Sólo compuertas'), ...safe(() => { const r = new Rig(w), rows: CheckRow[] = []; for (const [b, v] of [['PONER', 1], ['QUITAR', 0], ['PONER', 1], ['PONER', 1], ['QUITAR', 0], ['QUITAR', 0]] as const) { r.pulse(b); rows.push({ label: `Tras ${b}, Q vale ${v}`, ok: r.get('Q') === v, detail: r.get('Q') === v ? undefined : `Vale ${show(r.get('Q'))}` }); } return rows; })],
    solution: () => { const b = new Builder(), R = b.add('button', 0, 0, {}, 'QUITAR'), S = b.add('button', 0, 10, {}, 'PONER'), q = b.add('led', 44, 1, { color: 'green' }, 'Q'), n1 = b.add('nor', 16, 0), n2 = b.add('nor', 16, 9); b.wire(R, 'Y', n1, 'A'); b.wire(n2, 'Y', n1, 'B'); b.wire(n1, 'Y', n2, 'A'); b.wire(S, 'Y', n2, 'B'); b.wire(n1, 'Y', q, 'A'); return { circuit: b.c }; },
  },
  {
    id: 'div4', title: 'Medio compás', track: 'Contadores', level: 2, brief: 'S debe completar un ciclo por cada cuatro pulsos de RELOJ.', lesson: 'Un flip-flop que se invierte en cada pulso divide la frecuencia entre dos. Dos en cadena, entre cuatro. Así obtiene un reloj de cuarzo un segundo a partir de 32 768 Hz.', hints: ['Un D flip-flop con Q\' conectada a D cambia en cada pulso.'],
    start: () => { const b = new Builder(); b.add('button', 0, 0, {}, 'RELOJ'); b.add('led', 44, 1, {}, 'S'); return { circuit: b.c }; },
    check: w => safe(() => { const r = new Rig(w), v: (number | null)[] = []; for (let i = 0; i < 16; i++) { r.pulse('RELOJ'); v.push(r.get('S')); } const def = v.every(x => x !== null), per = v.every((x, i) => i < 4 || x === v[i - 4]), ch = v.slice(1).filter((x, i) => x !== v[i]).length; return [{ label: 'S siempre definida', ok: def }, { label: 'Se repite cada cuatro pulsos', ok: per && ch >= 7 && ch <= 8, detail: `Secuencia: ${v.map(show).join('')}` }]; }),
    solution: () => { const b = new Builder(), c = b.add('button', 0, 0, {}, 'RELOJ'), l = b.add('led', 44, 1, {}, 'S'), one = b.add('const', 0, 8), t1 = b.add('tff', 12, 0), t2 = b.add('tff', 28, 0); b.wire(one, 'Q', t1, 'T'); b.wire(one, 'Q', t2, 'T'); b.wire(c, 'Y', t1, 'CLK'); b.wire(t1, 'Q', t2, 'CLK'); b.wire(t2, 'Q', l, 'A'); return { circuit: b.c }; },
  },
  {
    id: 'mod10', title: 'Contador de décadas', track: 'Contadores', level: 2, brief: 'CUENTA debe avanzar de 0 a 9 y volver a 0, un paso por cada pulso de RELOJ.', lesson: 'Los contadores binarios de 4 bits llegan a 15. Para contar en decimal hay que detectar el final y reiniciar. Sirve cualquier método: compuertas, comparador, carga síncrona o el módulo del propio contador.', hints: ['Detecta el 9 y úsalo para cargar un 0 en el siguiente pulso.', 'Si reinicias al detectar el 10, comprueba que el pulso de borrado dure lo suficiente.'],
    start: () => { const b = new Builder(); b.add('button', 0, 0, {}, 'RELOJ'); b.add('hexdisp', 44, 0, { width: 4 }, 'CUENTA'); return { circuit: b.c }; },
    check: w => safe(() => { const r = new Rig(w), v: (number | null)[] = []; for (let i = 0; i < 24; i++) { r.pulse('RELOJ'); v.push(r.get('CUENTA')); } const ok = v.every((x, i) => x !== null && x < 10 && (i === 0 || x === ((v[i - 1] ?? 0) + 1) % 10)); return [{ label: 'Cuenta de 0 a 9 en bucle', ok, detail: `Secuencia: ${v.slice(0, 14).map(show).join(' ')}…` }]; }),
    solution: () => { const b = new Builder(), c = b.add('button', 0, 0, {}, 'RELOJ'), h = b.add('hexdisp', 44, 0, { width: 4 }, 'CUENTA'), k = b.add('counter', 20, 0), nine = b.add('const', 20, 18, { width: 4, value: 9 }), cmp = b.add('comparator', 30, 14); b.wire(c, 'Y', k, 'CLK'); b.wire(k, 'Q', h, 'D'); b.wire(k, 'Q', cmp, 'A'); b.wire(nine, 'Q', cmp, 'B'); b.wire(cmp, 'A=B', k, 'LD'); return { circuit: b.c }; },
  },
  {
    id: 'reg', title: 'Registro con permiso', track: 'Registros', level: 2, brief: 'Q copia DATO en el pulso de RELOJ sólo si CARGAR vale 1. En otro caso conserva su valor.', lesson: 'Un registro es una fila de flip-flops que comparten reloj. El permiso de carga permite que muchos registros escuchen el mismo bus y sólo uno tome el dato.', rules: ['Sin registros, contadores ni memorias prefabricados'], hints: ['No cortes el reloj con una AND: un cambio de CARGAR a destiempo crearía un pulso falso.', 'Mejor: un multiplexor por bit que elija entre el dato nuevo y Q.'],
    start: () => { const b = new Builder(); b.add('hex-in', 0, 0, { width: 4, value: 5 }, 'DATO'); b.add('switch', 0, 8, {}, 'CARGAR'); b.add('button', 0, 16, {}, 'RELOJ'); b.add('hexdisp', 64, 0, { width: 4 }, 'Q'); return { circuit: b.c }; },
    check: w => [forbid(w, [...REGS, ...MEM], 'Sin registros ni memorias prefabricados'), ...safe(() => { const r = new Rig(w), rows: CheckRow[] = []; const go = (d: number, l: number, want: number) => { r.set('DATO', d); r.set('CARGAR', l); r.pulse('RELOJ'); const g = r.get('Q'); rows.push({ label: `DATO=${d}, CARGAR=${l}: Q vale ${want}`, ok: g === want, detail: g === want ? undefined : `Vale ${show(g)}` }); }; go(5, 1, 5); go(10, 0, 5); go(10, 1, 10); go(15, 1, 15); go(0, 0, 15); go(0, 1, 0); r.set('DATO', 7); r.set('CARGAR', 1); r.run(); rows.push({ label: 'Sin pulso de reloj no cambia', ok: r.get('Q') === 0 }); return rows; })],
    solution: () => { const b = new Builder(), d = b.add('hex-in', 0, 0, { width: 4, value: 5 }, 'DATO'), l = b.add('switch', 0, 8, {}, 'CARGAR'), c = b.add('button', 0, 16, {}, 'RELOJ'), q = b.add('hexdisp', 64, 0, { width: 4 }, 'Q'), mx = b.add('mux', 12, 0, { width: 4 }), s = b.add('split', 22, 2, { width: 4 }), m = b.add('merge', 52, 2, { width: 4 }); b.wire(d, 'D', mx, 'D1'); b.wire(l, 'Y', mx, 'SEL'); b.wire(mx, 'Y', s, 'BUS'); for (let i = 0; i < 4; i++) { const f = b.add('dff', 32, i * 12); b.wire(s, '' + i, f, 'D'); b.wire(c, 'Y', f, 'CLK'); b.wire(f, 'Q', m, '' + i); } b.wire(m, 'OUT', q, 'D'); b.wire(m, 'OUT', mx, 'D0'); return { circuit: b.c }; },
  },
  {
    id: 'mem', title: 'Cuatro cajones', track: 'Memoria', level: 3, brief: 'Construye una memoria de cuatro palabras de 4 bits: con ESCRIBIR a 1, el pulso de RELOJ guarda DATO en DIR. SALIDA muestra siempre lo guardado en DIR.', lesson: 'Una RAM es una fila de registros, un decodificador que elige cuál escribe y un multiplexor que elige cuál se lee.', rules: ['Sin RAM, ROM ni banco de registros'], hints: ['El decodificador con EN conectado a ESCRIBIR genera los cuatro permisos de carga.'],
    start: () => { const b = new Builder(); b.add('hex-in', 0, 0, { width: 4 }, 'DATO'); b.add('hex-in', 0, 7, { width: 2 }, 'DIR'); b.add('switch', 0, 14, {}, 'ESCRIBIR'); b.add('button', 0, 21, {}, 'RELOJ'); b.add('hexdisp', 64, 0, { width: 4 }, 'SALIDA'); return { circuit: b.c }; },
    check: w => [forbid(w, MEM, 'Sin memorias prefabricadas'), ...safe(() => { const r = new Rig(w), put = (a: number, d: number, e = 1) => { r.set('DIR', a); r.set('DATO', d); r.set('ESCRIBIR', e); r.pulse('RELOJ'); }, vals = [9, 6, 3, 12]; vals.forEach((v, i) => put(i, v)); put(2, 15, 0); r.set('ESCRIBIR', 0); return vals.map((v, i) => { r.set('DIR', i); r.run(); const g = r.get('SALIDA'); return { label: `Dirección ${i}: ${v}`, ok: g === v, detail: g === v ? undefined : `Vale ${show(g)}` }; }); })],
    solution: () => { const b = new Builder(), d = b.add('hex-in', 0, 0, { width: 4 }, 'DATO'), a = b.add('hex-in', 0, 7, { width: 2 }, 'DIR'), e = b.add('switch', 0, 14, {}, 'ESCRIBIR'), c = b.add('button', 0, 21, {}, 'RELOJ'), o = b.add('hexdisp', 64, 0, { width: 4 }, 'SALIDA'), dc = b.add('decoder', 14, 10), mx = b.add('mux', 50, 4, { sel: 2, width: 4 }); b.wire(a, 'D', dc, 'A'); b.wire(e, 'Y', dc, 'EN'); b.wire(a, 'D', mx, 'SEL'); b.wire(mx, 'Y', o, 'D'); for (let i = 0; i < 4; i++) { const r = b.add('reg', 32, i * 12, { width: 4 }); b.wire(d, 'D', r, 'D'); b.wire(dc, 'Y' + i, r, 'EN'); b.wire(c, 'Y', r, 'CLK'); b.wire(r, 'Q', mx, 'D' + i); } return { circuit: b.c }; },
  },
  {
    id: 'led-r', title: 'Que no se queme', track: 'Electrónica', level: 1, brief: 'Enciende el LED con la batería de 9 V. Su corriente debe quedar entre 5 y 20 mA.', lesson: 'Un LED mantiene casi fija su tensión y deja pasar toda la corriente que le den. La resistencia en serie absorbe el sobrante: R = (9 − 1,8) / I.', hints: ['Para 15 mA hacen falta unos 480 Ω.', 'Respeta la polaridad: el ánodo (A) mira al positivo.'],
    start: () => { const b = new Builder(); b.add('battery', 0, 4, {}, 'BATERÍA'); b.add('led-e', 26, 4, {}, 'LED'); return { circuit: b.c }; },
    check: w => safe(() => { const r = new Rig(w); r.run(5e7); const i = r.current('LED') * 1e3; return [{ label: 'Corriente del LED entre 5 y 20 mA', ok: i >= 5 && i <= 20, detail: `${i.toFixed(1)} mA` }, noDamage(w, r)]; }),
    solution: () => { const b = new Builder(), p = b.add('battery', 0, 4, {}, 'BATERÍA'), d = b.add('led-e', 26, 4, {}, 'LED'), r = b.add('resistor', 14, 4, { ohms: 470 }); b.wire(p, '+', r, 'A'); b.wire(r, 'B', d, 'A'); b.wire(d, 'K', p, '-'); return { circuit: b.c }; },
  },
  {
    id: 'fuse', title: 'El sacrificio', track: 'Electrónica', level: 2, brief: 'La LÁMPARA debe funcionar con normalidad. Si se cierra FALLO, que provoca un cortocircuito, sólo puede sufrir el fusible.', lesson: 'Un fusible es el punto débil elegido a propósito. Su corriente nominal debe superar la del uso normal y quedar muy por debajo de la que dañaría al resto.', hints: ['La lámpara consume 250 mA: un fusible de 0,5 A la deja trabajar.', 'Colócalo entre el positivo de la fuente y todo lo demás.'],
    start: () => { const b = new Builder(), p = b.add('psu', 0, 4, { volts: 6 }, 'FUENTE'), l = b.add('lamp', 36, 0, {}, 'LÁMPARA'), s = b.add('switch-e', 36, 8, { imax: 10 }, 'FALLO'); b.wire(l, 'A', s, 'A'); b.wire(l, 'B', s, 'B'); b.wire(s, 'B', p, '-'); return { circuit: b.c }; },
    check: w => safe(() => { const r = new Rig(w); r.set('FALLO', 0); r.run(4e9); const on = r.current('LÁMPARA') > 0.15 && !r.sim.accidents.length; r.set('FALLO', 1); r.run(8e9); const bad = r.sim.accidents.filter(a => a.kind !== 'fuse'), f = r.sim.accidents.some(a => a.kind === 'fuse'); return [{ label: 'La lámpara funciona en uso normal', ok: on }, { label: 'El fusible actúa ante el fallo', ok: f }, { label: 'Nada más resulta dañado', ok: f && !bad.length, detail: bad[0]?.summary }]; }),
    solution: () => { const b = new Builder(), p = b.add('psu', 0, 4, { volts: 6 }, 'FUENTE'), l = b.add('lamp', 36, 0, {}, 'LÁMPARA'), s = b.add('switch-e', 36, 8, { imax: 10 }, 'FALLO'), f = b.add('fuse', 16, 0); b.wire(l, 'A', s, 'A'); b.wire(l, 'B', s, 'B'); b.wire(s, 'B', p, '-'); b.wire(p, '+', f, 'A'); b.wire(f, 'B', l, 'A'); return { circuit: b.c }; },
  },
  {
    id: 'driver', title: 'Fuerza prestada', track: 'Electrónica', level: 3, brief: 'Haz que el interruptor lógico MANDO arranque el MOTOR de 6 V. Una salida digital no puede moverlo por sí sola.', lesson: 'Una salida lógica entrega unos 20 mA; un motor pide cientos. El transistor actúa de llave: la señal pequeña controla la corriente grande. Un diodo en paralelo con el motor es buena práctica en la realidad, aunque este simulador no modela picos inductivos.', hints: ['Con un MOSFET canal N: puerta a MANDO, surtidor a masa y drenador al negativo del motor.', 'Con un NPN, limita la corriente de base con una resistencia de unos 330 Ω.', 'Une todas las masas.'],
    start: () => { const b = new Builder(); b.add('switch', 0, 12, {}, 'MANDO'); b.add('psu', 0, 0, { volts: 6 }, 'FUENTE'); b.add('motor-e', 40, 0, {}, 'MOTOR'); b.add('gnd', 20, 24); return { circuit: b.c }; },
    check: w => safe(() => { const r = new Rig(w), u = () => Math.abs(r.sim.ecomp(r.id('MOTOR'))!.st.u); r.set('MANDO', 0); r.run(6e9); const off = u(); r.set('MANDO', 1); r.run(6e9); const on = u(); r.set('MANDO', 0); r.run(1.2e10); return [{ label: 'Parado con MANDO a 0', ok: off < 0.05 }, { label: 'Gira con MANDO a 1', ok: on > 0.6, detail: `${Math.round(on * 100)} % de su velocidad` }, { label: 'Vuelve a pararse', ok: u() < 0.1 }, noDamage(w, r)]; }),
    solution: () => { const b = new Builder(), m = b.add('switch', 0, 12, {}, 'MANDO'), p = b.add('psu', 0, 0, { volts: 6 }, 'FUENTE'), k = b.add('motor-e', 40, 0, {}, 'MOTOR'), g = b.add('gnd', 20, 24), q = b.add('nmos', 24, 12); b.wire(p, '-', g, 'GND'); b.wire(p, '+', k, '+'); b.wire(k, '-', q, 'D'); b.wire(q, 'S', g, 'GND'); b.wire(m, 'Y', q, 'G'); return { circuit: b.c }; },
  },
  {
    id: 'diag-panel', title: 'El panel mudo', track: 'Diagnóstico', level: 1, brief: 'Tres pilotos LED y sólo uno enciende. Busca las averías con el multímetro y el informe de daños, y repáralas.', lesson: 'Diagnosticar es dividir: mide tensión a la mitad del camino y descarta la parte sana. Mira también las marcas: un componente ennegrecido cuenta qué pasó.', hints: ['Selecciona cada pieza ennegrecida y lee su ficha.', 'Hay dos averías y una de ellas está en un cable.'],
    start: () => panel(true), check: w => safe(() => { const r = new Rig(w); r.run(5e7); return [...['L1', 'L2', 'L3'].map(l => { const i = r.current(l) * 1e3; return { label: `${l} encendido`, ok: i > 5 && i < 25, detail: `${i.toFixed(1)} mA` }; }), noDamage(w, r)]; }), solution: () => panel(false),
  },
  {
    id: 'diag-adder', title: 'La suma que miente', track: 'Diagnóstico', level: 3, brief: 'Este sumador de 4 bits falla con algunos números. Una de sus compuertas ha perdido un bit. Encuéntrala y cámbiala.', lesson: 'Con lógica, prueba casos que aíslen cada etapa: 1+0, 2+0, 4+0… El primer resultado incorrecto señala la columna. Después sigue la señal compuerta a compuerta.', hints: ['Compara el valor de cada salida con lo que deberían dar sus entradas.', 'Una compuerta deteriorada se queda en 0.'],
    start: () => brokenAdder(true), check: w => truth(w, [['A', 4], ['B', 4]], { SUMA: (a, b) => (a + b) & 15, ACARREO: (a, b) => (a + b) >> 4 }), solution: () => brokenAdder(false),
  },
  {
    id: 'cpu-sum', title: 'Primer programa', track: 'Computadoras', level: 2, brief: 'Escribe un programa que sume los números del 1 al 10 y muestre el resultado en la salida. Cárgalo en la RAM y pulsa Comprobar.', lesson: 'La computadora sólo sabe leer un número de memoria, interpretarlo y activar unas líneas. Con un acumulador, un contador en memoria y un salto condicional ya puede repetir trabajo.', hints: ['Guarda el total y el contador en memoria con .byte 0.', 'DEC pone el indicador Z cuando el contador llega a cero.', 'Termina con HLT.'],
    start: () => ({ circuit: foundry8([], 20), program: '; Suma 1 + 2 + … + 10 y muestra el total\n        LDI 0\n        OUT\n        HLT\n' }),
    check: w => safe(() => { const r = new Rig(w, false), ck = r.id('Reloj'), cu = r.id('Control'); r.sim.setProps(ck, { hz: 1e6 }); for (let i = 0; i < 100 && !r.sim.unitState(cu).halt; i++) r.run(1e5); const v = r.get('Salida'); return [{ label: 'El programa termina con HLT', ok: !!r.sim.unitState(cu).halt }, { label: 'La salida muestra 55', ok: v === 55, detail: `Muestra ${show(v)}` }]; }),
    solution: () => ({ circuit: foundry8(assemble('LDI 10\nSTA n\nl: LDA t\nADD n\nSTA t\nLDA n\nDEC\nSTA n\nJNZ l\nLDA t\nOUT\nHLT\nn: .byte 0\nt: .byte 0', FOUNDRY8).bytes, 20) }),
  },
  {
    id: 'cpu-fix', title: 'La computadora distraída', track: 'Computadoras', level: 3, brief: 'Alguien desconectó dos cables de la computadora. El programa debería contar de 10 a 0. Encuentra qué falta y reconéctalo.', lesson: 'Avanza ciclo a ciclo y compara lo que pide la unidad de control con lo que ocurre en el bus. Si una línea se activa y el registro no reacciona, el fallo está entre los dos.', hints: ['Revisa que cada registro reciba el reloj y su permiso de carga.', 'Mira el contador de programa: ¿vuelve atrás cuando debe saltar?'],
    start: () => brokenCpu(true), check: w => safe(() => { const r = new Rig(w, false); r.sim.setProps(r.id('Reloj'), { hz: 1e6 }); r.run(2e6); const t = (r.sim.unitState(r.id('Terminal')).lines as string[]).join('').trim(); return [{ label: 'Cuenta de 10 a 0', ok: t === '10 9 8 7 6 5 4 3 2 1 0', detail: t ? `Terminal: ${t.slice(-30)}` : 'El terminal está vacío' }]; }), solution: () => brokenCpu(false),
  },
];
const hurt = (o: Partial<Health>): Health => ({ integrity: 0, temp: 25, stage: 5, failMode: 'open', destroyed: false, scorch: 1, ...o });
function panel(broken: boolean) {
  const b = new Builder(), v = b.add('vcc', 2, 0, {}, 'V'), g = b.add('gnd', 46, 34), rs: string[] = [], ws: string[] = [];
  for (let i = 0; i < 3; i++) { const r = b.add('resistor', 12, i * 10 + 4, { ohms: 220 }, 'R' + (i + 1)), l = b.add('led-e', 28, i * 10 + 4, { color: ['red', 'yellow', 'green'][i] }, 'L' + (i + 1)); b.wire(v, 'V+', r, 'A'); ws.push(b.wire(r, 'B', l, 'A')); b.wire(l, 'K', g, 'GND'); rs.push(r); }
  return { circuit: b.c, damage: broken ? { [rs[0]]: hurt({}), ['w:' + ws[2]]: hurt({}) } : {} };
}
function brokenAdder(broken: boolean) { const c = rippleAdder(4); const hit = Object.values(c.comps).filter(k => k.kind === 'xor')[4].id; for (const k of Object.values(c.comps)) if (k.label === 'Suma') k.label = 'SUMA'; else if (k.label === 'Acarreo') k.label = 'ACARREO'; return { circuit: c, damage: broken ? { [hit]: hurt({ integrity: 0.3, stage: 4, failMode: null, scorch: 0.35 }) } : {} }; }
function brokenCpu(broken: boolean) {
  const c = foundry8(assemble('LDI 10\nl: OUT\nDEC\nJNZ l\nOUT\nHLT', FOUNDRY8).bytes, 10); if (broken) { const at = (l: string) => Object.values(c.comps).find(k => k.label === l)!.id, cut = (id: string, t: string) => { for (const w of Object.values(c.wires)) if ((w.a.c === id && w.a.t === t) || (w.b.c === id && w.b.t === t)) delete c.wires[w.id]; }; cut(at('PC'), 'LD'); cut(at('A'), 'LD'); }
  return { circuit: c };
}
