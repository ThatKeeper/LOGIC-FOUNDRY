export type G = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
export const U = 8; // píxeles por celda
export const mkCanvas = (w: number, h: number) => { const c = document.createElement('canvas'); c.width = Math.max(1, w); c.height = Math.max(1, h); return c; };
export const g2d = (c: HTMLCanvasElement) => { const g = c.getContext('2d')!; g.imageSmoothingEnabled = false; return g; };

/** Paleta material del taller. Los sprites sólo usan estos tonos. */
export const C = {
  ink: '#0b1013', carbon: '#171e22', carbon2: '#232d32', carbon3: '#35434a', petrol: '#12353c', petrol2: '#1c4a52', petrol3: '#2f6b72', petrol4: '#58989a',
  steel1: '#4b5b61', steel2: '#7f9094', steel3: '#b4c2c0', steel4: '#e3eae2', bone: '#ece3c8', bone2: '#c9bb95', copper: '#c67c42', copper2: '#e9a869', copper3: '#7d4a28',
  amber: '#ffb52e', amber2: '#a86a10', red: '#ff4b3e', red2: '#92251f', green: '#74ff86', green2: '#1e7a3a', blue: '#4aa8ff', wood: '#6d4a2f', wood2: '#8c6340', wood3: '#4c3220', bake: '#3b2620', bake2: '#5b3c30', bake3: '#825a46',
};

/** Ruido determinista en 0..1. */
export const hash = (x: number, y = 0, s = 0) => { let h = (x * 374761393 + y * 668265263 + s * 1442695041) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
export const dither = (x: number, y: number, v: number) => v * 16 > BAYER[(x & 3) + (y & 3) * 4] + 0.5;

export const mix = (a: string, b: string, t: number) => { const p = (s: string) => [1, 3, 5].map(i => parseInt(s.slice(i, i + 2), 16)), x = p(a), y = p(b); return '#' + x.map((v, i) => Math.round(v + (y[i] - v) * t).toString(16).padStart(2, '0')).join(''); };

/** Lápiz de píxeles con las figuras que repiten todos los sprites. */
export class Pen {
  constructor(public g: G) {}
  r(x: number, y: number, w: number, h: number, c: string) { this.g.fillStyle = c; this.g.fillRect(x, y, w, h); return this; }
  /** Marco de un píxel. */
  o(x: number, y: number, w: number, h: number, c: string) { return this.r(x, y, w, 1, c).r(x, y + h - 1, w, 1, c).r(x, y, 1, h, c).r(x + w - 1, y, 1, h, c); }
  /** Placa con bisel: contorno, luz arriba-izquierda y sombra abajo-derecha. */
  box(x: number, y: number, w: number, h: number, f: string, hi = mix(f, '#ffffff', 0.25), lo = mix(f, '#000000', 0.35), out = C.ink) { return this.r(x + 1, y, w - 2, h, out).r(x, y + 1, w, h - 2, out).r(x + 1, y + 1, w - 2, h - 2, f).r(x + 1, y + 1, w - 2, 1, hi).r(x + 1, y + 1, 1, h - 2, hi).r(x + 1, y + h - 2, w - 2, 1, lo).r(x + w - 2, y + 1, 1, h - 2, lo); }
  /** Hueco: bisel invertido. */
  well(x: number, y: number, w: number, h: number, f: string) { return this.box(x, y, w, h, f, mix(f, '#000000', 0.5), mix(f, '#ffffff', 0.12)); }
  line(x0: number, y0: number, x1: number, y1: number, c: string) { this.g.fillStyle = c; x0 |= 0; y0 |= 0; x1 |= 0; y1 |= 0; const dx = Math.abs(x1 - x0), dy = -Math.abs(y1 - y0), sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1; let e = dx + dy; for (;;) { this.g.fillRect(x0, y0, 1, 1); if (x0 === x1 && y0 === y1) break; const q = 2 * e; if (q >= dy) { e += dy; x0 += sx; } if (q <= dx) { e += dx; y0 += sy; } } return this; }
  /** Rellena una silueta definida por una función y le añade contorno, luz y sombra. */
  blob(x: number, y: number, w: number, h: number, inside: (px: number, py: number) => boolean, f: string, out = C.ink, hi = mix(f, '#ffffff', 0.28), lo = mix(f, '#000000', 0.35)) {
    const I = (i: number, j: number) => i >= 0 && j >= 0 && i < w && j < h && inside(i + 0.5, j + 0.5), E = (i: number, j: number) => I(i, j) && !(I(i - 1, j) && I(i + 1, j) && I(i, j - 1) && I(i, j + 1));
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) if (I(i, j)) this.r(x + i, y + j, 1, 1, E(i, j) ? out : E(i, j - 1) || E(i - 1, j) ? hi : E(i, j + 1) || E(i + 1, j) ? lo : f); return this;
  }
  disc(cx: number, cy: number, r: number, f: string, out: string = C.ink) { return this.blob(cx - r, cy - r, r * 2, r * 2, (a, b) => (a - r) ** 2 + (b - r) ** 2 <= r * r, f, out); }
  /** Aro sin sombreado. */
  ring(cx: number, cy: number, r: number, c: string) { this.g.fillStyle = c; for (let a = 0; a < 64; a++) this.g.fillRect(Math.round(cx - 0.5 + Math.cos((a * Math.PI) / 32) * r), Math.round(cy - 0.5 + Math.sin((a * Math.PI) / 32) * r), 1, 1); return this; }
  screw(x: number, y: number) { return this.r(x, y, 3, 3, C.steel1).r(x, y, 2, 1, C.steel3).r(x + 1, y + 1, 1, 1, C.ink); }
  /** Pata metálica entre un terminal y el cuerpo. */
  lead(x: number, y: number, side: string, len: number) { const c = C.steel2, d = C.steel1; if (side === 'L') return this.r(x, y - 1, len, 2, c).r(x, y, len, 1, d); if (side === 'R') return this.r(x - len, y - 1, len, 2, c).r(x - len, y, len, 1, d); if (side === 'T') return this.r(x - 1, y, 2, len, c).r(x, y, 1, len, d); return this.r(x - 1, y - len, 2, len, c).r(x, y - len, 1, len, d); }
}

/* ---------- Fuente de mapa de bits: se extrae de Silkscreen a su tamaño nativo y se umbraliza ---------- */
interface Glyph { x: number; w: number }
const GL = new Map<string, Glyph>(); let atlas: HTMLCanvasElement | null = null; const tinted = new Map<string, HTMLCanvasElement>();
export const FONT_H = 8;
const CHARS = ' !"#$%&\'()*+,-./0123456789:;<=>?@ABCDEFGHIJKLMNOPQRSTUVWXYZ[\\]^_`{|}~ÁÉÍÓÚÑÜ¿¡°µΩ·×→←↑↓';
/** Glifos que la fuente no trae o que quedan ilegibles a 8 px (filas de bits, 5 de alto). */
const EXTRA: Record<string, string[]> = { '&': ['.##..', '#....', '.##.#', '#..#.', '.##.#'], 'Ω': ['.###.', '#...#', '#...#', '.#.#.', '##.##'], 'µ': ['#..#', '#..#', '#..#', '###.', '#...'], '°': ['##', '##', '..', '..', '..'], '·': ['.', '.', '#', '.', '.'], '×': ['...', '#.#', '.#.', '#.#', '...'], '→': ['..#..', '...#.', '#####', '...#.', '..#..'], '←': ['..#..', '.#...', '#####', '.#...', '..#..'], '↑': ['..#..', '.###.', '#.#.#', '..#..', '..#..'], '↓': ['..#..', '..#..', '#.#.#', '.###.', '..#..'] };
export async function loadPixelFont() {
  try { await document.fonts.load('8px Silkscreen'); } catch { /* se usa la fuente de reserva */ }
  const c = mkCanvas(CHARS.length * 10, FONT_H + 2), g = g2d(c); g.font = '8px Silkscreen, monospace'; g.textBaseline = 'alphabetic'; g.fillStyle = '#fff'; let x = 0; GL.clear(); tinted.clear();
  for (const ch of CHARS) { const e = EXTRA[ch]; let w: number; if (e) { w = e[0].length + 1; e.forEach((r, j) => [...r].forEach((b, i) => { if (b === '#') g.fillRect(x + i, 2 + j, 1, 1); })); } else { w = Math.max(2, Math.round(g.measureText(ch).width)); g.fillText(ch, x, 7); } GL.set(ch, { x, w }); x += w + 1; }
  const d = g.getImageData(0, 0, c.width, c.height); for (let i = 3; i < d.data.length; i += 4) d.data[i] = d.data[i] > 110 ? 255 : 0; g.putImageData(d, 0, 0); atlas = c;
}
const sheet = (color: string) => { let t = tinted.get(color); if (!t && atlas) { t = mkCanvas(atlas.width, atlas.height); const g = g2d(t); g.drawImage(atlas, 0, 0); g.globalCompositeOperation = 'source-in'; g.fillStyle = color; g.fillRect(0, 0, t.width, t.height); if (tinted.size > 60) tinted.clear(); tinted.set(color, t); } return t; };
const glyph = (ch: string) => GL.get(ch) ?? GL.get(ch.toUpperCase()) ?? GL.get('?');
export const textW = (s: string) => { let w = 0; for (const ch of s) w += glyph(ch)?.w ?? 0; return Math.max(0, w - 1); };
/** Escribe texto; (x, y) es la esquina superior izquierda de las mayúsculas (5 px de alto). */
export function text(g: G, s: string, x: number, y: number, color: string, align: 'l' | 'c' | 'r' = 'l') { const t = sheet(color); if (!t) return; let p = Math.round(align === 'l' ? x : align === 'c' ? x - textW(s) / 2 : x - textW(s)); y = Math.round(y); for (const ch of s) { const q = glyph(ch); if (!q) continue; g.drawImage(t, q.x, 0, q.w, FONT_H + 2, p, y - 2, q.w, FONT_H + 2); p += q.w; } }

/** Halo circular tramado para iluminación aditiva. */
const glows = new Map<string, HTMLCanvasElement>();
export function glow(g: G, x: number, y: number, r: number, color: string, k: number) {
  if (k <= 0.03) return; const key = color + r; let c = glows.get(key);
  if (!c) { c = mkCanvas(r * 2, r * 2); const q = g2d(c); q.fillStyle = color; for (let j = 0; j < r * 2; j++) for (let i = 0; i < r * 2; i++) { const d = Math.hypot(i - r + 0.5, j - r + 0.5) / r; if (d < 1) { const v = (1 - d) ** 2, s = Math.floor(v * 5 + (dither(i, j, (v * 5) % 1) ? 1 : 0)) / 5; if (s > 0) { q.globalAlpha = s; q.fillRect(i, j, 1, 1); } } } if (glows.size > 80) glows.clear(); glows.set(key, c); }
  const a = g.globalAlpha, o = g.globalCompositeOperation; g.globalAlpha = Math.min(1, k); g.globalCompositeOperation = 'lighter'; g.drawImage(c, Math.round(x - r), Math.round(y - r)); g.globalAlpha = a; g.globalCompositeOperation = o;
}
