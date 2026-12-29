import { describe, expect, it } from 'vitest';
import { machine, project } from './tetris-machine';
import probe from '../../docs/tetris/prueba.asm?raw';
import guide from '../../docs/GUIA_TETRIS.md?raw';
import game from '../../docs/tetris/tetris.asm?raw';
import tables from '../../docs/tetris/tablas.asm?raw';
import { Simulator } from '../../src/core/sim/simulator';
import { parse, serialize } from '../../src/core/project/format';
import { defaultSettings } from '../../src/core/project/model';

const boot = (src?: string) => { const M = machine(src), s = new Simulator({ circuit: M.c, customs: {}, damage: {}, settings: defaultSettings() }), ram = () => s.unitState(M.L('RAM')).mem, dat = () => s.unitState(M.dat).mem, v = (n: string) => ram()[M.sym[n.toUpperCase()]], cu = () => s.unitState(M.L('Control'));
  /** Avanza hasta que el programa vuelve a esperar botones. */
  const idle = () => { for (let i = 0; i < 4000 && !cu().halt; i++) { s.advance(1e5); const pc = s.unitState(M.L('PC')).v; if (cu().t === 0 && pc >= M.sym.ESPERA && pc < M.sym.ESPERA + 10) return; } };
  const set = (i: number, on: boolean) => s.setProps(M.bt[i], { pressed: on }), tap = (i: number) => { set(i, true); s.advance(1e8); set(i, false); s.advance(4e7); idle(); }, rows = () => [...dat()].slice(0x10, 0x20), screen = () => [M.m1, M.m2].flatMap(m => Array.from({ length: 8 }, (_, y) => { let r = 0; for (let x = 0; x < 8; x++) if (s.unitState(m).last[y * 8 + x] > s.time - 2.2e7) r |= 1 << x; return r; }));
  return { M, s, v, cu, idle, set, tap, rows, screen, dat }; };
const shape = (d: ArrayLike<number>, p: number) => [0, 1, 2, 3].map(i => d[p + i]);
const fits = (b: number[], f: number[], x: number, y: number) => f.every((r, i) => { const m = r << x; return m < 256 && (!m || (y + i < 16 && !(b[y + i] & m))); });

describe('Tetris de la guía', () => {
  it('cabe en la memoria y no tiene conexiones dudosas', () => { const g = boot(); expect(g.M.bytes.length).toBeLessThanOrEqual(256); expect(g.s.nl.issues).toEqual([]); });
  it('el proyecto listo para importar es esta misma máquina', async () => { const t = serialize(project()); await expect(t).toMatchFileSnapshot('../../docs/tetris/tetris.foundry'); expect(parse(t).warnings).toEqual([]); });
  it('la guía lleva los mismos programas que los archivos', () => { for (const f of [probe, game, tables]) expect(guide).toContain('```asm\n' + f + '```'); });
  it('el programa de prueba dibuja las diagonales y lee cada botón', () => { const g = boot(probe); g.s.advance(3e8); expect(g.screen()).toEqual(Array.from({ length: 16 }, (_, i) => 1 << (i % 8))); for (let i = 0; i < 4; i++) { g.set(i, true); g.s.advance(1e7); expect(g.s.unitState(g.M.L('E/S')).v).toBe(1 << i); g.set(i, false); } });
  it('mueve hasta los dos bordes, gira y no se sale', () => {
    const g = boot(); g.idle(); expect(g.v('x')).toBe(2); for (let i = 0; i < 4; i++) g.tap(1); expect(g.v('x')).toBe(0); const p = g.v('p'); g.tap(2); expect(g.v('p')).toBe((p + 32 & 255) | 0x80); g.s.setProps(g.M.bt[0], { pressed: false }); expect(g.cu().halt).toBe(false);
    const h = boot(); h.idle(); for (let i = 0; i < 6; i++) h.tap(0); const f = shape(h.dat(), h.v('p')); expect(fits(h.rows(), f, h.v('x'), 0)).toBe(true); expect(fits(h.rows(), f, h.v('x') + 1, 0)).toBe(false);
  }, 20000);
  it('un robot juega con los botones: el tablero, los puntos y la pantalla coinciden con la referencia', () => {
    const g = boot(); let ref = Array(16).fill(0), pts = 0, seen = new Set<number>();
    for (let n = 0; n < 26 && !g.cu().halt; n++) {
      g.idle(); const d = g.dat(), p0 = g.v('p'); let best: any = null; seen.add((p0 & 31) >> 2);
      for (let r = 0; r < 4; r++) { const p = ((p0 + 32 * r) & 255) | 0x80, f = shape(d, p); for (let x = 0; x < 8; x++) { if (!fits(ref, f, x, 1)) continue; let y = 1; while (fits(ref, f, x, y + 1)) y++; const b = ref.slice(); f.forEach((q, i) => { if (q) b[y + i] |= q << x; }); const full = b.filter(q => q === 255).length, k = b.filter(q => q !== 255); while (k.length < 16) k.unshift(0); let holes = 0, h = 0; for (let c = 0; c < 8; c++) { let top = 16; for (let q = 0; q < 16; q++) if ((k[q] >> c) & 1) { top = Math.min(top, q); } else if (top < q) holes++; h += (16 - top) ** 2; } const score = holes * 40 + h - full * 30; if (!best || score < best.score) best = { score, r, x, k, full }; } }
      expect(best).toBeTruthy(); for (let i = 0; i < best.r; i++) g.tap(2); for (let i = 0; i < 9 && g.v('x') !== best.x; i++) g.tap(g.v('x') < best.x ? 0 : 1); expect(g.v('p')).toBe(((p0 + 32 * best.r) & 255) | 0x80); expect(g.v('x')).toBe(best.x);
      g.set(3, true); let y = g.v('y'); for (let i = 0; i < 400; i++) { g.s.advance(1e7); if (g.v('y') < y) break; y = g.v('y'); } g.set(3, false); g.s.advance(5e7); g.idle(); ref = best.k; pts += best.full; expect(g.rows()).toEqual(ref); expect(g.v('puntos')).toBe(pts);
    }
    expect(pts).toBeGreaterThan(4); expect(seen.size).toBeGreaterThan(4); g.s.advance(3e7); const y = g.v('y'), want = ref.slice(); shape(g.dat(), g.v('p')).forEach((q, i) => { if (q) want[y - 16 + i] |= q << g.v('x'); }); expect(g.screen()).toEqual(want); expect(g.s.unitState(g.M.L('E/S')).v).toBe(pts);
  }, 60000);
  it('sin jugar, se llena y la máquina se detiene', () => { const g = boot(); g.idle(); g.set(3, true); for (let i = 0; i < 60 && !g.cu().halt; i++) g.s.advance(5e8); expect(g.cu().halt).toBe(true); }, 60000);
});
