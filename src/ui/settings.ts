import type { Look } from '../render/scene';
import type { AudioCfg } from '../platform/audio';

export type Action = 'undo' | 'redo' | 'copy' | 'cut' | 'paste' | 'duplicate' | 'delete' | 'rotate' | 'selectAll' | 'group' | 'ungroup' | 'fit' | 'zoomIn' | 'zoomOut' | 'play' | 'step' | 'reset' | 'save' | 'cancel' | 'custom' | 'thermal';
export const ACTIONS: Record<Action, [string, string]> = {
  play: ['Reproducir o pausar', 'Space'], step: ['Avanzar un suceso', '.'], reset: ['Reiniciar simulación', 'Shift+R'], undo: ['Deshacer', 'Ctrl+Z'], redo: ['Rehacer', 'Ctrl+Shift+Z'], copy: ['Copiar', 'Ctrl+C'], cut: ['Cortar', 'Ctrl+X'], paste: ['Pegar', 'Ctrl+V'], duplicate: ['Duplicar', 'Ctrl+D'], delete: ['Eliminar', 'Delete'], rotate: ['Rotar', 'R'], selectAll: ['Seleccionar todo', 'Ctrl+A'], group: ['Agrupar', 'Ctrl+G'], ungroup: ['Desagrupar', 'Ctrl+Shift+G'], custom: ['Crear componente', 'Ctrl+E'], fit: ['Ajustar vista', 'F'], zoomIn: ['Acercar', '+'], zoomOut: ['Alejar', '-'], thermal: ['Vista térmica', 'T'], save: ['Guardar', 'Ctrl+S'], cancel: ['Cancelar', 'Escape'],
};
export type ThemeId = 'petrol' | 'carbon' | 'ochre' | 'contrast';
export interface Theme { name: string; vars: Record<string, string>; board: string }
export const THEMES: Record<ThemeId, Theme> = {
  petrol: { name: 'Petróleo', board: '#143a40', vars: { '--bg': '#0f1a1d', '--panel': '#1d3a40', '--panel-hi': '#3a6469', '--panel-lo': '#0f2226', '--well': '#0c1719', '--ink': '#ece3c8', '--dim': '#9db5af', '--accent': '#ffb52e', '--on': '#74ff86', '--bad': '#ff6a5c', '--key': '#2b4f55', '--key-hi': '#5b8a8c' } },
  carbon: { name: 'Carbón', board: '#20282c', vars: { '--bg': '#121618', '--panel': '#2b3337', '--panel-hi': '#566469', '--panel-lo': '#161b1e', '--well': '#0d1012', '--ink': '#e6e6dc', '--dim': '#a3b0b1', '--accent': '#ffb52e', '--on': '#74ff86', '--bad': '#ff6a5c', '--key': '#3b464b', '--key-hi': '#6f8187' } },
  ochre: { name: 'Baquelita', board: '#33271f', vars: { '--bg': '#17110d', '--panel': '#4a342a', '--panel-hi': '#8a6650', '--panel-lo': '#241812', '--well': '#120c09', '--ink': '#f3e2c0', '--dim': '#c7ab8c', '--accent': '#ffc14a', '--on': '#9dff7a', '--bad': '#ff7a63', '--key': '#614535', '--key-hi': '#a5795c' } },
  contrast: { name: 'Alto contraste', board: '#050708', vars: { '--bg': '#000000', '--panel': '#10181a', '--panel-hi': '#ffffff', '--panel-lo': '#2a3436', '--well': '#000000', '--ink': '#ffffff', '--dim': '#d6e2e0', '--accent': '#ffd400', '--on': '#5cff70', '--bad': '#ff8a80', '--key': '#1d2a2d', '--key-hi': '#ffffff' } },
};
export const SIGNAL_SETS: Record<string, { name: string; c: Look['signal'] }> = {
  phosphor: { name: 'Fósforo', c: { zero: '#2f6b50', one: '#74ff86', z: '#5f8fc4', x: '#ffb52e', short: '#ff4b3e', broken: '#4a3528' } },
  classic: { name: 'Rojo y azul', c: { zero: '#3a5f9a', one: '#ff6a4a', z: '#8a8f92', x: '#ffd23e', short: '#ff2aa0', broken: '#4a3528' } },
  daltonic: { name: 'Sin rojo-verde', c: { zero: '#2a5a8c', one: '#ffd23e', z: '#8f9fa6', x: '#e07ad0', short: '#ffffff', broken: '#4f4640' } },
};
export interface Bench { wall: 'brick' | 'panel' | 'tile'; lamp: boolean; plant: boolean; cat: boolean; poster: 'schematic' | 'moon' | 'none'; rug: string }
export interface Settings {
  theme: ThemeId; signals: Look['signal']; uiScale: number; font: 'pixel' | 'legible'; light: number; particles: number; anim: boolean; perf: boolean; patterns: boolean; grid: boolean; gridStep: number;
  audio: AudioCfg; autostart: boolean; speed: number; side: 'left' | 'right'; keys: Record<Action, string>; bench: Bench; defaultZoom: number;
}
export const defaultUi = (): Settings => ({
  theme: 'petrol', signals: { ...SIGNAL_SETS.phosphor.c }, uiScale: 1, font: 'pixel', light: 1, particles: 1, anim: !globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches, perf: false, patterns: true, grid: true, gridStep: 1,
  audio: { enabled: true, volume: 0.5, ui: 0.6, ambient: 0.25, alerts: 0.7 }, autostart: true, speed: 1, side: 'left', keys: Object.fromEntries(Object.entries(ACTIONS).map(([k, v]) => [k, v[1]])) as Record<Action, string>, bench: { wall: 'brick', lamp: true, plant: true, cat: true, poster: 'schematic', rug: 'amber' }, defaultZoom: 2,
});
export const lookOf = (s: Settings): Look => ({ signal: s.signals, light: s.perf ? 0 : s.light, particles: s.perf ? 0 : s.particles, anim: s.anim, perf: s.perf, patterns: s.patterns, board: THEMES[s.theme].board, grid: s.grid, gridStep: s.gridStep, pinNames: true });
/** Convierte un evento de teclado en la notación de los atajos. */
export function keyName(e: KeyboardEvent): string { const k = e.key === ' ' ? 'Space' : e.key.length === 1 ? e.key.toUpperCase() : e.key; const sh = e.shiftKey && (/^[A-Z]$/.test(k) || k.length > 1); return (e.ctrlKey || e.metaKey ? 'Ctrl+' : '') + (e.altKey ? 'Alt+' : '') + (sh ? 'Shift+' : '') + k; }
