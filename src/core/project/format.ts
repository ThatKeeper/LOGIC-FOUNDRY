import { FORMAT, FORMAT_VERSION, defaultSettings, isCustom, newProject, type Circuit, type CustomDef, type Project } from './model';
import { getDef } from '../components/registry';
import { validateIsa } from '../cpu/isa';

/** Migraciones: cada una convierte de la versión n a la n+1. Ver docs/FORMATO.md. */
const MIGRATIONS: Record<number, (d: any) => any> = {
  // v0: formato interno previo, con comps/wires como listas y sin ajustes de simulación.
  0: d => { const map = (l: any) => (Array.isArray(l) ? Object.fromEntries(l.map((x: any) => [x.id, x])) : l ?? {}); return { ...d, circuit: { comps: map(d.circuit?.comps ?? d.comps), wires: map(d.circuit?.wires ?? d.wires) }, version: 1 }; },
};
export class FormatError extends Error {}

/** Completa y acota las propiedades: un archivo editado a mano no puede romper el motor. */
function cleanProps(kind: string, raw: any): Record<string, any> {
  const p: Record<string, any> = raw && typeof raw === 'object' && !Array.isArray(raw) ? { ...raw } : {};
  for (const d of getDef(kind)?.props ?? []) {
    const v = p[d.key]; let ok = v !== undefined && v !== null;
    if (ok && d.type === 'number') { ok = typeof v === 'number' && Number.isFinite(v); if (ok) p[d.key] = Math.min(d.max ?? Infinity, Math.max(d.min ?? -Infinity, d.int ? Math.round(v) : v)); }
    else if (ok && d.type === 'select') ok = d.options.some(o => o.v === v);
    else if (ok && d.type === 'memory') ok = Array.isArray(v) && v.every(Number.isFinite);
    else if (ok && d.type === 'microcode') { try { ok = !validateIsa(v).length; } catch { ok = false; } }
    else if (ok) ok = typeof v === typeof d.def;
    if (!ok) p[d.key] = structuredClone(d.def);
  }
  return p;
}
function cleanCircuit(c: any, customs: Record<string, CustomDef>, warn: string[]): Circuit {
  const out: Circuit = { comps: {}, wires: {} };
  for (const [id, k] of Object.entries<any>(c?.comps ?? {})) {
    if (!k || typeof k.kind !== 'string' || !Number.isFinite(k.x) || !Number.isFinite(k.y)) { warn.push(`Componente ${id} ilegible: omitido`); continue; }
    if (isCustom(k.kind) ? !customs[k.kind.slice(7)] : !getDef(k.kind)) { warn.push(`Componente desconocido "${k.kind}": omitido`); continue; }
    out.comps[id] = { id, kind: k.kind, x: k.x, y: k.y, rot: ([0, 1, 2, 3].includes(k.rot) ? k.rot : 0), props: cleanProps(k.kind, k.props), ...(k.label ? { label: String(k.label) } : {}), ...(k.group ? { group: String(k.group) } : {}) };
  }
  for (const [id, w] of Object.entries<any>(c?.wires ?? {})) {
    if (!w?.a || !w?.b || !out.comps[w.a.c] || !out.comps[w.b.c]) { warn.push(`Cable ${id} sin extremos: omitido`); continue; }
    out.wires[id] = { id, a: { c: w.a.c, t: String(w.a.t) }, b: { c: w.b.c, t: String(w.b.t) }, ...(Array.isArray(w.pts) && w.pts.length ? { pts: w.pts.filter((p: any) => Number.isFinite(p?.x) && Number.isFinite(p?.y)) } : {}), ...(w.label ? { label: String(w.label) } : {}), ...(w.imax ? { imax: +w.imax } : {}) };
  }
  return out;
}
export function parseCustoms(raw: any, warn: string[]): Record<string, CustomDef> {
  const r: Record<string, CustomDef> = {}; const src = Object.entries<any>(raw ?? {}).filter(([, d]) => d && d.circuit);
  for (const [id, d] of src) r[id] = { id, name: String(d.name ?? id), desc: String(d.desc ?? ''), icon: String(d.icon ?? 'chip'), color: String(d.color ?? 'teal'), updated: String(d.updated ?? ''), circuit: d.circuit };
  for (const d of Object.values(r)) d.circuit = cleanCircuit(d.circuit, r, warn);
  return r;
}

export const serialize = (p: Project) => JSON.stringify(p);
export function parse(text: string): { project: Project; warnings: string[] } {
  let d: any; try { d = JSON.parse(text); } catch { throw new FormatError('El archivo no es un proyecto de Logic Foundry: no se puede leer su contenido.'); }
  if (d?.format !== FORMAT) throw new FormatError('El archivo no es un proyecto de Logic Foundry.');
  if (!Number.isInteger(d.version) || d.version < 0) throw new FormatError('El archivo no indica una versión de formato válida.');
  if (d.version > FORMAT_VERSION) throw new FormatError(`El proyecto se guardó con una versión más reciente (formato ${d.version}). Actualiza Logic Foundry para abrirlo.`);
  while (d.version < FORMAT_VERSION) d = MIGRATIONS[d.version](d);
  const warnings: string[] = [], base = newProject(String(d.name || 'Sin nombre'), d.created), customs = parseCustoms(d.customs, warnings), arr = (x: any) => (Array.isArray(x) ? x : []);
  const project: Project = {
    ...base, id: /^[\w-]{1,128}$/.test(d.id) ? d.id : base.id, description: String(d.description ?? ''), tags: arr(d.tags).map(String), folder: String(d.folder ?? ''), template: !!d.template, updated: String(d.updated ?? base.updated),
    customs, circuit: cleanCircuit(d.circuit, customs, warnings), damage: d.damage && typeof d.damage === 'object' ? d.damage : {}, accidents: arr(d.accidents), settings: { ...defaultSettings(), ...(d.settings ?? {}) },
    versions: arr(d.versions).filter(v => v?.circuit).map(v => { const cs = parseCustoms(v.customs, warnings); return { ...v, id: String(v.id), name: String(v.name ?? ''), date: String(v.date ?? base.created), customs: cs, circuit: cleanCircuit(v.circuit, cs, warnings), damage: v.damage && typeof v.damage === 'object' ? v.damage : {} }; }), log: arr(d.log), program: { source: String(d.program?.source ?? ''), target: d.program?.target }, probes: arr(d.probes), sim: d.sim, challenge: d.challenge,
  };
  return { project, warnings };
}
