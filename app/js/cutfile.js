// Production files.
// 1. nest(): arranges copies of the profile on the cross-section of a material block,
//    trying every rotation, flipped copies and alternating arrangements, and keeps the
//    arrangement that fits the most pieces.
// 2. toPlt(): the cutting file for the CNC cutter (HPGL, same layout as the sample file
//    the workshop uses: closed outlines, then the wire's path along the bottom of the block).
// 3. toSvg(): a drawing in millimetres that CorelDRAW opens (profile with its dimensions,
//    and the arrangement on the material).
//
// Axes here: millimetres, x to the right, y up, block bottom-left corner at (0, 0).
// XPS boards have a stepped edge: the bottom layer sticks out on the left and the top layer on
// the right (stepWidth wide, at stepHeight), so the cross-section is not a plain rectangle.
// The wire runs along the bottom of the block (y = 0) and enters every piece at the same spot on its
// back (a glue face or the hidden back), never on the visible front: only arrangements where that
// spot is the piece's lowest point are used. If the block is tall enough for a second row, that row
// is the first one turned 180°: after the first pass the block is turned over and the same file is
// cut again, so no helper line has to climb to the top row (PROJEKTS.md J15).
// The same turning over also allows every other piece of one row to lie upside down (they fill the
// waste between upright pieces): pass 1 cuts the upright pieces from below, the block is turned
// over, and pass 2 (its own file) cuts the others, which are then upright, at the same hidden spot.

import { polyArea, bbox } from './geometry.js';

const C = window.ClipperLib;
const SC = 1000;   // clipper works in integers: micrometres
const DY = 0.25;   // spacing of the horizontal scan lines used to test overlaps (mm)

// ---------- the piece outline ----------

// Outline of the cut piece, in machine axes (design y points down, here y points up).
export function pieceOutline(prof) {
  const rings = (prof.material || []).filter((r) => polyArea(r) > 1);
  if (!rings.length) return { ring: null, parts: 0 };
  let big = rings[0];
  for (const r of rings) if (polyArea(r) > polyArea(big)) big = r;
  let ring = big.map((p) => ({ x: p.x, y: -p.y }));
  ring = ring.filter((p, i) => {
    const q = ring[(i + ring.length - 1) % ring.length];
    return Math.hypot(p.x - q.x, p.y - q.y) > 0.02;
  });
  if (polyArea(ring) < 0) ring.reverse(); // counter-clockwise, like the sample file
  // which points are on the hidden side (glue faces and back) rather than the visible front
  const face = (prof.facePts || []).map((p) => ({ x: p.x, y: -p.y }));
  ring = ring.map((p) => ({ ...p, back: distToPolyline(p, face) > 0.05 }));
  return { ring, parts: rings.length };
}

function distToPolyline(p, pts) {
  let best = Infinity;
  for (let i = 0; i + 1 < pts.length; i++) {
    const a = pts[i], b = pts[i + 1];
    const dx = b.x - a.x, dy = b.y - a.y, l2 = dx * dx + dy * dy;
    const t = l2 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2)) : 0;
    best = Math.min(best, Math.hypot(p.x - a.x - dx * t, p.y - a.y - dy * t));
  }
  return best;
}

function offsetRing(ring, d) {
  const co = new C.ClipperOffset(2, 0.02 * SC);
  co.AddPath(ring.map((p) => ({ X: Math.round(p.x * SC), Y: Math.round(p.y * SC) })), C.JoinType.jtRound, C.EndType.etClosedPolygon);
  const out = new C.Paths();
  co.Execute(out, d * SC);
  let best = out[0];
  for (const p of out) if (Math.abs(C.Clipper.Area(p)) > Math.abs(C.Clipper.Area(best))) best = p;
  return best.map((q) => ({ x: q.X / SC, y: q.Y / SC }));
}

// Mirror (optional), then rotate by deg. A mirrored cross-section is the same piece turned end for end.
function orient(ring, deg, mirror) {
  const a = (deg * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a);
  const pts = ring.map((p, i) => {
    const x = mirror ? -p.x : p.x;
    return { x: x * c - p.y * s, y: x * s + p.y * c, i, back: p.back };
  });
  if (mirror) pts.reverse();
  return pts;
}

// For every horizontal scan line: the x-intervals the shape covers, as a flat sorted array.
function scanRows(pts) {
  const rows = new Map();
  const n = pts.length;
  for (let i = 0; i < n; i++) {
    const p = pts[i], q = pts[(i + 1) % n];
    if (p.y === q.y) continue;
    const lo = Math.min(p.y, q.y), hi = Math.max(p.y, q.y);
    for (let r = Math.ceil(lo / DY); r * DY <= hi; r++) {
      const y = r * DY + 1e-6;
      if (y <= lo || y >= hi) continue;
      const x = p.x + ((y - p.y) / (q.y - p.y)) * (q.x - p.x);
      let row = rows.get(r);
      if (!row) rows.set(r, (row = []));
      row.push(x);
    }
  }
  for (const row of rows.values()) row.sort((a, b) => a - b);
  return rows;
}

// Leftmost and rightmost x of the part of the outline above (or below) the line y.
function xRange(pts, y, above) {
  let mn = Infinity, mx = -Infinity;
  for (let i = 0, n = pts.length; i < n; i++) {
    const p = pts[i], q = pts[(i + 1) % n];
    if (above ? p.y >= y : p.y <= y) { mn = Math.min(mn, p.x); mx = Math.max(mx, p.x); }
    if ((p.y - y) * (q.y - y) < 0) {
      const x = p.x + ((y - p.y) / (q.y - p.y)) * (q.x - p.x);
      mn = Math.min(mn, x); mx = Math.max(mx, x);
    }
  }
  return [mn, mx];
}

// Cross-section of the block as a closed outline (with the stepped edges).
export function blockOutline(mat) {
  const W = mat.width, H = mat.height, sw = mat.stepWidth || 0, sh = mat.stepHeight ?? H / 2;
  if (!sw) return [{ x: 0, y: 0 }, { x: W, y: 0 }, { x: W, y: H }, { x: 0, y: H }];
  return [{ x: 0, y: 0 }, { x: W - sw, y: 0 }, { x: W - sw, y: sh }, { x: W, y: sh }, { x: W, y: H }, { x: sw, y: H }, { x: sw, y: sh }, { x: 0, y: sh }];
}

function mergeIntervals(iv) {
  iv.sort((a, b) => a[0] - b[0]);
  const out = [];
  for (const it of iv) {
    const last = out[out.length - 1];
    if (last && it[0] <= last[1]) last[1] = Math.max(last[1], it[1]);
    else out.push([it[0], it[1]]);
  }
  return out;
}

// Offsets d (shape b placed d to the right of shape a) at which the two would come closer than the gap.
function forbidden(a, b) {
  const iv = [];
  for (const [r, A] of a.rows) {
    const B = b.rows.get(r);
    if (!B) continue;
    for (let i = 0; i + 1 < A.length; i += 2) {
      for (let j = 0; j + 1 < B.length; j += 2) iv.push([A[i] - B[j + 1], A[i + 1] - B[j]]);
    }
  }
  return mergeIntervals(iv);
}

// Can the wire go straight up from y = 0 to point i of the outline without crossing the outline?
// up: straight down from the top of the block instead (the pass after turning the block over).
function leadClear(pts, i, up = false) {
  const E = pts[i], n = pts.length, sg = up ? -1 : 1;
  for (let k = 0; k < n; k++) {
    if (k === i || (k + 1) % n === i) continue; // the two edges at the entry itself
    const a = pts[k], b = pts[(k + 1) % n];
    if ((a.x - E.x) * (b.x - E.x) > 0) continue;
    if (a.x === b.x) { if (a.x === E.x && (up ? Math.max(a.y, b.y) > E.y + 1e-6 : Math.min(a.y, b.y) < E.y - 1e-6)) return false; continue; }
    const y = a.y + ((E.x - a.x) / (b.x - a.x)) * (b.y - a.y);
    if (sg * (E.y - y) > 1e-6) return false;
  }
  return true;
}

// Does the vertical lead to an entry at E pass through another piece (with the gap around it)?
function leadHits(E, others, gap, up = false) {
  for (const P of others) {
    const xs = P.map((p) => p.x);
    if (E.x < Math.min(...xs) - gap || E.x > Math.max(...xs) + gap) continue;
    for (let k = 0; k < P.length; k++) {
      const a = P[k], b = P[(k + 1) % P.length];
      if ((a.x - E.x - gap) * (b.x - E.x - gap) > 0 && (a.x - E.x + gap) * (b.x - E.x + gap) > 0 && Math.sign(a.x - E.x) === Math.sign(b.x - E.x)) continue;
      // any part of this edge within the gap of the lead, below the entry
      const lo = Math.min(a.y, b.y), hi = Math.max(a.y, b.y);
      const nearX = Math.min(Math.abs(a.x - E.x), Math.abs(b.x - E.x)) <= gap || (a.x - E.x) * (b.x - E.x) <= 0;
      if (nearX && (up ? hi > E.y : lo < E.y)) return true;
    }
  }
  return false;
}

// Do any outlines of group A and group B come closer than the gap?
function overlaps(A, B, gap) {
  const grow = (rings) => rings.map((r) => offsetRing(r, gap / 2)).map((r) => r.map((p) => ({ X: Math.round(p.x * SC), Y: Math.round(p.y * SC) })));
  const c = new C.Clipper();
  c.AddPaths(grow(A), C.PolyType.ptSubject, true);
  c.AddPaths(grow(B), C.PolyType.ptClip, true);
  const out = new C.Paths();
  c.Execute(C.ClipType.ctIntersection, out, C.PolyFillType.pftNonZero, C.PolyFillType.pftNonZero);
  return out.some((p) => Math.abs(C.Clipper.Area(p)) > 0.01 * SC * SC);
}

// ---------- arranging the pieces ----------

export function nest(ring, mat, cfg) {
  const bottom = cfg.bottomGapMm, side = cfg.sideMarginMm;
  const hMax = mat.height - bottom - cfg.topMarginMm;
  const right = mat.width - side;
  const sw = mat.stepWidth || 0, sh = mat.stepHeight ?? mat.height / 2, tm = cfg.topMarginMm;
  // padded outline: two padded pieces that don't overlap are at least one gap apart,
  // even between two scan lines
  const pad = offsetRing(ring, cfg.gapMm / 2 + DY / 2);

  const shapes = new Map();
  const shape = (deg, mirror) => {
    deg = Math.round((((deg % 360) + 360) % 360) * 100) / 100;
    const key = `${deg}|${mirror ? 1 : 0}`;
    let s = shapes.get(key);
    if (s) return s;
    const pts = orient(ring, deg, mirror);
    const bb = bbox(pts);
    const dy = bottom - bb.minY; // every piece sits the same height above the wire's path
    const placedPts = pts.map((p) => ({ x: p.x, y: p.y + dy, i: p.i, back: p.back }));
    // entry: the lowest point on the hidden side that the wire can reach straight up from the
    // bottom of the block without cutting through the piece itself
    const order = placedPts.map((q, i) => i).filter((i) => placedPts[i].back)
      .sort((a, b) => placedPts[a].y - placedPts[b].y || placedPts[a].i - placedPts[b].i);
    let e = -1;
    for (const i of order) if (leadClear(placedPts, i)) { e = i; break; }
    s = {
      key, deg, mirror,
      pts: placedPts, up: false,
      entry: e, entryI: e >= 0 ? placedPts[e].i : -1, entryOk: e >= 0,
      minX: bb.minX, maxX: bb.maxX, h: bb.maxY - bb.minY,
      // for the stepped edges: the part above the bottom layer must clear the left step,
      // the part below the top layer must clear the right step
      highMin: sw ? xRange(placedPts, sh - tm, true)[0] : Infinity,
      lowMax: sw ? xRange(placedPts, sh + tm, false)[1] : -Infinity,
    };
    if (s.h <= hMax + 1e-6) s.rows = scanRows(orient(pad, deg, mirror).map((p) => ({ x: p.x, y: p.y + dy })));
    shapes.set(key, s);
    return s;
  };
  const fCache = new Map();
  const F = (a, b) => {
    const k = a.key + '>' + b.key;
    let f = fCache.get(k);
    if (!f) fCache.set(k, (f = forbidden(a, b)));
    return f;
  };

  // Place pieces left to right, each as far left as it can go without touching the others.
  const pack = (seq) => {
    const placed = [];
    for (let k = 0; k < 400; k++) {
      const s = seq[k % seq.length];
      let x = Math.max(side - s.minX, sw + side - s.highMin);
      const iv = [];
      for (const p of placed) for (const [lo, hi] of F(p.s, s)) iv.push([p.x + lo, p.x + hi]);
      for (const [lo, hi] of mergeIntervals(iv)) if (lo < x && x < hi) x = hi;
      if (x + s.maxX > right + 1e-6 || x + s.lowMax > right - sw + 1e-6) break;
      placed.push({ s, x });
    }
    return placed;
  };

  // a second row (the first turned 180°, cut after turning the block over) fits when two rows
  // of this height leave a gap between them
  const twoRows = (h) => 2 * (bottom + h) + cfg.gapMm <= mat.height + 1e-6;
  let best = null, needBack = true;
  const cands = [];
  // the upside-down copy of an upright shape, entered from the top at the same spot (pass 2)
  const upShape = (a, b) => {
    const key = b.key + '|up';
    let s = shapes.get(key);
    if (s) return s;
    const e = b.pts.findIndex((q) => q.i === a.entryI);
    s = { ...b, key, up: true, entry: e, entryOk: e >= 0 && leadClear(b.pts, e, true) };
    shapes.set(key, s);
    return s;
  };
  const tryPattern = (seq, pattern) => {
    if (seq.some((s) => !s.rows)) return;
    // every piece entered at the same hidden spot
    if (needBack && (seq.some((s) => !s.entryOk) || seq.some((s) => !s.up && s.entryI !== seq[0].entryI))) return;
    let placed = pack(seq);
    if (!placed.length) return;
    // the wire's way to each entry must not pass through a neighbour: drop pieces from the
    // right end until it is clear
    if (needBack) {
      const outl = (p) => p.s.pts.map((q) => ({ x: q.x + p.x, y: q.y }));
      while (placed.length) {
        const all = placed.map(outl);
        const bad = placed.some((p, j) => { const E = all[j][p.s.entry]; return leadHits(E, all.filter((_, m) => m !== j), cfg.gapMm / 2, p.s.up); });
        if (!bad) break;
        placed = placed.slice(0, -1);
      }
      if (!placed.length) return;
    }
    const used = Math.max(...placed.map((p) => p.x + p.s.maxX)) - side;
    const turned = seq.some((s) => s.up);
    const rows = !turned && twoRows(Math.max(...seq.map((s) => s.h))) ? 2 : 1;
    const n = placed.length * rows;
    const passes = turned && placed.some((p) => p.s.up) ? 2 : rows;
    cands.push({ n, used, deg: seq[0].deg });
    // equal counts: fewer passes first, then the narrower arrangement
    if (!best || n > best.n || (n === best.n && (passes < best.passes || (passes === best.passes && used < best.used - 0.05)))) {
      best = { n, used, placed, pattern, rows, passes, deg: seq[0].deg, mirror: seq[0].mirror };
    }
  };
  const run = (degs, patterns) => {
    for (const deg of degs) {
      for (const m of [false, true]) {
        const a = shape(deg, m);
        if (!a.rows) continue;
        if (patterns.includes('same')) tryPattern([a], 'same');
        if (patterns.includes('turn')) tryPattern([a, shape(deg + 180, m)], 'turn');     // every other piece turned over
        // every other piece turned 180° and cut after turning the block over. Mirrored pairs and
        // same-way pairs were tried too (2026-12-06): never more pieces on the 45 catalogue
        // profiles, 20% slower, so left out
        if (patterns.includes('turn') && needBack && a.entryOk) tryPattern([a, upShape(a, shape(deg + 180, m))], 'turn2');
        if (patterns.includes('hflip')) tryPattern([a, shape(-deg, !m)], 'hflip');       // every other piece flipped sideways
        if (patterns.includes('vflip')) tryPattern([a, shape(180 - deg, !m)], 'vflip');  // every other piece flipped upside down
      }
    }
  };
  const ALL = ['same', 'turn', 'hflip', 'vflip'];
  const coarse = [];
  const step = cfg.quick ? 2 : 1; // quick: for the live price while designing
  for (let d = 0; d < 360; d += step) coarse.push(d);
  run(coarse, ALL);
  // no arrangement lets the wire enter on the hidden side: fall back to the lowest point
  if (!best) { needBack = false; run(coarse, ALL); }

  if (!best) {
    // nothing fits: report the smallest height the piece can have when turned
    let minH = Infinity;
    for (const d of coarse) minH = Math.min(minH, shape(d, false).h);
    return { ok: false, reason: minH > hMax ? 'height' : 'width', minHeight: minH, hMax, material: mat };
  }
  // refine around the six best angles of the coarse search (not only the very best)
  const seen = new Set(), tops = [];
  for (const c of cands.slice().sort((a, b) => b.n - a.n || a.used - b.used)) {
    const key = Math.round(c.deg);
    if (seen.has(key)) continue;
    seen.add(key); tops.push(c.deg);
    if (tops.length >= (cfg.quick ? 3 : 6)) break;
  }
  const fine = [];
  for (const t of tops) for (let d = t - 1; d <= t + 1 + 1e-9; d += 0.25) fine.push(d);
  run(fine, ALL);

  const all = best.placed.map(({ s, x }) => {
    const pts = s.pts.map((p) => ({ x: p.x + x, y: p.y }));
    let e = needBack && s.entry >= 0 ? s.entry : 0;
    if (!(needBack && s.entry >= 0)) {
      // fallback: the lowest point (the leftmost one if several are equally low)
      for (let i = 1; i < pts.length; i++) {
        if (pts[i].y < pts[e].y - 1e-6 || (Math.abs(pts[i].y - pts[e].y) <= 1e-6 && pts[i].x < pts[e].x)) e = i;
      }
    }
    const ring2 = [...pts.slice(e), ...pts.slice(0, e)];
    return { pts: ring2, entry: ring2[0], up: !!s.up };
  });
  const pieces = all.filter((p) => !p.up).sort((a, b) => a.entry.x - b.entry.x);

  // second row: the first row turned 180° in the block; check that it really keeps clear
  let passes = 1, row2 = [], ownFile = false;
  if (all.some((p) => p.up)) {
    // upside-down pieces between the upright ones: cut from the top after turning the block over
    row2 = all.filter((p) => p.up).sort((a, b) => b.entry.x - a.entry.x);
    passes = 2; ownFile = true;
  } else if (best.rows === 2) {
    const turn = (p) => ({ x: mat.width - p.x, y: mat.height - p.y });
    row2 = pieces.map((pc) => ({ pts: pc.pts.map(turn), entry: turn(pc.entry) }));
    if (!overlaps(pieces.map((p) => p.pts), row2.map((p) => p.pts), cfg.gapMm)) passes = 2;
    else row2 = [];
  }

  return {
    ok: true, material: mat, count: ownFile ? pieces.length + row2.length : pieces.length * passes, perPass: pieces.length, passes, pieces, row2, ownFile,
    pattern: best.pattern, deg: best.deg, usedWidth: best.used,
    height: best.placed[0].s.h, hMax, entryOnBack: needBack,
  };
}

// ---------- cutting file (HPGL) ----------

// pass: 2 = the file for the second pass (pieces between the upright ones), in the axes of the
// block after it has been turned over
export function toPlt(res, cfg, pass = 1) {
  if (pass === 2) {
    const m = res.material, turn = (p) => ({ x: m.width - p.x, y: m.height - p.y });
    const pieces = res.row2.map((pc) => ({ pts: pc.pts.map(turn), entry: turn(pc.entry) })).sort((a, b) => a.entry.x - b.entry.x);
    return toPlt({ ...res, pieces, row2: [] }, cfg, 1);
  }
  const U = cfg.pltUnitsPerMm;
  const f = (p) => `${Math.round(p.x * U)} ${Math.round(p.y * U)}`;
  const out = ['IN'];
  for (let i = 1; i <= 8; i++) out.push(`VS32,${i}`);
  out.push('WU0');
  for (let i = 1; i <= 8; i++) out.push(`PW0.350,${i}`);
  const line = (pts) => {
    out.push('LT', 'SP1', `PU${f(pts[0])}`);
    for (const p of pts.slice(1)) out.push(`PD${f(p)}`);
  };
  // the pieces, each a closed outline starting where the wire enters
  for (const pc of res.pieces) line([...pc.pts, pc.pts[0]]);
  // the wire's path: in from the left along the bottom, up into each piece and back down
  const E = res.pieces.map((p) => p.entry);
  line([{ x: -cfg.leadInMm, y: 0 }, { x: E[0].x, y: 0 }, E[0]]);
  for (let i = 0; i + 1 < E.length; i++) line([E[i], { x: E[i].x, y: 0 }, { x: E[i + 1].x, y: 0 }, E[i + 1]]);
  out.push('SP0');
  return out.join(';\r\n') + ';';
}

// ---------- drawing for CorelDRAW (SVG in millimetres) ----------

const n2 = (v) => String(Math.round(v * 100) / 100);
const pathD = (pts, close = true) => 'M' + pts.map((p) => `${n2(p.x)} ${n2(p.y)}`).join(' L') + (close ? ' Z' : '');
const escX = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const RED = 'rgb(227,0,22)';
const INK = 'rgb(27,25,24)';

// The arrangement on the block: shapes in SVG coordinates (y down), with the block's
// bottom-left corner at (ox, oy).
function nestShapes(res, ox, oy, sw = 0.25) {
  const m = res.material;
  const T = (p) => ({ x: ox + p.x, y: oy - p.y });
  let s = `<path d="${pathD(blockOutline(m).map(T))}" fill="none" stroke="${INK}" stroke-width="${sw}"/>`;
  if (!res.ok) return s;
  for (const pc of res.pieces) s += `<path d="${pathD(pc.pts.map(T))}" fill="none" stroke="${RED}" stroke-width="${sw}"/>`;
  const E = res.pieces.map((p) => p.entry);
  const wire = [{ x: -3, y: 0 }];
  E.forEach((e) => wire.push({ x: e.x, y: 0 }, e, { x: e.x, y: 0 }));
  s += `<path d="${pathD(wire.map(T), false)}" fill="none" stroke="${RED}" stroke-width="${sw}"/>`;
  // second pass: same cuts after turning the block over (drawn dashed, wire along the top)
  if (res.row2 && res.row2.length) {
    const dash = `stroke-dasharray="${sw * 6} ${sw * 4}"`;
    for (const pc of res.row2) s += `<path d="${pathD(pc.pts.map(T))}" fill="none" stroke="${RED}" stroke-width="${sw}" ${dash}/>`;
    const top = m.height, w2 = [{ x: m.width + 3, y: top }];
    res.row2.forEach((pc) => w2.push({ x: pc.entry.x, y: top }, pc.entry, { x: pc.entry.x, y: top }));
    s += `<path d="${pathD(w2.map(T), false)}" fill="none" stroke="${RED}" stroke-width="${sw}" ${dash}/>`;
  }
  return s;
}

// Small preview of the arrangement, for the screen.
export function nestPreviewSvg(res) {
  const m = res.material;
  const pad = 6;
  return `<svg viewBox="${-pad} ${-pad} ${m.width + 2 * pad} ${m.height + 2 * pad}" xmlns="http://www.w3.org/2000/svg">
    <path d="${pathD(blockOutline(m).map((p) => ({ x: p.x, y: m.height - p.y })))}" fill="#f3ede4"/>${nestShapes(res, 0, m.height, 0.8)}</svg>`;
}

export function toSvg(prof, ring, res, info) {
  const M = 10;
  const H = Math.round(prof.H * 10) / 10, D = Math.round(prof.D * 10) / 10;
  const diag = Math.round(Math.hypot(prof.H, prof.D));
  const ox = M + 16, oy = M + 34; // design origin: the wall/ceiling corner
  const font = 'font-family="Arial, Helvetica, sans-serif"';
  const txt = (x, y, size, s, extra = '') => `<text x="${n2(x)}" y="${n2(y)}" font-size="${size}" ${font} fill="${INK}" ${extra}>${escX(s)}</text>`;
  const ln = (a, b, w = 0.2, col = INK) => `<line x1="${n2(a.x)}" y1="${n2(a.y)}" x2="${n2(b.x)}" y2="${n2(b.y)}" stroke="${col}" stroke-width="${w}"/>`;

  let body = '';
  body += txt(M, M + 6, 6, info.title, 'font-weight="bold"');
  body += txt(M, M + 12, 3.5, info.sub);

  // the profile, as it sits in the corner (wall on the left, ceiling on top)
  body += `<path d="${pathD(ring.map((p) => ({ x: ox + p.x, y: oy - p.y })))}" fill="none" stroke="${INK}" stroke-width="0.3"/>`;
  // dimensions
  const dimY = oy - 9, dimX = ox - 9;
  body += ln({ x: ox, y: dimY }, { x: ox + D, y: dimY }) + ln({ x: ox, y: dimY - 2 }, { x: ox, y: dimY + 2 }) + ln({ x: ox + D, y: dimY - 2 }, { x: ox + D, y: dimY + 2 });
  body += txt(ox + D / 2, dimY - 2, 4, `${String(D).replace('.', ',')} mm`, 'text-anchor="middle"');
  body += ln({ x: dimX, y: oy }, { x: dimX, y: oy + H }) + ln({ x: dimX - 2, y: oy }, { x: dimX + 2, y: oy }) + ln({ x: dimX - 2, y: oy + H }, { x: dimX + 2, y: oy + H });
  body += txt(dimX - 2, oy + H / 2, 4, `${String(H).replace('.', ',')} mm`, `text-anchor="middle" transform="rotate(-90 ${n2(dimX - 2)} ${n2(oy + H / 2)})"`);
  const L = Math.hypot(H, D), nx = H / L, ny = D / L, off = 12;
  const A = { x: ox + nx * off, y: oy + H + ny * off }, B = { x: ox + D + nx * off, y: oy + ny * off };
  body += ln(A, B, 0.2, 'rgb(150,150,150)');
  const mid = { x: (A.x + B.x) / 2 + nx * 5, y: (A.y + B.y) / 2 + ny * 5 };
  const ang = (Math.atan2(-H, D) * 180) / Math.PI;
  body += txt(mid.x, mid.y, 4, `${diag} mm`, `text-anchor="middle" transform="rotate(${n2(ang)} ${n2(mid.x)} ${n2(mid.y)})"`);

  // the arrangement on the material
  const m = res.material;
  const ny0 = oy + H + off + 26;
  body += txt(M, ny0, 6, info.materialLine);
  if (info.note) body += txt(M, ny0 + 6, 3.5, info.note);
  const by = ny0 + 12 + m.height; // block bottom
  body += nestShapes(res, M + 4, by);

  const W = Math.max(M * 2 + 4 + m.width, ox + D + 30);
  const Ht = by + M;
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${n2(W)}mm" height="${n2(Ht)}mm" viewBox="0 0 ${n2(W)} ${n2(Ht)}">
${body}
</svg>
`;
}

// ---------- profile outline as DXF (for other CAD programs) ----------
// ring: outline in machine axes (x from the wall, y up, ceiling at y = 0), millimetres.
export function toDxf(ring) {
  const L = ['0', 'SECTION', '2', 'HEADER', '9', '$ACADVER', '1', 'AC1009', '9', '$INSUNITS', '70', '4', '0', 'ENDSEC',
    '0', 'SECTION', '2', 'ENTITIES', '0', 'POLYLINE', '8', 'PROFILS', '66', '1', '70', '1', '10', '0', '20', '0', '30', '0'];
  for (const p of ring) L.push('0', 'VERTEX', '8', 'PROFILS', '10', p.x.toFixed(3), '20', p.y.toFixed(3), '30', '0');
  L.push('0', 'SEQEND', '8', 'PROFILS', '0', 'ENDSEC', '0', 'EOF');
  return L.join('\r\n') + '\r\n';
}
