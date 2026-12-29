import { create } from 'zustand';
import { newProject, uid, compShape, isCustom, type Circuit, type CustomDef, type End, type ProbeDef, type Project, type SimSettings } from '../core/project/model';
import { FormatError, parse, serialize } from '../core/project/format';
import { copy, createCustom, expandCustom, paste, usesCustom, type Clip } from '../core/editor/ops';
import { repair, type Tool } from '../core/damage/repair';
import type { MeterMode } from '../core/instruments/instruments';
import { exportFile, importFile, Library, openStore, type ProjectMeta } from '../platform/storage';
import { audio } from '../platform/audio';
import { defaultUi, type Settings } from './settings';
import { rt } from './runtime';
import { CHALLENGES } from '../core/academy/challenges';

export type Screen = 'workshop' | 'library' | 'designer' | 'lab' | 'diagnostics' | 'foundry' | 'academy' | 'projects' | 'settings';
export type ToolMode = { t: 'select' } | { t: 'pan' } | { t: 'wire' } | { t: 'place'; kind: string; props?: any } | { t: 'red' } | { t: 'black' } | { t: 'clamp' } | { t: 'thermo' } | { t: 'scope' } | { t: 'logic' };
export interface Toast { id: number; text: string; kind: 'info' | 'ok' | 'warn' | 'bad' }
interface Snap { circuit: Circuit; customs: Record<string, CustomDef> }
export interface Dialog { title: string; body?: string; fields?: { key: string; label: string; value: string; long?: boolean }[]; ok: string; danger?: boolean; run: (v: Record<string, string>) => void }

export interface Incident { date: string; summary: string; project: string }
interface State {
  ready: boolean; screen: Screen; settings: Settings; metas: ProjectMeta[]; library: Record<string, CustomDef>; storeKind: string;
  project: Project | null; editDef: string | null; sel: Set<string>; undo: Snap[]; redo: Snap[]; dirty: boolean; saved: string | null; clip: Clip | null; tool: ToolMode;
  running: boolean; tick: number; thermal: boolean; focus: Set<string> | null; toasts: Toast[]; dialog: Dialog | null; done: Record<string, string>; tutorial: { id: string; step: number } | null;
  meter: { mode: MeterMode; red: End | null; black: End | null; wire: string | null; thermo: string | null }; insert: Circuit | null; creating: boolean; incidents: Incident[];
}
export const lib: { v: Library | null } = { v: null };
const S0: State = { ready: false, screen: 'workshop', settings: defaultUi(), metas: [], library: {}, storeKind: '', project: null, editDef: null, sel: new Set(), undo: [], redo: [], dirty: false, saved: null, clip: null, tool: { t: 'select' }, running: false, tick: 0, thermal: false, focus: null, toasts: [], dialog: null, done: {}, tutorial: null, meter: { mode: 'V', red: null, black: null, wire: null, thermo: null }, insert: null, creating: false, incidents: [] };
export const useStore = create<State>(() => S0);
const set = useStore.setState, get = useStore.getState;

/** Circuito que se está editando: el del proyecto o el interior de un componente personalizado. */
export const currentCircuit = (s = get()): Circuit | null => (!s.project ? null : s.editDef ? s.project.customs[s.editDef]?.circuit ?? null : s.project.circuit);
let toastId = 0;
export function toast(text: string, kind: Toast['kind'] = 'info') { const id = ++toastId; set(s => ({ toasts: [...s.toasts.slice(-3), { id, text, kind }] })); setTimeout(() => set(s => ({ toasts: s.toasts.filter(t => t.id !== id) })), kind === 'bad' ? 7000 : 4200); }
const now = () => new Date().toISOString();
const log = (p: Project, text: string): Project => { const l = p.log[p.log.length - 1]; if (l && l.text === text && Date.now() - +new Date(l.date) < 6e4) return p; return { ...p, log: [...p.log.slice(-299), { date: now(), text }] }; };
let saveTimer: any = 0, saving: Promise<void> = Promise.resolve();
const touch = () => { set({ dirty: true }); clearTimeout(saveTimer); saveTimer = setTimeout(() => void act.save(true), 1500); };

export const act = {
  async boot() {
    const store = await openStore(); lib.v = new Library(store); const [cfg, library, done, incidents] = await Promise.all([lib.v.json<Partial<Settings>>('settings', {}), lib.v.customs(), lib.v.json<Record<string, string>>('academy', {}), lib.v.json<Incident[]>('incidents', [])]); const d = defaultUi();
    const settings: Settings = { ...d, ...cfg, audio: { ...d.audio, ...cfg.audio }, keys: { ...d.keys, ...cfg.keys }, bench: { ...d.bench, ...cfg.bench }, signals: { ...d.signals, ...cfg.signals } };
    set({ ready: true, settings, library, done, incidents, storeKind: store.kind }); audio.configure(settings.audio); await act.refresh(); if (store.kind === 'memory') toast('Este navegador no permite guardar datos. Exporta tus proyectos antes de cerrar.', 'warn');
  },
  async refresh() { set({ metas: await lib.v!.list() }); },
  go(screen: Screen) { audio.play('click'); const s = get(); set({ screen, tool: { t: 'select' }, focus: null }); if (screen === 'projects' || screen === 'workshop') { if (s.dirty) void act.save(true); void act.refresh(); } },
  setSettings(p: Partial<Settings>) { const settings = { ...get().settings, ...p }; set({ settings }); audio.configure(settings.audio); void lib.v?.putJson('settings', settings); },
  ask(d: Dialog) { set({ dialog: d }); },

  /* ---------- Proyectos ---------- */
  async create(name: string, extra: Partial<Project> = {}, screen: Screen = 'designer') { await act.save(true); const base = newProject(name), p = { ...base, settings: { ...base.settings, speed: get().settings.speed }, ...extra }; act.adopt(p); set({ screen, dirty: true }); await act.save(true); return p; },
  adopt(p: Project) { rt.close(); set({ project: p, editDef: null, sel: new Set(), undo: [], redo: [], dirty: false, saved: p.updated, tool: { t: 'select' }, meter: { ...S0.meter }, focus: null, insert: null, running: get().settings.autostart }); rt.open(p); },
  async open(id: string, screen: Screen = 'designer') { try { await act.save(true); const { project, warnings } = await lib.v!.load(id); act.adopt(project); set({ screen }); audio.play('power'); if (warnings.length) toast(`Se abrió con ${warnings.length} avisos: ${warnings[0]}`, 'warn'); } catch (e) { toast((e as Error).message, 'bad'); } },
  save(auto = false): Promise<void> { return (saving = saving.then(async () => { const s = get(); if (!s.project || (auto && !s.dirty)) return; clearTimeout(saveTimer); const p: Project = { ...s.project, updated: now(), sim: s.editDef ? s.project.sim : rt.snapshot() }; set({ project: p }); try { await lib.v!.save(p); /* Si se ha editado mientras se escribía, sigue pendiente. */ const q = get().project; if (q?.id === p.id) { if (q === p) set({ dirty: false }); else touch(); } set({ saved: p.updated }); void act.refresh(); if (!auto) { toast('Proyecto guardado', 'ok'); audio.play('click'); } } catch (e) { set({ dirty: true }); toast(`No se pudo guardar: ${(e as Error).message}. Exporta el proyecto para no perderlo.`, 'bad'); } })); },
  meta(p: Partial<Pick<Project, 'name' | 'description' | 'tags' | 'folder' | 'template' | 'program' | 'probes'>>) { const s = get(); if (!s.project) return; set({ project: { ...s.project, ...p } }); touch(); },
  async editMeta(id: string, p: Partial<Pick<Project, 'name' | 'description' | 'tags' | 'folder' | 'template'>>) { const s = get(); if (s.project?.id === id) { act.meta(p); await act.save(true); } else { const { project } = await lib.v!.load(id); await lib.v!.save({ ...project, ...p, updated: now() }); } await act.refresh(); },
  async duplicate(id: string, asTemplate?: boolean) { await act.save(true); const { project } = await lib.v!.load(id), t = now(), fresh = project.template && !asTemplate; const p: Project = { ...project, id: uid('p'), name: asTemplate ? project.name : fresh ? project.name : project.name + ' (copia)', template: !!asTemplate, created: t, updated: t, log: [{ date: t, text: `${asTemplate ? 'Plantilla creada' : 'Copiado'} desde «${project.name}»` }], versions: asTemplate ? [] : project.versions }; await lib.v!.save(p); await act.refresh(); toast(asTemplate ? 'Plantilla creada' : 'Proyecto duplicado', 'ok'); return p.id; },
  async remove(id: string) { if (get().project?.id === id) { rt.close(); set({ project: null, running: false, dirty: false }); } await lib.v!.remove(id); await act.refresh(); toast('Proyecto eliminado'); },
  async exportProject(id: string) { try { await act.save(true); const { project } = await lib.v!.load(id); const r = await exportFile(project.name.replace(/[^\p{L}\p{N}_-]+/gu, '_') + '.foundry', serialize(project)); if (r === 'copied') toast('Este visor no permite descargar. El proyecto se ha copiado: pégalo en un archivo .foundry.'); else if (r) toast('Proyecto exportado', 'ok'); } catch (e) { toast((e as Error).message, 'bad'); } },
  async importProject() { try { const f = await importFile(); if (!f) return; const { project, warnings } = parse(f.text); if (get().metas.some(m => m.id === project.id)) { project.id = uid('p'); project.name += ' (importado)'; } project.updated = now(); await lib.v!.save(project); await act.refresh(); toast(warnings.length ? `Importado con ${warnings.length} avisos: ${warnings[0]}` : `«${project.name}» importado`, warnings.length ? 'warn' : 'ok'); } catch (e) { toast(e instanceof FormatError ? e.message : `No se pudo importar: ${(e as Error).message}`, 'bad'); } },
  version(name: string) { const s = get(), p = s.project; if (!p) return; const v = { id: uid('v'), name: name || `Versión ${p.versions.length + 1}`, date: now(), circuit: p.circuit, customs: p.customs, damage: structuredClone(p.damage), program: p.program }; set({ project: log({ ...p, versions: [...p.versions, v].slice(-40) }, `Versión guardada: ${v.name}`) }); touch(); toast('Versión guardada', 'ok'); },
  restoreVersion(id: string) { const s = get(), p = s.project, v = p?.versions.find(x => x.id === id); if (!p || !v) return; const back = { id: uid('v'), name: `Antes de volver a «${v.name}»`, date: now(), circuit: p.circuit, customs: p.customs, damage: structuredClone(p.damage), program: p.program }; const np = log({ ...p, circuit: v.circuit, customs: v.customs, damage: structuredClone(v.damage), program: v.program ?? p.program, versions: [...p.versions, back].slice(-40), sim: undefined }, `Restaurada la versión: ${v.name}`); act.adopt(np); touch(); toast(`Restaurada «${v.name}»`, 'ok'); },
  removeVersion(id: string) { const p = get().project; if (p) { set({ project: { ...p, versions: p.versions.filter(v => v.id !== id) } }); touch(); } },

  /* ---------- Edición ---------- */
  /** Sustituye el circuito actual y registra el cambio para poder deshacerlo. */
  edit(circuit: Circuit, text: string, o: { undo?: boolean; sel?: Set<string>; customs?: Record<string, CustomDef>; base?: Circuit } = {}) {
    const s = get(), p = s.project; if (!p) return; const cur = currentCircuit(s)!, customs = o.customs ?? p.customs; if (circuit === cur && customs === p.customs && !o.base) return;
    const before: Snap = { circuit: s.editDef ? p.circuit : o.base ?? p.circuit, customs: s.editDef && o.base ? { ...p.customs, [s.editDef]: { ...p.customs[s.editDef], circuit: o.base } } : p.customs };
    const np = s.editDef ? { ...p, customs: { ...customs, [s.editDef]: { ...customs[s.editDef], circuit, updated: now() } } } : { ...p, circuit, customs };
    set({ project: log(np, text), ...(o.undo === false ? {} : { undo: [...s.undo.slice(-99), before], redo: [] }), ...(o.sel ? { sel: o.sel } : {}) }); rt.sync(); touch();
  },
  /** Vista previa durante un arrastre: no crea historial ni guarda. */
  preview(circuit: Circuit) { const s = get(), p = s.project; if (!p) return; set({ project: s.editDef ? { ...p, customs: { ...p.customs, [s.editDef]: { ...p.customs[s.editDef], circuit } } } : { ...p, circuit } }); },
  undo() { const s = get(), u = s.undo[s.undo.length - 1]; if (!u || !s.project) return; act.jump(u); set({ undo: s.undo.slice(0, -1), redo: [...s.redo, { circuit: s.project.circuit, customs: s.project.customs }] }); },
  redo() { const s = get(), u = s.redo[s.redo.length - 1]; if (!u || !s.project) return; act.jump(u); set({ redo: s.redo.slice(0, -1), undo: [...s.undo, { circuit: s.project.circuit, customs: s.project.customs }] }); },
  jump(u: Snap) { const s = get(); set({ project: { ...s.project!, ...u }, editDef: s.editDef && u.customs[s.editDef] ? s.editDef : null, sel: new Set() }); audio.play('click'); rt.sync(); touch(); },
  select(sel: Set<string>) { set({ sel }); },
  /** Cambia propiedades. Si no alteran la forma, se aplican en caliente sin rehacer la simulación. */
  setProps(id: string, patch: Record<string, any>, o: { undo?: boolean; quiet?: boolean } = {}) {
    const s = get(), c = currentCircuit(s), k = c?.comps[id]; if (!c || !k || !s.project) return; const nk = { ...k, props: { ...k.props, ...patch } }, pins = (x: typeof k) => JSON.stringify(compShape(x, s.project!.customs)), same = pins(k) === pins(nk) && !['data', 'isa', 'init', 'type', 'power'].some(q => q in patch && k.kind !== 'rom');
    if (same) { const nc = { ...c, comps: { ...c.comps, [id]: nk } }; rt.sim?.setProps(id, patch); rt.adoptSig(nc); act.edit(nc, 'Propiedades modificadas', { undo: o.undo ?? true }); } else { const comps = { ...c.comps, [id]: nk }, names = new Set(compShape(nk, s.project.customs).pins.map(q => q.name)), gone = (e: End) => e.c === id && !names.has(e.t); act.edit({ comps, wires: Object.fromEntries(Object.entries(c.wires).filter(([, w]) => !gone(w.a) && !gone(w.b))) }, 'Propiedades modificadas', { undo: o.undo ?? true }); }
  },
  /** Estado momentáneo (pulsador, tecla): no se guarda en el proyecto. */
  press(id: string, patch: Record<string, any>) { rt.sim?.setProps(id, patch); },
  relabel(id: string, label: string) { const c = currentCircuit(); if (!c) return; if (c.comps[id]) act.edit({ ...c, comps: { ...c.comps, [id]: { ...c.comps[id], label: label || undefined } } }, 'Etiqueta cambiada'); else if (c.wires[id]) act.edit({ ...c, wires: { ...c.wires, [id]: { ...c.wires[id], label: label || undefined } } }, 'Etiqueta cambiada'); },
  copySel() { const s = get(), c = currentCircuit(s); if (!c || !s.sel.size) return; const clip = copy(c, s.sel, s.project!.customs); if (Object.keys(clip.circuit.comps).length) { set({ clip }); toast(`${Object.keys(clip.circuit.comps).length} componentes copiados`); } },
  pasteClip(clip = get().clip, dx = 3, dy = 3, text = 'Componentes pegados') { const s = get(), c = currentCircuit(s); if (!c || !clip) return; const cycles = s.editDef && (clip.customs[s.editDef] || usesCustom(clip.circuit, s.editDef, { ...s.project!.customs, ...clip.customs })); if (cycles) { toast('Un componente no puede contenerse a sí mismo', 'bad'); return; } const r = paste(c, clip.circuit, dx, dy); act.edit(r.circuit, text, { sel: r.ids, customs: { ...clip.customs, ...s.project!.customs } }); audio.play('place'); },

  /* ---------- Componentes personalizados ---------- */
  makeCustom(meta: { name: string; desc: string; icon: string; color: string }) { const s = get(), c = currentCircuit(s); if (!c || !s.project) return false; const r = createCustom(c, s.sel, s.project.customs, meta); if ('error' in r) { toast(r.error, 'bad'); audio.play('error'); return false; } act.edit(r.circuit, `Componente creado: ${meta.name}`, { sel: new Set([r.instance]), customs: { ...s.project.customs, [r.def.id]: r.def } }); act.publish(r.def.id); audio.play('repair'); toast(`${meta.name} está en tu biblioteca`, 'ok'); return true; },
  /** Copia una definición, con todo lo que necesita, a la biblioteca personal. */
  publish(id: string) { const s = get(), all = s.project!.customs, need: Record<string, CustomDef> = {}; const dig = (d: string) => { if (need[d] || !all[d]) return; need[d] = all[d]; for (const k of Object.values(all[d].circuit.comps)) if (isCustom(k.kind)) dig(k.kind.slice(7)); }; dig(id); const library = { ...s.library, ...need }; set({ library }); void lib.v!.putJson('customs', library); },
  /** Cambia la ficha de un componente de la biblioteca que no está en el proyecto abierto. */
  saveDef(d: CustomDef) { const library = { ...get().library, [d.id]: { ...d, updated: now() } }; set({ library }); void lib.v!.putJson('customs', library); },
  unpublish(id: string) { const { [id]: _d, ...library } = get().library; set({ library }); void lib.v!.putJson('customs', library); },
  /** Asegura que el proyecto tiene la definición antes de colocar una instancia. */
  importDef(id: string) { const s = get(), p = s.project; if (!p || p.customs[id]) return; const need: Record<string, CustomDef> = {}; const dig = (d: string) => { if (need[d] || !s.library[d]) return; need[d] = s.library[d]; for (const k of Object.values(s.library[d].circuit.comps)) if (isCustom(k.kind)) dig(k.kind.slice(7)); }; dig(id); set({ project: { ...p, customs: { ...need, ...p.customs } } }); },
  editInner(id: string | null) { const s = get(); if (!s.project) return; if (id && s.dirty) void act.save(true); if (!id && s.editDef && s.library[s.editDef]) act.publish(s.editDef); set({ editDef: id, sel: new Set(), tool: { t: 'select' } }); rt.sync(true); },
  defMeta(id: string, m: Partial<CustomDef>) { const p = get().project; if (!p?.customs[id]) return; const customs = { ...p.customs, [id]: { ...p.customs[id], ...m, updated: now() } }; set({ project: { ...p, customs } }); if (get().library[id]) act.publish(id); rt.sync(true); touch(); },
  expand(id: string) { const s = get(), c = currentCircuit(s); if (c) act.edit(expandCustom(c, id, s.project!.customs), 'Componente expandido', { sel: new Set() }); },

  /* ---------- Averías ---------- */
  repair(key: string, kind: string, tool: Tool) { const s = get(), p = s.project; if (!p || s.editDef) return; const keys = isCustom(kind) ? Object.keys(p.damage).filter(k => k.startsWith(key + '/')) : [key]; let n = 0; for (const k of keys) { const ck = isCustom(kind) ? rt.sim?.nl.byPath.get(k)?.kind ?? kind : kind; if (repair(p.damage, p.accidents, k, ck, tool, now())) { rt.sim?.refreshHealth(k); n++; } } if (!n) return; set({ project: log({ ...p }, `Reparación: ${rt.nameOf(key)}`) }); audio.play('repair'); touch(); if (key.startsWith('w:')) rt.sync(true); },
  repairAll() { const p = get().project; if (!p) return; const ks = Object.keys(p.damage); for (const k of ks) { const kind = k.startsWith('w:') ? 'wire' : rt.sim?.nl.byPath.get(k)?.kind ?? 'x'; repair(p.damage, p.accidents, k, kind, kind === 'wire' ? 'wire' : kind === 'fuse' ? 'fuse' : 'replace', now()); if (p.damage[k]) repair(p.damage, p.accidents, k, kind, 'clean', now()); delete p.damage[k]; } set({ project: log({ ...p }, 'Circuito restaurado por completo') }); rt.sync(true); audio.play('repair'); toast(`${ks.length} piezas restauradas. El historial de accidentes se conserva.`, 'ok'); touch(); },
  /** Registro general de averías del taller, independiente de los proyectos. */
  incident(summary: string) { const s = get(); if (!s.project || s.editDef) return; const incidents = [{ date: now(), summary, project: s.project.id }, ...s.incidents].slice(0, 30); set({ incidents }); void lib.v?.putJson('incidents', incidents); },
  accident() { const s = get(); if (!s.editDef) { set({ project: { ...s.project! } }); touch(); } },
  clearHistory() { const p = get().project; if (p) { p.accidents.length = 0; set({ project: log({ ...p }, 'Historial de accidentes archivado') }); touch(); } },

  /* ---------- Simulación ---------- */
  play(on = !get().running) { set({ running: on }); audio.play(on ? 'power' : 'powerOff'); },
  sim(p: Partial<SimSettings>) { const s = get(); if (!s.project) return; set({ project: { ...s.project, settings: { ...s.project.settings, ...p } } }); if (Object.keys(p).some(k => k !== 'speed')) rt.sync(true); touch(); },
  probes(probes: ProbeDef[]) { act.meta({ probes }); rt.attach(); },
  tutor(id: string | null) { set({ tutorial: id ? { id, step: 0 } : null }); },
  finish(id: string) { const done = { ...get().done, [id]: now() }; set({ done }); void lib.v!.putJson('academy', done); audio.play('success'); },
  startChallenge(id: string) { const ch = CHALLENGES.find(c => c.id === id)!, st = ch.start(); return act.create(ch.title, { circuit: st.circuit, damage: st.damage ?? {}, challenge: id, folder: 'Academy', ...(st.program ? { program: { source: st.program } } : {}) }, st.program ? 'foundry' : 'designer'); },
};
