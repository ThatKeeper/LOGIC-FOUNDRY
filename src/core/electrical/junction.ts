/**
 * Unión PN en serie con una resistencia Rs, resuelta localmente.
 * Al absorber Rs dentro del elemento, la curva I(V) deja de ser explosiva
 * y la iteración de Newton global no necesita limitar exponentes.
 */
export function junction(V: number, Is: number, nVt: number, Rs: number): { i: number; g: number } {
  if (V <= 0) { const e = Math.exp(Math.max(V / nVt, -60)); return { i: Is * (e - 1), g: Math.max((Is * e) / nVt, 1e-12) }; }
  // Cota superior: toda la tensión en Rs. La función es convexa y Newton converge de forma monótona.
  let x = Math.min(V, nVt * Math.log(V / (Rs * Is) + 1));
  for (let k = 0; k < 60; k++) {
    const e = Is * Math.exp(x / nVt), f = x + Rs * (e - Is) - V, d = f / (1 + (Rs * e) / nVt);
    x -= d;
    if (Math.abs(d) < 1e-12) break;
  }
  const e = Is * Math.exp(x / nVt), gd = e / nVt;
  return { i: e - Is, g: gd / (1 + gd * Rs) };
}
