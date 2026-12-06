// Turning a sketch into a block design.
//
// A sketch is a polyline in millimetres (x = from the wall, y = down from the ceiling) running
// from the wall to the ceiling. It comes either from a hand-drawn stroke or from a line found
// in a photo (traceImage). sketchToBlocks splits it at corners and turns each piece into a
// block element (flat, chamfer, cove, ovolo or ogee), so the result can be refined with sliders.

import { makeElement, blockTotals, scaleElements, buildFace } from './blocks.js';
import { polylineToSegs } from './fitcurve.js';

const DEG = Math.PI / 180;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const hyp = (a, b) => Math.hypot(b.x - a.x, b.y - a.y);

// ---------- polyline helpers ----------
function resample(pts, step) {
  const out = [pts[0]];
  let carry = 0;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i];
    const L = hyp(a, b);
    if (L === 0) continue;
    let s = step - carry;
    while (s <= L) {
      out.push({ x: a.x + (b.x - a.x) * s / L, y: a.y + (b.y - a.y) * s / L });
      s += step;
    }
    carry = L - (s - step);
  }
  const last = pts[pts.length - 1];
  if (hyp(out[out.length - 1], last) > step * 0.3) out.push(last);
  else out[out.length - 1] = last;
  return out;
}

function smooth(pts, passes) {
  let p = pts;
  for (let k = 0; k < passes; k++) {
    const q = p.map((v) => ({ ...v }));
    for (let i = 1; i < p.length - 1; i++) {
      q[i].x = (p[i - 1].x + 2 * p[i].x + p[i + 1].x) / 4;
      q[i].y = (p[i - 1].y + 2 * p[i].y + p[i + 1].y) / 4;
    }
    p = q;
  }
  return p;
}

// Make the line run away from the wall and up to the ceiling, without going back.
function monotone(pts) {
  const out = [{ ...pts[0] }];
  for (let i = 1; i < pts.length; i++) {
    const prev = out[out.length - 1];
    out.push({ x: Math.max(prev.x, pts[i].x), y: Math.min(prev.y, pts[i].y) });
  }
  return out;
}

// Put the ends on the wall (x = 0) and the ceiling (y = 0). With keepShape the line may also
// step back towards the wall or down again (undercuts); otherwise it only moves forward.
export function normalizeStroke(raw, keepShape = false) {
  let pts = raw.filter((p, i) => i === 0 || hyp(p, raw[i - 1]) > 1e-6);
  if (pts.length < 2) return null;
  const a = pts[0], b = pts[pts.length - 1];
  // the wall end is the one closer to the wall relative to the ceiling
  if (a.x - a.y > b.x - b.y) pts = pts.slice().reverse();
  pts = pts.map((p) => ({ x: Math.max(0, p.x), y: Math.max(0, p.y) }));
  const S = Math.max(...pts.map((p) => p.x), ...pts.map((p) => p.y), 1);
  const near = S * 0.06;
  const first = pts[0], last = pts[pts.length - 1];
  if (first.x <= near) first.x = 0; else pts.unshift({ x: 0, y: first.y });
  if (last.y <= near) last.y = 0; else pts.push({ x: last.x, y: 0 });
  return keepShape ? pts : monotone(pts);
}

// ---------- corners and pieces ----------
function cumLength(pts) {
  const s = [0];
  for (let i = 1; i < pts.length; i++) s.push(s[i - 1] + hyp(pts[i - 1], pts[i]));
  return s;
}

function pointAt(pts, cum, d) {
  d = clamp(d, 0, cum[cum.length - 1]);
  let i = 1;
  while (i < cum.length - 1 && cum[i] < d) i++;
  const a = pts[i - 1], b = pts[i], L = cum[i] - cum[i - 1] || 1;
  const t = (d - cum[i - 1]) / L;
  return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
}

// Indices where the direction changes sharply, measured over a window of length win.
function findCorners(pts, win, minTurn) {
  const cum = cumLength(pts);
  const total = cum[cum.length - 1];
  const turn = pts.map((p, i) => {
    if (cum[i] < win * 0.6 || total - cum[i] < win * 0.6) return 0;
    const a = pointAt(pts, cum, cum[i] - win), b = pointAt(pts, cum, cum[i] + win);
    const a1 = Math.atan2(p.y - a.y, p.x - a.x), a2 = Math.atan2(b.y - p.y, b.x - p.x);
    let d = Math.abs(a2 - a1);
    if (d > Math.PI) d = 2 * Math.PI - d;
    return d;
  });
  const corners = [];
  for (let i = 1; i < pts.length - 1; i++) {
    if (turn[i] < minTurn) continue;
    // local maximum within the window
    let best = true;
    for (let j = i - 1; j >= 0 && cum[i] - cum[j] < win; j--) if (turn[j] > turn[i]) { best = false; break; }
    for (let j = i + 1; best && j < pts.length && cum[j] - cum[i] < win; j++) if (turn[j] >= turn[i]) { best = false; break; }
    if (best) corners.push(i);
  }
  return corners;
}

// Split a piece where a straight run flows smoothly into a curve (no corner between them).
function splitStraightCurved(piece, S) {
  const cum = cumLength(piece);
  const total = cum[cum.length - 1];
  const ww = clamp(S * 0.08, 2.5, 10);
  if (total < ww * 3) return [piece];
  const curved = piece.map((p, i) => {
    const a = pointAt(piece, cum, cum[i] - ww), b = pointAt(piece, cum, cum[i] + ww);
    const a1 = Math.atan2(p.y - a.y, p.x - a.x), a2 = Math.atan2(b.y - p.y, b.x - p.x);
    let d = Math.abs(a2 - a1);
    if (d > Math.PI) d = 2 * Math.PI - d;
    return d > 6.5 * DEG;
  });
  // runs of equal kind
  let runs = [];
  for (let i = 0; i < piece.length; i++) {
    const r = runs[runs.length - 1];
    if (r && r.c === curved[i]) r.b = i; else runs.push({ c: curved[i], a: i, b: i });
  }
  const rl = (r) => cum[r.b] - cum[r.a];
  // straight bits between curves (an S-curve's middle) and tiny runs join their neighbours
  let changed = true;
  while (changed && runs.length > 1) {
    changed = false;
    for (let k = 0; k < runs.length; k++) {
      const r = runs[k];
      const between = !r.c && k > 0 && k < runs.length - 1 && rl(r) < ww * 2.5;
      if (between || rl(r) < ww * 0.8) {
        r.c = !r.c;
        const merged = [];
        for (const x of runs) { const m = merged[merged.length - 1]; if (m && m.c === x.c) m.b = x.b; else merged.push({ ...x }); }
        runs = merged;
        changed = true;
        break;
      }
    }
  }
  if (runs.length < 2) return [piece];
  // straight runs lose half a window at each curved side (the window blurs the boundary)
  const cuts = [];
  for (let k = 0; k < runs.length - 1; k++) {
    const r = runs[k];
    const target = r.c ? cum[r.b] + ww * 0.5 : cum[r.b] - ww * 0.5;
    let i = r.b;
    while (i > 1 && cum[i] > target) i--;
    while (i < piece.length - 2 && cum[i] < target) i++;
    cuts.push(i);
  }
  const out = [];
  let prev = 0;
  for (const c of cuts) { if (c > prev) { out.push(piece.slice(prev, c + 1)); prev = c; } }
  out.push(piece.slice(prev));
  return out.filter((x) => x.length > 1);
}

// Classify one piece between two corners.
function classify(piece, S) {
  const a = piece[0], b = piece[piece.length - 1];
  const dx = b.x - a.x, dy = a.y - b.y; // dy positive = up
  const L = Math.hypot(dx, dy);
  if (L < 1e-6) return null;
  // signed distance from the chord, positive = outward (away from the material, to the lower right)
  const nx = dy / L, ny = dx / L;
  let maxDev = 0, pos = 0, neg = 0, posAt = 0, negAt = 0;
  piece.forEach((p, i) => {
    const dev = (p.x - a.x) * nx + (p.y - a.y) * ny;
    maxDev = Math.max(maxDev, Math.abs(dev));
    const tt = i / (piece.length - 1);
    if (dev > 0) { pos += dev; posAt += dev * tt; } else { neg -= dev; negAt -= dev * tt; }
  });
  const tol = Math.max(0.5, 0.055 * L, 0.006 * S);
  const ang = Math.atan2(dy, dx) / DEG;
  if (maxDev <= tol || Math.min(dx, dy) < Math.max(1.2, 0.02 * S)) {
    if (ang < 14) return { type: 'hflat', w: dx, h: 0 };
    if (ang > 76) return { type: 'vflat', w: 0, h: dy };
    return { type: 'chamfer', w: dx, h: dy };
  }
  const tot = pos + neg;
  if (Math.min(pos, neg) < 0.22 * tot) return { type: pos > neg ? 'ovolo' : 'cove', w: dx, h: dy };
  // S-curve: which side comes first along the piece
  const firstOut = posAt / (pos || 1) < negAt / (neg || 1);
  return { type: 'ogee', w: dx, h: dy, s: 0.7, flip: !firstOut };
}

// Main entry: polyline (already normalised) -> block elements, scaled to the target size.
export function sketchToBlocks(pts, target) {
  const H0 = pts[0].y, D0 = pts[pts.length - 1].x;
  const S = Math.max(H0, D0, 1);
  const step = clamp(S / 300, 0.15, 0.6);
  let p = resample(pts, step);
  p = smooth(p, 2);
  p[0] = { ...pts[0] }; p[p.length - 1] = { ...pts[pts.length - 1] };
  p = monotone(p);
  const win = clamp(S * 0.03, 1.2, 6);
  const corners = findCorners(p, win, 48 * DEG);
  const cuts = [0, ...corners, p.length - 1];
  const raw = [];
  for (let k = 0; k < cuts.length - 1; k++) {
    const piece = p.slice(cuts[k], cuts[k + 1] + 1);
    if (piece.length < 2) continue;
    for (const sub of splitStraightCurved(piece, S)) {
      const el = classify(sub, S);
      if (el) raw.push(el);
    }
  }
  // drop crumbs and merge neighbouring flats of the same kind
  const minLen = Math.max(1, 0.02 * S);
  const els = [];
  for (const e of raw) {
    if (Math.hypot(e.w, e.h) < minLen) continue;
    const prev = els[els.length - 1];
    if (prev && prev.type === e.type && (e.type === 'hflat' || e.type === 'vflat')) { prev.w += e.w; prev.h += e.h; continue; }
    els.push(e);
  }
  if (!els.length) return null;
  let blocks = els.map((e) => makeElement(e.type, e));
  const tw = target?.w ?? D0, th = target?.h ?? H0;
  const tot = blockTotals(blocks);
  if (tot.w > 0 && Math.abs(tot.w - tw) > 0.05) blocks = scaleElements(blocks, 'w', tw);
  if (tot.h > 0 && Math.abs(tot.h - th) > 0.05) blocks = scaleElements(blocks, 'h', th);
  // clean half-millimetre values that still add up to the exact size
  const r = (v) => Math.round(v * 2) / 2;
  const out = blocks.map((b) => ({ ...b, w: r(b.w), h: r(b.h) }));
  for (const [ax, target] of [['w', r(tw)], ['h', r(th)]]) {
    const diff = target - blockTotals(out)[ax];
    if (Math.abs(diff) < 0.01) continue;
    const big = out.reduce((m, b) => (b[ax] > m[ax] ? b : m), out[0]);
    if (big[ax] + diff > 0.5) big[ax] = r(big[ax] + diff);
  }
  return out;
}

export function designFromSketch(blocks) {
  const { w: D, h: H } = blockTotals(blocks);
  return {
    schema: 1,
    templateId: 'sketch',
    mode: 'block',
    blocks,
    face: null,
    mounting: { type: 'standard', ledGap: null },
    back: { hollow: true, thickness: 15, wallGlue: Math.round(clamp(H * 0.28, 20, 60)), ceilGlue: Math.round(clamp(D * 0.28, 20, 60)) },
  };
}

// ---------- detailed interpretation: points and curves (expert mode) ----------
// Follows the drawn line closely: only the hand's jitter is smoothed away; small steps and
// bends stay. Nearly level or upright straight pieces are made exactly level or upright.
// precise: keeps steps back and undercuts, smooths less and follows corners more tightly.
export function sketchToFace(pts, target, { precise = false } = {}) {
  const H0 = pts[0].y, D0 = pts[pts.length - 1].x;
  const S = Math.max(H0, D0, 1);
  let p = resample(pts, precise ? clamp(S / 700, 0.06, 0.3) : clamp(S / 400, 0.1, 0.5));
  p = smooth(p, 1);
  p[0] = { ...pts[0] }; p[p.length - 1] = { ...pts[pts.length - 1] };
  if (!precise) p = monotone(p);
  else p = p.map((q) => ({ x: Math.max(0, q.x), y: Math.max(0, q.y) }));
  const sx = (target?.w ?? D0) / (D0 || 1), sy = (target?.h ?? H0) / (H0 || 1);
  p = p.map((q) => ({ x: q.x * sx, y: q.y * sy }));
  const S2 = Math.max(S * sx, S * sy);
  const tol = precise ? clamp(S2 * 0.003, 0.15, 0.6) : clamp(S2 * 0.006, 0.3, 1.2);
  const segs = polylineToSegs(p, { cornerDeg: precise ? 26 : 32, lineTol: tol, fitTol: tol });
  if (!segs.length) return null;
  const H = p[0].y, D = p[p.length - 1].x;
  const tan = Math.tan(5 * DEG);
  let prev = { x: 0, y: H };
  segs.forEach((s, i) => {
    const last = i === segs.length - 1;
    if (s.type === 'line' && !last) {
      const dx = s.to.x - prev.x, dy = s.to.y - prev.y;
      if (Math.abs(dy) <= Math.abs(dx) * tan) s.to.y = prev.y;
      else if (Math.abs(dx) <= Math.abs(dy) * tan) s.to.x = prev.x;
    }
    prev = s.to;
  });
  segs[segs.length - 1].to = { x: D, y: 0 };
  const r1 = (v) => Math.round(v * 10) / 10;
  for (const s of segs) {
    s.to = { x: r1(s.to.x), y: r1(s.to.y) };
    if (s.type === 'cubic') { s.c1 = { x: r1(s.c1.x), y: r1(s.c1.y) }; s.c2 = { x: r1(s.c2.x), y: r1(s.c2.y) }; }
  }
  return { start: { x: 0, y: r1(H) }, segs };
}

export function designFromFace(face) {
  const H = face.start.y, D = face.segs[face.segs.length - 1].to.x;
  return {
    schema: 1,
    templateId: 'sketch',
    mode: 'free',
    blocks: [],
    face,
    mounting: { type: 'standard', ledGap: null },
    back: { hollow: true, thickness: 15, wallGlue: Math.round(clamp(H * 0.28, 20, 60)), ceilGlue: Math.round(clamp(D * 0.28, 20, 60)) },
  };
}

// ---------- photo tracing ----------
// Affine map between image pixels and millimetres, from three marked points:
// corner C (wall meets ceiling), W (profile bottom on the wall), E (profile end on the ceiling).
export function photoFrame(C, W, E, H, D) {
  const ax = (E.x - C.x) / D, ay = (E.y - C.y) / D; // pixels per mm along the ceiling
  const bx = (W.x - C.x) / H, by = (W.y - C.y) / H; // pixels per mm down the wall
  const det = ax * by - bx * ay;
  return {
    toPx: (m) => ({ x: C.x + m.x * ax + m.y * bx, y: C.y + m.x * ay + m.y * by }),
    toMm: (p) => {
      const dx = p.x - C.x, dy = p.y - C.y;
      return { x: (dx * by - dy * bx) / det, y: (ax * dy - ay * dx) / det };
    },
    // SVG matrix that places the image (in pixels) into millimetre space
    svgMatrix: () => {
      const ia = by / det, ib = -ay / det, ic = -bx / det, id = ax / det;
      return [ia, ib, ic, id, -(ia * C.x + ic * C.y), -(ib * C.x + id * C.y)];
    },
  };
}

// Find the drawn profile line in an image between W and E.
// img: {data (RGBA), width, height}. Returns a polyline in mm, or null.
export function traceImage(img, C, W, E, H, D, keepShape = false) {
  const { width: iw, height: ih, data } = img;
  const fr = photoFrame(C, W, E, H, D);
  const S = Math.max(H, D);
  const band = Math.min(H, D) * 0.045;      // ignore the wall and ceiling lines themselves
  const endR = band * 2.6;                  // ... except close to the two ends of the profile
  const pad = band * 1.5;

  // working window in pixels
  const corners = [fr.toPx({ x: -pad, y: -pad }), fr.toPx({ x: D + pad, y: -pad }), fr.toPx({ x: -pad, y: H + pad }), fr.toPx({ x: D + pad, y: H + pad })];
  const x0 = clamp(Math.floor(Math.min(...corners.map((p) => p.x))), 0, iw - 1);
  const x1 = clamp(Math.ceil(Math.max(...corners.map((p) => p.x))), 0, iw - 1);
  const y0 = clamp(Math.floor(Math.min(...corners.map((p) => p.y))), 0, ih - 1);
  const y1 = clamp(Math.ceil(Math.max(...corners.map((p) => p.y))), 0, ih - 1);
  const w = x1 - x0 + 1, h = y1 - y0 + 1;
  if (w < 8 || h < 8) return null;

  // grey + local (adaptive) threshold, so shadows on the paper do not matter
  const g = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const k = ((y + y0) * iw + (x + x0)) * 4;
    g[y * w + x] = 0.3 * data[k] + 0.59 * data[k + 1] + 0.11 * data[k + 2];
  }
  const I = new Float64Array((w + 1) * (h + 1));
  for (let y = 0; y < h; y++) {
    let row = 0;
    for (let x = 0; x < w; x++) { row += g[y * w + x]; I[(y + 1) * (w + 1) + x + 1] = I[y * (w + 1) + x + 1] + row; }
  }
  const R = Math.max(6, Math.round(Math.max(w, h) / 40));
  const cost = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const xa = Math.max(0, x - R), xb = Math.min(w, x + R + 1), ya = Math.max(0, y - R), yb = Math.min(h, y + R + 1);
    const mean = (I[yb * (w + 1) + xb] - I[ya * (w + 1) + xb] - I[yb * (w + 1) + xa] + I[ya * (w + 1) + xa]) / ((xb - xa) * (yb - ya));
    const v = g[y * w + x];
    const ink = v < mean * 0.86 && v < mean - 10;
    const m = fr.toMm({ x: x + x0, y: y + y0 });
    let c = ink ? 1 : 30;
    if (m.x < -pad || m.y < -pad || m.x > D + pad || m.y > H + pad) c = Infinity;
    else if ((m.x < band && hyp(m, { x: 0, y: H }) > endR) || (m.y < band && hyp(m, { x: D, y: 0 }) > endR)) c = Infinity;
    cost[y * w + x] = c;
  }

  // cheapest path along the ink from W to E (Dijkstra, 8 neighbours)
  const toIdx = (p) => clamp(Math.round(p.y) - y0, 0, h - 1) * w + clamp(Math.round(p.x) - x0, 0, w - 1);
  const start = toIdx(W), goal = toIdx(E);
  const distA = new Float64Array(w * h).fill(Infinity);
  const prev = new Int32Array(w * h).fill(-1);
  const heap = new Heap();
  distA[start] = 0; heap.push(start, 0);
  const nb = [[1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1], [1, 1, Math.SQRT2], [1, -1, Math.SQRT2], [-1, 1, Math.SQRT2], [-1, -1, Math.SQRT2]];
  while (heap.size) {
    const [i, di] = heap.pop();
    if (di > distA[i]) continue;
    if (i === goal) break;
    const x = i % w, y = (i / w) | 0;
    for (const [ddx, ddy, f] of nb) {
      const nx = x + ddx, ny = y + ddy;
      if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
      const j = ny * w + nx;
      const c = cost[j];
      if (c === Infinity) continue;
      const nd = di + c * f;
      if (nd < distA[j]) { distA[j] = nd; prev[j] = i; heap.push(j, nd); }
    }
  }
  if (distA[goal] === Infinity) return null;
  const path = [];
  let inkLen = 0, len = 0;
  for (let i = goal; i !== -1; i = prev[i]) {
    path.push(fr.toMm({ x: (i % w) + x0, y: ((i / w) | 0) + y0 }));
    len++; if (cost[i] === 1) inkLen++;
  }
  path.reverse();
  if (inkLen < len * 0.55) return null; // mostly blank paper: no line found

  // drop the bits that run along the wall or ceiling line near the ends
  let a = 0, b = path.length - 1;
  while (a < b && path[a + 1].x < band * 0.5) a++;
  while (b > a && path[b - 1].y < band * 0.5) b--;
  const pts = path.slice(a, b + 1);
  if (pts.length < 4) return null;
  return normalizeStroke(pts, keepShape);
}

class Heap {
  constructor() { this.k = []; this.v = []; }
  get size() { return this.k.length; }
  push(key, val) {
    const k = this.k, v = this.v;
    let i = k.length;
    k.push(key); v.push(val);
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (v[p] <= val) break;
      k[i] = k[p]; v[i] = v[p]; i = p;
    }
    k[i] = key; v[i] = val;
  }
  pop() {
    const k = this.k, v = this.v;
    const top = [k[0], v[0]];
    const lk = k.pop(), lv = v.pop();
    if (k.length) {
      let i = 0;
      const n = k.length;
      for (;;) {
        const l = 2 * i + 1, r = l + 1;
        let m = i, mv = lv;
        if (l < n && v[l] < mv) { m = l; mv = v[l]; }
        if (r < n && v[r] < mv) { m = r; mv = v[r]; }
        if (m === i) break;
        k[i] = k[m]; v[i] = v[m]; i = m;
      }
      k[i] = lk; v[i] = lv;
    }
    return top;
  }
}

// ---------- mode 4: the precise line, tidied into clean shapes ----------
// Reads the line like "Precīzi" (steps back and undercuts kept), then rebuilds it from
// straight lines at whole 15° angles and true circular arcs with whole-millimetre radii.
// Similar repeated parts (bumps with nearly the same radius, steps with nearly the same
// length) are made identical. Joints that were smooth stay smooth.
const ANGLE_STEP = 15 * DEG;

function fitCircle(pts) {
  // algebraic (Kåsa) fit: x² + y² + D·x + E·y + F = 0
  let sx = 0, sy = 0, sxx = 0, syy = 0, sxy = 0, sxz = 0, syz = 0, sz = 0;
  const n = pts.length;
  for (const p of pts) {
    const z = p.x * p.x + p.y * p.y;
    sx += p.x; sy += p.y; sxx += p.x * p.x; syy += p.y * p.y; sxy += p.x * p.y; sxz += p.x * z; syz += p.y * z; sz += z;
  }
  const A = [[sxx, sxy, sx], [sxy, syy, sy], [sx, sy, n]], b = [-sxz, -syz, -sz];
  const det3 = (m) => m[0][0] * (m[1][1] * m[2][2] - m[1][2] * m[2][1]) - m[0][1] * (m[1][0] * m[2][2] - m[1][2] * m[2][0]) + m[0][2] * (m[1][0] * m[2][1] - m[1][1] * m[2][0]);
  const d = det3(A);
  if (Math.abs(d) < 1e-9) return null;
  const col = (k) => A.map((row, i) => row.map((v, j) => (j === k ? b[i] : v)));
  const D = det3(col(0)) / d, E = det3(col(1)) / d, F = det3(col(2)) / d;
  const cx = -D / 2, cy = -E / 2, r2 = cx * cx + cy * cy - F;
  if (!(r2 > 0)) return null;
  const r = Math.sqrt(r2);
  let err = 0;
  for (const p of pts) err = Math.max(err, Math.abs(Math.hypot(p.x - cx, p.y - cy) - r));
  return { cx, cy, r, err };
}

const bezAt = (a, c1, c2, b, t) => {
  const s = 1 - t;
  return { x: s * s * s * a.x + 3 * s * s * t * c1.x + 3 * s * t * t * c2.x + t * t * t * b.x, y: s * s * s * a.y + 3 * s * s * t * c1.y + 3 * s * t * t * c2.y + t * t * t * b.y };
};
const normAng = (a) => { while (a > Math.PI) a -= 2 * Math.PI; while (a <= -Math.PI) a += 2 * Math.PI; return a; };

// where an S-shaped run stops bending one way and starts bending the other (-1 if it does not)
function inflection(pts) {
  const cum = [0];
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + hyp(pts[i - 1], pts[i]));
  const L = cum[cum.length - 1], w = Math.max(1.5, L * 0.04);
  let prev = null, acc = 0;
  const T = pts.map((q, i) => {
    let j = i, k = i;
    while (j > 0 && cum[i] - cum[j] < w) j--;
    while (k < pts.length - 1 && cum[k] - cum[i] < w) k++;
    const d = Math.atan2(pts[k].y - pts[j].y, pts[k].x - pts[j].x);
    if (prev != null) acc += normAng(d - prev);
    prev = d;
    return acc;
  });
  const end = T[T.length - 1];
  let best = -1, bestV = 0;
  T.forEach((v, i) => {
    const a = Math.abs(v), back = Math.abs(v - end);
    if (Math.sign(v) !== Math.sign(v - end) || a < 20 * DEG || back < 20 * DEG) return;
    if (Math.min(a, back) > bestV) { bestV = Math.min(a, back); best = i; }
  });
  return best;
}

// one smooth run of points (y up) -> straight pieces and arcs: a line when it is nearly
// straight, an arc when one circle fits, otherwise split where it strays most and try again
// (an S-bend is first split where its bending changes side)
function fitRun(pts, lineTol, tol, depth = 0) {
  const a = pts[0], b = pts[pts.length - 1], chord = hyp(a, b);
  if (pts.length < 3) return chord > 0 ? [{ type: 'line', a, b }] : [];
  let far = 0, fi = pts.length >> 1;
  const L = chord || 1;
  pts.forEach((q, i) => {
    const d = Math.abs((b.x - a.x) * (a.y - q.y) - (a.x - q.x) * (b.y - a.y)) / L;
    if (d > far) { far = d; fi = i; }
  });
  if (far <= Math.max(lineTol, chord * 0.02)) return [{ type: 'line', a, b }];
  const fit = fitCircle(pts);
  const inf = depth < 6 && pts.length >= 7 ? inflection(pts) : -1;
  if (inf >= 3 && inf <= pts.length - 4) return [...fitRun(pts.slice(0, inf + 1), lineTol, tol, depth + 1), ...fitRun(pts.slice(inf), lineTol, tol, depth + 1)];
  // an arc must follow the points clearly better than the straight chord does
  if (fit && fit.err <= Math.max(tol, Math.min(fit.r, chord) * 0.05) && fit.err <= far * 0.35) {
    const t0 = Math.atan2(a.y - fit.cy, a.x - fit.cx), m = pts[pts.length >> 1];
    const tm = Math.atan2(m.y - fit.cy, m.x - fit.cx), t1 = Math.atan2(b.y - fit.cy, b.x - fit.cx);
    const ccw = normAng(tm - t0) > 0;
    let sweep = t1 - t0;
    if (ccw) { while (sweep <= 0) sweep += 2 * Math.PI; } else { while (sweep >= 0) sweep -= 2 * Math.PI; }
    // a very flat "arc" is a straight line drawn by a slightly unsteady hand
    const flat = Math.abs(sweep) < 20 * DEG && far <= chord * 0.04;
    if (Math.abs(sweep) >= 10 * DEG && !flat) return [{ type: 'arc', a, b, r: fit.r, sweep, t0: t0 + (ccw ? Math.PI / 2 : -Math.PI / 2) }];
    if (flat) return [{ type: 'line', a, b }];
  }
  if (depth >= 6 || pts.length < 7) return [{ type: 'line', a, b }];
  const k = clamp(fi, 3, pts.length - 4);
  return [...fitRun(pts.slice(0, k + 1), lineTol, tol, depth + 1), ...fitRun(pts.slice(k), lineTol, tol, depth + 1)];
}

// Splits a run of points where it bends sharply within a short distance: a corner the hand
// rounded (or a little hook) can hide inside one smooth piece of the precise line.
// cornerR (mode 5): also cut at both ends of every corner the hand rounded (radius up to about
// cornerR), so it becomes a piece of its own and the straight lines either side stay straight.
// Longer, gentler curves (beads, coves) are left whole.
function splitAtBends(run, win, minTurn, cornerR = 0) {
  const zones = cornerR > 0;
  const cum = [0];
  for (let i = 1; i < run.length; i++) cum.push(cum[i - 1] + hyp(run[i - 1], run[i]));
  if (cum[cum.length - 1] < 3 * win) return [run];
  const n = run.length;
  const turn = run.map((q, i) => {
    let j = i, k = i;
    while (j > 0 && cum[i] - cum[j] < win) j--;
    while (k < run.length - 1 && cum[k] - cum[i] < win) k++;
    if (cum[i] - cum[j] < win * 0.9 || cum[k] - cum[i] < win * 0.9) return 0;
    return Math.abs(normAng(Math.atan2(run[k].y - q.y, run[k].x - q.x) - Math.atan2(q.y - run[j].y, q.x - run[j].x)));
  });
  const cuts = [];
  if (zones) {
    const on = turn.map((v) => v >= (win / cornerR) * 0.8);
    // a short straight stretch inside one curve is the hand wobbling, not the end of the curve
    for (let i = 0; i < run.length;) {
      if (on[i]) { i++; continue; }
      let j = i;
      while (j < run.length && !on[j]) j++;
      if (i > 0 && j < run.length && cum[j] - cum[i] < win * 1.5) for (let m = i; m < j; m++) on[m] = true;
      i = j;
    }
    const maxLen = (Math.PI / 2) * cornerR + 2 * win;
    const dir = (a, b) => Math.atan2(run[b].y - run[a].y, run[b].x - run[a].x);
    for (let i = 0; i < n;) {
      if (!on[i]) { i++; continue; }
      let j = i;
      while (j < n && on[j]) j++;
      const s = i, e = j - 1;
      let a = s, b = e;
      while (a > 0 && cum[s] - cum[a] < win) a--;
      while (b < n - 1 && cum[b] - cum[e] < win) b++;
      if (a < s && b > e && cum[e] - cum[s] <= maxLen && Math.abs(normAng(dir(e, b) - dir(a, s))) >= 60 * DEG) cuts.push(s, e);
      i = j;
    }
  }
  // sharp corners: also where a curve meets a line at an angle
  const sharp = zones ? 60 * DEG : minTurn;
  turn.forEach((v, i) => {
    if (v < sharp) return;
    for (let m = 0; m < run.length; m++) if (Math.abs(cum[m] - cum[i]) <= win && (turn[m] > v || (turn[m] === v && m < i))) return;
    cuts.push(i);
  });
  if (!cuts.length) return [run];
  cuts.sort((a, b) => a - b);
  const out = [];
  let from = 0;
  for (const c of cuts) { if (c - from >= 1) { out.push(run.slice(from, c + 1)); from = c; } }
  out.push(run.slice(from));
  return out.filter((r) => r.length >= 2);
}

// group similar values and give each group its rounded mean
function groupsOf(items, close) {
  const groups = [];
  for (const it of items) {
    const g = groups.find((gr) => close(gr[0], it));
    if (g) g.push(it); else groups.push([it]);
  }
  return groups;
}
function equalise(items, key, close) {
  for (const g of groupsOf(items, close)) {
    if (g.length < 2) continue;
    const mean = Math.round(g.reduce((s, it) => s + it[key], 0) / g.length);
    for (const it of g) it[key] = Math.max(1, mean);
  }
}

// ---------- mode 5: guessing repeated elements ----------
// After the tidying of mode 4, looks along the line for a group of pieces that comes again
// (teeth, buckets, beads, steps ...): the same pieces in the same order, each about the same
// size. All copies get the average shape, and the pieces between neighbouring copies (the
// spacing) are made the same too. Up to three different repeating groups are found.
const outAng = (p) => (p.type === 'line' ? p.ang : p.ang + p.sweep);
const partLen = (p) => (p.type === 'line' ? p.len : p.r * Math.abs(p.sweep));

function sameShape(a, b) {
  if (a.type !== b.type) return false;
  if (a.type === 'line') return Math.abs(normAng(a.ang - b.ang)) <= ANGLE_STEP + 1e-6 && Math.abs(a.len - b.len) <= Math.max(2, 0.4 * Math.max(a.len, b.len));
  return Math.sign(a.sweep) === Math.sign(b.sweep) && Math.abs(a.sweep - b.sweep) <= 3 * ANGLE_STEP + 1e-6
    && Math.abs(normAng(a.ang - b.ang)) <= 2 * ANGLE_STEP + 1e-6 && Math.abs(a.r - b.r) <= Math.max(2, 0.5 * Math.max(a.r, b.r));
}

// how much a run of pieces turns: arcs by their sweep, corners by the bend between pieces
function turning(run) {
  let t = 0;
  run.forEach((p, m) => {
    if (p.type === 'arc') t += Math.abs(p.sweep);
    if (m > 0) t += Math.abs(normAng(p.ang - outAng(run[m - 1])));
  });
  return t;
}

// all pieces that play the same role in the copies -> one shape
function averageRole(list, keepJoint) {
  const snapA = (a) => Math.round(a / ANGLE_STEP) * ANGLE_STEP;
  const mean = (f) => list.reduce((s, p) => s + f(p), 0) / list.length;
  const ang = snapA(Math.atan2(mean((p) => Math.sin(p.ang)), mean((p) => Math.cos(p.ang))));
  const smoothIn = list.filter((p) => p.smoothIn).length * 2 > list.length;
  const role = { members: list };
  for (const p of list) {
    p.ang = ang;
    p.locked = true;
    p.role = role;
    if (!keepJoint) p.smoothIn = smoothIn;
  }
  if (list[0].type === 'line') {
    const len = Math.max(1, Math.round(mean((p) => p.len)));
    for (const p of list) p.len = len;
  } else {
    const r = Math.max(1, Math.round(mean((p) => p.r)));
    const sweep = snapA(mean((p) => p.sweep)) || Math.sign(list[0].sweep) * ANGLE_STEP;
    for (const p of list) { p.r = r; p.sweep = sweep; }
  }
}

function makeRepeatsEqual(parts, S) {
  const groups = [];
  const minLen = Math.max(3, S * 0.02);
  for (let round = 0; round < 3; round++) {
    const n = parts.length;
    const free = (a, b) => { for (let j = a; j < b; j++) if (parts[j].locked) return false; return true; };
    let best = null;
    for (let k = 1; k <= n >> 1; k++) {
      for (let i = 0; i + 2 * k <= n; i++) {
        const motif = parts.slice(i, i + k);
        if (!free(i, i + k) || turning(motif) < 75 * DEG || motif.reduce((s, p) => s + partLen(p), 0) < minLen) continue;
        for (let g = 0; g <= 2; g++) {
          const at = [i];
          for (;;) {
            const last = at[at.length - 1], nx = last + k + g;
            if (nx + k > n || !free(last + k, nx + k)) break;
            let ok = true;
            for (let m = 0; m < g && ok; m++) ok = sameShape(parts[i + k + m], parts[last + k + m]);
            for (let m = 0; m < k && ok; m++) ok = sameShape(parts[i + m], parts[nx + m]);
            if (!ok) break;
            at.push(nx);
          }
          if (at.length < 2) continue;
          // two similar things far apart (say a small step at each end) are not a repeat
          const own = motif.reduce((s, p) => s + partLen(p), 0);
          let gapLen = 0;
          for (let m = 0; m < g; m++) gapLen += partLen(parts[i + k + m]);
          if (gapLen > 1.5 * own) continue;
          // the most copies win, then the longest stretch of line they explain
          let span = 0;
          for (let j = i; j < at[at.length - 1] + k; j++) span += partLen(parts[j]);
          if (!best || at.length > best.at.length || (at.length === best.at.length && span > best.span + 1e-6)) best = { k, g, at, span };
        }
      }
    }
    if (!best) break;
    const { k, g, at } = best;
    for (let m = 0; m < k; m++) averageRole(at.map((s) => parts[s + m]), m === 0);
    if (g) for (let m = 0; m < g; m++) averageRole(at.slice(0, -1).map((s) => parts[s + k + m]), false);
    // each copy starts in its own (shared) direction, so a smooth joint before it cannot turn it
    for (const s of at) parts[s].ownDir = true;
    groups.push({ count: at.length, pieces: k });
  }
  return groups;
}

// Mode 5 reads a hand drawing more boldly: corners the hand rounded a little are meant sharp,
// lines within 15° of level or upright are level or upright, and tiny leftover straight bits
// between two straight pieces go (the pieces either side then meet).
function tidyForGuess(parts, S) {
  const Q = 90 * DEG;
  for (const p of parts) {
    if (p.type !== 'line') continue;
    const q = Math.round(p.ang / Q) * Q;
    if (Math.abs(normAng(p.ang - q)) <= ANGLE_STEP + 1e-6) p.ang = q;
  }
  const unit = (a) => ({ x: Math.cos(a), y: Math.sin(a) });
  const vec = (p) => (p.type === 'line'
    ? { x: p.len * Math.cos(p.ang), y: p.len * Math.sin(p.ang) }
    : { x: 2 * p.r * Math.sin(Math.abs(p.sweep) / 2) * Math.cos(p.ang + p.sweep / 2), y: 2 * p.r * Math.sin(Math.abs(p.sweep) / 2) * Math.sin(p.ang + p.sweep / 2) });
  // take piece i out and let the straight pieces either side grow until they meet in a corner
  const absorb = (i) => {
    const a = parts[i - 1], b = parts[i + 1];
    if (!a || !b || a.type !== 'line' || b.type !== 'line') return false;
    const c = vec(parts[i]), ua = unit(a.ang), ub = unit(b.ang), det = ua.x * ub.y - ua.y * ub.x;
    if (Math.abs(det) < 0.2) return false;
    const al = (c.x * ub.y - c.y * ub.x) / det, be = (ua.x * c.y - ua.y * c.x) / det;
    if (a.len + al < 1 || b.len + be < 1) return false;
    a.len = Math.round(a.len + al); b.len = Math.round(b.len + be); b.smoothIn = false;
    parts.splice(i, 1);
    return true;
  };
  const small = Math.max(4, S * 0.05);
  // a short bend against the corner it sits on (the pen overshooting) is a hook
  const hook = (i) => {
    const a = parts[i - 1], b = parts[i + 1], p = parts[i];
    if (a.type !== 'line' || b.type !== 'line' || partLen(p) > Math.max(3, S * 0.1)) return false;
    const corner = normAng(b.ang - a.ang);
    return Math.abs(corner) > 1e-6 && Math.sign(corner) !== Math.sign(p.sweep);
  };
  const square = (p) => Math.abs(Math.sin(2 * p.ang)) < 1e-6;
  for (let pass = 0; pass < 2; pass++) {
    for (let i = parts.length - 2; i > 0; i--) {
      const p = parts[i];
      // a corner the hand rounded a little, or a short gentle bend between two straight
      // pieces, is meant sharp (a half-round bead is never a corner)
      if (p.type === 'arc' && ((p.r < small && Math.abs(p.sweep) <= 120 * DEG + 1e-6) || (Math.abs(p.sweep) <= 50 * DEG && partLen(p) <= Math.max(3, S * 0.1)) || hook(i))) { absorb(i); continue; }
      // slanted bits (a cut-off corner, a hook) up to 6 % of the size; level or upright ones
      // only when really tiny, since a small step can be meant
      if (p.type === 'line' && p.len <= (square(p) ? Math.max(2, S * 0.02) : Math.max(3, S * 0.06))) absorb(i);
    }
    // a tight loop of the pen that could not become a corner just goes
    for (let i = parts.length - 1; i >= 0; i--) if (parts[i].type === 'arc' && parts[i].r < Math.max(3, S * 0.025) && Math.abs(parts[i].sweep) > 120 * DEG) parts.splice(i, 1);
    // the pen going back over itself
    for (let i = parts.length - 2; i >= 0; i--) {
      const a = parts[i], b = parts[i + 1];
      if (a.type !== 'line' || b.type !== 'line' || Math.abs(Math.abs(normAng(a.ang - b.ang)) - Math.PI) > 1e-6) continue;
      if (Math.min(a.len, b.len) > Math.max(3, S * 0.03)) continue;
      if (a.len > b.len) { a.len -= b.len; parts.splice(i + 1, 1); } else if (b.len > a.len) { b.len -= a.len; b.smoothIn = false; parts.splice(i, 1); }
    }
    // straight pieces that now point the same way become one
    for (let i = parts.length - 1; i > 0; i--) {
      const a = parts[i - 1], b = parts[i];
      if (a.type === 'line' && b.type === 'line' && Math.abs(normAng(a.ang - b.ang)) < 1e-6) { a.len += b.len; parts.splice(i, 1); }
    }
  }
}

// "3" or, with more than one repeating group, "3 + 2"
export const repeatsText = (groups) => groups.map((g) => g.count).join(' + ');

// ---------- mode 6: mode 5's result as simple-mode elements ----------
// Straight pieces become flats or chamfers, curves coves or ovolos. Simple-mode elements only
// go away from the wall and up, so a part that sticks out and comes back (a bucket, a tooth, a
// half-round) becomes a bead, and one that cuts in and comes back a groove, of the same height
// and depth. Copies that mode 5 made identical stay identical elements.
export function faceToBlocks(face) {
  if (!face || !face.segs.length) return null;
  const pieces = [];
  let cur = face.start;
  for (let i = 0; i < face.segs.length; i++) {
    const s = face.segs[i];
    if (s.type === 'line') { pieces.push({ a: cur, b: s.to, pts: [cur, s.to], line: true }); cur = s.to; continue; }
    // the quarter pieces of one circular arc are one curve
    const pts = [cur];
    let from = cur, j = i;
    for (;;) {
      const q = face.segs[j];
      for (let k = 1; k <= 16; k++) pts.push(bezAt(from, q.c1, q.c2, q.to, k / 16));
      from = q.to;
      const nx = face.segs[j + 1];
      if (!(q.arc && q.arc.part < q.arc.parts - 1 && nx && nx.type === 'cubic')) break;
      j++;
    }
    pieces.push({ a: cur, b: from, pts, line: false });
    cur = from; i = j;
  }
  const P = [face.start, ...pieces.map((p) => p.b)]; // P[i] = where piece i starts
  const tol = 0.3;
  const element = (j, k) => {
    const a = P[j], b = P[k + 1], w = Math.max(0, b.x - a.x), h = Math.max(0, a.y - b.y);
    const pts = pieces.slice(j, k + 1).flatMap((p) => p.pts);
    if (j === k && pieces[j].line) {
      if (h < 0.5) return { type: 'hflat', w, h: 0 };
      if (w < 0.5) return { type: 'vflat', w: 0, h };
      return { type: 'chamfer', w, h };
    }
    const L = Math.hypot(w, h) || 1, nx = h / L, ny = w / L; // outward: away from the wall and down
    let pos = 0, neg = 0;
    for (const q of pts) { const dv = (q.x - a.x) * nx + (q.y - a.y) * ny; pos = Math.max(pos, dv); neg = Math.max(neg, -dv); }
    const inBox = pts.every((q) => q.x >= Math.min(a.x, b.x) - tol && q.x <= Math.max(a.x, b.x) + tol && q.y >= Math.min(a.y, b.y) - tol && q.y <= Math.max(a.y, b.y) + tol);
    // one curve stays a cove or ovolo unless it turns nearly half round (then it is a bead)
    const turn = () => {
      const n = pts.length, d0 = Math.atan2(pts[1].y - pts[0].y, pts[1].x - pts[0].x), d1 = Math.atan2(pts[n - 1].y - pts[n - 2].y, pts[n - 1].x - pts[n - 2].x);
      return Math.abs(normAng(d1 - d0));
    };
    if (j === k && (inBox || turn() < 150 * DEG)) return fitCurveElement(pts, a, w, h, pos >= neg ? 'ovolo' : 'cove');
    return pos >= neg ? { type: 'bead', w, h, b: pos } : { type: 'groove', w, h, b: neg };
  };
  const els = []; // [{ e, from }]
  for (let i = 0; i < pieces.length; i++) {
    const p = pieces[i];
    // a small lean back (up to 1.5 mm, e.g. after nudging a point) counts as straight up or level:
    // only a real step back towards the wall or down is a bump
    const lean = p.line ? 1.5 : tol; // curves that come back are beads, keep them
    if (p.b.x - p.a.x >= -lean && p.a.y - p.b.y >= -lean) { els.push({ e: element(i, i), from: i }); continue; }
    // going back towards the wall or down: the part since the path was last behind and below
    // this point is one bump (or groove)
    let j = i;
    while (j > 0 && !(P[j].x <= p.b.x + tol && P[j].y >= p.b.y - tol)) j--;
    while (els.length && els[els.length - 1].from >= j) els.pop();
    // made of straight lines only: a square bump. It starts where the way back lands on the first
    // piece; the part of the first piece before that stays a flat
    if (pieces.slice(j, i + 1).every((q) => q.line)) {
      const A = P[j], B = P[j + 1], d = { x: B.x - A.x, y: B.y - A.y }, dl = Math.hypot(d.x, d.y) || 1;
      const t0 = Math.max(0, Math.min(dl, ((p.b.x - A.x) * d.x + (p.b.y - A.y) * d.y) / dl));
      const S = { x: A.x + (d.x / dl) * t0, y: A.y + (d.y / dl) * t0 };
      const w = Math.max(0, p.b.x - S.x), h = Math.max(0, S.y - p.b.y), L = Math.hypot(w, h);
      if (L > 0.5) {
        if (t0 > 0.5) {
          const fw = Math.max(0, S.x - A.x), fh = Math.max(0, A.y - S.y);
          els.push({ e: fh < 0.5 ? { type: 'hflat', w: fw, h: 0 } : fw < 0.5 ? { type: 'vflat', w: 0, h: fh } : { type: 'chamfer', w: fw, h: fh }, from: j });
        }
        const nx = h / L, ny = w / L;
        let pos = 0, neg = 0;
        for (const q of [S, ...pieces.slice(j, i + 1).map((q) => q.b)]) { const dv = (q.x - S.x) * nx + (q.y - S.y) * ny; pos = Math.max(pos, dv); neg = Math.max(neg, -dv); }
        els.push({ e: pos >= neg ? { type: 'sbead', w, h, b: pos } : { type: 'sgroove', w, h, b: neg }, from: j });
        continue;
      }
    }
    els.push({ e: element(j, i), from: j });
  }
  // round to half millimetres; neighbouring flats of one kind join; specks go
  const r = (v) => Math.round(v * 2) / 2;
  const out = [];
  for (const { e } of els) {
    const n = { ...e, w: r(e.w), h: r(e.h) };
    if (n.b != null) n.b = Math.max(1, r(n.b));
    if (n.w === 0 && n.h === 0) continue;
    const prev = out[out.length - 1];
    if (prev && prev.type === n.type && (n.type === 'hflat' || n.type === 'vflat')) { prev.w += n.w; prev.h += n.h; continue; }
    out.push(n);
  }
  if (!out.length) return null;
  // keep the exact size: the difference goes to the biggest element that is not a repeat
  const sig = (e) => `${e.type}|${e.w}|${e.h}|${e.b ?? ''}`;
  const count = {};
  for (const e of out) count[sig(e)] = (count[sig(e)] || 0) + 1;
  const H = face.start.y, D = face.segs[face.segs.length - 1].to.x;
  for (const [ax, target] of [['w', r(D)], ['h', r(H)]]) {
    const diff = target - blockTotals(out)[ax];
    if (Math.abs(diff) < 0.01) continue;
    const cand = out.filter((e) => count[sig(e)] === 1 && e[ax] + diff > 0.5 && !(ax === 'w' && e.type === 'vflat') && !(ax === 'h' && e.type === 'hflat'));
    const big = cand.reduce((m, e) => (!m || e[ax] > m[ax] ? e : m), null);
    if (big) big[ax] = r(big[ax] + diff);
  }
  return out.map((e) => makeElement(e.type, e));
}

// The simple element whose curve is closest to the points: cove, ovolo, or an S-curve with any
// fullness, either way round. `guess` is the fallback when nothing is closer.
function fitCurveElement(pts, a, w, h, guess) {
  if (w < 0.5 || h < 0.5) return { type: guess, w, h };
  const cands = [{ type: 'cove', w, h }, { type: 'ovolo', w, h }];
  for (const flip of [false, true]) for (let sv = 0.3; sv <= 1.001; sv += 0.05) cands.push({ type: 'ogee', w, h, s: Math.round(sv * 100) / 100, flip });
  let best = null;
  for (const c of cands) {
    const d = curveGap(pts, elementPoints(c, a));
    if (!best || d < best.d - 1e-6) best = { c, d };
  }
  return best ? best.c : { type: guess, w, h };
}

// Points along one element placed with its start at a.
function elementPoints(c, a) {
  const f = buildFace([makeElement(c.type, c)]);
  const out = [];
  let cur = { x: a.x + f.start.x, y: a.y - c.h + f.start.y };
  out.push(cur);
  const off = (q) => ({ x: a.x + q.x, y: a.y - c.h + q.y });
  for (const sg of f.segs) {
    const to = off(sg.to);
    if (sg.type === 'line') out.push(to);
    else { const c1 = off(sg.c1), c2 = off(sg.c2); for (let k = 1; k <= 16; k++) out.push(bezAt(cur, c1, c2, to, k / 16)); }
    cur = to;
  }
  return out;
}

// Largest distance from any point of A to the polyline B and back (both ways).
export function curveGap(A, B) {
  const toPoly = (p, P) => {
    let m = Infinity;
    for (let i = 0; i + 1 < P.length; i++) {
      const a = P[i], b = P[i + 1], dx = b.x - a.x, dy = b.y - a.y, l2 = dx * dx + dy * dy;
      const t = l2 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2)) : 0;
      m = Math.min(m, Math.hypot(p.x - a.x - dx * t, p.y - a.y - dy * t));
    }
    return m;
  };
  let d = 0;
  for (const p of A) d = Math.max(d, toPoly(p, B));
  for (const p of B) d = Math.max(d, toPoly(p, A));
  return d;
}

// repeats: an array to fill with the repeating groups found (mode 5); leave out for mode 4.
// Mode 5 reads the line two ways (rounded corners cut out as their own pieces, or split only in
// the middle of bends) and keeps the reading with the biggest group of copies; with a tie, the
// one with fewer pieces.
export function sketchToClean(pts, target, { repeats = null } = {}) {
  if (!repeats) return cleanCore(pts, target, null, false);
  let best = null;
  for (const zones of [true, false]) {
    const reps = [];
    const face = cleanCore(pts, target, reps, zones);
    if (!face) continue;
    // the biggest group of copies first, then copies in all, then more of the line inside them
    const cover = Math.max(0, ...reps.map((g) => g.count)) * 1e6 + reps.reduce((s, g) => s + g.count * 1000 + g.count * g.pieces, 0);
    if (!best || cover > best.cover || (cover === best.cover && face.segs.length < best.face.segs.length)) best = { face, reps, cover };
  }
  if (!best) return null;
  repeats.push(...best.reps);
  return best.face;
}

function cleanCore(pts, target, repeats, zones) {
  const base = sketchToFace(pts, target, { precise: true });
  if (!base) return null;
  const up = (p) => ({ x: p.x, y: -p.y });
  const H0 = base.start.y;
  const tol = clamp(H0 * 0.004, 0.25, 0.8);
  // 1. the precise line as points, split at its corners; each smooth run -> lines and arcs (y up)
  const runs = [[up(base.start)]];
  let cur = up(base.start), lastDir = null;
  for (const s of base.segs) {
    const b = up(s.to), samp = [];
    let dIn, dOut;
    if (s.type === 'line') {
      const n = Math.max(1, Math.ceil(hyp(cur, b) / 1));
      for (let k = 1; k <= n; k++) samp.push({ x: cur.x + ((b.x - cur.x) * k) / n, y: cur.y + ((b.y - cur.y) * k) / n });
      dIn = dOut = Math.atan2(b.y - cur.y, b.x - cur.x);
    } else {
      const c1 = up(s.c1), c2 = up(s.c2);
      for (let k = 1; k <= 24; k++) samp.push(bezAt(cur, c1, c2, b, k / 24));
      const q1 = hyp(cur, c1) > 1e-6 ? c1 : samp[0], q2 = hyp(c2, b) > 1e-6 ? c2 : samp[22];
      dIn = Math.atan2(q1.y - cur.y, q1.x - cur.x); dOut = Math.atan2(b.y - q2.y, b.x - q2.x);
    }
    if (lastDir != null && Math.abs(normAng(dIn - lastDir)) >= 20 * DEG) runs.push([cur]);
    runs[runs.length - 1].push(...samp);
    lastDir = dOut; cur = b;
  }
  const prims = [];
  const Sz = Math.max(H0, base.segs[base.segs.length - 1].to.x);
  const bends = (r) => (zones ? splitAtBends(r, Math.max(2, Sz * 0.025), 45 * DEG, Math.max(4, Sz * 0.05)) : splitAtBends(r, Math.max(1.5, Sz * 0.02), 45 * DEG));
  for (const r of runs) if (r.length >= 2) for (const piece of bends(r)) prims.push(...fitRun(piece, tol * 1.6, tol));
  // 2. directions in and out of each piece; joints under 20° are smooth
  for (const p of prims) {
    if (p.type === 'line') { p.ang = Math.atan2(p.b.y - p.a.y, p.b.x - p.a.x); p.angOut = p.ang; p.len = hyp(p.a, p.b); }
    else { p.ang = p.t0; p.angOut = p.t0 + p.sweep; }
  }
  prims.forEach((p, i) => { p.smoothIn = i > 0 && Math.abs(normAng(p.ang - prims[i - 1].angOut)) < 20 * DEG; });
  // drop crumbs shorter than a millimetre
  const parts = prims.filter((p) => (p.type === 'line' ? p.len >= 0.8 : p.r * Math.abs(p.sweep) >= 0.8));
  if (!parts.length) return null;
  // 3. whole angles, whole millimetres, equal repeats
  const snapA = (a) => Math.round(a / ANGLE_STEP) * ANGLE_STEP;
  for (const p of parts) {
    if (p.type === 'line') { p.ang = snapA(p.ang); p.len = Math.max(1, Math.round(p.len)); }
    else { p.r = Math.max(1, Math.round(p.r)); p.sweep = snapA(p.sweep) || Math.sign(p.sweep) * ANGLE_STEP; p.ang = snapA(p.ang); }
  }
  const S0 = Math.max(H0, base.segs[base.segs.length - 1].to.x);
  // a tiny straight piece the pen went straight back over (a hook at a corner) was a slip
  const slip = Math.max(3, S0 * 0.03);
  const back = (a, b) => a.type === 'line' && b.type === 'line' && Math.abs(Math.abs(normAng(a.ang - b.ang)) - Math.PI) < 1e-6;
  for (let i = parts.length - 2; i >= 0; i--) {
    const a = parts[i], b = parts[i + 1];
    if (!back(a, b)) continue;
    if (a.len <= slip && b.len > a.len) { b.len -= a.len; b.smoothIn = false; parts.splice(i, 1); }
    else if (b.len <= slip && a.len > b.len) { a.len -= b.len; parts.splice(i + 1, 1); }
  }
  if (repeats) tidyForGuess(parts, S0);
  // straight pieces that now point the same way become one
  for (let i = parts.length - 1; i > 0; i--) {
    const a = parts[i - 1], b = parts[i];
    if (a.type === 'line' && b.type === 'line' && Math.abs(normAng(a.ang - b.ang)) < 1e-6) { a.len += b.len; parts.splice(i, 1); }
  }
  const lines = parts.filter((p) => p.type === 'line'), arcs = parts.filter((p) => p.type === 'arc');
  const sameArc = (x, y) => Math.sign(x.sweep) === Math.sign(y.sweep) && Math.abs(x.sweep - y.sweep) <= 30 * DEG + 1e-6 && Math.abs(x.r - y.r) <= Math.max(1, 0.25 * Math.max(x.r, y.r));
  equalise(arcs, 'r', sameArc);
  for (const g of groupsOf(arcs, sameArc)) if (g.length > 1) { const sw = snapA(g.reduce((t, it) => t + it.sweep, 0) / g.length); for (const it of g) it.sweep = sw; }
  equalise(lines, 'len', (x, y) => Math.abs(normAng(x.ang - y.ang)) < 1e-6 && Math.abs(x.len - y.len) <= Math.max(1, 0.2 * Math.max(x.len, y.len)));
  const diag = (p) => p.type === 'line' && Math.abs(Math.abs(Math.sin(2 * p.ang)) - 1) < 1e-6;
  const q45 = (v) => Math.max(1, Math.round(v / Math.SQRT2)) * Math.SQRT2;
  if (repeats) {
    repeats.push(...makeRepeatsEqual(parts, Math.max(H0, base.segs[base.segs.length - 1].to.x)));
    // a copy's new direction may now continue the piece before it: leave such joints smooth
    for (let i = 1; i < parts.length; i++) {
      const p = parts[i];
      if (p.ownDir && !p.smoothIn && Math.abs(normAng(p.ang - outAng(parts[i - 1]))) < 1e-6) p.smoothIn = true;
    }
  }
  for (const p of lines) if (diag(p)) p.len = q45(p.len);
  // 4. rebuild the chain from the wall, keeping smooth joints smooth
  const Ht = Math.round(H0), Dt = Math.round(base.segs[base.segs.length - 1].to.x);
  const build = () => {
    const chain = [];
    let P = { x: 0, y: -Ht }, head = null, prevType = null;
    for (const p of parts) {
      // a smooth joint carries the direction on where a curve meets something; two straight
      // pieces each keep their own (whole) angle, otherwise a level line after a 15° bit tilts
      const carry = p.smoothIn && head != null && !p.ownDir && (p.type === 'arc' || prevType === 'arc');
      const a0 = carry ? head : p.ang;
      prevType = p.type;
      if (p.type === 'line') {
        const Q = { x: P.x + p.len * Math.cos(a0), y: P.y + p.len * Math.sin(a0) };
        chain.push({ type: 'line', a: P, b: Q, smooth: p.smoothIn, part: p, dir: a0 });
        P = Q; head = a0;
      } else {
        const sg = Math.sign(p.sweep), n = { x: -Math.sin(a0) * sg, y: Math.cos(a0) * sg };
        const C = { x: P.x + n.x * p.r, y: P.y + n.y * p.r };
        const s0 = Math.atan2(P.y - C.y, P.x - C.x), s1 = s0 + p.sweep;
        const Q = { x: C.x + p.r * Math.cos(s1), y: C.y + p.r * Math.sin(s1) };
        chain.push({ type: 'arc', a: P, b: Q, C, r: p.r, s0, sweep: p.sweep, smooth: p.smoothIn });
        P = Q; head = a0 + p.sweep;
      }
    }
    return { chain, P };
  };
  let { chain, P } = build();
  // 5. keep the drawn height and depth: the difference goes into one upright and one level
  //    straight piece (ones that are not repeats first), so the end lands on the ceiling
  {
    const ex = Dt - P.x, ey = -P.y;
    // with only whole-mm points the fix stays whole; otherwise exact, so no angle is bent at the end
    const isWhole = (v) => Math.abs(v - Math.round(v)) < 1e-6;
    const allWhole = chain.every((c) => isWhole(c.b.x) && isWhole(c.b.y));
    const lineCh = chain.filter((c) => c.type === 'line');
    const reps = (c) => lineCh.filter((o) => Math.abs(normAng(o.dir - c.dir)) < 1e-6 && Math.abs(o.part.len - c.part.len) < 1e-6).length;
    const score = (c, f) => (reps(c) > 1 ? 0 : 1000) + Math.abs(f(c.dir)) * 100 + c.part.len;
    // repeated copies and their spacing stay as they are, unless nothing else can take the fix
    const order = (list) => [...list.filter((c) => !c.part.locked), ...list.filter((c) => c.part.locked)];
    const ys = order(lineCh.filter((c) => Math.abs(Math.sin(c.dir)) > 0.7).sort((u, v) => score(v, Math.sin) - score(u, Math.sin)));
    const xs = order(lineCh.filter((c) => Math.abs(Math.cos(c.dir)) > 0.7).sort((u, v) => score(v, Math.cos) - score(u, Math.cos)));
    let done = false;
    for (const cy of ys) {
      for (const cx of [...xs.filter((c) => c !== cy), null]) {
        // solve dl_y * u_y + dl_x * u_x = (ex, ey); without a level piece only the height is kept
        const uy = { x: Math.cos(cy.dir), y: Math.sin(cy.dir) };
        let dly, dlx = 0;
        if (cx) {
          const ux = { x: Math.cos(cx.dir), y: Math.sin(cx.dir) }, det = uy.x * ux.y - uy.y * ux.x;
          if (Math.abs(det) < 0.3) continue;
          dly = (ex * ux.y - ey * ux.x) / det; dlx = (uy.x * ey - uy.y * ex) / det;
        } else dly = ey / uy.y;
        // a piece repeated in every copy takes an equal share in each, so the copies stay the same
        const share = (c) => (c.part.role ? c.part.role.members.length : 1);
        const ny = cy.part.len + dly / share(cy), nx = cx ? cx.part.len + dlx / share(cx) : 0;
        if (ny < 1 || (cx && nx < 1)) continue;
        const whole = (c, v) => (!allWhole ? v : Math.abs(Math.sin(c.dir) * Math.cos(c.dir)) < 1e-6 ? Math.round(v) : diag(c.part) ? q45(v) : v);
        const set = (c, v) => { for (const q of c.part.role ? c.part.role.members : [c.part]) q.len = whole(c, v); };
        set(cy, ny); if (cx) set(cx, nx);
        done = true; break;
      }
      if (done) break;
    }
    ({ chain, P } = build());
  }
  // the end goes onto the ceiling: whatever is left over moves the whole profile a little
  const dy = Math.abs(P.y) < 0.05 ? 0 : Math.round(-P.y * 1000) / 1000;
  const shift = (q) => ({ x: q.x, y: q.y + dy });
  for (const c of chain) { c.a = shift(c.a); c.b = shift(c.b); if (c.C) c.C = shift(c.C); }
  // 6. back to the designer's axes (y down): lines and circular arcs as Bézier pieces
  const down = (q) => ({ x: Math.round(q.x * 1000) / 1000, y: Math.round(-q.y * 1000) / 1000 });
  const segs = [];
  for (const c of chain) {
    const startIdx = segs.length;
    if (c.type === 'line') segs.push({ type: 'line', to: down(c.b) });
    else {
      const np = Math.max(1, Math.ceil(Math.abs(c.sweep) / (Math.PI / 2) - 1e-9));
      for (let k = 0; k < np; k++) {
        const u0 = c.s0 + (c.sweep * k) / np, u1 = c.s0 + (c.sweep * (k + 1)) / np, h = (4 / 3) * Math.tan((u1 - u0) / 4) * c.r;
        const q0 = { x: c.C.x + c.r * Math.cos(u0), y: c.C.y + c.r * Math.sin(u0) }, q1 = { x: c.C.x + c.r * Math.cos(u1), y: c.C.y + c.r * Math.sin(u1) };
        const c1 = { x: q0.x - h * Math.sin(u0), y: q0.y + h * Math.cos(u0) }, c2 = { x: q1.x + h * Math.sin(u1), y: q1.y - h * Math.cos(u1) };
        const seg = { type: 'cubic', c1: down(c1), c2: down(c2), to: down(k === np - 1 ? c.b : q1) };
        if (np <= 2) {
          // the expert inspector can then show and change the radius
          const A = down(c.a), B = down(c.b), M = { x: (A.x + B.x) / 2, y: (A.y + B.y) / 2 }, L = hyp(A, B) || 1;
          const d = { x: (B.x - A.x) / L, y: (B.y - A.y) / L }, nn = { x: -d.y, y: d.x }, Cd = down(c.C);
          const side = -Math.sign((Cd.x - M.x) * nn.x + (Cd.y - M.y) * nn.y) || 1;
          seg.arc = { r: c.r, side, parts: np, part: k };
        }
        if (k > 0) segs[segs.length - 1].nt = 'smooth';
        segs.push(seg);
      }
    }
    if (c.smooth && startIdx > 0) segs[startIdx - 1].nt = 'smooth';
  }
  if (!segs.length) return null;
  // never behind the wall or above the ceiling
  for (const s of segs) for (const k of ['to', 'c1', 'c2']) if (s[k]) s[k] = { x: Math.max(0, s[k].x), y: Math.max(0, s[k].y) };
  segs[segs.length - 1].to.y = 0;
  const startY = Ht - dy;
  if (startY < 5 || segs[segs.length - 1].to.x < 5) return null;
  return { start: { x: 0, y: startY }, segs };
}
