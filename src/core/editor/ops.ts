import { boxOf, compShape, defOf, emptyCircuit, isCustom, makeComp, pinPos, ports, rotPt, uid, type Circuit, type Comp, type CustomDef, type End, type Wire } from '../project/model';
import { compile } from '../netlist/compile';
import { routeWire } from './route';

/** Operaciones puras del editor: reciben un circuito y devuelven otro, compartiendo lo que no cambia. */
type Customs = Record<string, CustomDef>;
const mapComps = (c: Circuit, ids: Iterable<string>, f: (k: Comp) => Comp): Circuit => { const comps = { ...c.comps }; for (const i of ids) if (comps[i]) comps[i] = f(comps[i]); return { ...c, comps }; };

export const addComp = (c: Circuit, k: Comp): Circuit => ({ ...c, comps: { ...c.comps, [k.id]: k } });
export function moveComps(c: Circuit, ids: Set<string>, dx: number, dy: number): Circuit {
  const r = mapComps(c, ids, k => ({ ...k, x: k.x + dx, y: k.y + dy })), wires = { ...c.wires };
  for (const w of Object.values(c.wires)) if (w.pts && ids.has(w.a.c) && ids.has(w.b.c)) wires[w.id] = { ...w, pts: w.pts.map(p => ({ x: p.x + dx, y: p.y + dy })) };
  return { ...r, wires };
}
export function boundsOf(c: Circuit, ids: Iterable<string>, customs: Customs) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const i of ids) { const k = c.comps[i]; if (!k) continue; const b = boxOf(k, compShape(k, customs)); x0 = Math.min(x0, b.x); y0 = Math.min(y0, b.y); x1 = Math.max(x1, b.x + b.w); y1 = Math.max(y1, b.y + b.h); }
  return x0 === Infinity ? null : { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}
export function rotateComps(c: Circuit, ids: Set<string>, customs: Customs): Circuit {
  const b = boundsOf(c, ids, customs); if (!b) return c; const cx = Math.round(b.x + b.w / 2), cy = Math.round(b.y + b.h / 2);
  const pt = (x: number, y: number) => ({ x: cx - (y - cy), y: cy + (x - cx) });
  const r = mapComps(c, ids, k => { const s = compShape(k, customs), o = boxOf(k, s), p = pt(o.x, o.y + o.h); return { ...k, rot: ((k.rot + 1) % 4) as Comp['rot'], ...(ids.size === 1 ? { x: Math.round(o.x + (o.w - o.h) / 2), y: Math.round(o.y + (o.h - o.w) / 2) } : p) }; });
  const wires = { ...c.wires }; for (const w of Object.values(wires)) if (w.pts && ids.has(w.a.c) && ids.has(w.b.c)) wires[w.id] = { ...w, pts: w.pts.map(p => pt(p.x, p.y)) };
  return { ...r, wires };
}
/** Elimina componentes y cables. Las uniones que quedan con dos cables se funden en uno solo. */
export function remove(c: Circuit, ids: Set<string>): Circuit {
  const comps = { ...c.comps }, wires = { ...c.wires };
  for (const i of ids) { delete comps[i]; delete wires[i]; }
  for (const w of Object.values(wires)) if (!comps[w.a.c] || !comps[w.b.c]) delete wires[w.id];
  return tidyJunctions({ comps, wires });
}
function tidyJunctions(c: Circuit): Circuit {
  const comps = { ...c.comps }, wires = { ...c.wires }; let again = true;
  while (again) {
    again = false; const deg = new Map<string, Wire[]>(); for (const w of Object.values(wires)) for (const e of [w.a, w.b]) if (comps[e.c]?.kind === 'junction') deg.set(e.c, [...(deg.get(e.c) ?? []), w]);
    for (const k of Object.values(comps)) {
      if (k.kind !== 'junction') continue; const ws = deg.get(k.id) ?? [];
      if (ws.length < 2) { delete comps[k.id]; ws.forEach(w => delete wires[w.id]); again = true; break; }
      if (ws.length === 2 && ws[0].id !== ws[1].id) { const [p, q] = ws, f = p.a.c === k.id ? p.b : p.a, g = q.a.c === k.id ? q.b : q.a; if (f.c === g.c && f.t === g.t) { delete wires[p.id]; delete wires[q.id]; } else { delete wires[q.id]; const pp = p.a.c === k.id ? [...(p.pts ?? [])].reverse() : p.pts ?? [], qp = q.b.c === k.id ? [...(q.pts ?? [])].reverse() : q.pts ?? []; const pts = pp.length || qp.length ? [...pp, { x: k.x, y: k.y }, ...qp] : undefined; const { pts: _o, ...rest } = p; wires[p.id] = { ...rest, a: f, b: g, ...(pts ? { pts } : {}) }; } delete comps[k.id]; again = true; break; }
    }
  }
  return { comps, wires };
}

export const pinWidth = (c: Circuit, e: End, customs: Customs) => compShape(c.comps[e.c], customs).pins.find(p => p.name === e.t)?.width ?? 0;
/** Conecta dos terminales. Devuelve el motivo si la conexión no es válida. */
export function connect(c: Circuit, a: End, b: End, customs: Customs, pts?: Wire['pts'], id = uid('w')): { circuit?: Circuit; error?: string; id?: string } {
  if (a.c === b.c && a.t === b.t) return { error: 'Los dos extremos son el mismo terminal' };
  const wa = pinWidth(c, a, customs), wb = pinWidth(c, b, customs); if (!wa || !wb) return { error: 'El terminal ya no existe' };
  if (wa !== wb) return { error: `Los anchos no coinciden: ${wa} y ${wb} bits. Usa un separador o un unificador de bus.` };
  const same = (x: End, y: End) => x.c === y.c && x.t === y.t; if (Object.values(c.wires).some(w => (same(w.a, a) && same(w.b, b)) || (same(w.a, b) && same(w.b, a)))) return { error: 'Esos terminales ya están unidos por un cable' };
  return { circuit: { ...c, wires: { ...c.wires, [id]: { id, a, b, ...(pts?.length ? { pts } : {}) } } }, id };
}
/** Parte un cable con una unión en (x, y) para poder derivarlo. */
export function splitWire(c: Circuit, wid: string, x: number, y: number, customs: Customs): { circuit: Circuit; end: End } {
  const w = c.wires[wid], path = routeWire(c, w, customs), j = makeComp('junction', x, y, customs, { width: pinWidth(c, w.a, customs) });
  let k = 1; for (; k < path.length - 1; k++) { const a = path[k - 1], b = path[k]; if (x >= Math.min(a.x, b.x) && x <= Math.max(a.x, b.x) && y >= Math.min(a.y, b.y) && y <= Math.max(a.y, b.y)) break; }
  const same = (p: { x: number; y: number }) => p.x === x && p.y === y, p1 = path.slice(1, k).filter(p => !same(p)), p2 = path.slice(k, -1).filter(p => !same(p)), wires = { ...c.wires }, id2 = uid('w'), { pts: _p, ...rest } = w;
  wires[wid] = { ...rest, b: { c: j.id, t: 'J' }, ...(p1.length ? { pts: p1 } : {}) }; wires[id2] = { ...rest, id: id2, a: { c: j.id, t: 'J' }, ...(p2.length ? { pts: p2 } : {}) };
  return { circuit: { comps: { ...c.comps, [j.id]: j }, wires }, end: { c: j.id, t: 'J' } };
}

export interface Clip { circuit: Circuit; customs: Customs }
export function copy(c: Circuit, ids: Set<string>, customs: Customs): Clip {
  const r = emptyCircuit(); for (const i of ids) if (c.comps[i]) r.comps[i] = structuredClone(c.comps[i]);
  for (const w of Object.values(c.wires)) if (r.comps[w.a.c] && r.comps[w.b.c]) r.wires[w.id] = structuredClone(w);
  const need: Customs = {}; const dig = (k: Circuit) => { for (const x of Object.values(k.comps)) if (isCustom(x.kind)) { const d = x.kind.slice(7); if (!need[d] && customs[d]) { need[d] = customs[d]; dig(customs[d].circuit); } } }; dig(r);
  return { circuit: r, customs: need };
}
export function paste(c: Circuit, clip: Circuit, dx: number, dy: number): { circuit: Circuit; ids: Set<string> } {
  const map = new Map<string, string>(), groups = new Map<string, string>(), comps = { ...c.comps }, wires = { ...c.wires }, ids = new Set<string>();
  for (const k of Object.values(clip.comps)) { const id = uid(); map.set(k.id, id); let g = k.group; if (g) { if (!groups.has(g)) groups.set(g, uid('g')); g = groups.get(g); } comps[id] = { ...structuredClone(k), id, x: k.x + dx, y: k.y + dy, ...(g ? { group: g } : {}) }; ids.add(id); }
  for (const w of Object.values(clip.wires)) { const id = uid('w'); wires[id] = { ...structuredClone(w), id, a: { c: map.get(w.a.c)!, t: w.a.t }, b: { c: map.get(w.b.c)!, t: w.b.t }, ...(w.pts ? { pts: w.pts.map(p => ({ x: p.x + dx, y: p.y + dy })) } : {}) }; }
  return { circuit: { comps, wires }, ids };
}

export type Align = 'left' | 'right' | 'top' | 'bottom' | 'hcenter' | 'vcenter' | 'hspace' | 'vspace';
export function align(c: Circuit, ids: Set<string>, how: Align, customs: Customs): Circuit {
  const list = [...ids].filter(i => c.comps[i] && c.comps[i].kind !== 'junction').map(i => ({ i, b: boxOf(c.comps[i], compShape(c.comps[i], customs)) })), B = boundsOf(c, list.map(l => l.i), customs); if (!B || list.length < 2) return c;
  const pos = new Map<string, { x: number; y: number }>();
  if (how === 'hspace' || how === 'vspace') {
    const k = how === 'hspace' ? 'x' : 'y', d = how === 'hspace' ? 'w' : 'h'; list.sort((p, q) => p.b[k] - q.b[k]); const gap = (B[d] - list.reduce((s, l) => s + l.b[d], 0)) / (list.length - 1); let at = B[k];
    for (const l of list) { pos.set(l.i, { x: l.b.x, y: l.b.y, [k]: Math.round(at) }); at += l.b[d] + gap; }
  } else for (const { i, b } of list) pos.set(i, { x: how === 'left' ? B.x : how === 'right' ? B.x + B.w - b.w : how === 'hcenter' ? Math.round(B.x + (B.w - b.w) / 2) : b.x, y: how === 'top' ? B.y : how === 'bottom' ? B.y + B.h - b.h : how === 'vcenter' ? Math.round(B.y + (B.h - b.h) / 2) : b.y });
  return mapComps(c, pos.keys(), k => ({ ...k, ...pos.get(k.id)! }));
}
export const group = (c: Circuit, ids: Set<string>) => { const g = uid('g'); return mapComps(c, ids, k => ({ ...k, group: g })); };
export const ungroup = (c: Circuit, ids: Set<string>) => mapComps(c, ids, ({ group: _g, ...k }) => k);
export function expandGroups(c: Circuit, ids: Set<string>): Set<string> { const g = new Set([...ids].map(i => c.comps[i]?.group).filter(Boolean)); if (!g.size) return ids; const r = new Set(ids); for (const k of Object.values(c.comps)) if (k.group && g.has(k.group)) r.add(k.id); return r; }

/* ---------- Componentes personalizados ---------- */
/**
 * Convierte la selección en un componente reutilizable.
 * Cada red que cruza el borde se vuelve un puerto. Si nada lo cruza, los interruptores y pilotos
 * de la selección pasan a ser las entradas y salidas.
 */
export function createCustom(c: Circuit, sel: Set<string>, customs: Customs, meta: { name: string; desc: string; icon: string; color: string }): { circuit: Circuit; def: CustomDef; instance: string } | { error: string } {
  const ids = new Set([...sel].filter(i => c.comps[i])); if (!ids.size) return { error: 'Selecciona al menos un componente' };
  if ([...ids].some(i => c.comps[i].kind.startsWith('port-'))) return { error: 'La selección ya contiene puertos. Edita el componente al que pertenecen.' };
  const inner: Circuit = copy(c, ids, customs).circuit, nl = compile(c, customs), byNet = new Map<number, { inn: End[]; out: End[] }>();
  for (const [k, node] of nl.termNode) { const at = k.indexOf('/'), e = { c: k.slice(0, at), t: k.slice(at + 1) }, net = nl.nodeNet[node], r = byNet.get(net) ?? { inn: [], out: [] }; (ids.has(e.c) ? r.inn : r.out).push(e); byNet.set(net, r); }
  const cross = [...byNet].filter(([, r]) => r.inn.length && r.out.length), box = boundsOf(c, ids, customs)!, names = new Set<string>();
  const unique = (s: string) => { let b = s.replace(/\s+/g, '_').slice(0, 10) || 'P', n = b, i = 2; while (names.has(n)) n = b + i++; names.add(n); return n; };
  const links: { name: string; outs: End[] }[] = [];
  const island = (cc: Circuit, ends: End[]) => { const m = compile(cc, customs), seen = new Set<number>(); return ends.filter(e => { const n = m.termNode.get(e.c + '/' + e.t); if (n === undefined || seen.has(m.nodeNet[n])) return false; seen.add(m.nodeNet[n]); return true; }); };
  const outer = remove(c, new Set()); for (const i of ids) delete outer.comps[i]; for (const w of Object.values(outer.wires)) if (!outer.comps[w.a.c] || !outer.comps[w.b.c]) delete outer.wires[w.id];
  let yi = 0, yo = 0; const dirOf = (es: End[]) => { const ps = es.map(e => ({ e, k: c.comps[e.c], p: compShape(c.comps[e.c], customs).pins.find(p => p.name === e.t)! })); return ps.some(x => x.p.dir === 'e') ? 'e' : ps.some(x => x.p.dir === 'out' || x.p.dir === 'io') ? 'out' : 'in'; };
  if (cross.length) for (const [net, r] of cross) {
    const d = dirOf(r.inn), width = nl.nets[net].width, first = r.inn.find(e => !['junction', 'label'].includes(c.comps[e.c].kind)) ?? r.inn[0], lab = r.inn.concat(r.out).find(e => c.comps[e.c].kind === 'label');
    const name = unique(lab ? c.comps[lab.c].props.net : c.comps[first.c].kind === 'junction' ? 'P' : first.t), kind = d === 'e' ? 'port-e' : d === 'out' ? 'port-out' : 'port-in', p = makeComp(kind, d === 'out' ? box.x + box.w + 8 : box.x - 13, box.y + (d === 'out' ? yo++ : yi++) * 3, customs, { net: name, ...(kind === 'port-e' ? {} : { width }) });
    inner.comps[p.id] = p; for (const e of island(inner, r.inn)) { const w = uid('w'); inner.wires[w] = { id: w, a: { c: p.id, t: 'P' }, b: e }; } links.push({ name, outs: r.out });
  } else {
    for (const i of ids) {
      const k = c.comps[i], def = defOf(k.kind, customs)!, pins = compShape(k, customs).pins, isIn = def.category === 'inputs' && pins.length === 1 && pins[0].dir === 'out' && !['clock', 'const'].includes(k.kind), isOut = def.category === 'outputs' && pins.length === 1; if (!isIn && !isOut) continue;
      const p = makeComp(isIn ? 'port-in' : 'port-out', k.x, k.y, customs, { net: unique(k.label || (isIn ? 'IN' : 'OUT')), width: pins[0].width }); delete inner.comps[i]; inner.comps[p.id] = p; for (const w of Object.values(inner.wires)) for (const s of ['a', 'b'] as const) if (w[s].c === i) inner.wires[w.id] = { ...inner.wires[w.id], [s]: { c: p.id, t: 'P' } };
    }
    if (!Object.values(inner.comps).some(k => k.kind.startsWith('port-'))) return { error: 'La selección no tiene conexiones con el exterior ni interruptores o pilotos que usar como terminales' };
  }
  const def: CustomDef = { id: uid('d'), ...meta, circuit: inner, updated: new Date().toISOString() }, all = { ...customs, [def.id]: def }, inst = makeComp('custom:' + def.id, Math.round(box.x + box.w / 2 - 4), box.y, all);
  let circuit: Circuit = { comps: { ...outer.comps, [inst.id]: inst }, wires: outer.wires };
  for (const l of links) for (const e of island(outer, l.outs.filter(e => outer.comps[e.c]))) circuit = connect(circuit, { c: inst.id, t: l.name }, e, all).circuit ?? circuit;
  return { circuit, def, instance: inst.id };
}
/** Sustituye una instancia por una copia de su contenido. */
export function expandCustom(c: Circuit, id: string, customs: Customs): Circuit {
  const k = c.comps[id]; if (!k || !isCustom(k.kind)) return c; const d = customs[k.kind.slice(7)], b = boundsOf(d.circuit, Object.keys(d.circuit.comps), customs); if (!b) return c;
  const mine = Object.values(c.wires).filter(w => w.a.c === id || w.b.c === id), io = ports(d.circuit), tag = uid('n').slice(-4), clip = structuredClone(d.circuit);
  // Las etiquetas internas son locales: se renombran para no unirse con las de fuera.
  for (const x of Object.values(clip.comps)) if (x.kind === 'label') x.props.net = `${x.props.net}~${tag}`;
  const ext = new Map<string, End[]>(); for (const w of mine) { const [m, o] = w.a.c === id ? [w.a, w.b] : [w.b, w.a]; ext.set(m.t, [...(ext.get(m.t) ?? []), o]); }
  for (const p of [...io.ins, ...io.outs]) { const x = clip.comps[p.id]; clip.comps[p.id] = makeComp('junction', x.kind === 'port-in' ? x.x + 5 : x.x, x.y + 1, customs, { width: x.props.width ?? 1 }, p.id); for (const w of Object.values(clip.wires)) for (const s of ['a', 'b'] as const) if (w[s].c === p.id) w[s] = { c: p.id, t: 'J' }; }
  const before = new Set(Object.keys(c.comps)), r = paste(remove(c, new Set([id])), clip, k.x - b.x, k.y - b.y), fresh = Object.values(r.circuit.comps).filter(x => !before.has(x.id)), order = Object.keys(clip.comps); let out = r.circuit;
  for (const p of [...io.ins, ...io.outs]) { const j = fresh[order.indexOf(p.id)]; for (const e of ext.get(p.props.net) ?? []) if (out.comps[e.c]) out = connect(out, { c: j.id, t: 'J' }, e, customs).circuit ?? out; }
  return tidyJunctions(out);
}
export function usesCustom(c: Circuit, id: string, customs: Customs, seen = new Set<string>()): boolean { return Object.values(c.comps).some(k => { if (!isCustom(k.kind)) return false; const d = k.kind.slice(7); if (d === id) return true; if (seen.has(d) || !customs[d]) return false; seen.add(d); return usesCustom(customs[d].circuit, id, customs, seen); }); }

/** Terminal más cercano a un punto, en celdas. */
export function hitPin(c: Circuit, x: number, y: number, r: number, customs: Customs, skip?: End): (End & { x: number; y: number; width: number }) | null {
  let best: any = null, bd = r;
  for (const k of Object.values(c.comps)) { const s = compShape(k, customs), b = boxOf(k, s); if (x < b.x - r || y < b.y - r || x > b.x + b.w + r || y > b.y + b.h + r) continue; for (const p of s.pins) { if (skip && skip.c === k.id && skip.t === p.name) continue; const q = pinPos(k, s, p.name)!, d = Math.hypot(q.x - x, q.y - y); if (d < bd) { bd = d; best = { c: k.id, t: p.name, x: q.x, y: q.y, width: p.width }; } } }
  return best;
}
export function hitComp(c: Circuit, x: number, y: number, customs: Customs): string | null { let hit: string | null = null, area = Infinity; for (const k of Object.values(c.comps)) { const b = boxOf(k, compShape(k, customs)), m = k.kind === 'junction' ? 0.5 : 0; if (x >= b.x - m && y >= b.y - m && x <= b.x + b.w + m && y <= b.y + b.h + m && b.w * b.h <= area) { hit = k.id; area = b.w * b.h; } } return hit; }
/** Convierte un punto del lienzo a coordenadas locales sin rotar de un componente. */
export function toLocal(k: Comp, customs: Customs, x: number, y: number): [number, number] { const s = compShape(k, customs), b = boxOf(k, s); return rotPt(x - k.x, y - k.y, { w: b.w, h: b.h }, (4 - k.rot) % 4); }
