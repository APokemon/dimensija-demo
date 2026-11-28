// Operations on a free-mode face {start, segs:[{type:'line'|'cubic', to, c1?, c2?}]}.

import { KAPPA, splitCubic, lerp, bbox, faceToAbs, samplePath, add, sub, mul, len, dist } from './geometry.js';

const cp = (p) => ({ x: p.x, y: p.y });

export const nodeCount = (face) => face.segs.length + 1;
export const nodePos = (face, i) => (i === 0 ? face.start : face.segs[i - 1].to);

export function constrainNode(face, i, p) {
  const last = nodeCount(face) - 1;
  if (i === 0) return { x: 0, y: Math.max(1, p.y) };
  if (i === last) return { x: Math.max(1, p.x), y: 0 };
  return { x: Math.max(0, p.x), y: Math.max(0, p.y) };
}

// Move node i to p, carrying its neighbouring curve handles along.
export function setNode(face, i, p) {
  p = constrainNode(face, i, p);
  const old = nodePos(face, i);
  const dx = p.x - old.x, dy = p.y - old.y;
  if (i === 0) face.start = p; else face.segs[i - 1].to = p;
  const inc = face.segs[i - 1], out = face.segs[i];
  if (inc && inc.type === 'cubic') inc.c2 = { x: inc.c2.x + dx, y: inc.c2.y + dy };
  if (out && out.type === 'cubic') out.c1 = { x: out.c1.x + dx, y: out.c1.y + dy };
  refreshArcsAt(face, i);
  for (const k of [i - 1, i, i + 1]) { const ty = nodeType(face, k); if (ty !== 'corner') alignNode(face, k, ty === 'sym'); }
}

export function splitSeg(face, si, t = 0.5) {
  const s = face.segs[si];
  const p0 = nodePos(face, si);
  if (s.type === 'line') {
    const m = lerp(p0, s.to, t);
    face.segs.splice(si, 1, { type: 'line', to: m }, { type: 'line', to: cp(s.to) });
  } else {
    const [a, b] = splitCubic(p0, s.c1, s.c2, s.to, t);
    face.segs.splice(si, 1, { type: 'cubic', c1: a[1], c2: a[2], to: a[3] }, { type: 'cubic', c1: b[1], c2: b[2], to: cp(b[3]) });
  }
  return si + 1; // index of the new node
}

export function deleteNode(face, i) {
  const last = nodeCount(face) - 1;
  if (i <= 0 || i >= last) return false;
  const a = face.segs[i - 1], b = face.segs[i];
  let merged;
  if (a.type === 'cubic' || b.type === 'cubic') {
    const p0 = nodePos(face, i - 1);
    merged = {
      type: 'cubic',
      c1: a.type === 'cubic' ? a.c1 : lerp(p0, a.to, 0.5),
      c2: b.type === 'cubic' ? b.c2 : lerp(a.to, b.to, 0.5),
      to: b.to,
    };
  } else merged = { type: 'line', to: b.to };
  face.segs.splice(i - 1, 2, merged);
  return true;
}

export function setSegType(face, si, type) {
  const s = face.segs[si];
  if (s.type === type) return;
  if (type === 'line') { face.segs[si] = { type: 'line', to: s.to }; return; }
  const p0 = nodePos(face, si);
  // A gentle concave curve to start with.
  const a = lerp(p0, s.to, 1 / 3), b = lerp(p0, s.to, 2 / 3);
  const nx = -(s.to.y - p0.y) * 0.15, ny = (s.to.x - p0.x) * 0.15;
  face.segs[si] = { type: 'cubic', c1: { x: a.x - nx, y: a.y - ny }, c2: { x: b.x - nx, y: b.y - ny }, to: s.to };
}

// Quarter-round arc between the segment's end points.
export function setSegArc(face, si, kind) {
  const s = face.segs[si];
  const a = nodePos(face, si), b = s.to;
  const w = b.x - a.x, h = b.y - a.y;
  let c1, c2;
  if (kind === 'cove') { c1 = { x: a.x, y: a.y + KAPPA * h }; c2 = { x: b.x - KAPPA * w, y: b.y }; }
  else { c1 = { x: a.x + KAPPA * w, y: a.y }; c2 = { x: b.x, y: b.y - KAPPA * h }; }
  face.segs[si] = { type: 'cubic', c1, c2, to: b };
}

export function setHandle(face, si, which, p) {
  const s = face.segs[si];
  if (s.type !== 'cubic') return;
  if (s.arc) dropArc(face, si); // hand-shaped now
  s[which] = { x: p.x, y: p.y };
  // a smooth point keeps the curve flowing through it
  const i = which === 'c2' ? si + 1 : si;
  const ty = nodeType(face, i);
  if (ty === 'corner') return;
  const C = nodePos(face, i);
  const other = which === 'c2' ? face.segs[i] : face.segs[i - 1];
  if (!other) return;
  const away = unit(sub(C, p));
  if (other.type === 'cubic') {
    const key = which === 'c2' ? 'c1' : 'c2';
    const L = ty === 'sym' ? len(sub(p, C)) : len(sub(other[key], C));
    other[key] = add(C, mul(away, L));
  } else {
    // next to a straight line the handle can only point along it
    const lineDir = which === 'c2' ? unit(sub(other.to, C)) : unit(sub(nodePos(face, i - 1), C));
    s[which] = sub(C, mul(lineDir, len(sub(p, C))));
  }
}

// Scale the whole face so that its bounding height (axis 'h') or depth (axis 'w') becomes target.
export function scaleFace(face, axis, target) {
  if (face.stretch && face.stretch.on) { stretchFace(face, axis, target); return; }
  const { pts } = samplePath(faceToAbs(face));
  const bb = bbox(pts);
  const cur = axis === 'h' ? bb.maxY : bb.maxX;
  if (cur <= 0) return;
  const f = target / cur;
  const sc = (p) => (axis === 'h' ? { x: p.x, y: p.y * f } : { x: p.x * f, y: p.y });
  face.start = sc(face.start);
  for (const s of face.segs) {
    s.to = sc(s.to);
    if (s.type === 'cubic') { s.c1 = sc(s.c1); s.c2 = sc(s.c2); }
  }
}

export function faceFromBlocks(face) {
  // Deep copy without element tags; drop zero-length pieces.
  const out = { start: cp(face.start), segs: [] };
  let cur = face.start;
  for (const s of face.segs) {
    if (Math.hypot(s.to.x - cur.x, s.to.y - cur.y) < 0.01) continue;
    const n = { type: s.type, to: cp(s.to) };
    if (s.type === 'cubic') { n.c1 = cp(s.c1); n.c2 = cp(s.c2); }
    out.segs.push(n);
    cur = s.to;
  }
  return out;
}

export const snapPt = (p, on) => (on ? { x: Math.round(p.x), y: Math.round(p.y) } : { x: Math.round(p.x * 10) / 10, y: Math.round(p.y * 10) / 10 });

// ===================== expert tools =====================

const unit = (v) => { const l = Math.hypot(v.x, v.y) || 1; return { x: v.x / l, y: v.y / l }; };
const clampN = (v, a, b) => Math.min(b, Math.max(a, v));

// ---------- straight lines: length and angle (0° = to the right, 90° = straight up) ----------
export function lineInfo(face, si) {
  const p0 = nodePos(face, si), p1 = face.segs[si].to;
  const dx = p1.x - p0.x, dy = p1.y - p0.y;
  return { len: Math.hypot(dx, dy), ang: (Math.atan2(-dy, dx) * 180) / Math.PI };
}
export function setLineLenAng(face, si, length, angDeg) {
  const a = (angDeg * Math.PI) / 180;
  if (si + 1 === nodeCount(face) - 1) {
    // the end sits on the ceiling and stays there: move the start instead
    const p1 = face.segs[si].to;
    setNode(face, si, { x: p1.x - length * Math.cos(a), y: p1.y + length * Math.sin(a) });
    return;
  }
  const p0 = nodePos(face, si);
  setNode(face, si + 1, { x: p0.x + length * Math.cos(a), y: p0.y - length * Math.sin(a) });
}

// ---------- corners: round (fillet) or cut off (chamfer) ----------
export function cornerInfo(face, i) {
  const last = nodeCount(face) - 1;
  if (i <= 0 || i >= last) return null;
  const a = face.segs[i - 1], b = face.segs[i];
  if (a.type !== 'line' || b.type !== 'line') return { lines: false };
  const C = nodePos(face, i), A = nodePos(face, i - 1), B = b.to;
  const u = unit(sub(A, C)), v = unit(sub(B, C));
  const th = Math.acos(clampN(u.x * v.x + u.y * v.y, -1, 1));
  const ok = th > 0.05 && th < Math.PI - 0.02;
  const la = dist(A, C), lb = dist(B, C);
  return { lines: true, ok, A, B, C, u, v, th, la, lb, maxR: ok ? Math.min(la, lb) * Math.tan(th / 2) * 0.999 : 0, maxD: Math.min(la, lb) * 0.999 };
}

export function filletNode(face, i, R) {
  const k = cornerInfo(face, i);
  if (!k || !k.ok) return false;
  R = Math.min(R, k.maxR);
  if (R < 0.05) return false;
  const t = R / Math.tan(k.th / 2);
  const P1 = add(k.C, mul(k.u, t)), P2 = add(k.C, mul(k.v, t));
  const h = (4 / 3) * Math.tan((Math.PI - k.th) / 4) * R;
  const out = face.segs[i];
  face.segs.splice(i - 1, 2,
    { type: 'line', to: P1 },
    { type: 'cubic', c1: add(P1, mul(k.u, -h)), c2: add(P2, mul(k.v, -h)), to: P2, arc: { r: R, fillet: true } },
    { type: 'line', to: cp(out.to), ...(out.nt ? { nt: out.nt } : {}) });
  return true;
}

export function chamferNode(face, i, d) {
  const k = cornerInfo(face, i);
  if (!k || !k.ok) return false;
  d = Math.min(d, k.maxD);
  if (d < 0.05) return false;
  const out = face.segs[i];
  face.segs.splice(i - 1, 2,
    { type: 'line', to: add(k.C, mul(k.u, d)) },
    { type: 'line', to: add(k.C, mul(k.v, d)) },
    { type: 'line', to: cp(out.to), ...(out.nt ? { nt: out.nt } : {}) });
  return true;
}

// ---------- circular arcs with a radius ----------
function arcPieces(P0, P1, R, side, parts) {
  const c = dist(P0, P1);
  R = Math.max(R, c / 2 + 1e-6);
  const M = lerp(P0, P1, 0.5), d = unit(sub(P1, P0)), n = { x: -d.y, y: d.x };
  const hh = Math.sqrt(Math.max(0, R * R - (c * c) / 4));
  const O = add(M, mul(n, -side * hh)); // the arc bulges towards side * n
  const a0 = Math.atan2(P0.y - O.y, P0.x - O.x);
  let da = Math.atan2(P1.y - O.y, P1.x - O.x) - a0;
  while (da > Math.PI) da -= 2 * Math.PI;
  while (da < -Math.PI) da += 2 * Math.PI;
  const np = parts || (Math.abs(da) > Math.PI / 2 + 1e-6 ? 2 : 1);
  const out = [];
  for (let k = 0; k < np; k++) {
    const s0 = a0 + (da * k) / np, s1 = a0 + (da * (k + 1)) / np, h = (4 / 3) * Math.tan((s1 - s0) / 4) * R;
    const q0 = { x: O.x + R * Math.cos(s0), y: O.y + R * Math.sin(s0) }, q1 = { x: O.x + R * Math.cos(s1), y: O.y + R * Math.sin(s1) };
    out.push({
      type: 'cubic',
      c1: { x: q0.x - h * Math.sin(s0), y: q0.y + h * Math.cos(s0) },
      c2: { x: q1.x + h * Math.sin(s1), y: q1.y - h * Math.cos(s1) },
      to: k === np - 1 ? cp(P1) : q1,
      arc: { r: R, side, parts: np, part: k },
    });
  }
  return out;
}

// Turn segment si into a circular arc of radius R (side 1 or -1 picks the bulge direction).
export function arcSeg(face, si, R, side = 1) {
  const s = face.segs[si];
  const P0 = nodePos(face, si);
  if (dist(P0, s.to) < 0.1) return false;
  const pieces = arcPieces(P0, s.to, R, side);
  if (s.nt) pieces[pieces.length - 1].nt = s.nt;
  face.segs.splice(si, 1, ...pieces);
  return true;
}

// The arc that segment si belongs to (one or two pieces): first index, count, radius, side.
export function arcInfo(face, si) {
  const s = face.segs[si];
  if (!s || !s.arc) return null;
  if (s.arc.fillet) return { first: si, parts: 1, r: s.arc.r, side: 1, fillet: true };
  const first = si - (s.arc.part || 0);
  return { first, parts: s.arc.parts || 1, r: s.arc.r, side: s.arc.side || 1 };
}

export function setArcRadius(face, si, R, side) {
  const a = arcInfo(face, si);
  if (!a) return false;
  if (a.fillet) {
    // a rounded corner: rebuild the corner, then round it again
    const before = face.segs[si - 1], after = face.segs[si + 1];
    if (!before || !after || before.type !== 'line' || after.type !== 'line') { delete face.segs[si].arc; return false; }
    const A = nodePos(face, si - 1), P1 = nodePos(face, si), P2 = face.segs[si].to, B = after.to;
    const r = sub(P1, A), q = sub(B, P2), den = r.x * q.y - r.y * q.x;
    if (Math.abs(den) < 1e-9) return false;
    const t = ((P2.x - A.x) * q.y - (P2.y - A.y) * q.x) / den;
    const C = add(A, mul(r, t));
    face.segs.splice(si - 1, 3, { type: 'line', to: C }, { type: 'line', to: cp(B), ...(after.nt ? { nt: after.nt } : {}) });
    return filletNode(face, si, R);
  }
  const P0 = nodePos(face, a.first), lastSeg = face.segs[a.first + a.parts - 1];
  const pieces = arcPieces(P0, lastSeg.to, R, side ?? a.side, a.parts);
  if (lastSeg.nt) pieces[pieces.length - 1].nt = lastSeg.nt;
  face.segs.splice(a.first, a.parts, ...pieces);
  return true;
}

function dropArc(face, si) {
  const a = arcInfo(face, si);
  if (!a) return;
  for (let k = a.first; k < a.first + a.parts; k++) delete face.segs[k].arc;
}

// After node i moved: arcs that end there keep their radius; an arc whose middle point
// moved is no longer a circle.
function refreshArcsAt(face, i) {
  for (const si of [i - 1, i]) {
    const s = face.segs[si];
    if (!s || !s.arc) continue;
    const a = arcInfo(face, si);
    if (a.fillet) { delete s.arc; continue; }
    const isEnd = i === a.first || i === a.first + a.parts;
    if (!isEnd) { dropArc(face, si); continue; }
    const P0 = nodePos(face, a.first), lastSeg = face.segs[a.first + a.parts - 1];
    const pieces = arcPieces(P0, lastSeg.to, a.r, a.side, a.parts);
    pieces.forEach((pc, k) => { const t = face.segs[a.first + k]; t.c1 = pc.c1; t.c2 = pc.c2; if (k < a.parts - 1) t.to = pc.to; t.arc = pc.arc; });
  }
}

// Tightest radius of a curve segment (for the read-out).
export function minRadius(face, si) {
  const s = face.segs[si];
  if (!s || s.type !== 'cubic') return Infinity;
  const p0 = nodePos(face, si);
  let m = Infinity;
  for (let k = 0; k <= 48; k++) {
    const t = k / 48, u = 1 - t;
    const d1 = { x: 3 * (u * u * (s.c1.x - p0.x) + 2 * u * t * (s.c2.x - s.c1.x) + t * t * (s.to.x - s.c2.x)), y: 3 * (u * u * (s.c1.y - p0.y) + 2 * u * t * (s.c2.y - s.c1.y) + t * t * (s.to.y - s.c2.y)) };
    const d2 = { x: 6 * (u * (s.c2.x - 2 * s.c1.x + p0.x) + t * (s.to.x - 2 * s.c2.x + s.c1.x)), y: 6 * (u * (s.c2.y - 2 * s.c1.y + p0.y) + t * (s.to.y - 2 * s.c2.y + s.c1.y)) };
    const cr = Math.abs(d1.x * d2.y - d1.y * d2.x);
    if (cr > 1e-9) m = Math.min(m, Math.pow(d1.x * d1.x + d1.y * d1.y, 1.5) / cr);
  }
  return m;
}

// ---------- point types: sharp, smooth, symmetric ----------
export function nodeType(face, i) {
  const last = nodeCount(face) - 1;
  if (i <= 0 || i >= last) return 'corner';
  return face.segs[i - 1].nt || 'corner';
}

export function setNodeType(face, i, type) {
  const last = nodeCount(face) - 1;
  if (i <= 0 || i >= last) return;
  if (type === 'corner') delete face.segs[i - 1].nt;
  else { face.segs[i - 1].nt = type; alignNode(face, i, type === 'sym'); }
}

function alignNode(face, i, sym) {
  const last = nodeCount(face) - 1;
  if (i <= 0 || i >= last) return;
  const C = nodePos(face, i), inc = face.segs[i - 1], out = face.segs[i];
  if (inc.type === 'line' && out.type === 'line') return;
  const dIn = inc.type === 'cubic' ? sub(C, inc.c2) : sub(C, nodePos(face, i - 1));
  const dOut = out.type === 'cubic' ? sub(out.c1, C) : sub(out.to, C);
  let d;
  if (inc.type === 'line') d = unit(dIn);
  else if (out.type === 'line') d = unit(dOut);
  else d = unit(add(unit(dIn), unit(dOut)));
  let lin = inc.type === 'cubic' ? len(sub(C, inc.c2)) : 0, lout = out.type === 'cubic' ? len(sub(out.c1, C)) : 0;
  if (sym && inc.type === 'cubic' && out.type === 'cubic') lin = lout = (lin + lout) / 2;
  if (inc.type === 'cubic') { inc.c2 = sub(C, mul(d, lin)); if (inc.arc) dropArc(face, i - 1); }
  if (out.type === 'cubic') { out.c1 = add(C, mul(d, lout)); if (out.arc) dropArc(face, i); }
}

// ---------- several points ----------
export function moveNodes(face, idxs, dx, dy) {
  for (const i of idxs) { const p = nodePos(face, i); setNode(face, i, { x: p.x + dx, y: p.y + dy }); }
}
export function alignNodes(face, idxs, axis) {
  if (idxs.length < 2) return;
  const v = idxs.reduce((s, i) => s + nodePos(face, i)[axis], 0) / idxs.length;
  for (const i of idxs) { const p = { ...nodePos(face, i) }; p[axis] = v; setNode(face, i, p); }
}
export function deleteNodes(face, idxs) {
  [...idxs].sort((a, b) => b - a).forEach((i) => deleteNode(face, i));
}

// ---------- stretch lines: resizing moves only what lies beyond them ----------
export function faceSize(face) {
  const bb = bbox(samplePath(faceToAbs(face)).pts);
  return { H: bb.maxY, D: bb.maxX };
}
export function defaultStretch(face) {
  const { H, D } = faceSize(face);
  return { on: true, y: Math.round(H / 2), x: Math.round(D / 2) };
}
function allPoints(face) {
  const out = [face.start];
  for (const s of face.segs) { out.push(s.to); if (s.type === 'cubic') out.push(s.c1, s.c2); }
  return out;
}
export function stretchFace(face, axis, target) {
  const key = axis === 'h' ? 'y' : 'x';
  const { H, D } = faceSize(face);
  const cur = axis === 'h' ? H : D;
  const line = clampN(face.stretch[key] ?? cur / 2, 0.5, cur - 0.5);
  const beyond = allPoints(face).filter((p) => p[key] > line);
  if (!beyond.length) return;
  let delta = target - cur;
  const room = Math.min(...beyond.map((p) => p[key] - line));
  if (delta < -(room - 0.3)) delta = -(room - 0.3);
  for (const p of beyond) p[key] += delta;
}

// ---------- swap wall and ceiling (mirror across the corner's diagonal) ----------
export function swapWallCeiling(face) {
  const last = nodeCount(face) - 1;
  const sw = (p) => ({ x: p.y, y: p.x });
  const types = [];
  for (let i = 0; i <= last; i++) types[i] = nodeType(face, i);
  const segs = [];
  for (let k = face.segs.length - 1; k >= 0; k--) {
    const s = face.segs[k], to = sw(nodePos(face, k));
    const n = s.type === 'cubic' ? { type: 'cubic', c1: sw(s.c2), c2: sw(s.c1), to } : { type: 'line', to };
    if (s.arc) n.arc = s.arc.fillet ? { ...s.arc } : { ...s.arc, side: -(s.arc.side || 1), part: (s.arc.parts || 1) - 1 - (s.arc.part || 0) };
    segs.push(n);
  }
  face.start = sw(nodePos(face, last));
  face.segs = segs;
  for (let j = 1; j < last; j++) { const ty = types[last - j]; if (ty !== 'corner') face.segs[j - 1].nt = ty; }
  if (face.stretch) face.stretch = { ...face.stretch, x: face.stretch.y, y: face.stretch.x };
}
