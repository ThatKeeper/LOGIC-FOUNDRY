import { Simulator, type Fx } from '../core/sim/simulator';
import type { Circuit, Project } from '../core/project/model';
import { defOf } from '../core/project/model';
import { audio } from '../platform/audio';
import { act, currentCircuit, toast, useStore } from './store';

export const SPEEDS: [number, string][] = [[1e-8, '10 ns/s'], [1e-7, '100 ns/s'], [1e-6, '1 µs/s'], [1e-5, '10 µs/s'], [1e-4, '0,1 ms/s'], [1e-3, '1 ms/s'], [1e-2, '10 ms/s'], [0.1, '×0,1'], [0.25, '×0,25'], [0.5, '×0,5'], [1, '×1'], [2, '×2'], [5, '×5'], [20, '×20']];
type Shot = ReturnType<Simulator['snapshot']>;

/** Puente entre React y el motor: mantiene vivo el simulador, reparte el tiempo de cada fotograma y emite sonido. */
class Runtime {
  sim: Simulator | null = null; fx: Fx[] = []; history: Shot[] = []; real = 0;
  private sig = ''; private raf = 0; private last = 0; private lastTick = 0; private lastShot = 0; private lastSound = 0; private scratch: Project['damage'] = {}; private logged = new Set<string>(); private acc = { sim: 0, real: 0 };

  private signature(c: Circuit) { const cs = Object.values(c.comps), pos = cs.some(k => k.kind === 'fan-e'); return cs.map(k => k.id + k.kind + JSON.stringify(k.props) + (k.label ?? '') + (pos ? k.x + ',' + k.y : '')).join('|') + '#' + Object.values(c.wires).map(w => w.id + w.a.c + w.a.t + w.b.c + w.b.t + (w.label ?? '') + (w.imax ?? '')).join('|'); }
  /** Declara que el motor ya refleja este circuito (cambio aplicado en caliente). */
  adoptSig(c: Circuit) { this.sig = this.signature(c); }
  open(p: Project) { this.sync(true, true); if (p.sim && this.sim) this.sim.restore(p.sim); if (!this.raf) { this.last = performance.now(); this.raf = requestAnimationFrame(this.frame); } }
  close() { this.sim = null; this.sig = ''; this.history = []; this.fx = []; audio.setTones(new Map()); audio.setFan(0); }
  /** Rehace el simulador si el circuito cambió de verdad (mover piezas no cuenta). */
  sync(force = false, fresh = false) {
    const s = useStore.getState(), p = s.project, c = currentCircuit(s); if (!p || !c) { this.close(); return; } const sig = this.signature(c); if (!force && sig === this.sig) return; this.sig = sig; const inner = !!s.editDef; if (force) this.scratch = {};
    const prev = fresh || !this.sim || (this.sim.input.damage !== p.damage && !inner) || (inner && this.sim.input.damage === p.damage) ? undefined : this.sim;
    this.sim = new Simulator({ circuit: c, customs: p.customs, damage: inner ? this.scratch : p.damage, settings: p.settings }, prev); if (!prev) this.sim.accidents = inner ? [] : p.accidents;
    if (prev) this.sim.traces = prev.traces; this.history = []; this.attach();
    this.sim.onAccident = (a, isNew) => { if (!a.date) a.date = new Date().toISOString(); if (isNew || a.stage >= 5) { if (a.consequences.length === 0) toast(a.summary, a.stage >= 5 ? 'bad' : 'warn'); } if (a.stage >= 5 && !this.logged.has(a.id)) { this.logged.add(a.id); act.incident(a.summary); } act.accident(); };
  }
  attach() { const m = this.sim, p = useStore.getState().project; if (!m || !p) return; m.clearWatches(); const ids = new Set(p.probes.map(q => q.id)); for (const k of [...m.traces.keys()]) if (!ids.has(k)) m.traces.delete(k); for (const q of p.probes) { if (q.kind === 'net') { const n = m.nodeOf(q.c, q.t!); if (q.tool === 'logic') m.watchLogic(q.id, n); else m.watchVoltage(q.id, n); } else if (q.kind === 'wire') m.watch(q.id, () => m.wire(q.c)?.i ?? 0); } }
  reset() { const s = useStore.getState(); if (!s.project) return; this.sync(true, true); audio.play('click'); }
  snapshot() { return this.sim?.snapshot(); }
  private shot() { if (!this.sim) return; const l = this.history[this.history.length - 1]; if (l && l.engine.time === this.sim.time) return; this.history.push(this.sim.snapshot()); if (this.history.length > 80) this.history.shift(); }
  step(kind: 'event' | 'clock' | 'ms' = 'event') { const m = this.sim; if (!m) return; useStore.setState({ running: false }); this.shot(); if (kind === 'event') m.stepEvent(); else if (kind === 'ms') m.advance(1e6); else this.clockStep(m); this.after(); }
  /** Avanza hasta el siguiente flanco del primer reloj en marcha. */
  private clockStep(m: Simulator) { const c = m.nl.comps.find(k => k.kind === 'clock' && k.props.run); if (!c) { m.advance(1e6); return; } const v = m.unitState(c.path).v, hz = c.props.hz; for (let i = 0; i < 4000 && m.unitState(c.path).v === v; i++) m.advance(Math.max(1, 1e9 / hz / 200)); m.advance(Math.min(2000, 1e9 / hz / 20)); }
  /** Ejecuta ciclos de reloj hasta que la unidad de control vuelve al primer paso. */
  instruction(control: string) { const m = this.sim; if (!m) return; useStore.setState({ running: false }); this.shot(); let left = false; for (let i = 0; i < 40; i++) { this.clockStep(m); const s = m.unitState(control); if (!s || s.halt) break; if (s.t !== 0) left = true; else if (left) break; } this.after(); }
  back() { const m = this.sim; if (!m) return; useStore.setState({ running: false }); let s = this.history.pop(); while (s && s.engine.time >= m.time) s = this.history.pop(); if (s) m.restore(s); else toast('No hay estados anteriores guardados'); this.after(); }
  seek(i: number) { const m = this.sim, s = this.history[i]; if (!m || !s) return; useStore.setState({ running: false }); this.shot(); m.restore(s); this.after(); }
  private after() { this.drain(); useStore.setState(s => ({ tick: s.tick + 1 })); }
  private drain() { const m = this.sim; if (!m) return; for (const f of m.fx) { this.fx.push(f); audio.play(f.type === 'smoke' ? 'fizz' : f.type); } m.fx.length = 0; if (this.fx.length > 60) this.fx.splice(0, this.fx.length - 60); }
  nameOf(key: string) { const w = key.startsWith('w:'); if (w) { const x = this.sim?.nl.wireByPath.get(key.slice(2)); return x?.label ? `Cable ${x.label}` : 'Cable'; } const c = currentCircuit()?.comps[key]; return c ? c.label || defOf(c.kind, useStore.getState().project!.customs)?.name || c.kind : this.sim?.nl.byPath.get(key)?.name ?? 'Componente'; }

  private frame = (t: number) => {
    this.raf = requestAnimationFrame(this.frame); const dt = Math.min(60, t - this.last); this.last = t; const s = useStore.getState(), m = this.sim; if (!m || !s.project) return;
    if (s.running) {
      if (t - this.lastShot > (m.nl.comps.length > 2000 ? 2000 : 400)) { this.lastShot = t; this.shot(); }
      const want = (dt / 1000) * s.project.settings.speed * 1e9, target = m.time + want, t0 = performance.now(), before = m.time, lim = s.settings.perf ? 6 : 11;
      while (m.time < target && performance.now() - t0 < lim) m.runTo(Math.min(target, m.time + Math.max(want / 8, 1)), 4000);
      this.acc.sim += m.time - before; this.acc.real += want; if (this.acc.real >= want * 30) { this.real = this.acc.sim / this.acc.real; this.acc = { sim: 0, real: 0 }; }
      this.drain();
    }
    if (t - this.lastSound > 90) { this.lastSound = t; this.sounds(m, s.running); }
    if (t - this.lastTick > (s.settings.perf ? 300 : 130)) { this.lastTick = t; useStore.setState(q => ({ tick: q.tick + 1 })); }
  };
  private sounds(m: Simulator, on: boolean) { const w = new Map<string, number>(); let fan = 0; if (on) for (const c of m.nl.comps) { if (c.kind === 'buzzer') { const l = m.logic(c.node[0]); if (l.a && !l.b && !m.health[c.path]?.failMode) w.set(c.path, c.props.tone); } else if (c.kind === 'buzzer-e') { const e = m.ecomp(c.path); if (e && e.i * 400 > 3) w.set(c.path, 1700); } else if (c.kind === 'fan-e' || c.kind === 'motor-e') fan += Math.abs(m.ecomp(c.path)?.st.u ?? 0) * (c.kind === 'fan-e' ? 0.6 : 0.4); } audio.setTones(w); audio.setFan(fan); }
}
export const rt = new Runtime();
