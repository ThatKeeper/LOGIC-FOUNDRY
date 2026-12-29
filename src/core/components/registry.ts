import { DIGITAL } from './digital';
import { ELECTRICAL } from './electrical';
import type { ComponentDef, PinDef, Props, Shape } from './types';

export const REGISTRY = new Map<string, ComponentDef>([...DIGITAL, ...ELECTRICAL].map(d => [d.kind, d]));
export const getDef = (kind: string) => REGISTRY.get(kind);

/** Forma del componente, con los pines de alimentación si se han hecho visibles. */
export function shapeOf(def: ComponentDef, props: Props): Shape {
  const s = def.shape(props);
  if (!def.chip || props.power !== 'pins') return s;
  const free = (side: 'T' | 'B') => { let x = Math.floor(s.w / 2); const used = new Set(s.pins.filter(p => p.side === side).map(p => p.x)); while (used.has(x)) x++; return x; };
  const pw: PinDef[] = [{ name: 'VCC', dir: 'e', width: 1, x: free('T'), y: 0, side: 'T' }, { name: 'GND', dir: 'e', width: 1, x: free('B'), y: s.h, side: 'B' }];
  return { ...s, pins: [...s.pins, ...pw] };
}
