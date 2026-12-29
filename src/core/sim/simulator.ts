import { LogicEngine, type LogicUnit } from '../logic/engine';
import { ElectricalSolver, type EComp, type EWire } from '../electrical/solver';
import { chipModel, type ChipState } from '../electrical/chip';
import { compile, type FlatComp, type FlatWire, type Netlist } from '../netlist/compile';
import { CHIP, thermalOf, type LimitCheck, type Props, type ThermalSpec } from '../components/types';
import { fanCooling, stepTemperature } from '../thermal/thermal';
import { damageRate, describe, formatQty, healthy, stageOf, worstLimit, type Accident, type Health, type Stage } from '../damage/damage';
import type { Circuit, CustomDef, SimSettings } from '../project/model';

export interface SimInput { circuit: Circuit; customs: Record<string, CustomDef>; damage: Record<string, Health>; settings: SimSettings }
export type FxType = 'spark' | 'smoke' | 'pop' | 'melt' | 'relay' | 'warn';
export interface Fx { type: FxType; path: string; wire: boolean }
/** Serie temporal grabada por un instrumento. b distingue Z/X en señales lógicas. */
export interface Trace { id: string; t: number[]; v: number[]; b: number[] }

interface Thermal { key: string; name: string; spec: ThermalSpec; h: Health; comp?: FlatComp; wire?: FlatWire; e?: EComp; w?: EWire; unit: number; joules: number; contention: number; cool: number; base: number; over: LimitCheck | null; hist: [number, number][]; histAt: number }
const WIRE_R = 0.01, THERMAL_NS = 1e7, TRACE_MAX = 24000;
export const wireSpec = (imax: number): ThermalSpec => { const rth = 45 / (imax * imax * WIRE_R); return { rth, c: 2 / rth, tWarn: 70, tDamage: 105, tFail: 190, tDestroy: 400 }; };
export const wireKey = (path: string) => 'w:' + path;

/**
 * Coordina los motores sin conocer la interfaz:
 * lógico (eventos, ns) -> eléctrico (paso fijo dt y cada cambio de una salida) -> térmico y daños (cada 10 ms simulados).
 * Los pasos están alineados al tiempo simulado, así que el resultado no depende de la velocidad ni de los fotogramas.
 */
export class Simulator {
  readonly nl: Netlist; readonly engine: LogicEngine; readonly solver: ElectricalSolver | null = null;
  readonly health: Record<string, Health>;
  accidents: Accident[] = []; fx: Fx[] = [];
  onAccident: ((a: Accident, isNew: boolean) => void) | null = null;
  readonly thermals = new Map<string, Thermal>();
  solves = 0; lagging = false;
  traces = new Map<string, Trace>();
  readonly electrical: boolean;
  readonly sig: string;
  private unitOf = new Map<number, number>();
  private ecompOf = new Map<number, EComp>(); private ewireOf = new Map<string, EWire>();
  private anodeOf: Int32Array;
  private samples: { drv: number; e: EComp; pin: number; unit: number }[] = [];
  private driveNet = new Map<number, { e: EComp; pin: number }>();
  private dirty = true; private needSolve = true;
  private nextE: number; private nextT: number; private readonly dtNs: number;
  private multi: number[] = [];
  private pendingCons: { a: Accident; at: number; before: Map<EComp, number> }[] = [];
  private seq = 0;
  private watchNet = new Map<number, Trace[]>(); private watchFns: { tr: Trace; f: () => number }[] = [];

  constructor(readonly input: SimInput, prev?: Simulator) {
    this.health = input.damage; this.electrical = input.settings.electrical;
    this.nl = compile(input.circuit, input.customs, p => !!this.health[wireKey(p)]?.failMode);
    const { nl } = this, el = this.electrical;
    this.sig = nl.comps.map(c => c.path + c.kind).join() + '#' + nl.wires.length + el;
    // --- Dominio lógico: las redes analógicas se sustituyen por una red privada por pin
    const netWidth = nl.nets.map(n => n.width), drvNet: number[] = [], units: LogicUnit[] = [], forced: [number, number][] = [];
    const isA = (n: number) => el && nl.nets[nl.nodeNet[n]].analog;
    const anode = this.anodeOf = new Int32Array(nl.nNodes).fill(-1); let nA = 0;
    if (el) for (let i = 0; i < nl.nNodes; i++) if (isA(i)) anode[i] = nA++;
    const ecomps: EComp[] = [], grounds: number[] = [];
    const mk = (c: FlatComp, model: EComp['model'], n: number[], st: any): EComp => { const h = this.health[c.path]; const e: EComp = { comp: c.idx, model, props: c.props, n: Int32Array.from(n), st, i: 0, p: 0, fault: 0, failMode: h?.failMode ?? null, integrity: h?.integrity ?? 1, slots: new Int32Array() }; ecomps.push(e); this.ecompOf.set(c.idx, e); return e; };
    for (const c of nl.comps) {
      if (c.def.electrical) {
        if (el) { const e = mk(c, c.def.electrical, c.node.map(n => anode[n]), c.def.electrical.init?.(c.props) ?? {}); const x = this.health[c.path]?.extra; if (x) Object.assign(e.st, structuredClone(x)); if (c.kind === 'gnd' || c.kind === 'vcc') grounds.push(anode[c.node[0]]); }
        else if (c.kind === 'gnd' || c.kind === 'vcc') { drvNet.push(nl.nodeNet[c.node[0]]); forced.push([drvNet.length - 1, c.kind === 'vcc' ? 1 : 0]); }
      }
      const L = c.def.logic; if (!L) continue;
      const aPins = c.pins.map((p, i) => i).filter(i => isA(c.node[i]));
      let e: EComp | null = null;
      if (aPins.length) {
        const vcc = aPins.findIndex(i => c.pins[i].name === 'VCC' && c.pins[i].dir === 'e'), gnd = aPins.findIndex(i => c.pins[i].name === 'GND' && c.pins[i].dir === 'e');
        const st: ChipState = { pins: aPins.map(i => c.pins[i]), vcc, gnd, a: aPins.map(() => 0), b: aPins.map(() => 1), v: 5, imax: 0, vload: 0, vin: 0 };
        e = mk(c, chipModel, aPins.map(i => anode[c.node[i]]), st);
        if (vcc < 0) aPins.forEach(i => { if (c.pins[i].dir !== 'in') grounds.push(anode[c.node[i]]); });
      }
      const u: LogicUnit = { inNet: new Int32Array(c.pins.length).fill(-1), outDrv: new Int32Array(c.pins.length).fill(-1), widths: Int32Array.from(c.pins, p => p.width), pull: Int32Array.from(c.pins, p => p.pull ?? -1), delay: c.props.delay ?? L.delay, state: L.init?.(c.props) ?? {}, props: c.props, evaluate: L.evaluate, fault: 0, slow: 1, powered: true };
      const ui = units.length; units.push(u); this.unitOf.set(c.idx, ui);
      c.pins.forEach((p, i) => {
        if (p.dir === 'e' || p.dir === 's') return;
        const ai = aPins.indexOf(i), net = nl.nodeNet[c.node[i]];
        if (p.dir !== 'out') { if (ai >= 0) { netWidth.push(1); drvNet.push(netWidth.length - 1); this.samples.push({ drv: drvNet.length - 1, e: e!, pin: ai, unit: ui }); u.inNet[i] = netWidth.length - 1; } else u.inNet[i] = net; }
        if (p.dir !== 'in') { if (ai >= 0) { netWidth.push(1); drvNet.push(netWidth.length - 1); this.driveNet.set(netWidth.length - 1, { e: e!, pin: ai }); } else drvNet.push(net); u.outDrv[i] = drvNet.length - 1; }
      });
    }
    this.engine = new LogicEngine({ units, netWidth: Int32Array.from(netWidth), drvNet: Int32Array.from(drvNet) });
    this.engine.onNet = n => {
      const d = this.driveNet.get(n); if (d) { d.e.st.a[d.pin] = this.engine.netA[n] & 1; d.e.st.b[d.pin] = this.engine.netB[n] & 1; this.dirty = true; }
      const w = this.watchNet.get(n); if (w) for (const t of w) push(t, this.engine.time, this.engine.netA[n], this.engine.netB[n]);
    };
    this.engine.netDrivers.forEach((d, n) => { if (d.length > 1) this.multi.push(n); });
    // --- Dominio eléctrico
    const ewires: EWire[] = [];
    if (nA) {
      for (const w of nl.wires) if (anode[w.a] >= 0) { const h = this.health[wireKey(w.path)], e: EWire = { a: anode[w.a], b: anode[w.b], r: WIRE_R * (1 + 3 * (1 - (h?.integrity ?? 1))), g: 0, i: 0, p: 0, broken: !!h?.failMode, wire: 0, slots: [0, 0, 0, 0] }; ewires.push(e); this.ewireOf.set(w.path, e); }
      this.solver = new ElectricalSolver(nA, ecomps, ewires, grounds);
    }
    // --- Térmico
    const amb = input.settings.ambient, fans = nl.comps.filter(c => c.kind === 'fan-e');
    if (el) {
      const add = (key: string, name: string, spec: ThermalSpec, o: Partial<Thermal>) => { const old = prev?.thermals.get(key); this.thermals.set(key, { key, name, spec, h: this.health[key] ? { ...healthy(amb), ...this.health[key] } : healthy(amb), unit: -1, joules: 0, contention: 0, cool: 1, base: 0, over: null, hist: old?.hist ?? [], histAt: 0, ...o }); const t = this.thermals.get(key)!; if (this.health[key]) this.health[key] = t.h; else if (old) t.h.temp = old.h.temp; };
      for (const c of nl.comps) { const s = thermalOf(c.def, c.props); if (s) { const e = this.ecompOf.get(c.idx), u = this.unitOf.get(c.idx) ?? -1; add(c.path, c.name, s, { comp: c, e, unit: u, base: u >= 0 && !e ? CHIP.vNominal * CHIP.iq : 0 }); } }
      for (const w of nl.wires) { const e = this.ewireOf.get(w.path); if (e) add(wireKey(w.path), w.label ? `Cable ${w.label}` : 'Cable', wireSpec(w.imax), { wire: w, w: e }); }
    }
    this.fans = fans.map(f => ({ f, e: this.ecompOf.get(f.idx)! })).filter(x => x.e);
    for (const t of this.thermals.values()) this.applyFault(t);
    this.dtNs = Math.max(1000, Math.round(input.settings.dt * 1e9));
    // --- Continuidad al editar en marcha: conserva el estado de lo que no ha cambiado
    if (prev) {
      this.engine.time = prev.engine.time; this.accidents = prev.accidents; this.seq = prev.seq;
      for (const c of nl.comps) {
        const o = prev.nl.byPath.get(c.path); if (!o || o.kind !== c.kind || ['width', 'abits', 'sel', 'ways', 'cols', 'rows', 'type'].some(k => o.props[k] !== c.props[k])) continue;
        const u = this.unitOf.get(c.idx), pu = prev.unitOf.get(o.idx); if (u !== undefined && pu !== undefined) { units[u].state = structuredClone(prev.engine.units[pu].state); if ('armed' in units[u].state) units[u].state.armed = false; }
        const e = this.ecompOf.get(c.idx), pe = prev.ecompOf.get(o.idx); if (e && pe && e.model === pe.model && e.model !== chipModel) e.st = structuredClone(pe.st);
      }
    }
    const now = this.engine.time;
    this.nextE = nA ? Math.floor(now / this.dtNs) * this.dtNs + this.dtNs : Infinity;
    this.nextT = el && this.thermals.size ? Math.floor(now / THERMAL_NS) * THERMAL_NS + THERMAL_NS : Infinity;
    for (const [d, v] of forced) this.engine.force(d, v, 0);
    this.engine.start(); this.engine.flush();
    if (this.solver) this.solveNow(1e-9);
  }
  private fans: { f: FlatComp; e: EComp }[] = [];

  get time() { return this.engine.time; }

  /* ---------- Avance ---------- */
  /** Avanza ns nanosegundos simulados. Se detiene antes si agota el presupuesto de eventos. */
  advance(ns: number, budget = Infinity): number { return this.runTo(this.time + ns, budget); }
  runTo(target: number, budget = Infinity): number {
    let used = 0; const en = this.engine;
    this.lagging = false;
    while (en.time < target || en.nextTime <= target) {
      if (used >= budget) { this.lagging = true; break; }
      const t = Math.min(target, this.nextE, this.nextT);
      if (!this.solver) used += en.runUntil(t, budget - used);
      else { while (en.nextTime <= t && used < budget && !this.dirty) used += en.stepEvent(); if (!this.dirty && en.nextTime > t) en.time = Math.max(en.time, t); }
      if (this.dirty && this.solver) { this.solveNow(1e-9); used += 5; continue; }
      if (en.time >= this.nextE && en.nextTime > this.nextE) { this.stepElectrical(); this.nextE += this.dtNs; used += 5; }
      if (en.time >= this.nextT && en.nextTime > this.nextT) { this.stepThermal(THERMAL_NS / 1e9); this.nextT += THERMAL_NS; }
      if (en.time >= target && en.nextTime > target) break;
    }
    return used;
  }
  /** Ejecuta hasta el siguiente suceso (cambio lógico o paso eléctrico). */
  stepEvent() { const t = Math.min(this.engine.nextTime, this.nextE); if (t < Infinity) this.runTo(t); }

  private solveNow(dt: number) {
    const s = this.solver!; this.dirty = false;
    for (const e of s.comps) if (e.st.dt !== undefined) e.st.dt = dt;
    s.solve(); this.solves++; this.needSolve = true;
    this.sampleInputs();
    for (const w of this.watchFns) push(w.tr, this.time, w.f(), 0);
  }
  private sampleInputs() {
    const s = this.solver!, en = this.engine;
    // Alimentación de los chips con pines VCC/GND
    for (const e of s.comps) {
      if (e.model !== chipModel || e.st.vcc < 0) continue;
      const ui = this.unitOf.get(e.comp)!, u = en.units[ui], on = e.st.v >= CHIP.vDead, slow = e.st.v < CHIP.vMin ? 3 : 1;
      e.st.slow = slow;
      if (on !== u.powered) { u.powered = on; const c = this.nl.comps[e.comp]; u.state = c.def.logic!.init?.(c.props) ?? {}; this.refreshSlow(u, e); en.evalUnit(ui); }
      else this.refreshSlow(u, e);
    }
    for (const p of this.samples) {
      const n = p.e.n[p.pin], st = p.e.st as ChipState, rail = st.vcc < 0, g = rail ? 0 : s.x[p.e.n[st.gnd]], V = rail ? CHIP.vNominal : st.v, x = s.x[n] - g;
      if (!s.driven[n] || V < 0.5) en.force(p.drv, 0, 1); else if (x <= 0.3 * V) en.force(p.drv, 0, 0); else if (x >= 0.6 * V) en.force(p.drv, 1, 0); else en.force(p.drv, 1, 1);
    }
    en.flush();
  }
  private refreshSlow(u: LogicUnit, e: EComp) { u.slow = (e.st.slow ?? 1) * (1 + (1 - e.integrity) * 4); }

  private stepElectrical() {
    const s = this.solver!, dt = this.dtNs / 1e9, t = this.nextE / 1e9;
    if (this.needSolve) { for (const e of s.comps) if (e.st.dt !== undefined) e.st.dt = dt; s.solve(); this.solves++; this.needSolve = false; this.sampleInputs(); }
    for (const w of this.watchFns) push(w.tr, this.time, w.f(), 0);
    for (const e of s.comps) if (e.model.step) { const was = e.st.on; if (e.model.step(e, dt, i => s.x[e.n[i]], t)) this.needSolve = true; if (was !== undefined && was !== e.st.on) this.fx.push({ type: 'relay', path: this.nl.comps[e.comp].path, wire: false }); }
    for (const th of this.thermals.values()) if (th.e) th.joules += th.e.p * dt; else if (th.w) th.joules += th.w.p * dt;
  }

  /* ---------- Calor y daños ---------- */
  private stepThermal(dt: number) {
    const amb = this.input.settings.ambient, en = this.engine;
    for (const n of this.multi) if (en.conflict[n]) { let bits = 0; for (let x = en.conflict[n]; x; x &= x - 1) bits++; for (const [c] of this.nl.nets[n]?.terms ?? []) { const t = this.thermals.get(this.nl.comps[c].path); if (t && this.nl.comps[c].pins.some((p, i) => p.dir !== 'in' && this.nl.nodeNet[this.nl.comps[c].node[i]] === n)) t.contention += bits; } }
    for (const t of this.thermals.values()) {
      const p = t.base + t.joules / dt + t.contention * 0.125; const cont = t.contention; t.joules = 0; t.contention = 0;
      if (p < 0.021 && Math.abs(t.h.temp - amb) < 4 && !t.over) { t.h.temp = stepTemperature(t.h.temp, p, amb, t.spec, dt); continue; }
      let cool = 1; if (this.fans.length) { const c = t.comp; if (c) for (const f of this.fans) if (f.f !== c) cool += fanCooling(f.e.st.u, Math.hypot(f.f.x - c.x, f.f.y - c.y), f.f.props.radius); }
      t.cool = cool; t.h.temp = stepTemperature(t.h.temp, t.h.destroyed ? 0 : p, amb, t.spec, dt, cool);
      this.damage(t, dt, cont, p);
      if (this.time >= t.histAt) { t.histAt = this.time + 5e7; t.hist.push([this.time / 1e9, Math.round(t.h.temp * 10) / 10]); if (t.hist.length > 400) t.hist = t.hist.filter((_, i) => i % 2 === 0 || i > 300); }
    }
    for (let i = this.pendingCons.length - 1; i >= 0; i--) if (this.time >= this.pendingCons[i].at) { this.resolveConsequences(this.pendingCons[i]); this.pendingCons.splice(i, 1); }
  }
  limitsOf(t: Thermal, contention = 0, p = 0): LimitCheck[] {
    const s = this.solver, l = t.e && s ? t.e.model.limits?.(t.e, i => s.x[t.e!.n[i]]) ?? [] : [];
    if (t.w) l.push({ param: 'Corriente', value: Math.abs(t.w.i), limit: t.wire!.imax, unit: 'A', cause: 'overcurrent' });
    if (contention) l.push({ param: 'Potencia por salidas enfrentadas', value: p, limit: 0.1, unit: 'W', cause: 'contention' });
    return l;
  }
  private damage(t: Thermal, dt: number, contention: number, p: number) {
    const h = t.h, ls = this.limitsOf(t, contention, p), over = ls.filter(l => l.value > l.limit * 1.0001);
    const worst = over.length ? worstLimit(over, h.temp, t.spec) : null;
    if (worst && (!t.over || worst.value / worst.limit > t.over.value / t.over.limit || worst.param !== t.over.param)) t.over = worst; else if (!worst && h.temp < t.spec.tWarn) t.over = null;
    const before = h.stage;
    if (!h.failMode) {
      const r = damageRate(h.temp, t.spec); if (r) h.integrity = Math.max(0, h.integrity - r * dt);
      if (h.temp > t.spec.tDamage && !t.spec.sacrificial) h.scorch = Math.max(h.scorch, Math.min(0.8, (1 - h.integrity) * 0.8));
      if (h.integrity <= 0) this.fail(t); else if (r) this.applyFault(t);
    }
    h.stage = stageOf(h, t.spec, !!worst);
    if (h.stage > before) {
      if (h.stage === 1 || h.stage === 2) this.fx.push({ type: 'warn', path: t.comp?.path ?? t.wire!.path, wire: !!t.w });
      if (h.stage >= 3) this.report(t, before);
    }
    if (h.integrity < 1 || h.scorch > 0 || h.failMode) this.health[t.key] = h;
  }
  private fail(t: Thermal) {
    const h = t.h, cause = (t.over ?? worstLimit([], h.temp, t.spec)).cause;
    if (t.comp?.kind === 'pcb') {
      const st = t.e!.st; if (!st.burnt.includes(st.row)) st.burnt.push(st.row); h.extra = { burnt: [...st.burnt] }; h.scorch = 1; h.integrity = 0.45;
      if (st.burnt.length >= t.comp.props.rows) { h.failMode = 'open'; h.integrity = 0; }
    } else { h.failMode = t.w ? 'open' : t.e && t.e.model !== chipModel ? t.e.model.failMode?.(cause, t.e) ?? 'open' : 'dead'; h.destroyed = h.temp >= (t.spec.tDestroy ?? Infinity); if (!t.spec.sacrificial) h.scorch = 1; }
    const path = t.comp?.path ?? t.wire!.path;
    this.fx.push({ type: t.spec.sacrificial ? 'melt' : h.destroyed ? 'pop' : 'spark', path, wire: !!t.w }); if (!t.spec.sacrificial) this.fx.push({ type: 'smoke', path, wire: !!t.w });
    const near = this.island(t); this.snapBefore = new Map([...near].filter(e => e !== t.e && e.model !== chipModel).map(e => [e, e.i]));
    this.applyFault(t); this.dirty = !!this.solver;
    if (t.unit >= 0) this.engine.evalUnit(t.unit);
  }
  /** Piezas a las que puede llegar el efecto de una avería: las unidas eléctricamente sin pasar por masa, que mantiene fijo su potencial. */
  private island(t: Thermal): Set<EComp> {
    const seen = new Set<EComp>(), S = this.solver; if (!S) return seen; const gnd = new Set<number>(), at = new Map<number, EComp[]>(), wires = new Map<number, number[]>(), nodes = new Set<number>(), q: number[] = t.e ? [...t.e.n] : t.w ? [t.w.a, t.w.b] : [];
    for (const e of S.comps) { if (this.nl.comps[e.comp].kind === 'gnd') e.n.forEach(n => gnd.add(n)); for (const n of e.n) { const l = at.get(n); if (l) l.push(e); else at.set(n, [e]); } }
    for (const w of S.wires) for (const [a, b] of [[w.a, w.b], [w.b, w.a]]) { const l = wires.get(a); if (l) l.push(b); else wires.set(a, [b]); }
    while (q.length) { const n = q.pop()!; if (nodes.has(n)) continue; nodes.add(n); if (gnd.has(n)) continue; for (const b of wires.get(n) ?? []) q.push(b); for (const e of at.get(n) ?? []) if (!seen.has(e)) { seen.add(e); q.push(...e.n); } }
    return seen;
  }
  private snapBefore = new Map<EComp, number>();
  private applyFault(t: Thermal) {
    const h = t.h;
    if (t.e) { t.e.integrity = Math.max(0.02, h.integrity); t.e.failMode = h.failMode; this.needSolve = true; }
    if (t.w) { t.w.broken = !!h.failMode; t.w.r = WIRE_R * (1 + 3 * (1 - h.integrity)); this.needSolve = true; }
    if (t.unit >= 0) { const u = this.engine.units[t.unit], f = h.failMode ? 2 : h.integrity < 0.5 ? 1 : 0; const ch = u.fault !== f; u.fault = f; u.slow = (t.e?.st.slow ?? 1) * (1 + (1 - h.integrity) * 4); if (ch && this.engine.time > 0) this.engine.evalUnit(t.unit); }
  }
  private report(t: Thermal, before: Stage) {
    const h = t.h, l = t.over ?? worstLimit([], h.temp, t.spec); let a = h.accident ? this.accidents.find(x => x.id === h.accident && !x.repair) : undefined; const isNew = !a;
    if (!a) { a = { id: `a${Math.round(this.time / 1e6).toString(36)}-${(this.seq++).toString(36)}-${t.key}`, path: t.comp?.path ?? t.wire!.path, target: t.w ? 'wire' : 'comp', kind: t.comp?.kind ?? 'wire', name: t.name, t: this.time / 1e9, date: '', stageBefore: before, stage: h.stage, cause: l.cause, param: l.param, value: l.value, limit: l.limit, unit: l.unit, temp: h.temp, failMode: null, summary: '', consequences: [], thermal: [] }; this.accidents.push(a); h.accident = a.id; }
    else if (l.value / l.limit > a.value / a.limit) Object.assign(a, { cause: l.cause, param: l.param, value: l.value, limit: l.limit, unit: l.unit });
    a.stage = h.stage; a.temp = Math.max(a.temp, h.temp); a.failMode = h.failMode; a.summary = describe(t.name, a, h.stage, h.failMode); a.thermal = [...t.hist, [this.time / 1e9, h.temp]];
    this.health[t.key] = h;
    if (h.stage >= 5 || t.comp?.kind === 'pcb') this.pendingCons.push({ a, at: this.time + 5e7, before: this.snapBefore });
    this.onAccident?.(a, isNew);
  }
  private resolveConsequences(p: { a: Accident; before: Map<EComp, number> }) {
    const out: string[] = [];
    for (const [e, was] of p.before) {
      const A = Math.abs(was), B = Math.abs(e.i); if (Math.max(A, B) < 5e-4 || ['gnd', 'ammeter', 'voltmeter', 'siggen'].includes(this.nl.comps[e.comp].kind)) continue;
      const n = this.nl.comps[e.comp].name; if (B < A * 0.1) out.push(`${n} se quedó sin corriente (antes ${formatQty(A, 'A')})`); else if (B < A * 0.6) out.push(`${n}: la corriente bajó de ${formatQty(A, 'A')} a ${formatQty(B, 'A')}`); else if (B > A * 1.5) out.push(`${n}: la corriente subió de ${formatQty(A, 'A')} a ${formatQty(B, 'A')}`);
    }
    const c = this.nl.byPath.get(p.a.path); if (c && this.unitOf.has(c.idx)) { const s = new Set<string>(); c.pins.forEach((q, i) => { if (q.dir === 'out' || q.dir === 'io') for (const [k] of this.nl.nets[this.nl.nodeNet[c.node[i]]].terms) if (k !== c.idx) s.add(this.nl.comps[k].name); }); if (s.size) out.push(`Sus salidas quedaron desconectadas; afecta a ${[...s].slice(0, 4).join(', ')}`); }
    p.a.consequences = out.length ? out.slice(0, 8) : ['El resto del circuito siguió igual']; this.onAccident?.(p.a, false);
  }

  /* ---------- Interacción ---------- */
  /** Cambia propiedades que no alteran la forma del componente. */
  setProps(path: string, patch: Props) {
    const c = this.nl.byPath.get(path); if (!c) return;
    Object.assign(c.props, patch);
    const u = this.unitOf.get(c.idx);
    if (u !== undefined) { const x = this.engine.units[u]; if (x.state && 'armed' in x.state && ('hz' in patch || 'run' in patch || 'duty' in patch)) x.state.armed = false; if ('delay' in patch) x.delay = patch.delay; this.engine.evalUnit(u); }
    if (this.ecompOf.has(c.idx)) { const e = this.ecompOf.get(c.idx)!; if (c.kind === 'battery' && 'charge' in patch) e.st.soc = patch.charge / 100; this.dirty = !!this.solver; const s = thermalOf(c.def, c.props), t = this.thermals.get(path); if (s && t) t.spec = s; }
  }
  /** Relee la salud de un elemento tras una reparación. */
  refreshHealth(key: string) {
    const t = this.thermals.get(key); if (!t) return;
    const h = this.health[key]; t.h = h ? h : healthy(this.input.settings.ambient); t.over = null; t.hist = [];
    if (t.comp?.kind === 'pcb') t.e!.st.burnt = [...(h?.extra?.burnt ?? [])];
    if (t.comp?.kind === 'capacitor' && !h) t.e!.st.vc = 0;
    if (t.comp?.kind === 'battery' && !h) t.e!.st.soc = t.comp.props.charge / 100;
    this.applyFault(t); this.dirty = !!this.solver;
  }

  /* ---------- Lectura (interfaz e instrumentos) ---------- */
  nodeOf(comp: string, term: string) { return this.nl.termNode.get(comp + '/' + term) ?? -1; }
  /** Tensión respecto a masa; null si el punto está flotante. */
  voltage(node: number): number | null {
    if (node < 0) return null; const a = this.anodeOf[node];
    if (a >= 0 && this.solver) return this.solver.x[a];
    const n = this.nl.nodeNet[node], A = this.engine.netA[n], B = this.engine.netB[n]; return B & 1 ? (A & 1 ? CHIP.vNominal / 2 : null) : A & 1 ? CHIP.vNominal : 0;
  }
  isDriven(node: number) { const a = this.anodeOf[node]; return a >= 0 && this.solver ? !!this.solver.driven[a] : true; }
  isAnalog(node: number) { return this.anodeOf[node] >= 0; }
  logic(node: number): { a: number; b: number; w: number } {
    if (node < 0) return { a: 0, b: 1, w: 1 };
    const n = this.nl.nodeNet[node], w = this.nl.nets[n].width;
    if (this.anodeOf[node] >= 0 && this.solver) { const x = this.solver.x[this.anodeOf[node]]; if (!this.solver.driven[this.anodeOf[node]]) return { a: 0, b: 1, w: 1 }; return x <= 1.5 ? { a: 0, b: 0, w: 1 } : x >= 3 ? { a: 1, b: 0, w: 1 } : { a: 1, b: 1, w: 1 }; }
    return { a: this.engine.netA[n], b: this.engine.netB[n], w };
  }
  conflicted(node: number) { return node >= 0 && this.anodeOf[node] < 0 && this.engine.conflict[this.nl.nodeNet[node]] !== 0; }
  wire(path: string) { return this.ewireOf.get(path) ?? null; }
  ecomp(path: string) { const c = this.nl.byPath.get(path); return c ? this.ecompOf.get(c.idx) ?? null : null; }
  unitState(path: string): any { const c = this.nl.byPath.get(path); if (!c) return null; const u = this.unitOf.get(c.idx); return u === undefined ? null : this.engine.units[u].state; }
  resistance(a: number, b: number): number {
    if (a < 0 || b < 0) return Infinity; if (a === b) return 0;
    const x = this.anodeOf[a], y = this.anodeOf[b];
    if (x >= 0 && y >= 0 && this.solver) return this.solver.resistance(x, y);
    return this.nl.nodeNet[a] === this.nl.nodeNet[b] ? 0.05 : Infinity;
  }
  /** Peor estado de un componente de primer nivel, mirando también en su interior. */
  private inner: Map<string, Thermal[]> | null = null;
  topHealth(id: string): Health | null {
    const own = this.thermals.get(id); if (own) return own.h;
    if (!this.inner) { this.inner = new Map(); for (const [k, t] of this.thermals) { const n = k.indexOf('/'); if (n < 0) continue; const top = k.slice(0, n), l = this.inner.get(top); if (l) l.push(t); else this.inner.set(top, [t]); } }
    let w: Health | null = null; for (const t of this.inner.get(id) ?? []) if (!w || t.h.stage > w.stage || (t.h.stage === w.stage && t.h.temp > w.temp)) w = t.h; return w;
  }

  /* ---------- Registro para instrumentos ---------- */
  watchLogic(id: string, node: number) { if (node < 0) return; let n = this.nl.nodeNet[node]; if (this.anodeOf[node] >= 0) { this.watch(id, () => { const l = this.logic(node); return l.b ? 0.5 : l.a; }); return; } const t = this.trace(id); const l = this.watchNet.get(n) ?? []; l.push(t); this.watchNet.set(n, l); push(t, this.time, this.engine.netA[n], this.engine.netB[n]); }
  watchVoltage(id: string, node: number) { if (node < 0) return; if (this.anodeOf[node] >= 0) this.watch(id, () => this.voltage(node) ?? 0); else { const t = this.trace(id), n = this.nl.nodeNet[node], l = this.watchNet.get(n) ?? []; l.push(t); this.watchNet.set(n, l); push(t, this.time, this.engine.netA[n], this.engine.netB[n]); } }
  watch(id: string, f: () => number) { const tr = this.trace(id); this.watchFns.push({ tr, f }); push(tr, this.time, f(), 0); }
  private trace(id: string) { let t = this.traces.get(id); if (!t) this.traces.set(id, t = { id, t: [], v: [], b: [] }); return t; }
  clearWatches() { this.watchNet.clear(); this.watchFns = []; }

  /* ---------- Instantáneas ---------- */
  snapshot() { return { sig: this.sig, engine: this.engine.snapshot(), x: this.solver ? [...this.solver.x] : [], st: this.solver ? this.solver.comps.map(e => { const { pins: _p, ...r } = e.st; return structuredClone(r); }) : [], nextE: this.nextE, nextT: this.nextT, temps: [...this.thermals.values()].map(t => t.h.temp) }; }
  restore(s: ReturnType<Simulator['snapshot']>): boolean {
    if (!s || s.sig !== this.sig || !this.engine.restore(s.engine)) return false;
    if (this.solver) { this.solver.x.set(s.x); this.solver.comps.forEach((e, i) => Object.assign(e.st, structuredClone(s.st[i]))); }
    this.nextE = s.nextE ?? Infinity; this.nextT = s.nextT ?? Infinity; let i = 0; for (const t of this.thermals.values()) t.h.temp = s.temps[i++] ?? t.h.temp;
    this.needSolve = true; if (this.solver) this.solver.solve();
    for (const t of this.traces.values()) while (t.t.length && t.t[t.t.length - 1] > this.time) { t.t.pop(); t.v.pop(); t.b.pop(); }
    return true;
  }
}
function push(t: Trace, time: number, v: number, b: number) {
  const n = t.t.length; if (n && t.t[n - 1] === time) { t.v[n - 1] = v; t.b[n - 1] = b; return; }
  if (n > 1 && t.v[n - 1] === v && t.v[n - 2] === v && t.b[n - 1] === b && t.b[n - 2] === b) { t.t[n - 1] = time; return; }
  t.t.push(time); t.v.push(v); t.b.push(b);
  if (n > TRACE_MAX) { const k = TRACE_MAX / 4; t.t.splice(0, k); t.v.splice(0, k); t.b.splice(0, k); }
}
