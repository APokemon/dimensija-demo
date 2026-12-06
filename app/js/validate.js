// Shape limits, kept silently by the editor: no warnings are shown. Every edit is measured, and an
// edit that takes the shape past a limit (or further past it) is refused, so a slider or a dragged
// point simply stops there. Shapes that are already outside a limit (imported files, traced
// sketches) are not changed; they only cannot get worse.
//
// The limits come from the catalogue analysis (PROJEKTS.md, J1-J5): every catalogue cornice fits.

import { cubicRadius, raySeg, dist } from './geometry.js';

const BIG = 1e9;

// Measure the visible face. The material lies on the left of the face's direction (wall → ceiling)
// in screen coordinates, so a curve bending that way bulges out of the material (convex).
export function shapeMetrics(prof) {
  const m = { H: prof.face.start.y, D: 0, cvx: BIG, ccv: BIG, angle: 180, lip: BIG };
  const abs = prof.abs || [];
  if (!abs.length) return m;
  m.D = abs[abs.length - 1].p1.x;

  // curve radii, split into outward (convex) and inward (concave)
  for (const s of abs) {
    if (s.type !== 'cubic') continue;
    for (let k = 1; k < 40; k++) {
      const t = k / 40;
      const r = cubicRadius(s, t);
      if (!isFinite(r) || r > 5000) continue;
      const side = curveSide(s, t);
      if (side < 0 && r < m.cvx) { m.cvx = r; m.cvxAt = bezPt(s, t); }
      else if (side > 0 && r < m.ccv) { m.ccv = r; m.ccvAt = bezPt(s, t); }
    }
  }

  // sharp corners between segments (not the two ends, which meet the wall and the ceiling)
  for (let i = 0; i + 1 < abs.length; i++) {
    const a = endDir(abs[i], true), b = endDir(abs[i + 1], false);
    const cross = a.x * b.y - a.y * b.x, dot = a.x * b.x + a.y * b.y;
    const turn = Math.atan2(cross, dot) * 180 / Math.PI;
    if (Math.abs(turn) < 3) continue;
    if (cross < 0 && 180 - Math.abs(turn) < m.angle) { m.angle = 180 - Math.abs(turn); m.angleAt = abs[i].p1; } // outer corner: material angle
  }

  // lips: thickness from the face straight into the material, face to face
  const lp = lipThickness(prof.facePts, prof.faceSegOf, abs);
  m.lip = lp.d; m.lipAt = lp.at; m.lipHit = lp.hit;
  return m;
}

// sign of the curvature at t: < 0 bends towards the material side (convex), > 0 away (concave)
function curveSide(s, t) {
  const u = 1 - t;
  const d1 = {
    x: 3 * u * u * (s.c1.x - s.p0.x) + 6 * u * t * (s.c2.x - s.c1.x) + 3 * t * t * (s.p1.x - s.c2.x),
    y: 3 * u * u * (s.c1.y - s.p0.y) + 6 * u * t * (s.c2.y - s.c1.y) + 3 * t * t * (s.p1.y - s.c2.y),
  };
  const d2 = {
    x: 6 * u * (s.c2.x - 2 * s.c1.x + s.p0.x) + 6 * t * (s.p1.x - 2 * s.c2.x + s.c1.x),
    y: 6 * u * (s.c2.y - 2 * s.c1.y + s.p0.y) + 6 * t * (s.p1.y - 2 * s.c2.y + s.c1.y),
  };
  return d1.x * d2.y - d1.y * d2.x;
}

function bezPt(s, t) {
  const u = 1 - t;
  return { x: u * u * u * s.p0.x + 3 * u * u * t * s.c1.x + 3 * u * t * t * s.c2.x + t * t * t * s.p1.x, y: u * u * u * s.p0.y + 3 * u * u * t * s.c1.y + 3 * u * t * t * s.c2.y + t * t * t * s.p1.y };
}

// Where a refused limit applies (for the hint on the drawing), or null.
export function limitSpot(why, m) {
  return { angle: m.angleAt, radius: m.cvxAt, radiusIn: m.ccvAt, lip: m.lipAt }[why] || null;
}

function endDir(s, atEnd) {
  let d;
  if (s.type === 'line') d = { x: s.p1.x - s.p0.x, y: s.p1.y - s.p0.y };
  else if (atEnd) { d = { x: s.p1.x - s.c2.x, y: s.p1.y - s.c2.y }; if (Math.hypot(d.x, d.y) < 1e-6) d = { x: s.p1.x - s.c1.x, y: s.p1.y - s.c1.y }; }
  else { d = { x: s.c1.x - s.p0.x, y: s.c1.y - s.p0.y }; if (Math.hypot(d.x, d.y) < 1e-6) d = { x: s.c2.x - s.p0.x, y: s.c2.y - s.p0.y }; }
  const l = Math.hypot(d.x, d.y) || 1;
  return { x: d.x / l, y: d.y / l };
}

// Thinnest place where the face comes back close to itself (a lip or fin). Rays go from the face
// into the solid and only hits on the face itself count (the distance to the wall or ceiling
// line is not a lip); points next to a sharp corner are skipped, the corner rule covers those.
function lipThickness(pts, segOf, abs) {
  if (!pts || pts.length < 3) return { d: BIG };
  // pointed corners: near them the material is thin by nature (2·s·tan(angle/2) at distance s),
  // which the corner rule already covers; at the 70° limit it reaches 5.5 mm about 4 mm from the tip
  const corners = [];
  for (let k = 0; k + 1 < abs.length; k++) {
    const da = endDir(abs[k], true), db = endDir(abs[k + 1], false);
    if (da.x * db.x + da.y * db.y < 0.94) corners.push(abs[k].p1);
  }
  const nearCorner = (o) => corners.some((c) => dist(c, o) < 4);
  let best = BIG, at = null, hit = null;
  for (let i = 1; i + 1 < pts.length; i++) {
    const a = pts[i - 1], b = pts[i + 1];
    const dx = b.x - a.x, dy = b.y - a.y, l = Math.hypot(dx, dy);
    if (l < 1e-6) continue;
    const o = pts[i];
    if (dist(o, pts[0]) < 1.5 || dist(o, pts[pts.length - 1]) < 1.5 || nearCorner(o)) continue;
    const dir = { x: dy / l, y: -dx / l }; // into the material
    let h = BIG, hk = -1;
    // face to face only: the distance to the wall or ceiling line is not a lip
    for (let k = 0; k + 1 < pts.length; k++) {
      if (Math.abs(k - i) <= 2) continue;
      const r = raySeg({ x: o.x + dir.x * 0.01, y: o.y + dir.y * 0.01 }, dir, pts[k], pts[k + 1]);
      if (r < h) { h = r; hk = k; }
    }
    if (h < best) { best = h; at = o; hit = hk; }
  }
  return { d: best, at, hit };
}

// True when going from metrics m0 to m1 breaks a limit (or breaks it further).
export function breaksLimits(m0, m1, L) {
  const worse = (v1, v0, lim, eps) => v1 < lim - 1e-6 && v1 < v0 - eps;
  if ((m1.H < L.heightMm.min && m1.H < m0.H - 0.01) || (m1.H > L.heightMm.max && m1.H > m0.H + 0.01)) return 'height';
  if ((m1.D < L.depthMm.min && m1.D < m0.D - 0.01) || (m1.D > L.depthMm.max && m1.D > m0.D + 0.01)) return 'depth';
  if (worse(m1.cvx, m0.cvx, L.minRadiusConvexMm, 0.01)) return 'radius';
  if (worse(m1.ccv, m0.ccv, L.minRadiusConcaveMm, 0.01)) return 'radiusIn';
  if (worse(m1.angle, m0.angle, L.minOuterAngleDeg, 0.1)) return 'angle';
  if (worse(m1.lip, m0.lip, L.minLipMm, 0.05)) return 'lip';
  return '';
}

// Kept for the summary and old callers: no warnings are shown any more.
export function validate() { return []; }
