import { useState } from 'react';
import { act, currentCircuit, useStore } from './store';
import { rt } from './runtime';
import { Empty, Key, Num, Panel, Row, Sel, Sprite, Tape, Toggle, Txt } from './kit';
import { compShape, defOf, isCustom, type Comp } from '../core/project/model';
import type { PropDef } from '../core/components/types';
import { align, group, remove, rotateComps, ungroup, type Align } from '../core/editor/ops';
import { HealthBox } from './Damage';
import { eng } from '../core/instruments/instruments';
import { runAction } from './App';
import { ICONS, TINTS, drawIcon } from '../render/sprites';
import { Pen } from '../render/pixel';
import { Pix } from './kit';
import { canvasApi } from './CircuitCanvas';

export const POWER: PropDef = { key: 'power', label: 'Alimentación', type: 'select', def: 'auto', options: [{ v: 'auto', l: 'Implícita, 5 V ideales' }, { v: 'pins', l: 'Terminales VCC y GND' }] };
export const hex = (v: number, n = 2) => (v >>> 0).toString(16).toUpperCase().padStart(n, '0');
/** Editor del contenido inicial de una memoria, en hexadecimal. */
export function MemEdit({ data, size, width, set, cur, live }: { data: number[]; size: number; width: number; set: (d: number[]) => void; cur?: number; live?: ArrayLike<number> }) {
  const n = Math.ceil(width / 4), cols = n > 2 ? 4 : 8, src = live ?? data; const [page, setPage] = useState(0), per = 128, pages = Math.ceil(size / per); const at = page * per;
  return <div className="mem">{pages > 1 && <div className="btns"><Key small icon="left" tip="Página anterior" disabled={!page} onClick={() => setPage(page - 1)} /><span>{hex(at, 3)} a {hex(Math.min(size, at + per) - 1, 3)}</span><Key small icon="right" tip="Página siguiente" disabled={page >= pages - 1} onClick={() => setPage(page + 1)} /></div>}<table><tbody>{Array.from({ length: Math.ceil(Math.min(per, size - at) / cols) }, (_, r) => <tr key={r}><th>{hex(at + r * cols, size > 256 ? 3 : 2)}</th>{Array.from({ length: Math.min(cols, size - at - r * cols) }, (_, c) => { const a = at + r * cols + c, v = src[a] ?? 0; return <td key={c} className={`${a === cur ? 'cur' : ''} ${v ? '' : 'z'}`}>{live ? hex(v, n) : <input aria-label={`Dirección ${hex(a)}`} key={a + ':' + v} defaultValue={hex(v, n)} maxLength={n} onFocus={e => e.target.select()} onKeyDown={e => { if (e.key === 'Enter') (e.target as HTMLElement).blur(); }} onBlur={e => { const x = parseInt(e.target.value, 16); if (Number.isNaN(x) || x === v) { e.target.value = hex(v, n); return; } const d = Array.from({ length: Math.max(data.length, a + 1) }, (_, i) => data[i] ?? 0); d[a] = x; set(d); }} />}</td>; })}</tr>)}</tbody></table></div>;
}
export function PropField({ d, k }: { d: PropDef; k: Comp }) {
  const v = k.props[d.key] ?? d.def, set = (x: any) => act.setProps(k.id, { [d.key]: x });
  if (d.type === 'bool') return <div className="row"><Toggle v={!!v} set={set} label={d.label} /></div>;
  if (d.type === 'memory') return <details><summary>{d.label}</summary><MemEdit data={v} size={2 ** k.props.abits} width={k.props.width} set={set} /><div className="btns"><Key small icon="trash" onClick={() => set([])}>Vaciar</Key></div></details>;
  if (d.type === 'microcode') return <Row l={d.label}><Key small icon="edit" onClick={() => { useStore.setState({ sel: new Set([k.id]) }); act.go('foundry'); }}>{v.name}</Key></Row>;
  return <Row l={d.label}>{d.type === 'number' ? <Num label={d.label} v={v} set={set} min={d.min} max={d.max} int={d.int} unit={d.unit} /> : d.type === 'select' ? <Sel label={d.label} v={v} set={set} opts={d.options.map(o => [o.v, o.l])} /> : <Txt label={d.label} v={v} set={set} />}</Row>;
}
export function PinTable({ k }: { k: Comp }) {
  const cs = useStore(s => s.project!.customs), m = rt.sim; useStore(s => s.tick); return <table className="pins"><tbody>{compShape(k, cs).pins.map(p => { const n = m?.nodeOf(k.id, p.name) ?? -1; let t = '', c = ''; if (m && n >= 0) { const l = m.logic(n), v = m.voltage(n); if (m.isAnalog(n)) t = v === null || !m.isDriven(n) ? 'flotante' : eng(v, 'V').join(' '); else if (m.conflicted(n)) { t = 'conflicto'; c = 'bad'; } else t = l.b ? (l.a & l.b ? 'X' : 'Z') : l.w > 1 ? `${hex(l.a, Math.ceil(l.w / 4))} (${l.a >>> 0})` : String(l.a); if (t === '1') c = 'one'; } return <tr key={p.name}><th title={p.hint}>{p.name}</th><td>{{ in: 'entrada', out: 'salida', io: 'bidireccional', e: 'eléctrico', s: 'unión' }[p.dir]}{p.width > 1 && `, ${p.width} bits`}</td><td className={c}>{t}</td></tr>; })}</tbody></table>;
}
export function askCustom() {
  const s = useStore.getState(), c = currentCircuit(s); if (!c || ![...s.sel].some(i => c.comps[i])) { act.ask({ title: 'Crear componente', body: 'Selecciona primero las piezas que formarán el componente. Los cables que salgan de la selección se convertirán en sus terminales; también puedes colocar tú los puertos de entrada y salida (Advanced).', ok: 'Entendido', run: () => {} }); return; }
  useStore.setState({ creating: true });
}
export function IconPick({ icon, color, set }: { icon: string; color: string; set: (i: string, c: string) => void }) { return <><div className="btns wrap">{Object.keys(ICONS).map(i => <button type="button" key={i} className={`swatch ${i === icon ? 'on' : ''}`} aria-label={'Icono ' + i} aria-pressed={i === icon} onClick={() => set(i, color)}><Pix w={8} h={8} s={3} deps={[i]} draw={g => drawIcon(new Pen(g), i, 0, 0, '#ece3c8')} /></button>)}</div><div className="btns wrap">{Object.entries(TINTS).map(([n, v]) => <button type="button" key={n} className={`swatch ${n === color ? 'on' : ''}`} style={{ background: v }} aria-label={'Color ' + n} aria-pressed={n === color} onClick={() => set(icon, n)} />)}</div></>; }
export function CustomDialog() {
  const on = useStore(s => s.creating), [m, setM] = useState({ name: '', desc: '', icon: 'chip', color: 'teal' }); if (!on) return null; const close = () => useStore.setState({ creating: false });
  return <div className="veil"><form className="panel dialog" role="dialog" aria-modal aria-label="Crear componente" onSubmit={e => { e.preventDefault(); if (act.makeCustom({ ...m, name: m.name.trim() || 'Componente' })) { close(); setM({ ...m, name: '', desc: '' }); } }} onKeyDown={e => e.key === 'Escape' && close()}><header><h2><Tape>Crear componente</Tape></h2></header><div className="body"><p>La selección pasará a ser una sola pieza, guardada en tu biblioteca para cualquier proyecto.</p><label className="field"><span>Nombre</span><input autoFocus value={m.name} onChange={e => setM({ ...m, name: e.target.value })} /></label><label className="field"><span>Descripción</span><textarea rows={2} value={m.desc} onChange={e => setM({ ...m, desc: e.target.value })} /></label><div className="field"><span>Icono y color</span><IconPick icon={m.icon} color={m.color} set={(icon, color) => setM({ ...m, icon, color })} /></div><div className="btns"><Key onClick={close}>Cancelar</Key><Key type="submit" tone="go">Crear componente</Key></div></div></form></div>;
}
const ALIGN: [Align, any, string][] = [['left', 'al', 'Alinear a la izquierda'], ['hcenter', 'ahc', 'Centrar en vertical'], ['right', 'ar', 'Alinear a la derecha'], ['top', 'at', 'Alinear arriba'], ['vcenter', 'avc', 'Centrar en horizontal'], ['bottom', 'ab', 'Alinear abajo'], ['hspace', 'ahs', 'Distribuir en horizontal'], ['vspace', 'avs', 'Distribuir en vertical']];

export function Inspector({ ro }: { ro?: boolean }) {
  const p = useStore(s => s.project), sel = useStore(s => s.sel), editDef = useStore(s => s.editDef); useStore(s => s.tick); const c = currentCircuit(); if (!p || !c) return null; const comps = [...sel].filter(i => c.comps[i]), wires = [...sel].filter(i => c.wires[i]), cs = p.customs;
  if (comps.length === 1 && wires.length === 0) {
    const k = c.comps[comps[0]], d = defOf(k.kind, cs); if (!d) return null; const e = rt.sim?.ecomp(k.id), st = rt.sim?.unitState(k.id), mem: ArrayLike<number> | undefined = st?.mem;
    return <Panel title={d.name} className="inspector" right={!ro && <div className="btns"><Key small icon="rotate" tip="Rotar" onClick={() => runAction('rotate')} /><Key small icon="dup" tip="Duplicar" onClick={() => runAction('duplicate')} /><Key small icon="trash" tip="Eliminar" quiet onClick={() => runAction('delete')} /></div>}>
      <div className="well center"><Sprite kind={k.kind} props={k.props} customs={cs} max={150} s={2} /></div><p className="note">{d.desc}</p>
      <Row l="Etiqueta"><Txt label="Etiqueta" v={k.label ?? ''} ph="Sin etiqueta" set={v => act.relabel(k.id, v)} /></Row>{d.props.map(q => <PropField key={q.key} d={q} k={k} />)}{d.chip && <PropField d={POWER} k={k} />}
      {isCustom(k.kind) && !ro && <div className="btns wrap"><Key small icon="edit" onClick={() => act.editInner(k.kind.slice(7))}>Abrir interior</Key><Key small icon="ungroup" onClick={() => act.expand(k.id)}>Expandir aquí</Key></div>}
      <h3>Terminales</h3><PinTable k={k} />{e && <><h3>Medidas</h3><Row l="Corriente">{eng(e.i, 'A').join(' ')}</Row><Row l="Potencia">{eng(e.p, 'W').join(' ')}</Row></>}
      {mem && <details><summary>Contenido actual</summary><MemEdit data={[]} live={mem} size={2 ** k.props.abits} width={k.props.width} set={() => {}} /></details>}
      <h3>Salud</h3><HealthBox id={k.id} kind={k.kind} />{d.help && <p className="note">{d.help}</p>}{d.failures && <p className="note">{d.failures}</p>}</Panel>;
  }
  if (wires.length === 1 && !comps.length) {
    const w = c.wires[wires[0]], m = rt.sim, x = m?.wire(w.id), n = m?.nodeOf(w.a.c, w.a.t) ?? -1, nm = (q: { c: string; t: string }) => { const k = c.comps[q.c]; return `${k?.label || (k && defOf(k.kind, cs)?.name) || '?'}, ${q.t}`; }, bus = m && n >= 0 ? m.logic(n) : null;
    return <Panel title="Cable" className="inspector" right={!ro && <Key small icon="trash" tip="Eliminar" quiet onClick={() => runAction('delete')} />}><Row l="Desde">{nm(w.a)}</Row><Row l="Hasta">{nm(w.b)}</Row><Row l="Etiqueta"><Txt label="Etiqueta" v={w.label ?? ''} ph="Sin etiqueta" set={v => act.relabel(w.id, v)} /></Row><Row l="Corriente máxima"><Num label="Corriente máxima" v={w.imax ?? 3} min={0.1} max={100} unit="A" set={v => act.edit({ ...c, wires: { ...c.wires, [w.id]: { ...w, imax: v } } }, 'Calibre de cable cambiado')} /></Row>
      {bus && <Row l="Señal">{m!.isAnalog(n) ? eng(m!.voltage(n) ?? 0, 'V').join(' ') : m!.conflicted(n) ? 'Conflicto entre salidas' : bus.b ? (bus.a & bus.b ? 'Indefinida (X)' : 'Alta impedancia (Z)') : bus.w > 1 ? `0x${hex(bus.a, Math.ceil(bus.w / 4))}, ${bus.w} bits` : bus.a}</Row>}{x && <Row l="Corriente">{eng(x.i, 'A').join(' ')}</Row>}{!!w.pts?.length && !ro && <div className="btns"><Key small icon="reset" onClick={() => act.edit({ ...c, wires: { ...c.wires, [w.id]: { ...w, pts: undefined } } }, 'Ruta de cable automática')}>Ruta automática</Key></div>}
      <h3>Salud</h3>{x ? <HealthBox id={w.id} kind="wire" /> : <p className="note">Lleva sólo señal digital: su corriente es despreciable.</p>}<p className="note">Arrastra el cable para darle forma. Doble clic en un codo lo elimina. Con Alt y arrastrar sacas una derivación.</p></Panel>;
  }
  if (sel.size) {
    const g = comps.some(i => c.comps[i].group), names = new Map<string, number>(); for (const i of comps) { const n = defOf(c.comps[i].kind, cs)?.name ?? '?'; names.set(n, (names.get(n) ?? 0) + 1); }
    return <Panel title="Selección" className="inspector"><p>{comps.length} componentes y {wires.length} cables</p><ul className="plain">{[...names].map(([n, q]) => <li key={n}>{q} × {n}</li>)}</ul>{!ro && <><h3>Alinear y distribuir</h3><div className="btns wrap">{ALIGN.map(([a, ic, l]) => <Key key={a} small icon={ic} tip={l} disabled={comps.length < (a.endsWith('space') ? 3 : 2)} onClick={() => act.edit(align(c, sel, a, cs), l)} />)}</div><h3>Acciones</h3><div className="btns wrap"><Key small icon="rotate" onClick={() => act.edit(rotateComps(c, sel, cs), 'Componentes rotados')}>Rotar</Key><Key small icon="dup" onClick={() => runAction('duplicate')}>Duplicar</Key>{g ? <Key small icon="ungroup" onClick={() => act.edit(ungroup(c, sel), 'Grupo deshecho')}>Desagrupar</Key> : <Key small icon="group" disabled={comps.length < 2} onClick={() => act.edit(group(c, sel), 'Componentes agrupados')}>Agrupar</Key>}<Key small icon="cpu" onClick={askCustom}>Crear componente</Key><Key small icon="trash" tone="bad" onClick={() => act.edit(remove(c, sel), 'Elementos eliminados', { sel: new Set() })}>Eliminar</Key></div></>}</Panel>;
  }
  const def = editDef ? cs[editDef] : null;
  return <><Panel title={def ? 'Interior del componente' : 'Mesa'} className="inspector">{def ? <><Row l="Nombre"><Txt label="Nombre" v={def.name} set={v => v.trim() && act.defMeta(def.id, { name: v.trim() })} /></Row><label className="field"><span>Descripción</span><Txt long v={def.desc} set={v => act.defMeta(def.id, { desc: v })} /></label><IconPick icon={def.icon} color={def.color} set={(icon, color) => act.defMeta(def.id, { icon, color })} /><p className="note">Los puertos de entrada, salida y eléctricos son los terminales de la pieza. Su orden es el de arriba abajo.</p></> : <><Row l="Componentes">{Object.values(c.comps).filter(k => k.kind !== 'junction').length}</Row><Row l="Cables">{Object.keys(c.wires).length}</Row><label className="field"><span>Descripción</span><Txt long ph="Para qué sirve este circuito" v={p.description} set={v => act.meta({ description: v })} /></label></>}</Panel><Issues /></>;
}
export function Issues() {
  useStore(s => s.tick); const l = rt.sim?.nl.issues ?? []; return <Panel title="Revisión" className="issues">{l.length ? <ul className="plain">{l.slice(0, 40).map((q, i) => <li key={i} className={q.level}><button type="button" onClick={() => { const c = currentCircuit(), ids = [...q.comps.map(x => x.split('/')[0]), ...(q.wires ?? [])].filter(x => c?.comps[x] || c?.wires[x]); act.select(new Set(ids)); canvasApi.focus(ids); }}>{q.msg}</button></li>)}</ul> : <Empty icon="check">No hay conexiones dudosas.</Empty>}</Panel>;
}

