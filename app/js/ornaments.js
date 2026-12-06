// Ornament bands: decorative pieces glued onto a straight face of the cornice (dentils,
// Greek key, running scroll, pearls). They are not part of the cross-section, since the hot-wire
// cut along the length cannot make them. Each one is a flat relief of constant depth, so its
// front view is a 2D outline that repeats along the cornice.
//
// Stored in design.ornaments: [{ id, type, h, d, shift, ...type params, el | seg }].
// The band sits on one straight face: in simple mode on an element (el = element id),
// in expert mode on a segment of the free face (seg = index).
//
// Pattern coordinates (front view of one repeat): u along the cornice, 0…P;
// v across the band, 0…h, from the lower end of the face (the wall side) towards the ceiling.

import { dist } from './geometry.js';

export const ORN_TYPES = {
  dentil:  { params: ['h', 'd', 'tw', 'gap'], defaults: { h: 20, d: 8, tw: 10, gap: 6 }, ranges: { h: [6, 80], d: [2, 25], tw: [3, 40], gap: [2, 30] } },
  meander: { params: ['h', 'd'],              defaults: { h: 25, d: 5 },                  ranges: { h: [10, 80], d: [2, 15] } },
  scroll:  { params: ['h', 'd'],              defaults: { h: 30, d: 5 },                  ranges: { h: [12, 80], d: [2, 15] } },
  pearls:  { params: ['h', 'd', 'gap'],       defaults: { h: 10, d: 4, gap: 3 },          ranges: { h: [5, 40], d: [2, 12], gap: [0.5, 20] } },
};
export const ORN_ORDER = ['dentil', 'meander', 'scroll', 'pearls'];

// a face is usable when it is straight and at least this long (mm)
export const MIN_FACE = 6;
const EDGE = 1; // room left at each end of the face

let uid = 1;
export function makeOrnament(type, overrides = {}) {
  return { id: 'o' + Date.now().toString(36) + (uid++).toString(36), type, shift: 0, ...ORN_TYPES[type].defaults, ...overrides };
}

// ---------- front-view patterns ----------
const C = () => window.ClipperLib;
const SC = 1000;
const toC = (r) => r.map((p) => ({ X: Math.round(p.x * SC), Y: Math.round(p.y * SC) }));
const fromC = (r) => r.map((p) => ({ x: p.X / SC, y: p.Y / SC }));
const rect = (x0, y0, x1, y1) => [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }];

function union(rings, strokes = [], width = 0) {
  const L = C();
  const paths = rings.map(toC);
  if (strokes.length) {
    const co = new L.ClipperOffset(2, 0.02 * SC);
    for (const s of strokes) co.AddPath(toC(s), L.JoinType.jtRound, L.EndType.etOpenButt);
    const out = new L.Paths();
    co.Execute(out, (width / 2) * SC);
    paths.push(...out);
  }
  const c = new L.Clipper();
  c.AddPaths(paths, L.PolyType.ptSubject, true);
  const out = new L.Paths();
  c.Execute(L.ClipType.ctUnion, out, L.PolyFillType.pftNonZero, L.PolyFillType.pftNonZero);
  return L.Clipper.CleanPolygons(out, 0.005 * SC).filter((p) => p.length > 2).map(fromC);
}

function circle(cx, cy, r, n = 28) {
  return Array.from({ length: n }, (_, k) => { const a = (k / n) * Math.PI * 2; return { x: cx + r * Math.cos(a), y: cy + r * Math.sin(a) }; });
}

const BUILD = {
  dentil: (o, h) => {
    const P = o.tw + o.gap;
    return { P, rings: [rect(o.gap / 2, 0, o.gap / 2 + o.tw, h)] };
  },
  // Greek key on a 5 × 5 grid; the bottom bar runs on into the next repeat.
  meander: (o, h) => {
    const a = h / 5;
    const cells = [[0, 0, 5, 1], [4, 1, 5, 5], [1, 4, 4, 5], [1, 2, 2, 4], [2, 2, 3, 3]];
    return { P: 5 * a, rings: union(cells.map(([x0, y0, x1, y1]) => rect(x0 * a, y0 * a, x1 * a, y1 * a))) };
  },
  // Running scroll: a wavy stem with a curl hanging from every crest and rising from every trough.
  scroll: (o, h) => {
    const P = 2 * h, amp = 0.3 * h, r0 = 0.3 * h, w = 0.11 * h;
    const stem = [];
    for (let k = 0; k <= 64; k++) { const u = (k / 64) * P; stem.push({ x: u, y: h / 2 + amp * Math.sin((2 * Math.PI * u) / P) }); }
    const curl = [];
    const cx = P / 4, cy = h / 2 + amp - r0;
    for (let k = 0; k <= 56; k++) {
      const s = k / 56, th = Math.PI / 2 - s * 2.5 * Math.PI, r = r0 * (1 - 0.72 * s);
      curl.push({ x: cx + r * Math.cos(th), y: cy + r * Math.sin(th) });
    }
    const curl2 = curl.map((p) => ({ x: P - p.x, y: h - p.y })); // the same curl turned half a turn
    return { P, rings: union([], [stem, curl, curl2], w) };
  },
  pearls: (o, h) => {
    const P = h + o.gap;
    return { P, rings: [circle(P / 2, h / 2, h / 2)] };
  },
};

const cache = new Map();
// The repeat of an ornament with band height h: { P, rings } (outer rings counter-clockwise).
export function ornPattern(o, h = o.h) {
  const key = JSON.stringify([o.type, h, o.tw, o.gap]);
  if (cache.has(key)) return cache.get(key);
  const b = BUILD[o.type];
  let res = { P: 10, rings: [] };
  if (b && h > 0.5) {
    try { res = b(o, h); } catch { res = { P: 10, rings: [] }; }
  }
  if (cache.size > 200) cache.clear();
  cache.set(key, res);
  return res;
}

// ---------- where the band sits on the profile ----------
// Straight faces the band can go on, in order along the face. Each: { key, seg, el, L, dir, p0, p1 }.
export function straightFaces(design, abs) {
  const out = [];
  abs.forEach((s, i) => {
    if (s.type !== 'line') return;
    const L = dist(s.p0, s.p1);
    if (L < MIN_FACE) return;
    const el = design.mode === 'free' ? null : (design.blocks || [])[s.el];
    if (design.mode !== 'free' && !el) return;
    out.push({ key: design.mode === 'free' ? String(i) : el.id, seg: i, elIdx: s.el, el, L, p0: s.p0, p1: s.p1, dir: { x: (s.p1.x - s.p0.x) / L, y: (s.p1.y - s.p0.y) / L } });
  });
  return out;
}

// The face an ornament is anchored to, or null.
export function anchorFace(design, abs, o) {
  const faces = straightFaces(design, abs);
  if (design.mode === 'free') return faces.find((f) => f.seg === o.seg) || null;
  return faces.find((f) => f.key === o.el) || null;
}

// Concrete placement of every ornament for drawing: the band's start A on the face, its
// direction along the face, the outward normal and the cross-section outline.
export function placeOrnaments(design, abs) {
  return (design.ornaments || []).map((o, i) => {
    const f = anchorFace(design, abs, o);
    if (!f || !ORN_TYPES[o.type]) return { i, o, ok: false };
    const room = Math.max(0, f.L - 2 * EDGE);
    const h = Math.max(0.5, Math.min(o.h, room));
    const free = (f.L - h) / 2;
    const shift = Math.max(-free + EDGE, Math.min(free - EDGE, o.shift || 0)) || 0;
    const t0 = free + shift;
    const dir = f.dir, n = { x: -dir.y, y: dir.x }; // n points away from the material
    const A = { x: f.p0.x + dir.x * t0, y: f.p0.y + dir.y * t0 };
    const B = { x: A.x + dir.x * h, y: A.y + dir.y * h };
    const d = o.d;
    const quad = [A, B, { x: B.x + n.x * d, y: B.y + n.y * d }, { x: A.x + n.x * d, y: A.y + n.y * d }];
    return { i, o, ok: true, face: f, h, d, A, dir, n, quad, clipped: o.h > room + 0.01, room };
  });
}

// Faces (keys) that already carry a band.
export function usedFaces(design) {
  return new Set((design.ornaments || []).map((o) => (design.mode === 'free' ? String(o.seg) : o.el)));
}

// The best free face for a new band: long and upright.
export function bestFace(design, abs, need) {
  const used = usedFaces(design);
  let best = null, bestScore = -1;
  for (const f of straightFaces(design, abs)) {
    if (f.L - 2 * EDGE < need || used.has(f.key)) continue;
    const score = f.L * (0.4 + 0.6 * Math.abs(f.dir.y));
    if (score > bestScore) { bestScore = score; best = f; }
  }
  return best;
}

// Simple → expert: element anchors become segment anchors of the converted face
// (the conversion drops zero-length pieces, as FE.faceFromBlocks does).
export function anchorsToFree(design, blockFace) {
  const first = new Map();
  let cur = blockFace.start, k = 0;
  for (const s of blockFace.segs) {
    if (Math.hypot(s.to.x - cur.x, s.to.y - cur.y) < 0.01) continue;
    if (!first.has(s.el)) first.set(s.el, k);
    k++; cur = s.to;
  }
  for (const o of design.ornaments || []) {
    const ei = (design.blocks || []).findIndex((e) => e.id === o.el);
    o.seg = first.has(ei) ? first.get(ei) : -1;
  }
}

// ---------- pictures ----------
// Front view of a few repeats, for the catalogue cards and the list.
export function ornPreviewSvg(o, { w = 96, hgt = 36, cls = 'orn-pic' } = {}) {
  const h = 20;
  const pat = ornPattern({ ...o, h, tw: o.tw != null ? (o.tw / o.h) * h : undefined, gap: o.gap != null ? (o.gap / o.h) * h : undefined }, h);
  const pad = 3, scale = (hgt - 2 * pad) / h;
  const n = Math.ceil((w / scale) / pat.P) + 1;
  const parts = [];
  for (let k = 0; k < n; k++) {
    for (const r of pat.rings) parts.push('M' + r.map((p) => `${((k * pat.P + p.x) * scale).toFixed(1)} ${(hgt - pad - p.y * scale).toFixed(1)}`).join('L') + 'Z');
  }
  return `<svg viewBox="0 0 ${w} ${hgt}" class="${cls}" aria-hidden="true"><rect width="${w}" height="${hgt}" rx="6" class="bg"/><path d="${parts.join('')}" class="fg"/></svg>`;
}

// The cross-sections on the 2D drawing (SVG markup in millimetres).
export function ornaments2D(prof, ui, px, f, { interactive = true, label = '' } = {}) {
  const out = [];
  for (const pl of prof.ornaments || []) {
    if (!pl.ok) continue;
    const sel = ui && ui.selOrn === pl.i;
    const dd = 'M' + pl.quad.map((p) => `${f(p.x)} ${f(p.y)}`).join('L') + 'Z';
    const col = sel ? '#1D5FD1' : '#9b7b45';
    out.push(`<path d="${dd}" fill="${sel ? '#dfe8fb' : '#efe2c8'}" stroke="${col}" stroke-width="${f(px * (sel ? 2 : 1.3))}" stroke-linejoin="round"${interactive ? ` data-hit="orn" data-i="${pl.i}" class="hit-orn"` : ' pointer-events="none"'}>${label ? `<title>${label}</title>` : ''}</path>`);
    // the glue joint on the face
    const [A, B] = pl.quad;
    out.push(`<line x1="${f(A.x)}" y1="${f(A.y)}" x2="${f(B.x)}" y2="${f(B.y)}" stroke="${col}" stroke-width="${f(px * 1.2)}" stroke-dasharray="${f(px * 3)} ${f(px * 2)}" pointer-events="none"/>`);
  }
  return out.join('');
}
