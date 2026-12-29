/**
 * Descripción de un juego de instrucciones microprogramado.
 * Cada paso es la lista de líneas de control activas en ese ciclo. "ALU:n" fija el código de operación de la ALU.
 */
export interface IsaOp { code: number; mn: string; arg: 'none' | 'imm' | 'addr'; steps: string[][]; cond?: 'Z' | 'C' | 'N' | '!Z' | '!C' | '!N'; else?: string[][]; desc: string }
export interface Isa { name: string; signals: string[]; fetch: string[][]; ops: IsaOp[] }

export const SIGNAL_HELP: Record<string, string> = {
  HLT: 'Detiene el secuenciador', MI: 'Carga el registro de direcciones (MAR) desde el bus', RI: 'Escribe el bus en la RAM', RO: 'Vuelca la RAM al bus',
  II: 'Carga el registro de instrucción', AI: 'Carga A desde el bus', AO: 'Vuelca A al bus', BI: 'Carga B desde el bus', BO: 'Vuelca B al bus', EO: 'Vuelca el resultado de la ALU',
  OI: 'Escribe el puerto de salida', IE: 'Lee el puerto de entrada', CE: 'Incrementa el contador de programa', CO: 'Vuelca el contador de programa', J: 'Carga el contador de programa desde el bus', FI: 'Guarda los indicadores Z, C y N',
};

const PC = ['CO', 'MI'];
const imm = (...tail: string[][]) => [PC, ...tail];
const addr = (...tail: string[][]) => [PC, ['RO', 'MI', 'CE'], ...tail];
const alu = (n: number) => ['EO', 'AI', 'FI', 'ALU:' + n];
const mem = (code: number, mn: string, n: number, desc: string): IsaOp => ({ code, mn, arg: 'addr', steps: addr(['RO', 'BI'], alu(n)), desc });
const lit = (code: number, mn: string, n: number, desc: string): IsaOp => ({ code, mn, arg: 'imm', steps: imm(['RO', 'BI', 'CE'], alu(n)), desc });
const reg = (code: number, mn: string, steps: string[][], desc: string): IsaOp => ({ code, mn, arg: 'none', steps, desc });
const jmp = (code: number, mn: string, cond: IsaOp['cond'], desc: string): IsaOp => ({ code, mn, arg: 'addr', steps: [PC, ['RO', 'J']], cond, else: cond ? [['CE']] : undefined, desc });

/** Juego de instrucciones de la arquitectura de referencia Foundry-8 (8 bits de datos y de dirección). */
export const FOUNDRY8: Isa = {
  name: 'Foundry-8',
  signals: ['HLT', 'MI', 'RI', 'RO', 'II', 'AI', 'AO', 'BI', 'BO', 'EO', 'OI', 'IE', 'CE', 'CO', 'J', 'FI'],
  fetch: [PC, ['RO', 'II', 'CE']],
  ops: [
    reg(0x00, 'NOP', [[]], 'No hace nada'),
    { code: 0x01, mn: 'LDI', arg: 'imm', steps: imm(['RO', 'AI', 'CE']), desc: 'A ← número' },
    { code: 0x02, mn: 'LDA', arg: 'addr', steps: addr(['RO', 'AI']), desc: 'A ← memoria[dirección]' },
    { code: 0x03, mn: 'STA', arg: 'addr', steps: addr(['AO', 'RI']), desc: 'memoria[dirección] ← A' },
    { code: 0x04, mn: 'LBI', arg: 'imm', steps: imm(['RO', 'BI', 'CE']), desc: 'B ← número' },
    { code: 0x05, mn: 'LDB', arg: 'addr', steps: addr(['RO', 'BI']), desc: 'B ← memoria[dirección]' },
    { code: 0x06, mn: 'STB', arg: 'addr', steps: addr(['BO', 'RI']), desc: 'memoria[dirección] ← B' },
    reg(0x07, 'TAB', [['AO', 'BI']], 'B ← A'), reg(0x08, 'TBA', [['BO', 'AI']], 'A ← B'),
    reg(0x09, 'LAX', [['BO', 'MI'], ['RO', 'AI']], 'A ← memoria[B]'), reg(0x0a, 'SAX', [['BO', 'MI'], ['AO', 'RI']], 'memoria[B] ← A'),
    mem(0x10, 'ADD', 0, 'A ← A + memoria (usa B)'), mem(0x11, 'SUB', 1, 'A ← A − memoria (usa B)'), mem(0x12, 'AND', 2, 'A ← A y memoria (usa B)'), mem(0x13, 'OR', 3, 'A ← A o memoria (usa B)'), mem(0x14, 'XOR', 4, 'A ← A xor memoria (usa B)'),
    lit(0x18, 'ADI', 0, 'A ← A + número (usa B)'), lit(0x19, 'SBI', 1, 'A ← A − número (usa B)'), lit(0x1a, 'ANI', 2, 'A ← A y número (usa B)'), lit(0x1b, 'ORI', 3, 'A ← A o número (usa B)'), lit(0x1c, 'XRI', 4, 'A ← A xor número (usa B)'),
    { code: 0x1d, mn: 'CPI', arg: 'imm', steps: imm(['RO', 'BI', 'CE'], ['FI', 'ALU:1']), desc: 'Compara A con un número (usa B)' },
    { code: 0x1e, mn: 'CMP', arg: 'addr', steps: addr(['RO', 'BI'], ['FI', 'ALU:1']), desc: 'Compara A con memoria (usa B)' },
    reg(0x20, 'ADB', [alu(0)], 'A ← A + B'), reg(0x21, 'SBB', [alu(1)], 'A ← A − B'), reg(0x22, 'SHL', [alu(5)], 'Desplaza A a la izquierda'), reg(0x23, 'SHR', [alu(6)], 'Desplaza A a la derecha'),
    reg(0x24, 'NOT', [alu(7)], 'Invierte los bits de A'), reg(0x25, 'INC', [alu(9)], 'A ← A + 1'), reg(0x26, 'DEC', [alu(10)], 'A ← A − 1'),
    jmp(0x30, 'JMP', undefined, 'Salta siempre'), jmp(0x31, 'JZ', 'Z', 'Salta si el resultado fue cero'), jmp(0x32, 'JNZ', '!Z', 'Salta si no fue cero'), jmp(0x33, 'JC', 'C', 'Salta si hubo acarreo (A ≥ operando al restar)'),
    jmp(0x34, 'JNC', '!C', 'Salta si no hubo acarreo'), jmp(0x35, 'JN', 'N', 'Salta si el bit 7 quedó a 1'),
    reg(0x40, 'OUT', [['AO', 'OI']], 'Escribe A en el puerto de salida'), reg(0x41, 'IN', [['IE', 'AI']], 'Lee el puerto de entrada en A'),
    reg(0xff, 'HLT', [['HLT']], 'Detiene la máquina'),
  ],
};

export function validateIsa(isa: Isa): string[] {
  const e: string[] = [], codes = new Set<number>(), mns = new Set<string>(), sig = new Set(isa.signals);
  const chk = (st: string[][] | undefined, w: string) => st?.forEach((s, i) => s.forEach(x => { if (!sig.has(x) && !/^ALU:(\d|1[0-5])$/.test(x)) e.push(`${w}, paso ${i + 1}: la línea "${x}" no existe`); }));
  if (!isa.fetch.length) e.push('El ciclo de búsqueda necesita al menos un paso');
  if (isa.signals.length !== sig.size) e.push('Hay líneas de control repetidas');
  chk(isa.fetch, 'Búsqueda');
  for (const o of isa.ops) {
    if (!(o.code >= 0 && o.code < 256)) e.push(`${o.mn}: el código debe estar entre 00 y FF`);
    if (codes.has(o.code)) e.push(`${o.mn}: el código ${o.code.toString(16)} está repetido`); codes.add(o.code);
    if (mns.has(o.mn)) e.push(`${o.mn}: nombre repetido`); mns.add(o.mn);
    chk(o.steps, o.mn); chk(o.else, o.mn + ' (si no se cumple)');
    if (isa.fetch.length + o.steps.length > 16) e.push(`${o.mn}: supera los 16 pasos`);
  }
  return e;
}
