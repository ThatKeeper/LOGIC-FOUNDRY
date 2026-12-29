import type { Comp } from '../core/project/model';
import { toLocal } from '../core/editor/ops';
import { compShape, type CustomDef } from '../core/project/model';
import { KEYS } from '../render/sprites';
import { audio } from '../platform/audio';
import { act } from './store';

/** Reacción de una pieza al pulsarla. Devuelve la acción al soltar, si la hay, o null si no es interactiva. */
export function press(k: Comp, x: number, y: number, customs: Record<string, CustomDef>, shift: boolean): (() => void) | null {
  const [lx, ly] = toLocal(k, customs, x, y), px = lx * 8, py = ly * 8, s = compShape(k, customs), p = k.props, set = (v: any) => act.setProps(k.id, v, { undo: false }), none = () => {};
  switch (k.kind) {
    case 'switch': set({ on: !p.on }); audio.play(p.on ? 'switchOff' : 'switchOn'); return none;
    case 'button': act.press(k.id, { pressed: true }); audio.play('switchOn'); return () => { act.press(k.id, { pressed: false }); audio.play('switchOff'); };
    case 'slide': { const i = Math.min(p.ways - 1, Math.max(0, Math.floor(ly / 2))); set({ value: p.value ^ (1 << i) }); audio.play('switchOn'); return none; }
    case 'clock': set({ run: !p.run }); audio.play('click'); return none;
    case 'bin-in': { const i = p.width - Math.floor(px / 8); if (i < 0 || i >= p.width) return null; const b = 2 ** i; set({ value: Math.floor(p.value / b) % 2 ? p.value - b : p.value + b }); audio.play('switchOn'); return none; }
    case 'hex-in': { const n = Math.ceil(p.width / 4), i = n - 1 - Math.floor((px - 8) / 16); if (i < 0 || i >= n) return null; const u = 16 ** i, d = Math.floor(p.value / u) % 16, down = shift || py > 16, top = Math.min(16, 2 ** (p.width - 4 * i)); set({ value: p.value + ((((d + (down ? -1 : 1)) % top) + top) % top - d) * u }); audio.play('click'); return none; }
    case 'keypad': { const c = Math.floor((px - 8) / 14), r = Math.floor((py - 9) / 14); if (c < 0 || c > 3 || r < 0 || r > 3) return null; act.press(k.id, { key: KEYS[r * 4 + c] }); audio.play('switchOn'); return () => act.press(k.id, { key: -1 }); }
    case 'port-in': set({ value: p.width === 1 ? (p.value ? 0 : 1) : (p.value + (shift ? 2 ** p.width - 1 : 1)) % 2 ** p.width }); audio.play('switchOn'); return none;
    case 'psu-adj': set({ on: !p.on }); audio.play(p.on ? 'powerOff' : 'power'); return none;
    case 'switch-e': if (p.momentary) { act.press(k.id, { on: true }); audio.play('switchOn'); return () => { act.press(k.id, { on: false }); audio.play('switchOff'); }; } set({ on: !p.on }); audio.play(p.on ? 'switchOff' : 'switchOn'); return none;
    case 'pot': set({ pos: Math.max(0, Math.min(100, p.pos + (lx < s.w / 2 ? -5 : 5))) }); audio.play('click'); return none;
  }
  return null;
}
/** Rueda del ratón sobre un mando giratorio. */
export function wheelOn(k: Comp, d: number): boolean { if (k.kind === 'pot') act.setProps(k.id, { pos: Math.max(0, Math.min(100, k.props.pos - Math.sign(d) * 2)) }, { undo: false }); else if (k.kind === 'psu-adj') act.setProps(k.id, { volts: Math.max(0, Math.min(30, +(k.props.volts - Math.sign(d) * 0.1).toFixed(2))) }, { undo: false }); else return false; return true; }
