// Turns a design into concrete cross-section geometry: the visible face, the
// material polygons (with the hollow back cut out) and measurements.

import { buildFace } from './blocks.js';
import { faceToAbs, samplePath, polyArea, bbox } from './geometry.js';
import { placeOrnaments } from './ornaments.js';

const C = window.ClipperLib;
const SC = 1000; // clipper works in integers: micrometres

const toC = (pts) => pts.map((p) => ({ X: Math.round(p.x * SC), Y: Math.round(p.y * SC) }));
const fromC = (path) => path.map((p) => ({ x: p.X / SC, y: p.Y / SC }));
const rect = (x0, y0, x1, y1) => toC([{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }]);

function boolOp(subj, clip, type) {
  const c = new C.Clipper();
  c.AddPaths(subj, C.PolyType.ptSubject, true);
  c.AddPaths(clip, C.PolyType.ptClip, true);
  const out = new C.Paths();
  c.Execute(type, out, C.PolyFillType.pftNonZero, C.PolyFillType.pftNonZero);
  return out;
}

// Limits that shape the back; main.js replaces them with config/limits.json.
let LIM = {
  minThicknessMm: 8,
  glue: { wallPct: 33, wallMinMm: 7, ceilPct: 33, ceilMinMm: 10 },
  led: { gapPct: 20, gapMinMm: 40, gapMaxMm: 200, gluePctMin: 40, gluePctStart: 67, ledgeMm: 30 },
  curtain: { topGluePctMin: 60, wallDistanceMm: 120, slantMinSavingPct: 15 },
};
export function setProfileLimits(L) {
  LIM = { ...LIM, ...L, glue: { ...LIM.glue, ...(L.glue || {}) }, led: { ...LIM.led, ...(L.led || {}) }, curtain: { ...LIM.curtain, ...(L.curtain || {}) } };
}
export const profileLimits = () => LIM;

export function getFace(design) {
  if (design.mode === 'free' && design.face) return design.face;
  return buildFace(design.blocks || []);
}

// Mounting type: 'standard' (glued to wall and ceiling, hollow behind), 'curtain' (glued to the
// ceiling only, away from the wall so curtain rails fit behind it) or 'led' (glued to the wall only,
// below the ceiling, with a ledge for the LED strip).
export function mountType(design) {
  const ty = design.mounting && design.mounting.type;
  return ty === 'led' || ty === 'curtain' ? ty : 'standard';
}

// LED gap below the ceiling: set by the person, or automatically 20% of the height but at least 40 mm.
export function autoLedGap(H) { return Math.round(Math.max(LIM.led.gapMinMm, (LIM.led.gapPct / 100) * H)); }
export function ledGapOf(design, H) {
  const g = design.mounting && design.mounting.ledGap;
  return g == null ? autoLedGap(H) : g;
}

// Glue strips are made by the app: a third of the height / depth, never below the minimum.
export function glueStrips(H, D) {
  const g = LIM.glue;
  return {
    wall: Math.min(H * 0.9, Math.max(g.wallMinMm, (g.wallPct / 100) * H)),
    ceil: Math.min(D * 0.9, Math.max(g.ceilMinMm, (g.ceilPct / 100) * D)),
  };
}

// Keep one side of the line n·p = c (the side with n·p <= c) of a convex polygon.
function clipHalf(poly, n, c) {
  const out = [];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length];
    const da = n.x * a.x + n.y * a.y - c, db = n.x * b.x + n.y * b.y - c;
    if (da <= 0) out.push(a);
    if ((da < 0 && db > 0) || (da > 0 && db < 0)) {
      const t = da / (da - db);
      out.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
    }
  }
  return out;
}

// Smallest x where the horizontal line at height y meets the face (the material's width there).
function faceXAt(pts, y) {
  let best = Infinity;
  for (let i = 0; i + 1 < pts.length; i++) {
    const a = pts[i], b = pts[i + 1];
    if ((a.y - y) * (b.y - y) > 0 || a.y === b.y) continue;
    const x = a.x + ((y - a.y) / (b.y - a.y)) * (b.x - a.x);
    if (x < best) best = x;
  }
  return best;
}

export function computeProfile(design) {
  const face = getFace(design);
  const abs = faceToAbs(face);
  const { pts, segOf } = samplePath(abs);
  const type = mountType(design);
  const res = {
    face, abs, facePts: pts, faceSegOf: segOf, type,
    material: [], hollow: [], area: 0, H: 0, D: 0,
    wallContact: 0, ceilContact: 0, channelWidth: 0, channel: null, ledSpot: null, ledge: null, ledHolder: null,
    gap: 0, wallOff: type === 'curtain' ? LIM.curtain.wallDistanceMm : 0,
    led: type === 'led', curtain: type === 'curtain',
    ornaments: [],
  };
  if (pts.length < 2) return res;
  // decorative bands glued on straight faces (separate pieces, not part of the material)
  res.ornaments = placeOrnaments(design, abs);

  const H0 = face.start.y;
  const D0 = pts[pts.length - 1].x;
  const t = LIM.minThicknessMm;
  if (type === 'led') res.gap = ledGapOf(design, H0);

  // Solid = area enclosed by the face and the wall/ceiling corner, clipped to the quadrant.
  let solid = C.Clipper.SimplifyPolygon(toC([...pts, { x: 0, y: 0 }]), C.PolyFillType.pftNonZero);
  solid = boolOp(solid, [rect(0, 0, 5000, 5000)], C.ClipType.ctIntersection);

  // Material within the minimum thickness of the face is always kept: the back may only bend
  // towards the face where a straight back would make the piece too thin.
  const co = new C.ClipperOffset(2, 0.03 * SC);
  co.AddPath(toC(pts), C.JoinType.jtRound, C.EndType.etOpenRound);
  const band = new C.Paths();
  co.Execute(band, t * SC);

  let cut = null; // region behind the face that is left empty
  const g = glueStrips(H0, D0);
  if (type === 'standard') {
    // A straight back from the top of the wall strip to the inner end of the ceiling strip,
    // moved as close to the face as the minimum thickness allows (uses the least material).
    const P1 = { x: 0, y: H0 - g.wall }, P2 = { x: D0 - g.ceil, y: 0 };
    const nl = Math.hypot(P1.y, P2.x);
    if (nl > 1) {
      const n = { x: P1.y / nl, y: P2.x / nl };
      const c0 = n.y * P1.y;
      let s = Infinity;
      for (const f of pts) if (f.x <= P2.x + 1e-6 && f.y <= P1.y + 1e-6) s = Math.min(s, n.x * f.x + n.y * f.y - c0 - t);
      if (!isFinite(s)) s = 0;
      const q = clipHalf([{ x: 0, y: 0 }, { x: P2.x, y: 0 }, { x: P2.x, y: P1.y }, { x: 0, y: P1.y }], n, c0 + s);
      if (q.length >= 3) cut = [toC(q)];
    }
  } else if (type === 'curtain') {
    // Solid piece glued on top; a straight back slanting from the ceiling to the bottom saves
    // material. The top keeps at least 60% of the depth glued. Small pieces stay upright.
    const ax = D0 * (1 - LIM.curtain.topGluePctMin / 100);
    if (ax > 1) cut = [toC([{ x: 0, y: 0 }, { x: ax, y: 0 }, { x: 0, y: H0 }])];
  } else if (type === 'led') {
    // Solid against the wall from the LED ledge to the bottom (at least 40% of the height);
    // above the ledge the corner is open and the old back becomes the reflector.
    const L = LIM.led;
    const yMax = H0 * (1 - L.gluePctMin / 100);
    let yL = H0 * (1 - L.gluePctStart / 100), w = L.ledgeMm;
    while (yL < yMax && faceXAt(pts, yL) < w + t) yL += 1;
    yL = Math.min(yL, yMax);
    const room = faceXAt(pts, yL) - t;
    if (room < w) w = Math.max(8, room);
    const A = { x: D0 - g.ceil, y: 0 };
    if (A.x > w + 1 && yL > 2) {
      cut = [toC([{ x: 0, y: 0 }, A, { x: w, y: yL }, { x: 0, y: yL }])];
      res.ledge = { x0: 0, x1: w, y: yL };
      res.ledSpot = { x: w / 2, y: yL - 3 };
      // LED holder as on the catalogue pictures: a triangular profile against the wall, standing
      // on the ledge, with the strip on its slanted face shining up and out
      const leg = Math.min(16, w - 2, yL - 1);
      res.ledHolder = { leg, tri: [{ x: 0, y: yL - leg }, { x: 0, y: yL }, { x: leg, y: yL }] };
      res.channel = [0, A.x];
      res.channelWidth = A.x;
    }
  }

  let hollow = [];
  if (cut) {
    const cand = boolOp(boolOp(solid, cut, C.ClipType.ctIntersection), band, C.ClipType.ctDifference);
    // only empty spaces open to the wall/ceiling corner (a closed pocket cannot be cut), no slivers
    hollow = cand.filter((p) => Math.abs(C.Clipper.Area(p)) / (SC * SC) > 20 && p.some((q) => q.X <= 0.5 * SC || q.Y <= 0.5 * SC));
    if (type === 'curtain') {
      const solidA = solid.reduce((a, p) => a + Math.abs(C.Clipper.Area(p)), 0);
      const cutA = hollow.reduce((a, p) => a + Math.abs(C.Clipper.Area(p)), 0);
      if (!solidA || cutA / solidA < LIM.curtain.slantMinSavingPct / 100) hollow = [];
    }
  }

  let material = hollow.length ? boolOp(solid, hollow, C.ClipType.ctDifference) : solid;
  material = C.Clipper.CleanPolygons(material, 0.01 * SC).filter((p) => p.length > 2 && Math.abs(C.Clipper.Area(p)) / (SC * SC) > 0.5);

  let rings = material.map(fromC);
  // Orientation: make the largest ring positive (outer rings positive, holes negative).
  if (rings.length) {
    let big = rings[0];
    for (const r of rings) if (Math.abs(polyArea(r)) > Math.abs(polyArea(big))) big = r;
    if (polyArea(big) < 0) rings = rings.map((r) => r.slice().reverse());
  }
  res.material = rings;
  res.hollow = hollow.map(fromC);
  res.area = rings.reduce((a, r) => a + polyArea(r), 0);

  const all = rings.flat();
  if (all.length) {
    const bb = bbox(all);
    res.H = bb.maxY; res.D = bb.maxX;
  }

  // Contact lengths on wall (x = 0) and ceiling (y = 0): what is actually glued.
  for (const r of rings) {
    for (let i = 0; i < r.length; i++) {
      const p = r[i], q = r[(i + 1) % r.length];
      if (Math.abs(p.x) < 0.01 && Math.abs(q.x) < 0.01) res.wallContact += Math.abs(p.y - q.y);
      if (Math.abs(p.y) < 0.01 && Math.abs(q.y) < 0.01) res.ceilContact += Math.abs(p.x - q.x);
    }
  }
  if (type === 'curtain') res.wallContact = 0;
  if (type === 'led') res.ceilContact = 0;
  return res;
}
