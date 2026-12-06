// 2D profile view/editor drawn as SVG in millimetre units.

import { t, num } from './i18n.js';
import { round, dist, nearestT, faceToAbs, raySeg, cubicRadius, segPoint } from './geometry.js';
import * as FE from './freeedit.js';
import { ornaments2D } from './ornaments.js';

function pointInRing(p, r) {
  let inside = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const a = r[i], b = r[j];
    if ((a.y > p.y) !== (b.y > p.y) && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

const esc = (v) => String(v).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

const COL = {
  grid1: '#f0eadf', grid10: '#e3d9ca', hatchBg: '#ece5da', hatch: '#c4b8a8',
  fill: '#f3ede3', outline: '#6b6157', face: '#1B1916', sel: '#1D5FD1', hover: '#86a8e8',
  dim: '#857a6e', warn: '#C2620C', node: '#1B1916', handle: '#1D5FD1', glue: '#2f9e44',
  guide: '#2f6fd1', compare: '#2f6fd1', ok: '#2f9e44', near: '#f08c00', bad: '#e03131',
};

export class Editor2D {
  constructor(host, store, getProfile, { interactive = true, onSelect, canEditFree, onDimEdit, getRefusal } = {}) {
    this.getRefusal = getRefusal || (() => null);
    this.limitHint = null; // { text, at } while a drag is held at a shape limit
    this.host = host;
    this.store = store;
    this.getProfile = getProfile;
    this.interactive = interactive;
    this.onSelect = onSelect || (() => {});
    this.canEditFree = canEditFree || (() => true);
    this.onDimEdit = onDimEdit || null;
    this.view = { x: -60, y: -80, w: 240, h: 200 };
    this.hoverEl = -1;
    this.pointers = new Map();
    this.drag = null;
    this.warnings = [];
    this.flash = null;
    this.ref = null;          // reference photo {url, w, h, matrix}
    this.refVisible = true;
    // expert-mode helpers
    this.overlay = { compare: null, mfg: false, minT: 15, minR: 3 }; // compare: { rings: [[{x,y}]] }
    this.measureMode = false;
    this.measure = null;   // { a, b } in mm
    this.guides = [];      // snapping guides while dragging
    this.box = null;       // selection rectangle
    this.tool = 'select';  // expert mode: 'select' or 'add' (tap a line to add a point)
    this.compactMarkers = false; // phone: problems are a small dot without a number
    this.svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    this.svg.classList.add('editor-svg');
    host.appendChild(this.svg);
    this.needsFit = true;
    new ResizeObserver(() => this.onResize()).observe(host);
    this.bind();
  }

  get mmPerPx() { return this.view.w / Math.max(1, this.svg.clientWidth || this.host.clientWidth || 1); }

  onResize() {
    const cw = this.host.clientWidth, ch = this.host.clientHeight;
    if (!cw || !ch) return;
    if (this.needsFit) { this.fit(); return; }
    const cx = this.view.x + this.view.w / 2, cy = this.view.y + this.view.h / 2;
    const k = this.lastCw ? this.view.w / this.lastCw : this.view.w / cw;
    this.view.w = cw * k; this.view.h = ch * k;
    this.view.x = cx - this.view.w / 2; this.view.y = cy - this.view.h / 2;
    this.lastCw = cw;
    this.render();
  }

  contentBounds() {
    const p = this.getProfile();
    const gap = p.gap || 0;
    const D = Math.max(p.D, 40), H = Math.max(p.H, 40);
    return { x0: -42 - (p.wallOff || 0), y0: -gap - 42, x1: D + (p.led ? 50 : 24), y1: H + 26 };
  }

  fit() {
    const cw = this.host.clientWidth, ch = this.host.clientHeight;
    if (!cw || !ch) { this.needsFit = true; return; }
    const b = this.contentBounds();
    const bw = b.x1 - b.x0, bh = b.y1 - b.y0;
    const phone = this.compactMarkers;
    const s = Math.min(cw / bw, ch / bh) * (phone ? 0.72 : 0.84); // some room around the profile (zoomed out a bit, 2026-12-06)
    this.view.w = cw / s; this.view.h = ch / s;
    this.view.x = b.x0 + bw / 2 - this.view.w / 2;
    this.view.y = b.y0 + bh / 2 - this.view.h / 2 - (phone ? 16 / s : 0); // clear of the floating buttons
    this.lastCw = cw;
    this.needsFit = false;
    this.userView = false;
    this.render();
  }

  // Refit if the profile no longer fits nicely (e.g. after a big size change).
  // Once the person has zoomed or panned, their view is kept: it only refits when the
  // profile has left the view completely.
  maybeRefit() {
    if (this.drag || this.pointers.size) return;
    const b = this.contentBounds(), v = this.view;
    if (this.userView) {
      const gone = b.x1 < v.x || b.y1 < v.y || b.x0 > v.x + v.w || b.y0 > v.y + v.h;
      if (gone) this.fit();
      return;
    }
    const out = b.x0 < v.x || b.y0 < v.y || b.x1 > v.x + v.w || b.y1 > v.y + v.h;
    const tiny = (b.x1 - b.x0) < v.w * 0.35 && (b.y1 - b.y0) < v.h * 0.35;
    if (out || tiny) this.fit();
  }

  zoom(f, cx, cy) {
    this.userView = true;
    const v = this.view;
    if (cx === undefined) { cx = v.x + v.w / 2; cy = v.y + v.h / 2; }
    const nw = Math.min(2000, Math.max(8, v.w * f));
    const k = nw / v.w;
    v.x = cx - (cx - v.x) * k; v.y = cy - (cy - v.y) * k;
    v.w *= k; v.h *= k;
    this.render();
  }

  toMm(clientX, clientY) {
    const r = this.svg.getBoundingClientRect();
    return { x: this.view.x + ((clientX - r.left) / r.width) * this.view.w, y: this.view.y + ((clientY - r.top) / r.height) * this.view.h };
  }

  // ---------- rendering ----------
  render() {
    const d = this.store.design;
    const prof = this.getProfile();
    const v = this.view, px = this.mmPerPx;
    const ui = this.store.ui;
    const free = d.mode === 'free';
    const editFree = free && this.interactive && this.canEditFree();
    const gap = prof.gap;
    const P = [];
    const f = (n) => +n.toFixed(3);

    // defs: grid + hatch + glow
    P.push(`<defs>
      <pattern id="g1" width="1" height="1" patternUnits="userSpaceOnUse"><path d="M1 0H0V1" fill="none" stroke="${COL.grid1}" stroke-width="${f(px)}"/></pattern>
      <pattern id="g10" width="10" height="10" patternUnits="userSpaceOnUse"><path d="M10 0H0V10" fill="none" stroke="${COL.grid10}" stroke-width="${f(px)}"/></pattern>
      <pattern id="hatch" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="6" height="6" fill="${COL.hatchBg}"/><path d="M0 0V6" stroke="${COL.hatch}" stroke-width="${f(px * 1.2)}"/></pattern>
      <linearGradient id="glow" x1="0" y1="1" x2="0" y2="0"><stop offset="0" stop-color="#ffc463" stop-opacity="0.75"/><stop offset="1" stop-color="#ffd690" stop-opacity="0.12"/></linearGradient>
    </defs>`);

    if (px < 0.45) P.push(`<rect x="${f(v.x)}" y="${f(v.y)}" width="${f(v.w)}" height="${f(v.h)}" fill="url(#g1)"/>`);
    P.push(`<rect x="${f(v.x)}" y="${f(v.y)}" width="${f(v.w)}" height="${f(v.h)}" fill="url(#g10)"/>`);

    // Reference photo of a sketch
    const showRef = this.ref && this.refVisible;
    if (showRef) {
      const r = this.ref;
      P.push(`<image href="${r.url}" width="${r.w}" height="${r.h}" transform="matrix(${r.matrix.map(f).join(' ')})" opacity="0.6" preserveAspectRatio="none"/>`);
    }

    // Wall and ceiling
    const wallT = 14;
    const wo = prof.wallOff || 0; // a curtain-rail cornice stands away from the wall
    const hatchOp = showRef ? ' opacity="0.55"' : '';
    P.push(`<rect x="${f(-wo - wallT)}" y="${f(v.y)}" width="${wallT}" height="${f(v.h)}" fill="url(#hatch)"${hatchOp}/>`);
    P.push(`<rect x="${f(-wo - wallT)}" y="${f(-gap - wallT)}" width="${f(v.x + v.w + wallT + wo)}" height="${wallT}" fill="url(#hatch)"${hatchOp}/>`);
    P.push(`<path d="M${f(-wo)} ${f(v.y + v.h)}V${-gap}H${f(v.x + v.w)}" fill="none" stroke="${COL.outline}" stroke-width="${f(px * 1.5)}"/>`);
    const fs = 11 * px;
    const xw = -wo - wallT / 2, yw = Math.max(prof.H + 18, 60);
    P.push(`<text x="${f(xw)}" y="${f(yw)}" font-size="${f(fs)}" class="lbl-wall" transform="rotate(-90 ${f(xw)} ${f(yw)})" text-anchor="middle" dominant-baseline="central">${t('view.wall')}</text>`);
    P.push(`<text x="${f(Math.max(prof.D + 20, 70))}" y="${f(-gap - wallT / 2)}" font-size="${f(fs)}" class="lbl-wall" text-anchor="middle" dominant-baseline="central">${t('view.ceiling')}</text>`);

    // LED glow
    if (prof.led && prof.channel && prof.channelWidth > 0.5) {
      const [c0, c1] = prof.channel;
      P.push(`<path d="M${f(c0)} 0L${f(c1)} 0L${f(c1 + gap * 0.9)} ${-gap}L${f(Math.max(0, c0 - gap * 0.15))} ${-gap}Z" fill="url(#glow)"/>`);
    }

    // Material
    const ringD = prof.material.map((r) => 'M' + r.map((p) => `${f(p.x)} ${f(p.y)}`).join('L') + 'Z').join('');
    const matOp = showRef ? ' fill-opacity="0.5"' : '';
    P.push(`<path d="${ringD}" fill="${COL.fill}" fill-rule="evenodd" stroke="${COL.outline}" stroke-width="${f(px * 1.2)}" stroke-linejoin="round"${matOp}/>`);

    // another profile to compare with, as a dashed outline
    const cmp = this.overlay.compare;
    if (cmp && cmp.rings && cmp.rings.length) {
      const cd = cmp.rings.map((r) => 'M' + r.map((q) => `${f(q.x)} ${f(q.y)}`).join('L') + 'Z').join('');
      P.push(`<path d="${cd}" fill="none" stroke="${COL.compare}" stroke-width="${f(px * 1.6)}" stroke-dasharray="${f(px * 6)} ${f(px * 4)}" stroke-opacity="0.85" pointer-events="none"/>`);
    }

    if (prof.led && prof.ledHolder) {
      // triangular LED holder on the wall, strip on its slanted face
      const hd = prof.ledHolder, [a, b, c] = hd.tri, k = hd.leg * 0.16;
      P.push(`<path d="M${f(a.x)} ${f(a.y)}L${f(b.x)} ${f(b.y)}L${f(c.x)} ${f(c.y)}Z" fill="#eef0f2" stroke="#55595f" stroke-width="${f(px * 1.2)}" stroke-linejoin="round"/>`);
      P.push(`<path d="M${f(a.x + k)} ${f(a.y + k * 2.4)}L${f(c.x - k * 2.4)} ${f(c.y - k)}" stroke="#f5b83d" stroke-width="${f(Math.max(px * 2.4, hd.leg * 0.12))}" stroke-linecap="round"/>`);
      P.push(`<text x="${f(hd.leg * 0.35)}" y="${f(a.y - 6 * px)}" font-size="${f(fs * 0.9)}" text-anchor="middle" class="lbl-led">${t('view.led')}</text>`);
    }

    // Visible face (hit targets + strokes)
    const abs = prof.abs;
    const segD = (s) => s.type === 'line'
      ? `M${f(s.p0.x)} ${f(s.p0.y)}L${f(s.p1.x)} ${f(s.p1.y)}`
      : `M${f(s.p0.x)} ${f(s.p0.y)}C${f(s.c1.x)} ${f(s.c1.y)} ${f(s.c2.x)} ${f(s.c2.y)} ${f(s.p1.x)} ${f(s.p1.y)}`;
    abs.forEach((s, i) => {
      let color = COL.face, w = 2;
      if (!free && s.el === ui.selEl) { color = COL.sel; w = 4; }
      else if (!free && s.el === this.hoverEl) { color = COL.hover; w = 3.2; }
      else if (free && ui.sel && ui.sel.kind === 'seg' && ui.sel.i === i) { color = COL.sel; w = 4; }
      P.push(`<path d="${segD(s)}" fill="none" stroke="${color}" stroke-width="${f(px * w)}" stroke-linecap="round"/>`);
    });
    if (!free && ui.selEl >= 0) {
      const mine = abs.filter((s) => s.el === ui.selEl);
      if (mine.length) {
        const a = mine[0].p0, b = mine[mine.length - 1].p1, rr = 4.5 * px;
        P.push(`<circle cx="${f(a.x)}" cy="${f(a.y)}" r="${f(rr)}" fill="#fff" stroke="${COL.sel}" stroke-width="${f(px * 2)}" pointer-events="none"/>`);
        P.push(`<circle cx="${f(b.x)}" cy="${f(b.y)}" r="${f(rr)}" fill="#fff" stroke="${COL.sel}" stroke-width="${f(px * 2)}" pointer-events="none"/>`);
      }
    }
    // LED mounting: glued to the wall only
    if (prof.led) {
      for (const r of prof.material) {
        for (let k = 0; k < r.length; k++) {
          const a = r[k], b = r[(k + 1) % r.length];
          if (Math.abs(a.x) < 0.01 && Math.abs(b.x) < 0.01 && Math.abs(a.y - b.y) > 0.5) {
            P.push(`<line x1="${f(a.x)}" y1="${f(a.y)}" x2="${f(b.x)}" y2="${f(b.y)}" stroke="${COL.glue}" stroke-width="${f(px * 5)}" stroke-linecap="round" pointer-events="none"/>`);
            const ly = Math.max(a.y, b.y) + 16 * px, txt = t('view.glueWall'), tw = txt.length * fs * 0.56 + fs;
            if (!this.compactMarkers) P.push(`<rect x="${f(4 * px)}" y="${f(ly - fs * 0.8)}" width="${f(tw)}" height="${f(fs * 1.6)}" rx="${f(fs * 0.8)}" fill="#fff" stroke="${COL.glue}" stroke-width="${f(px)}"/><text x="${f(4 * px + fs * 0.5)}" y="${f(ly)}" font-size="${f(fs * 0.9)}" class="lbl-glue" dominant-baseline="central">${txt}</text>`);
          }
        }
      }
    }
    if (this.interactive && (!free || editFree)) {
      abs.forEach((s, i) => {
        const attrs = free ? `data-hit="seg" data-i="${i}"` : `data-hit="el" data-i="${s.el}"`;
        P.push(`<path d="${segD(s)}" fill="none" stroke="transparent" stroke-width="${f(px * (this.compactMarkers ? 34 : 14))}" ${attrs} class="hit"/>`);
      });
    }

    // Ornament bands (separate pieces glued on a straight face)
    if (prof.ornaments && prof.ornaments.length) P.push(ornaments2D(prof, ui, px, f, { interactive: this.interactive, label: t('orn.title') }));

    // Manufacturing view: how thick the material is behind each part of the face, and curve radii
    if (this.overlay.mfg && prof.facePts.length > 1) P.push(this.mfgLayer(prof, px, fs, f));

    // Dimensions
    if (prof.H > 0 && prof.D > 0) P.push(this.dims(prof, px, fs, f));

    // Free mode handles and nodes
    if (editFree && d.face) {
      const face = d.face;
      const r = (this.compactMarkers ? 7 : 5) * px; // phone: bigger points for fingers
      face.segs.forEach((s, i) => {
        if (s.type !== 'cubic') return;
        const p0 = FE.nodePos(face, i);
        P.push(`<path d="M${f(p0.x)} ${f(p0.y)}L${f(s.c1.x)} ${f(s.c1.y)}M${f(s.to.x)} ${f(s.to.y)}L${f(s.c2.x)} ${f(s.c2.y)}" stroke="${COL.handle}" stroke-width="${f(px)}" stroke-dasharray="${f(px * 3)} ${f(px * 2)}"/>`);
        for (const which of ['c1', 'c2']) {
          const c = s[which];
          const on = ui.sel && ui.sel.kind === 'handle' && ui.sel.i === i && ui.sel.which === which;
          P.push(`<rect x="${f(c.x - r * 0.8)}" y="${f(c.y - r * 0.8)}" width="${f(r * 1.6)}" height="${f(r * 1.6)}" fill="${on ? COL.handle : '#fff'}" stroke="${COL.handle}" stroke-width="${f(px * 1.5)}" data-hit="handle" data-i="${i}" data-which="${which}" class="hit-pt"/>`);
          P.push(`<circle cx="${f(c.x)}" cy="${f(c.y)}" r="${f(r * (this.compactMarkers ? 3.2 : 2.6))}" fill="transparent" data-hit="handle" data-i="${i}" data-which="${which}" class="hit-pt"/>`);
        }
      });
      for (let i = 0; i < FE.nodeCount(face); i++) {
        const p = FE.nodePos(face, i);
        const on = (ui.sel && ui.sel.kind === 'node' && ui.sel.i === i) || (ui.multi && ui.multi.length > 1 && ui.multi.includes(i));
        const ty = FE.nodeType(face, i);
        const shape = ty === 'corner'
          ? `<circle cx="${f(p.x)}" cy="${f(p.y)}" r="${f(on ? r * 1.35 : r)}"`
          : `<rect x="${f(p.x - (on ? r * 1.25 : r))}" y="${f(p.y - (on ? r * 1.25 : r))}" width="${f((on ? r * 1.25 : r) * 2)}" height="${f((on ? r * 1.25 : r) * 2)}" rx="${f(r * 0.5)}" transform="rotate(45 ${f(p.x)} ${f(p.y)})"`;
        P.push(`${shape} fill="${on ? COL.sel : '#fff'}" stroke="${COL.node}" stroke-width="${f(px * 1.6)}"/>`);
        P.push(`<circle cx="${f(p.x)}" cy="${f(p.y)}" r="${f(r * (this.compactMarkers ? 3.4 : 2.8))}" fill="transparent" data-hit="node" data-i="${i}" class="hit-pt"/>`);
      }
      // stretch lines: resizing moves only what lies beyond them
      if (face.stretch && face.stretch.on) {
        const sy = face.stretch.y, sx = face.stretch.x;
        P.push(`<line x1="${f(v.x)}" y1="${f(sy)}" x2="${f(v.x + v.w)}" y2="${f(sy)}" stroke="${COL.guide}" stroke-width="${f(px * 1.4)}" stroke-dasharray="${f(px * 8)} ${f(px * 4)}"/>`);
        P.push(`<line x1="${f(sx)}" y1="${f(v.y)}" x2="${f(sx)}" y2="${f(v.y + v.h)}" stroke="${COL.guide}" stroke-width="${f(px * 1.4)}" stroke-dasharray="${f(px * 8)} ${f(px * 4)}"/>`);
        P.push(`<text x="${f(v.x + v.w - 6 * px)}" y="${f(sy - 5 * px)}" font-size="${f(fs * 0.9)}" text-anchor="end" class="lbl-guide">${t('free.stretchH')}</text>`);
        P.push(`<text x="${f(sx + 5 * px)}" y="${f(v.y + v.h - 8 * px)}" font-size="${f(fs * 0.9)}" class="lbl-guide">${t('free.stretchW')}</text>`);
        P.push(`<line x1="${f(v.x)}" y1="${f(sy)}" x2="${f(v.x + v.w)}" y2="${f(sy)}" stroke="transparent" stroke-width="${f(px * 12)}" data-hit="stretch" data-axis="y" class="hit-stretch-h"/>`);
        P.push(`<line x1="${f(sx)}" y1="${f(v.y)}" x2="${f(sx)}" y2="${f(v.y + v.h)}" stroke="transparent" stroke-width="${f(px * 12)}" data-hit="stretch" data-axis="x" class="hit-stretch-v"/>`);
      }
    }

    // snapping guides, selection box and the measuring tape
    P.push('<g pointer-events="none">');
    for (const g of this.guides) {
      if (g.type === 'v') P.push(`<line x1="${f(g.x)}" y1="${f(v.y)}" x2="${f(g.x)}" y2="${f(v.y + v.h)}" stroke="${COL.guide}" stroke-width="${f(px)}" stroke-dasharray="${f(px * 4)} ${f(px * 3)}"/>`);
      if (g.type === 'h') P.push(`<line x1="${f(v.x)}" y1="${f(g.y)}" x2="${f(v.x + v.w)}" y2="${f(g.y)}" stroke="${COL.guide}" stroke-width="${f(px)}" stroke-dasharray="${f(px * 4)} ${f(px * 3)}"/>`);
      if ((g.type === 'v' || g.type === 'h') && g.at && g.n) {
        const txt = t(g.type === 'h' ? 'free.guideLevel' : 'free.guideVert', { n: g.n }), tw = txt.length * fs * 0.55 + fs;
        const gx0 = g.at.x + 10 * px, gy0 = g.at.y - 18 * px;
        P.push(`<rect x="${f(gx0)}" y="${f(gy0 - fs * 0.8)}" width="${f(tw)}" height="${f(fs * 1.6)}" rx="${f(fs * 0.4)}" fill="${COL.guide}"/><text x="${f(gx0 + fs * 0.5)}" y="${f(gy0)}" font-size="${f(fs * 0.9)}" fill="#fff" font-weight="600" dominant-baseline="central">${txt}</text>`);
      }
      if (g.type === 'a') {
        const dx = g.to.x - g.from.x, dy = g.to.y - g.from.y, L = Math.hypot(dx, dy) || 1, k = (v.w + v.h) / L;
        P.push(`<line x1="${f(g.from.x - dx * k)}" y1="${f(g.from.y - dy * k)}" x2="${f(g.from.x + dx * k)}" y2="${f(g.from.y + dy * k)}" stroke="${COL.guide}" stroke-width="${f(px)}" stroke-dasharray="${f(px * 4)} ${f(px * 3)}"/>`);
        P.push(`<text x="${f(g.to.x + 8 * px)}" y="${f(g.to.y - 8 * px)}" font-size="${f(fs)}" class="lbl-guide">${Math.round(g.deg)}°</text>`);
      }
    }
    if (this.box) {
      const b = this.box, x0 = Math.min(b.a.x, b.b.x), y0 = Math.min(b.a.y, b.b.y);
      P.push(`<rect x="${f(x0)}" y="${f(y0)}" width="${f(Math.abs(b.b.x - b.a.x))}" height="${f(Math.abs(b.b.y - b.a.y))}" fill="${COL.guide}" fill-opacity="0.08" stroke="${COL.guide}" stroke-width="${f(px)}" stroke-dasharray="${f(px * 4)} ${f(px * 3)}"/>`);
    }
    if (this.measure && this.measure.a) {
      const a = this.measure.a, b = this.measure.b || this.measure.hover;
      P.push(`<circle cx="${f(a.x)}" cy="${f(a.y)}" r="${f(px * 4)}" fill="${COL.guide}"/>`);
      if (b) {
        const L = dist(a, b), ang = (Math.atan2(-(b.y - a.y), b.x - a.x) * 180) / Math.PI;
        P.push(`<line x1="${f(a.x)}" y1="${f(a.y)}" x2="${f(b.x)}" y2="${f(b.y)}" stroke="${COL.guide}" stroke-width="${f(px * 2)}"/>`);
        P.push(`<circle cx="${f(b.x)}" cy="${f(b.y)}" r="${f(px * 4)}" fill="${COL.guide}"/>`);
        const txt = t('free.measureVal', { l: round(L, 1), dx: round(Math.abs(b.x - a.x), 1), dy: round(Math.abs(b.y - a.y), 1), a: round(ang, 1) });
        const mx = (a.x + b.x) / 2 + 8 * px, my = (a.y + b.y) / 2 - 8 * px, w = txt.length * fs * 0.56 + fs;
        P.push(`<rect x="${f(mx - fs * 0.4)}" y="${f(my - fs)}" width="${f(w)}" height="${f(fs * 1.5)}" rx="${f(fs * 0.3)}" fill="#fff" fill-opacity="0.95" stroke="${COL.guide}" stroke-width="${f(px)}"/>`);
        P.push(`<text x="${f(mx)}" y="${f(my)}" font-size="${f(fs)}" class="lbl-guide">${txt}</text>`);
      }
    }
    P.push('</g>');

    // Warnings (markers never block taps on the profile underneath)
    P.push('<g pointer-events="none">');
    this.warnings.forEach((w, k) => {
      if (w.path && w.path.length > 1) P.push(`<polyline points="${w.path.map((p) => `${f(p.x)},${f(p.y)}`).join(' ')}" fill="none" stroke="${COL.warn}" stroke-width="${f(px * 4)}" stroke-opacity="0.55" stroke-linecap="round"/>`);
      if (!w.at) return;
      const flash = this.flash === k;
      if (this.compactMarkers) {
        P.push(`<circle cx="${f(w.at.x)}" cy="${f(w.at.y)}" r="${f((flash ? 9 : 5) * px)}" fill="${COL.warn}" stroke="#fff" stroke-width="${f(px * 1.5)}"/>`);
        return;
      }
      const R = 8 * px;
      P.push(`<circle cx="${f(w.at.x)}" cy="${f(w.at.y)}" r="${f(flash ? R * 2.2 : R * 1.6)}" fill="${COL.warn}" fill-opacity="${flash ? 0.25 : 0.12}" stroke="${COL.warn}" stroke-width="${f(px * 1.2)}" stroke-dasharray="${f(px * 3)} ${f(px * 2)}"/>`);
      P.push(`<circle cx="${f(w.at.x + R * 1.4)}" cy="${f(w.at.y - R * 1.4)}" r="${f(R)}" fill="${COL.warn}"/>`);
      P.push(`<text x="${f(w.at.x + R * 1.4)}" y="${f(w.at.y - R * 1.4)}" font-size="${f(fs * 0.95)}" fill="#fff" font-weight="700" text-anchor="middle" dominant-baseline="central">${k + 1}</text>`);
    });
    P.push('</g>');

    this.svg.setAttribute('viewBox', `${f(v.x)} ${f(v.y)} ${f(v.w)} ${f(v.h)}`);
    // Shape limit reached during a drag: a small note at the spot
    if (this.limitHint && this.drag) {
      const h = this.limitHint, fz = fs * 0.95, w = h.text.length * fz * 0.52 + fz * 1.2, hh = fz * 1.8;
      const x = h.at.x + 8 * px, y = h.at.y - 10 * px - hh;
      P.push(`<g pointer-events="none"><rect x="${f(x)}" y="${f(y)}" width="${f(w)}" height="${f(hh)}" rx="${f(hh / 2)}" fill="#2a2520" fill-opacity="0.88"/><text x="${f(x + fz * 0.6)}" y="${f(y + hh / 2)}" font-size="${f(fz)}" fill="#fff" dominant-baseline="central">${esc(h.text)}</text></g>`);
    }
    this.svg.innerHTML = P.join('');
  }

  dims(prof, px, fs, f) {
    const P = [];
    const H = prof.H, D = prof.D, gap = prof.gap;
    const tick = 4 * px;
    const line = (x1, y1, x2, y2) => `<line x1="${f(x1)}" y1="${f(y1)}" x2="${f(x2)}" y2="${f(y2)}" stroke="${COL.dim}" stroke-width="${f(px)}"/>`;
    const ticks = (x, y) => line(x - tick, y + tick, x + tick, y - tick);
    // dimensions that can be typed in (height, depth, LED gap) are tap targets
    const can = this.interactive && !!this.onDimEdit;
    const editable = (axis, x, y) => (can && axis ? ` data-hit="dim" data-axis="${axis}" data-x="${f(x)}" data-y="${f(y)}"` : '');
    const label = (x, y, txt, rot = 0, axis = null) => `<text x="${f(x)}" y="${f(y)}" font-size="${f(fs)}" class="lbl-dim${can && axis ? ' editable' : ''}" text-anchor="middle" dominant-baseline="central"${rot ? ` transform="rotate(${rot} ${f(x)} ${f(y)})"` : ''}${editable(axis, x, y)}>${txt}</text>`;
    const bg = (x, y, w, h, rot = 0, axis = null) => `<rect x="${f(x - w / 2)}" y="${f(y - h / 2)}" width="${f(w)}" height="${f(h)}" rx="${f(h / 4)}" fill="#fffdfa" fill-opacity="0.9"${can && axis ? ` stroke="${COL.dim}" stroke-width="${f(px * 0.8)}" stroke-dasharray="${f(px * 2)} ${f(px * 2)}" class="dim-hit"` : ''}${rot ? ` transform="rotate(${rot} ${f(x)} ${f(y)})"` : ''}${editable(axis, x, y)}>${can && axis ? `<title>${t('view.dimEdit')}</title>` : ''}</rect>`;
    const tw = (s) => s.length * fs * 0.58 + fs;

    // Height (left of the wall)
    const xh = -28;
    P.push(line(xh, 0, xh, H), ticks(xh, 0), ticks(xh, H), line(-16, H, xh - 3, H), line(-16, 0, xh - 3, 0));
    const sh = `${num(round(H))} mm`;
    P.push(bg(xh, H / 2, tw(sh), fs * 1.5, -90, 'h'), label(xh, H / 2, sh, -90, 'h'));

    // Depth (above the ceiling line)
    const yd = -gap - 28;
    P.push(line(0, yd, D, yd), ticks(0, yd), ticks(D, yd), line(D, -gap - 16, D, yd - 3));
    const sd = `${num(round(D))} mm`;
    P.push(bg(D / 2, yd, tw(sd), fs * 1.5, 0, 'w'), label(D / 2, yd, sd, 0, 'w'));

    // LED gap
    if (prof.led && gap > 0) {
      const xg = D + 18;
      P.push(line(xg, -gap, xg, 0), ticks(xg, -gap), ticks(xg, 0), line(D + 3, 0, xg + 3, 0));
      const sgp = `${num(round(gap))} mm`;
      P.push(bg(xg, -gap / 2, tw(sgp), fs * 1.5, -90, 'gap'), label(xg, -gap / 2, sgp, -90, 'gap'));
    }
    return P.join('');
  }

  // ---------- interaction ----------
  bind() {
    const svg = this.svg;
    svg.addEventListener('wheel', (e) => {
      e.preventDefault();
      const p = this.toMm(e.clientX, e.clientY);
      this.zoom(Math.exp(e.deltaY * 0.0015), p.x, p.y);
    }, { passive: false });

    svg.addEventListener('pointerdown', (e) => this.onDown(e));
    svg.addEventListener('pointermove', (e) => this.onMove(e));
    svg.addEventListener('pointerup', (e) => this.onUp(e));
    svg.addEventListener('pointercancel', (e) => this.onUp(e));
    svg.addEventListener('dblclick', (e) => this.onDbl(e));
    svg.addEventListener('pointerover', (e) => {
      // hover is for the mouse only: on a touch screen redrawing here would remove the element
      // under the finger just before "pointerdown", and the tap would be lost
      if (e.pointerType !== 'mouse') return;
      const h = e.target.closest && e.target.closest('[data-hit="el"]');
      const idx = h ? +h.dataset.i : -1;
      if (idx !== this.hoverEl) { this.hoverEl = idx; this.render(); }
    });
    svg.addEventListener('pointerleave', () => { if (this.hoverEl !== -1) { this.hoverEl = -1; this.render(); } });
  }

  onDown(e) {
    this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    this.svg.setPointerCapture(e.pointerId);
    if (this.pointers.size === 2) { this.startPinch(); return; }
    const hit = e.target.closest && e.target.closest('[data-hit]');
    const d = this.store.design;
    const ui = this.store.ui;
    const free = d.mode === 'free' && this.interactive && this.canEditFree();
    if (this.measureMode && this.interactive) { this.measureClick(this.toMm(e.clientX, e.clientY)); return; }
    if (hit && this.interactive) {
      const kind = hit.dataset.hit, i = +hit.dataset.i;
      if (kind === 'stretch') { this.drag = { kind: 'stretch', axis: hit.dataset.axis, moved: false }; return; }
      if (kind === 'node' && e.shiftKey) {
        // Shift+click adds or removes a point from the selection
        const m = new Set(ui.multi && ui.multi.length ? ui.multi : (ui.sel && ui.sel.kind === 'node' ? [ui.sel.i] : []));
        if (m.has(i)) m.delete(i); else m.add(i);
        ui.multi = [...m].sort((a, b) => a - b);
        ui.sel = ui.multi.length ? { kind: 'node', i: m.has(i) ? i : ui.multi[0] } : null;
        this.onSelect('sel'); this.render();
        return;
      }
      if (kind === 'node' && ui.multi && ui.multi.length > 1 && ui.multi.includes(i)) {
        const idxs = ui.multi.slice();
        ui.sel = { kind: 'node', i };
        this.drag = { kind: 'nodes', idxs, orig: idxs.map((k) => ({ ...FE.nodePos(d.face, k) })), start: this.toMm(e.clientX, e.clientY), moved: false };
        this.onSelect('sel'); this.render();
        return;
      }
      if (kind === 'node' || kind === 'handle' || kind === 'seg') ui.multi = kind === 'node' ? [i] : [];
      if (kind === 'dim') {
        // a tap (no drag) on a dimension opens a box to type the new size
        this.drag = { kind: 'pan', x: e.clientX, y: e.clientY, view: { ...this.view }, moved: false, dim: { axis: hit.dataset.axis, x: +hit.dataset.x, y: +hit.dataset.y } };
        return;
      }
      if (kind === 'orn') {
        ui.selOrn = i; ui.ornPalOpen = false; this.onSelect('orn'); this.render();
        this.drag = { kind: 'pan', x: e.clientX, y: e.clientY, view: { ...this.view }, moved: false };
        return;
      }
      if (kind === 'el') {
        ui.selEl = i; this.onSelect('el'); this.render();
        this.drag = { kind: 'pan', x: e.clientX, y: e.clientY, view: { ...this.view }, moved: false };
        return;
      }
      if (kind === 'node' || kind === 'handle') {
        ui.sel = kind === 'node' ? { kind, i } : { kind, i, which: hit.dataset.which };
        this.onSelect('sel');
        this.drag = { kind, i, which: hit.dataset.which, start: this.toMm(e.clientX, e.clientY), moved: false };
        this.render();
        return;
      }
      if (kind === 'seg' && this.tool === 'add') {
        const p = this.toMm(e.clientX, e.clientY);
        const absF = faceToAbs(d.face);
        const { t: tt } = nearestT(absF[i], p);
        let ni;
        this.store.update((dd) => { ni = FE.splitSeg(dd.face, i, Math.min(0.95, Math.max(0.05, tt))); });
        ui.sel = { kind: 'node', i: ni }; ui.multi = [ni];
        this.onSelect('sel'); this.render();
        this.drag = null;
        return;
      }
      if (kind === 'seg') {
        ui.sel = { kind: 'seg', i };
        this.onSelect('sel');
        this.render();
        this.drag = { kind: 'pan', x: e.clientX, y: e.clientY, view: { ...this.view }, moved: false };
        return;
      }
    }
    if (free && e.shiftKey) {
      // Shift+drag on empty space draws a selection box
      const p = this.toMm(e.clientX, e.clientY);
      this.box = { a: p, b: p };
      this.drag = { kind: 'box', moved: false };
      return;
    }
    // phone, simple mode: a tap near the profile (or on its body) opens the nearest part at once
    if (!free && this.interactive && this.compactMarkers && d.mode !== 'free') {
      const p = this.toMm(e.clientX, e.clientY), prof = this.getProfile();
      let best = -1, bd = Infinity;
      prof.facePts.forEach((q, k) => { const dd = Math.hypot(q.x - p.x, q.y - p.y); if (dd < bd) { bd = dd; best = k; } });
      const inBody = prof.material.some((r) => pointInRing(p, r));
      if (best >= 0 && (bd < 30 * this.mmPerPx || inBody)) {
        const seg = prof.abs[prof.faceSegOf[best]];
        if (seg && seg.el >= 0) {
          ui.selEl = seg.el; this.onSelect('el'); this.render();
          this.drag = { kind: 'pan', x: e.clientX, y: e.clientY, view: { ...this.view }, moved: false };
          return;
        }
      }
    }
    this.drag = { kind: 'pan', x: e.clientX, y: e.clientY, view: { ...this.view }, moved: false, bg: true };
  }

  onMove(e) {
    if (this.pointers.has(e.pointerId)) this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (this.pinch && this.pointers.size === 2) { this.updatePinch(); return; }
    if (this.measureMode && this.measure && this.measure.a && !this.measure.b) { this.measure.hover = this.toMm(e.clientX, e.clientY); this.render(); }
    const dr = this.drag;
    if (!dr) return;
    if (dr.kind === 'pan') {
      const k = this.mmPerPx;
      const dx = e.clientX - dr.x, dy = e.clientY - dr.y;
      if (Math.abs(dx) + Math.abs(dy) > 3) dr.moved = true;
      this.view.x = dr.view.x - dx * k; this.view.y = dr.view.y - dy * k;
      if (dr.moved) this.userView = true;
      this.render();
      return;
    }
    const p = this.toMm(e.clientX, e.clientY);
    if (dr.kind === 'box') { this.box.b = p; dr.moved = true; this.render(); return; }
    if (dr.kind === 'stretch') {
      dr.moved = true;
      this.store.update((d) => {
        const sz = FE.faceSize(d.face), key = dr.axis, max = key === 'y' ? sz.H : sz.D;
        d.face.stretch[key] = Math.round(Math.min(max - 1, Math.max(1, p[key])) * 2) / 2;
      }, { commit: false, reason: 'drag' });
      return;
    }
    if (!dr.moved && dist(p, dr.start) < this.mmPerPx * 2) return;
    dr.moved = true;
    const snap = this.store.ui.snap;
    if (dr.kind === 'nodes') {
      let dx = p.x - dr.start.x, dy = p.y - dr.start.y;
      if (snap && !e.altKey) { dx = Math.round(dx); dy = Math.round(dy); }
      const from = dr.last || { x: 0, y: 0 };
      dr.last = this.slideTo(from, { x: dx, y: dy }, (d, q) => { dr.idxs.forEach((k, j) => FE.setNode(d.face, k, { x: dr.orig[j].x + q.x, y: dr.orig[j].y + q.y })); });
      return;
    }
    const face = this.store.design.face;
    if (dr.kind === 'node') {
      this.slideTo({ ...FE.nodePos(face, dr.i) }, this.snapDrag(dr.i, p, e.altKey), (d, q) => FE.setNode(d.face, dr.i, q));
    } else {
      const sg = face.segs[dr.i], cur = dr.which === 'c1' ? sg.c1 : sg.c2;
      this.slideTo({ ...cur }, FE.snapPt(p, snap && !e.altKey), (d, q) => FE.setHandle(d.face, dr.i, dr.which, q));
    }
  }

  // Move something from `from` towards `to`. If the shape limits refuse the full move, go as far
  // towards it as they allow, so a dragged point slides along the limit instead of freezing and
  // then jumping. Returns where it ended up.
  slideTo(from, to, apply) {
    const opt = { commit: false, reason: 'drag', quietRefuse: true };
    if (this.store.update((d) => apply(d, to), opt)) { if (this.limitHint) { this.limitHint = null; this.render(); } return to; }
    const r = this.getRefusal();
    this.limitHint = r ? { text: r.text, at: r.at || to } : null;
    let lo = 0, hi = 1, at = from;
    for (let k = 0; k < 5; k++) {
      const m = (lo + hi) / 2, q = { x: from.x + (to.x - from.x) * m, y: from.y + (to.y - from.y) * m };
      if (this.store.update((d) => apply(d, q), opt)) { lo = m; at = q; } else hi = m;
    }
    this.render();
    return at;
  }

  // Where a dragged point goes: lines up with other points (guides), else snaps to 45° steps
  // from its neighbours, else to the millimetre grid. Alt turns snapping off.
  snapDrag(i, p, noSnap) {
    this.guides = [];
    const ui = this.store.ui;
    if (noSnap) return FE.snapPt(p, false);
    const face = this.store.design.face, tol = 5 * this.mmPerPx, n = FE.nodeCount(face);
    let q = { ...p }, gx = null, gy = null;
    for (let j = 0; j < n; j++) {
      if (j === i) continue;
      const o = { ...FE.nodePos(face, j), n: j + 1 };
      if (Math.abs(o.x - p.x) < tol && (!gx || Math.abs(o.x - p.x) < Math.abs(gx.x - p.x))) gx = o;
      if (Math.abs(o.y - p.y) < tol && (!gy || Math.abs(o.y - p.y) < Math.abs(gy.y - p.y))) gy = o;
    }
    if (gx) { q.x = gx.x; this.guides.push({ type: 'v', x: gx.x, n: gx.n, at: q }); }
    if (gy) { q.y = gy.y; this.guides.push({ type: 'h', y: gy.y, n: gy.n, at: q }); }
    if (!gx && !gy) {
      for (const j of [i - 1, i + 1]) {
        if (j < 0 || j >= n) continue;
        const o = FE.nodePos(face, j), vx = p.x - o.x, vy = p.y - o.y, L = Math.hypot(vx, vy);
        if (L < 3) continue;
        const a = Math.atan2(vy, vx), s = Math.round(a / (Math.PI / 4)) * (Math.PI / 4);
        if (Math.abs(a - s) < (4 * Math.PI) / 180) {
          q = { x: o.x + L * Math.cos(s), y: o.y + L * Math.sin(s) };
          this.guides.push({ type: 'a', from: o, to: q, deg: (((-s * 180) / Math.PI) % 360 + 360) % 360 });
          return q;
        }
      }
      return this.gridSnap(q, ui.snap);
    }
    const g = this.gridSnap(q, ui.snap);
    return { x: gx ? q.x : g.x, y: gy ? q.y : g.y };
  }

  // Grid snapping that follows the zoom: whole millimetres normally, half or tenth millimetres
  // when zoomed in so far that a millimetre is a big jump on screen.
  gridSnap(p, on) {
    if (!on) return FE.snapPt(p, false);
    const step = this.mmPerPx < 0.05 ? 0.1 : this.mmPerPx < 0.12 ? 0.5 : 1;
    return { x: Math.round(p.x / step) * step, y: Math.round(p.y / step) * step };
  }

  measureClick(p) {
    // snap to a point of the outline when close
    const prof = this.getProfile(), tol = 9 * this.mmPerPx;
    let best = null, bd = tol;
    const cands = [];
    if (this.store.design.mode === 'free' && this.store.design.face) for (let i = 0; i < FE.nodeCount(this.store.design.face); i++) cands.push(FE.nodePos(this.store.design.face, i));
    for (const r of prof.material) cands.push(...r);
    for (const c of cands) { const dd = dist(c, p); if (dd < bd) { bd = dd; best = c; } }
    const q = best ? { x: best.x, y: best.y } : { x: round(p.x, 1), y: round(p.y, 1) };
    if (!this.measure || this.measure.b) this.measure = { a: q, b: null };
    else this.measure.b = q;
    this.render();
  }

  setMeasureMode(on) {
    this.measureMode = on;
    this.measure = null;
    this.svg.classList.toggle('measuring', on);
    this.render();
  }

  // Zoom so that the selected points (or segment) fill the view.
  zoomToSelection() {
    this.userView = true;
    const d = this.store.design, ui = this.store.ui;
    if (d.mode !== 'free' || !d.face) return false;
    const pts = [];
    if (ui.multi && ui.multi.length > 1) ui.multi.forEach((i) => pts.push(FE.nodePos(d.face, i)));
    else if (ui.sel && ui.sel.kind === 'node') pts.push(FE.nodePos(d.face, ui.sel.i));
    else if (ui.sel && (ui.sel.kind === 'seg' || ui.sel.kind === 'handle')) {
      const s = d.face.segs[ui.sel.i];
      pts.push(FE.nodePos(d.face, ui.sel.i), s.to);
      if (s.type === 'cubic') pts.push(s.c1, s.c2);
    }
    if (!pts.length) return false;
    const xs = pts.map((q) => q.x), ys = pts.map((q) => q.y);
    const pad = 12, x0 = Math.min(...xs) - pad, x1 = Math.max(...xs) + pad, y0 = Math.min(...ys) - pad, y1 = Math.max(...ys) + pad;
    const cw = this.host.clientWidth, ch = this.host.clientHeight;
    const sc = Math.min(cw / (x1 - x0), ch / (y1 - y0));
    this.view.w = cw / sc; this.view.h = ch / sc;
    this.view.x = (x0 + x1) / 2 - this.view.w / 2; this.view.y = (y0 + y1) / 2 - this.view.h / 2;
    this.render();
    return true;
  }

  // Thickness of the material behind each point of the face (cached per profile).
  thicknessAlong(prof) {
    if (this._thk && this._thk.prof === prof) return this._thk.vals;
    const edges = [];
    for (const r of prof.material) r.forEach((q, i) => edges.push([q, r[(i + 1) % r.length]]));
    const P = prof.facePts, vals = [];
    for (let k = 0; k < P.length; k++) {
      const a = P[Math.max(0, k - 1)], b = P[Math.min(P.length - 1, k + 1)];
      const tx = b.x - a.x, ty = b.y - a.y, L = Math.hypot(tx, ty) || 1;
      const nIn = { x: ty / L, y: -tx / L }; // towards the wall/ceiling corner
      const o = { x: P[k].x + nIn.x * 0.05, y: P[k].y + nIn.y * 0.05 };
      let best = Infinity;
      for (const [q0, q1] of edges) { const h = raySeg(o, nIn, q0, q1); if (h > 0.08 && h < best) best = h; }
      vals.push(best);
    }
    this._thk = { prof, vals };
    return vals;
  }

  mfgLayer(prof, px, fs, f) {
    const P = ['<g pointer-events="none">'];
    const th = this.thicknessAlong(prof), pts = prof.facePts, minT = this.overlay.minT;
    for (let k = 0; k + 1 < pts.length; k++) {
      const v = Math.min(th[k], th[k + 1]);
      const col = v < minT - 0.3 ? COL.bad : v < minT + 2 ? COL.near : COL.ok; // same tolerance as the production check
      P.push(`<line x1="${f(pts[k].x)}" y1="${f(pts[k].y)}" x2="${f(pts[k + 1].x)}" y2="${f(pts[k + 1].y)}" stroke="${col}" stroke-width="${f(px * 7)}" stroke-opacity="0.45" stroke-linecap="round"/>`);
    }
    // tightest radius of every curve
    for (const seg of prof.abs) {
      if (seg.type !== 'cubic') continue;
      let mr = Infinity, at = null;
      for (let k = 0; k <= 32; k++) { const r = cubicRadius(seg, k / 32); if (r < mr) { mr = r; at = segPoint(seg, k / 32); } }
      if (!at || !isFinite(mr) || mr > 2000) continue;
      const bad = mr < this.overlay.minR - 0.05;
      const label = `R ${num(round(mr, mr < 10 ? 1 : 0))}`;
      P.push(`<circle cx="${f(at.x)}" cy="${f(at.y)}" r="${f(px * 2.5)}" fill="${bad ? COL.bad : COL.guide}"/>`);
      P.push(`<text x="${f(at.x + 6 * px)}" y="${f(at.y + 4 * px)}" font-size="${f(fs * 0.85)}" stroke-width="${f(px * 2.5)}" class="lbl-radius${bad ? ' bad' : ''}">${label}</text>`);
    }
    P.push('</g>');
    return P.join('');
  }

  onUp(e) {
    this.pointers.delete(e.pointerId);
    if (this.pointers.size < 2) this.pinch = null;
    const dr = this.drag;
    this.drag = null;
    if (!dr) return;
    if (dr.kind === 'pan' && dr.bg && !dr.moved && this.interactive) {
      // click on empty space clears selection
      const ui = this.store.ui;
      if (ui.sel || ui.selEl !== undefined || (ui.multi && ui.multi.length) || ui.selOrn >= 0) { ui.sel = null; ui.selEl = -1; ui.multi = []; ui.selOrn = -1; this.onSelect('clear'); this.render(); }
    }
    if (dr.kind === 'box') {
      const b = this.box, face = this.store.design.face, ui = this.store.ui;
      this.box = null;
      const x0 = Math.min(b.a.x, b.b.x), x1 = Math.max(b.a.x, b.b.x), y0 = Math.min(b.a.y, b.b.y), y1 = Math.max(b.a.y, b.b.y);
      const inside = [];
      for (let i = 0; i < FE.nodeCount(face); i++) { const q = FE.nodePos(face, i); if (q.x >= x0 && q.x <= x1 && q.y >= y0 && q.y <= y1) inside.push(i); }
      ui.multi = inside;
      ui.sel = inside.length ? { kind: 'node', i: inside[0] } : null;
      this.onSelect('sel'); this.render();
      return;
    }
    if (this.limitHint) { this.limitHint = null; this.render(); }
    if (this.guides.length) { this.guides = []; this.render(); }
    if (dr.kind === 'node' || dr.kind === 'handle' || dr.kind === 'nodes' || dr.kind === 'stretch') this.store.commit();
    if (dr.dim && !dr.moved) this.editDim(dr.dim);
  }

  // Small number box over a dimension label; Enter or leaving it applies, Esc cancels.
  editDim({ axis, x, y }) {
    if (!this.onDimEdit) return;
    const prof = this.getProfile();
    const cur = axis === 'h' ? prof.H : axis === 'w' ? prof.D : prof.gap;
    const r = this.svg.getBoundingClientRect(), hr = this.host.getBoundingClientRect(), v = this.view;
    const sx = ((x - v.x) / v.w) * r.width + r.left - hr.left, sy = ((y - v.y) / v.h) * r.height + r.top - hr.top;
    this.host.querySelector('.dim-input')?.remove();
    const box = document.createElement('div');
    box.className = 'dim-input';
    box.style.left = `${sx}px`; box.style.top = `${sy}px`;
    box.innerHTML = `<input type="number" inputmode="decimal" step="1" min="0" value="${round(cur)}" aria-label="${t('view.dimEdit')}"><span>mm</span>`;
    this.host.appendChild(box);
    const inp = box.querySelector('input');
    inp.focus(); inp.select();
    let done = false;
    const finish = (apply) => {
      if (done) return;
      done = true;
      const val = parseFloat(String(inp.value).replace(',', '.'));
      box.remove();
      if (apply && isFinite(val) && Math.abs(val - cur) > 0.04) this.onDimEdit(axis, val);
    };
    inp.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); finish(true); }
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); finish(false); }
    });
    inp.addEventListener('blur', () => finish(true));
  }

  onDbl(e) {
    if (!this.interactive || this.store.design.mode !== 'free' || !this.canEditFree()) return;
    const hit = e.target.closest && e.target.closest('[data-hit="seg"]');
    if (!hit) return;
    const si = +hit.dataset.i;
    const p = this.toMm(e.clientX, e.clientY);
    const abs = faceToAbs(this.store.design.face);
    const { t: tt } = nearestT(abs[si], p);
    let ni;
    this.store.update((d) => { ni = FE.splitSeg(d.face, si, Math.min(0.95, Math.max(0.05, tt))); });
    this.store.ui.sel = { kind: 'node', i: ni };
    this.onSelect('sel');
    this.render();
  }

  startPinch() {
    const [a, b] = [...this.pointers.values()];
    this.drag = null;
    this.pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), mid: this.toMm((a.x + b.x) / 2, (a.y + b.y) / 2), view: { ...this.view } };
  }

  updatePinch() {
    const [a, b] = [...this.pointers.values()];
    const d = Math.hypot(a.x - b.x, a.y - b.y);
    const pv = this.pinch.view, k = this.pinch.d / Math.max(1, d);
    const nw = Math.min(2000, Math.max(8, pv.w * k)), f = nw / pv.w;
    const m = this.pinch.mid;
    this.view = { x: m.x - (m.x - pv.x) * f, y: m.y - (m.y - pv.y) * f, w: pv.w * f, h: pv.h * f };
    this.userView = true;
    // keep the pinch midpoint under the fingers
    const r = this.svg.getBoundingClientRect();
    const sx = ((a.x + b.x) / 2 - r.left) / r.width, sy = ((a.y + b.y) / 2 - r.top) / r.height;
    this.view.x = m.x - sx * this.view.w; this.view.y = m.y - sy * this.view.h;
    this.render();
  }

  setRef(ref) { this.ref = ref; this.refVisible = true; this.render(); }

  setTool(k) { this.tool = k; this.svg.classList.toggle('adding', k === 'add'); }

  toast(text, ms = 3800) {
    if (this.toastEl) this.toastEl.remove();
    const el = document.createElement('div');
    el.className = 'editor-toast';
    el.textContent = text;
    this.host.appendChild(el);
    this.toastEl = el;
    clearTimeout(this._toastT);
    this._toastT = setTimeout(() => { el.remove(); if (this.toastEl === el) this.toastEl = null; }, ms);
  }

  flashWarning(k) {
    const w = this.warnings[k];
    if (!w || !w.at) return;
    const v = this.view;
    if (w.at.x < v.x || w.at.x > v.x + v.w || w.at.y < v.y || w.at.y > v.y + v.h) this.fit();
    this.flash = k; this.render();
    clearTimeout(this._ft);
    this._ft = setTimeout(() => { this.flash = null; this.render(); }, 1400);
  }
}

// Small static SVG thumbnail of a profile (for template cards).
export function thumbnailSvg(prof) {
  const pad = 8;
  const W = Math.max(prof.D, 20) + pad * 2, H = Math.max(prof.H, 20) + pad * 2;
  const s = Math.max(W, H);
  const ox = -pad - (s - W) / 2, oy = -pad - (s - H) / 2;
  const d = prof.material.map((r) => 'M' + r.map((p) => `${p.x.toFixed(2)} ${p.y.toFixed(2)}`).join('L') + 'Z').join('');
  const sw = s / 110;
  return `<svg viewBox="${ox} ${oy} ${s} ${s}" class="thumb-svg">
    <path d="M${ox} 0H${ox + s}M0 ${oy}V${oy + s}" stroke="#cbbfae" stroke-width="${sw * 1.6}"/>
    <path d="${d}" fill="#f3ede3" fill-rule="evenodd" stroke="#2a2520" stroke-width="${sw * 1.3}" stroke-linejoin="round"/></svg>`;
}
