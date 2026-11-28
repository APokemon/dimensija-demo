// Production limit checks. Returns friendly warnings with a location to highlight.

import { cubicRadius, segPoint, raySeg, round, dist, polyArea } from './geometry.js';

export function validate(design, prof, L) {
  const W = [];
  const push = (key, params, at = null, path = null, el = null) => W.push({ key, params, at, path, el });

  if (prof.H < L.heightMm.min - 0.05 || prof.H > L.heightMm.max + 0.05)
    push('warn.height', { min: L.heightMm.min, max: L.heightMm.max, v: round(prof.H) }, { x: 0, y: prof.H / 2 });
  if (prof.D < L.depthMm.min - 0.05 || prof.D > L.depthMm.max + 0.05)
    push('warn.depth', { min: L.depthMm.min, max: L.depthMm.max, v: round(prof.D) }, { x: prof.D / 2, y: 0 });

  // Small details: very short straight pieces and very tight curves on the visible face.
  const smallSpots = [];
  prof.abs.forEach((seg, i) => {
    if (seg.type === 'line') {
      const l = dist(seg.p0, seg.p1);
      if (l > 0.05 && l < L.minDetailMm - 0.05) smallSpots.push({ key: 'warn.detail', v: l, at: segPoint(seg, 0.5), el: seg.el });
    } else {
      let minR = Infinity, at = null;
      for (let k = 0; k <= 40; k++) {
        const r = cubicRadius(seg, k / 40);
        if (r < minR) { minR = r; at = segPoint(seg, k / 40); }
      }
      if (minR < L.minDetailMm - 0.05) smallSpots.push({ key: 'warn.radius', v: minR, at, el: seg.el });
    }
  });
  smallSpots.slice(0, 3).forEach((s) => push(s.key, { v: round(s.v), min: L.minDetailMm }, s.at, null, s.el));

  // Material thickness.
  const hollow = design.mounting.type === 'led' || design.back.hollow;
  if (hollow && design.back.thickness < L.minThicknessMm - 0.05) {
    const mid = prof.facePts[Math.floor(prof.facePts.length / 2)];
    push('warn.hollowThickness', { v: round(design.back.thickness), min: L.minThicknessMm }, mid);
  } else {
    thinSpots(prof.material, L.minThicknessMm).slice(0, 3)
      .forEach((s) => push('warn.thickness', { v: round(s.min), min: L.minThicknessMm }, s.at, s.path));
  }

  // Glue surfaces.
  if (prof.wallContact < L.minGlueWallMm - 0.05)
    push('warn.glueWall', { v: round(prof.wallContact), min: L.minGlueWallMm }, { x: 0, y: prof.face.start.y - 4 });
  if (!prof.led && prof.ceilContact < L.minGlueCeilingMm - 0.05)
    push('warn.glueCeil', { v: round(prof.ceilContact), min: L.minGlueCeilingMm }, { x: prof.D - 4, y: 0 });

  // LED version.
  if (prof.led) {
    const g = design.mounting.ledGap;
    if (g < L.ledGapMm.min || g > L.ledGapMm.max)
      push('warn.ledGap', { min: L.ledGapMm.min, max: L.ledGapMm.max, v: round(g) }, { x: 0, y: -g / 2 });
    if (prof.channelWidth <= 0.5) push('warn.ledNoChannel', {}, { x: prof.D / 2, y: 0 });
    else if (prof.channelWidth < L.minLedChannelMm - 0.05)
      push('warn.ledChannel', { v: round(prof.channelWidth), min: L.minLedChannelMm }, { x: (prof.channel[0] + prof.channel[1]) / 2, y: 0 });
  }

  // Ornament bands whose straight face is gone (element removed or turned into a curve).
  (prof.ornaments || []).forEach((pl) => { if (!pl.ok) push('warn.ornNoFace', { n: pl.i + 1 }, { x: prof.D / 2, y: prof.H / 2 }); });
  return W;
}

// Find places where the material is thinner than `limit` by casting rays inward
// from points along the outline.
function thinSpots(rings, limit) {
  const edges = [];
  rings.forEach((r, ri) => r.forEach((p, i) => edges.push({ a: p, b: r[(i + 1) % r.length], ri, i })));
  const spots = [];
  rings.forEach((r, ri) => {
    const n = r.length;
    if (Math.abs(polyArea(r)) < 1) return;
    let run = null;
    const close = () => { if (run && run.len >= 1.5) spots.push(run); run = null; };
    const dirAt = (i) => {
      const a = r[(i + n) % n], b = r[(i + 1 + n) % n];
      const l = dist(a, b) || 1;
      return { x: (b.x - a.x) / l, y: (b.y - a.y) / l };
    };
    const sharp = (i) => { // turn at vertex i sharper than ~25 degrees
      const p = dirAt(i - 1), q = dirAt(i);
      return p.x * q.x + p.y * q.y < 0.9;
    };
    for (let i = 0; i < n; i++) {
      const a = r[i], b = r[(i + 1) % n];
      const L = dist(a, b);
      if (L < 1e-6) continue;
      const d = { x: (b.x - a.x) / L, y: (b.y - a.y) / L };
      const inward = { x: -d.y, y: d.x }; // outward is (dy, -dx) for positive rings
      const sA = sharp(i), sB = sharp(i + 1);
      const steps = Math.max(1, Math.floor(L / 1));
      for (let k = 0; k < steps; k++) {
        const t = (k + 0.5) / steps;
        // skip samples right next to a sharp corner
        if ((sA && t * L < 1.2) || (sB && (1 - t) * L < 1.2)) continue;
        const o = { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
        let best = Infinity;
        for (const e of edges) {
          if (e.ri === ri && e.i === i) continue;
          const h = raySeg(o, inward, e.a, e.b);
          if (h < best) best = h;
        }
        if (best < limit - 0.3) {
          const hit = { x: o.x + inward.x * best, y: o.y + inward.y * best };
          if (!run) run = { min: best, at: o, path: [], len: 0 };
          run.len += L / steps;
          if (best < run.min) { run.min = best; run.at = { x: (o.x + hit.x) / 2, y: (o.y + hit.y) / 2 }; }
          run.path.push(o);
        } else close();
      }
    }
    close();
  });
  spots.sort((a, b) => a.min - b.min);
  return spots;
}
