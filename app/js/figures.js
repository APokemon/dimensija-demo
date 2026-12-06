// Live production figures while designing: how many pieces one block of material gives,
// how many metres of cornice that is, and an indicative price per metre.
// The arranging (nest) takes ~0.1 s, so results are cached per outline and the caller
// runs this a moment after the person stops editing.

import { pieceOutline, nest } from './cutfile.js';

export function makeFigures(production, shop) {
  const cache = new Map();
  const mat = production.materials[0];

  const priceFor = (count, led) => {
    if (!shop || !shop.showPrice || !count) return null;
    const mPerBlock = (count * mat.length) / 1000;
    const raw = ((shop.blockMaterial + shop.cuttingPerBlock) / mPerBlock + shop.finishPerM + (led ? shop.ledExtraPerM : 0)) * shop.markup;
    const step = shop.roundTo || 0.5;
    return Math.ceil(raw / step) * step;
  };

  return {
    material: mat,
    // Returns { ok, count, metresPerBlock, pricePerM, reason } for the profile.
    compute(prof) {
      const { ring } = pieceOutline(prof);
      if (!ring) return { ok: false, reason: 'none' };
      const key = ring.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ') + (prof.led ? '|led' : '');
      let res = cache.get(key);
      if (!res) {
        const n = nest(ring, mat, { ...production, quick: true }); // the production files use the full search
        res = n.ok
          ? { ok: true, count: n.count, metresPerBlock: (n.count * mat.length) / 1000, pricePerM: priceFor(n.count, prof.led) }
          : { ok: false, reason: n.reason };
        if (cache.size > 200) cache.clear();
        cache.set(key, res);
      }
      return res;
    },
    // For an order of `metres`: pieces (one per block length), blocks and total price.
    order(fig, metres) {
      if (!fig || !fig.ok || !(metres > 0)) return null;
      const pieceM = mat.length / 1000;
      const pieces = Math.ceil(metres / pieceM - 1e-9);
      const blocks = Math.ceil(pieces / fig.count);
      const total = fig.pricePerM != null ? Math.round(fig.pricePerM * pieces * pieceM) : null;
      return { pieces, pieceM, blocks, total };
    },
  };
}
