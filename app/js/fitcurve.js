// Turns a polyline (for example an outline read from a CorelDRAW or cutting file) into
// a few clean pieces: straight lines where the points are in a line, and smooth Bézier
// curves elsewhere (Philip Schneider's curve-fitting method). Corners split the pieces.

const sub = (a, b) => ({ x: a.x - b.x, y: a.y - b.y });
const add = (a, b) => ({ x: a.x + b.x, y: a.y + b.y });
const mul = (a, s) => ({ x: a.x * s, y: a.y * s });
const dot = (a, b) => a.x * b.x + a.y * b.y;
const len = (a) => Math.hypot(a.x, a.y);
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const unit = (a) => { const l = len(a) || 1; return { x: a.x / l, y: a.y / l }; };

function bez(b, t) {
  const s = 1 - t;
  return {
    x: s * s * s * b[0].x + 3 * s * s * t * b[1].x + 3 * s * t * t * b[2].x + t * t * t * b[3].x,
    y: s * s * s * b[0].y + 3 * s * s * t * b[1].y + 3 * s * t * t * b[2].y + t * t * t * b[3].y,
  };
}
function bez1(b, t) { // first derivative
  const s = 1 - t;
  return {
    x: 3 * (s * s * (b[1].x - b[0].x) + 2 * s * t * (b[2].x - b[1].x) + t * t * (b[3].x - b[2].x)),
    y: 3 * (s * s * (b[1].y - b[0].y) + 2 * s * t * (b[2].y - b[1].y) + t * t * (b[3].y - b[2].y)),
  };
}
function bez2(b, t) { // second derivative
  return {
    x: 6 * ((1 - t) * (b[2].x - 2 * b[1].x + b[0].x) + t * (b[3].x - 2 * b[2].x + b[1].x)),
    y: 6 * ((1 - t) * (b[2].y - 2 * b[1].y + b[0].y) + t * (b[3].y - 2 * b[2].y + b[1].y)),
  };
}

function chordParams(pts) {
  const u = [0];
  for (let i = 1; i < pts.length; i++) u.push(u[i - 1] + dist(pts[i], pts[i - 1]));
  const L = u[u.length - 1] || 1;
  return u.map((v) => v / L);
}

function generate(pts, u, t1, t2) {
  const p0 = pts[0], p3 = pts[pts.length - 1];
  let c00 = 0, c01 = 0, c11 = 0, x0 = 0, x1 = 0;
  for (let i = 0; i < pts.length; i++) {
    const t = u[i], s = 1 - t;
    const b0 = s * s * s, b1 = 3 * s * s * t, b2 = 3 * s * t * t, b3 = t * t * t;
    const a0 = mul(t1, b1), a1 = mul(t2, b2);
    c00 += dot(a0, a0); c01 += dot(a0, a1); c11 += dot(a1, a1);
    const tmp = sub(pts[i], add(mul(p0, b0 + b1), mul(p3, b2 + b3)));
    x0 += dot(a0, tmp); x1 += dot(a1, tmp);
  }
  const det = c00 * c11 - c01 * c01;
  let al = det ? (x0 * c11 - x1 * c01) / det : 0;
  let ar = det ? (c00 * x1 - c01 * x0) / det : 0;
  const seg = dist(p0, p3);
  if (al < 1e-6 * seg || ar < 1e-6 * seg || al > seg * 2 || ar > seg * 2) al = ar = seg / 3;
  return [p0, add(p0, mul(t1, al)), add(p3, mul(t2, ar)), p3];
}

function maxError(pts, b, u) {
  let m = 0, at = Math.floor(pts.length / 2);
  for (let i = 1; i < pts.length - 1; i++) {
    const d = dist(bez(b, u[i]), pts[i]);
    if (d > m) { m = d; at = i; }
  }
  return [m, at];
}

function reparam(pts, u, b) {
  return u.map((t, i) => {
    const d = sub(bez(b, t), pts[i]), q1 = bez1(b, t), q2 = bez2(b, t);
    const den = dot(q1, q1) + dot(d, q2);
    const n = den ? t - dot(d, q1) / den : t;
    return Math.min(1, Math.max(0, n));
  });
}

function fit(pts, t1, t2, tol, out, depth) {
  if (pts.length === 2) {
    const d = dist(pts[0], pts[1]) / 3;
    out.push([pts[0], add(pts[0], mul(t1, d)), add(pts[1], mul(t2, d)), pts[1]]);
    return;
  }
  let u = chordParams(pts);
  let b = generate(pts, u, t1, t2);
  let [err, split] = maxError(pts, b, u);
  if (err < tol) { out.push(b); return; }
  if (err < tol * 6) {
    for (let k = 0; k < 20; k++) {
      u = reparam(pts, u, b);
      b = generate(pts, u, t1, t2);
      [err, split] = maxError(pts, b, u);
      if (err < tol) { out.push(b); return; }
    }
  }
  if (depth > 14 || pts.length < 4) { out.push(b); return; }
  split = Math.min(pts.length - 2, Math.max(1, split));
  const tc = unit(sub(pts[split - 1], pts[split + 1]));
  fit(pts.slice(0, split + 1), t1, tc, tol, out, depth + 1);
  fit(pts.slice(split), mul(tc, -1), t2, tol, out, depth + 1);
}

// Direction at the start of a run, looking a little way in (smooths out tiny wiggles).
function endTangent(pts, fromEnd) {
  const p = fromEnd ? pts[pts.length - 1] : pts[0];
  const seq = fromEnd ? pts.slice().reverse() : pts;
  let q = seq[1];
  for (let i = 1; i < seq.length; i++) { q = seq[i]; if (dist(p, q) > 1.2) break; }
  return unit(sub(q, p));
}

function turnDeg(a, b, c) {
  const u = unit(sub(b, a)), v = unit(sub(c, b));
  return (Math.acos(Math.max(-1, Math.min(1, dot(u, v)))) * 180) / Math.PI;
}

// Distance from p to segment ab.
function segDist(p, a, b) {
  const d = sub(b, a), L2 = dot(d, d);
  const t = L2 ? Math.max(0, Math.min(1, dot(sub(p, a), d) / L2)) : 0;
  return dist(p, add(a, mul(d, t)));
}

// pts: [{x,y}] from the first to the last point. Returns face segments
// [{type:'line', to} | {type:'cubic', c1, c2, to}] (the start point is pts[0]).
export function polylineToSegs(pts, { cornerDeg = 28, lineTol = 0.1, fitTol = 0.12 } = {}) {
  const P = [];
  for (const p of pts) if (!P.length || dist(p, P[P.length - 1]) > 0.02) P.push({ x: p.x, y: p.y });
  if (P.length < 2) return [];
  // split at corners
  const cuts = [0];
  for (let i = 1; i < P.length - 1; i++) if (turnDeg(P[i - 1], P[i], P[i + 1]) > cornerDeg) cuts.push(i);
  cuts.push(P.length - 1);
  const segs = [];
  for (let k = 0; k + 1 < cuts.length; k++) {
    const run = P.slice(cuts[k], cuts[k + 1] + 1);
    const a = run[0], b = run[run.length - 1];
    const straight = run.every((p) => segDist(p, a, b) <= lineTol);
    if (straight) { segs.push({ type: 'line', to: { ...b } }); continue; }
    // long straight stretches inside a run stay straight: split the run where it leaves a line
    const out = [];
    fit(run, endTangent(run, false), endTangent(run, true), fitTol, out, 0);
    for (const bz of out) {
      const flat = segDist(bz[1], bz[0], bz[3]) < lineTol * 0.5 && segDist(bz[2], bz[0], bz[3]) < lineTol * 0.5;
      segs.push(flat ? { type: 'line', to: { ...bz[3] } } : { type: 'cubic', c1: { ...bz[1] }, c2: { ...bz[2] }, to: { ...bz[3] } });
    }
  }
  // merge consecutive collinear lines
  const merged = [];
  for (const s of segs) {
    const prev = merged[merged.length - 1];
    if (s.type === 'line' && prev && prev.type === 'line') {
      const start = merged.length > 1 ? merged[merged.length - 2].to : P[0];
      if (segDist(prev.to, start, s.to) < lineTol * 0.5) { prev.to = s.to; continue; }
    }
    merged.push(s);
  }
  return merged;
}

