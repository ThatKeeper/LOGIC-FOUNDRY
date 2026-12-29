import type { CustomDef, Project } from '../core/project/model';
import { parse, serialize } from '../core/project/format';

/** Ficha ligera para listar sin cargar cada proyecto entero. */
export interface ProjectMeta { id: string; name: string; description: string; tags: string[]; folder: string; template: boolean; updated: string; created: string; comps: number; accidents: number; damaged: number; challenge?: string }
export const metaOf = (p: Project): ProjectMeta => ({ id: p.id, name: p.name, description: p.description, tags: p.tags, folder: p.folder, template: p.template, updated: p.updated, created: p.created, comps: Object.values(p.circuit.comps).filter(c => c.kind !== 'junction' && c.kind !== 'label').length, accidents: p.accidents.length, damaged: Object.values(p.damage).filter(h => h.failMode).length, challenge: p.challenge });

/** Almacén clave-valor de textos. Cada plataforma aporta su implementación. */
export interface Store { kind: 'tauri' | 'indexeddb' | 'memory'; get(ns: string, key: string): Promise<string | null>; put(ns: string, key: string, v: string): Promise<void>; del(ns: string, key: string): Promise<void>; keys(ns: string): Promise<string[]> }

class MemoryStore implements Store {
  kind = 'memory' as const; private m = new Map<string, string>();
  async get(n: string, k: string) { return this.m.get(n + '/' + k) ?? null; } async put(n: string, k: string, v: string) { this.m.set(n + '/' + k, v); } async del(n: string, k: string) { this.m.delete(n + '/' + k); }
  async keys(n: string) { return [...this.m.keys()].filter(k => k.startsWith(n + '/')).map(k => k.slice(n.length + 1)); }
}
class IdbStore implements Store {
  kind = 'indexeddb' as const; constructor(private db: IDBDatabase) {}
  static open(): Promise<IdbStore> { return new Promise((ok, no) => { const r = indexedDB.open('logic-foundry', 1); r.onupgradeneeded = () => r.result.createObjectStore('kv'); r.onsuccess = () => ok(new IdbStore(r.result)); r.onerror = () => no(r.error); r.onblocked = () => no(new Error('bloqueado')); }); }
  private run<T>(mode: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> { return new Promise((ok, no) => { const t = this.db.transaction('kv', mode), q = f(t.objectStore('kv')); if (mode === 'readonly') q.onsuccess = () => ok(q.result); else t.oncomplete = () => ok(q.result); t.onerror = () => no(t.error); t.onabort = () => no(t.error); }); }
  async get(n: string, k: string) { return ((await this.run('readonly', s => s.get(n + '/' + k))) as string) ?? null; } async put(n: string, k: string, v: string) { await this.run('readwrite', s => s.put(v, n + '/' + k)); } async del(n: string, k: string) { await this.run('readwrite', s => s.delete(n + '/' + k)); }
  async keys(n: string) { return ((await this.run('readonly', s => s.getAllKeys(IDBKeyRange.bound(n + '/', n + '/\uffff')))) as string[]).map(k => k.slice(n.length + 1)); }
}
export const isTauri = () => '__TAURI_INTERNALS__' in globalThis;
const invoke = async <T,>(cmd: string, args: any): Promise<T> => (await import('@tauri-apps/api/core')).invoke<T>(cmd, args);
/** En escritorio, cada elemento es un archivo dentro de la carpeta de datos de la aplicación (ver src-tauri/src/lib.rs). */
class TauriStore implements Store {
  kind = 'tauri' as const; get(ns: string, key: string) { return invoke<string | null>('store_get', { ns, key }); } put(ns: string, key: string, value: string) { return invoke<void>('store_put', { ns, key, value }); } del(ns: string, key: string) { return invoke<void>('store_delete', { ns, key }); } keys(ns: string) { return invoke<string[]>('store_keys', { ns }); }
}
export async function openStore(): Promise<Store> { if (isTauri()) return new TauriStore(); try { return await IdbStore.open(); } catch { return new MemoryStore(); } }

export class Library {
  constructor(readonly store: Store) {}
  async list(): Promise<ProjectMeta[]> { const ks = await this.store.keys('meta'), r = await Promise.all(ks.map(async k => { try { return JSON.parse((await this.store.get('meta', k))!) as ProjectMeta; } catch { return null; } })); return r.filter((m): m is ProjectMeta => !!m).sort((a, b) => (a.updated < b.updated ? 1 : -1)); }
  async load(id: string) { const t = await this.store.get('project', id); if (!t) throw new Error('El proyecto ya no existe'); return parse(t); }
  async save(p: Project) { await this.store.put('project', p.id, serialize(p)); await this.store.put('meta', p.id, JSON.stringify(metaOf(p))); }
  async remove(id: string) { await this.store.del('project', id); await this.store.del('meta', id); }
  async json<T>(key: string, def: T): Promise<T> { try { const t = await this.store.get('app', key); return t ? JSON.parse(t) : def; } catch { return def; } }
  putJson(key: string, v: unknown) { return this.store.put('app', key, JSON.stringify(v)); }
  customs() { return this.json<Record<string, CustomDef>>('customs', {}); }
}

/** Guarda un archivo donde elija el usuario. Devuelve false si cancela y 'copied' si el visor no permite descargas y se ha copiado al portapapeles. */
export async function exportFile(name: string, text: string): Promise<boolean | 'copied'> {
  if (isTauri()) { const { save } = await import('@tauri-apps/plugin-dialog'), path = await save({ defaultPath: name, filters: [{ name: 'Logic Foundry', extensions: ['foundry', 'json'] }] }); if (!path) return false; await invoke('export_file', { path, contents: text }); return true; }
  if (window.self !== window.top) { await navigator.clipboard.writeText(text); return 'copied'; }
  const u = URL.createObjectURL(new Blob([text], { type: 'application/json' })), a = document.createElement('a'); a.href = u; a.download = name; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 1000); return true;
}
export async function importFile(): Promise<{ name: string; text: string } | null> {
  if (isTauri()) { const { open } = await import('@tauri-apps/plugin-dialog'), path = await open({ multiple: false, filters: [{ name: 'Logic Foundry', extensions: ['foundry', 'json'] }] }); if (typeof path !== 'string') return null; return { name: path, text: await invoke<string>('import_file', { path }) }; }
  return new Promise(ok => { const i = document.createElement('input'); i.type = 'file'; i.accept = '.foundry,.json'; i.onchange = async () => { const f = i.files?.[0]; ok(f ? { name: f.name, text: await f.text() } : null); }; i.oncancel = () => ok(null); i.click(); });
}
