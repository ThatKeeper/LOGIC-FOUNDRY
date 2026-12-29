import { act, useStore } from './store';
import { Icon, Key, Sel, simTime } from './kit';
import { rt, SPEEDS } from './runtime';
import { ACTIONS, type Action } from './settings';

export const useTip = () => { const k = useStore(s => s.settings.keys); return (a: Action, t = ACTIONS[a][0]) => `${t} (${k[a]})`; };
export function Transport({ children, big }: { children?: any; big?: boolean }) {
  const run = useStore(s => s.running), p = useStore(s => s.project), tip = useTip(); useStore(s => s.tick); if (!p) return null; const m = rt.sim, slow = run && rt.real < 0.8 && rt.real > 0;
  return <div className={`transport ${big ? 'big' : ''}`}><div className="keys">
    <Key icon={run ? 'pause' : 'play'} tone={run ? 'warn' : 'go'} on={run} quiet onClick={() => act.play()} tip={tip('play', run ? 'Pausar' : 'Reproducir')} /><Key icon="back" onClick={() => rt.back()} tip="Volver al estado anterior" /><Key icon="step" onClick={() => rt.step()} tip={tip('step')} /><Key icon="clock" onClick={() => rt.step('clock')} tip="Avanzar hasta el siguiente flanco de reloj" /><Key icon="reset" onClick={() => rt.reset()} tip={tip('reset')} /></div>
    <div className="lcd" title="Tiempo simulado"><b>{simTime(m?.time ?? 0)}</b>{slow && <em title="El circuito exige más cálculo del que cabe en tiempo real">{Math.round(rt.real * 100)} % de la velocidad pedida</em>}</div>
    <label className="inline"><Icon n="clock" s={1.5} /><Sel label="Velocidad de simulación" v={p.settings.speed} set={v => act.sim({ speed: v })} opts={SPEEDS.some(o => o[0] === p.settings.speed) ? SPEEDS : [[p.settings.speed, '×' + p.settings.speed], ...SPEEDS]} /></label>{children}</div>;
}
