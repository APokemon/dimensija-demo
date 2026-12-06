// "Sakārtots" sketch reading: turns a hand-drawn line into clean geometry the way a person would
// read it (PROJEKTS.md, sketch interpretation):
//   1. corners: places where the line turns sharply, also when the hand rounded them a little;
//   2. each piece between corners is a straight line or a curve (an S-curve becomes two curves);
//   3. straight lines snap to 90°, then 45°, then 15° steps;
//   4. neighbouring straight lines meet in a sharp corner;
//   5. points that are almost level or almost upright are lined up, nearly equal steps are made equal,
//      and everything is rounded to whole millimetres.
// Input: points in mm (x from the wall, y down from the ceiling), from the wall end to the ceiling end.
// Output: a face { start, segs } for the free (expert) mode.

const TAU = Math.PI * 2;
const hyp = (a, b) => Math.hypot(b.x - a.x, b.y - a.y);
const normA = (a) => { while (a > Math.PI) a -= TAU; while (a <= -Math.PI) a += TAU; return a; };

function resample(pts, step) {
  const out = [pts[0]];
  let carry = 0;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i], L = hyp(a, b);
    if (L < 1e-9) continue;
    let d = step - carry;
    while (d <= L) { out.push({ x: a.x + ((b.x - a.x) * d) / L, y: a.y + ((b.y - a.y) * d) / L }); d += step; }
    carry = L - (d - step);
  }
  const last = pts[pts.length - 1];
  if (hyp(out[out.length - 1], last) > step * 0.3) out.push(last); else out[out.length - 1] = last;
  return out;
}

function smooth(pts, w) {
  return pts.map((p, i) => {
    if (i === 0 || i === pts.length - 1) return p;
    let x = 0, y = 0, c = 0;
    for (let j = Math.max(0, i - w); j <= Math.min(pts.length - 1, i + w); j++) { x += pts[j].x; y += pts[j].y; c++; }
    return { x: x / c, y: y / c };
  });
}

// ---------- 1. corners ----------
// Turning angle at every point, measured over `span` points on each side; corners are local maxima
// above `minTurn` that happen within a short distance (a gentle curve turns slowly).
function findCorners(P, span, minTurn) {
  const n = P.length, turn = new Array(n).fill(0), wide = new Array(n).fill(0);
  const tw = (i, k) => {
    const i0 = Math.max(0, i - k), i1 = Math.min(n - 1, i + k);
    const a = Math.atan2(P[i].y - P[i0].y, P[i].x - P[i0].x);
    const b = Math.atan2(P[i1].y - P[i].y, P[i1].x - P[i].x);
    return normA(b - a);
  };
  for (let i = span; i < n - span; i++) { turn[i] = tw(i, span); wide[i] = tw(i, span * 3); }
  const idx = [];
  for (let i = span; i < n - span; i++) {
    const t = Math.abs(turn[i]);
    if (t < minTurn) continue;
    // a corner turns within a short stretch; a curve keeps turning over a longer one
    if (t < 0.7 * Math.abs(wide[i])) continue;
    let isMax = true;
    for (let j = Math.max(0, i - span); j <= Math.min(n - 1, i + span); j++) if (Math.abs(turn[j]) > t || (Math.abs(turn[j]) === t && j < i)) { isMax = false; break; }
    if (isMax) idx.push(i);
  }
  return idx;
}

// ---------- 2. line or curve ----------
function lineFit(pts) {
  let cx = 0, cy = 0;
  for (const p of pts) { cx += p.x; cy += p.y; }
  cx /= pts.length; cy /= pts.length;
  let sxx = 0, syy = 0, sxy = 0;
  for (const p of pts) { const dx = p.x - cx, dy = p.y - cy; sxx += dx * dx; syy += dy * dy; sxy += dx * dy; }
  let ang = 0.5 * Math.atan2(2 * sxy, sxx - syy);
  // point the direction the way the stroke goes
  const a = pts[0], b = pts[pts.length - 1];
  if (Math.cos(ang) * (b.x - a.x) + Math.sin(ang) * (b.y - a.y) < 0) ang += Math.PI;
  const d = { x: Math.cos(ang), y: Math.sin(ang) };
  let dev = 0;
  for (const p of pts) dev = Math.max(dev, Math.abs((p.x - cx) * d.y - (p.y - cy) * d.x));
  return { c: { x: cx, y: cy }, ang: normA(ang), dev };
}

function circleFit(pts) {
  // algebraic (Kåsa) fit
  let sx = 0, sy = 0, sxx = 0, syy = 0, sxy = 0, sxz = 0, syz = 0, sz = 0;
  const n = pts.length;
  for (const p of pts) {
    const z = p.x * p.x + p.y * p.y;
    sx += p.x; sy += p.y; sxx += p.x * p.x; syy += p.y * p.y; sxy += p.x * p.y; sxz += p.x * z; syz += p.y * z; sz += z;
  }
  const M = [[sxx, sxy, sx], [sxy, syy, sy], [sx, sy, n]], v = [-sxz, -syz, -sz];
  const det3 = (m) => m[0][0] * (m[1][1] * m[2][2] - m[1][2] * m[2][1]) - m[0][1] * (m[1][0] * m[2][2] - m[1][2] * m[2][0]) + m[0][2] * (m[1][0] * m[2][1] - m[1][1] * m[2][0]);
  const D = det3(M);
  if (Math.abs(D) < 1e-9) return null;
  const col = (k) => M.map((r, i) => r.map((x, j) => (j === k ? v[i] : x)));
  const A = det3(col(0)) / D, B = det3(col(1)) / D, C = det3(col(2)) / D;
  const cx = -A / 2, cy = -B / 2, r2 = cx * cx + cy * cy - C;
  if (r2 <= 0) return null;
  const r = Math.sqrt(r2);
  let dev = 0;
  for (const p of pts) dev = Math.max(dev, Math.abs(Math.hypot(p.x - cx, p.y - cy) - r));
  return { cx, cy, r, dev };
}

// Pieces between corners → primitives. A piece that is neither a line nor one arc is split where
// it bends the other way (or at its middle) and tried again.
function classify(pts, out, size, depth = 0) {
  const L = pts.reduce((s, p, i) => (i ? s + hyp(pts[i - 1], p) : 0), 0);
  const lf = lineFit(pts);
  // shaky hands: a line may wander a little, more on long lines and big drawings
  const lineTol = Math.max(1.2, 0.06 * L, 0.012 * size);
  const cf = pts.length >= 5 ? circleFit(pts) : null;
  const sweep = cf ? L / cf.r : 0;
  // clearly round (a small bead): a circle fits far better than a line and it turns a lot
  const round = cf && cf.r >= 2 && sweep >= Math.PI / 4 && cf.dev <= Math.max(1, 0.05 * L) && cf.dev <= 0.35 * lf.dev;
  if (round) { out.push({ type: 'arc', pts, fit: cf }); return; }
  if (lf.dev <= lineTol || pts.length < 5) { out.push({ type: 'line', pts, fit: lf }); return; }
  // a curve must really turn and fit clearly better than a straight line
  // (a wobbly straight line looks like a shallow curve; real curves on cornices turn 50° or more)
  const arcOk = cf && cf.r >= 2 && sweep >= (50 * Math.PI) / 180 && cf.dev <= Math.max(1, 0.05 * L) && cf.dev < lf.dev * 0.6;
  if (arcOk) { out.push({ type: 'arc', pts, fit: cf }); return; }
  if (depth >= 4 || pts.length < 10) { out.push(cf && sweep >= (50 * Math.PI) / 180 && cf.dev < lf.dev * 0.6 ? { type: 'arc', pts, fit: cf } : { type: 'line', pts, fit: lf }); return; }
  // split at the inflection if there is one, else in the middle
  let k = Math.floor(pts.length / 2);
  const sideOf = (i) => { const a = pts[0], b = pts[pts.length - 1]; return (b.x - a.x) * (pts[i].y - a.y) - (b.y - a.y) * (pts[i].x - a.x); };
  for (let i = 3; i < pts.length - 3; i++) if (Math.sign(sideOf(i)) !== Math.sign(sideOf(i - 1)) && Math.abs(i - pts.length / 2) < Math.abs(k - pts.length / 2) + pts.length * 0.3) { k = i; break; }
  classify(pts.slice(0, k + 1), out, size, depth + 1);
  classify(pts.slice(k), out, size, depth + 1);
}

// ---------- 3. angle snapping ----------
function snapAngle(a) {
  const deg = (a * 180) / Math.PI;
  for (const [step, tol] of [[90, 15], [45, 9], [15, 4.5]]) {
    const s = Math.round(deg / step) * step;
    if (Math.abs(deg - s) <= tol) return (s * Math.PI) / 180;
  }
  return (Math.round(deg) * Math.PI) / 180;
}

function intersect(p, a, q, b) {
  const d1 = { x: Math.cos(a), y: Math.sin(a) }, d2 = { x: Math.cos(b), y: Math.sin(b) };
  const den = d1.x * d2.y - d1.y * d2.x;
  if (Math.abs(den) < 1e-6) return null;
  const t = ((q.x - p.x) * d2.y - (q.y - p.y) * d2.x) / den;
  return { x: p.x + d1.x * t, y: p.y + d1.y * t };
}
const project = (p, c, a) => { const d = { x: Math.cos(a), y: Math.sin(a) }; const t = (p.x - c.x) * d.x + (p.y - c.y) * d.y; return { x: c.x + d.x * t, y: c.y + d.y * t }; };

// ---------- 5. tidy coordinates ----------
function cluster(vals, tol) {
  const idx = vals.map((v, i) => i).sort((i, j) => vals[i] - vals[j]);
  const out = vals.slice();
  let g = [idx[0]];
  const flush = () => { const m = Math.round(g.reduce((s, i) => s + vals[i], 0) / g.length); for (const i of g) out[i] = m; };
  for (let k = 1; k < idx.length; k++) {
    if (vals[idx[k]] - vals[g[g.length - 1]] <= tol) g.push(idx[k]);
    else { flush(); g = [idx[k]]; }
  }
  flush();
  return out;
}

// arc from S to E bulging by `sag` (signed, mm, positive = left of S→E) as cubic Béziers (≤ 90° each)
function arcCubics(S, E, sag) {
  const c = hyp(S, E);
  if (c < 1e-6 || Math.abs(sag) < 0.05) return [{ type: 'line', to: E }];
  const h = Math.abs(sag), r = (c * c / 4 + h * h) / (2 * h);
  const mid = { x: (S.x + E.x) / 2, y: (S.y + E.y) / 2 };
  const nl = { x: -(E.y - S.y) / c, y: (E.x - S.x) / c }; // left normal
  const side = Math.sign(sag);
  // centre lies opposite the bulge, at distance r - h from the chord midpoint
  const C = { x: mid.x - nl.x * side * (r - h), y: mid.y - nl.y * side * (r - h) };
  let a0 = Math.atan2(S.y - C.y, S.x - C.x), a1 = Math.atan2(E.y - C.y, E.x - C.x);
  // sweep through the bulge point
  const B = { x: mid.x + nl.x * side * h, y: mid.y + nl.y * side * h };
  const aB = Math.atan2(B.y - C.y, B.x - C.x);
  let sw = normA(a1 - a0);
  const onArc = (s) => { const d = normA(aB - a0); return s > 0 ? d > 0 && d < s : d < 0 && d > s; };
  if (!onArc(sw)) sw = sw > 0 ? sw - TAU : sw + TAU;
  const n = Math.max(1, Math.ceil(Math.abs(sw) / (Math.PI / 2) - 1e-6));
  const segs = [];
  for (let k = 0; k < n; k++) {
    const t0 = a0 + (sw * k) / n, t1 = a0 + (sw * (k + 1)) / n, dt = t1 - t0;
    const kk = (4 / 3) * Math.tan(dt / 4) * r;
    const p0 = { x: C.x + r * Math.cos(t0), y: C.y + r * Math.sin(t0) };
    const p1 = k === n - 1 ? E : { x: C.x + r * Math.cos(t1), y: C.y + r * Math.sin(t1) };
    segs.push({
      type: 'cubic',
      c1: { x: p0.x - kk * Math.sin(t0), y: p0.y + kk * Math.cos(t0) },
      c2: { x: p1.x + kk * Math.sin(t1), y: p1.y - kk * Math.cos(t1) },
      to: p1,
    });
  }
  return segs;
}

export function sketchToTidy(raw) {
  if (!raw || raw.length < 3) return null;
  let P = smooth(resample(raw, 0.5), 2);
  P[0] = { x: 0, y: P[0].y };
  P[P.length - 1] = { x: P[P.length - 1].x, y: 0 };
  const H0 = P[0].y, D0 = P[P.length - 1].x;
  const size = Math.max(20, Math.hypot(H0, D0));
  const span = Math.max(4, Math.round(Math.min(6, size * 0.03) / 0.5)); // ~3-6 mm each side

  // 1-2: corners, then pieces
  const cuts = [0, ...findCorners(P, span, (28 * Math.PI) / 180), P.length - 1];
  const prims = [];
  for (let k = 0; k + 1 < cuts.length; k++) {
    let a = cuts[k], b = cuts[k + 1];
    // trim the hand-rounded bit around each corner off both pieces
    const trim = Math.max(1, Math.round(span * 0.7));
    const a2 = k ? Math.min(a + trim, b - 2) : a, b2 = k + 2 < cuts.length ? Math.max(b - trim, a2 + 2) : b;
    const pts = P.slice(a2, b2 + 1);
    if (pts.length < 2) continue;
    const list = [];
    classify(pts, list, size);
    list.forEach((p, i) => { p.corner = i === 0 && k > 0; prims.push(p); });
  }
  if (!prims.length) return null;

  // specks join their neighbour; neighbouring curves on one circle become one curve
  const plen = (p) => p.pts.reduce((s, q, i) => (i ? s + hyp(p.pts[i - 1], q) : 0), 0);
  for (let i = 0; i < prims.length; i++) {
    if (prims.length > 1 && plen(prims[i]) < 1.5) {
      const into = i > 0 ? prims[i - 1] : prims[i + 1];
      into.pts = i > 0 ? [...into.pts, ...prims[i].pts] : [...prims[i].pts, ...into.pts];
      prims.splice(i, 1); i--;
    }
  }
  for (let i = 0; i + 1 < prims.length; i++) {
    const p = prims[i], q = prims[i + 1];
    if (p.type !== 'arc' || q.type !== 'arc') continue;
    const pts = [...p.pts, ...q.pts], cf = circleFit(pts), L = plen({ pts });
    if (cf && cf.dev <= Math.max(1, 0.05 * L)) { prims.splice(i, 2, { type: 'arc', pts, fit: cf, corner: p.corner }); i--; }
  }

  // 3: snap line angles; merge neighbouring lines that end up parallel
  for (const p of prims) if (p.type === 'line') p.ang = snapAngle(p.fit.ang);
  const merged = [];
  for (const p of prims) {
    const q = merged[merged.length - 1];
    if (q && q.type === 'line' && p.type === 'line' && Math.abs(normA(q.ang - p.ang)) < 1e-6) {
      const pts = [...q.pts, ...p.pts];
      q.pts = pts; q.fit = lineFit(pts);
    } else merged.push(p);
  }
  // a line's position: through the middle of its points, along the snapped direction
  for (const p of merged) if (p.type === 'line') p.c = p.fit.c;

  // 4: vertices
  const V = [];
  const first = merged[0], last = merged[merged.length - 1];
  V.push(first.type === 'line' ? project(P[0], first.c, first.ang) : first.pts[0]);
  for (let i = 0; i + 1 < merged.length; i++) {
    const p = merged[i], q = merged[i + 1];
    let v = null;
    if (p.type === 'line' && q.type === 'line') v = intersect(p.c, p.ang, q.c, q.ang);
    if (!v) {
      const j = p.pts[p.pts.length - 1], j2 = q.pts[0];
      const m = { x: (j.x + j2.x) / 2, y: (j.y + j2.y) / 2 };
      v = p.type === 'line' ? project(m, p.c, p.ang) : q.type === 'line' ? project(m, q.c, q.ang) : m;
    }
    V.push(v);
  }
  V.push(last.type === 'line' ? project(P[P.length - 1], last.c, last.ang) : last.pts[last.pts.length - 1]);
  V[0] = { x: 0, y: V[0].y };
  V[V.length - 1] = { x: V[V.length - 1].x, y: 0 };

  // 5: line up nearly equal coordinates, whole millimetres
  const tol = Math.max(1.5, size * 0.02);
  const xs = cluster(V.map((v) => v.x), tol), ys = cluster(V.map((v) => v.y), tol);
  let W = V.map((v, i) => ({ x: i === 0 ? 0 : xs[i], y: i === V.length - 1 ? 0 : ys[i] }));
  W[0].x = 0;
  // straight pieces keep their snapped direction: an upright or level line has equal x or y at both ends
  merged.forEach((p, i) => {
    if (p.type !== 'line') return;
    const deg = Math.round((p.ang * 180) / Math.PI);
    if (deg % 180 === 0) W[i + 1].y = W[i].y;          // level
    else if ((deg + 90) % 180 === 0) W[i + 1].x = W[i].x; // upright
  });
  // nearly equal steps made equal: same-direction lines whose lengths differ by under 12%
  const segLen = (i) => hyp(W[i], W[i + 1]);
  const groups = new Map();
  merged.forEach((p, i) => { if (p.type === 'line') { const k = Math.round((p.ang * 180) / Math.PI); (groups.get(k) || groups.set(k, []).get(k)).push(i); } });
  for (const idxs of groups.values()) {
    if (idxs.length < 2) continue;
    const ls = idxs.map(segLen), m = ls.reduce((a, b) => a + b, 0) / ls.length;
    if (ls.every((l) => Math.abs(l - m) <= Math.max(1.5, m * 0.12))) {
      const target = Math.round(m);
      // rebuild those segments with the common length, shifting everything after them
      for (const i of idxs) {
        const a = W[i], b = W[i + 1], L = hyp(a, b);
        if (L < 1e-6) continue;
        const dx = ((b.x - a.x) / L) * target - (b.x - a.x), dy = ((b.y - a.y) / L) * target - (b.y - a.y);
        for (let j = i + 1; j < W.length; j++) { W[j] = { x: W[j].x + dx, y: W[j].y + dy }; }
      }
    }
  }
  // the end must touch the ceiling: absorb the difference in the last piece that goes up
  const err = W[W.length - 1].y;
  if (Math.abs(err) > 1e-6) {
    let k = merged.length - 1;
    while (k > 0 && Math.abs(W[k + 1].y - W[k].y) < 1e-6) k--;
    for (let j = k + 1; j < W.length; j++) W[j] = { x: W[j].x, y: W[j].y - err };
  }
  W = W.map((v) => ({ x: Math.round(v.x * 2) / 2, y: Math.round(v.y * 2) / 2 }));
  W[0].x = 0; W[W.length - 1].y = 0;
  if (W[0].y < 5) return null;

  // build the face; curves keep the bulge they were drawn with (scaled to the new chord)
  const segs = [];
  merged.forEach((p, i) => {
    const S = W[i], E = W[i + 1];
    if (hyp(S, E) < 0.3) return;
    if (p.type === 'line') { segs.push({ type: 'line', to: E }); return; }
    const a = p.pts[0], b = p.pts[p.pts.length - 1], m = p.pts[Math.floor(p.pts.length / 2)];
    const c0 = hyp(a, b) || 1;
    // signed bulge: positive towards the normal (-dy, dx) of a→b, the same convention as arcCubics
    const sag0 = ((b.x - a.x) * (m.y - a.y) - (b.y - a.y) * (m.x - a.x)) / c0;
    const sag = sag0 * (hyp(S, E) / c0);
    segs.push(...arcCubics(S, E, sag));
  });
  if (!segs.length) return null;
  return { start: { x: 0, y: W[0].y }, segs };
}
