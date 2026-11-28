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

export function getFace(design) {
  if (design.mode === 'free' && design.face) return design.face;
  return buildFace(design.blocks || []);
}

export function isHollow(design) {
  return design.mounting.type === 'led' || !!design.back.hollow;
}

export function computeProfile(design) {
  const face = getFace(design);
  const abs = faceToAbs(face);
  const { pts, segOf } = samplePath(abs);
  const res = {
    face, abs, facePts: pts, faceSegOf: segOf,
    material: [], hollow: [], area: 0, H: 0, D: 0,
    wallContact: 0, ceilContact: 0, channelWidth: 0, ledSpot: null,
    gap: design.mounting.type === 'led' ? design.mounting.ledGap : 0,
    led: design.mounting.type === 'led',
    ornaments: [],
  };
  if (pts.length < 2) return res;
  // decorative bands glued on straight faces (separate pieces, not part of the material)
  res.ornaments = placeOrnaments(design, abs);

  const startY = face.start.y;
  const endX = pts[pts.length - 1].x;

  // Solid = area enclosed by the face and the wall/ceiling corner, clipped to the quadrant.
  let solid = C.Clipper.SimplifyPolygon(toC([...pts, { x: 0, y: 0 }]), C.PolyFillType.pftNonZero);
  solid = boolOp(solid, [rect(0, 0, 5000, 5000)], C.ClipType.ctIntersection);

  let hollow = [];
  if (isHollow(design)) {
    const t = Math.max(1, design.back.thickness);
    const co = new C.ClipperOffset(2, 0.03 * SC);
    co.AddPath(toC(pts), C.JoinType.jtRound, C.EndType.etOpenRound);
    const band = new C.Paths();
    co.Execute(band, t * SC);
    const keep = [
      ...band,
      rect(-1, startY - design.back.wallGlue, t, startY + 1),
      rect(endX - design.back.ceilGlue, -1, endX + 1, t),
    ];
    const cand = boolOp(solid, keep, C.ClipType.ctDifference);
    // Only hollows that open to the wall/ceiling corner, and not tiny slivers.
    hollow = cand.filter((p) => Math.abs(C.Clipper.Area(p)) / (SC * SC) > 20 && p.some((q) => q.X <= 0.5 * SC || q.Y <= 0.5 * SC));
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

  // Contact lengths on wall (x = 0) and ceiling (y = 0).
  for (const r of rings) {
    for (let i = 0; i < r.length; i++) {
      const p = r[i], q = r[(i + 1) % r.length];
      if (Math.abs(p.x) < 0.01 && Math.abs(q.x) < 0.01) res.wallContact += Math.abs(p.y - q.y);
      if (Math.abs(p.y) < 0.01 && Math.abs(q.y) < 0.01) res.ceilContact += Math.abs(p.x - q.x);
    }
  }

  // LED channel: widest opening of the hollow just under the top of the profile.
  if (res.hollow.length) {
    const yScan = 0.6;
    let best = 0, bestIv = null;
    for (const r of res.hollow) {
      const xs = [];
      for (let i = 0; i < r.length; i++) {
        const p = r[i], q = r[(i + 1) % r.length];
        if ((p.y - yScan) * (q.y - yScan) < 0) xs.push(p.x + ((yScan - p.y) / (q.y - p.y)) * (q.x - p.x));
      }
      xs.sort((a, b) => a - b);
      for (let i = 0; i + 1 < xs.length; i += 2) {
        if (xs[i + 1] - xs[i] > best) { best = xs[i + 1] - xs[i]; bestIv = [xs[i], xs[i + 1]]; }
      }
    }
    res.channelWidth = best;
    res.channel = bestIv;
    // Where the LED strip sits: deepest point of the hollow close to the wall.
    let spot = null;
    for (const r of res.hollow) for (const p of r) if (p.x < 30 && (!spot || p.y > spot.y)) spot = p;
    if (spot) res.ledSpot = { x: Math.max(4, Math.min(spot.x + 4, 14)), y: Math.max(4, spot.y - 4) };
  }
  return res;
}
