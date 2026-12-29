import type { Isa } from './isa';

export interface AsmLine { line: number; addr: number; bytes: number[]; text: string }
export interface AsmResult { ok: boolean; bytes: number[]; listing: AsmLine[]; symbols: Record<string, number>; errors: { line: number; msg: string }[] }

/**
 * Ensamblador de dos pasadas guiado por la definición del juego de instrucciones,
 * de modo que sirve también para arquitecturas con microcódigo propio.
 * Directivas: .org N, .byte a, b, "texto", .equ NOMBRE valor. Comentarios con ';'.
 */
export function assemble(src: string, isa: Isa, size = 256): AsmResult {
  const errors: AsmResult['errors'] = [], symbols: Record<string, number> = {}, ops = new Map(isa.ops.map(o => [o.mn.toUpperCase(), o]));
  type Item = { line: number; addr: number; text: string; emit: () => number[] };
  const items: Item[] = [];
  let pc = 0;
  const err = (line: number, msg: string) => { errors.push({ line, msg }); };
  const atom = (t: string): number | null => {
    if (/^\d+$/.test(t)) return +t; if (/^0x[0-9a-f]+$/i.test(t)) return parseInt(t.slice(2), 16); if (/^\$[0-9a-f]+$/i.test(t)) return parseInt(t.slice(1), 16);
    if (/^(0b|%)[01]+$/i.test(t)) return parseInt(t.replace(/^(0b|%)/i, ''), 2); const c = /^'(.)'$/.exec(t); if (c) return c[1].charCodeAt(0);
    const k = t.toUpperCase(); return k in symbols ? symbols[k] : null;
  };
  const expr = (s: string, line: number): number => {
    const toks = s.replace(/^#/, '').match(/'.'|[+-]|[^\s+-]+/g) ?? []; let v = 0, sign = 1, need = true;
    for (const t of toks) {
      if (t === '+' || t === '-') { sign = need ? sign * (t === '-' ? -1 : 1) : t === '-' ? -1 : 1; need = true; continue; }
      const a = atom(t); if (a === null) { err(line, `No conozco "${t}"`); return 0; }
      v += sign * a; sign = 1; need = false;
    }
    if (need) err(line, 'Falta un valor');
    return v;
  };
  const byte = (v: number, line: number) => { if (v < -128 || v > 255) err(line, `El valor ${v} no cabe en 8 bits`); return v & 255; };
  const split = (s: string) => s.match(/"[^"]*"|'.'|[^,]+/g)?.map(x => x.trim()).filter(Boolean) ?? [];

  src.split('\n').forEach((raw, i) => {
    const line = i + 1; let t = raw.replace(/;(?=(?:[^"]*"[^"]*")*[^"]*$).*$/, '').trim();
    const lab = /^([A-Za-z_]\w*)\s*:/.exec(t);
    if (lab) { const k = lab[1].toUpperCase(); if (k in symbols) err(line, `La etiqueta ${lab[1]} ya existe`); symbols[k] = pc; t = t.slice(lab[0].length).trim(); }
    if (!t) return;
    const m = /^(\S+)\s*(.*)$/.exec(t)!, op = m[1].toUpperCase(), rest = m[2].trim();
    if (op === '.ORG') { pc = expr(rest, line); return; }
    if (op === '.EQU') { const q = /^(\w+)[\s,=]+(.+)$/.exec(rest); if (!q) err(line, 'Usa .equ NOMBRE valor'); else symbols[q[1].toUpperCase()] = expr(q[2], line); return; }
    if (op === '.BYTE' || op === '.DB') {
      const parts = split(rest); const n = parts.reduce((s, p) => s + (p[0] === '"' ? p.length - 2 : 1), 0);
      if (!n) err(line, '.byte necesita al menos un valor');
      items.push({ line, addr: pc, text: raw, emit: () => parts.flatMap(p => p[0] === '"' ? [...p.slice(1, -1)].map(c => byte(c.charCodeAt(0), line)) : [byte(expr(p, line), line)]) }); pc += n; return;
    }
    const o = ops.get(op);
    if (!o) { err(line, `Instrucción desconocida: ${m[1]}`); return; }
    if (o.arg === 'none' && rest) err(line, `${o.mn} no lleva operando`);
    if (o.arg !== 'none' && !rest) err(line, `${o.mn} necesita ${o.arg === 'imm' ? 'un número' : 'una dirección'}`);
    items.push({ line, addr: pc, text: raw, emit: () => o.arg === 'none' ? [o.code] : [o.code, rest ? byte(expr(rest, line), line) : 0] });
    pc += o.arg === 'none' ? 1 : 2;
  });
  const bytes: number[] = [], used = new Map<number, number>();
  const listing = items.map(it => {
    const b = it.emit();
    b.forEach((x, k) => { const a = it.addr + k; if (a >= size) err(it.line, `La dirección ${a} queda fuera de la memoria (${size} bytes)`); else { if (used.has(a)) err(it.line, `Pisa la dirección ${a}, ya usada en la línea ${used.get(a)}`); used.set(a, it.line); bytes[a] = x; } });
    return { line: it.line, addr: it.addr, bytes: b, text: it.text };
  });
  for (let i = 0; i < bytes.length; i++) bytes[i] ??= 0;
  const seen = new Set<string>();
  const uniq = errors.filter(e => { const k = e.line + e.msg; if (seen.has(k)) return false; seen.add(k); return true; }).sort((a, b) => a.line - b.line);
  return { ok: !uniq.length, bytes, listing, symbols, errors: uniq };
}

export function disassemble(bytes: number[], isa: Isa, at: number): { text: string; len: number } {
  const o = isa.ops.find(x => x.code === bytes[at]);
  if (!o) return { text: `.byte ${bytes[at] ?? 0}`, len: 1 };
  return o.arg === 'none' ? { text: o.mn, len: 1 } : { text: `${o.mn} ${bytes[at + 1] ?? 0}`, len: 2 };
}

export const SAMPLE_PROGRAMS: { name: string; desc: string; src: string }[] = [
  { name: 'Fibonacci', desc: 'Escribe la serie hasta desbordar 8 bits', src: `; Serie de Fibonacci
        LDI 0
        STA prev
        LDI 1
        STA cur
loop:   LDA cur
        OUT
        ADD prev      ; A = cur + prev
        JC  fin       ; no cabe en 8 bits
        STA tmp
        LDA cur
        STA prev
        LDA tmp
        STA cur
        JMP loop
fin:    HLT
prev:   .byte 0
cur:    .byte 0
tmp:    .byte 0
` },
  { name: 'Multiplicar', desc: '13 × 11 con sumas y desplazamientos', src: `; resultado = x * y
        .equ FACTOR_A 13
        .equ FACTOR_B 11
        LDI FACTOR_A
        STA x
        LDI FACTOR_B
        STA y
loop:   LDA y
        SHR           ; bit bajo de y al acarreo
        STA y
        JNC salto
        LDA res
        ADD x
        STA res
salto:  LDA x
        SHL
        STA x
        LDA y
        CPI 0
        JNZ loop
        LDA res
        OUT
        HLT
x:      .byte 0
y:      .byte 0
res:    .byte 0
` },
  { name: 'Cuenta atrás', desc: 'De 10 a 0', src: `        LDI 10
loop:   OUT
        DEC
        JNZ loop
        OUT
        HLT
` },
  { name: 'Hola', desc: 'Texto para el terminal CRT conectado a la salida', src: `; Recorre un texto usando B como puntero
        LDI texto
        STA ptr
loop:   LDB ptr
        LAX           ; A = memoria[B]
        CPI 0
        JZ  fin
        OUT
        LDA ptr
        INC
        STA ptr
        JMP loop
fin:    HLT
ptr:    .byte 0
texto:  .byte "HOLA, TALLER", 0
` },
  { name: 'Primos', desc: 'Números primos menores de 60', src: `; División por restas sucesivas
        LDI 2
        STA n
next:   LDI 2
        STA d
prueba: LDA d
        CMP n         ; d = n: ningún divisor
        JZ  primo
        LDA n
resta:  SUB d
        JZ  no
        JC  resta
        LDA d
        INC
        STA d
        JMP prueba
primo:  LDA n
        OUT
no:     LDA n
        INC
        STA n
        CPI 60
        JNZ next
        HLT
n:      .byte 0
d:      .byte 0
` },
];
