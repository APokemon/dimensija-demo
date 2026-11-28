// Room plan for the room calculator: a floor plan seen from above, in metres.
// Walls are always at right angles (horizontal or vertical) and alternate between the two,
// going round the room clockwise. It starts as a rectangle; tapping a wall adds a corner
// there (two points on the same spot), and dragging that corner makes an L, a U or a niche.

const EPS = 1e-6;
const KEY = 'dimensija.designer.room.v1';

export function newRoom() {
  return { verts: [{ x: 0, y: 0 }, { x: 5, y: 0 }, { x: 5, y: 4 }, { x: 0, y: 4 }], on: [true, true, true, true] };
}

export function loadRoom() {
  try {
    const r = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (r && Array.isArray(r.verts) && r.verts.length >= 4 && r.verts.length % 2 === 0 && r.on.length === r.verts.length) return r;
  } catch { /* ignore */ }
  return newRoom();
}
export function saveRoom(room) { try { localStorage.setItem(KEY, JSON.stringify(room)); } catch { /* ignore */ } }

const n = (room) => room.verts.length;
const at = (room, i) => room.verts[((i % n(room)) + n(room)) % n(room)];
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

// Tapping wall i at point p adds a corner there: two new points on the same spot, joined by
// a zero-length wall at right angles. Returns the index of the first new point.
export function addCorner(room, i, p) {
  const a = at(room, i), b = at(room, i + 1);
  const t = Math.min(0.92, Math.max(0.08, isHoriz(room, i) ? (p.x - a.x) / ((b.x - a.x) || 1) : (p.y - a.y) / ((b.y - a.y) || 1)));
  const q = { x: r2(a.x + (b.x - a.x) * t), y: r2(a.y + (b.y - a.y) * t) };
  const idx = ((i % n(room)) + n(room)) % n(room);
  room.verts.splice(idx + 1, 0, { ...q }, { ...q });
  room.on.splice(idx + 1, 0, room.on[idx], room.on[idx]);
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
        const a = ((i % N) + N) % N, b = (a + 1) % N;
        // drop the two ends of the zero-length wall; the walls before and after now meet
        const keep = room.on[(a - 1 + N) % N] || room.on[b];
        const idx = [a, b].sort((x, y) => y - x);
        for (const k of idx) { room.verts.splice(k, 1); room.on.splice(k, 1); }
        const M = n(room);
        room.on[((Math.min(a, b) - 1) % M + M) % M] = keep;
        changed = true;
        break;
      }
    }
  }
}

// Corners where both walls have cornice: inner (the room's ordinary corners) and outer
// (corners that stick out into the room, e.g. at a niche or a chimney breast).
export function corners(room) {
  const out = [];
  const sgn = Math.sign(signedArea(room)) || 1;
  for (let k = 0; k < n(room); k++) {
    if (wallLen(room, k - 1) < 0.02 || wallLen(room, k) < 0.02) continue;
    const a = dir2(room, k - 1), b = dir2(room, k);
    const cross = a.x * b.y - a.y * b.x;
    if (Math.abs(cross) < 1e-9) continue;
    const inner = Math.sign(cross) === sgn;
    out.push({ k, inner, both: room.on[((k - 1) % n(room) + n(room)) % n(room)] && room.on[k] });
  }
  return out;
}

// Totals for the request. pieceM: length of one piece (1.2 m).
export function totals(room, pieceM = 1.2) {
  let metres = 0, pieces = 0;
  const walls = [];
  let letter = 0;
  for (let i = 0; i < n(room); i++) {
    const L = wallLen(room, i);
    if (L < 0.02) continue;
    const name = String.fromCharCode(65 + (letter++ % 26));
    const p = room.on[i] ? Math.ceil(L / pieceM - 1e-9) : 0;
    walls.push({ i, name, L, on: room.on[i], pieces: p });
    if (room.on[i]) { metres += L; pieces += p; }
  }
  const cs = corners(room).filter((c) => c.both);
  return { metres, pieces, walls, inner: cs.filter((c) => c.inner).length, outer: cs.filter((c) => !c.inner).length };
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
  return { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) };
}
