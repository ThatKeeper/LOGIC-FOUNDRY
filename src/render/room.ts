import { C, Pen, dither, g2d, glow, hash, mix, mkCanvas, text } from './pixel';
import { segs } from './sprites';
import type { Bench } from '../ui/settings';

/** Medidas del taller en píxeles de arte. La pared y el suelo se prolongan para llenar cualquier ventana. */
export const ROOM = { w: 380, h: 236, floor: 176 };
export interface Spot { id: 'library' | 'academy' | 'incidents' | 'diagnostics' | 'designer' | 'lab' | 'foundry' | 'projects' | 'settings'; label: string; x: number; y: number; w: number; h: number }
export const SPOTS: Spot[] = [
  { id: 'library', label: 'Component Library', x: 10, y: 72, w: 62, h: 116 }, { id: 'academy', label: 'Foundry Academy', x: 84, y: 20, w: 84, h: 50 }, { id: 'incidents', label: 'Diagnostics', x: 184, y: 20, w: 62, h: 42 },
  { id: 'diagnostics', label: 'Diagnostics', x: 90, y: 100, w: 48, h: 36 }, { id: 'designer', label: 'Circuit Designer', x: 142, y: 112, w: 58, h: 30 }, { id: 'lab', label: 'Simulation Lab', x: 204, y: 106, w: 40, h: 30 },
  { id: 'foundry', label: 'Computer Foundry', x: 248, y: 84, w: 56, h: 54 }, { id: 'projects', label: 'Project Library', x: 318, y: 92, w: 48, h: 96 }, { id: 'settings', label: 'Settings', x: 324, y: 26, w: 36, h: 46 },
];
export interface RoomState { bench: Bench; days: number; running: boolean; project: boolean; hurt: boolean; light: number; anim: boolean; hover: string | null; mini: HTMLCanvasElement | null; wave: number[]; psu: [number, number]; screen: string[] }
const RUG: Record<string, [string, string]> = { amber: ['#8a4a1c', '#d98a2e'], petrol: ['#1c4a52', '#58989a'], red: ['#6e2420', '#c4544a'], none: ['', ''] };
export const RUGS = Object.keys(RUG);

function wall(p: Pen, W: number, F: number, kind: Bench['wall'], ox: number) {
  if (kind === 'brick') { p.r(0, 0, W, F, '#1a2b30'); for (let y = 0; y * 8 < F; y++) for (let x = -1; x * 16 < W + 16; x++) { const X = x * 16 + (y & 1 ? 8 : 0) + (ox % 16), h = hash(x, y, 5), c = mix('#294850', h > 0.8 ? '#3a6068' : h < 0.2 ? '#1c343b' : '#294850', 0.8); p.r(X, y * 8, 15, 7, c).r(X, y * 8, 15, 1, mix(c, '#ffffff', 0.09)).r(X, y * 8 + 6, 15, 1, mix(c, '#000000', 0.18)); if (h > 0.93) p.r(X + 4, y * 8 + 3, 5, 1, mix(c, '#000000', 0.25)); } }
  else if (kind === 'panel') { p.r(0, 0, W, F, '#3a4a4e'); for (let x = (ox % 48) - 48; x < W; x += 48) { p.r(x, 0, 47, F, '#3f5358').r(x, 0, 1, F, '#5b7277').r(x + 46, 0, 2, F, '#1d282b'); for (let y = 6; y < F; y += 40) { p.screw(x + 4, y); p.screw(x + 40, y); } } for (let y = 0; y < F; y++) for (let x = 0; x < W; x++) if (hash(x, y >> 1, 9) > 0.985) p.r(x, y, 1, 1, '#33454a'); }
  else { p.r(0, 0, W, F, '#1e3a3d'); for (let y = 0; y * 12 < F; y++) for (let x = -1; x * 12 < W; x++) { const X = x * 12 + (ox % 12), c = y * 12 > F - 78 ? mix('#2f6b72', '#1c4a52', hash(x, y) * 0.5) : mix('#b9bfa8', '#9fa892', hash(x, y) * 0.6); const d = mix(c, '#0b1013', 0.35); p.r(X, y * 12, 11, 11, d).r(X, y * 12, 11, 1, mix(d, '#ffffff', 0.2)).r(X, y * 12, 1, 11, mix(d, '#ffffff', 0.12)); } }
}
function floor(p: Pen, W: number, F: number, H: number) { p.r(0, F, W, H - F, '#2b2019'); for (let y = F, r = 0; y < H; y += 10, r++) { const x0 = Math.floor(hash(r, 3) * 60) - 60; for (let x = x0; x < W; x += 60) { const c = mix('#4d3626', '#38271b', hash(x, r)); p.r(x, y, 59, 9, c).r(x, y, 59, 1, mix(c, '#ffffff', 0.08)); for (let i = 0; i < 4; i++) { const a = Math.floor(hash(x, r, i) * 44); p.r(x + a, y + 2 + ((i * 2) % 6), 8 + Math.floor(hash(i, x) * 8), 1, mix(c, '#000000', 0.2)); } } } p.r(0, F - 7, W, 7, '#17262a').r(0, F - 7, W, 1, '#34545b').r(0, F, W, 2, '#120d0a'); }

const cache: { k: string; c: HTMLCanvasElement | null } = { k: '', c: null };
/** Todo lo que no se mueve, dibujado una sola vez. */
function still(W: number, H: number, ox: number, oy: number, b: Bench) {
  const k = [W, H, JSON.stringify(b)].join(); if (cache.k === k && cache.c) return cache.c; const c = mkCanvas(W, H), g = g2d(c), p = new Pen(g), F = oy + ROOM.floor; wall(p, W, F, b.wall, ox); floor(p, W, F, H); g.translate(ox, oy);
  // Tubo eléctrico que alimenta el cuadro y el tablón
  p.r(-ox, 10, W, 3, '#7f9094').r(-ox, 10, W, 1, '#b4c2c0').r(-ox, 13, W, 1, '#0b1013'); p.r(340, 12, 3, 16, '#7f9094').r(214, 12, 3, 10, '#7f9094'); for (let x = 20; x < 380; x += 70) p.box(x, 8, 6, 7, C.steel1);
  if (b.rug !== 'none') { const [a, d] = RUG[b.rug] ?? RUG.amber; for (let y = 0; y < 30; y++) { const s = Math.round(y * 0.8); p.r(110 - s, 196 + y, 170 + 2 * s, 1, y < 2 || y > 27 ? d : y === 5 || y === 24 ? d : a); if (y % 3 === 0) p.r(108 - s, 196 + y, 2, 1, C.bone2).r(280 + s, 196 + y, 2, 1, C.bone2); } for (let i = 0; i < 9; i++) p.blob(120 + i * 17, 207, 9, 8, (x, y) => Math.abs(x - 4.5) + Math.abs(y - 4) < 4, d, a); }
  // Ventanales altos: sólo se ven cuando la ventana deja pared de sobra
  if (oy > 58) for (const x of [26, 146, 266]) { p.box(x, -54, 88, 42, C.steel1).r(x + 3, -51, 82, 36, '#0d1a2c'); for (let y = 0; y < 36; y++) for (let i = 0; i < 82; i++) if (dither(i, y, y / 60)) p.r(x + 3 + i, -51 + y, 1, 1, '#1b3350'); for (let i = 0; i < 9; i++) { const w = 6 + Math.floor(hash(i, x) * 9), h = 5 + Math.floor(hash(i, x, 2) * 16), X = x + 3 + i * 9; p.r(X, -15 - h, Math.min(w, x + 85 - X), h, '#0a121c'); for (let q = 0; q < 4; q++) if (hash(i, q, x) > 0.55) p.r(X + 1 + (q % 2) * 3, -13 - h + (q >> 1) * 4, 1, 1, '#d9a84a'); } for (const q of [22, 43, 64]) p.r(x + q, -51, 2, 36, C.steel1); p.r(x + 3, -34, 82, 2, C.steel1).r(x - 2, -13, 92, 4, C.steel2).r(x - 2, -9, 92, 1, C.ink); }
  // Pizarra
  p.box(82, 18, 88, 54, C.wood2).box(85, 21, 82, 45, '#17352c'); p.r(90, 68, 30, 2, C.wood3).r(94, 67, 9, 1, '#f4f4ea').r(108, 67, 5, 1, C.amber); const ch = '#cfe3d6'; text(g, 'S = A×B + C', 91, 26, ch); p.r(90, 35, 34, 1, '#7fa595'); text(g, 'A B C  S', 91, 38, ch); ['0 0 1  1', '1 1 0  1'].forEach((t, i) => text(g, t, 91, 46 + i * 8, '#a9c9b8')); p.line(130, 40, 138, 40, ch).line(130, 46, 138, 46, ch).line(138, 37, 138, 49, ch).line(138, 37, 146, 38, ch).line(146, 38, 151, 43, ch).line(151, 43, 146, 48, ch).line(146, 48, 138, 49, ch).line(151, 43, 160, 43, ch); p.line(130, 58, 158, 58, '#7fa595').line(132, 56, 132, 60, ch).line(140, 52, 140, 58, ch).line(140, 52, 148, 52, ch).line(148, 52, 148, 58, ch);
  // Tablón de accidentes
  p.box(182, 18, 66, 46, '#a86a10').box(184, 20, 62, 42, '#1b1f21'); for (let x = 184; x < 246; x += 8) p.r(x, 20, 4, 3, C.amber).r(x + 2, 59, 4, 3, C.amber); text(g, 'DÍAS SIN', 215, 26, C.bone, 'c'); text(g, 'AVERÍAS', 215, 52, C.bone, 'c'); p.well(196, 33, 38, 17, '#160b0a');
  // Póster
  if (b.poster !== 'none') { p.box(262, 22, 48, 50, C.bone); if (b.poster === 'schematic') { p.r(264, 24, 44, 46, '#1f4d6b'); for (let i = 0; i < 44; i += 6) p.r(264 + i, 24, 1, 46, '#2a5f82').r(264, 24 + i, 44, 1, '#2a5f82'); const w = '#d9ecf5'; p.o(278, 36, 16, 16, w).line(264, 40, 277, 40, w).line(264, 48, 277, 48, w).line(294, 44, 307, 44, w).line(286, 52, 286, 62, w).line(280, 62, 292, 62, w).line(283, 64, 289, 64, w); text(g, 'FOUNDRY', 286, 27, w, 'c'); } else { p.r(264, 24, 44, 46, '#0c1024'); for (let i = 0; i < 26; i++) p.r(265 + Math.floor(hash(i, 1) * 42), 25 + Math.floor(hash(i, 2) * 44), 1, 1, i % 4 ? '#9fb0d8' : '#ffffff'); p.disc(290, 42, 12, '#d8d2b8', '#6b6757'); for (const [x, y, r] of [[285, 38, 3], [294, 46, 2], [291, 36, 1]]) p.disc(x, y, r + 1, '#b3ad92', '#8d876f'); p.blob(268, 52, 9, 16, (x, y) => Math.abs(x - 4.5) < Math.min(3.5, y * 0.6 + 1), '#c4544a').r(270, 57, 4, 3, '#4aa8ff'); } p.r(262, 22, 4, 3, '#d9d19f').r(306, 22, 4, 3, '#d9d19f'); }
  // Cuadro eléctrico
  p.box(322, 24, 40, 50, C.steel1).box(325, 27, 34, 44, '#5f7278'); p.r(326, 34, 1, 8, C.ink).r(326, 56, 1, 8, C.ink); p.well(330, 31, 24, 26, C.carbon); for (let i = 0; i < 6; i++) p.box(332 + (i % 3) * 7, 34 + (i > 2 ? 11 : 0), 6, 9, C.carbon3).r(334 + (i % 3) * 7, 36 + (i > 2 ? 11 : 0), 2, 3, i === 4 ? C.red : C.bone); p.blob(336, 60, 11, 9, (x, y) => y > Math.abs(x - 5.5) * 1.6, C.amber).r(341, 63, 1, 3, C.ink);
  // Cajonera de componentes
  p.r(6, 186, 72, 4, '#00000055'); p.box(8, 70, 66, 118, '#31555b').r(10, 72, 62, 3, '#4f8085'); const tags = [C.amber, C.green, C.bone, C.red, C.blue]; for (let r = 0; r < 8; r++) for (let q = 0; q < 4; q++) { const x = 12 + q * 15, y = 78 + r * 11, o = r === 3 && q === 2 ? 2 : 0; p.box(x, y + o, 14, 10, o ? '#6a9a9c' : '#457277'); p.r(x + 3, y + 3 + o, 8, 3, C.bone2).r(x + 4, y + 4 + o, 4, 1, tags[(r * 3 + q) % 5]).r(x + 6, y + 7 + o, 3, 1, C.steel4); } for (let q = 0; q < 2; q++) p.box(12 + q * 30, 167, 29, 17, '#3b666b').r(22 + q * 30, 175, 9, 2, C.steel3);
  // Cajas y bobinas sobre la cajonera
  p.box(14, 58, 22, 12, C.wood2).r(15, 63, 20, 2, C.bone2); for (let i = 0; i < 3; i++) p.box(40 + i * 10, 60, 9, 10, ['#92251f', '#1e7a3a', '#a86a10'][i]).r(41 + i * 10, 63, 7, 1, '#ffffff55');
  // Banco de trabajo
  p.r(76, 186, 236, 5, '#00000059'); for (const x of [84, 296]) p.box(x, 146, 9, 44, C.wood3); p.box(94, 160, 40, 26, C.wood).r(108, 166, 12, 2, C.steel3).r(95, 173, 38, 1, C.wood3).r(108, 178, 12, 2, C.steel3); p.r(134, 176, 162, 4, C.wood3).r(134, 176, 162, 1, C.wood2); p.box(150, 164, 24, 12, C.carbon3).r(152, 167, 20, 1, C.steel2).box(180, 167, 30, 9, C.wood2); p.disc(232, 169, 7, '#a86a10').disc(232, 169, 3, C.wood3);
  p.box(78, 137, 232, 10, C.wood2).r(80, 139, 228, 1, '#a87a50').r(80, 144, 228, 2, C.wood); for (let i = 0; i < 22; i++) p.r(82 + Math.floor(hash(i, 7) * 210), 140 + Math.floor(hash(i, 8) * 4), 6 + Math.floor(hash(i, 9) * 14), 1, C.wood); p.r(78, 146, 232, 2, C.ink);
  // Osciloscopio
  p.box(90, 104, 48, 33, '#6f8b8a').r(92, 106, 44, 1, '#a9c4bd').r(94, 136, 5, 2, C.ink).r(128, 136, 5, 2, C.ink); p.well(93, 108, 27, 22, '#04140c'); for (let i = 0; i < 3; i++) p.disc(129, 111 + i * 8, 3, C.carbon2).r(129, 109 + i * 8, 1, 2, C.bone); p.r(94, 132, 24, 2, C.carbon3); for (let i = 0; i < 4; i++) p.r(96 + i * 6, 132, 3, 2, i ? C.bone2 : C.red);
  // Alfombrilla del circuito en curso
  p.r(142, 134, 58, 4, '#1d5a46').r(142, 134, 58, 1, '#3f8f72').r(140, 137, 62, 1, C.ink); p.r(142, 112, 58, 22, C.ink).r(143, 113, 56, 20, '#143a40');
  // Fuente de laboratorio
  p.box(204, 108, 40, 29, '#4d5b52').r(206, 110, 36, 1, '#83947f'); p.well(207, 113, 17, 9, '#1a0a08').well(207, 124, 17, 9, '#071a0c'); p.disc(233, 117, 4, C.carbon2).r(233, 114, 1, 3, C.bone); p.disc(229, 129, 2, C.red).disc(237, 129, 2, C.ink, '#59686c');
  // Ordenador
  p.box(252, 126, 50, 11, C.bone2).r(254, 128, 46, 1, C.bone).r(256, 131, 14, 2, C.carbon3).r(274, 131, 22, 1, '#9b8e6c').r(274, 133, 22, 1, '#9b8e6c'); p.blob(250, 86, 54, 41, (x, y) => !(x < 3 && y < 3) && !(x > 51 && y < 3), C.bone2); p.r(252, 88, 50, 1, C.bone).r(301, 90, 1, 34, '#9b8e6c'); p.well(255, 91, 44, 29, '#03110a'); p.r(256, 122, 12, 1, '#9b8e6c');
  // Archivador
  p.r(314, 187, 58, 4, '#00000055'); p.box(318, 94, 50, 94, '#4b5b61').r(320, 96, 46, 1, C.steel2); for (let i = 0; i < 4; i++) p.box(321, 99 + i * 22, 44, 20, '#5d7076').r(335, 103 + i * 22, 16, 5, C.bone).r(337, 105 + i * 22, 9, 1, C.steel1).r(337, 112 + i * 22, 12, 3, C.steel3).r(337, 114 + i * 22, 12, 1, C.ink);
  if (b.plant) { p.box(334, 82, 16, 12, '#a3542e').r(334, 82, 16, 2, '#c9764a'); for (let i = 0; i < 15; i++) { const a = -2.7 + i * 0.16, l = 11 + hash(i, 4) * 11, x = 342 + Math.cos(a) * l * 0.95, y = 83 + Math.sin(a) * l * 0.75; p.line(342, 83, x, y, i % 2 ? '#2f7a45' : '#1f5a35'); p.blob(x - 3, y - 2, 6, 5, (u, v) => ((u - 3) / 3) ** 2 + ((v - 2.5) / 2.2) ** 2 < 1, i % 3 ? '#3f9a58' : '#2f7a45', '#173f26'); } }
  // Taburete
  p.r(158, 215, 40, 3, '#0005'); p.disc(178, 198, 1, C.ink); p.r(162, 200, 3, 17, C.steel1).r(191, 200, 3, 17, C.steel1).r(164, 209, 28, 2, C.steel1); p.blob(158, 190, 40, 10, (x, y) => ((x - 20) / 20) ** 2 + ((y - 5) / 5) ** 2 < 1, '#7a2f28');
  cache.k = k; cache.c = c; return c;
}
export function drawRoom(g: CanvasRenderingContext2D, W: number, H: number, ox: number, oy: number, s: RoomState, now: number) {
  g.setTransform(1, 0, 0, 1, 0, 0); g.drawImage(still(W, H, ox, oy, s.bench), 0, 0); g.translate(ox, oy); const p = new Pen(g), t = s.anim ? now / 1000 : 0;
  if (oy > 58 && s.anim) for (let i = 0; i < 40; i++) { const x = [29, 149, 269][i % 3] + Math.floor(hash(i, 1) * 80), y = -51 + ((hash(i, 2) * 33 + t * 40 * (0.7 + hash(i, 3))) % 33); if (![19, 20, 40, 41, 61, 62].includes(x - [29, 149, 269][i % 3]) && Math.abs(y + 33) > 3) p.r(x, Math.round(y), 1, 3, '#3a5f80'); }
  // Ventilador de pared
  p.disc(51, 34, 17, '#1b282c').ring(51, 34, 15, C.steel1); for (let i = 0; i < 4; i++) { const a = t * 5 + (i * Math.PI) / 2; for (let r = 3; r < 14; r++) for (let q = 0; q < 4; q++) { const b = a + q * 0.13 + r * 0.03; p.r(Math.round(51 + Math.cos(b) * r), Math.round(34 + Math.sin(b) * r), 1, 1, q ? C.steel1 : C.steel2); } } p.ring(51, 34, 9, C.carbon3).disc(51, 34, 3, C.steel2);
  // Días sin averías
  const d = Math.min(99, Math.max(0, s.days)), segF = [0x3f, 6, 0x5b, 0x4f, 0x66, 0x6d, 0x7d, 7, 0x7f, 0x6f], q = [Math.floor(d / 10), d % 10]; if (s.days < 0) p.r(206, 41, 7, 2, C.amber2).r(220, 41, 7, 2, C.amber2); else q.forEach((v, i) => { g.save(); g.translate(204 + i * 14, 35); segs(p, 0, 0, segF[v], d < 1 ? C.red : C.amber, '#2a1210'); g.restore(); });
  // Osciloscopio: dibuja la onda real del primer canal, o una línea de reposo
  for (let i = 1; i < 6; i++) p.r(94 + i * 4, 109, 1, 20, '#0b2a1a'); p.r(94, 119, 25, 1, '#0f3a24'); let py = -1; for (let i = 0; i < 25; i++) { const v = s.wave.length ? s.wave[Math.floor(((i + t * 12) % 25) / 25 * s.wave.length)] : 0.5 + (s.anim ? Math.sin((i + t * 14) / 3) * 0.03 : 0), y = Math.round(127 - v * 16); if (py < 0) py = y; p.r(94 + i, Math.min(py, y), 1, Math.abs(py - y) + 1, C.green); py = y; }
  // Circuito abierto, a escala
  if (s.mini) g.drawImage(s.mini, 143, 113); else text(g, 'NUEVO', 171, 121, '#58989a', 'c');
  // Fuente
  text(g, s.psu[0].toFixed(s.psu[0] < 9.95 ? 1 : 0), 222, 115, '#ff8a5c', 'r'); text(g, s.psu[1].toFixed(s.psu[1] < 9.95 ? 1 : 0), 222, 126, C.green, 'r'); p.r(240, 111, 2, 2, s.running ? C.green : '#24382a');
  // Pantalla del ordenador
  s.screen.slice(-3).forEach((l, i) => text(g, l.slice(0, 7), 258, 95 + i * 8, '#5fe07a')); if (!s.anim || Math.floor(t * 2) & 1) p.r(258, 95 + Math.min(2, s.screen.length) * 8 + (s.screen.length > 2 ? 0 : 0), 4, 5, '#5fe07a'); if (s.anim) p.r(256, 92 + (Math.floor(t * 9) % 27), 42, 1, '#0d3a1f'); p.r(296, 122, 2, 1, (t * 3) % 1 < 0.4 ? C.amber : '#5b4a20'); p.r(264, 131, 2, 2, C.red);
  // Pilotos del cuadro eléctrico
  p.r(350, 62, 2, 2, s.hurt ? ((t * 2) & 1 ? C.red : '#5a1814') : C.green);
  if (s.bench.cat) { const br = Math.floor(t * 0.9) & 1; p.r(224, 222, 34, 2, '#0006'); p.blob(224, 209 - br, 32, 14 + br, (x, y) => ((x - 16) / 16) ** 2 + ((y - 8) / 7.5) ** 2 < 1, '#c67c42'); for (let i = 0; i < 5; i++) p.r(232 + i * 4, 211 - br + (i & 1), 2, 4, '#8f5224'); p.blob(248, 208, 13, 12, (x, y) => ((x - 6.5) / 6.5) ** 2 + ((y - 7) / 5) ** 2 < 1 || (y < 4 && (Math.abs(x - 2.5) < y * 0.7 || Math.abs(x - 10.5) < y * 0.7)), '#c67c42'); p.r(251, 214, 3, 1, C.ink).r(256, 214, 3, 1, C.ink).r(254, 216, 2, 1, '#6d3a2a'); p.blob(222, 217, 22, 5, (x, y) => ((x - 11) / 11) ** 2 + ((y - 2.5) / 2.5) ** 2 < 1, '#a86430'); }
  // Lámpara y ambiente
  const dark = s.bench.lamp ? 0.3 : 0.55, k = 0.35 + 0.65 * s.light; g.setTransform(1, 0, 0, 1, 0, 0); shade(g, W, H, ox, oy, s.bench.lamp, dark * k); g.translate(ox, oy);
  if (s.bench.lamp) { p.r(171, 0 - oy, 1, 78 + oy, C.ink); p.blob(155, 78, 33, 13, (x, y) => Math.abs(x - 16.5) < 4 + y * 1.05, '#92302a'); p.r(160, 90, 23, 2, '#fff0b8'); glow(g, 171, 96, 46, '#7a5220', s.light); }
  glow(g, 277, 105, 34, '#1d5a34', 0.8 * s.light); glow(g, 106, 119, 22, '#1d5a34', 0.8 * s.light); glow(g, 215, 42, 24, s.days === 0 ? '#6a1c14' : '#5a3a0c', 0.7 * s.light);
  // Polvo en la luz
  if (s.anim && s.bench.lamp) for (let i = 0; i < 9; i++) { const y = (hash(i, 2) * 50 + t * (1 + hash(i, 5) * 2)) % 46; p.r(Math.round(145 + hash(i, 3) * 54 + Math.sin(t * 0.4 + i) * 4), Math.round(136 - y), 1, 1, '#d9c48a'); }
  const h = SPOTS.find(z => z.id === s.hover); if (h) { const c = '#fff3cf'; for (const [x, y, sx, sy] of [[h.x - 3, h.y - 3, 1, 1], [h.x + h.w + 2, h.y - 3, -1, 1], [h.x - 3, h.y + h.h + 2, 1, -1], [h.x + h.w + 2, h.y + h.h + 2, -1, -1]]) { p.r(sx > 0 ? x : x - 6, y, 7, 1, c); p.r(x, sy > 0 ? y : y - 6, 1, 7, c); } }
}
const shades = { k: '', c: null as HTMLCanvasElement | null };
/** Penumbra tramada con un hueco cálido bajo la lámpara. */
function shade(g: CanvasRenderingContext2D, W: number, H: number, ox: number, oy: number, lamp: boolean, dark: number) {
  const k = [W, H, lamp, dark.toFixed(2)].join(); if (shades.k !== k) { const c = mkCanvas(W, H), q = g2d(c), im = q.createImageData(W, H); for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const X = x - ox, Y = y - oy; let l = 0; if (lamp && Y > 84) { const w = 26 + (Y - 84) * 1.25; l = Math.max(0, 1 - Math.abs(X - 171) / w) * Math.max(0, 1 - (Y - 84) / 190); } const edge = Math.min(1, Math.hypot((X - 190) / 260, (Y - 118) / 170)), v = Math.max(0, dark * (0.75 + edge) - l * dark * 2.2), n = 6, a = (Math.floor(v * n) + (dither(x, y, (v * n) % 1) ? 1 : 0)) / n, i = (y * W + x) * 4; im.data[i] = 3; im.data[i + 1] = 9; im.data[i + 2] = 14; im.data[i + 3] = Math.min(225, a * 255); } q.putImageData(im, 0, 0); shades.k = k; shades.c = c; } g.drawImage(shades.c!, 0, 0);
}
