import { describe, expect, it } from 'vitest';
import { Builder, sim } from '../helpers';
import { foundry8 } from '../../src/core/cpu/blueprints';
import { assemble } from '../../src/core/cpu/assembler';
import { FOUNDRY8 } from '../../src/core/cpu/isa';
import { Simulator } from '../../src/core/sim/simulator';
import { defaultSettings } from '../../src/core/project/model';
const cpu = new Simulator({ circuit: foundry8(assemble('l: INC\n JMP l', FOUNDRY8).bytes, 1e6), customs: {}, damage: {}, settings: { ...defaultSettings(), electrical: false } });
const big = (() => { const b = new Builder(), c = b.add('clock', 0, 0, { hz: 1000 }); let p = c, t = 'CLK'; for (let i = 0; i < 5000; i++) { const n = b.add('not', 0, 0); b.wire(p, t, n, 'A'); p = n; t = 'Y'; } return sim(b, { electrical: false }); })();
const leds = (() => { const b = new Builder(), v = b.add('vcc', 0, 0), g = b.add('gnd', 0, 0), s = b.add('siggen', 0, 0, { hz: 5 }); b.wire(s, 'GND', g, 'GND'); for (let i = 0; i < 40; i++) { const r = b.add('resistor', 0, 0), l = b.add('led-e', 0, 0); b.wire(i % 2 ? v : s, i % 2 ? 'V+' : 'OUT', r, 'A'); b.wire(r, 'B', l, 'A'); b.wire(l, 'K', g, 'GND'); } return sim(b); })();
/** Mide la mediana de varias ejecuciones. El límite es holgado: detecta regresiones graves, no compara máquinas. */
const cost = (name: string, f: () => void, max: number, n = 12) => it(name, () => { const t: number[] = []; for (let i = 0; i < n; i++) { const a = performance.now(); f(); t.push(performance.now() - a); } t.sort((a, b) => a - b); console.log(`${name}: ${t[n >> 1].toFixed(2)} ms`); expect(t[n >> 1]).toBeLessThan(max); });
describe('rendimiento', () => {
  cost('CPU de 8 bits a 1 MHz, 1 ms simulado', () => cpu.advance(1e6), 150);
  cost('5000 compuertas en cadena a 1 kHz, 1 ms simulado', () => big.advance(1e6), 100);
  cost('40 LED no lineales, 16 ms simulados', () => leds.advance(16e6), 60);
});
