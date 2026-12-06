// Room plan for the room calculator: a floor plan seen from above, in metres.
// Walls are always at right angles (horizontal or vertical) and alternate between the two,
// going round the room clockwise. It starts as a rectangle. A whole wall can be moved, a
// corner can be added on a wall (two points on the same spot) and dragged to make an L, a U
// or a step, and a wall can have round niches (a circular recess, a half circle at most).
//
// room = {
//   verts: [{x, y}],      wall i goes from verts[i] to verts[i+1]
//   on:    [bool],        cornice along wall i
//   mt:    [type|null],   mounting type of wall i ('standard' | 'curtain' | 'led'); null = the design's
//   ni:    [[{t, w, d}]], niches in wall i: centre at t (0..1 along the wall), width w and depth d (m)
// }

const EPS = 1e-6;
const KEY = 'dimensija.designer.room.v1';

export const MOUNTS = ['standard', 'curtain', 'led'];

export function newRoom() {
  return { verts: [{ x: 0, y: 0 }, { x: 5, y: 0 }, { x: 5, y: 4 }, { x: 0, y: 4 }], on: [true, true, true, true], mt: [null, null, null, null], ni: [[], [], [], []] };
}

// fill in what older saved rooms do not have
function normalise(r) {
  const N = r.verts.length;
  if (!Array.isArray(r.mt) || r.mt.length !== N) r.mt = Array(N).fill(null);
  if (!Array.isArray(r.ni) || r.ni.length !== N) r.ni = Array.from({ length: N }, () => []);
  r.mt = r.mt.map((m) => (MOUNTS.includes(m) ? m : null));
  r.ni = r.ni.map((a) => (Array.isArray(a) ? a.filter((q) => q && isFinite(q.t) && q.w > 0 && q.d > 0) : []));
  return r;
}

export function loadRoom() {
  try {
    const r = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (r && Array.isArray(r.verts) && r.verts.length >= 4 && r.verts.length % 2 === 0 && r.on.length === r.verts.length) return normalise(r);
  } catch { /* ignore */ }
  return newRoom();
}
export function saveRoom(room) { try { localStorage.setItem(KEY, JSON.stringify(room)); } catch { /* ignore */ } }

const n = (room) => room.verts.length;
const mod = (room, i) => ((i % n(room)) + n(room)) % n(room);
const at = (room, i) => room.verts[mod(room, i)];
const r2 = (v) => Math.round(v * 100) / 100;

// Wall i goes from vertex i to vertex i+1. Walls alternate: even walls share the
// orientation of wall 0.
export function wallLen(room, i) {
  const a = at(room, i), b = at(room, i + 1);
  return Math.hypot(b.x - a.x, b.y - a.y);
}
function horiz0(room) {
  for (let i = 0; i < n(room); i++) {
    const a = at(room, i), b = at(room, i + 1);
    if (Math.abs(b.x - a.x) > EPS) return i % 2 === 0;
    if (Math.abs(b.y - a.y) > EPS) return i % 2 === 1;
  }
  return true;
}
export function isHoriz(room, i) { return (((i % 2) + 2) % 2 === 0) === horiz0(room); }

// Direction of wall i (unit vector); a zero-length wall gets the direction it would have.
function dir(room, i) {
  const a = at(room, i), b = at(room, i + 1), L = Math.hypot(b.x - a.x, b.y - a.y);
  if (L > EPS) return { x: (b.x - a.x) / L, y: (b.y - a.y) / L };
  // turn the same way as the room does here: use the neighbours
  const p = dir2(room, i - 1), q = dir2(room, i + 1);
  if (isHoriz(room, i)) return { x: Math.sign(q.x || -p.x || 1), y: 0 };
  return { x: 0, y: Math.sign(q.y || -p.y || 1) };
}
function dir2(room, i) {
  const a = at(room, i), b = at(room, i + 1), L = Math.hypot(b.x - a.x, b.y - a.y);
  return L > EPS ? { x: (b.x - a.x) / L, y: (b.y - a.y) / L } : { x: 0, y: 0 };
}

function signedArea(room) {
  let s = 0;
  for (let i = 0; i < n(room); i++) { const a = at(room, i), b = at(room, i + 1); s += a.x * b.y - b.x * a.y; }
  return s / 2;
}
// +1 or -1: which side of a wall the room is on (see inward())
export function turn(room) { return Math.sign(signedArea(room)) || 1; }
// unit vector from wall i into the room
export function inward(room, i) { const d = dir(room, i), s = turn(room); return { x: -d.y * s, y: d.x * s }; }

// Typing a wall length: the walls after it move along, and the next wall running the
// opposite way takes up the difference, so the room stays closed.
export function setWallLen(room, i, L) {
  const cur = wallLen(room, i);
  if (!(L >= 0.1)) return false;
  const d = dir(room, i);
  const N = n(room);
  let j = -1;
  for (let k = 1; k < N; k++) {
    const w = i + k, e = dir2(room, w);
    if (Math.abs(e.x + d.x) < 1e-6 && Math.abs(e.y + d.y) < 1e-6 && wallLen(room, w) > EPS) { j = w; break; }
  }
  if (j < 0) return false;
  let delta = L - cur;
  const room0 = wallLen(room, j) - 0.1;
  if (delta < -room0) delta = -room0;
  for (let k = i + 1; k <= j; k++) { const v = at(room, k); v.x = r2(v.x + d.x * delta); v.y = r2(v.y + d.y * delta); }
  return true;
}

// Dragging corner k: the two walls meeting there move with it and stay straight.
export function moveCorner(room, k, p) {
  const prev = at(room, k - 1), next = at(room, k + 1), v = at(room, k);
  const q = { x: r2(p.x), y: r2(p.y) };
  if (isHoriz(room, k - 1)) prev.y = q.y; else prev.x = q.x;
  if (isHoriz(room, k)) next.y = q.y; else next.x = q.x;
  v.x = q.x; v.y = q.y;
}

// Dragging wall i: it moves sideways as a whole (to y = c for a horizontal wall, x = c for a
// vertical one); the walls on either side get longer or shorter.
export function moveWall(room, i, c) {
  const a = at(room, i), b = at(room, i + 1), v = r2(c);
  if (isHoriz(room, i)) { a.y = v; b.y = v; } else { a.x = v; b.x = v; }
}

// Tapping wall i at point p adds a corner there: two new points on the same spot, joined by
// a zero-length wall at right angles. Returns the index of the first new point, or -1 when
// the point is inside a niche.
export function addCorner(room, i, p) {
  const a = at(room, i), b = at(room, i + 1);
  const L = wallLen(room, i);
  const t = Math.min(0.92, Math.max(0.08, isHoriz(room, i) ? (p.x - a.x) / ((b.x - a.x) || 1) : (p.y - a.y) / ((b.y - a.y) || 1)));
  const q = { x: r2(a.x + (b.x - a.x) * t), y: r2(a.y + (b.y - a.y) * t) };
  const idx = mod(room, i);
  const Lq = Math.hypot(q.x - a.x, q.y - a.y);
  const before = [], after = [];
  for (const nc of room.ni[idx]) {
    const c = nc.t * L;
    if (Math.abs(c - Lq) < nc.w / 2 + 0.05) return -1;
    if (c < Lq) before.push({ ...nc, t: c / Lq }); else after.push({ ...nc, t: (c - Lq) / (L - Lq) });
  }
  room.verts.splice(idx + 1, 0, { ...q }, { ...q });
  room.on.splice(idx + 1, 0, room.on[idx], room.on[idx]);
  room.mt.splice(idx + 1, 0, room.mt[idx], room.mt[idx]);
  room.ni.splice(idx + 1, 0, [], after);
  room.ni[idx] = before;
  return idx + 1;
}

// Remove walls of (almost) zero length together with the extra point, joining the straight
// walls on either side again.
export function tidy(room) {
  let changed = true;
  while (changed && n(room) > 4) {
    changed = false;
    for (let i = 0; i < n(room); i++) {
      if (wallLen(room, i) < 0.02) {
        const N = n(room);
        const a = ((i % N) + N) % N, b = (a + 1) % N, pa = (a - 1 + N) % N;
        // drop the two ends of the zero-length wall; the walls before and after now meet
        const keep = room.on[pa] || room.on[b];
        const mt = room.on[pa] ? room.mt[pa] : room.mt[b];
        // niches of both walls, measured along the joined wall
        const L1 = wallLen(room, pa), L2 = wallLen(room, b), LL = L1 + L2 || 1;
        const ni = [...room.ni[pa].map((q) => ({ ...q, t: (q.t * L1) / LL })), ...room.ni[b].map((q) => ({ ...q, t: (L1 + q.t * L2) / LL }))];
        // the walls before and after become one: line them up exactly (a drag can leave them 1 cm apart)
        const P = room.verts[pa], Q = room.verts[(b + 1) % N];
        if (isHoriz(room, a - 1)) Q.y = P.y; else Q.x = P.x;
        const idx = [a, b].sort((x, y) => y - x);
        for (const k of idx) { room.verts.splice(k, 1); room.on.splice(k, 1); room.mt.splice(k, 1); room.ni.splice(k, 1); }
        const M = n(room);
        const w = ((Math.min(a, b) - 1) % M + M) % M;
        room.on[w] = keep; room.mt[w] = mt; room.ni[w] = ni;
        changed = true;
        break;
      }
    }
  }
}

// ---------- niches ----------
export const NICHE = { margin: 0.1, gap: 0.1, minW: 0.3, maxW: 4, minD: 0.05, w: 1, step: 0.05 };

// Geometry of niche q in wall i: the two points where it leaves the wall (a, b), its arc as
// points from a to b, radius, centre and length of the arc.
export function nicheGeom(room, i, q, steps = 24) {
  const s = at(room, i), d = dir(room, i), inn = inward(room, i), out = { x: -inn.x, y: -inn.y };
  const L = wallLen(room, i), c = q.t * L, hw = q.w / 2;
  const sag = Math.min(q.d, hw);
  const r = (hw * hw + sag * sag) / (2 * sag);
  const mid = { x: s.x + d.x * c, y: s.y + d.y * c };
  const ctr = { x: mid.x + out.x * (sag - r), y: mid.y + out.y * (sag - r) };
  const th = Math.asin(Math.min(1, hw / r));
  const pts = [];
  for (let k = 0; k <= steps; k++) {
    const f = -th + (2 * th * k) / steps;
    pts.push({ x: ctr.x + r * (out.x * Math.cos(f) + d.x * Math.sin(f)), y: ctr.y + r * (out.y * Math.cos(f) + d.y * Math.sin(f)) });
  }
  return { a: pts[0], b: pts[steps], apex: { x: mid.x + out.x * sag, y: mid.y + out.y * sag }, mid, ctr, r, th, pts, len: 2 * th * r, out, d };
}

// Room on wall i for a niche of width w: the centre position (t) of the widest free gap, or null.
export function nicheSpot(room, i, w) {
  const L = wallLen(room, i), m = NICHE.margin, g = NICHE.gap;
  const taken = room.ni[mod(room, i)].map((q) => [q.t * L - q.w / 2 - g, q.t * L + q.w / 2 + g]).sort((x, y) => x[0] - y[0]);
  let from = m, best = null;
  for (const [a, b] of [...taken, [L - m, L - m]]) {
    const free = a - from;
    if (free >= w - EPS && (!best || free > best.free)) best = { free, c: from + free / 2 };
    from = Math.max(from, b);
  }
  return best ? best.c / L : null;
}

export function addNiche(room, i, w = NICHE.w) {
  const idx = mod(room, i);
  const L = wallLen(room, idx);
  let ww = Math.min(w, L - 2 * NICHE.margin);
  if (ww < NICHE.minW) return -1;
  let t = nicheSpot(room, idx, ww);
  while (t == null && ww > NICHE.minW + EPS) { ww = Math.max(NICHE.minW, ww - 0.1); t = nicheSpot(room, idx, ww); }
  if (t == null) return -1;
  ww = r2(ww);
  room.ni[idx].push({ t, w: ww, d: r2(ww / 2) });
  room.ni[idx].sort((x, y) => x.t - y.t);
  return room.ni[idx].findIndex((q) => q.t === t);
}

// After a wall got shorter or longer: keep the niches inside their walls (they slide along it).
export function fitNiches(room) {
  for (let i = 0; i < n(room); i++) {
    const list = room.ni[i];
    if (!list.length) continue;
    const L = wallLen(room, i), m = NICHE.margin, g = NICHE.gap;
    list.sort((x, y) => x.t - y.t);
    const c = list.map((q) => q.t * L);
    for (let k = 0; k < list.length; k++) {
      const lo = k ? c[k - 1] + list[k - 1].w / 2 + g + list[k].w / 2 : m + list[k].w / 2;
      if (c[k] < lo) c[k] = lo;
    }
    for (let k = list.length - 1; k >= 0; k--) {
      const hi = k < list.length - 1 ? c[k + 1] - list[k + 1].w / 2 - g - list[k].w / 2 : L - m - list[k].w / 2;
      if (c[k] > hi) c[k] = hi;
    }
    list.forEach((q, k) => { q.t = L > EPS ? c[k] / L : 0.5; });
  }
}

// Corners where both walls have cornice: inner (the room's ordinary corners) and outer
// (corners that stick out into the room, e.g. at a niche or a chimney breast).
export function corners(room) {
  const out = [];
  const sgn = turn(room);
  for (let k = 0; k < n(room); k++) {
    if (wallLen(room, k - 1) < 0.02 || wallLen(room, k) < 0.02) continue;
    const a = dir2(room, k - 1), b = dir2(room, k);
    const cross = a.x * b.y - a.y * b.x;
    if (Math.abs(cross) < 1e-9) continue;
    const inner = Math.sign(cross) === sgn;
    out.push({ k, inner, both: room.on[mod(room, k - 1)] && room.on[k] });
  }
  return out;
}

// Totals for the request. pieceM: length of one piece (1.2 m). mount0: the design's mounting
// type, for walls that do not have their own.
export function totals(room, pieceM = 1.2, mount0 = 'standard') {
  let straight = 0, curved = 0, pieces = 0, niches = 0;
  const walls = [];
  const byMount = {};
  let letter = 0;
  for (let i = 0; i < n(room); i++) {
    const L = wallLen(room, i);
    if (L < 0.02) continue;
    const name = String.fromCharCode(65 + (letter++ % 26));
    const ni = room.ni[i].map((q) => ({ w: q.w, d: q.d, len: nicheGeom(room, i, q, 8).len }));
    const st = L - ni.reduce((s, q) => s + q.w, 0);
    const cu = ni.reduce((s, q) => s + q.len, 0);
    const on = room.on[i];
    const mt = room.mt[i] || mount0;
    // straight pieces per wall; each niche's bent cornice counted on its own
    const p = on ? Math.ceil(st / pieceM - 1e-9) + ni.reduce((s, q) => s + Math.ceil(q.len / pieceM - 1e-9), 0) : 0;
    walls.push({ i, name, L, on, mt, own: !!room.mt[i], niches: ni, pieces: p });
    if (on) {
      straight += st; curved += cu; pieces += p; niches += ni.length;
      byMount[mt] = (byMount[mt] || 0) + st + cu;
    }
  }
  const cs = corners(room).filter((c) => c.both);
  // where a niche leaves the wall, the cornice turns away from the room: an outer corner
  return { metres: straight + curved, straight, curved, pieces, walls, niches, byMount, inner: cs.filter((c) => c.inner).length, outer: cs.filter((c) => !c.inner).length + 2 * niches };
}

// Letter for wall i (zero-length walls are skipped), or ''.
export function wallName(room, i) {
  let letter = 0;
  for (let k = 0; k < n(room); k++) {
    if (wallLen(room, k) < 0.02) continue;
    if (k === i) return String.fromCharCode(65 + (letter % 26));
    letter++;
  }
  return '';
}

export function bounds(room) {
  const xs = room.verts.map((v) => v.x), ys = room.verts.map((v) => v.y);
  for (let i = 0; i < n(room); i++) for (const q of room.ni[i] || []) { const a = nicheGeom(room, i, q, 2).apex; xs.push(a.x); ys.push(a.y); }
  return { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) };
}

// ---------- what a real room can be ----------
export const ROOM_RULES = { minWall: 0.3, minGap: 0.3, minSize: 1, maxSize: 25 };

function segGap(a, b, c, d) {
  // distance between segments ab and cd (0 when they cross)
  const cross = (p, q, r) => (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x);
  const d1 = cross(a, b, c), d2 = cross(a, b, d), d3 = cross(c, d, a), d4 = cross(c, d, b);
  if (((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0))) return 0;
  const ps = (p, u, v) => { const dx = v.x - u.x, dy = v.y - u.y, l2 = dx * dx + dy * dy; const t = l2 ? Math.max(0, Math.min(1, ((p.x - u.x) * dx + (p.y - u.y) * dy) / l2)) : 0; return Math.hypot(p.x - u.x - dx * t, p.y - u.y - dy * t); };
  return Math.min(ps(a, c, d), ps(b, c, d), ps(c, a, b), ps(d, a, b));
}

// Niches must sit inside their wall, apart from each other, and must not run into another wall.
function nicheProblem(room) {
  const N = n(room), m = NICHE.margin, g = NICHE.gap;
  for (let i = 0; i < N; i++) {
    const list = room.ni[i];
    if (!list.length) continue;
    const L = wallLen(room, i);
    const s = [...list].sort((x, y) => x.t - y.t);
    for (let k = 0; k < s.length; k++) {
      const q = s[k], c = q.t * L;
      if (q.w < NICHE.minW - EPS || q.d < NICHE.minD - EPS || q.d > q.w / 2 + EPS) return 'niche';
      if (c - q.w / 2 < m - 1e-3 || c + q.w / 2 > L - m + 1e-3) return 'niche';
      if (k && s[k - 1].t * L + s[k - 1].w / 2 + g > c - q.w / 2 + 1e-3) return 'niche';
      const G = nicheGeom(room, i, q, 12);
      for (let j = 0; j < N; j++) {
        if (j === i || wallLen(room, j) < 0.02) continue;
        for (let p = 1; p < G.pts.length; p++) if (segGap(G.pts[p - 1], G.pts[p], at(room, j), at(room, j + 1)) < NICHE.gap - EPS) return 'niche';
      }
    }
  }
  return '';
}

// What is wrong with the room, or ''. prev: the room before this change, so that walls that
// only grow (a new niche starting at zero) are fine and only shrinking below the minimum counts.
export function roomProblem(room, prev = null) {
  const N = n(room), R = ROOM_RULES;
  // turned inside out (a corner dragged right through the room) is not a room
  if (prev && Math.sign(signedArea(room)) !== Math.sign(signedArea(prev))) return 'cross';
  const b = bounds(room);
  if (b.x1 - b.x0 < R.minSize - EPS || b.y1 - b.y0 < R.minSize - EPS || b.x1 - b.x0 > R.maxSize + EPS || b.y1 - b.y0 > R.maxSize + EPS) return 'size';
  const real = [];
  for (let i = 0; i < N; i++) {
    const L = wallLen(room, i);
    if (L < 0.02) continue;
    if (L < R.minWall - EPS && (!prev || n(prev) !== N || L < wallLen(prev, i) - EPS)) return 'short';
    real.push(i);
  }
  // walls that are not neighbours (a zero-length wall in between still makes them neighbours).
  // Second neighbours are skipped too: they are parallel and joined by the wall between them, so
  // their gap is that wall's length, which the "short" rule already checks (and a new step
  // starts at 0 cm and has to be allowed to grow).
  const next = (i) => { let k = i + 1; while (wallLen(room, k) < 0.02 && k < i + N) k++; return ((k % N) + N) % N; };
  for (let x = 0; x < real.length; x++) {
    for (let y = x + 1; y < real.length; y++) {
      const i = real[x], j = real[y];
      if (next(i) === j || next(j) === i || next(next(i)) === j || next(next(j)) === i) continue;
      if (segGap(at(room, i), at(room, i + 1), at(room, j), at(room, j + 1)) < R.minGap - EPS) return 'cross';
    }
  }
  return nicheProblem(room);
}
