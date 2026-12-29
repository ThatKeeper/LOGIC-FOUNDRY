import type { Health } from './damage';
import type { Accident } from './damage';

export type Tool = 'replace' | 'solder' | 'clean' | 'fuse' | 'wire';
export const TOOL_LABEL: Record<Tool, string> = { replace: 'Componente sustituido', solder: 'Conexiones reparadas', clean: 'Limpieza', fuse: 'Fusible cambiado', wire: 'Cable reemplazado' };
/** Componentes cuyos contactos o pistas pueden resoldarse aunque hayan fallado. */
const SOLDERABLE = ['pcb', 'connector', 'switch-e', 'relay'];

/** Herramientas aplicables a un elemento según su avería. */
export function toolsFor(kind: string, h: Health | undefined): Tool[] {
  if (!h) return [];
  const t: Tool[] = [], broken = !!h.failMode, hurt = h.integrity < 1;
  if (kind === 'wire') { if (broken || hurt) t.push('wire'); }
  else if (kind === 'fuse') { if (broken || hurt) t.push('fuse'); }
  else {
    if ((hurt || h.extra?.burnt?.length) && !h.destroyed && (!broken || SOLDERABLE.includes(kind))) t.push('solder');
    if (broken || hurt) t.push('replace');
  }
  if (h.scorch > 0 && !h.destroyed) t.push('clean');
  return t;
}
/**
 * Aplica una herramienta. El historial del accidente nunca se borra: sólo se anota la reparación.
 * Resoldar recupera el funcionamiento, pero deja la pieza al 92 % y con sus marcas.
 */
export function repair(damage: Record<string, Health>, accidents: Accident[], key: string, kind: string, tool: Tool, date: string): boolean {
  const h = damage[key]; if (!h || !toolsFor(kind, h).includes(tool)) return false;
  const close = () => { for (const a of accidents) if (!a.repair && (a.id === h.accident || (a.target === 'wire' ? 'w:' + a.path : a.path) === key)) a.repair = { date, tool: TOOL_LABEL[tool] }; };
  if (tool === 'clean') { h.scorch = 0; if (h.integrity >= 1 && !h.failMode) delete damage[key]; return true; }
  close();
  if (tool === 'solder') { h.failMode = null; h.integrity = Math.max(h.integrity, 0.92); h.stage = 0; h.temp = Math.min(h.temp, 40); delete h.accident; delete h.extra; }
  else delete damage[key];
  return true;
}
