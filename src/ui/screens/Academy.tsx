import { useEffect, useMemo, useState } from 'react';
import { act, currentCircuit, toast, useStore, type Screen } from '../store';
import { rt } from '../runtime';
import { CHALLENGES, type CheckRow } from '../../core/academy/challenges';
import { TUTORIALS } from '../tutorials';
import { STARTERS } from '../starters';
import { Icon, Key, Pix, Tape, when } from '../kit';
import { thumb } from './Workshop';
import { audio } from '../../platform/audio';

const TRACKS = [...new Set(CHALLENGES.map(c => c.track))];
type Tab = { t: 'tutorial' | 'example' | 'challenge'; id: string };
function Board({ make }: { make: () => { circuit: any } }) { const c = useMemo(() => thumb(make().circuit, {}, 220, 110), [make]); return <Pix w={220} h={110} s={2} deps={[c]} className="boardpic" draw={g => { g.fillStyle = '#143a40'; g.fillRect(0, 0, 220, 110); if (c) g.drawImage(c, 0, 0); }} />; }
export function Academy() {
  const done = useStore(s => s.done), p = useStore(s => s.project), [sel, setSel] = useState<Tab>(() => (p?.challenge ? { t: 'challenge', id: p.challenge } : { t: 'tutorial', id: TUTORIALS[0].id })), Item = ({ t, id, title }: Tab & { title: string }) => <button type="button" className={`lesson ${sel.id === id ? 'on' : ''}`} aria-pressed={sel.id === id} onClick={() => { audio.play('click'); setSel({ t, id }); }}><span className={done[id] ? 'stamp' : ''}>{done[id] && <Icon n="check" s={1.5} />}</span>{title}</button>;
  const ch = sel.t === 'challenge' ? CHALLENGES.find(c => c.id === sel.id)! : null, tu = sel.t === 'tutorial' ? TUTORIALS.find(c => c.id === sel.id)! : null, ex = sel.t === 'example' ? STARTERS.find(c => c.id === sel.id)! : null, here = p && ch && p.challenge === ch.id;
  return <div className="academy"><aside className="cats panel"><h3>Tutoriales</h3>{TUTORIALS.map(t => <Item key={t.id} t="tutorial" id={t.id} title={t.title} />)}<h3>Ejemplos</h3>{STARTERS.map(t => <Item key={t.id} t="example" id={t.id} title={t.name} />)}{TRACKS.map(k => <div key={k}><h3>{k}</h3>{CHALLENGES.filter(c => c.track === k).map(c => <Item key={c.id} t="challenge" id={c.id} title={c.title} />)}</div>)}</aside>
    <div className="wallboard"><article className="chalk"><h2>{ch?.title ?? tu?.title ?? ex?.name}</h2>
      {ch && <><p className="q">{ch.brief}</p><p>{ch.lesson}</p>{ch.rules && <ul>{ch.rules.map(r => <li key={r}>{r}</li>)}</ul>}<Board make={ch.start} /><p className="dim">Dificultad {ch.level} de 3. {ch.track}.{done[ch.id] ? ` Superado el ${when(done[ch.id])}.` : ''}</p><div className="btns wrap">{here && <Key tone="go" icon="right" onClick={() => act.go('designer')}>Seguir con el reto</Key>}<Key tone={here ? undefined : 'go'} icon="play" onClick={() => void act.startChallenge(ch.id)}>{here || done[ch.id] ? 'Empezar de nuevo' : 'Empezar reto'}</Key></div></>}
      {tu && <><p className="q">{tu.brief}</p><ol>{tu.steps.map((s, i) => <li key={i}>{s.text}</li>)}</ol><div className="btns"><Key tone="go" icon="play" onClick={() => void startTutorial(tu.id)}>{done[tu.id] ? 'Repetir tutorial' : 'Empezar tutorial'}</Key></div></>}
      {ex && <><p className="q">{ex.desc}</p><p>{ex.note}</p><Board make={ex.make} /><div className="btns"><Key tone="go" icon="folder" onClick={() => void act.create(ex.name, { ...ex.make(), description: ex.note, folder: 'Academy' })}>Abrir en la mesa</Key></div></>}</article><i className="ledge" /></div></div>;
}
async function startTutorial(id: string) { const t = TUTORIALS.find(x => x.id === id)!; await act.create(t.title, { ...(t.start?.() ?? {}), folder: 'Academy' }, 'designer'); act.tutor(id); }

/** Franja con el enunciado del reto o el paso del tutorial, visible mientras se trabaja. */
export function ChallengeStrip() { const tu = useStore(s => s.tutorial), ch = useStore(s => s.project?.challenge), inner = useStore(s => s.editDef); return tu ? <Tutor key={tu.id} id={tu.id} /> : ch && !inner ? <Challenge key={ch} id={ch} /> : null; }
function Tutor({ id }: { id: string }) {
  const t = TUTORIALS.find(x => x.id === id)!, step = useStore(s => s.tutorial!.step), s = useStore(), i = Math.min(step, t.steps.length), cur = t.steps[i], c = currentCircuit(s), ok = !!cur && !!c && !!s.project && cur.done({ s, c, sim: rt.sim });
  useEffect(() => { if (!ok) return; const h = setTimeout(() => { const n = i + 1; useStore.setState({ tutorial: { id, step: n } }); audio.play('beep'); if (n === t.steps.length) { act.finish(id); toast(`Tutorial completado: ${t.title}`, 'ok'); } }, 350); return () => clearTimeout(h); }, [ok, i]);
  return <div className="strip"><Tape c="amber">{t.title}</Tape><div className="stripbody">{cur ? <><p><b>Paso {i + 1} de {t.steps.length}.</b> {cur.text}</p>{cur.tip && <p className="note">{cur.tip}</p>}{cur.screen && s.screen !== cur.screen && <Key small icon="right" onClick={() => act.go(cur.screen as Screen)}>Ir allí</Key>}</> : <><p>{t.end}</p><Key small icon="cap" onClick={() => { act.tutor(null); act.go('academy'); }}>Volver a Academy</Key></>}</div><Key small icon="close" tip="Cerrar tutorial" onClick={() => act.tutor(null)} /></div>;
}
function Challenge({ id }: { id: string }) {
  const ch = CHALLENGES.find(c => c.id === id), p = useStore(s => s.project)!, done = useStore(s => s.done[id]), [r, setR] = useState<{ rows: CheckRow[]; at: unknown } | null>(null), [hint, setHint] = useState(0), [mini, setMini] = useState(false); if (!ch) return null;
  const check = () => { const rows = ch.check({ circuit: p.circuit, customs: p.customs, damage: p.damage, accidents: p.accidents }), ok = rows.every(x => x.ok); setR({ rows, at: p.circuit }); if (ok) { act.finish(id); toast(`Reto superado: ${ch.title}`, 'ok'); } else audio.play('error'); }, ok = r?.rows.every(x => x.ok);
  return <div className="strip"><Tape c="amber">{ch.title}</Tape><div className="stripbody">{!mini && <><p>{ch.brief}</p>{ch.rules?.map(x => <p key={x} className="note">{x}.</p>)}{hint > 0 && ch.hints.slice(0, hint).map(h => <p key={h} className="note">Pista: {h}</p>)}{r && <ul className={`plain checks ${r.at !== p.circuit ? 'old' : ''}`}>{r.rows.map((x, i) => <li key={i} className={x.ok ? 'st0' : 'st5'}><Icon n={x.ok ? 'check' : 'close'} s={1.5} /><span>{x.label}{x.detail && `. ${x.detail}`}</span></li>)}</ul>}</>}
    <div className="btns wrap"><Key small tone="go" icon="check" quiet onClick={check}>Comprobar</Key>{!mini && hint < ch.hints.length && <Key small icon="info" onClick={() => setHint(hint + 1)}>{hint ? 'Otra pista' : 'Pista'}</Key>}{!mini && <Key small icon="eye" onClick={() => act.ask({ title: 'Ver un ejemplo', body: 'Se abrirá una solución posible en un proyecto aparte. El tuyo no cambia.', ok: 'Ver ejemplo', run: () => { const s = ch.solution(); void act.create(`${ch.title} (ejemplo)`, { circuit: s.circuit, damage: s.damage ?? {}, folder: 'Academy' }); } })}>Ver un ejemplo</Key>}{(ok || done) && <Key small icon="cap" onClick={() => act.go('academy')}>Más retos</Key>}</div></div><Key small icon={mini ? 'down' : 'up'} tip={mini ? 'Mostrar enunciado' : 'Plegar'} onClick={() => setMini(!mini)} /></div>;
}
