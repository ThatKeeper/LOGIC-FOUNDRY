import { describe, expect, it } from 'vitest';
import { CHALLENGES, type Work } from '../../src/core/academy/challenges';
const work = (s: { circuit: any; damage?: any }): Work => ({ circuit: s.circuit, customs: {}, damage: s.damage ?? {}, accidents: [] });
describe('retos de Foundry Academy', () => { for (const c of CHALLENGES) it(c.title, () => { const ok = c.check(work(c.solution())); expect(ok.filter(r => !r.ok), 'la solución de ejemplo debe superar el reto').toEqual([]); expect(c.check(work(c.start())).every(r => r.ok), 'el punto de partida no debe estar resuelto').toBe(false); }); });
