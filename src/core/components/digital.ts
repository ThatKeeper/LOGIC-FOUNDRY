import type { ComponentDef, PinDef, PropDef, Props, Shape } from './types';
import { chip, DIGITAL_THERMAL, pDelay, pWidth } from './types';
import { maskOf } from '../logic/value';
import type { EvalCtx } from '../logic/engine';
import { pColor } from './electrical';
import { FOUNDRY8 } from '../cpu/isa';

const T = { thermal: DIGITAL_THERMAL, chip: true, failures: 'Se deteriora con sobretensión, polaridad invertida o salidas en cortocircuito. Primero falla un bit, después deja de responder.' };
const int = (key: string, label: string, def: number, min: number, max: number, unit = ''): PropDef => ({ key, label, type: 'number', def, min, max, int: true, unit });
const pin = (name: string, dir: PinDef['dir'], x: number, y: number, side: PinDef['side'], width = 1): PinDef => ({ name, dir, x, y, side, width });

/* ---------- Compuertas ---------- */
type Red = 'and' | 'or' | 'xor';
const reduce = (op: Red, inv: boolean) => (c: EvalCtx) => {
  const n = c.p.inputs, m = maskOf(c.w(n));
  let one: number, zero: number;
  if (op === 'xor') {
    one = 0; let x = 0;
    for (let i = 0; i < n; i++) { one ^= c.a(i); x |= c.b(i); }
    zero = ~one & ~x; one &= ~x;
  } else {
    const isAnd = op === 'and';
    one = isAnd ? m : 0; zero = isAnd ? 0 : m;
    for (let i = 0; i < n; i++) {
      const a = c.a(i), b = c.b(i), k1 = a & ~b, k0 = ~a & ~b;
      if (isAnd) { one &= k1; zero |= k0; } else { one |= k1; zero &= k0; }
    }
  }
  if (inv) [one, zero] = [zero, one];
  const x = m & ~(one | zero);
  c.out(n, (one & m) | x, x);
};
const gate = (kind: string, name: string, op: Red, inv: boolean, desc: string, help: string): ComponentDef => ({
  kind, name, category: 'gates', desc, help, ...T,
  props: [int('inputs', 'Entradas', 2, 2, 8), pWidth(), pDelay(op === 'xor' ? 14 : 10)],
  shape: p => { const n = p.inputs, h = Math.max(4, n * 2); return { w: 7, h, pins: [...Array.from({ length: n }, (_, i) => pin('ABCDEFGH'[i], 'in', 0, (h - n * 2) / 2 + i * 2 + 1, 'L', p.width)), pin('Y', 'out', 7, h / 2, 'R', p.width)] }; },
  logic: { delay: 10, evaluate: reduce(op, inv) },
});
const unary = (kind: string, name: string, inv: boolean, desc: string): ComponentDef => ({
  kind, name, category: 'gates', desc, ...T, props: [pWidth(), pDelay(6)],
  shape: p => ({ w: 5, h: 4, pins: [pin('A', 'in', 0, 2, 'L', p.width), pin('Y', 'out', 5, 2, 'R', p.width)] }),
  logic: { delay: 6, evaluate: c => { const a = c.a(0), b = c.b(0); c.out(1, inv ? ~a | b : a | b, b); } },
});
const GATES: ComponentDef[] = [
  gate('and', 'AND', 'and', false, 'La salida vale 1 sólo si todas las entradas valen 1.', 'Y = A · B. Una sola entrada a 0 basta para forzar la salida a 0, aunque las demás sean desconocidas.'),
  gate('or', 'OR', 'or', false, 'La salida vale 1 si alguna entrada vale 1.', 'Y = A + B.'),
  unary('not', 'NOT', true, 'Invierte la entrada.'),
  gate('nand', 'NAND', 'and', true, 'AND con la salida invertida. Con ella sola se construye cualquier circuito digital.', 'Es una compuerta universal: NOT = NAND(A,A); AND = NOT(NAND).'),
  gate('nor', 'NOR', 'or', true, 'OR con la salida invertida. También es universal.', 'Dos NOR realimentadas forman un latch SR.'),
  gate('xor', 'XOR', 'xor', false, 'La salida vale 1 si el número de entradas a 1 es impar.', 'Es el bit de suma de un sumador.'),
  gate('xnor', 'XNOR', 'xor', true, 'XOR con la salida invertida: detecta igualdad entre dos bits.', ''),
  unary('buffer', 'Buffer', false, 'Repite la entrada. Refuerza una señal y añade retardo.'),
  {
    kind: 'tribuf', name: 'Buffer triestado', category: 'gates', desc: 'Con OE a 1 copia la entrada; con OE a 0 desconecta su salida (alta impedancia).', help: 'Permite que varios dispositivos compartan un bus: sólo uno debe tener OE activo a la vez.', ...T,
    props: [pWidth(8), pDelay(8)], shape: p => ({ w: 5, h: 4, pins: [pin('A', 'in', 0, 2, 'L', p.width), pin('OE', 'in', 2, 4, 'B'), pin('Y', 'out', 5, 2, 'R', p.width)] }),
    logic: { delay: 8, evaluate: c => { const o = c.bit(1); if (o === 1) c.out(2, c.a(0) | c.b(0), c.b(0)); else if (o === 0) c.z(2); else c.x(2); } },
  },
];

/* ---------- Entradas ---------- */
const INPUTS: ComponentDef[] = [
  { kind: 'switch', name: 'Interruptor', category: 'inputs', desc: 'Palanca que mantiene un 0 o un 1. Haz clic para cambiarla.', ...T, interactive: true, props: [{ key: 'on', label: 'Encendido', type: 'bool', def: false }], shape: () => ({ w: 4, h: 4, pins: [pin('Y', 'out', 4, 2, 'R')] }), logic: { delay: 1, evaluate: c => c.out(0, c.p.on ? 1 : 0) } },
  { kind: 'button', name: 'Pulsador', category: 'inputs', desc: 'Entrega 1 mientras se mantiene pulsado.', ...T, interactive: true, props: [{ key: 'inv', label: 'Normalmente a 1', type: 'bool', def: false }], shape: () => ({ w: 4, h: 4, pins: [pin('Y', 'out', 4, 2, 'R')] }), logic: { delay: 1, evaluate: c => c.out(0, !!c.p.pressed !== !!c.p.inv ? 1 : 0) } },
  { kind: 'slide', name: 'Interruptores deslizantes', category: 'inputs', desc: 'Regleta DIP con varios interruptores y una salida por cada uno.', ...T, interactive: true, props: [int('ways', 'Interruptores', 4, 1, 8), int('value', 'Valor', 0, 0, 255)], shape: p => ({ w: 5, h: p.ways * 2, pins: Array.from({ length: p.ways }, (_, i) => pin('D' + i, 'out', 5, i * 2 + 1, 'R')) }), logic: { delay: 1, evaluate: c => { for (let i = 0; i < c.p.ways; i++) c.out(i, (c.p.value >> i) & 1); } } },
  {
    kind: 'clock', name: 'Generador de reloj', category: 'inputs', desc: 'Onda cuadrada periódica. Clic para detenerla o reanudarla.', help: 'El reloj marca el ritmo de los circuitos secuenciales: los flip-flops sólo cambian en sus flancos.', ...T, interactive: true,
    props: [{ key: 'hz', label: 'Frecuencia', type: 'number', def: 1, min: 0.01, max: 1e7, unit: 'Hz' }, { key: 'duty', label: 'Ciclo útil', type: 'number', def: 50, min: 1, max: 99, unit: '%' }, { key: 'run', label: 'En marcha', type: 'bool', def: true }],
    shape: () => ({ w: 5, h: 4, pins: [pin('CLK', 'out', 5, 2, 'R')] }),
    logic: { delay: 1, init: () => ({ v: 0, gen: 0, armed: false }), evaluate: c => {
      const s = c.s, per = 1e9 / c.p.hz, hi = per * c.p.duty / 100;
      if (c.wakeTag < 0) { c.out(0, s.v); if (!s.armed && c.p.run) { s.armed = true; s.gen++; c.wake(s.v ? hi : per - hi, s.gen); } return; }
      if (c.wakeTag !== s.gen || !c.p.run) return;
      s.v ^= 1; c.out(0, s.v); c.wake(s.v ? hi : per - hi, s.gen);
    } },
  },
  { kind: 'bin-in', name: 'Entrada binaria', category: 'inputs', desc: 'Pone un valor en un bus. Haz clic en cada bit para cambiarlo.', ...T, interactive: true, props: [pWidth(8, 16), int('value', 'Valor', 0, 0, 65535)], shape: p => ({ w: Math.max(4, p.width + 2), h: 4, pins: [pin('D', 'out', Math.max(4, p.width + 2), 2, 'R', p.width)] }), logic: { delay: 1, evaluate: c => c.out(0, c.p.value) } },
  { kind: 'hex-in', name: 'Entrada hexadecimal', category: 'inputs', desc: 'Ruedas de 0 a F hacia un bus. Clic para subir un dígito, Mayús+clic para bajarlo.', ...T, interactive: true, props: [pWidth(8, 32), int('value', 'Valor', 0, 0, 4294967295)], shape: p => { const w = Math.max(4, Math.ceil(p.width / 4) * 2 + 2); return { w, h: 4, pins: [pin('D', 'out', w, 2, 'R', p.width)] }; }, logic: { delay: 1, evaluate: c => c.out(0, c.p.value | 0) } },
  { kind: 'keypad', name: 'Teclado matricial', category: 'inputs', desc: 'Teclado 4×4. KEY entrega el código de la tecla y PRESS vale 1 mientras está pulsada.', ...T, interactive: true, props: [], shape: () => ({ w: 9, h: 9, pins: [pin('KEY', 'out', 9, 3, 'R', 4), pin('PRESS', 'out', 9, 6, 'R')] }), logic: { delay: 1, init: () => ({ last: 0 }), evaluate: c => { const k = c.p.key ?? -1; if (k >= 0) c.s.last = k; c.out(0, c.s.last); c.out(1, k >= 0 ? 1 : 0, 0, k >= 0 ? 1000 : 0); } } },
  { kind: 'const', name: 'Constante', category: 'inputs', desc: 'Valor fijo.', ...T, props: [pWidth(1, 32), int('value', 'Valor', 1, 0, 4294967295)], shape: p => { const w = Math.max(3, Math.ceil(p.width / 4) + 2); return { w, h: 2, pins: [pin('Q', 'out', w, 1, 'R', p.width)] }; }, logic: { delay: 1, evaluate: c => c.out(0, c.p.value | 0) } },
];

/* ---------- Salidas ---------- */
const sample = (n: number) => (c: EvalCtx) => { for (let i = 0; i < n; i++) { c.s['a' + i] = c.a(i); c.s['b' + i] = c.b(i); } };
export const SEG_FONT = [0x3f, 0x06, 0x5b, 0x4f, 0x66, 0x6d, 0x7d, 0x07, 0x7f, 0x6f, 0x77, 0x7c, 0x39, 0x5e, 0x79, 0x71];
const OUTPUTS: ComponentDef[] = [
  { kind: 'led', name: 'LED indicador', category: 'outputs', desc: 'Piloto con resistencia incorporada: se conecta directamente a una señal lógica.', ...T, props: [pColor], shape: () => ({ w: 3, h: 2, pins: [pin('A', 'in', 0, 1, 'L')] }), logic: { delay: 1, evaluate: sample(1) } },
  { kind: 'seg7', name: 'Display de 7 segmentos', category: 'outputs', desc: 'Una entrada por segmento (a–g) y el punto decimal.', ...T, props: [pColor], shape: () => ({ w: 8, h: 10, pins: ['a', 'b', 'c', 'd'].map((n, i) => pin(n, 'in', 0, i * 2 + 2, 'L')).concat(['e', 'f', 'g', 'dp'].map((n, i) => pin(n, 'in', 8, i * 2 + 2, 'R'))) }), logic: { delay: 1, evaluate: sample(8) } },
  { kind: 'hexdisp', name: 'Display hexadecimal', category: 'outputs', desc: 'Muestra el valor de un bus en hexadecimal o decimal.', ...T, props: [pWidth(8, 32), { key: 'radix', label: 'Base', type: 'select', def: 16, options: [{ v: 16, l: 'Hexadecimal' }, { v: 10, l: 'Decimal' }, { v: -10, l: 'Decimal con signo' }] }, pColor], shape: p => ({ w: dispDigits(p) * 3 + 2, h: 5, pins: [pin('D', 'in', 0, 2, 'L', p.width)] }), logic: { delay: 1, evaluate: sample(1) } },
  { kind: 'bindisp', name: 'Pantalla binaria', category: 'outputs', desc: 'Una luz por cada bit del bus, con el más significativo a la izquierda.', ...T, props: [pWidth(8, 16), pColor], shape: p => ({ w: Math.max(4, p.width + 2), h: 3, pins: [pin('D', 'in', 0, 1, 'L', p.width)] }), logic: { delay: 1, evaluate: sample(1) } },
  { kind: 'matrix', name: 'Matriz LED 8×8', category: 'outputs', desc: 'Enciende los puntos donde coinciden una fila (ROW) y una columna (COL) a 1. Conserva la imagen 40 ms para poder multiplexarla.', ...T, props: [pColor], shape: () => ({ w: 11, h: 11, pins: [pin('ROW', 'in', 0, 4, 'L', 8), pin('COL', 'in', 0, 7, 'L', 8)] }), logic: { delay: 1, init: () => ({ cur: Array(8).fill(0), last: Array(64).fill(-1e18) }), evaluate: c => { const r = c.a(0) & ~c.b(0), k = c.a(1) & ~c.b(1), s = c.s; for (let y = 0; y < 8; y++) { const now = (r >> y) & 1 ? k & 255 : 0, was = s.cur[y]; if (was) for (let x = 0; x < 8; x++) if ((was >> x) & 1) s.last[y * 8 + x] = c.time; s.cur[y] = now; } } } },
  { kind: 'buzzer', name: 'Zumbador', category: 'outputs', desc: 'Suena mientras su entrada vale 1.', ...T, props: [{ key: 'tone', label: 'Tono', type: 'number', def: 880, min: 80, max: 4000, unit: 'Hz' }], shape: () => ({ w: 4, h: 4, pins: [pin('A', 'in', 0, 2, 'L')] }), logic: { delay: 1, evaluate: sample(1) } },
  { kind: 'beacon', name: 'Indicador visual', category: 'outputs', desc: 'Semáforo de estado: 0 verde, 1 ámbar, 2 rojo, 3 todos.', ...T, props: [], shape: () => ({ w: 4, h: 7, pins: [pin('S', 'in', 0, 3, 'L', 2)] }), logic: { delay: 1, evaluate: sample(1) } },
  { kind: 'vmotor', name: 'Motor virtual', category: 'outputs', desc: 'Motor con controlador integrado: EN lo activa y DIR invierte el giro.', ...T, props: [{ key: 'rpm', label: 'Velocidad', type: 'number', def: 60, min: 1, max: 600, unit: 'rpm' }], shape: () => ({ w: 6, h: 6, pins: [pin('EN', 'in', 0, 2, 'L'), pin('DIR', 'in', 0, 4, 'L')] }), logic: { delay: 1, evaluate: sample(2) } },
  { kind: 'tty', name: 'Terminal CRT', category: 'outputs', desc: 'Pantalla de texto. En cada flanco de subida de CLK con EN a 1 imprime el carácter ASCII de D. El código 10 salta de línea y el 12 limpia la pantalla.', ...T, props: [{ key: 'mode', label: 'Mostrar como', type: 'select', def: 'ascii', options: [{ v: 'ascii', l: 'Caracteres ASCII' }, { v: 'num', l: 'Números decimales' }] }], shape: () => ({ w: 16, h: 12, pins: [pin('D', 'in', 0, 4, 'L', 8), { ...pin('EN', 'in', 0, 6, 'L'), pull: 1 }, pin('CLK', 'in', 0, 8, 'L')] }), logic: { delay: 1, init: () => ({ lines: [''] as string[], count: 0 }), evaluate: c => {
    if (!c.edge(2) || c.bit(1) !== 1) return; const v = c.num(0), L: string[] = c.s.lines; if (v < 0) return; c.s.count++;
    const put = (ch: string) => { if (L[L.length - 1].length >= 17) L.push(''); L[L.length - 1] += ch; };
    if (c.p.mode === 'num') { for (const ch of String(v & 255) + ' ') put(ch); } else if (v === 12) { L.length = 0; L.push(''); } else if (v === 10) L.push(''); else if (v >= 32 && v < 127) put(String.fromCharCode(v));
    while (L.length > 9) L.shift();
  } } },
];
export function dispDigits(p: Props) { return p.radix === 16 ? Math.ceil(p.width / 4) : Math.ceil(p.width * 0.30103) + (p.radix < 0 ? 1 : 0); }

/* ---------- Aritmética y selección ---------- */
const comb = (f: (c: EvalCtx) => void, delay = 20) => ({ delay, evaluate: f });
const ARITH: ComponentDef[] = [
  { kind: 'half', name: 'Half Adder', category: 'arithmetic', desc: 'Suma dos bits. S es la suma y C el acarreo.', ...T, props: [pDelay(16)], shape: () => chip([['A', 'in'], ['B', 'in']], [['S', 'out'], ['C', 'out']]), logic: comb(c => { const a = c.bit(0), b = c.bit(1); if (a < 0 || b < 0) { c.x(2); c.x(3); } else { c.out(2, a ^ b); c.out(3, a & b); } }) },
  { kind: 'full', name: 'Full Adder', category: 'arithmetic', desc: 'Suma dos bits y un acarreo de entrada.', help: 'Encadenando el Cout de cada uno con el Cin del siguiente se obtiene un sumador de varios bits.', ...T, props: [pDelay(22)], shape: () => chip([['A', 'in'], ['B', 'in'], ['Cin', 'in', 1, 0]], [['S', 'out'], ['Cout', 'out']]), logic: comb(c => { const a = c.bit(0), b = c.bit(1), k = c.bit(2); if (a < 0 || b < 0 || k < 0) { c.x(3); c.x(4); } else { const s = a + b + k; c.out(3, s & 1); c.out(4, s >> 1); } }) },
  { kind: 'adder', name: 'Sumador de n bits', category: 'arithmetic', desc: 'Suma dos buses con acarreo.', ...T, props: [pWidth(4, 31), pDelay(40)], shape: p => chip([['A', 'in', p.width], ['B', 'in', p.width], ['Cin', 'in', 1, 0]], [['S', 'out', p.width], ['Cout', 'out']], 7), logic: comb(c => { const a = c.num(0), b = c.num(1), k = c.bit(2); if (a < 0 || b < 0 || k < 0) { c.x(3); c.x(4); return; } const s = a + b + k; c.out(3, s); c.out(4, s >= 2 ** c.w(3) ? 1 : 0); }) },
  { kind: 'sub', name: 'Restador de n bits', category: 'arithmetic', desc: 'Calcula A − B − Bin. Bout indica que hizo falta un préstamo.', ...T, props: [pWidth(4, 31), pDelay(40)], shape: p => chip([['A', 'in', p.width], ['B', 'in', p.width], ['Bin', 'in', 1, 0]], [['D', 'out', p.width], ['Bout', 'out']], 7), logic: comb(c => { const a = c.num(0), b = c.num(1), k = c.bit(2); if (a < 0 || b < 0 || k < 0) { c.x(3); c.x(4); return; } const s = a - b - k; c.out(3, s); c.out(4, s < 0 ? 1 : 0); }) },
  { kind: 'mux', name: 'Multiplexor', category: 'arithmetic', desc: 'Conecta a la salida la entrada que indica SEL.', ...T, props: [int('sel', 'Bits de selección', 1, 1, 3), pWidth(1, 32), pDelay(16)], shape: p => chip([...Array.from({ length: 1 << p.sel }, (_, i) => ['D' + i, 'in', p.width] as any), ['SEL', 'in', p.sel]], [['Y', 'out', p.width]], 7), logic: comb(c => { const n = 1 << c.p.sel, s = c.num(n); if (s < 0) c.x(n + 1); else c.out(n + 1, c.a(s) | c.b(s), c.b(s)); }) },
  { kind: 'demux', name: 'Demultiplexor', category: 'arithmetic', desc: 'Envía la entrada a la salida que indica SEL; las demás quedan a 0.', ...T, props: [int('sel', 'Bits de selección', 1, 1, 3), pWidth(1, 32), pDelay(16)], shape: p => chip([['D', 'in', p.width], ['SEL', 'in', p.sel]], Array.from({ length: 1 << p.sel }, (_, i) => ['Y' + i, 'out', p.width] as any), 7), logic: comb(c => { const s = c.num(1); for (let i = 0; i < 1 << c.p.sel; i++) if (s < 0) c.x(2 + i); else c.out(2 + i, i === s ? c.a(0) | c.b(0) : 0, i === s ? c.b(0) : 0); }) },
  { kind: 'decoder', name: 'Decodificador', category: 'arithmetic', desc: 'Activa la salida cuyo número coincide con la entrada.', ...T, props: [int('sel', 'Bits de entrada', 2, 1, 4), pDelay(16)], shape: p => chip([['A', 'in', p.sel], ['EN', 'in', 1, 1]], Array.from({ length: 1 << p.sel }, (_, i) => ['Y' + i, 'out'] as any), 7), logic: comb(c => { const a = c.num(0), e = c.bit(1); for (let i = 0; i < 1 << c.p.sel; i++) if (e === 0) c.out(2 + i, 0); else if (a < 0 || e < 0) c.x(2 + i); else c.out(2 + i, i === a ? 1 : 0); }) },
  { kind: 'dec7', name: 'Decodificador a 7 segmentos', category: 'arithmetic', desc: 'Convierte un dígito hexadecimal en las señales a–g de un display.', ...T, props: [pDelay(16)], shape: () => chip([['D', 'in', 4]], ['a', 'b', 'c', 'd', 'e', 'f', 'g'].map(n => [n, 'out'] as any), 7), logic: comb(c => { const v = c.num(0); for (let i = 0; i < 7; i++) if (v < 0) c.x(1 + i); else c.out(1 + i, (SEG_FONT[v] >> i) & 1); }) },
  { kind: 'encoder', name: 'Codificador de prioridad', category: 'arithmetic', desc: 'Entrega el número de la entrada activa más alta. V indica que hay alguna activa.', ...T, props: [int('sel', 'Bits de salida', 2, 1, 3), pDelay(16)], shape: p => chip(Array.from({ length: 1 << p.sel }, (_, i) => ['D' + i, 'in'] as any), [['Y', 'out', p.sel], ['V', 'out']], 7), logic: comb(c => { const n = 1 << c.p.sel; for (let i = n - 1; i >= 0; i--) { const b = c.bit(i); if (b < 0) { c.x(n); c.x(n + 1); return; } if (b) { c.out(n, i); c.out(n + 1, 1); return; } } c.out(n, 0); c.out(n + 1, 0); }) },
  { kind: 'comparator', name: 'Comparador', category: 'arithmetic', desc: 'Compara dos números sin signo.', ...T, props: [pWidth(4, 32), pDelay(24)], shape: p => chip([['A', 'in', p.width], ['B', 'in', p.width]], [['A>B', 'out'], ['A=B', 'out'], ['A<B', 'out']], 7), logic: comb(c => { const a = c.num(0), b = c.num(1); if (a < 0 || b < 0) { c.x(2); c.x(3); c.x(4); return; } c.out(2, a > b ? 1 : 0); c.out(3, a === b ? 1 : 0); c.out(4, a < b ? 1 : 0); }) },
];

/* ---------- Secuencial ---------- */
const qn = (c: EvalCtx, q: number) => { const v = c.s.q; if (v < 0) { c.x(q); c.x(q + 1); } else { c.out(q, v); c.out(q + 1, v ^ 1); } };
const pInit: PropDef = { key: 'init', label: 'Estado inicial', type: 'select', def: 0, options: [{ v: 0, l: '0' }, { v: 1, l: '1' }, { v: -1, l: 'Desconocido' }] };
const ff = (kind: string, name: string, desc: string, ins: string[], next: (c: EvalCtx, q: number) => number): ComponentDef => ({
  kind, name, category: 'sequential', desc, ...T, props: [pInit, pDelay(18)],
  shape: () => chip([...ins.map(n => [n, 'in'] as any), ['CLK', 'in'], ['RST', 'in', 1, 0]], [['Q', 'out'], ["Q'", 'out']]),
  logic: { delay: 18, init: p => ({ q: +p.init }), evaluate: c => { const n = ins.length, up = c.edge(n); if (c.bit(n + 1) === 1) c.s.q = 0; else if (up) c.s.q = next(c, c.s.q); qn(c, n + 2); } },
});
export const memProp: PropDef = { key: 'data', label: 'Contenido inicial', type: 'memory', def: [] };
const memInit = (p: Props) => ({ mem: Array.from({ length: 1 << p.abits }, (_, i) => (p.data[i] ?? 0) | 0) });
const SEQ: ComponentDef[] = [
  { kind: 'sr', name: 'SR Latch', category: 'sequential', desc: 'Memoria de un bit: S lo pone a 1 y R a 0. Con ambos a 1 el estado es inválido.', ...T, props: [pInit, pDelay(12)], shape: () => chip([['S', 'in'], ['R', 'in']], [['Q', 'out'], ["Q'", 'out']]), logic: { delay: 12, init: p => ({ q: +p.init }), evaluate: c => { const s = c.bit(0), r = c.bit(1); if (s < 0 || r < 0 || (s && r)) c.s.q = -1; else if (s) c.s.q = 1; else if (r) c.s.q = 0; qn(c, 2); } } },
  { kind: 'dlatch', name: 'D Latch', category: 'sequential', desc: 'Copia D mientras EN vale 1 y lo retiene cuando vuelve a 0.', ...T, props: [pInit, pDelay(12)], shape: () => chip([['D', 'in'], ['EN', 'in']], [['Q', 'out'], ["Q'", 'out']]), logic: { delay: 12, init: p => ({ q: +p.init }), evaluate: c => { const e = c.bit(1); if (e === 1) c.s.q = c.bit(0); else if (e < 0 && c.bit(0) !== c.s.q) c.s.q = -1; qn(c, 2); } } },
  ff('dff', 'D Flip-Flop', 'Captura D en el flanco de subida del reloj.', ['D'], c => c.bit(0)),
  ff('jk', 'JK Flip-Flop', 'J lo activa, K lo borra y los dos juntos lo invierten.', ['J', 'K'], (c, q) => { const j = c.bit(0), k = c.bit(1); return j < 0 || k < 0 ? -1 : j && k ? (q < 0 ? -1 : q ^ 1) : j ? 1 : k ? 0 : q; }),
  ff('tff', 'T Flip-Flop', 'Con T a 1 cambia de estado en cada flanco: divide la frecuencia entre dos.', ['T'], (c, q) => { const t = c.bit(0); return t < 0 || q < 0 ? -1 : q ^ t; }),
  { kind: 'reg', name: 'Registro', category: 'sequential', desc: 'Guarda un valor en el flanco de subida si EN vale 1.', ...T, props: [pWidth(8), pDelay(18)], shape: p => chip([['D', 'in', p.width], ['EN', 'in', 1, 1], ['CLK', 'in'], ['RST', 'in', 1, 0]], [['Q', 'out', p.width]], 7), logic: { delay: 18, init: () => ({ v: 0, bad: 0 }), evaluate: c => { const up = c.edge(2), s = c.s; if (c.bit(3) === 1) { s.v = 0; s.bad = 0; } else if (up && c.bit(1) === 1) { s.v = c.a(0) | c.b(0); s.bad = c.b(0); } c.out(4, s.v, s.bad); } } },
  {
    kind: 'counter', name: 'Contador', category: 'sequential', desc: 'Cuenta flancos de reloj. Puede cargar un valor, contar hacia abajo y reiniciarse.', ...T, props: [pWidth(4, 31), int('mod', 'Módulo (0 = completo)', 0, 0, 2147483647), pDelay(18)],
    shape: p => chip([['D', 'in', p.width, 0], ['LD', 'in', 1, 0], ['EN', 'in', 1, 1], ['UP', 'in', 1, 1], ['CLK', 'in'], ['RST', 'in', 1, 0]], [['Q', 'out', p.width], ['TC', 'out', 1, undefined, 'Fin de cuenta']], 7),
    logic: { delay: 18, init: () => ({ v: 0 }), evaluate: c => {
      const top = (c.p.mod > 0 ? Math.min(c.p.mod, 2 ** c.w(0)) : 2 ** c.w(0)) - 1, s = c.s, up = c.edge(4);
      if (c.bit(5) === 1) s.v = 0;
      else if (up) { const ld = c.bit(1), en = c.bit(2), d = c.bit(3); if (ld === 1) s.v = c.num(0); else if (ld < 0 || en < 0) s.v = -1; else if (en === 1 && s.v >= 0) s.v = d === 0 ? (s.v <= 0 ? top : s.v - 1) : s.v >= top ? 0 : s.v + 1; }
      if (s.v < 0) { c.x(6); c.x(7); } else { c.out(6, s.v); c.out(7, s.v === (c.bit(3) === 0 ? 0 : top) ? 1 : 0); }
    } },
  },
  { kind: 'shift', name: 'Shift Register', category: 'sequential', desc: 'Desplaza sus bits en cada flanco. SI entra por el bit bajo y SO sale por el alto.', ...T, props: [pWidth(8, 31), pDelay(18)], shape: p => chip([['SI', 'in', 1, 0], ['D', 'in', p.width, 0], ['LD', 'in', 1, 0], ['EN', 'in', 1, 1], ['CLK', 'in'], ['RST', 'in', 1, 0]], [['Q', 'out', p.width], ['SO', 'out']], 7), logic: { delay: 18, init: () => ({ v: 0 }), evaluate: c => { const s = c.s, up = c.edge(4), m = maskOf(c.w(1)); if (c.bit(5) === 1) s.v = 0; else if (up) { if (c.bit(2) === 1) s.v = c.num(1); else if (c.bit(3) === 1) s.v = s.v < 0 || c.bit(0) < 0 ? -1 : ((s.v << 1) | c.bit(0)) & m; } if (s.v < 0) { c.x(6); c.x(7); } else { c.out(6, s.v); c.out(7, (s.v >>> (c.w(1) - 1)) & 1); } } } },
  { kind: 'ram', name: 'Memoria RAM', category: 'sequential', desc: 'Lectura asíncrona por DO y escritura de DI en el flanco de subida con WE a 1. Pierde su contenido al reiniciar.', ...T, props: [int('abits', 'Bits de dirección', 4, 1, 12), pWidth(8), memProp, pDelay(30)], shape: p => chip([['A', 'in', p.abits], ['DI', 'in', p.width], ['WE', 'in', 1, 0], ['CLK', 'in']], [['DO', 'out', p.width]], 8), logic: { delay: 30, init: memInit, evaluate: c => { const a = c.num(0), up = c.edge(3); if (up && c.bit(2) === 1 && a >= 0) { c.s.mem[a] = c.a(1); c.s.wr = a; } if (a < 0) c.x(4); else c.out(4, c.s.mem[a]); } } },
  { kind: 'rom', name: 'Memoria ROM', category: 'sequential', desc: 'Memoria de sólo lectura. Su contenido se edita aquí o se carga desde el ensamblador.', ...T, props: [int('abits', 'Bits de dirección', 4, 1, 12), pWidth(8), memProp, pDelay(30)], shape: p => chip([['A', 'in', p.abits], ['OE', 'in', 1, 1]], [['DO', 'out', p.width]], 8), logic: { delay: 30, evaluate: c => { const a = c.num(0), o = c.bit(1); if (o === 0) c.z(2); else if (a < 0 || o < 0) c.x(2); else c.out(2, (c.p.data[a] ?? 0) | 0); } } },
];

/* ---------- Avanzados ---------- */
export const ALU_OPS = ['ADD', 'SUB', 'AND', 'OR', 'XOR', 'SHL', 'SHR', 'NOT', 'PASS B', 'INC', 'DEC', 'ADC', 'SBC', 'PASS A'];
const chunks = (p: Props) => { const r: [number, number][] = []; for (let lo = 0; lo < p.width; lo += p.chunk) r.push([lo, Math.min(p.chunk, p.width - lo)]); return r; };
const cname = ([lo, w]: [number, number]) => (w === 1 ? '' + lo : `${lo + w - 1}:${lo}`);
const pChunk: PropDef = { key: 'chunk', label: 'Bits por ramal', type: 'number', def: 1, min: 1, max: 16, int: true };
const wide = (n: number) => Math.max(1, Math.min(2, n > 8 ? 1 : 2));
const ADV: ComponentDef[] = [
  {
    kind: 'alu', name: 'ALU', category: 'advanced', desc: 'Unidad aritmético-lógica. OP elige la operación; Z, C y N informan del resultado.', help: ALU_OPS.map((o, i) => `${i}=${o}`).join('  '), ...T, props: [pWidth(8, 31), pDelay(60)],
    shape: p => chip([['A', 'in', p.width], ['B', 'in', p.width], ['OP', 'in', 4], ['CIN', 'in', 1, 0]], [['Y', 'out', p.width], ['Z', 'out'], ['C', 'out'], ['N', 'out']], 8),
    logic: comb(c => {
      const a = c.num(0), b = c.num(1), op = c.num(2), k = c.bit(3), w = c.w(0), M = 2 ** w;
      const needB = ![5, 6, 7, 9, 10, 13].includes(op);
      if (op < 0 || op > 13 || (op !== 8 && a < 0) || (needB && b < 0) || k < 0) { for (let i = 4; i < 8; i++) c.x(i); return; }
      let y = 0, cy = 0;
      switch (op) {
        case 0: y = a + b; cy = y >= M ? 1 : 0; break; case 1: y = a - b; cy = a >= b ? 1 : 0; break;
        case 2: y = a & b; break; case 3: y = a | b; break; case 4: y = a ^ b; break;
        case 5: y = a * 2; cy = y >= M ? 1 : 0; break; case 6: y = a >>> 1; cy = a & 1; break; case 7: y = ~a; break;
        case 8: y = b; break; case 9: y = a + 1; cy = y >= M ? 1 : 0; break; case 10: y = a - 1; cy = a >= 1 ? 1 : 0; break;
        case 11: y = a + b + k; cy = y >= M ? 1 : 0; break; case 12: y = a - b - (1 - k); cy = y >= 0 ? 1 : 0; break; case 13: y = a; break;
      }
      const r = (y & maskOf(w)) >>> 0;
      c.out(4, r); c.out(5, r === 0 ? 1 : 0); c.out(6, cy); c.out(7, (r >>> (w - 1)) & 1);
    }, 60),
  },
  {
    kind: 'control', name: 'Unidad de control', category: 'advanced', desc: 'Secuenciador microprogramable. Lee el código de operación y activa, paso a paso, las líneas que conectes a registros, memoria y ALU.',
    help: 'No contiene registros ni memoria: sólo genera señales. El microcódigo se edita en Computer Foundry. Cambia de paso en el flanco de bajada para que las líneas estén estables en el de subida.', ...T,
    props: [{ key: 'isa', label: 'Microcódigo', type: 'microcode', def: FOUNDRY8 }, pDelay(20)],
    shape: p => ctlShape(p.isa.signals, Math.ceil(p.isa.signals.length / 2)),
    logic: { delay: 20, init: () => ({ t: 0, halt: false }), evaluate: c => {
      const isa = c.p.isa, s = c.s, down = c.edge(0, false), rst = c.bit(1) === 1;
      const seq = () => { const op = isa.byCode?.[c.num(2)] ?? isa.ops.find((o: any) => o.code === c.num(2)), f = isa.fetch.length; if (s.t < f) return { sig: isa.fetch[s.t] as string[], len: Infinity }; if (!op) return { sig: [] as string[], len: f + 1 }; const fl = { Z: c.bit(3), C: c.bit(4), N: c.bit(5) } as any; const ok = !op.cond || (op.cond[0] === '!' ? fl[op.cond[1]] === 0 : fl[op.cond] === 1); const st: string[][] = ok ? op.steps : op.else ?? []; return { sig: st[s.t - f] ?? [], len: f + Math.max(1, st.length) }; };
      if (rst) { s.t = 0; s.halt = false; } else if (down && !s.halt) { const { len } = seq(); s.t = s.t + 1 >= len ? 0 : s.t + 1; }
      const { sig } = seq(); let alu = 0;
      for (const x of sig) if (x.startsWith('ALU:')) alu = +x.slice(4);
      if (sig.includes('HLT')) s.halt = true;
      s.sig = sig; c.out(6, s.t); c.out(7, alu);
      isa.signals.forEach((n: string, i: number) => c.out(8 + i, rst ? 0 : sig.includes(n) ? 1 : 0));
    } },
  },
  { kind: 'gpr', name: 'Registro de propósito general', category: 'advanced', desc: 'Registro conectado a un bus compartido: LD lo carga desde el bus, OE lo vuelca. Q muestra siempre su contenido.', ...T, props: [pWidth(8), pDelay(18)], shape: p => chip([['BUS', 'io', p.width], ['LD', 'in', 1, 0], ['OE', 'in', 1, 0], ['CLK', 'in'], ['RST', 'in', 1, 0]], [['Q', 'out', p.width]], 8), logic: { delay: 18, init: () => ({ v: 0, bad: 0 }), evaluate: c => { const s = c.s, up = c.edge(3); if (c.bit(4) === 1) { s.v = 0; s.bad = 0; } else if (up && c.bit(1) === 1) { s.v = c.a(0) | c.b(0); s.bad = c.b(0); } if (c.bit(2) === 1) c.out(0, s.v, s.bad); else c.z(0); c.out(5, s.v, s.bad); } } },
  { kind: 'regfile', name: 'Banco de registros', category: 'advanced', desc: 'Varios registros con dos puertos de lectura y uno de escritura.', ...T, props: [int('sel', 'Bits de selección', 2, 1, 4), pWidth(8), pDelay(24)], shape: p => chip([['D', 'in', p.width], ['WA', 'in', p.sel], ['WE', 'in', 1, 0], ['RA', 'in', p.sel], ['RB', 'in', p.sel], ['CLK', 'in']], [['QA', 'out', p.width], ['QB', 'out', p.width]], 8), logic: { delay: 24, init: p => ({ mem: Array(1 << p.sel).fill(0) }), evaluate: c => { const wa = c.num(1); if (c.edge(5) && c.bit(2) === 1 && wa >= 0) c.s.mem[wa] = c.a(0); for (const [i, o] of [[3, 6], [4, 7]]) { const r = c.num(i); if (r < 0) c.x(o); else c.out(o, c.s.mem[r]); } } } },
  { kind: 'ram-bus', name: 'Memoria direccionable', category: 'advanced', desc: 'RAM para un bus compartido: DATA es bidireccional. OE la vuelca al bus y WE la escribe en el flanco de subida.', ...T, props: [int('abits', 'Bits de dirección', 8, 1, 12), pWidth(8), memProp, pDelay(30)], shape: p => chip([['A', 'in', p.abits], ['WE', 'in', 1, 0], ['OE', 'in', 1, 0], ['CLK', 'in']], [['DATA', 'io', p.width]], 9), logic: { delay: 30, init: memInit, evaluate: c => { const a = c.num(0), we = c.bit(1) === 1; if (c.edge(3) && we && a >= 0) { c.s.mem[a] = c.a(4); c.s.wr = a; } if (c.bit(2) === 1 && !we) { if (a < 0) c.x(4); else c.out(4, c.s.mem[a]); } else c.z(4); } } },
  { kind: 'io-port', name: 'Interfaz de entrada y salida', category: 'advanced', desc: 'Puente entre un bus y el exterior: WR guarda el bus en OUT y RD vuelca IN al bus.', ...T, props: [pWidth(8), pDelay(18)], shape: p => chip([['BUS', 'io', p.width], ['WR', 'in', 1, 0], ['RD', 'in', 1, 0], ['CLK', 'in'], ['RST', 'in', 1, 0]], [['OUT', 'out', p.width], ['IN', 'in', p.width, 0]], 8), logic: { delay: 18, init: () => ({ v: 0 }), evaluate: c => { const s = c.s, up = c.edge(3); if (c.bit(4) === 1) s.v = 0; else if (up && c.bit(1) === 1) s.v = c.a(0); c.out(5, s.v); if (c.bit(2) === 1) c.out(0, c.a(6) | c.b(6), c.b(6)); else c.z(0); } } },
  { kind: 'split', name: 'Separador de bus', category: 'advanced', desc: 'Divide un bus de datos en ramales más estrechos. El bit 0 queda arriba.', ...T, thermal: undefined, props: [pWidth(8), pChunk], shape: p => busShape(p, true), logic: { delay: 1, evaluate: c => chunks(c.p).forEach(([lo], i) => c.out(i + 1, c.a(0) >>> lo, c.b(0) >>> lo)) } },
  { kind: 'merge', name: 'Unificador de bus', category: 'advanced', desc: 'Reúne varios ramales en un único bus de datos. El bit 0 queda arriba.', ...T, thermal: undefined, props: [pWidth(8), pChunk], shape: p => busShape(p, false), logic: { delay: 1, evaluate: c => { let a = 0, b = 0; const ch = chunks(c.p); ch.forEach(([lo], i) => { a |= c.a(i) << lo; b |= c.b(i) << lo; }); c.out(ch.length, a, b); } } },
  { kind: 'label', name: 'Etiqueta de red', category: 'advanced', desc: 'Une sin cable todos los puntos que lleven el mismo nombre.', help: 'Muy útil para llevar el reloj o las líneas de control a muchos componentes sin llenar la mesa de cables.', structural: true, props: [{ key: 'net', label: 'Nombre', type: 'text', def: 'NET' }, pWidth(1)], shape: p => { const w = Math.max(3, Math.ceil((String(p.net).length * 6 + 8) / 8)); return { w, h: 2, pins: [pin('N', 's', 0, 1, 'L', p.width)] }; } },
  { kind: 'junction', name: 'Unión', category: 'advanced', desc: 'Punto de derivación de un cable.', structural: true, hidden: true, props: [pWidth(1)], shape: p => ({ w: 0, h: 0, pins: [pin('J', 's', 0, 0, 'R', p.width)] }) },
  { kind: 'port-in', name: 'Puerto de entrada', category: 'advanced', desc: 'Entrada de un componente personalizado. En la mesa principal funciona como un interruptor.', structural: true, interactive: true, props: [{ key: 'net', label: 'Nombre', type: 'text', def: 'IN' }, pWidth(1), int('value', 'Valor de prueba', 0, 0, 4294967295)], shape: p => ({ w: 5, h: 2, pins: [pin('P', 's', 5, 1, 'R', p.width)] }), logic: { delay: 1, evaluate: c => c.out(0, c.p.value | 0) } },
  { kind: 'port-out', name: 'Puerto de salida', category: 'advanced', desc: 'Salida de un componente personalizado. En la mesa principal muestra el valor recibido.', structural: true, props: [{ key: 'net', label: 'Nombre', type: 'text', def: 'OUT' }, pWidth(1)], shape: p => ({ w: 5, h: 2, pins: [pin('P', 's', 0, 1, 'L', p.width)] }), logic: { delay: 1, evaluate: sample(1) } },
  { kind: 'port-e', name: 'Puerto eléctrico', category: 'advanced', desc: 'Terminal eléctrico de un componente personalizado. En la mesa principal queda sin conectar.', structural: true, props: [{ key: 'net', label: 'Nombre', type: 'text', def: 'T' }], shape: () => ({ w: 5, h: 2, pins: [pin('P', 's', 0, 1, 'L')] }) },
];
function busShape(p: Props, split: boolean): Shape {
  const ch = chunks(p), n = ch.length, pitch = wide(n), h = Math.max(2, n * pitch), pins = ch.map((c, i) => pin(cname(c), split ? 'out' : 'in', split ? 3 : 0, i * pitch + 1 - (pitch === 1 ? 1 : 0), split ? 'R' : 'L', c[1]));
  const bus = pin(split ? 'BUS' : 'OUT', split ? 'in' : 'out', split ? 0 : 3, Math.floor(h / 2), split ? 'L' : 'R', p.width);
  return { w: 3, h, pins: split ? [bus, ...pins] : [...pins, bus] };
}
function ctlShape(signals: string[], half: number): Shape {
  const h = Math.max(18, half * 2 + 2), w = Math.max(14, (signals.length - half) * 2 + 2), L: [string, PinDef['dir'], number, 0 | undefined][] = [['CLK', 'in', 1, undefined], ['RST', 'in', 1, 0], ['IR', 'in', 8, 0], ['Z', 'in', 1, 0], ['C', 'in', 1, 0], ['N', 'in', 1, 0], ['T', 'out', 4, undefined], ['ALU', 'out', 4, undefined]];
  const pins: PinDef[] = L.map(([n, d, w, pull], i) => ({ name: n, dir: d, width: w, x: 0, y: i * 2 + 2, side: 'L', pull }));
  signals.forEach((s, i) => pins.push(i < half ? pin(s, 'out', w, i * 2 + 2, 'R') : pin(s, 'out', 2 + (i - half) * 2, h, 'B')));
  return { w, h, pins };
}

export const DIGITAL: ComponentDef[] = [...GATES, ...INPUTS, ...OUTPUTS, ...ARITH, ...SEQ, ...ADV];
