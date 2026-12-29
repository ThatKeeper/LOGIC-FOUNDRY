import { memo, useMemo, useState } from 'react';
import { REGISTRY } from '../core/components/registry';
import { CATEGORY_LABEL, type Category } from '../core/components/types';
import { useStore } from './store';
import { Icon, Sprite } from './kit';
import { audio } from '../platform/audio';

export const norm = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const CATS = Object.keys(CATEGORY_LABEL) as Category[];
export const pick = (kind: string, props?: any) => { audio.play('click'); useStore.setState({ tool: { t: 'place', kind, props }, focus: null }); (document.activeElement as HTMLElement)?.blur?.(); };
const Part = memo(({ kind, name, on, customs }: { kind: string; name: string; on: boolean; customs?: any }) => <button type="button" data-place className={`part ${on ? 'on' : ''}`} title={name} onPointerDown={e => { (e.target as HTMLElement).releasePointerCapture?.(e.pointerId); pick(kind); }} onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick(kind); } }}><span><Sprite kind={kind} max={50} customs={customs} /></span><em>{name}</em></button>);
/** Cajonera lateral: arrastra una pieza a la mesa o pulsa para llevarla en la mano. */
export function Palette() {
  const [q, setQ] = useState(''), [open, setOpen] = useState<Set<Category>>(new Set(['gates', 'inputs', 'outputs'])), tool = useStore(s => s.tool), lib = useStore(s => s.library), customs = useStore(s => s.project?.customs), all = useMemo(() => ({ ...lib, ...customs }), [lib, customs]), cur = tool.t === 'place' ? tool.kind : '';
  const list = (c: Category) => (c === 'custom' ? Object.values(all).map(d => ({ kind: 'custom:' + d.id, name: d.name, desc: d.desc })) : [...REGISTRY.values()].filter(d => d.category === c && !d.hidden)).filter(d => !q || norm(d.name + ' ' + d.kind + ' ' + d.desc).includes(norm(q)));
  return <aside className="palette panel"><label className="search"><Icon n="search" s={1.5} /><input placeholder="Buscar pieza" aria-label="Buscar pieza" value={q} onChange={e => setQ(e.target.value)} /></label><div className="drawers">
    {CATS.map(c => { const l = list(c), o = !!q || open.has(c); if (q && !l.length) return null; return <div key={c} className="drawer"><button type="button" aria-expanded={o} onClick={() => { audio.play('click'); const n = new Set(open); if (n.has(c)) n.delete(c); else n.add(c); setOpen(n); }}><Icon n={o ? 'down' : 'right'} s={1} />{CATEGORY_LABEL[c]}<b>{l.length}</b></button>{o && (l.length ? <div className="parts">{l.map(d => <Part key={d.kind} kind={d.kind} name={d.name} on={cur === d.kind} customs={c === 'custom' ? all : undefined} />)}</div> : <p className="note">Selecciona piezas de la mesa y pulsa «Crear componente» para añadir los tuyos.</p>)}</div>; })}
    {q && !CATS.some(c => list(c).length) && <p className="note">Ninguna pieza coincide con «{q}».</p>}</div></aside>;
}

