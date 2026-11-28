// One-tap fixes for production warnings. For each warning we try a few small changes on a
// copy of the design and keep the first one that removes that warning without adding new
// ones. Warnings with no working fix get the "let our craftsman check it" route instead.

import { computeProfile } from './profile.js';
import { validate } from './validate.js';
import { scaleElements } from './blocks.js';
import * as FE from './freeedit.js';

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

function setTotal(d, axis, val) {
  if (d.mode === 'block') d.blocks = scaleElements(d.blocks, axis, val);
  else FE.scaleFace(d.face, axis, val);
}

function candidates(w, d, prof, L) {
  const c = [];
  const hollow = d.mounting.type === 'led' || d.back.hollow;
  switch (w.key) {
    case 'warn.height':
      c.push((x) => setTotal(x, 'h', clamp(prof.H, L.heightMm.min, L.heightMm.max)));
      break;
    case 'warn.depth':
      c.push((x) => setTotal(x, 'w', clamp(prof.D, L.depthMm.min, L.depthMm.max)));
      break;
    case 'warn.hollowThickness':
      c.push((x) => { x.back.thickness = L.minThicknessMm; });
      break;
    case 'warn.thickness':
      if (hollow) for (const add of [1, 3, 6]) c.push((x) => { x.back.thickness = Math.max(x.back.thickness, L.minThicknessMm) + add; });
      break;
    case 'warn.glueWall':
      if (hollow) for (const v of [L.minGlueWallMm + 1, L.minGlueWallMm + 5, L.minGlueWallMm + 12]) c.push((x) => { x.back.wallGlue = Math.max(x.back.wallGlue, v); });
      break;
    case 'warn.glueCeil':
      if (hollow) for (const v of [L.minGlueCeilingMm + 1, L.minGlueCeilingMm + 5, L.minGlueCeilingMm + 12]) c.push((x) => { x.back.ceilGlue = Math.max(x.back.ceilGlue, v); });
      break;
    case 'warn.ledGap':
      c.push((x) => { x.mounting.ledGap = clamp(x.mounting.ledGap, L.ledGapMm.min, L.ledGapMm.max); });
      break;
    case 'warn.ledChannel': case 'warn.ledNoChannel':
      for (const k of [5, 10, 20, 35]) c.push((x) => { x.back.ceilGlue = Math.max(L.minGlueCeilingMm, x.back.ceilGlue - k); x.back.thickness = Math.max(L.minThicknessMm, Math.min(x.back.thickness, L.minThicknessMm + 2)); });
      break;
    case 'warn.detail': case 'warn.radius':
      // make the too-small element just big enough
      if (d.mode === 'block' && w.el != null && d.blocks[w.el]) {
        const need = (L.minDetailMm / Math.max(0.3, w.params.v)) * 1.08;
        for (const f of [need, need * 1.5]) {
          c.push((x) => {
            const e = x.blocks[w.el];
            if (e.w) e.w = +(e.w * f).toFixed(2);
            if (e.h) e.h = +(e.h * f).toFixed(2);
          });
        }
      }
      break;
  }
  return c;
}

// Some warnings hide others while they are present: the thin-spot check only runs once the
// hollow back is thick enough, so fixing that may reveal thin spots that were there all along.
const HIDES = { 'warn.hollowThickness': ['warn.thickness'] };

// Returns, for each warning, a function that applies the fix to a design (or null).
// A fix counts when it removes this warning and no other kind of warning gets more frequent.
export function findFixes(design, prof, warnings, L) {
  const count = (ws, key) => ws.filter((x) => x.key === key).length;
  return warnings.map((w) => {
    const before = count(warnings, w.key);
    const hidden = HIDES[w.key] || [];
    for (const apply of candidates(w, design, prof, L)) {
      const d = structuredClone(design);
      apply(d);
      const ws = validate(d, computeProfile(d), L);
      if (count(ws, w.key) >= before) continue;
      const keys = new Set(ws.map((x) => x.key));
      const worse = [...keys].some((k) => k !== w.key && !hidden.includes(k) && count(ws, k) > count(warnings, k));
      if (!worse) return apply;
    }
    return null;
  });
}

