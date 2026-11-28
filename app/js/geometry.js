// Basic 2D geometry helpers. Profile coordinates are millimetres:
// x = distance from the wall, y = distance below the ceiling (y grows downward).

export const KAPPA = 0.5522847498;

export const v = (x, y) => ({ x, y });
export const add = (a, b) => ({ x: a.x + b.x, y: a.y + b.y });
export const sub = (a, b) => ({ x: a.x - b.x, y: a.y - b.y });
export const mul = (a, s) => ({ x: a.x * s, y: a.y * s });
export const len = (a) => Math.hypot(a.x, a.y);
export const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
export const lerp = (a, b, t) => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
export const round = (n, d = 1) => { const f = 10 ** d; return Math.round(n * f) / f; };
export const clamp = (n, a, b) => Math.min(b, Math.max(a, n));

export function cubicPoint(p0, c1, c2, p1, t) {
  const u = 1 - t;
  const a = u * u * u, b = 3 * u * u * t, c = 3 * u * t * t, d = t * t * t;
  return { x: a * p0.x + b * c1.x + c * c2.x + d * p1.x, y: a * p0.y + b * c1.y + c * c2.y + d * p1.y };
}

function cubicD1(p0, c1, c2, p1, t) {
  const u = 1 - t;
  return {
    x: 3 * u * u * (c1.x - p0.x) + 6 * u * t * (c2.x - c1.x) + 3 * t * t * (p1.x - c2.x),
    y: 3 * u * u * (c1.y - p0.y) + 6 * u * t * (c2.y - c1.y) + 3 * t * t * (p1.y - c2.y),
  };
}

function cubicD2(p0, c1, c2, p1, t) {
  const u = 1 - t;
  return {
    x: 6 * u * (c2.x - 2 * c1.x + p0.x) + 6 * t * (p1.x - 2 * c2.x + c1.x),
    y: 6 * u * (c2.y - 2 * c1.y + p0.y) + 6 * t * (p1.y - 2 * c2.y + c1.y),
  };
}

// Radius of curvature at t (Infinity for straight parts).
export function cubicRadius(seg, t) {
  const d1 = cubicD1(seg.p0, seg.c1, seg.c2, seg.p1, t);
  const d2 = cubicD2(seg.p0, seg.c1, seg.c2, seg.p1, t);
  const cross = d1.x * d2.y - d1.y * d2.x;
  const sp = Math.hypot(d1.x, d1.y);
  if (Math.abs(cross) < 1e-9) return Infinity;
  return (sp * sp * sp) / Math.abs(cross);
}

export function splitCubic(p0, c1, c2, p1, t) {
  const a = lerp(p0, c1, t), b = lerp(c1, c2, t), c = lerp(c2, p1, t);
  const d = lerp(a, b, t), e = lerp(b, c, t);
  const m = lerp(d, e, t);
  return [[p0, a, d, m], [m, e, c, p1]];
}

export function segLength(seg) {
  if (seg.type === 'line') return dist(seg.p0, seg.p1);
  let L = 0, prev = seg.p0;
  for (let i = 1; i <= 24; i++) {
    const p = cubicPoint(seg.p0, seg.c1, seg.c2, seg.p1, i / 24);
    L += dist(prev, p); prev = p;
  }
  return L;
}

export function segPoint(seg, t) {
  return seg.type === 'line' ? lerp(seg.p0, seg.p1, t) : cubicPoint(seg.p0, seg.c1, seg.c2, seg.p1, t);
}

// Convert a face {start, segs:[{type,to,c1,c2}]} to absolute segments with p0/p1.
export function faceToAbs(face) {
  const out = [];
  let cur = face.start;
  face.segs.forEach((s, i) => {
    const seg = { type: s.type, p0: cur, p1: s.to, src: i, el: s.el };
    if (s.type === 'cubic') { seg.c1 = s.c1; seg.c2 = s.c2; }
    out.push(seg);
    cur = s.to;
  });
  return out;
}

// Polyline approximation of an absolute path. Returns points and, for each point, its segment index.
export function samplePath(abs, stepMm = 0.8) {
  const pts = [], segOf = [];
  if (!abs.length) return { pts, segOf };
  pts.push(abs[0].p0); segOf.push(0);
  abs.forEach((seg, i) => {
    if (seg.type === 'line') { pts.push(seg.p1); segOf.push(i); return; }
    const n = clamp(Math.ceil(segLength(seg) / stepMm), 6, 96);
    for (let k = 1; k <= n; k++) { pts.push(segPoint(seg, k / n)); segOf.push(i); }
  });
  return { pts, segOf };
}

export function polyArea(pts) {
  let a = 0;
  for (let i = 0, n = pts.length; i < n; i++) {
    const p = pts[i], q = pts[(i + 1) % n];
    a += p.x * q.y - q.x * p.y;
  }
  return a / 2;
}

export function bbox(points) {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const p of points) {
    if (p.x < minX) minX = p.x; if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x; if (p.y > maxY) maxY = p.y;
  }
  return { minX, minY, maxX, maxY };
}

export function distToSegment(p, a, b) {
  const ab = sub(b, a), ap = sub(p, a);
  const L2 = ab.x * ab.x + ab.y * ab.y;
  const t = L2 ? clamp((ap.x * ab.x + ap.y * ab.y) / L2, 0, 1) : 0;
  return { d: dist(p, add(a, mul(ab, t))), t };
}

// Nearest parameter t on a segment to point p (coarse search + refine).
export function nearestT(seg, p) {
  if (seg.type === 'line') return distToSegment(p, seg.p0, seg.p1);
  let best = { d: Infinity, t: 0 };
  for (let i = 0; i <= 40; i++) {
    const t = i / 40, d = dist(p, segPoint(seg, t));
    if (d < best.d) best = { d, t };
  }
  let step = 1 / 40;
  for (let k = 0; k < 12; k++) {
    step /= 2;
    for (const t of [best.t - step, best.t + step]) {
      if (t < 0 || t > 1) continue;
      const d = dist(p, segPoint(seg, t));
      if (d < best.d) best = { d, t };
    }
  }
  return best;
}

// Ray (origin o, unit dir d) against segment a-b. Returns distance or Infinity.
export function raySeg(o, d, a, b) {
  const ex = b.x - a.x, ey = b.y - a.y;
  const den = d.x * ey - d.y * ex;
  if (Math.abs(den) < 1e-12) return Infinity;
  const wx = a.x - o.x, wy = a.y - o.y;
  const t = (wx * ey - wy * ex) / den;
  const u = (wx * d.y - wy * d.x) / den;
  if (t > 1e-6 && u >= -1e-9 && u <= 1 + 1e-9) return t;
  return Infinity;
}
