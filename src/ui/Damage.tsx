import { act, useStore } from './store';
import { rt } from './runtime';
import { Key, Pix, Row, when } from './kit';
import { formatQty, STAGE_LABEL, type Accident, type Health } from '../core/damage/damage';
import { toolsFor, type Tool } from '../core/damage/repair';
import { CAUSE_LABEL, type ThermalSpec } from '../core/components/types';
import { text } from '../render/pixel';
import { isCustom } from '../core/project/model';
import type { IconName } from './icons';

export const TOOLS: Record<Tool, [string, IconName, string]> = { replace: ['Sustituir', 'wrench', 'Pone una pieza nueva'], solder: ['Resoldar', 'bolt', 'Repara contactos y pistas; la pieza queda al 92 %'], clean: ['Limpiar', 'broom', 'Quita hollín y marcas de calor'], fuse: ['Cambiar fusible', 'fire', 'Pone un fusible nuevo del mismo valor'], wire: ['Reemplazar cable', 'wire', 'Tiende un cable nuevo por la misma ruta'] };
/** Gráfica de temperatura con los umbrales de la pieza. */
export function ThermalGraph({ pts, spec, w = 250, h = 70, live }: { pts: [number, number][]; spec?: ThermalSpec | null; w?: number; h?: number; live?: any }) {
  return <Pix w={w} h={h} s={1} fill live={false} deps={[pts, pts.length, live]} className="screenish" label="Historial térmico" draw={g => {
    g.fillStyle = '#07130f'; g.fillRect(0, 0, w, h); if (pts.length < 2) { text(g, 'Sin datos térmicos', w / 2, h / 2 - 3, '#4f8f7c', 'c'); return; }
    const t0 = pts[0][0], t1 = pts[pts.length - 1][0], hi = Math.max(60, ...pts.map(p => p[1])) * 1.1, X = (t: number) => ((t - t0) / (t1 - t0 || 1)) * (w - 26) + 24, Y = (T: number) => h - 11 - (T / hi) * (h - 16);
    for (const [T, c] of [[spec?.tDamage, '#ffb52e'], [spec?.tFail, '#ff4b3e']] as [number | undefined, string][]) if (T && T < hi) { g.fillStyle = c; for (let x = 24; x < w; x += 4) g.fillRect(x, Math.round(Y(T)), 2, 1); }
    g.fillStyle = '#74ff86'; let px = X(t0), py = Y(pts[0][1]); for (const [t, T] of pts) { const x = X(t), y = Y(T), n = Math.max(1, Math.ceil(Math.max(Math.abs(x - px), Math.abs(y - py)))); for (let i = 1; i <= n; i++) g.fillRect(Math.round(px + ((x - px) * i) / n), Math.round(py + ((y - py) * i) / n), 1, 1); px = x; py = y; }
    text(g, Math.round(hi / 1.1) + '°', 1, 3, '#7fbfa8'); text(g, '0°', 1, h - 14, '#7fbfa8'); text(g, (t1 - t0 < 1 ? ((t1 - t0) * 1000).toFixed(0) + ' ms' : (t1 - t0).toFixed(1) + ' s'), w - 2, h - 7, '#7fbfa8', 'r');
  }} />;
}
export function AccidentCard({ a, onFocus }: { a: Accident; onFocus?: () => void }) {
  return <article className={`accident st${a.stage}`}><header><strong>{a.name}</strong><span>{STAGE_LABEL[a.stage]}</span></header><p>{a.summary}</p>
    <Row l="Cuándo">{a.t.toFixed(3)} s de simulación{a.date && `, ${when(a.date)}`}</Row><Row l="Causa">{CAUSE_LABEL[a.cause]}</Row><Row l="Límite superado">{a.param}: {formatQty(a.value, a.unit)} (máx. {formatQty(a.limit, a.unit)})</Row><Row l="Estado anterior">{STAGE_LABEL[a.stageBefore]}</Row><Row l="Temperatura">{a.temp.toFixed(0)} °C</Row>
    {a.consequences.length > 0 && <Row l="Consecuencias"><ul>{a.consequences.map((c, i) => <li key={i}>{c}</li>)}</ul></Row>}<Row l="Reparación">{a.repair ? `${a.repair.tool}, ${when(a.repair.date)}` : a.stage === 6 ? 'No se puede reparar: hay que sustituir la pieza' : 'Pendiente'}</Row>
    {a.thermal.length > 1 && <ThermalGraph pts={a.thermal} />}{onFocus && <Key small icon="eye" onClick={onFocus}>Ver en el circuito</Key>}</article>;
}
/** Salud de una pieza, historial y herramientas aplicables. */
export function HealthBox({ id, kind, full }: { id: string; kind: string; full?: boolean }) {
  const tick = useStore(s => s.tick), p = useStore(s => s.project)!, inner = useStore(s => s.editDef), wire = kind === 'wire', m = rt.sim, key = wire ? 'w:' + id : id; void tick;
  const h: Health | null | undefined = wire ? m?.thermals.get(key)?.h ?? p.damage[key] : m?.topHealth(id) ?? p.damage[id], th = m?.thermals.get(key), tools = inner ? [] : wire || !isCustom(kind) ? toolsFor(kind, h ?? undefined) : [...new Set(Object.entries(p.damage).filter(([k]) => k.startsWith(id + '/')).flatMap(([k, d]) => toolsFor(m?.nl.byPath.get(k)?.kind ?? 'x', d)))], acc = p.accidents.filter(a => (a.target === 'wire' ? 'w:' + a.path : a.path) === key || a.path.startsWith(id + '/'));
  if (!h) return <p className="note">Sin modelo térmico: esta pieza no puede averiarse.</p>;
  return <div className="health"><Row l="Estado"><b className={`st${h.stage}`}>{STAGE_LABEL[h.stage]}</b></Row><Row l="Temperatura">{h.temp.toFixed(1)} °C</Row><Row l="Integridad"><i className={`gauge ${h.integrity < 0.5 ? 'bad' : h.integrity < 0.9 ? 'mid' : ''}`}><i style={{ width: `${h.integrity * 100}%` }} /></i> {Math.round(h.integrity * 100)} %</Row>{h.scorch > 0.02 && <Row l="Hollín">{Math.round(h.scorch * 100)} %</Row>}
    {th && th.hist.length > 1 && (full || h.temp > 45) && <ThermalGraph pts={th.hist} spec={th.spec} live={tick} />}
    {tools.length > 0 && <div className="btns wrap">{tools.map(t => <Key key={t} small icon={TOOLS[t][1]} tip={TOOLS[t][2]} quiet onClick={() => act.repair(key, kind, t)}>{TOOLS[t][0]}</Key>)}</div>}
    {acc.length > 0 && !full && <p className="note">{acc.length === 1 ? 'Un accidente registrado' : `${acc.length} accidentes registrados`}. <button type="button" className="link" onClick={() => act.go('diagnostics')}>Ver en Diagnostics</button></p>}
    {full && [...acc].reverse().map(a => <AccidentCard key={a.id} a={a} />)}</div>;
}
