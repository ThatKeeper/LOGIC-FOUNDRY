import type { ComponentDef, Props, Shape, Side } from '../components/types';
import { chip, defaults } from '../components/types';
import { getDef, shapeOf } from '../components/registry';
import type { Accident, Health } from '../damage/damage';

export const FORMAT = 'logic-foundry';
export const FORMAT_VERSION = 1;

export interface Comp { id: string; kind: string; x: number; y: number; rot: 0 | 1 | 2 | 3; props: Props; label?: string; group?: string }
export interface End { c: string; t: string }
export interface Wire { id: string; a: End; b: End; pts?: { x: number; y: number }[]; label?: string; imax?: number }
export interface Circuit { comps: Record<string, Comp>; wires: Record<string, Wire> }
export interface CustomDef { id: string; name: string; desc: string; icon: string; color: string; circuit: Circuit; updated: string }
export interface SimSettings { dt: number; ambient: number; electrical: boolean; speed: number }
export interface Version { id: string; name: string; date: string; auto?: boolean; circuit: Circuit; customs: Record<string, CustomDef>; damage: Record<string, Health>; program?: Program }
export interface Program { source: string; target?: string }
export interface ProbeDef { id: string; kind: 'net' | 'wire' | 'comp'; c: string; t?: string; name: string; tool: 'scope' | 'logic' }
export interface LogEntry { date: string; text: string }
export interface Project {
  format: typeof FORMAT; version: number;
  id: string; name: string; description: string; tags: string[]; folder: string; template: boolean; created: string; updated: string;
  circuit: Circuit; customs: Record<string, CustomDef>; damage: Record<string, Health>; accidents: Accident[];
  settings: SimSettings; versions: Version[]; log: LogEntry[]; program: Program; probes: ProbeDef[];
  /** Estado de simulación guardado; sólo es válido para el mismo circuito. */
  sim?: any;
  challenge?: string;
}

let counter = 0;
export const uid = (p = 'c') => p + Date.now().toString(36) + (counter++).toString(36) + Math.floor(Math.random() * 1296).toString(36);
export const emptyCircuit = (): Circuit => ({ comps: {}, wires: {} });
export const defaultSettings = (): SimSettings => ({ dt: 1e-3, ambient: 25, electrical: true, speed: 1 });
export function newProject(name: string, now = new Date().toISOString()): Project {
  return { format: FORMAT, version: FORMAT_VERSION, id: uid('p'), name, description: '', tags: [], folder: '', template: false, created: now, updated: now, circuit: emptyCircuit(), customs: {}, damage: {}, accidents: [], settings: defaultSettings(), versions: [], log: [{ date: now, text: 'Proyecto creado' }], program: { source: '' }, probes: [] };
}

/* ---------- Definiciones, incluidas las personalizadas ---------- */
const cache = new WeakMap<Circuit, { key: string; def: ComponentDef }>();
export const isCustom = (kind: string) => kind.startsWith('custom:');
export function ports(c: Circuit) {
  const all = Object.values(c.comps).filter(k => k.kind.startsWith('port-')).sort((a, b) => a.y - b.y || a.x - b.x || (a.id < b.id ? -1 : 1));
  return { ins: all.filter(p => p.kind !== 'port-out'), outs: all.filter(p => p.kind === 'port-out') };
}
export function defOf(kind: string, customs: Record<string, CustomDef>): ComponentDef | undefined {
  if (!isCustom(kind)) return getDef(kind);
  const cd = customs[kind.slice(7)]; if (!cd) return undefined;
  const { ins, outs } = ports(cd.circuit), key = [cd.name, cd.desc, ...[...ins, ...outs].map(p => p.kind + p.props.net + p.props.width)].join('|');
  const hit = cache.get(cd.circuit); if (hit?.key === key) return hit.def;
  const def: ComponentDef = {
    kind, name: cd.name, category: 'custom', desc: cd.desc || 'Componente personalizado.', props: [],
    shape: () => chip(ins.map(p => [p.props.net, p.kind === 'port-e' ? 'e' : 'in', p.props.width ?? 1] as any), outs.map(p => [p.props.net, 'out', p.props.width] as any), Math.max(6, Math.ceil((cd.name.length * 6 + 8) / 8))),
  };
  cache.set(cd.circuit, { key, def }); return def;
}
/** La forma se consulta en cada fotograma para cada pieza, y sólo depende de la definición y las propiedades (que nunca se modifican en el sitio). */
const shapes = new WeakMap<Props, { d: ComponentDef; s: Shape }>();
export function compShape(c: Comp, customs: Record<string, CustomDef>): Shape {
  const d = defOf(c.kind, customs); if (!d) return { w: 6, h: 4, pins: [] };
  const hit = shapes.get(c.props); if (hit?.d === d) return hit.s;
  const s = shapeOf(d, { ...defaults(d), ...c.props }); shapes.set(c.props, { d, s }); return s;
}
export function makeComp(kind: string, x: number, y: number, customs: Record<string, CustomDef> = {}, props: Props = {}, id = uid()): Comp {
  const d = defOf(kind, customs); if (!d) throw new Error('Componente desconocido: ' + kind);
  return { id, kind, x, y, rot: 0, props: { ...defaults(d), ...props } };
}

/* ---------- Geometría (en celdas) ---------- */
export function rotPt(x: number, y: number, s: { w: number; h: number }, r: number): [number, number] { return r === 1 ? [s.h - y, x] : r === 2 ? [s.w - x, s.h - y] : r === 3 ? [y, s.w - x] : [x, y]; }
const SIDES: Side[] = ['T', 'R', 'B', 'L'];
export const rotSide = (s: Side, r: number): Side => SIDES[(SIDES.indexOf(s) + r) % 4];
export const boxOf = (c: Comp, s: Shape) => (c.rot % 2 ? { x: c.x, y: c.y, w: s.h, h: s.w } : { x: c.x, y: c.y, w: s.w, h: s.h });
export function pinPos(c: Comp, s: Shape, t: string): { x: number; y: number; side: Side } | null {
  const p = s.pins.find(q => q.name === t); if (!p) return null;
  const [x, y] = rotPt(p.x, p.y, s, c.rot); return { x: c.x + x, y: c.y + y, side: rotSide(p.side, c.rot) };
}
