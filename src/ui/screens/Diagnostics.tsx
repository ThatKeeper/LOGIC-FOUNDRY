import { useState } from 'react';
import { act, useStore } from '../store';
import { rt } from '../runtime';
import { canvasApi, CircuitCanvas } from '../CircuitCanvas';
import { Transport } from '../Transport';
import { Empty, Key, Panel } from '../kit';
import { LogicAnalyzer, Multimeter, Scope, Thermometer } from '../Instruments';
import { AccidentCard, HealthBox } from '../Damage';
import { STAGE_LABEL } from '../../core/damage/damage';
import { NoProject } from './Designer';
import { ChallengeStrip } from './Academy';

export function Diagnostics() {
  const p = useStore(s => s.project), sel = useStore(s => s.sel), th = useStore(s => s.thermal), [bench, setBench] = useState<'meter' | 'thermo'>('meter'), [all, setAll] = useState(false); useStore(s => s.tick); if (!p) return <NoProject what="Abre un circuito para medirlo." />;
  const id = [...sel][0], k = id ? p.circuit.comps[id] : null, w = id ? p.circuit.wires[id] : null, bad = Object.entries(p.damage).filter(([, h]) => h.failMode || h.integrity < 1 || h.scorch > 0.02), focus = (key: string) => { const i = key.replace(/^w:/, '').split('/')[0]; act.select(new Set([i])); canvasApi.focus([i]); };
  return <div className="diag"><div className="center-col"><Transport><Key small className="opt" icon="therm" tip="Vista térmica" on={th} onClick={() => useStore.setState({ thermal: !th })}>Vista térmica</Key></Transport><ChallengeStrip /><div className="stagewrap"><CircuitCanvas mode="run" /></div>
    <div className="bench"><div className="stack"><div className="btns"><Key small on={bench === 'meter'} icon="meter" onClick={() => setBench('meter')}>Multímetro</Key><Key small on={bench === 'thermo'} icon="therm" tip="Termómetro infrarrojo" onClick={() => setBench('thermo')}>Térmico</Key></div>{bench === 'meter' ? <Multimeter /> : <Thermometer />}</div><Scope /><LogicAnalyzer /></div></div>
    <aside className="side">{(k || w) && <Panel title={rt.nameOf(w ? 'w:' + id : id)} right={<Key small icon="close" tip="Cerrar ficha" onClick={() => act.select(new Set())} />}><HealthBox id={id} kind={w ? 'wire' : k!.kind} full /></Panel>}
      <Panel title="Piezas dañadas" tape="red" right={bad.length > 0 && <Key small icon="wrench" quiet onClick={() => act.ask({ title: 'Restaurar circuito', body: `Se sustituirán o limpiarán ${bad.length} piezas. El historial de accidentes se conserva.`, ok: 'Restaurar circuito', run: () => act.repairAll() })}>Restaurar</Key>}>{bad.length ? <ul className="plain damages">{bad.map(([key, h]) => <li key={key}><button type="button" onClick={() => focus(key)}><span>{rt.nameOf(key)}</span><b className={'st' + Math.max(3, h.stage)}>{h.destroyed ? 'Destruida' : h.failMode ? { open: 'Circuito abierto', short: 'En cortocircuito', dead: 'No funciona' }[h.failMode] : h.integrity < 1 ? `Integridad ${Math.round(h.integrity * 100)} %` : 'Con hollín'}</b></button></li>)}</ul> : <Empty icon="check">Todas las piezas están sanas.</Empty>}</Panel>
      <Panel title="Historial de accidentes">{p.accidents.length ? <>{(all ? [...p.accidents].reverse() : [...p.accidents].reverse().slice(0, 4)).map(a => <details key={a.id}><summary>{a.name}: {STAGE_LABEL[a.stage].toLowerCase()}{a.repair ? ' (reparado)' : ''}</summary><AccidentCard a={a} onFocus={() => focus(a.path)} /></details>)}{p.accidents.length > 4 && <Key small onClick={() => setAll(!all)}>{all ? 'Mostrar menos' : `Ver los ${p.accidents.length}`}</Key>}</> : <Empty>Ningún accidente en este proyecto.</Empty>}</Panel></aside></div>;
}
