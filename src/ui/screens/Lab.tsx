import { act, useStore } from '../store';
import { rt } from '../runtime';
import { CircuitCanvas } from '../CircuitCanvas';
import { Transport } from '../Transport';
import { Empty, Key, Num, Panel, Row, Sel, simTime, Slider, Toggle } from '../kit';
import { LogicAnalyzer } from '../Instruments';
import { Inspector } from '../Inspector';
import { NoProject } from './Designer';
import { ChallengeStrip } from './Academy';

export function Lab() {
  const p = useStore(s => s.project), sel = useStore(s => s.sel); useStore(s => s.tick); if (!p) return <NoProject what="Abre un circuito para ponerlo en marcha." />;
  const m = rt.sim, H = rt.history, ck = Object.values(p.circuit.comps).filter(k => k.kind === 'clock'), i = H.findLastIndex(s => s.engine.time <= (m?.time ?? 0));
  return <div className="lab"><div className="center-col"><Transport big><Key small className="opt" icon="step" tip="Avanzar 1 ms" onClick={() => rt.step('ms')}>1 ms</Key></Transport><ChallengeStrip /><div className="stagewrap"><CircuitCanvas mode="run" /></div>
    <div className="bench two"><div className="device"><h3>Historial de estados</h3>{H.length > 1 ? <><Slider label="Volver a un instante" v={Math.max(0, i)} min={0} max={H.length - 1} set={v => rt.seek(v)} fmt={v => simTime(H[v]?.engine.time ?? 0)} /><p className="note">{H.length} instantáneas, desde {simTime(H[0].engine.time)}. Al retroceder, la simulación queda en pausa y puedes seguir desde ahí. Las averías no se deshacen.</p></> : <p className="note">Pon en marcha el circuito: se guarda una instantánea cada pocas décimas de segundo.</p>}<div className="btns"><Key small icon="back" onClick={() => rt.back()}>Estado anterior</Key></div></div><LogicAnalyzer compact /></div></div>
    <aside className="side">{sel.size > 0 ? <Inspector ro /> : <><Panel title="Relojes">{ck.length ? ck.map(k => <div key={k.id} className="clockrow"><Toggle v={k.props.run} set={run => act.setProps(k.id, { run })} label={k.label || 'Reloj'} /><Row l="Frecuencia"><Num label="Frecuencia" v={k.props.hz} min={0.01} max={1e7} unit="Hz" set={hz => act.setProps(k.id, { hz })} /></Row><div className="btns">{[1, 10, 100, 1000].map(h => <Key key={h} small on={k.props.hz === h} onClick={() => act.setProps(k.id, { hz: h })}>{h < 1000 ? h : '1k'}</Key>)}</div></div>) : <Empty icon="clock">Este circuito no tiene generador de reloj.</Empty>}</Panel>
      <Panel title="Condiciones"><Toggle v={p.settings.electrical} set={electrical => act.sim({ electrical })} label="Física eléctrica y térmica" /><p className="note">{p.settings.electrical ? 'Los componentes se calientan y pueden averiarse.' : 'Sólo se calcula la lógica. Las piezas eléctricas no funcionan.'}</p><Slider label="Temperatura ambiente" v={p.settings.ambient} min={-20} max={60} set={ambient => act.sim({ ambient })} fmt={v => v + ' °C'} /><Row l="Paso eléctrico"><Sel label="Paso eléctrico" v={p.settings.dt} set={dt => act.sim({ dt })} opts={[[1e-5, '10 µs'], [1e-4, '0,1 ms'], [1e-3, '1 ms'], [5e-3, '5 ms']]} /></Row><p className="note">Un paso menor reproduce mejor los transitorios rápidos y exige más cálculo.</p></Panel>
      <Panel title="Motor">{m && <><Row l="Sucesos lógicos">{m.engine.events.toLocaleString('es')}</Row><Row l="Cálculos eléctricos">{m.solves.toLocaleString('es')}</Row><Row l="Redes">{m.nl.nets.length}</Row><Row l="Piezas simuladas">{m.nl.comps.length}</Row><Row l="Ritmo alcanzado">{rt.real ? Math.min(100, Math.round(rt.real * 100)) + ' %' : 'Sin medir'}</Row></>}</Panel></>}</aside></div>;
}
