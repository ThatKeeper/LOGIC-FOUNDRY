/**
 * Lógica de 4 estados para señales de hasta 32 bits.
 * Cada bit se codifica en dos planos (a, b), como en VPI:
 *   0 -> a0 b0 | 1 -> a1 b0 | Z -> a0 b1 | X -> a1 b1
 */
export interface Val { a: number; b: number }

export const maskOf = (w: number) => (w >= 32 ? -1 : (1 << w) - 1);
export const known = (n: number, w = 1): Val => ({ a: n & maskOf(w), b: 0 });
export const allZ = (w = 1): Val => ({ a: 0, b: maskOf(w) });
export const allX = (w = 1): Val => ({ a: maskOf(w), b: maskOf(w) });
export const isKnown = (v: Val) => v.b === 0;

export type BitState = '0' | '1' | 'Z' | 'X';
export const bitState = (a: number, b: number, i = 0): BitState => {
  const x = (a >>> i) & 1, y = (b >>> i) & 1;
  return y ? (x ? 'X' : 'Z') : x ? '1' : '0';
};

/** Resumen de un valor multibit para pintarlo: cualquier X domina, después Z, después "hay algún 1". */
export const summary = (a: number, b: number): BitState => {
  if (b === 0) return a === 0 ? '0' : '1';
  if ((a & b) !== 0) return 'X';
  return 'Z';
};

export const toBin = (a: number, b: number, w: number) => {
  let s = '';
  for (let i = w - 1; i >= 0; i--) s += bitState(a, b, i);
  return s;
};
export const toHex = (a: number, b: number, w: number) => {
  let s = '';
  for (let i = Math.ceil(w / 4) - 1; i >= 0; i--) {
    const nb = (b >>> (i * 4)) & 15, na = (a >>> (i * 4)) & 15;
    s += nb === 0 ? na.toString(16).toUpperCase() : (na & nb) ? 'X' : 'Z';
  }
  return s;
};
