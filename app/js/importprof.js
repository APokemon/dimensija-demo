// Import of existing profile drawings: PDF (vector drawings, e.g. the catalogue's CAD sheets),
// SVG (as exported from CorelDRAW), PLT (the cutting machine's HPGL files) and DXF. Every closed outline is a candidate; for the chosen one we
// find the two straight, perpendicular edges that touch the wall and the ceiling, turn the
// outline into design coordinates (x from the wall, y down from the ceiling), and make the
// front side between them an editable free-mode face.

import { polylineToSegs } from './fitcurve.js';

const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const sub = (a, b) => ({ x: a.x - b.x, y: a.y - b.y });
const dot = (a, b) => a.x * b.x + a.y * b.y;
const unit = (a) => { const l = Math.hypot(a.x, a.y) || 1; return { x: a.x / l, y: a.y / l }; };
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

function area(r) {
  let a = 0;
  for (let i = 0, n = r.length; i < n; i++) { const p = r[i], q = r[(i + 1) % n]; a += p.x * q.y - q.x * p.y; }
  return a / 2;
}
const perimeter = (r) => r.reduce((s, p, i) => s + dist(p, r[(i + 1) % r.length]), 0);

// ---------- SVG ----------

function parseLength(v) {
  const m = /^\s*([-+]?[\d.]+(?:e[-+]?\d+)?)\s*([a-z%]*)\s*$/i.exec(v || '');
  if (!m) return null;
  const n = parseFloat(m[1]);
  const mm = { mm: 1, cm: 10, in: 25.4, pt: 25.4 / 72, pc: 25.4 / 6, px: 25.4 / 96, '': 25.4 / 96 }[m[2].toLowerCase()];
  return mm === undefined ? null : n * mm;
}

const I = [1, 0, 0, 1, 0, 0];
const mmul = (m, n) => [m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1], m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3], m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5]];
const apply = (m, p) => ({ x: m[0] * p.x + m[2] * p.y + m[4], y: m[1] * p.x + m[3] * p.y + m[5] });

function parseTransform(s) {
  let m = I;
  const re = /(matrix|translate|scale|rotate|skewX|skewY)\s*\(([^)]*)\)/g;
  let t;
  while ((t = re.exec(s || ''))) {
    const a = t[2].split(/[\s,]+/).filter(Boolean).map(Number);
    let n = I;
    if (t[1] === 'matrix') n = a.slice(0, 6);
    else if (t[1] === 'translate') n = [1, 0, 0, 1, a[0] || 0, a[1] || 0];
    else if (t[1] === 'scale') n = [a[0], 0, 0, a[1] ?? a[0], 0, 0];
    else if (t[1] === 'rotate') {
      const r = ((a[0] || 0) * Math.PI) / 180, c = Math.cos(r), sn = Math.sin(r);
      n = [c, sn, -sn, c, 0, 0];
      if (a.length >= 3) n = mmul(mmul([1, 0, 0, 1, a[1], a[2]], n), [1, 0, 0, 1, -a[1], -a[2]]);
    } else if (t[1] === 'skewX') n = [1, 0, Math.tan((a[0] * Math.PI) / 180), 1, 0, 0];
    else if (t[1] === 'skewY') n = [1, Math.tan((a[0] * Math.PI) / 180), 0, 1, 0, 0];
    m = mmul(m, n);
  }
  return m;
}

function sampleCubic(p0, c1, c2, p3, out) {
  const n = Math.max(4, Math.min(64, Math.ceil((dist(p0, c1) + dist(c1, c2) + dist(c2, p3)) / 0.6)));
  for (let k = 1; k <= n; k++) {
    const t = k / n, s = 1 - t;
    out.push({ x: s * s * s * p0.x + 3 * s * s * t * c1.x + 3 * s * t * t * c2.x + t * t * t * p3.x, y: s * s * s * p0.y + 3 * s * s * t * c1.y + 3 * s * t * t * c2.y + t * t * t * p3.y });
  }
}

// SVG elliptical arc (endpoint form) as points.
function sampleArc(p0, rx, ry, phiDeg, large, sweep, p1, out) {
  if (!rx || !ry) { out.push(p1); return; }
  const phi = (phiDeg * Math.PI) / 180, cp = Math.cos(phi), sp = Math.sin(phi);
  const dx = (p0.x - p1.x) / 2, dy = (p0.y - p1.y) / 2;
  const x1 = cp * dx + sp * dy, y1 = -sp * dx + cp * dy;
  rx = Math.abs(rx); ry = Math.abs(ry);
  const lam = (x1 * x1) / (rx * rx) + (y1 * y1) / (ry * ry);
  if (lam > 1) { rx *= Math.sqrt(lam); ry *= Math.sqrt(lam); }
  const num = rx * rx * ry * ry - rx * rx * y1 * y1 - ry * ry * x1 * x1;
  const den = rx * rx * y1 * y1 + ry * ry * x1 * x1;
  let co = Math.sqrt(Math.max(0, num / den));
  if (large === sweep) co = -co;
  const cx1 = (co * rx * y1) / ry, cy1 = (-co * ry * x1) / rx;
  const cx = cp * cx1 - sp * cy1 + (p0.x + p1.x) / 2, cy = sp * cx1 + cp * cy1 + (p0.y + p1.y) / 2;
  const ang = (ux, uy, vx, vy) => Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy);
  const t1 = ang(1, 0, (x1 - cx1) / rx, (y1 - cy1) / ry);
  let dt = ang((x1 - cx1) / rx, (y1 - cy1) / ry, (-x1 - cx1) / rx, (-y1 - cy1) / ry);
  if (!sweep && dt > 0) dt -= 2 * Math.PI;
  if (sweep && dt < 0) dt += 2 * Math.PI;
  const n = Math.max(4, Math.ceil((Math.abs(dt) * Math.max(rx, ry)) / 0.6));
  for (let k = 1; k <= n; k++) {
    const t = t1 + (dt * k) / n;
    out.push({ x: cx + rx * Math.cos(t) * cp - ry * Math.sin(t) * sp, y: cy + rx * Math.cos(t) * sp + ry * Math.sin(t) * cp });
  }
}

// Path data → subpaths [{pts, closed}] (in the path's own units).
function pathToPolys(d) {
  const tok = (d || '').match(/[a-df-z]|[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/gi) || [];
  const polys = [];
  let i = 0, cmd = null, cur = { x: 0, y: 0 }, start = cur, poly = null, lastC = null, lastQ = null;
  const num = () => parseFloat(tok[i++]);
  const begin = (p) => { poly = { pts: [p], closed: false }; polys.push(poly); };
  while (i < tok.length) {
    if (/[a-z]/i.test(tok[i])) cmd = tok[i++];
    const rel = cmd === cmd.toLowerCase();
    const C = cmd.toUpperCase();
    const P = (x, y) => (rel ? { x: cur.x + x, y: cur.y + y } : { x, y });
    if (C === 'Z') { if (poly) { poly.closed = true; poly.pts.push({ ...start }); } cur = start; poly = null; lastC = lastQ = null; continue; }
    if (C === 'M') { const p = P(num(), num()); cur = start = p; begin(p); cmd = rel ? 'l' : 'L'; lastC = lastQ = null; continue; }
    if (!poly) begin(cur);
    if (C === 'L') { cur = P(num(), num()); poly.pts.push(cur); lastC = lastQ = null; }
    else if (C === 'H') { const x = num(); cur = { x: rel ? cur.x + x : x, y: cur.y }; poly.pts.push(cur); lastC = lastQ = null; }
    else if (C === 'V') { const y = num(); cur = { x: cur.x, y: rel ? cur.y + y : y }; poly.pts.push(cur); lastC = lastQ = null; }
    else if (C === 'C') { const c1 = P(num(), num()), c2 = P(num(), num()), p = P(num(), num()); sampleCubic(cur, c1, c2, p, poly.pts); lastC = c2; lastQ = null; cur = p; }
    else if (C === 'S') { const c1 = lastC ? { x: 2 * cur.x - lastC.x, y: 2 * cur.y - lastC.y } : cur; const c2 = P(num(), num()), p = P(num(), num()); sampleCubic(cur, c1, c2, p, poly.pts); lastC = c2; lastQ = null; cur = p; }
    else if (C === 'Q' || C === 'T') {
      const q = C === 'Q' ? P(num(), num()) : (lastQ ? { x: 2 * cur.x - lastQ.x, y: 2 * cur.y - lastQ.y } : cur);
      const p = P(num(), num());
      sampleCubic(cur, { x: cur.x + (2 / 3) * (q.x - cur.x), y: cur.y + (2 / 3) * (q.y - cur.y) }, { x: p.x + (2 / 3) * (q.x - p.x), y: p.y + (2 / 3) * (q.y - p.y) }, p, poly.pts);
      lastQ = q; lastC = null; cur = p;
    } else if (C === 'A') {
      const rx = num(), ry = num(), rot = num(), la = num(), sw = num(), p = P(num(), num());
      sampleArc(cur, rx, ry, rot, !!la, !!sw, p, poly.pts); cur = p; lastC = lastQ = null;
    } else i++; // unknown token: skip
  }
  return polys;
}

export function parseSvg(text) {
  const doc = new DOMParser().parseFromString(text, 'image/svg+xml');
  const root = doc.documentElement;
  if (!root || root.nodeName.toLowerCase() !== 'svg') throw new Error('svg');
  const vb = (root.getAttribute('viewBox') || '').split(/[\s,]+/).map(Number);
  const wMm = parseLength(root.getAttribute('width'));
  let unit = 25.4 / 96; // user units are px unless the size says otherwise
  if (vb.length === 4 && vb[2] > 0 && wMm) unit = wMm / vb[2];
  else if (wMm && !vb[2]) unit = 25.4 / 96;
  const polys = [];
  const walk = (el, m) => {
    for (const ch of el.children) {
      const tag = ch.nodeName.toLowerCase();
      if (['defs', 'clippath', 'mask', 'symbol', 'pattern', 'metadata', 'title', 'desc', 'style', 'text'].includes(tag)) continue;
      const mm = mmul(m, parseTransform(ch.getAttribute('transform')));
      let local = [];
      if (tag === 'path') local = pathToPolys(ch.getAttribute('d'));
      else if (tag === 'polygon' || tag === 'polyline') {
        const n = (ch.getAttribute('points') || '').split(/[\s,]+/).filter(Boolean).map(Number);
        const pts = [];
        for (let k = 0; k + 1 < n.length; k += 2) pts.push({ x: n[k], y: n[k + 1] });
        if (tag === 'polygon' && pts.length) pts.push({ ...pts[0] });
        local = [{ pts, closed: tag === 'polygon' }];
      } else if (tag === 'rect') {
        const x = +ch.getAttribute('x') || 0, y = +ch.getAttribute('y') || 0, w = +ch.getAttribute('width') || 0, h = +ch.getAttribute('height') || 0;
        local = [{ pts: [{ x, y }, { x: x + w, y }, { x: x + w, y: y + h }, { x, y: y + h }, { x, y }], closed: true }];
      } else if (tag === 'line') {
        local = [{ pts: [{ x: +ch.getAttribute('x1') || 0, y: +ch.getAttribute('y1') || 0 }, { x: +ch.getAttribute('x2') || 0, y: +ch.getAttribute('y2') || 0 }], closed: false }];
      } else if (ch.children.length) walk(ch, mm);
      for (const pl of local) polys.push({ pts: pl.pts.map((p) => { const q = apply(mm, p); return { x: q.x * unit, y: q.y * unit }; }), closed: pl.closed });
    }
  };
  walk(root, I);
  return polys;
}

// ---------- PLT (HPGL) ----------

export function parsePlt(text, unitsPerMm = 40) {
  const polys = [];
  let pos = { x: 0, y: 0 }, down = false, poly = null;
  for (const raw of text.split(/[;\n]/)) {
    const c = raw.trim();
    if (c.length < 2) continue;
    const op = c.slice(0, 2).toUpperCase();
    if (!['PU', 'PD', 'PA'].includes(op)) continue;
    const n = (c.slice(2).match(/[-+]?\d*\.?\d+/g) || []).map(Number);
    if (op === 'PU') { down = false; poly = null; }
    if (op === 'PD') down = true;
    for (let k = 0; k + 1 < n.length; k += 2) {
      // HPGL y points up; flip so that the drawing is not mirrored
      const p = { x: n[k] / unitsPerMm, y: -n[k + 1] / unitsPerMm };
      if (down) {
        if (!poly) { poly = { pts: [pos], closed: false }; polys.push(poly); }
        poly.pts.push(p);
      }
      pos = p;
    }
    if (op === 'PD' && !poly && !n.length) { poly = { pts: [pos], closed: false }; polys.push(poly); }
  }
  for (const pl of polys) if (pl.pts.length > 3 && dist(pl.pts[0], pl.pts[pl.pts.length - 1]) < 0.3) pl.closed = true;
  return polys;
}

// ---------- DXF ----------

function bulgePoints(a, b, bulge, out) {
  if (!bulge) { out.push(b); return; }
  const th = 4 * Math.atan(bulge), c = dist(a, b), r = c / (2 * Math.sin(th / 2));
  const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, d = unit(sub(b, a));
  const h = r * Math.cos(th / 2);
  const cen = { x: mid.x - d.y * h, y: mid.y + d.x * h };
  const a0 = Math.atan2(a.y - cen.y, a.x - cen.x);
  const n = Math.max(4, Math.ceil((Math.abs(th) * Math.abs(r)) / 0.6));
  for (let k = 1; k <= n; k++) {
    const t = a0 + (th * k) / n;
    out.push(k === n ? b : { x: cen.x + Math.abs(r) * Math.cos(t), y: cen.y + Math.abs(r) * Math.sin(t) });
  }
}

export function parseDxf(text) {
  const L = text.split(/\r?\n/);
  const pairs = [];
  for (let i = 0; i + 1 < L.length; i += 2) pairs.push([parseInt(L[i].trim(), 10), L[i + 1].trim()]);
  let scale = 1;
  for (let i = 0; i < pairs.length - 1; i++) {
    if (pairs[i][0] === 9 && pairs[i][1] === '$INSUNITS') {
      scale = { 1: 25.4, 4: 1, 5: 10, 6: 1000 }[parseInt(pairs[i + 1][1], 10)] || 1;
    }
  }
  const polys = [], pieces = [];
  let k = pairs.findIndex((p) => p[0] === 2 && p[1] === 'ENTITIES');
  if (k < 0) k = 0;
  const ents = [];
  let cur = null;
  for (; k < pairs.length; k++) {
    const [c, v] = pairs[k];
    if (c === 0) { if (v === 'ENDSEC') break; cur = { type: v, g: [] }; ents.push(cur); }
    else if (cur) cur.g.push([c, v]);
  }
  const P = (x, y) => ({ x: x * scale, y: -y * scale }); // DXF y points up
  for (let e = 0; e < ents.length; e++) {
    const en = ents[e], g = en.g, get = (c) => { const f = g.find((q) => q[0] === c); return f ? parseFloat(f[1]) : 0; };
    if (en.type === 'LWPOLYLINE') {
      const vs = [];
      let v = null;
      for (const [c, val] of g) {
        if (c === 10) { v = { x: parseFloat(val), y: 0, b: 0 }; vs.push(v); }
        else if (c === 20 && v) v.y = parseFloat(val);
        else if (c === 42 && v) v.b = parseFloat(val);
      }
      const closed = (get(70) & 1) === 1;
      const pts = [];
      vs.forEach((q, i) => {
        if (!i) { pts.push(P(q.x, q.y)); return; }
        const p = vs[i - 1];
        bulgePoints(P(p.x, p.y), P(q.x, q.y), -p.b, pts);
      });
      if (closed && vs.length > 1) { const p = vs[vs.length - 1]; bulgePoints(P(p.x, p.y), P(vs[0].x, vs[0].y), -p.b, pts); }
      polys.push({ pts, closed });
    } else if (en.type === 'POLYLINE') {
      const closed = (get(70) & 1) === 1, vs = [];
      while (ents[e + 1] && ents[e + 1].type === 'VERTEX') {
        e++;
        const vg = ents[e].g, gv = (c) => { const f = vg.find((q) => q[0] === c); return f ? parseFloat(f[1]) : 0; };
        vs.push({ x: gv(10), y: gv(20), b: gv(42) });
      }
      const pts = [];
      vs.forEach((q, i) => { if (!i) pts.push(P(q.x, q.y)); else bulgePoints(P(vs[i - 1].x, vs[i - 1].y), P(q.x, q.y), -vs[i - 1].b, pts); });
      if (closed && vs.length > 1) bulgePoints(P(vs[vs.length - 1].x, vs[vs.length - 1].y), P(vs[0].x, vs[0].y), -vs[vs.length - 1].b, pts);
      polys.push({ pts, closed });
    } else if (en.type === 'LINE') {
      pieces.push([P(get(10), get(20)), P(get(11), get(21))]);
    } else if (en.type === 'ARC') {
      const cx = get(10), cy = get(20), r = get(40);
      let a0 = (get(50) * Math.PI) / 180, a1 = (get(51) * Math.PI) / 180;
      if (a1 <= a0) a1 += 2 * Math.PI;
      const n = Math.max(4, Math.ceil(((a1 - a0) * r) / 0.6)), pts = [];
      for (let q = 0; q <= n; q++) { const t = a0 + ((a1 - a0) * q) / n; pts.push(P(cx + r * Math.cos(t), cy + r * Math.sin(t))); }
      pieces.push(pts);
    } else if (en.type === 'SPLINE') {
      const fx = g.filter((q) => q[0] === 11).map((q) => parseFloat(q[1])), fy = g.filter((q) => q[0] === 21).map((q) => parseFloat(q[1]));
      const cx = g.filter((q) => q[0] === 10).map((q) => parseFloat(q[1])), cy = g.filter((q) => q[0] === 20).map((q) => parseFloat(q[1]));
      const xs = fx.length > 1 ? fx : cx, ys = fx.length > 1 ? fy : cy;
      pieces.push(xs.map((x, q) => P(x, ys[q])));
    }
  }
  // join loose lines and arcs into chains
  const tol = 0.05;
  while (pieces.length) {
    let chain = pieces.shift().slice();
    let grown = true;
    while (grown) {
      grown = false;
      for (let q = 0; q < pieces.length; q++) {
        const pc = pieces[q], a = chain[0], b = chain[chain.length - 1];
        if (dist(b, pc[0]) < tol) chain = chain.concat(pc.slice(1));
        else if (dist(b, pc[pc.length - 1]) < tol) chain = chain.concat(pc.slice(0, -1).reverse());
        else if (dist(a, pc[pc.length - 1]) < tol) chain = pc.slice(0, -1).concat(chain);
        else if (dist(a, pc[0]) < tol) chain = pc.slice(1).reverse().concat(chain);
        else continue;
        pieces.splice(q, 1); grown = true; break;
      }
    }
    polys.push({ pts: chain, closed: chain.length > 3 && dist(chain[0], chain[chain.length - 1]) < tol });
  }
  return polys;
}

// ---------- candidates ----------

function rdp(pts, eps) {
  if (pts.length < 3) return pts.slice();
  const a = pts[0], b = pts[pts.length - 1];
  let m = 0, at = 0;
  for (let i = 1; i < pts.length - 1; i++) {
    const d = segDist(pts[i], a, b);
    if (d > m) { m = d; at = i; }
  }
  if (m <= eps) return [a, b];
  const l = rdp(pts.slice(0, at + 1), eps), r = rdp(pts.slice(at), eps);
  return l.slice(0, -1).concat(r);
}
function segDist(p, a, b) {
  const d = sub(b, a), L2 = dot(d, d);
  const t = L2 ? clamp(dot(sub(p, a), d) / L2, 0, 1) : 0;
  return Math.hypot(p.x - (a.x + d.x * t), p.y - (a.y + d.y * t));
}

// Closed outlines that could be a profile, largest first; identical copies (for example the
// same piece repeated on a cutting layout) count once.
export function findCandidates(polys) {
  const out = [];
  for (const pl of polys) {
    if (!pl.closed || pl.pts.length < 4) continue;
    let ring = pl.pts.slice();
    if (dist(ring[0], ring[ring.length - 1]) < 0.3) ring.pop();
    ring = ring.filter((p, i) => dist(p, ring[(i + ring.length - 1) % ring.length]) > 0.01);
    const A = Math.abs(area(ring));
    if (A < 30) continue;
    const simple = rdp([...ring, ring[0]], 0.15);
    if (simple.length <= 5) continue; // a plain rectangle or triangle: material block, frame, etc.
    if (out.some((c) => Math.abs(c.area - A) < A * 0.01 && Math.abs(c.perim - perimeter(ring)) < perimeter(ring) * 0.01)) continue;
    out.push({ ring, area: A, perim: perimeter(ring) });
  }
  return out.sort((a, b) => b.area - a.area).slice(0, 12);
}

// ---------- wall and ceiling ----------

// Straight edges of the outline that the whole shape lies on one side of (it could rest
// flat on them), longest first.
function supportEdges(ring) {
  const s = rdp([...ring, ring[0]], 0.06);
  const edges = [];
  for (let i = 0; i + 1 < s.length; i++) {
    const a = s[i], b = s[i + 1], L = dist(a, b);
    if (L < 4) continue;
    const d = unit(sub(b, a)), n = { x: -d.y, y: d.x };
    let mn = Infinity, mx = -Infinity;
    for (const p of ring) { const v = dot(sub(p, a), n); mn = Math.min(mn, v); mx = Math.max(mx, v); }
    if (mn > -0.3) edges.push({ a, b, d, inward: n, L });
    else if (mx < 0.3) edges.push({ a, b, d, inward: { x: -n.x, y: -n.y }, L });
  }
  return edges.sort((p, q) => q.L - p.L);
}

// Finds the wall edge and ceiling edge (straight, at right angles). swap exchanges them.
export function detectFrame(ring, swap = false) {
  const edges = supportEdges(ring);
  let best = null;
  for (let i = 0; i < edges.length; i++) {
    for (let j = i + 1; j < edges.length; j++) {
      const e1 = edges[i], e2 = edges[j];
      if (Math.abs(dot(e1.d, e2.d)) > 0.07) continue; // not at right angles
      const score = e1.L + e2.L;
      if (!best || score > best.score) best = { e1, e2, score };
    }
  }
  if (!best) return null;
  // drawings show the wall upright and the ceiling level, so the more upright edge is the wall
  let wall = Math.abs(best.e1.d.y) >= Math.abs(best.e2.d.y) ? best.e1 : best.e2;
  let ceil = wall === best.e1 ? best.e2 : best.e1;
  if (swap) [wall, ceil] = [ceil, wall];
  // corner: where the two lines meet
  const p = wall.a, r = wall.d, q = ceil.a, s = ceil.d;
  const den = r.x * s.y - r.y * s.x;
  const t = ((q.x - p.x) * s.y - (q.y - p.y) * s.x) / den;
  const corner = { x: p.x + r.x * t, y: p.y + r.y * t };
  // x is measured away from the wall, y away from the ceiling
  return { corner, ax: wall.inward, ay: ceil.inward, wallLen: wall.L, ceilLen: ceil.L };
}

export function toDesignCoords(ring, fr) {
  return ring.map((p) => { const v = sub(p, fr.corner); return { x: dot(v, fr.ax), y: dot(v, fr.ay) }; });
}

// ---------- the design ----------

function nearestOnPolyline(p, pl) {
  let m = Infinity;
  for (let i = 0; i + 1 < pl.length; i++) m = Math.min(m, segDist(p, pl[i], pl[i + 1]));
  return m;
}

// ring: outline in design coordinates. Returns { design, original, info } or null.
export function buildDesign(ringIn) {
  const tol = 0.35;
  const Q = ringIn.map((p) => ({ x: Math.abs(p.x) < tol ? 0 : p.x, y: Math.abs(p.y) < tol ? 0 : p.y }));
  const n = Q.length;
  let A = -1, B = -1;
  for (let i = 0; i < n; i++) {
    if (Q[i].x === 0 && (A < 0 || Q[i].y > Q[A].y)) A = i;
    if (Q[i].y === 0 && (B < 0 || Q[i].x > Q[B].x)) B = i;
  }
  if (A < 0 || B < 0 || A === B) return null;
  const walk = (from, to) => { const out = []; for (let i = from; ; i = (i + 1) % n) { out.push(Q[i]); if (i === to) break; } return out; };
  const p1 = walk(A, B), p2 = walk(B, A).reverse(); // both from A (wall) to B (ceiling)
  const onFrame = (pl) => pl.slice(1, -1).filter((p) => p.x === 0 || p.y === 0).length;
  const sumXY = (pl) => pl.reduce((s, p) => s + p.x + p.y, 0) / pl.length;
  const frontFirst = onFrame(p1) < onFrame(p2) || (onFrame(p1) === onFrame(p2) && sumXY(p1) > sumXY(p2));
  const front = frontFirst ? p1 : p2, back = frontFirst ? p2 : p1;
  const segs = polylineToSegs(front);
  if (!segs.length) return null;
  const H = Q[A].y, D = Q[B].x;
  // hollow back? Compare the outline's area with a solid profile under the same face.
  const solid = Math.abs(area([...front, { x: 0, y: 0 }]));
  const real = Math.abs(area(Q));
  const hollow = real < solid * 0.95;
  let back2 = { hollow: false, thickness: 15, wallGlue: clamp(H * 0.28, 20, 60), ceilGlue: clamp(D * 0.28, 20, 60) };
  if (hollow) {
    const wallYs = Q.filter((p) => p.x === 0).map((p) => p.y), ceilXs = Q.filter((p) => p.y === 0).map((p) => p.x);
    const inner = back.filter((p) => p.x > 0.5 && p.y > 0.5).map((p) => nearestOnPolyline(p, front)).sort((a, b) => a - b);
    const th = inner.length ? inner[Math.floor(inner.length / 4)] : 15; // the thinner part of the shell
    back2 = {
      hollow: true,
      thickness: Math.round(clamp(th, 4, 60) * 2) / 2,
      wallGlue: Math.round(clamp(H - Math.min(...wallYs), 5, H) * 2) / 2,
      ceilGlue: Math.round(clamp(D - Math.min(...ceilXs), 5, D) * 2) / 2,
    };
  }
  const face = { start: { x: 0, y: H }, segs };
  segs[segs.length - 1].to = { x: D, y: 0 };
  const design = { schema: 1, templateId: 'import', mode: 'free', blocks: [], face, mounting: { type: 'standard', ledGap: null }, back: back2 };
  return { design, original: Q, info: { H, D, points: segs.length + 1, hollow } };
}

// ---------- file entry ----------

// ---------- PDF ----------

// Vector paths of the first page, in millimetres (y down). The drawing scale is read from the text
// (the first "1 : N", from the title block; a later "M = 1 : 2" belongs to another view), so
// profiles drawn at 1:2 come in at full size. PDF.js is loaded only when a PDF is opened.
export async function parsePdf(buf) {
  const pdfjs = await import('../vendor/pdfjs/pdf.min.mjs');
  pdfjs.GlobalWorkerOptions.workerSrc = new URL('../vendor/pdfjs/pdf.worker.min.mjs', import.meta.url).href;
  const doc = await pdfjs.getDocument({ data: new Uint8Array(buf), isEvalSupported: false }).promise;
  const page = await doc.getPage(1);
  const { fnArray, argsArray } = await page.getOperatorList();
  const OPS = pdfjs.OPS;
  let text = '';
  try { text = (await page.getTextContent()).items.map((i) => i.str).join(' '); } catch { /* no text */ }
  const ms = /(?:^|[^\d.,])1\s*:\s*(\d+(?:[.,]\d+)?)/.exec(text); // the title block's scale comes first
  const k = (25.4 / 72) * (ms ? parseFloat(ms[1].replace(',', '.')) || 1 : 1);

  let ctm = [1, 0, 0, 1, 0, 0];
  const stack = [], polys = [];
  for (let i = 0; i < fnArray.length; i++) {
    const fn = fnArray[i], args = argsArray[i];
    if (fn === OPS.save) stack.push(ctm.slice());
    else if (fn === OPS.restore) ctm = stack.pop() || ctm;
    else if (fn === OPS.transform) ctm = mmul(ctm, args);
    else if (fn === OPS.constructPath) {
      const data = args && args[1] && args[1][0];
      if (!data) continue;
      const P = (x, y) => { const q = apply(ctm, { x, y }); return { x: q.x * k, y: -q.y * k }; };
      let cur = null, start = null;
      const flush = (closed) => {
        if (cur && cur.length > 1) {
          const c = closed || dist(cur[0], cur[cur.length - 1]) < 0.05;
          if (closed && dist(cur[0], cur[cur.length - 1]) > 1e-6) cur.push({ ...cur[0] });
          polys.push({ pts: cur, closed: c });
        }
        cur = null;
      };
      for (let j = 0; j < data.length;) {
        const op = data[j++];
        if (op === 0) { flush(false); start = P(data[j++], data[j++]); cur = [start]; }
        else if (op === 1) { const q = P(data[j++], data[j++]); (cur || (cur = [start || q])).push(q); }
        else if (op === 2) {
          const c1 = P(data[j++], data[j++]), c2 = P(data[j++], data[j++]), p3 = P(data[j++], data[j++]);
          if (!cur) cur = [start || c1];
          sampleCubic(cur[cur.length - 1], c1, c2, p3, cur);
        } else if (op === 3) {
          const c = P(data[j++], data[j++]), p3 = P(data[j++], data[j++]);
          if (!cur) cur = [start || c];
          const p0 = cur[cur.length - 1];
          sampleCubic(p0, { x: p0.x + (2 / 3) * (c.x - p0.x), y: p0.y + (2 / 3) * (c.y - p0.y) }, { x: p3.x + (2 / 3) * (c.x - p3.x), y: p3.y + (2 / 3) * (c.y - p3.y) }, p3, cur);
        } else if (op === 4) { flush(true); }
        else break;
      }
      flush(false);
    }
  }
  return polys;
}

export async function readProfileFile(file) {
  const name = file.name.toLowerCase();
  const head = new Uint8Array(await file.slice(0, 5).arrayBuffer());
  // DWG is not read (PROJEKTS.md J19: the free reader is GPL); the person is asked for PDF or DXF
  if (name.endsWith('.dwg') || String.fromCharCode(...head.slice(0, 4)) === 'AC10') throw new Error('dwg');
  if (name.endsWith('.pdf') || String.fromCharCode(...head) === '%PDF-') {
    // a drawing sheet has other views too: outlines that read as a cornice come first
    const c = findCandidates(await parsePdf(await file.arrayBuffer()));
    const ok = (x) => { try { const fr = detectFrame(x.ring); return fr && buildDesign(toDesignCoords(x.ring, fr)) ? 0 : 1; } catch { return 1; } };
    return c.map((x) => ({ x, k: ok(x) })).sort((a, b) => a.k - b.k).map((o) => o.x);
  }
  const text = await file.text();
  let polys;
  if (name.endsWith('.svg') || /^\s*(<\?xml|<svg)/i.test(text)) polys = parseSvg(text);
  else if (name.endsWith('.dxf') || /^\s*0\s*\r?\n\s*SECTION/i.test(text)) polys = parseDxf(text);
  else if (/\b(PU|PD|IN)\b|^IN;/i.test(text.slice(0, 2000))) polys = parsePlt(text);
  else throw new Error('format');
  return findCandidates(polys);
}
