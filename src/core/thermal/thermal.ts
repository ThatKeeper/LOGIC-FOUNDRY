import type { ThermalSpec } from '../components/types';

export const T_MAX = 900;
/**
 * Modelo térmico de un nodo: C·dT/dt = P − (T − Tamb)/Rth.
 * Se integra con la solución exacta para potencia constante, estable con cualquier paso.
 */
export function stepTemperature(T: number, P: number, ambient: number, spec: ThermalSpec, dt: number, cooling = 1): number {
  const rth = spec.rth / cooling, target = ambient + P * rth;
  return Math.min(T_MAX, target + (T - target) * Math.exp(-dt / (rth * spec.c)));
}
/** Potencia que lleva al componente, en régimen permanente, a la temperatura indicada. */
export const powerForTemp = (spec: ThermalSpec, T: number, ambient = 25) => (T - ambient) / spec.rth;

/** Refuerzo de refrigeración de un ventilador a distancia d (celdas). */
export const fanCooling = (speed: number, d: number, radius: number) => (d >= radius ? 0 : 1.6 * Math.min(1.5, Math.abs(speed)) * (1 - d / radius));
