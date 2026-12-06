// Block-mode elements. A profile face is a sequence of elements running from the
// bottom of the wall contact (0, H) towards the ceiling (D, 0). Each element moves
// w millimetres away from the wall and h millimetres up.

import { KAPPA, add, mul, v } from './geometry.js';

export const ELEMENT_TYPES = {
  hflat:   { params: ['w'],             defaults: { w: 8, h: 0 },             ranges: { w: [1, 80] } },
  vflat:   { params: ['h'],             defaults: { w: 0, h: 8 },             ranges: { h: [1, 80] } },
  chamfer: { params: ['w', 'h'],        defaults: { w: 12, h: 12 },           ranges: { w: [1, 120], h: [1, 120] } },
  cove:    { params: ['w', 'h'],        defaults: { w: 25, h: 25 },           ranges: { w: [3, 160], h: [3, 160] } },
  ovolo:   { params: ['w', 'h'],        defaults: { w: 15, h: 15 },           ranges: { w: [3, 160], h: [3, 160] } },
  bead:    { params: ['w', 'h', 'b'],   defaults: { w: 0, h: 12, b: 5 },      ranges: { w: [0, 60], h: [0, 60], b: [2, 20] } },
  groove:  { params: ['w', 'h', 'b'],   defaults: { w: 0, h: 10, b: 4 },      ranges: { w: [0, 60], h: [0, 60], b: [2, 15] } },
  ogee:    { params: ['w', 'h', 's', 'flip'], defaults: { w: 40, h: 40, s: 0.7, flip: false }, ranges: { w: [5, 160], h: [5, 160], s: [0.3, 1] } },
  // square versions: a box that sticks out (sbead) or is cut in (sgroove), b deep, on the w × h run
  sbead:   { params: ['w', 'h', 'b'],   defaults: { w: 0, h: 12, b: 6 },      ranges: { w: [0, 60], h: [0, 80], b: [2, 40] } },
  sgroove: { params: ['w', 'h', 'b'],   defaults: { w: 0, h: 10, b: 5 },      ranges: { w: [0, 60], h: [0, 80], b: [2, 40] } },
};

export const ELEMENT_ORDER = ['hflat', 'vflat', 'chamfer', 'cove', 'ovolo', 'bead', 'groove', 'sbead', 'sgroove', 'ogee'];

let uid = 1;
export const newId = () => 'e' + Date.now().toString(36) + (uid++).toString(36);

export function makeElement(type, overrides = {}) {
  const def = ELEMENT_TYPES[type];
  return { id: newId(), type, w: 0, h: 0, ...def.defaults, ...overrides };
}

export function blockTotals(elements) {
  let w = 0, h = 0;
  for (const e of elements) { w += e.w || 0; h += e.h || 0; }
  return { w, h };
}

// Segments of one element starting at point a. Returns [{type, to, c1, c2}].
function elementSegs(e, a) {
  const w = e.w || 0, h = e.h || 0;
  const b = v(a.x + w, a.y - h);
  switch (e.type) {
    case 'hflat': case 'vflat': case 'chamfer':
      return [{ type: 'line', to: b }];
    case 'cove':
      return [{ type: 'cubic', c1: v(a.x, a.y - KAPPA * h), c2: v(b.x - KAPPA * w, b.y), to: b }];
    case 'ovolo':
      return [{ type: 'cubic', c1: v(a.x + KAPPA * w, a.y), c2: v(b.x, b.y + KAPPA * h), to: b }];
    case 'ogee': {
      const s = e.s ?? 0.7;
      if (e.flip) return [{ type: 'cubic', c1: v(a.x, a.y - s * h), c2: v(b.x, b.y + s * h), to: b }];
      return [{ type: 'cubic', c1: v(a.x + s * w, a.y), c2: v(b.x - s * w, b.y), to: b }];
    }
    case 'sbead': case 'sgroove': {
      const L = Math.hypot(w, h);
      if (L < 0.5) return [{ type: 'line', to: b }];
      const n = v(h / L, w / L);           // outward, away from the material
      const o = mul(n, (e.b || 0) * (e.type === 'sgroove' ? -1 : 1));
      return [{ type: 'line', to: add(a, o) }, { type: 'line', to: add(b, o) }, { type: 'line', to: b }];
    }
    case 'bead': case 'groove': {
      const L = Math.hypot(w, h);
      if (L < 0.5) return [{ type: 'line', to: b }];
      const d = v(w / L, -h / L);          // along the chord
      const n = v(h / L, w / L);           // outward, away from the material
      const bulge = (e.b || 0) * (e.type === 'groove' ? -1 : 1);
      const half = L / 2;
      const mid = add(add(a, mul(d, half)), mul(n, bulge));
      return [
        { type: 'cubic', c1: add(a, mul(n, bulge * KAPPA)), c2: add(mid, mul(d, -half * KAPPA)), to: mid },
        { type: 'cubic', c1: add(mid, mul(d, half * KAPPA)), c2: add(b, mul(n, bulge * KAPPA)), to: b },
      ];
    }
  }
  return [{ type: 'line', to: b }];
}

// Build the face {start, segs} from block elements. Each seg carries `el` (element index).
export function buildFace(elements) {
  const { h: H } = blockTotals(elements);
  const start = v(0, H);
  let cur = start;
  const segs = [];
  elements.forEach((e, i) => {
    if ((e.w || 0) === 0 && (e.h || 0) === 0) return;
    for (const s of elementSegs(e, cur)) { segs.push({ ...s, el: i }); cur = s.to; }
  });
  return { start, segs };
}

// Scale all element heights (or depths) so that the total becomes `target`.
export function scaleElements(elements, axis, target) {
  const tot = blockTotals(elements)[axis];
  if (tot <= 0) return elements;
  const f = target / tot;
  return elements.map((e) => {
    const n = { ...e, [axis]: +(e[axis] * f).toFixed(2) };
    if (e.type === 'bead' || e.type === 'groove') n.b = +(e.b * Math.sqrt(f)).toFixed(2);
    if (e.type === 'sbead' || e.type === 'sgroove') n.b = +(e.b * f).toFixed(2);
    return n;
  });
}
