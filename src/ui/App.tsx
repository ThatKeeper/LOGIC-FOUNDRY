import { Component, useEffect, useLayoutEffect, type ReactNode } from 'react';
import { act, currentCircuit, useStore, type Screen } from './store';
import { DialogHost, Icon, Key, Lamp, Tape } from './kit';
import type { IconName } from './icons';
import { ACTIONS, keyName, THEMES, type Action } from './settings';
import { canvasApi } from './CircuitCanvas';
import { rt } from './runtime';
import { group, remove, rotateComps, ungroup } from '../core/editor/ops';
import { audio } from '../platform/audio';
import { askCustom } from './Inspector';
import { Workshop } from './screens/Workshop';
import { LibraryScreen } from './screens/Library';
import { Designer } from './screens/Designer';
import { Lab } from './screens/Lab';
import { Diagnostics } from './screens/Diagnostics';
import { Foundry } from './screens/Foundry';
import { Academy } from './screens/Academy';
import { Projects } from './screens/Projects';
import { SettingsScreen } from './screens/Settings';

export const SCREENS: [Screen, string, IconName][] = [['workshop', 'Workshop', 'home'], ['library', 'Component Library', 'box'], ['designer', 'Circuit Designer', 'wire'], ['lab', 'Simulation Lab', 'lab'], ['diagnostics', 'Diagnostics', 'meter'], ['foundry', 'Computer Foundry', 'cpu'], ['academy', 'Foundry Academy', 'cap'], ['projects', 'Project Library', 'folder'], ['settings', 'Settings', 'gear']];
const VIEW: Record<Screen, () => any> = { workshop: Workshop, library: LibraryScreen, designer: Designer, lab: Lab, diagnostics: Diagnostics, foundry: Foundry, academy: Academy, projects: Projects, settings: SettingsScreen };
const EDITS: Screen[] = ['designer', 'foundry', 'academy'];

/** Ejecuta una acción con atajo. Devuelve false si no procede en la pantalla actual. */
export function runAction(a: Action): boolean {
  const s = useStore.getState(), c = currentCircuit(s), edit = EDITS.includes(s.screen) && !!c, canvas = !!c && !!document.querySelector('.stage'), sel = s.sel, cs = s.project?.customs ?? {};
  if (a === 'cancel') return canvasApi.cancel(); if (!s.project) return false;
  if (a === 'save') { void act.save(); return true; } if (a === 'undo' || a === 'redo') { if (!edit) return false; act[a](); return true; }
  if (!canvas) return false;
  if (a === 'play') act.play(); else if (a === 'step') rt.step(); else if (a === 'reset') rt.reset(); else if (a === 'fit') canvasApi.fit(); else if (a === 'zoomIn') canvasApi.zoom(1); else if (a === 'zoomOut') canvasApi.zoom(-1); else if (a === 'thermal') useStore.setState({ thermal: !s.thermal }); else if (a === 'copy') act.copySel(); else if (a === 'selectAll') act.select(new Set([...Object.keys(c!.comps), ...Object.keys(c!.wires)]));
  else if (!edit) return false;
  else if (a === 'rotate') { if (!canvasApi.rotateGhost() && sel.size) { act.edit(rotateComps(c!, sel, cs), 'Componentes rotados'); audio.play('click'); } }
  else if (a === 'delete') { if (sel.size) { act.edit(remove(c!, sel), 'Elementos eliminados', { sel: new Set() }); audio.play('cut'); } }
  else if (a === 'cut') { act.copySel(); if (sel.size) act.edit(remove(c!, sel), 'Componentes cortados', { sel: new Set() }); audio.play('cut'); }
  else if (a === 'paste') act.pasteClip(); else if (a === 'duplicate') { if (sel.size) { const old = s.clip; act.copySel(); act.pasteClip(undefined, 3, 3, 'Componentes duplicados'); useStore.setState({ clip: old ?? useStore.getState().clip }); } }
  else if (a === 'group') act.edit(group(c!, sel), 'Componentes agrupados'); else if (a === 'ungroup') act.edit(ungroup(c!, sel), 'Grupo deshecho'); else if (a === 'custom') askCustom();
  return true;
}

/** Un fallo en una sala no arrastra al resto del taller ni al proyecto abierto. */
class Guard extends Component<{ children: ReactNode }, { e: Error | null }> { state = { e: null as Error | null }; static getDerivedStateFromError(e: Error) { return { e }; } render() { return this.state.e ? <div className="noproject"><section className="panel"><header><h2><Tape c="red">Esta sala se ha detenido</Tape></h2></header><div className="body"><p>{this.state.e.message}</p><p className="note">Tu proyecto sigue abierto y guardado.</p><div className="btns"><Key onClick={() => this.setState({ e: null })}>Reintentar</Key></div></div></section></div> : this.props.children; } }
export function App() {
  const s = useStore(q => q.settings), screen = useStore(q => q.screen), project = useStore(q => q.project), dirty = useStore(q => q.dirty), running = useStore(q => q.running), toasts = useStore(q => q.toasts), hurt = useStore(q => q.tick >= 0 && Object.values(q.project?.damage ?? {}).some(h => h.failMode));
  useLayoutEffect(() => { const r = document.documentElement; for (const [k, v] of Object.entries(THEMES[s.theme].vars)) r.style.setProperty(k, v); r.dataset.font = s.font; r.dataset.anim = String(s.anim); r.dataset.perf = String(s.perf); (document.body.style as any).zoom = String(s.uiScale); r.style.setProperty('--ui', String(s.uiScale)); }, [s]);
  useEffect(() => {
    const kd = (e: KeyboardEvent) => { const st = useStore.getState(); if (st.dialog) return; const t = e.target as HTMLElement; if (t.closest('input:not([type=range]),textarea,select')) { if (e.key === 'Escape') t.blur(); return; } const n = keyName(e); if (t.closest('button,[role=button]') && (n === 'Space' || n === 'Enter')) return; const a = (Object.keys(ACTIONS) as Action[]).find(k => st.settings.keys[k] === n) ?? (n === 'Backspace' ? 'delete' : n === '=' ? 'zoomIn' : n === 'Ctrl+Y' ? 'redo' : undefined); if (a && runAction(a)) e.preventDefault(); };
    const bye = () => { const st = useStore.getState(); if (st.dirty) void act.save(true); }, un = () => audio.unlock();
    window.addEventListener('keydown', kd); window.addEventListener('beforeunload', bye); document.addEventListener('visibilitychange', bye); window.addEventListener('pointerdown', un); return () => { window.removeEventListener('keydown', kd); window.removeEventListener('beforeunload', bye); document.removeEventListener('visibilitychange', bye); window.removeEventListener('pointerdown', un); };
  }, []);
  const V = VIEW[screen];
  return <div className={`app nav-${s.side}`}>
    <nav className="rack" aria-label="Secciones"><div className="brand"><b>Logic</b><b>Foundry</b></div>
      {SCREENS.map(([id, name, ic]) => <button key={id} type="button" title={name} className={`module ${screen === id ? 'on' : ''}`} aria-current={screen === id ? 'page' : undefined} onClick={() => act.go(id)}><Lamp on={screen === id} /><Icon n={ic} /><span>{name}</span>{id === 'diagnostics' && hurt && <Lamp on c="bad" blink />}</button>)}
      <div className="plate">{project ? <><strong title={project.name}>{project.name}</strong><span><Lamp on={running} blink />{running ? 'En marcha' : 'En pausa'}</span><span><Lamp on={dirty} c="accent" />{dirty ? 'Cambios sin guardar' : 'Guardado'}</span><Key small icon="save" onClick={() => void act.save()}>Guardar</Key></> : <span>Ningún proyecto abierto</span>}</div>
    </nav>
    <main key={screen} className={`screen s-${screen}`}><Guard><V /></Guard></main>
    <div className="toasts" role="status" aria-live="polite">{toasts.map(t => <button type="button" title="Descartar" key={t.id} className={`toast ${t.kind}`} onClick={() => useStore.setState(q => ({ toasts: q.toasts.filter(x => x.id !== t.id) }))}><Tape c={t.kind === 'bad' ? 'red' : t.kind === 'warn' ? 'amber' : 'black'}>{t.kind === 'bad' ? 'Fallo' : t.kind === 'warn' ? 'Aviso' : t.kind === 'ok' ? 'Hecho' : 'Nota'}</Tape><p>{t.text}</p></button>)}</div>
    <DialogHost />
  </div>;
}
