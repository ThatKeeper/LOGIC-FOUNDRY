import type { Cause, FailMode, LimitCheck, ThermalSpec } from '../components/types';
import { CAUSE_LABEL } from '../components/types';

export type Stage = 0 | 1 | 2 | 3 | 4 | 5 | 6;
export const STAGE_LABEL = ['Normal', 'Advertencia', 'Sobrecalentamiento', 'Deterioro', 'Fallo parcial', 'Fallo permanente', 'Destrucción'] as const;

/** Estado de salud persistente de un componente o cable. */
export interface Health {
  integrity: number; temp: number; stage: Stage; failMode: FailMode | null; destroyed: boolean;
  /** Suciedad y marcas de calor (0..1). Sobrevive al enfriamiento; se quita limpiando o sustituyendo. */
  scorch: number;
  /** Accidente en curso, si lo hay. */
  accident?: string;
  extra?: any;
}
export const healthy = (ambient = 25): Health => ({ integrity: 1, temp: ambient, stage: 0, failMode: null, destroyed: false, scorch: 0 });

export interface Accident {
  id: string; path: string; target: 'comp' | 'wire'; kind: string; name: string;
  /** Instante simulado (s) y fecha real. */
  t: number; date: string;
  stageBefore: Stage; stage: Stage; cause: Cause; param: string; value: number; limit: number; unit: string; temp: number;
  failMode: FailMode | null; summary: string; consequences: string[]; thermal: [number, number][];
  repair?: { date: string; tool: string };
}

/** Ritmo de pérdida de integridad (1/s) según la temperatura. Por debajo del umbral de daño es cero. */
export function damageRate(T: number, s: ThermalSpec): number {
  if (T <= s.tDamage) return 0;
  if (s.sacrificial) return 1e4;
  if (T < s.tFail) { const x = (T - s.tDamage) / (s.tFail - s.tDamage); return 0.015 + 0.4 * x * x; }
  return 2 + Math.min(4, (T - s.tFail) / 80);
}

export function stageOf(h: Health, s: ThermalSpec, overLimit: boolean): Stage {
  if (h.destroyed) return 6;
  if (h.failMode) return 5;
  if (h.integrity < 0.5) return 4;
  if (h.integrity < 0.9) return 3;
  if (!s.sacrificial && h.temp >= s.tDamage) return 2;
  if (h.temp >= s.tWarn || overLimit) return 1;
  return 0;
}

/** El límite más rebasado explica el accidente; si no hay ninguno, la causa es la temperatura. */
export function worstLimit(ls: LimitCheck[], T: number, s: ThermalSpec): LimitCheck {
  let best: LimitCheck | null = null, r = 1;
  for (const l of ls) { const q = l.value / l.limit; if (q > r) { r = q; best = l; } }
  return best ?? { param: 'Temperatura', value: T, limit: s.tDamage, unit: '°C', cause: 'overheat' };
}

const fmt = (v: number, u: string) => {
  const a = Math.abs(v);
  if (u === 'A' && a < 1) return `${(v * 1e3).toFixed(a < 0.01 ? 1 : 0)} mA`; if (u === 'V' && a < 1) return `${(v * 1e3).toFixed(0)} mV`; if (u === 'W' && a < 1) return `${(v * 1e3).toFixed(0)} mW`;
  return `${v.toFixed(a >= 100 ? 0 : a >= 10 ? 1 : 2)} ${u}`;
};
export { fmt as formatQty };
export function describe(name: string, l: LimitCheck, stage: Stage, mode: FailMode | null): string {
  const what = stage === 6 ? 'quedó destruido' : stage === 5 ? (mode === 'open' ? 'falló y quedó en circuito abierto' : mode === 'short' ? 'falló y quedó en cortocircuito' : 'dejó de funcionar') : stage === 4 ? 'funciona sólo en parte' : 'se está deteriorando';
  return `${name} ${what}. ${CAUSE_LABEL[l.cause]}: ${l.param.toLowerCase()} de ${fmt(l.value, l.unit)} frente a un máximo de ${fmt(l.limit, l.unit)}.`;
}
