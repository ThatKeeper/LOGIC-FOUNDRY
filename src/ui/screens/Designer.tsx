import { act, currentCircuit, useStore } from '../store';
import { canvasApi, CircuitCanvas } from '../CircuitCanvas';
import { Palette } from '../Palette';
import { CustomDialog, Inspector } from '../Inspector';
import { Transport, useTip } from '../Transport';
import { askNew, Empty, Key, Panel } from '../kit';
import { runAction } from '../App';
import { ChallengeStrip } from './Academy';

export function NoProject({ what }: { what: string }) { const m = useStore(s => s.metas).filter(x => !x.template).slice(0, 5); return <div className="noproject"><Panel title="Mesa vacía"><Empty icon="wire">{what}</Empty><div className="btns center"><Key tone="go" icon="plus" onClick={askNew}>Circuito nuevo</Key><Key icon="folder" onClick={() => act.go('projects')}>Project Library</Key></div>{m.length > 0 && <><h3>Recientes</h3><ul className="plain recents">{m.map(x => <li key={x.id}><button type="button" onClick={() => void act.open(x.id, useStore.getState().screen)}>{x.name}</button></li>)}</ul></>}</Panel></div>; }
export function EditTools() {
  const tool = useStore(s => s.tool), u = useStore(s => s.undo.length), r = useStore(s => s.redo.length), th = useStore(s => s.thermal), tip = useTip(), set = (t: any) => useStore.setState({ tool: { t } });
  return <div className="toolstrip" role="toolbar" aria-label="Herramientas"><Key icon="arrow" on={tool.t === 'select'} tip="Seleccionar y mover" onClick={() => set('select')} /><Key icon="wire" on={tool.t === 'wire'} tip="Cablear: también desde el medio de otro cable" onClick={() => set('wire')} /><Key icon="hand" on={tool.t === 'pan'} tip="Desplazar la vista (también con botón derecho)" onClick={() => set('pan')} /><hr />
    <Key icon="undo" disabled={!u} tip={tip('undo')} quiet onClick={() => act.undo()} /><Key icon="redo" disabled={!r} tip={tip('redo')} quiet onClick={() => act.redo()} /><hr /><Key icon="zin" tip={tip('zoomIn')} onClick={() => canvasApi.zoom(1)} /><Key icon="zout" tip={tip('zoomOut')} onClick={() => canvasApi.zoom(-1)} /><Key icon="fit" tip={tip('fit')} onClick={() => canvasApi.fit()} /><Key icon="therm" on={th} tip={tip('thermal')} onClick={() => runAction('thermal')} /></div>;
}
/** Migas para volver del interior de un componente. */
export function InnerBar() { const id = useStore(s => s.editDef), n = useStore(s => (s.editDef ? s.project?.customs[s.editDef]?.name : '')), pn = useStore(s => s.project?.name); if (!id) return null; return <div className="innerbar"><Key small icon="left" onClick={() => act.editInner(null)}>Volver a {pn}</Key><span>Interior de <b>{n}</b>. Los cambios afectan a todas sus copias.</span></div>; }
export function Designer() {
  const p = useStore(s => s.project), empty = useStore(s => { const c = currentCircuit(s); return !!c && !Object.keys(c.comps).length; }), placing = useStore(s => s.tool.t === 'place'); if (!p) return <NoProject what="Abre un proyecto o empieza un circuito nuevo." />;
  return <div className="designer"><Palette /><div className="center-col"><Transport><Key small className="opt" icon="cpu" tip="Crear componente con la selección" onClick={() => runAction('custom')}>Crear componente</Key><Key small className="opt" icon="star" tip="Guardar versión" onClick={() => act.ask({ title: 'Guardar versión', body: 'Guarda una copia del circuito, sus averías y su programa. Podrás volver a ella desde Project Library.', fields: [{ key: 'n', label: 'Nombre', value: `Versión ${p.versions.length + 1}` }], ok: 'Guardar versión', run: v => act.version(v.n) })}>Guardar versión</Key></Transport><InnerBar /><ChallengeStrip />
    <div className="stagewrap"><CircuitCanvas mode="edit" /><EditTools />{empty && !placing && <div className="hint">Arrastra una pieza desde la cajonera.<br />Tira de un terminal para cablear.</div>}</div></div><aside className="side"><Inspector /></aside><CustomDialog /></div>;
}

