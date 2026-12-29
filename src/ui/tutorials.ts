import type { useStore, Screen } from './store';
import type { Circuit, Comp } from '../core/project/model';
import type { Simulator } from '../core/sim/simulator';
import { STARTERS } from './starters';

type S = ReturnType<typeof useStore.getState>;
export interface TutCtx { s: S; c: Circuit; sim: Simulator | null }
export interface TutStep { text: string; tip?: string; screen?: Screen; done: (x: TutCtx) => boolean }
export interface Tutorial { id: string; title: string; brief: string; steps: TutStep[]; end: string; start?: () => { circuit: Circuit } }

const of = (c: Circuit, ...k: string[]) => Object.values(c.comps).filter(x => k.includes(x.kind)), first = (c: Circuit, k: string): Comp | undefined => of(c, k)[0];
/** ¿Hay un camino de cables entre dos terminales? */
const joined = (x: TutCtx, a?: Comp, at = '', b?: Comp, bt = '') => { if (!a || !b || !x.sim) return false; const n = x.sim.nodeOf(a.id, at), m = x.sim.nodeOf(b.id, bt); return n >= 0 && m >= 0 && x.sim.nl.nodeNet[n] === x.sim.nl.nodeNet[m]; };
const high = (x: TutCtx, k?: Comp, t = '') => { if (!k || !x.sim) return false; const n = x.sim.nodeOf(k.id, t); if (n < 0) return false; const l = x.sim.logic(n); return !l.b && l.a > 0; };

export const TUTORIALS: Tutorial[] = [
  { id: 't-first', title: 'Tu primer circuito', brief: 'Coloca piezas, cabléalas y mira cómo pasa la señal.', end: 'Ya sabes colocar, cablear y accionar. Todo lo demás son piezas nuevas con las mismas manos.', steps: [
    { text: 'Arrastra dos interruptores a la mesa.', tip: 'Están en el cajón Inputs. También puedes pulsar la pieza y luego la mesa.', done: x => of(x.c, 'switch').length >= 2 }, { text: 'Coloca una compuerta AND y un LED indicador a su derecha.', tip: 'Cajones Logic Gates y Outputs. Escape suelta la pieza que llevas en la mano.', done: x => !!first(x.c, 'and') && !!first(x.c, 'led') },
    { text: 'Tira de un cable desde la salida de cada interruptor hasta una entrada de la AND.', tip: 'Los terminales son los puntos metálicos del borde. Pulsa sobre uno y arrastra.', done: x => { const g = first(x.c, 'and'), sw = of(x.c, 'switch'); return ['A', 'B'].every(t => sw.some(s => joined(x, s, 'Y', g, t))); } }, { text: 'Une la salida de la AND con el LED.', done: x => joined(x, first(x.c, 'and'), 'Y', first(x.c, 'led'), 'A') },
    { text: 'Pon en marcha la simulación.', tip: 'Con la tecla verde de arriba o la barra espaciadora.', done: x => x.s.running }, { text: 'Haz clic en los dos interruptores hasta que el LED se encienda.', tip: 'El cable claro lleva un 1.', done: x => high(x, first(x.c, 'led'), 'A') },
  ] },
  { id: 't-burn', title: 'Quemar y reparar', brief: 'Provoca un accidente, averigua la causa y arréglalo sin borrar la historia.', end: 'Las averías se guardan con el proyecto. El historial conserva la causa aunque repares la pieza.', start: () => STARTERS.find(s => s.id === 's-burn')!.make(), steps: [
    { text: 'Enciende la fuente con un clic y deja correr la simulación.', tip: 'Fíjate en el LED: nada limita su corriente.', done: x => Object.values(x.s.project!.damage).some(h => h.failMode) }, { text: 'Algo se ha quemado. Ve a Diagnostics.', screen: 'diagnostics', done: x => x.s.screen === 'diagnostics' }, { text: 'Selecciona el LED averiado y lee la causa en su ficha.', done: x => x.s.screen === 'diagnostics' && [...x.s.sel].some(i => x.c.comps[i]?.kind === 'led-e') },
    { text: 'Apaga la fuente antes de tocar nada.', tip: 'Haz clic sobre ella.', done: x => first(x.c, 'psu-adj')?.props.on === false }, { text: 'Selecciona de nuevo el LED y pulsa «Sustituir».', done: x => { const l = first(x.c, 'led-e'); return !!l && !x.s.project!.damage[l.id]?.failMode; } }, { text: 'Vuelve a Circuit Designer e intercala una resistencia de al menos 180 Ω entre el fusible y el LED.', tip: 'Borra el cable que va directo al LED, coloca la resistencia y ajusta su valor en la ficha.', screen: 'designer', done: x => { const l = first(x.c, 'led-e'); return !joined(x, first(x.c, 'fuse'), 'B', l, 'A') && of(x.c, 'resistor').some(r => r.props.ohms >= 180 && (joined(x, r, 'A', l, 'A') || joined(x, r, 'B', l, 'A'))); } },
    { text: 'Enciende otra vez la fuente. El LED debe lucir sin averiarse.', done: x => { const l = first(x.c, 'led-e'); return !!l && Math.abs(x.sim?.ecomp(l.id)?.i ?? 0) > 0.004 && !x.s.project!.damage[l.id]?.failMode; } },
  ] },
  { id: 't-measure', title: 'Medir antes de opinar', brief: 'Voltímetro, pinza amperimétrica y osciloscopio sobre un circuito real.', end: 'Los instrumentos leen los mismos datos con los que calcula el motor. Si algo falla, mide antes de cambiar piezas.', start: () => STARTERS.find(s => s.id === 's-led')!.make(), steps: [
    { text: 'Cierra el interruptor eléctrico para que luzca el LED.', done: x => first(x.c, 'switch-e')?.props.on === true && x.s.running }, { text: 'Entra en Diagnostics.', screen: 'diagnostics', done: x => x.s.screen === 'diagnostics' }, { text: 'Coloca la punta roja en un lado de la resistencia y la negra en el otro.', tip: 'Pulsa «Punta roja» y después el terminal.', done: x => { const m = x.s.meter, r = first(x.c, 'resistor'); return m.mode === 'V' && joined(x, x.c.comps[m.red?.c ?? ''], m.red?.t, r, 'A') !== joined(x, x.c.comps[m.red?.c ?? ''], m.red?.t, r, 'B') && !!m.black && joined(x, x.c.comps[m.black.c], m.black.t, r, 'A') !== joined(x, x.c.comps[m.black.c], m.black.t, r, 'B') && !(joined(x, x.c.comps[m.red!.c], m.red!.t, x.c.comps[m.black.c], m.black.t)); } },
    { text: 'Cambia a amperímetro y pon la pinza en un cable. Comprueba que corriente × resistencia da la tensión de antes.', done: x => x.s.meter.mode === 'A' && !!x.s.meter.wire }, { text: 'Añade una sonda del osciloscopio en el LED.', done: x => x.s.project!.probes.some(q => q.tool === 'scope') },
  ] },
  { id: 't-module', title: 'Tu propia pieza', brief: 'Convierte un medio sumador en un componente reutilizable.', end: 'Tu pieza está en la biblioteca, lista para cualquier proyecto. Así se construye una computadora: módulo a módulo.', start: () => { const { circuit } = STARTERS.find(s => s.id === 's-lamp')!.make(); return { circuit }; }, steps: [
    { text: 'Añade una compuerta AND debajo de la XOR.', done: x => !!first(x.c, 'and') }, { text: 'Conecta sus entradas a los mismos dos interruptores que la XOR.', done: x => ['A', 'B'].every(t => of(x.c, 'switch').some(s => joined(x, s, 'Y', first(x.c, 'and'), t))) }, { text: 'Selecciona las dos compuertas a la vez.', tip: 'Arrastra un recuadro desde la mesa vacía, o usa Mayús y clic.', done: x => { const a = first(x.c, 'and'), b = first(x.c, 'xor'); return !!a && !!b && x.s.sel.has(a.id) && x.s.sel.has(b.id); } },
    { text: 'Pulsa «Crear componente» y ponle nombre.', done: x => Object.values(x.c.comps).some(k => k.kind.startsWith('custom:')) }, { text: 'Haz doble clic en tu pieza para ver su interior.', done: x => !!x.s.editDef }, { text: 'Vuelve al circuito principal con la tecla de la franja ámbar.', done: x => !x.s.editDef },
  ] },
];
