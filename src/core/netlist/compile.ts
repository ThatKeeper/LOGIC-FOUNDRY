import type { ComponentDef, PinDef, Props } from '../components/types';
import { defaults } from '../components/types';
import { shapeOf } from '../components/registry';
import { defOf, isCustom, ports, type Circuit, type CustomDef } from '../project/model';

/** Componente ya aplanado: los personalizados se han sustituido por su contenido. */
export interface FlatComp { idx: number; path: string; top: string; kind: string; name: string; def: ComponentDef; props: Props; pins: PinDef[]; node: number[]; x: number; y: number }
export interface FlatWire { path: string; top: string; a: number; b: number; width: number; imax: number; label?: string; net: number }
export interface Net { width: number; analog: boolean; terms: [number, number][]; name: string }
export interface Issue { level: 'error' | 'warn' | 'info'; msg: string; comps: string[]; wires?: string[] }
export interface Netlist {
  comps: FlatComp[]; wires: FlatWire[]; nets: Net[];
  /** Nodo (punto físico) -> red. Un nodo agrupa terminales unidos sin cable: etiquetas y puertos. */
  nodeNet: Int32Array; nNodes: number;
  issues: Issue[];
  byPath: Map<string, FlatComp>; wireByPath: Map<string, FlatWire>;
  /** "compId/terminal" de primer nivel -> nodo. */
  termNode: Map<string, number>;
}

class UF { p: number[] = []; add() { this.p.push(this.p.length); return this.p.length - 1; } find(i: number) { while (this.p[i] !== i) i = this.p[i] = this.p[this.p[i]]; return i; } join(a: number, b: number) { a = this.find(a); b = this.find(b); if (a !== b) this.p[Math.max(a, b)] = Math.min(a, b); } }

export function compile(circuit: Circuit, customs: Record<string, CustomDef>, broken: (wirePath: string) => boolean = () => false): Netlist {
  const pts = new UF(), width: number[] = [], comps: FlatComp[] = [], issues: Issue[] = [], termPt = new Map<string, number>();
  const rawWires: { path: string; top: string; a: number; b: number; imax: number; label?: string }[] = [];
  const names = new Map<number, string>();
  const pt = (w: number) => { width.push(w); return pts.add(); };

  const walk = (c: Circuit, prefix: string, top: string | null, stack: string[], ox: number, oy: number): Map<string, Map<string, number>> => {
    const local = new Map<string, Map<string, number>>(), labels = new Map<string, number>();
    for (const k of Object.values(c.comps)) {
      const def = defOf(k.kind, customs), T = top ?? k.id;
      if (!def) { issues.push({ level: 'error', msg: `Falta la definición de "${k.kind}"`, comps: [T] }); continue; }
      const props = { ...defaults(def), ...k.props }, shape = shapeOf(def, props), m = new Map<string, number>();
      for (const p of shape.pins) m.set(p.name, pt(p.width));
      local.set(k.id, m);
      if (!top) for (const [n, q] of m) termPt.set(k.id + '/' + n, q);
      if (isCustom(k.kind)) {
        const id = k.kind.slice(7);
        if (stack.includes(id)) { issues.push({ level: 'error', msg: `${def.name} se contiene a sí mismo`, comps: [T] }); continue; }
        const inner = customs[id].circuit, sub = walk(inner, prefix + k.id + '/', T, [...stack, id], top ? ox : k.x, top ? oy : k.y), io = ports(inner);
        for (const p of [...io.ins, ...io.outs]) { const o = m.get(p.props.net), i = sub.get(p.id)?.get('P'); if (o !== undefined && i !== undefined) pts.join(o, i); }
        continue;
      }
      if (k.kind === 'label') {
        const key = String(props.net).trim().toUpperCase(), q = m.get('N')!, f = labels.get(key);
        if (key) { if (f === undefined) labels.set(key, q); else if (width[f] !== width[q]) issues.push({ level: 'error', msg: `La etiqueta "${props.net}" une buses de distinto ancho`, comps: [T] }); else pts.join(f, q); if (!prefix) names.set(q, props.net); }
        continue;
      }
      if (def.structural && (!def.logic || top)) continue;
      const dir = k.kind === 'port-in' ? 'out' : k.kind === 'port-out' ? 'in' : null;
      if (dir && !prefix) names.set(m.get('P')!, props.net);
      comps.push({ idx: comps.length, path: prefix + k.id, top: T, kind: k.kind, name: k.label || def.name, def, props, pins: dir ? [{ ...shape.pins[0], dir }] : shape.pins, node: shape.pins.map(p => m.get(p.name)!), x: (top ? ox : k.x) + shape.w / 2, y: (top ? oy : k.y) + shape.h / 2 });
    }
    for (const w of Object.values(c.wires)) {
      const a = local.get(w.a.c)?.get(w.a.t), b = local.get(w.b.c)?.get(w.b.t), T = top ?? w.id;
      if (a === undefined || b === undefined) { issues.push({ level: 'error', msg: 'Cable sin terminal', comps: [], wires: [T] }); continue; }
      if (width[a] !== width[b]) { issues.push({ level: 'error', msg: `Cable entre anchos distintos (${width[a]} y ${width[b]} bits)`, comps: [], wires: [T] }); continue; }
      rawWires.push({ path: prefix + w.id, top: T, a, b, imax: w.imax ?? 3, label: w.label });
      if (w.label && !prefix) names.set(a, w.label);
    }
    return local;
  };
  walk(circuit, '', null, [], 0, 0);

  // Nodos = puntos unidos sin cable; redes = nodos unidos por cables sanos.
  const nodeId = new Map<number, number>(); const nodeOf = (p: number) => { const r = pts.find(p); let n = nodeId.get(r); if (n === undefined) nodeId.set(r, n = nodeId.size); return n; };
  for (const c of comps) c.node = c.node.map(nodeOf);
  const wires = rawWires.map(w => ({ ...w, width: width[w.a], a: nodeOf(w.a), b: nodeOf(w.b), net: -1 }));
  const termNode = new Map([...termPt].map(([k, p]) => [k, nodeOf(p)]));
  const nNodes = nodeId.size, nodeW: number[] = [];
  for (const [p, n] of nodeId) nodeW[n] = width[p];
  // Una red es analógica si algún terminal eléctrico la toca, contando también los cables rotos.
  const full = new UF(), sound = new UF(); for (let i = 0; i < nNodes; i++) { full.add(); sound.add(); }
  for (const w of wires) full.join(w.a, w.b);
  const analogRoot = new Set<number>();
  for (const c of comps) c.pins.forEach((p, i) => { if (p.dir === 'e') analogRoot.add(full.find(c.node[i])); });
  for (const w of wires) if (!broken(w.path) || analogRoot.has(full.find(w.a))) sound.join(w.a, w.b);
  const netId = new Map<number, number>(), nets: Net[] = [], nodeNet = new Int32Array(nNodes);
  for (let n = 0; n < nNodes; n++) {
    const r = sound.find(n); let id = netId.get(r);
    if (id === undefined) { netId.set(r, id = nets.length); nets.push({ width: nodeW[n], analog: analogRoot.has(full.find(n)), terms: [], name: '' }); }
    nodeNet[n] = id;
  }
  for (const c of comps) c.node.forEach((n, i) => nets[nodeNet[n]].terms.push([c.idx, i]));
  for (const w of wires) w.net = nodeNet[w.a];
  for (const [p, name] of names) nets[nodeNet[nodeOf(p)]].name ||= name;
  nets.forEach(n => { if (!n.name && n.terms.length) { const t = n.terms.find(([c, p]) => comps[c].pins[p].dir === 'out') ?? n.terms[0], c = comps[t[0]]; n.name = `${c.name}.${c.pins[t[1]].name}`; } });

  // Comprobaciones estáticas
  for (const n of nets) {
    const ds = n.terms.filter(([c, p]) => comps[c].pins[p].dir === 'out' && !canFloat(comps[c].kind));
    if (ds.length > 1) issues.push({ level: 'warn', msg: `${ds.length} salidas conectadas entre sí en "${n.name}". Se enfrentarán cuando sus valores difieran.`, comps: [...new Set(ds.map(([c]) => comps[c].top))] });
    if (!n.analog && !n.terms.some(([c, p]) => ['out', 'io'].includes(comps[c].pins[p].dir))) {
      const need = n.terms.filter(([c, p]) => comps[c].pins[p].dir === 'in' && comps[c].pins[p].pull === undefined && !['outputs'].includes(comps[c].def.category));
      if (need.length) issues.push({ level: 'info', msg: `Entrada sin conectar: ${need.slice(0, 3).map(([c, p]) => comps[c].name + '.' + comps[c].pins[p].name).join(', ')}`, comps: [...new Set(need.map(([c]) => comps[c].top))] });
    }
  }
  if (comps.some(c => c.def.electrical) && !comps.some(c => c.kind === 'gnd') && comps.some(c => c.kind === 'vcc')) issues.push({ level: 'warn', msg: 'Hay un raíl de alimentación pero ninguna masa (GND): la corriente no tiene retorno.', comps: comps.filter(c => c.kind === 'vcc').map(c => c.top) });
  return { comps, wires, nets, nodeNet, nNodes, issues, byPath: new Map(comps.map(c => [c.path, c])), wireByPath: new Map(wires.map(w => [w.path, w])), termNode };
}
const canFloat = (k: string) => k === 'tribuf' || k === 'rom';
