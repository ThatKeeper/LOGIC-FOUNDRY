import type { EvalCtx } from '../logic/engine';
import type { Stamper, EComp } from '../electrical/solver';

export type Side = 'L' | 'R' | 'T' | 'B';
/** in/out/io: pines digitales. e: terminal eléctrico. s: estructural (unión, puerto, etiqueta). */
export type PinDir = 'in' | 'out' | 'io' | 'e' | 's';
export interface PinDef { name: string; dir: PinDir; width: number; x: number; y: number; side: Side; pull?: 0 | 1; hint?: string }
export interface Shape { w: number; h: number; pins: PinDef[] }
export type Props = Record<string, any>;

export type PropDef =
  | { key: string; label: string; type: 'number'; def: number; min?: number; max?: number; step?: number; unit?: string; int?: boolean }
  | { key: string; label: string; type: 'select'; def: any; options: { v: any; l: string }[] }
  | { key: string; label: string; type: 'text'; def: string }
  | { key: string; label: string; type: 'bool'; def: boolean }
  | { key: string; label: string; type: 'memory'; def: number[] }
  | { key: string; label: string; type: 'microcode'; def: any };

export type Category = 'gates' | 'inputs' | 'outputs' | 'arithmetic' | 'sequential' | 'electrical' | 'advanced' | 'custom';
export const CATEGORY_LABEL: Record<Category, string> = {
  gates: 'Logic Gates', inputs: 'Inputs', outputs: 'Outputs', arithmetic: 'Arithmetic', sequential: 'Sequential Logic',
  electrical: 'Power & Electrical', advanced: 'Advanced', custom: 'Custom Components',
};

export type Cause =
  | 'short' | 'overcurrent' | 'overvoltage' | 'polarity' | 'overheat' | 'overload' | 'undervoltage' | 'contention' | 'incompatible';
export const CAUSE_LABEL: Record<Cause, string> = {
  short: 'Cortocircuito', overcurrent: 'Sobrecorriente', overvoltage: 'Sobretensión', polarity: 'Polaridad incorrecta',
  overheat: 'Temperatura excesiva', overload: 'Sobrecarga de potencia', undervoltage: 'Alimentación insuficiente',
  contention: 'Dos salidas enfrentadas', incompatible: 'Componente incompatible con la señal',
};

export interface LimitCheck { param: string; value: number; limit: number; unit: string; cause: Cause }

export type FailMode = 'open' | 'short' | 'dead';

export interface ThermalSpec {
  /** Resistencia térmica a ambiente (K/W) y capacidad térmica (J/K). */
  rth: number; c: number;
  tWarn: number; tDamage: number; tFail: number;
  /** Si al fallar supera esta temperatura, el componente queda destruido en vez de sólo averiado. */
  tDestroy?: number;
  /** El componente no pasa por deterioro: actúa como un elemento de sacrificio (fusible). */
  sacrificial?: boolean;
}

export interface LogicModel {
  delay: number;
  init?: (p: Props) => any;
  evaluate: (c: EvalCtx) => void;
}

export interface ElectricalModel {
  /** Pares de terminales acoplados; por defecto, todos con todos. */
  pairs?: (p: Props) => [number, number][];
  init?: (p: Props) => any;
  /** Aporta conductancias y corrientes para la iteración actual. */
  stamp: (s: Stamper, e: EComp) => void;
  /** Calcula corriente principal (e.i) y potencia disipada (e.p) con la solución aceptada. */
  post: (e: EComp, v: (i: number) => number) => void;
  /** Avanza el estado interno dt segundos. Devuelve true si el circuito debe volver a resolverse. */
  step?: (e: EComp, dt: number, v: (i: number) => number, t: number) => boolean;
  limits?: (e: EComp, v: (i: number) => number) => LimitCheck[];
  failMode?: (cause: Cause, e: EComp) => FailMode;
  nonlinear?: boolean;
  /** Pares que conducen ahora mismo y su conductancia (para distinguir un nodo flotante de uno a 0 V). */
  conducts?: (e: EComp) => [number, number, number][];
  /** Conductancias que vería un óhmetro con el circuito apagado; por defecto, las de conducts. */
  rest?: (e: EComp) => [number, number, number][];
  /** Terminales que fijan potencial por sí mismos. */
  source?: boolean;
  /** Si sólo algunos terminales fijan potencial, cuáles lo hacen ahora. */
  drives?: (e: EComp) => number[];
}

export interface ComponentDef {
  kind: string; name: string; category: Category; desc: string;
  /** Texto didáctico adicional que muestra la ficha. */
  help?: string;
  props: PropDef[];
  shape: (p: Props) => Shape;
  logic?: LogicModel;
  electrical?: ElectricalModel;
  thermal?: ThermalSpec | ((p: Props) => ThermalSpec);
  /** Admite alimentación por pines VCC/GND. */
  chip?: boolean;
  /** Reacciona al clic durante la simulación. */
  interactive?: boolean;
  structural?: boolean;
  hidden?: boolean;
  failures?: string;
}

export const DIGITAL_THERMAL: ThermalSpec = { rth: 160, c: 0.016, tWarn: 65, tDamage: 95, tFail: 150, tDestroy: 230 };
/** Resistencia de salida de una compuerta y consumo en reposo. */
export const CHIP = { rout: 50, vNominal: 5, vMax: 5.5, vMin: 4, vDead: 2.2, iq: 0.004 };

export const defaults = (d: ComponentDef): Props => Object.fromEntries(d.props.map(p => [p.key, structuredClone(p.def)]));
export const thermalOf = (d: ComponentDef, p: Props): ThermalSpec | null =>
  typeof d.thermal === 'function' ? d.thermal(p) : d.thermal ?? null;

type P = [name: string, dir: PinDir, width?: number, pull?: 0 | 1, hint?: string] | null;
/** Dibuja un encapsulado con pines a izquierda y derecha; null deja un hueco. */
export function chip(left: P[], right: P[], minW = 6, pitch = 2): Shape {
  const n = Math.max(left.length, right.length, 1);
  const h = Math.max(4, (n - 1) * pitch + 4), w = minW;
  const pins: PinDef[] = [];
  const put = (ps: P[], x: number, side: Side) => {
    const span = (ps.length - 1) * pitch, y0 = Math.floor((h - span) / 2);
    ps.forEach((p, i) => { if (p) pins.push({ name: p[0], dir: p[1], width: p[2] ?? 1, x, y: y0 + i * pitch, side, pull: p[3], hint: p[4] }); });
  };
  put(left, 0, 'L'); put(right, w, 'R');
  return { w, h, pins };
}
/** Bipolo horizontal con terminales en los extremos. */
export const twoTerm = (a: string, b: string, w = 6, h = 2): Shape => ({
  w, h, pins: [{ name: a, dir: 'e', width: 1, x: 0, y: h / 2, side: 'L' }, { name: b, dir: 'e', width: 1, x: w, y: h / 2, side: 'R' }],
});

export const pWidth = (def = 1, max = 32): PropDef => ({ key: 'width', label: 'Ancho de bus', type: 'number', def, min: 1, max, int: true, unit: 'bits' });
export const pDelay = (def: number): PropDef => ({ key: 'delay', label: 'Retardo', type: 'number', def, min: 1, max: 1e6, int: true, unit: 'ns' });
