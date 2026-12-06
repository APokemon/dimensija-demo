// Switching an expert-mode (free) design back to simple-mode elements while keeping the profile.
// The face is turned into elements (sketch.js faceToBlocks), the two outlines are compared, and
// ornaments move from their segment to the element that has the same straight face.

import { faceToBlocks, curveGap } from './sketch.js';
import { buildFace } from './blocks.js';
import { faceToAbs, samplePath } from './geometry.js';

const outline = (face) => samplePath(faceToAbs(face), 0.5).pts;

// The largest gap (mm) between two faces.
export function faceDeviation(a, b) { return curveGap(outline(a), outline(b)); }

// Ornament anchored to free-mode segment `seg` → id of the element with the same straight face.
function ornamentElement(freeFace, blocks, seg) {
  const fa = faceToAbs(freeFace)[seg];
  if (!fa || fa.type !== 'line') return null;
  const ba = faceToAbs(buildFace(blocks));
  const near = (p, q) => Math.hypot(p.x - q.x, p.y - q.y) < 0.6;
  const onSeg = (p, s) => {
    const dx = s.p1.x - s.p0.x, dy = s.p1.y - s.p0.y, l2 = dx * dx + dy * dy;
    if (!l2) return false;
    const t = ((p.x - s.p0.x) * dx + (p.y - s.p0.y) * dy) / l2;
    return t > -0.02 && t < 1.02 && Math.abs((p.x - s.p0.x) * dy - (p.y - s.p0.y) * dx) / Math.sqrt(l2) < 0.6;
  };
  const hit = ba.find((s) => s.type === 'line' && ((near(s.p0, fa.p0) && near(s.p1, fa.p1)) || (onSeg(fa.p0, s) && onSeg(fa.p1, s))));
  return hit && blocks[hit.el] ? blocks[hit.el].id : null;
}

// The simple version of a free design: { design, dev } (dev in mm), or null when it cannot be made.
// `before` is the simple design the person switched from; when the face is still exactly the one
// it was converted to (`freeAt`), its elements come back unchanged.
export function toSimpleDesign(design, { before = null, freeAt = null } = {}) {
  if (!design.face || !design.face.segs.length) return null;
  let blocks;
  if (before && freeAt && JSON.stringify(design.face) === freeAt) blocks = structuredClone(before.blocks);
  else blocks = faceToBlocks(design.face);
  if (!blocks || !blocks.length) return null;
  const out = structuredClone(design);
  out.mode = 'block';
  out.blocks = blocks;
  delete out.face;
  out.ornaments = (design.ornaments || []).map((o) => {
    const n = { ...o, el: ornamentElement(design.face, blocks, o.seg) };
    delete n.seg;
    return n;
  });
  return { design: out, dev: faceDeviation(design.face, buildFace(blocks)) };
}

// Two outlines on top of each other, for the question when they differ: the expert profile solid,
// the simple version dashed.
export function compareSvg(freeFace, blockFace) {
  const a = outline(freeFace), b = outline(blockFace);
  const all = [...a, ...b];
  const x1 = Math.max(...all.map((p) => p.x)), y1 = Math.max(...all.map((p) => p.y));
  const pad = 6, W = x1 + 2 * pad, H = y1 + 2 * pad;
  const d = (P) => 'M' + P.map((p) => `${(p.x + pad).toFixed(1)} ${(p.y + pad).toFixed(1)}`).join('L');
  return `<svg class="mode-cmp" viewBox="0 0 ${W.toFixed(1)} ${H.toFixed(1)}" aria-hidden="true">
    <path d="M${pad} ${H}V${pad}H${W}" fill="none" stroke="#b9b1a6" stroke-width="${(W / 150).toFixed(2)}"/>
    <path d="${d(a)}" fill="none" stroke="#2a2520" stroke-width="${(W / 110).toFixed(2)}" stroke-linejoin="round"/>
    <path d="${d(b)}" fill="none" stroke="#d9573e" stroke-width="${(W / 110).toFixed(2)}" stroke-dasharray="${(W / 50).toFixed(1)} ${(W / 80).toFixed(1)}" stroke-linejoin="round"/></svg>`;
}
