import { Builder } from '../project/builder';
import type { Circuit } from '../project/model';
import { assemble, SAMPLE_PROGRAMS } from './assembler';
import { FOUNDRY8, type Isa } from './isa';

/** Plano insertable: devuelve componentes y cables reales, que después se pueden modificar pieza a pieza. */
export interface Blueprint { id: string; name: string; group: 'Aritmética' | 'Almacenamiento' | 'Control' | 'Sistema'; desc: string; build: () => Circuit }

/** Sumador completo con cinco compuertas. Devuelve sus puntos de conexión. */
function fullAdder(b: Builder, x: number, y: number) {
  const x1 = b.add('xor', x, y), x2 = b.add('xor', x + 14, y), a1 = b.add('and', x + 14, y + 6), a2 = b.add('and', x, y + 8), o = b.add('or', x + 26, y + 7);
  b.wire(x1, 'Y', x2, 'A'); b.wire(x1, 'Y', a1, 'A'); b.wire(a1, 'Y', o, 'A'); b.wire(a2, 'Y', o, 'B');
  return { a: [[x1, 'A'], [a2, 'A']], b: [[x1, 'B'], [a2, 'B']], cin: [[x2, 'B'], [a1, 'B']], s: [x2, 'Y'], cout: [o, 'Y'] } as { a: [string, string][]; b: [string, string][]; cin: [string, string][]; s: [string, string]; cout: [string, string] };
}

export function rippleAdder(bits: number, sub = false): Circuit {
  const b = new Builder(); const inA = b.add('hex-in', -34, 2, { width: bits, value: 5 }, 'A'), inB = b.add('hex-in', -34, 14, { width: bits, value: 3 }, 'B'), sa = b.add('split', -24, 2, { width: bits }), sb = b.add('split', -24, 14, { width: bits });
  b.wire(inA, 'D', sa, 'BUS'); b.wire(inB, 'D', sb, 'BUS'); const m = b.add('merge', 50, 8, { width: bits }), out = b.add('hexdisp', 58, 6, { width: bits }, 'Suma'); b.wire(m, 'OUT', out, 'D');
  if (sub) { const k = b.add('switch', -34, 26, {}, 'Restar'); b.tag(k, 'Y', 'RESTA'); }
  for (let i = 0; i < bits; i++) {
    const y = i * 18, f = fullAdder(b, 4, y); b.tag(sa, '' + i, 'A' + i);
    f.a.forEach(([c, t]) => b.tag(c, t, 'A' + i));
    if (sub) { const inv = b.add('xor', -12, y + 3); b.tag(inv, 'A', 'B' + i); b.tag(inv, 'B', 'RESTA'); f.b.forEach(([c, t]) => b.wire(inv, 'Y', c, t)); } else f.b.forEach(([c, t]) => b.tag(c, t, 'B' + i));
    b.tag(sb, '' + i, 'B' + i); b.tag(f.s[0], f.s[1], 'S' + i); b.tag(m, '' + i, 'S' + i); f.cin.forEach(([c, t]) => b.tag(c, t, i ? 'C' + i : sub ? 'RESTA' : 'C0')); b.tag(f.cout[0], f.cout[1], 'C' + (i + 1));
  }
  if (!sub) { const z = b.add('const', -34, 26, { value: 0 }); b.tag(z, 'Q', 'C0'); }
  const l = b.add('led', 60, 16, {}, 'Acarreo'); b.tag(l, 'A', 'C' + bits); return b.c;
}

function gateAlu(bits: number): Circuit {
  const b = new Builder(), A = b.add('hex-in', -30, 0, { width: bits, value: 6 }, 'A'), B = b.add('hex-in', -30, 6, { width: bits, value: 3 }, 'B'), op = b.add('hex-in', -30, 12, { width: 2, value: 0 }, 'Operación'), sub = b.add('switch', -30, 18, {}, 'Restar');
  b.tag(A, 'D', 'A'); b.tag(B, 'D', 'B'); b.tag(op, 'D', 'OP'); b.tag(sub, 'Y', 'RESTA');
  const inv = b.add('xor', 0, 2, { width: bits }), rep = b.add('merge', -10, 6, { width: bits }), add = b.add('adder', 14, 0, { width: bits }), and = b.add('and', 14, 12, { width: bits }), or = b.add('or', 14, 18, { width: bits }), xor = b.add('xor', 14, 24, { width: bits }), mux = b.add('mux', 34, 8, { sel: 2, width: bits }), out = b.add('hexdisp', 50, 12, { width: bits }, 'Resultado'), zero = b.add('nor', 50, 22, { inputs: bits }), sp = b.add('split', 44, 22, { width: bits }), lz = b.add('led', 60, 25, {}, 'Cero'), lc = b.add('led', 30, 2, {}, 'Acarreo');
  for (let i = 0; i < bits; i++) b.tag(rep, '' + i, 'RESTA'); b.tag(inv, 'A', 'B'); b.wire(rep, 'OUT', inv, 'B'); b.tag(add, 'A', 'A'); b.wire(inv, 'Y', add, 'B'); b.tag(add, 'Cin', 'RESTA');
  for (const g of [and, or, xor]) { b.tag(g, 'A', 'A'); b.tag(g, 'B', 'B'); } b.wire(add, 'S', mux, 'D0'); b.wire(and, 'Y', mux, 'D1'); b.wire(or, 'Y', mux, 'D2'); b.wire(xor, 'Y', mux, 'D3'); b.tag(mux, 'SEL', 'OP');
  b.wire(mux, 'Y', out, 'D'); b.wire(mux, 'Y', sp, 'BUS'); for (let i = 0; i < bits; i++) b.wire(sp, '' + i, zero, 'ABCDEFGH'[i]); b.wire(zero, 'Y', lz, 'A'); b.wire(add, 'Cout', lc, 'A'); return b.c;
}

function dffRegister(bits: number): Circuit {
  const b = new Builder(), d = b.add('bin-in', -24, 0, { width: bits, value: 0b1010 }, 'Dato'), ld = b.add('switch', -24, 8, {}, 'Cargar'), ck = b.add('button', -24, 14, {}, 'Reloj'), sp = b.add('split', -12, 0, { width: bits }), m = b.add('merge', 42, 4, { width: bits }), o = b.add('bindisp', 50, 6, { width: bits });
  b.wire(d, 'D', sp, 'BUS'); b.tag(ld, 'Y', 'LD'); b.tag(ck, 'Y', 'CLK'); b.wire(m, 'OUT', o, 'D');
  for (let i = 0; i < bits; i++) { const y = i * 14, mx = b.add('mux', 6, y), f = b.add('dff', 22, y); b.tag(mx, 'D0', 'Q' + i); b.tag(mx, 'D1', 'D' + i); b.tag(sp, '' + i, 'D' + i); b.tag(mx, 'SEL', 'LD'); b.wire(mx, 'Y', f, 'D'); b.tag(f, 'CLK', 'CLK'); b.tag(f, 'Q', 'Q' + i); b.tag(m, '' + i, 'Q' + i); }
  return b.c;
}
function tffCounter(bits: number): Circuit {
  const b = new Builder(), ck = b.add('clock', -14, 4, { hz: 4 }), m = b.add('merge', bits * 18 + 8, 0, { width: bits }), o = b.add('hexdisp', bits * 18 + 16, 0, { width: bits, radix: 10 }); b.tag(ck, 'CLK', 'CLK'); b.wire(m, 'OUT', o, 'D'); const one = b.add('const', -14, 0); b.tag(one, 'Q', 'EN0');
  for (let i = 0; i < bits; i++) { const f = b.add('tff', i * 18 + 4, 0); b.tag(f, 'T', 'EN' + i); b.tag(f, 'CLK', 'CLK'); b.tag(f, 'Q', 'Q' + i); b.tag(m, '' + i, 'Q' + i); if (i < bits - 1) { const g = b.add('and', i * 18 + 4, 14); b.tag(g, 'A', 'EN' + i); b.tag(g, 'B', 'Q' + i); b.tag(g, 'Y', 'EN' + (i + 1)); } }
  return b.c;
}
function memoryBank(): Circuit {
  const b = new Builder(), a = b.add('hex-in', -20, 0, { width: 5, value: 0 }, 'Dirección'), d = b.add('hex-in', -20, 6, { value: 0x42 }, 'Dato'), we = b.add('switch', -20, 12, {}, 'Escribir'), ck = b.add('button', -20, 18, {}, 'Reloj'), lo = b.add('split', -8, 0, { width: 5, chunk: 4 }), dec = b.add('decoder', 4, 26, { sel: 1 }), o = b.add('hexdisp', 50, 8), mux = b.add('mux', 36, 6, { width: 8 });
  b.wire(a, 'D', lo, 'BUS'); b.tag(lo, '3:0', 'DIR'); b.tag(lo, '4', 'BANCO'); b.tag(d, 'D', 'DATO'); b.tag(we, 'Y', 'WE'); b.tag(ck, 'Y', 'CLK'); b.tag(dec, 'A', 'BANCO'); b.tag(dec, 'EN', 'WE'); b.tag(dec, 'Y0', 'WE0'); b.tag(dec, 'Y1', 'WE1');
  [0, 1].forEach(i => { const r = b.add('ram', 18, i * 13); b.tag(r, 'A', 'DIR'); b.tag(r, 'DI', 'DATO'); b.tag(r, 'WE', 'WE' + i); b.tag(r, 'CLK', 'CLK'); b.wire(r, 'DO', mux, 'D' + i); }); b.tag(mux, 'SEL', 'BANCO'); b.wire(mux, 'Y', o, 'D'); return b.c;
}
function busDemo(): Circuit {
  const b = new Builder(), ck = b.add('button', -20, 20, {}, 'Reloj'); b.tag(ck, 'Y', 'CLK'); let prev = ''; const src = b.add('hex-in', -20, 0, { value: 0x5a }, 'Entrada'), t = b.add('tribuf', -10, 0), oe = b.add('switch', -20, 8, {}, 'Entrada al bus'); b.wire(src, 'D', t, 'A'); b.wire(oe, 'Y', t, 'OE'); prev = t;
  for (let i = 0; i < 3; i++) { const j = b.dot(4, i * 16 + 2, 8), r = b.add('gpr', 10, i * 16, {}, 'R' + i), ld = b.add('switch', 30, i * 16 + 6, {}, 'Cargar R' + i), o = b.add('switch', 40, i * 16 + 6, {}, 'Volcar R' + i), h = b.add('hexdisp', 26, i * 16); b.wire(prev, i ? 'J' : 'Y', j, 'J'); b.wire(j, 'J', r, 'BUS'); b.wire(r, 'Q', h, 'D'); b.tag(ld, 'Y', 'LD' + i); b.tag(o, 'Y', 'OE' + i); b.tag(r, 'LD', 'LD' + i); b.tag(r, 'OE', 'OE' + i); b.tag(r, 'CLK', 'CLK'); prev = j; }
  return b.c;
}

/** Computadora completa de 8 bits. Todo lo que hace pasa por el bus y las líneas que se ven en la mesa. */
export function foundry8(data: number[] = [], hz = 20, isa: Isa = FOUNDRY8): Circuit {
  const b = new Builder(), W = 8; const J1 = (y: number) => b.dot(8, y, W), J2 = (y: number) => b.dot(50, y, W);
  const top1 = J1(0), top2 = J2(0), pcJ = J1(4), marJ = J1(22), irJ = J1(44), pcO = J2(8), aJ = J2(12), bJ = J2(20), ramJ = J2(28), ioJ = J2(36);
  for (const [p, q] of [[top1, top2], [top1, pcJ], [pcJ, marJ], [marJ, irJ], [top2, pcO], [pcO, aJ], [aJ, bJ], [bJ, ramJ], [ramJ, ioJ]]) b.wire(p, 'J', q, 'J');
  const pc = b.add('counter', 14, 2, { width: W }, 'PC'), pcb = b.add('tribuf', 30, 6), mar = b.add('reg', 14, 20, {}, 'MAR'), ram = b.add('ram-bus', 32, 23, { data }, 'RAM'), ir = b.add('reg', 14, 42, {}, 'IR'), cu = b.add('control', 28, 43, { isa }, 'Control');
  b.wire(pcJ, 'J', pc, 'D'); b.wire(pc, 'Q', pcb, 'A'); b.wire(pcb, 'Y', pcO, 'J'); b.wire(marJ, 'J', mar, 'D'); b.wire(mar, 'Q', ram, 'A'); b.wire(ram, 'DATA', ramJ, 'J'); b.wire(irJ, 'J', ir, 'D'); b.wire(ir, 'Q', cu, 'IR');
  const A = b.add('gpr', 58, 10, {}, 'A'), B = b.add('gpr', 58, 26, {}, 'B'), alu = b.add('alu', 82, 14, {}, 'ALU'), eo = b.add('tribuf', 116, 14), io = b.add('io-port', 58, 42, {}, 'E/S'), ioJ2 = J2(44), bJ2 = b.dot(54, 28, W);
  b.wire(ioJ, 'J', ioJ2, 'J'); b.wire(aJ, 'J', A, 'BUS'); b.wire(ramJ, 'J', bJ2, 'J'); b.wire(bJ2, 'J', B, 'BUS'); b.wire(A, 'Q', alu, 'A'); b.wire(B, 'Q', alu, 'B'); b.wire(alu, 'Y', eo, 'A'); b.wire(eo, 'Y', top2, 'J', [[124, 16], [124, 0]]); b.wire(ioJ2, 'J', io, 'BUS');
  const fm = b.add('merge', 98, 20, { width: 3 }), fr = b.add('reg', 104, 21, { width: 3 }, 'Indicadores'), fs = b.add('split', 116, 23, { width: 3 }); b.wire(alu, 'Z', fm, '0'); b.wire(alu, 'C', fm, '1'); b.wire(alu, 'N', fm, '2'); b.wire(fm, 'OUT', fr, 'D'); b.wire(fr, 'Q', fs, 'BUS'); ['FZ', 'FC', 'FN'].forEach((n, i) => { b.tag(fs, '' + i, n); b.tag(cu, 'ZCN'[i], n); });
  const ck = b.add('clock', 4, 58, { hz }, 'Reloj'), rs = b.add('button', 4, 64, {}, 'Reinicio'); b.tag(ck, 'CLK', 'CLK'); b.tag(rs, 'Y', 'RST'); b.tag(cu, 'ALU', 'OPER'); b.tag(alu, 'OP', 'OPER');
  for (const [c, t, n] of [[pc, 'LD', 'J'], [pc, 'EN', 'CE'], [pcb, 'OE', 'CO'], [mar, 'EN', 'MI'], [ram, 'WE', 'RI'], [ram, 'OE', 'RO'], [ir, 'EN', 'II'], [A, 'LD', 'AI'], [A, 'OE', 'AO'], [B, 'LD', 'BI'], [B, 'OE', 'BO'], [eo, 'OE', 'EO'], [fr, 'EN', 'FI'], [io, 'WR', 'OI'], [io, 'RD', 'IE']]) b.tag(c, t, n);
  for (const c of [pc, mar, ram, ir, cu, A, B, fr, io]) { b.tag(c, 'CLK', 'CLK'); if (c !== ram) b.tag(c, 'RST', 'RST'); }
  for (const s of isa.signals) b.tag(cu, s, s);
  const dsp = b.add('hexdisp', 80, 45, { radix: 10, color: 'green' }, 'Salida'), tty = b.add('tty', 80, 54, { mode: 'num' }, 'Terminal'), inp = b.add('hex-in', 4, 70, {}, 'Entrada'), hl = b.add('led', 100, 46, {}, 'Detenida'); b.wire(io, 'OUT', dsp, 'D'); b.tag(io, 'IN', 'ENTRADA'); b.tag(inp, 'D', 'ENTRADA'); b.tag(ioJ2, 'J', 'BUS', 3); b.tag(tty, 'D', 'BUS'); b.tag(tty, 'EN', 'OI'); b.tag(tty, 'CLK', 'CLK'); b.tag(hl, 'A', 'HLT');
  const lb = b.add('bindisp', 78, 4, { color: 'yellow' }, 'Bus'); b.tag(lb, 'D', 'BUS'); return b.c;
}

export const BLUEPRINTS: Blueprint[] = [
  { id: 'full', name: 'Sumador completo', group: 'Aritmética', desc: 'Dos XOR, dos AND y una OR', build: () => rippleAdder(1) },
  { id: 'add4', name: 'Sumador de 4 bits', group: 'Aritmética', desc: 'Cuatro sumadores completos encadenados, sólo con compuertas', build: () => rippleAdder(4) },
  { id: 'addsub4', name: 'Sumador-restador de 4 bits', group: 'Aritmética', desc: 'Resta invirtiendo B y sumando 1', build: () => rippleAdder(4, true) },
  { id: 'alu4', name: 'ALU de 4 bits', group: 'Aritmética', desc: 'Suma, resta, AND, OR y XOR elegidas con un multiplexor', build: () => gateAlu(4) },
  { id: 'reg4', name: 'Registro de 4 bits', group: 'Almacenamiento', desc: 'Flip-flops D con multiplexores de carga', build: () => dffRegister(4) },
  { id: 'cnt4', name: 'Contador de 4 bits', group: 'Almacenamiento', desc: 'Flip-flops T con acarreo síncrono', build: () => tffCounter(4) },
  { id: 'bank', name: 'Banco de memoria', group: 'Almacenamiento', desc: 'Dos RAM de 16 bytes seleccionadas con un decodificador', build: memoryBank },
  { id: 'bus', name: 'Bus con tres registros', group: 'Sistema', desc: 'Registros que comparten un bus triestado', build: busDemo },
  { id: 'control', name: 'Unidad de control', group: 'Control', desc: 'Secuenciador con una etiqueta en cada línea de control', build: () => { const b = new Builder(), c = b.add('control', 10, 0, {}, 'Control'); for (const s of FOUNDRY8.signals) b.tag(c, s, s); for (const [t, n] of [['CLK', 'CLK'], ['RST', 'RST'], ['Z', 'FZ'], ['C', 'FC'], ['N', 'FN'], ['ALU', 'OPER']]) b.tag(c, t, n); return b.c; } },
  { id: 'cpu8', name: 'Computadora Foundry-8', group: 'Sistema', desc: 'PC, MAR, RAM, IR, A, B, ALU, indicadores, control y terminal, unidos por un bus de 8 bits', build: () => foundry8(assemble(SAMPLE_PROGRAMS[0].src, FOUNDRY8).bytes) },
];
