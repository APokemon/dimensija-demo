// Interface panels: the "Profila forma" panel (simple and expert mode, and the phone's
// bottom sheet), the figures bar, the production-check chip and list, 3D controls and modals.

import { t, num } from './i18n.js';
import { ELEMENT_TYPES, ELEMENT_ORDER, makeElement, blockTotals, scaleElements } from './blocks.js';
import * as FE from './freeedit.js';
import { WALL_COLORS } from './view3d.js';
import { round } from './geometry.js';
import { ornamentsHtml, bindOrnaments } from './ornui.js';

export const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
// Latvian: 1, 21, 31… (but not 11) take the singular
export const one = (n) => n % 10 === 1 && n % 100 !== 11;

export const GLYPHS = {
  hflat: 'M3 15H21',
  vflat: 'M12 21V3',
  chamfer: 'M4 20L20 4',
  cove: 'M5 21C5 11 11 5 21 5',
  ovolo: 'M3 19C13 19 19 13 19 3',
  bead: 'M9 21C18 21 18 3 9 3',
  groove: 'M15 21C6 21 6 3 15 3',
  sbead: 'M8 21H16V3H8',
  sgroove: 'M16 21H8V3H16',
  ogee: 'M3 20C14 20 10 4 21 4',
};
export const glyph = (type, cls = 'glyph') => `<svg viewBox="0 0 24 24" class="${cls}" aria-hidden="true"><path d="${GLYPHS[type]}"/></svg>`;

export const ICONS = {
  up: '<svg viewBox="0 0 24 24"><path d="M12 19V5M6 11l6-6 6 6"/></svg>',
  down: '<svg viewBox="0 0 24 24"><path d="M12 5v14M6 13l6 6 6-6"/></svg>',
  dup: '<svg viewBox="0 0 24 24"><rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3"/></svg>',
  del: '<svg viewBox="0 0 24 24"><path d="M5 7h14M10 11v6M14 11v6M7 7l1 13h8l1-13M9 7V4h6v3"/></svg>',
  plus: '<svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg>',
  arrow: '<svg viewBox="0 0 24 24"><path d="M5 12h14M13 6l6 6-6 6"/></svg>',
  back: '<svg viewBox="0 0 24 24"><path d="M15 6l-6 6 6 6"/></svg>',
  chev: '<svg viewBox="0 0 24 24"><path d="M9 6l6 6-6 6"/></svg>',
  bolt: '<svg viewBox="0 0 24 24"><path d="M13 3L5 14h6l-1 7 8-11h-6z"/></svg>',
  zoom: '<svg viewBox="0 0 24 24"><circle cx="10.5" cy="10.5" r="6"/><path d="M15 15l5 5M8 10.5h5M10.5 8v5"/></svg>',
  warn: '<svg viewBox="0 0 24 24"><path d="M12 4l9 16H3z"/><path d="M12 10v4M12 17v.5"/></svg>',
  check: '<svg viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>',
  keys: '<svg viewBox="0 0 24 24"><rect x="3" y="6" width="18" height="12" rx="2"/><path d="M7 10h1M11 10h1M15 10h2M7 14h10"/></svg>',
  wrench: '<svg viewBox="0 0 24 24"><path d="M14.5 6.5a4 4 0 0 0 5 5L12 19l-3 1-1-3 7.5-7.5a4 4 0 0 1-1-3z"/></svg>',
  reset: '<svg viewBox="0 0 24 24"><path d="M4 12a8 8 0 1 0 3-6.2"/><path d="M4 4v4h4"/></svg>',
  sun: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>',
  moon: '<svg viewBox="0 0 24 24"><path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z"/></svg>',
  x: '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg>',
  list: '<svg viewBox="0 0 24 24"><path d="M5 7h14M5 12h14M5 17h14"/></svg>',
};

// small cross-section pictures for the three mounting cards
export const MOUNT_PICS = {
  curtain: `<svg viewBox="0 0 48 48" class="mount-pic"><path d="M6 44V6h38" class="frame"/><path d="M11 9v28M15 9v28" class="rail"/><path d="M22 6v20c8 0 10-6 14-10s5-6 8-6V6" class="prof"/><path d="M22 6h22" class="glue"/></svg>`,
  standard: `<svg viewBox="0 0 48 48" class="mount-pic"><path d="M6 44V6h38" class="frame"/><path d="M6 36c8 0 10-6 15-12s8-12 16-12V6" class="prof"/><path d="M6 32v8M32 6h8" class="glue"/></svg>`,
  led: `<svg viewBox="0 0 48 48" class="mount-pic"><path d="M7 7h37L30 17H9z" class="light"/><path d="M6 44V6h38" class="frame"/><path d="M6 40c8 0 10-6 14-11s8-11 16-11V16H6" class="prof"/><rect x="10" y="13" width="6" height="2.5" rx=".8" class="strip"/><path d="M6 34v8" class="glue"/></svg>`,
};

// ---------- value access ----------
function getVal(d, path, prof) {
  if (path === 'total.h') return d.mode === 'block' ? blockTotals(d.blocks).h : prof.H;
  if (path === 'total.w') return d.mode === 'block' ? blockTotals(d.blocks).w : prof.D;
  return path.split('.').reduce((o, k) => (o == null ? undefined : o[k]), d);
}
function setVal(d, path, val) {
  if (path === 'total.h' || path === 'total.w') {
    const ax = path === 'total.h' ? 'h' : 'w';
    if (d.mode === 'block') d.blocks = scaleElements(d.blocks, ax, val);
    else FE.scaleFace(d.face, ax, val);
    return;
  }
  const keys = path.split('.');
  let o = d;
  for (let i = 0; i < keys.length - 1; i++) o = o[keys[i]];
  o[keys[keys.length - 1]] = val;
}

export function sliderRow({ id, label, path, min, max, step = 0.5, nmin = 0, nmax = 400, scale = 1, unit = 'mm', value }) {
  const v = value * scale;
  return `<div class="row">
    <label for="r-${id}">${esc(label)}</label>
    <div class="ctl">
      <input type="range" id="r-${id}" data-path="${path}" data-scale="${scale}" min="${min * scale}" max="${max * scale}" step="${step}" value="${round(v, 2)}" aria-label="${esc(label)}">
      <span class="numbox"><input type="number" id="n-${id}" data-path="${path}" data-scale="${scale}" min="${nmin * scale}" max="${nmax * scale}" step="${step}" value="${round(v, 1)}" inputmode="decimal" aria-label="${esc(label)}"><span class="unit">${unit}</span></span>
    </div>
  </div>`;
}

const sizeText = (e) => [e.h ? `${num(round(e.h))} ↑` : '', e.w ? `${num(round(e.w))} →` : ''].filter(Boolean).join(' · ');

// ---------- the "Profila forma" panel ----------
export class SidePanel {
  constructor(host, store, ctx) {
    this.host = host;
    this.store = store;
    // ctx: { limits, getProfile, isPhone, onSelect, onMode, onNext, onTool, onPrefs }
    this.ctx = ctx;
    this.bind();
    bindOrnaments(host, store, ctx, () => this.render());
  }

  scroller() { return this.host.querySelector('.sp-body') || this.host.closest('.side-wrap'); }

  render() {
    const d = this.store.design, ui = this.store.ui;
    const phone = this.ctx.isPhone();
    const active = document.activeElement && this.host.contains(document.activeElement) ? document.activeElement.id : null;
    const sc = this.scroller();
    const kind = `${phone}|${d.mode}|${ui.ornOpen}`;
    const scrollTop = sc && kind === this._kind ? sc.scrollTop : 0;
    this._kind = kind;
    this.host.innerHTML = phone ? this.phoneHtml(d, ui) : this.desktopHtml(d, ui);
    if (active) { const el = document.getElementById(active); if (el) el.focus({ preventScroll: true }); }
    const sc2 = this.scroller();
    if (sc2) sc2.scrollTop = scrollTop;
  }

  modeSwitch(free) {
    return `<div class="mode-sw" role="group" aria-label="${esc(t('mode.label'))}">
      <button data-act="mode" data-v="simple" class="${free ? '' : 'on'}" aria-pressed="${!free}">${t('mode.simple')}</button>
      <button data-act="mode" data-v="expert" class="${free ? 'on' : ''}" aria-pressed="${free}">${ICONS.bolt}${t('mode.expert')}</button></div>`;
  }

  elementSliders(e, i) {
    const def = ELEMENT_TYPES[e.type];
    return def.params.map((p) => {
      if (p === 'flip') return `<label class="check"><input type="checkbox" data-act="flip" data-i="${i}" ${e.flip ? 'checked' : ''}> ${t('el.param.flip')}</label>`;
      const r = def.ranges[p];
      if (p === 's') return sliderRow({ id: `e${i}${p}`, label: t('el.param.s'), path: `blocks.${i}.s`, min: r[0], max: r[1], step: 1, nmin: 0.1, nmax: 1.5, scale: 100, unit: '%', value: e.s });
      const label = p === 'b' ? t(e.type === 'groove' || e.type === 'sgroove' ? 'el.param.bGroove' : 'el.param.b') : t(`el.param.${p}`);
      return sliderRow({ id: `e${i}${p}`, label, path: `blocks.${i}.${p}`, min: r[0], max: r[1], step: 0.5, nmin: 0, nmax: 300, value: e[p] });
    }).join('');
  }

  elementActs(i, n) {
    return `<div class="el-acts">
      <button class="sq" data-act="up" data-i="${i}" title="${esc(t('el.moveUp'))}" aria-label="${esc(t('el.moveUp'))}" ${i === n - 1 ? 'disabled' : ''}>${ICONS.up}</button>
      <button class="sq" data-act="down" data-i="${i}" title="${esc(t('el.moveDown'))}" aria-label="${esc(t('el.moveDown'))}" ${i === 0 ? 'disabled' : ''}>${ICONS.down}</button>
      <button class="sq" data-act="dup" data-i="${i}" title="${esc(t('el.duplicate'))}" aria-label="${esc(t('el.duplicate'))}">${ICONS.dup}</button>
      <button class="sq danger" data-act="del" data-i="${i}" title="${esc(t('el.remove'))}" aria-label="${esc(t('el.remove'))}">${ICONS.del}</button></div>`;
  }

  // "+ Zem" / "+ Virs": add an element right next to part i; the picker opens just below
  insertRow(i, ui) {
    const open = ui.paletteOpen && ui.insertAt != null && (ui.insertAt === i || ui.insertAt === i + 1);
    return `<div class="el-insert">
      <button class="btn sm sec ${open && ui.insertAt === i ? 'on' : ''}" data-act="insert" data-at="${i}" title="${esc(t('el.addBelowHint'))}">${ICONS.plus}<span>${t('el.addBelow')}</span></button>
      <button class="btn sm sec ${open && ui.insertAt === i + 1 ? 'on' : ''}" data-act="insert" data-at="${i + 1}" title="${esc(t('el.addAboveHint'))}">${ICONS.plus}<span>${t('el.addAbove')}</span></button></div>
      ${open ? this.palette() : ''}`;
  }

  elementList(d, ui, phone) {
    const n = d.blocks.length;
    const items = d.blocks.map((e, i) => ({ e, i })).reverse(); // top of the list = ceiling
    if (!n) return `<p class="hint pad">${t('el.empty')}</p>`;
    return items.map(({ e, i }) => {
      const sel = ui.selEl === i && !phone;
      if (!sel) {
        return `<button class="el-item" data-idx="${i}" data-act="selel" data-i="${i}" draggable="${!phone}">
          ${glyph(e.type)}<span class="el-name">${t('el.' + e.type)}</span><span class="el-size">${sizeText(e)}</span>${phone ? `<span class="el-chev">${ICONS.chev}</span>` : ''}</button>`;
      }
      return `<div class="el-item sel" data-idx="${i}" draggable="true">
        <div class="el-head" data-act="selel" data-i="${i}">${glyph(e.type)}<b>${t('el.' + e.type)}</b><span class="el-pos">${t('el.pos', { n: i + 1, m: n })}</span></div>
        <div class="el-body">${this.elementSliders(e, i)}</div>
        ${this.elementActs(i, n)}${this.insertRow(i, ui)}</div>`;
    }).join('');
  }

  palette() {
    return `<div class="palette" id="palette">${ELEMENT_ORDER.map((ty) => `<button class="pal-btn" data-act="add" data-type="${ty}">${glyph(ty)}<span>${t('el.' + ty)}<small>${t('el.' + ty + '.hint')}</small></span></button>`).join('')}</div>`;
  }

  // Ornaments are a little out of the way: a small link under the parts that opens them in place.
  ornBlock(d, ui) {
    const n = (d.ornaments || []).length;
    if (!ui.ornOpen) return `<button class="orn-link" data-act="ornopen">${n ? '' : ICONS.plus}<span>${t('orn.link')}${n ? ` · ${n}` : ''}</span>${n ? ICONS.chev : ''}</button>`;
    return ornamentsHtml(d, ui, this.ctx.getProfile(), { closable: true });
  }

  desktopHtml(d, ui) {
    const free = d.mode === 'free';
    let head = `<div class="sp-head"><h2 class="sp-title">${t('panel.title')}</h2>${this.modeSwitch(free)}`;
    let body = '', foot = '';
    if (free) {
      head += `<p class="sp-hint">${t('free.help')}</p></div>`;
      body = this.expertHtml(d, ui);
    } else {
      head += `<p class="sp-hint">${t('panel.elementsHint', { n: d.blocks.length })}</p></div>`;
      body = `<div class="el-list">${this.elementList(d, ui, false)}</div>`;
      if (ui.paletteOpen && ui.insertAt == null) body += this.palette();
      body += this.ornBlock(d, ui);
      foot = `<div class="sp-foot">
        <button class="btn sec wide ${ui.paletteOpen ? 'on' : ''}" data-act="palette">${ICONS.plus}<span>${t('panel.addElement')}</span></button>
        <button class="btn primary wide big" data-act="next"><span>${t('step.nextMount')}</span>${ICONS.arrow}</button></div>`;
    }
    return `${head}<div class="sp-body">${body}</div>${foot}`;
  }

  // Phone: a sliding panel with the parts ("Detaļas"); a tapped part opens its editor.
  phoneHtml(d, ui) {
    const free = d.mode === 'free';
    // the panel slides: closed it is one bar ("Detaļas"), the drawing gets the screen
    const n = free ? FE.nodeCount(d.face) : d.blocks.length;
    document.body.classList.toggle('sheet-closed', !ui.sheetOpen);
    // one bar: "Detaļas · n ▲/▼" opens and closes the panel (a tap on the drawing closes it too),
    // "Tālāk →" goes on to the next step; open, the bar stays at the top of the panel
    const open = !!ui.sheetOpen;
    const bar = `<div class="sheet-bar">
      <button class="sheet-toggle" data-act="sheet" data-v="${open ? 0 : 1}" aria-expanded="${open}" title="${esc(t(open ? 'sheet.close' : 'sheet.open'))}">${ICONS.list}<b>${t('sheet.peek')}</b><small>${n}</small>${open ? ICONS.down : ICONS.up}</button>
      <button class="btn primary sheet-next" data-act="next"><span>${t('step.next')}</span>${ICONS.arrow}</button></div>`;
    if (!open) {
      document.body.classList.remove('part-open');
      return `<div class="sp-body sheet peek">${bar}</div>`;
    }
    let html = bar; // simple/expert is in the ⋯ menu on the phone
    let partOpen = false;
    if (free) {
      html += this.expertHtml(d, ui);
      partOpen = !!ui.sel;
    } else {
      const i = ui.selEl;
      if (i >= 0 && d.blocks[i] && !ui.ornOpen) {
        const e = d.blocks[i];
        partOpen = true;
        html += `<div class="pe">
          <div class="pe-top"><button class="link-back" data-act="backlist">${ICONS.back}${t('sheet.allElements')}</button>
            <span class="pe-nav"><button class="sq" data-act="selel" data-i="${i - 1}" ${i <= 0 ? 'disabled' : ''} aria-label="${esc(t('el.prev'))}">${ICONS.back}</button><span class="el-pos">${i + 1} / ${d.blocks.length}</span><button class="sq" data-act="selel" data-i="${i + 1}" ${i >= d.blocks.length - 1 ? 'disabled' : ''} aria-label="${esc(t('el.next'))}">${ICONS.chev}</button></span></div>
          <div class="pe-title">${glyph(e.type)}<b>${t('el.' + e.type)}</b></div>
          <div class="el-body">${this.elementSliders(e, i)}</div>
          <div class="pe-acts">${this.elementActs(i, d.blocks.length)}${this.insertRow(i, ui)}</div></div>`;
      } else {
        html += `<div class="sheet-row"><span class="muted">${t('sheet.fromCeiling')}</span><button class="link-btn" data-act="palette">${ICONS.plus}${t('sheet.add')}</button></div>`;
        if (ui.paletteOpen) html += this.palette();
        html += `<div class="el-list">${this.elementList(d, ui, true)}</div>${this.ornBlock(d, ui)}`;
      }
    }
    // while one part is open, the "next step" bar steps aside so all its controls are in reach
    document.body.classList.toggle('part-open', partOpen);
    return `<div class="sp-body sheet">${html}</div>`;
  }

  // Expert mode inspector.
  expertHtml(d, ui) {
    const face = d.face;
    const sel = ui.sel;
    const L = this.ctx.limits;
    const step = ui.snap ? 1 : 0.1;
    const numIn = (id, act, val, unit = 'mm', extra = '') => `<span class="numbox"><input type="number" id="${id}" data-act="${act}" step="${step}" value="${round(val, 1)}" ${extra}><span class="unit">${unit}</span></span>`;
    const multi = ui.multi && ui.multi.length > 1 ? ui.multi : null;
    const last = FE.nodeCount(face) - 1;
    const zoomBtn = `<button class="btn sm sec" data-act="zoomsel" title="${esc(t('free.zoomSelHint'))}">${ICONS.zoom}<span>${t('free.zoomSel')}</span></button>`;
    const parts = [];
    if (multi) {
      parts.push(`<section class="insp"><div class="sp-label">${t('free.multi', { n: multi.length })}</div>
        <div class="xy"><label>Δx${numIn('mdx', 'mdx', ui.mdx || 0)}</label><label>Δy${numIn('mdy', 'mdy', ui.mdy || 0)}</label></div>
        <div class="btn-grid"><button class="btn sm sec" data-act="movemulti">${t('free.move')}</button>
          <button class="btn sm sec" data-act="alignh" title="${esc(t('free.alignHHint'))}">${t('free.alignH')}</button>
          <button class="btn sm sec" data-act="alignv" title="${esc(t('free.alignVHint'))}">${t('free.alignV')}</button>
          <button class="btn sm sec danger" data-act="delmulti">${ICONS.del}<span>${t('free.deletePoints')}</span></button></div>
        <div class="btn-row">${zoomBtn}</div></section>`);
    } else if (sel && (sel.kind === 'seg' || sel.kind === 'handle') && sel.i < face.segs.length) {
      const sg = face.segs[sel.i];
      const ai = FE.arcInfo(face, sel.i);
      const p0 = FE.nodePos(face, sel.i);
      const chord = Math.hypot(sg.to.x - p0.x, sg.to.y - p0.y);
      const kind = sg.type === 'line' ? 'line' : 'curve';
      let exact = '';
      if (sg.type === 'line') {
        const li = FE.lineInfo(face, sel.i);
        exact = `<div class="xy"><label>${t('free.length')}${numIn('sll', 'linelen', li.len)}</label><label>${t('free.angle')}${numIn('sla', 'lineang', li.ang, '°')}</label></div>`;
      }
      const arc = ai
        ? `<div class="tool-row"><label>${t(ai.fillet ? 'free.filletArc' : 'free.arc')}, ${t('free.radius').toLowerCase()}${numIn('sar', 'arcr', ai.r)}</label>${ai.fillet ? '' : `<button class="btn sm sec" data-act="arcflip">${t('free.arcFlip')}</button>`}</div>`
        : `<div class="tool-row"><label>${t('free.radius')}${numIn('sar', 'arcnew', ui.arcR ?? Math.max(round(chord * 0.75, 1), round(chord / 2 + 0.1, 1)))}</label><button class="btn sm sec" data-act="arcmake">${t('free.arcMakeBtn')}</button></div><p class="hint">${t('free.arcMin', { r: num(round(chord / 2, 1)) })}</p>`;
      const handles = sg.type === 'cubic' ? `<details class="fold mini"><summary><span class="fold-txt"><b>${t('free.handles')}</b></span><span class="fold-chev">${ICONS.chev}</span></summary><div class="fold-body">${['c1', 'c2'].map((w, k) => `<div class="xy"><span class="xy-label">${t(k ? 'free.handle2' : 'free.handle1')}</span>
          <label>X${numIn(`h${w}x`, 'handle', sg[w].x, 'mm', `data-w="${w}" data-ax="x"`)}</label>
          <label>Y${numIn(`h${w}y`, 'handle', sg[w].y, 'mm', `data-w="${w}" data-ax="y"`)}</label></div>`).join('')}</div></details>` : '';
      parts.push(`<section class="insp"><div class="sp-label">${t('free.segment2', { a: sel.i + 1, b: sel.i + 2 })}</div>
        <div class="seg-grid">
          <button class="segt ${kind === 'line' ? 'on' : ''}" data-act="segline"><svg viewBox="0 0 24 24" class="glyph sm"><path d="M12 20V4"/></svg>${t('free.makeLine')}</button>
          <button class="segt ${kind === 'curve' && !ai ? 'on' : ''}" data-act="segcurve">${glyph('ogee', 'glyph sm')}${t('free.makeCurve')}</button>
          <button class="segt" data-act="segcove">${glyph('cove', 'glyph sm')}${t('free.makeCove')}</button>
          <button class="segt" data-act="segovolo">${glyph('ovolo', 'glyph sm')}${t('free.makeOvolo')}</button>
        </div>${exact}
        <div class="sub-title">${t('free.arcMake')}</div>${arc}
        <div class="btn-row"><button class="btn sm sec" data-act="split">${ICONS.plus}<span>${t('free.split')}</span></button>${zoomBtn}</div>${handles}</section>`);
    }
    // the selected point
    const pi = sel && sel.kind === 'node' ? sel.i : null;
    if (!multi && pi != null && pi <= last) {
      const p = FE.nodePos(face, pi);
      const inner = pi > 0 && pi < last;
      const ty = FE.nodeType(face, pi);
      const ci = inner ? FE.cornerInfo(face, pi) : null;
      let corner = '';
      if (ci && ci.lines && ci.ok) {
        corner = `<div class="tool-row"><label>${t('free.fillet')}${numIn('ffr', 'filletr', ui.filletR ?? Math.min(5, round(ci.maxR, 1)))}</label><button class="btn sm sec" data-act="fillet">${t('free.filletBtn')}</button></div>
          <div class="tool-row"><label>${t('free.chamfer')}${numIn('fcd', 'chamferd', ui.chamferD ?? Math.min(3, round(ci.maxD, 1)))}</label><button class="btn sm sec" data-act="chamfer">${t('free.chamferBtn')}</button></div>
          <p class="hint">${t('free.cornerMax', { r: num(round(ci.maxR, 1)), d: num(round(ci.maxD, 1)) })}</p>`;
      } else if (inner) corner = `<p class="hint">${t('free.cornerOnlyLines')}</p>`;
      parts.push(`<section class="insp"><div class="sp-label">${t('free.pointN', { n: pi + 1 })}</div>
        <div class="xy"><label>X${numIn('nx', 'nodex', p.x, 'mm', pi === 0 ? 'disabled' : '')}</label><label>Y${numIn('ny', 'nodey', p.y, 'mm', pi === last ? 'disabled' : '')}</label></div>
        ${pi === 0 ? `<p class="hint">${t('free.wallPoint')}</p>` : ''}${pi === last ? `<p class="hint">${t('free.ceilPoint')}</p>` : ''}
        ${inner ? `<div class="sub-title">${t('free.pointType')}</div><div class="seg3">${['corner', 'smooth', 'sym'].map((k) => `<button class="${ty === k ? 'on' : ''}" data-act="nodetype" data-v="${k}" title="${esc(t('free.type.' + k + 'Hint'))}">${t('free.type.' + k)}</button>`).join('')}</div>` : ''}
        ${corner}
        <div class="btn-row">${zoomBtn}<button class="btn sm sec danger" data-act="delnode" ${!inner ? 'disabled' : ''}>${ICONS.del}<span>${t('free.deletePoint')}</span></button></div></section>`);
    }
    if (!parts.length) parts.push(`<p class="hint pad">${t('free.pointNone')}</p>`);
    parts.push(this.ornBlock(d, ui));
    // keyboard shortcuts: only on a computer, as one short line (the 1 mm snap is always on; Alt while dragging turns it off)
    if (!this.ctx.isPhone()) parts.push(`<p class="hint keys-hint">${t('free.keys')}</p>`);
    return parts.join('');
  }

  // Scroll so that element el is back at screen position y. If the panel is already at the top,
  // a temporary spacer above it makes room; it closes when the pointer leaves the panel.
  keepAt(el, y) {
    const sc = this.scroller();
    if (!sc) return;
    if (!this.spacer || !sc.contains(this.spacer)) {
      this.spacer = document.createElement('div');
      this.spacer.className = 'move-spacer';
      sc.insertBefore(this.spacer, sc.firstChild);
      const spacer = this.spacer;
      const close = () => {
        const h = spacer.offsetHeight;
        if (!h) return;
        spacer.style.height = '0px';
        sc.scrollTop -= h;
      };
      sc.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse') close(); });
      sc.addEventListener('pointerdown', (e) => { if (!e.target.closest('[data-act="up"],[data-act="down"]')) close(); });
    }
    const dy = el.getBoundingClientRect().top - y;
    const want = sc.scrollTop + dy;
    if (want < 0) this.spacer.style.height = `${this.spacer.offsetHeight - want}px`;
    sc.scrollTop += el.getBoundingClientRect().top - y;
  }

  // Scroll the panel so element i is fully visible (including its buttons) and flash it.
  reveal(i) {
    const card = this.host.querySelector(`.el-item[data-idx="${i}"]`);
    const sc = this.scroller();
    if (!card || !sc) return;
    const cr = card.getBoundingClientRect(), sr = sc.getBoundingClientRect();
    const pad = 12;
    let dy = 0;
    if (cr.top < sr.top + pad || cr.height > sr.height - 2 * pad) dy = cr.top - sr.top - pad;
    else if (cr.bottom > sr.bottom - pad) dy = cr.bottom - sr.bottom + pad;
    if (dy) sc.scrollTo({ top: sc.scrollTop + dy, behavior: 'smooth' });
    card.classList.remove('flash'); void card.offsetWidth; card.classList.add('flash');
  }

  // Update input values in place (while a slider is being dragged).
  sync() {
    const d = this.store.design, prof = this.ctx.getProfile();
    for (const inp of this.host.querySelectorAll('input[data-path]')) {
      if (inp === document.activeElement) continue;
      const sc = +inp.dataset.scale || 1;
      const v = getVal(d, inp.dataset.path, prof);
      if (v !== undefined) inp.value = round(v * sc, inp.type === 'range' ? 2 : 1);
    }
    for (const row of this.host.querySelectorAll('.el-item[data-idx]')) {
      const e = d.blocks && d.blocks[+row.dataset.idx];
      const small = row.querySelector('.el-size');
      if (e && small) small.textContent = sizeText(e);
    }
  }

  bind() {
    const h = this.host, st = this.store;
    h.addEventListener('input', (e) => {
      const inp = e.target;
      if (!inp.dataset.path) return;
      const sc = +inp.dataset.scale || 1;
      let val = parseFloat(String(inp.value).replace(',', '.'));
      if (!isFinite(val)) return;
      if (inp.type === 'number') return; // numbers apply on change
      val /= sc;
      st.update((d) => setVal(d, inp.dataset.path, val), { commit: false, reason: 'slider' });
      const twin = h.querySelector(`#n-${inp.id.slice(2)}`);
      if (twin) twin.value = round(val * sc, 1);
    });
    h.addEventListener('change', (e) => {
      const inp = e.target;
      if (inp.dataset.path) {
        const sc = +inp.dataset.scale || 1;
        let val = parseFloat(String(inp.value).replace(',', '.'));
        if (!isFinite(val)) { this.render(); return; }
        val = Math.min(+inp.max, Math.max(+inp.min, val)) / sc;
        st.update((d) => setVal(d, inp.dataset.path, val), { reason: 'value' });
        return;
      }
      const act = inp.dataset.act;
      if (act === 'hollow') st.update((d) => { d.back.hollow = inp.checked; });
      if (act === 'flip') st.update((d) => { d.blocks[+inp.dataset.i].flip = inp.checked; });
      if (act === 'snap') { st.ui.snap = inp.checked; this.ctx.onPrefs({ snap: inp.checked }); this.render(); }
      const sel = st.ui.sel;
      const numv = parseFloat(String(inp.value).replace(',', '.'));
      if ((act === 'nodex' || act === 'nodey') && sel && isFinite(numv)) {
        st.update((d) => {
          const p = { ...FE.nodePos(d.face, sel.i) };
          p[act === 'nodex' ? 'x' : 'y'] = numv;
          FE.setNode(d.face, sel.i, p);
        });
      }
      if ((act === 'linelen' || act === 'lineang') && sel && isFinite(numv)) {
        st.update((d) => {
          const li = FE.lineInfo(d.face, sel.i);
          FE.setLineLenAng(d.face, sel.i, act === 'linelen' ? Math.max(0.1, numv) : li.len, act === 'lineang' ? numv : li.ang);
        });
      }
      if (act === 'arcr' && sel && isFinite(numv) && numv > 0) st.update((d) => { FE.setArcRadius(d.face, sel.i, numv); });
      if (act === 'arcnew' && isFinite(numv)) st.ui.arcR = numv;
      if (act === 'filletr' && isFinite(numv)) st.ui.filletR = numv;
      if (act === 'chamferd' && isFinite(numv)) st.ui.chamferD = numv;
      if (act === 'mdx' && isFinite(numv)) st.ui.mdx = numv;
      if (act === 'mdy' && isFinite(numv)) st.ui.mdy = numv;
      if (act === 'handle' && sel && isFinite(numv)) {
        st.update((d) => {
          const s = d.face.segs[sel.i];
          if (s.type === 'cubic') FE.setHandle(d.face, sel.i, inp.dataset.w, { ...s[inp.dataset.w], [inp.dataset.ax]: numv });
        });
      }
    });
    h.addEventListener('toggle', (e) => {
      const f = e.target.dataset && e.target.dataset.fold;
      if (f === 'prod') st.ui.prodOpen = e.target.open;
      if (f === 'els') st.ui.elsOpen = e.target.open;
      if (f === 'keys') st.ui.keysOpen = e.target.open;
    }, true);
    h.addEventListener('click', (e) => {
      // the tap that opened the panel from the drawing must not also "click" what slid under the finger
      if (performance.now() - (st.ui.sheetOpenedAt || 0) < 450) { e.preventDefault(); e.stopPropagation(); return; }
      const b = e.target.closest('[data-act]');
      if (!b || b.tagName === 'INPUT' || b.tagName === 'DETAILS') return;
      if (b.disabled) return;
      const act = b.dataset.act, i = +b.dataset.i;
      const ui = st.ui;
      switch (act) {
        case 'selel':
          ui.selEl = ui.selEl === i && !this.ctx.isPhone() ? -1 : i; ui.paletteOpen = false; ui.insertAt = null;
          this.render(); this.ctx.onSelect();
          if (!this.ctx.isPhone() && ui.selEl >= 0) requestAnimationFrame(() => this.reveal(ui.selEl));
          break;
        case 'backlist': ui.selEl = -1; this.render(); this.ctx.onSelect(); break;
        case 'ornopen':
          ui.ornOpen = true; if (!(st.design.ornaments || []).length) ui.ornPalOpen = true;
          this.render();
          requestAnimationFrame(() => this.host.querySelector('.orn-sec')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }));
          break;
        case 'ornclose': ui.ornOpen = false; ui.ornPalOpen = false; ui.selOrn = -1; this.render(); this.ctx.onSelect(); break;
        case 'sheet': ui.sheetOpen = b.dataset.v === '1'; this.render(); break;
        case 'mode': this.ctx.onMode(b.dataset.v); break;
        case 'next': this.ctx.onNext(); break;
        case 'up': case 'down': {
          // The moved element stays selected and its button stays under the finger/cursor,
          // so it can be moved several steps in a row.
          const j = act === 'up' ? i + 1 : i - 1;
          const before = b.getBoundingClientRect().top;
          ui.selEl = j; ui.paletteOpen = false;
          st.update((d) => { [d.blocks[i], d.blocks[j]] = [d.blocks[j], d.blocks[i]]; });
          this.ctx.onSelect();
          const nb = this.host.querySelector(`button[data-act="${act}"][data-i="${j}"]`);
          if (nb) {
            if (!this.ctx.isPhone()) this.keepAt(nb, before);
            nb.focus({ preventScroll: true });
          }
          break;
        }
        case 'dup': ui.selEl = i + 1; st.update((d) => { d.blocks.splice(i + 1, 0, { ...structuredClone(d.blocks[i]), id: makeElement('vflat').id }); }); this.ctx.onSelect(); break;
        case 'del': ui.selEl = -1; st.update((d) => { d.blocks.splice(i, 1); }); this.ctx.onSelect(); break;
        case 'palette': ui.insertAt = null;
          ui.paletteOpen = !ui.paletteOpen; this.render();
          if (ui.paletteOpen) requestAnimationFrame(() => this.host.querySelector('#palette')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }));
          break;
        case 'insert': {
          const at = +b.dataset.at;
          const same = ui.paletteOpen && ui.insertAt === at;
          ui.insertAt = same ? null : at; ui.paletteOpen = !same;
          this.render();
          break;
        }
        case 'add': {
          const at = ui.insertAt != null ? ui.insertAt : ui.selEl >= 0 ? ui.selEl + 1 : st.design.blocks.length;
          ui.selEl = at; ui.paletteOpen = false; ui.insertAt = null;
          st.update((d) => { d.blocks.splice(at, 0, makeElement(b.dataset.type)); });
          this.ctx.onSelect(); if (!this.ctx.isPhone()) this.reveal(at);
          break;
        }
        case 'delnode': {
          const sel = ui.sel;
          if (sel && sel.kind === 'node') { st.update((d) => { FE.deleteNode(d.face, sel.i); }); ui.sel = null; this.render(); }
          break;
        }
        case 'nodetype': {
          const sel = ui.sel;
          if (sel && sel.kind === 'node') st.update((d) => { FE.setNodeType(d.face, sel.i, b.dataset.v); });
          this.render();
          break;
        }
        case 'fillet': case 'chamfer': {
          const sel = ui.sel;
          if (!sel || sel.kind !== 'node') break;
          const v = act === 'fillet' ? (ui.filletR ?? parseFloat(this.host.querySelector('#ffr').value)) : (ui.chamferD ?? parseFloat(this.host.querySelector('#fcd').value));
          let okk = false;
          st.update((d) => { okk = act === 'fillet' ? FE.filletNode(d.face, sel.i, v) : FE.chamferNode(d.face, sel.i, v); });
          if (okk) ui.sel = { kind: 'seg', i: sel.i };
          ui.multi = [];
          this.render(); this.ctx.onSelect();
          break;
        }
        case 'arcmake': case 'arcflip': {
          const sel = ui.sel;
          if (!sel) break;
          if (act === 'arcmake') {
            const r = ui.arcR ?? parseFloat(this.host.querySelector('#sar').value);
            st.update((d) => { FE.arcSeg(d.face, sel.i, r, 1); });
          } else st.update((d) => { const a = FE.arcInfo(d.face, sel.i); if (a) FE.setArcRadius(d.face, sel.i, a.r, -a.side); });
          ui.sel = { kind: 'seg', i: sel.i };
          this.render(); this.ctx.onSelect();
          break;
        }
        case 'movemulti': if (ui.multi && ui.multi.length) st.update((d) => { FE.moveNodes(d.face, ui.multi, ui.mdx || 0, ui.mdy || 0); }); break;
        case 'alignh': if (ui.multi && ui.multi.length > 1) st.update((d) => { FE.alignNodes(d.face, ui.multi, 'y'); }); break;
        case 'alignv': if (ui.multi && ui.multi.length > 1) st.update((d) => { FE.alignNodes(d.face, ui.multi, 'x'); }); break;
        case 'delmulti': if (ui.multi && ui.multi.length) { const m = ui.multi.slice(); ui.multi = []; ui.sel = null; st.update((d) => { FE.deleteNodes(d.face, m); }); } break;
        case 'zoomsel': this.ctx.onTool('zoomsel'); break;
        case 'segline': case 'segcurve': case 'segcove': case 'segovolo': case 'split': {
          const sel = ui.sel;
          if (!sel) break;
          if (act === 'split') { let ni; st.update((d) => { ni = FE.splitSeg(d.face, sel.i, 0.5); }); ui.sel = { kind: 'node', i: ni }; this.render(); break; }
          st.update((d) => {
            if (act === 'segline') FE.setSegType(d.face, sel.i, 'line');
            if (act === 'segcurve') FE.setSegType(d.face, sel.i, 'cubic');
            if (act === 'segcove') FE.setSegArc(d.face, sel.i, 'cove');
            if (act === 'segovolo') FE.setSegArc(d.face, sel.i, 'ovolo');
          });
          ui.sel = { kind: 'seg', i: sel.i }; this.render();
          break;
        }
      }
    });

    // Drag and drop reordering of elements (computer).
    let dragIdx = null;
    h.addEventListener('dragstart', (e) => {
      const c = e.target.closest('.el-item');
      if (!c) return;
      dragIdx = +c.dataset.idx;
      c.classList.add('dragging');
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData('text/plain', String(dragIdx));
    });
    h.addEventListener('dragend', (e) => { const c = e.target.closest('.el-item'); if (c) c.classList.remove('dragging'); h.querySelectorAll('.drop-above,.drop-below').forEach((x) => x.classList.remove('drop-above', 'drop-below')); });
    h.addEventListener('dragover', (e) => {
      const c = e.target.closest('.el-item');
      if (!c || dragIdx === null) return;
      e.preventDefault();
      const r = c.getBoundingClientRect();
      const above = e.clientY < r.top + r.height / 2;
      h.querySelectorAll('.drop-above,.drop-below').forEach((x) => x.classList.remove('drop-above', 'drop-below'));
      c.classList.add(above ? 'drop-above' : 'drop-below');
    });
    h.addEventListener('drop', (e) => {
      const c = e.target.closest('.el-item');
      if (!c || dragIdx === null) return;
      e.preventDefault();
      const r = c.getBoundingClientRect();
      const above = e.clientY < r.top + r.height / 2;
      const target = +c.dataset.idx;
      // the list is shown reversed: "above" means a higher index (closer to the ceiling)
      let to = above ? target + 1 : target;
      const from = dragIdx;
      dragIdx = null;
      if (to > from) to -= 1;
      if (to === from) { this.render(); return; }
      st.ui.selEl = to;
      st.update((d) => { const [m] = d.blocks.splice(from, 1); d.blocks.splice(to, 0, m); });
      this.ctx.onSelect();
    });
  }
}

// ---------- figures bar ----------
// fig: { ok, count, metresPerBlock, pricePerM } or null while it is being worked out.
// opts: { expert, phone, points, currency, onEdit(axis, value) }
export function renderStats(host, prof, fig, opts = {}) {
  const cur = opts.currency || '€';
  if (opts.phone) {
    // phone: one small chip on the drawing (sizes are tapped on the drawing itself)
    const price = !opts.expert && fig && fig.ok && fig.pricePerM != null ? ` · ${t('fig.priceVal', { p: fig.pricePerM, c: cur })}` : '';
    host.innerHTML = `<div class="stat-chip">${round(prof.H)} × ${round(prof.D)} mm${prof.led ? ` · ↓${round(prof.gap)}` : ''}${price}</div>`;
    host.onclick = null;
    return;
  }
  const items = [
    { k: t('stats.height'), v: t('stats.mm', { v: round(prof.H) }), dim: 'h' },
    { k: t('stats.depth'), v: t('stats.mm', { v: round(prof.D) }), dim: 'w' },
  ];
  if (!opts.phone) {
    if (prof.led) items.push({ k: t('stats.gap'), v: t('stats.mm', { v: round(prof.gap) }), dim: 'gap' });
    if (opts.expert) items.push({ k: t('stats.points'), v: String(opts.points || 0) });
  }
  // pieces per block is workshop information and is not shown; only the indicative price
  const busy = `<span class="busy"><i class="spin"></i>${t('fig.busy')}</span>`;
  if (!opts.expert) {
    if (!fig) items.push({ k: t('fig.price'), v: busy, cls: 'fig' });
    else if (fig.ok && fig.pricePerM != null) items.push({ k: t('fig.price'), v: t('fig.priceVal', { p: fig.pricePerM, c: cur }), cls: 'fig' });
  }
  host.innerHTML = items.map((it) => `<div class="stat ${it.cls || ''} ${it.dim ? 'editable' : ''}" ${it.dim ? `data-dim="${it.dim}" role="button" tabindex="0"` : ''} title="${esc(it.tip || (it.dim ? t('view.dimEdit') : ''))}"><span>${it.k}</span><b>${it.v}</b></div>`).join('');
  host.onclick = (e) => {
    const c = e.target.closest('[data-dim]');
    if (!c || !opts.onEdit || c.querySelector('input')) return;
    const axis = c.dataset.dim;
    const curv = axis === 'h' ? prof.H : axis === 'w' ? prof.D : prof.gap;
    const b = c.querySelector('b');
    b.innerHTML = `<input type="number" inputmode="decimal" value="${round(curv)}" step="1" aria-label="${esc(c.querySelector('span').textContent)}"><small>mm</small>`;
    const inp = b.querySelector('input');
    inp.focus(); inp.select();
    let done = false;
    const finish = (ok) => {
      if (done) return; done = true;
      const v = parseFloat(String(inp.value).replace(',', '.'));
      if (ok && isFinite(v) && Math.abs(v - curv) > 0.04) opts.onEdit(axis, v);
      else renderStats(host, prof, fig, opts);
    };
    inp.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') finish(true); if (ev.key === 'Escape') { ev.stopPropagation(); finish(false); } });
    inp.addEventListener('blur', () => finish(true));
  };
}

// ---------- production check: chip, list and pop-up ----------
export function renderCheckChip(host, warnings, { compact = false } = {}) {
  const n = warnings.length;
  if (!n) {
    host.className = 'chip-check ok';
    host.innerHTML = `${ICONS.check}<span>${t('check.ok')}</span>`;
    host.title = t('check.okHint');
    return;
  }
  host.className = 'chip-check warn';
  host.innerHTML = `${ICONS.warn}<span>${compact ? n : t(one(n) ? 'check.countOne' : 'check.count', { n })}</span>`;
  host.title = t('check.open');
}

// The list of problems with "Labot" (fix) and "Parādīt" (show on the drawing).
export function checkListHtml(warnings, fixes, { showBtn = true } = {}) {
  if (!warnings.length) return `<p class="check-ok">${ICONS.check}<span>${t('check.okLong')}</span></p>`;
  return `<ol class="check-list">${warnings.map((w, k) => `<li>
      <span class="w-num">${k + 1}</span>
      <div class="w-txt"><p>${esc(t(w.key, w.params))}</p>
        <div class="w-btns">${fixes[k] ? `<button class="btn sm primary" data-fix="${k}">${t('warn.fix')}</button>` : ''}${showBtn && w.at ? `<button class="btn sm sec" data-show="${k}">${t('check.show')}</button>` : ''}</div></div></li>`).join('')}</ol>`;
}

export function bindCheckList(host, { onFix, onShow, onAsk, onClose }) {
  host.onclick = (e) => {
    const f = e.target.closest('[data-fix]');
    if (f) { onFix(+f.dataset.fix); return; }
    const s = e.target.closest('[data-show]');
    if (s) { onShow(+s.dataset.show); return; }
    if (e.target.closest('[data-ask]')) { onAsk(); return; }
    if (e.target.closest('[data-close]') && onClose) onClose();
  };
}

export function renderCheckPop(host, warnings, fixes, handlers) {
  host.innerHTML = `<div class="pop-head">${ICONS.warn}<b>${t('check.title')}</b><button class="icon" data-close aria-label="${esc(t('gallery.close'))}">${ICONS.x}</button></div>
    ${checkListHtml(warnings, fixes)}
    <button class="pop-ask" data-ask>${t('check.ask')}${ICONS.arrow}</button>`;
  bindCheckList(host, handlers);
}

// ---------- 3D controls ----------
// full: the Montāža step (LED light and curtains); in the shape step only light and walls.
export function render3DControls(host, prefs, type, onChange, { full = false } = {}) {
  const isLed = full && type === 'led', isCurtain = full && type === 'curtain';
  const wallBtns = Object.entries(WALL_COLORS).map(([k, c]) => `<button class="swatch ${prefs.wall === k ? 'on' : ''}" data-wall="${k}" style="--c:${c}" title="${esc(t('wall.' + k))}" aria-label="${esc(t('wall.' + k))}"></button>`).join('');
  const temps = [2700, 4000, 6000].map((k) => `<button class="swatch led t${k} ${prefs.ledTemp === k ? 'on' : ''}" data-temp="${k}" title="${esc(t('3d.k' + k))}" aria-label="${esc(t('3d.k' + k))}"></button>`).join('');
  host.innerHTML = `
    <div class="c3-row"><span class="c3-label">${t('3d.light')}</span>
      <div class="seg2 small"><button class="${!prefs.evening ? 'on' : ''}" data-evening="0">${ICONS.sun}${t('3d.day')}</button><button class="${prefs.evening ? 'on' : ''}" data-evening="1">${ICONS.moon}${t('3d.evening')}</button></div>
      </div>
    ${isCurtain ? `<div class="c3-row"><span class="c3-label">${t('3d.curtains')}</span>
      <button class="switch ${prefs.curtains !== false ? 'on' : ''}" data-curtains role="switch" aria-checked="${prefs.curtains !== false}"><span class="knob"></span><span class="sw-txt">${prefs.curtains !== false ? t('3d.curtainsOn') : t('3d.curtainsOff')}</span></button></div>` : ''}
    ${isLed ? `<div class="c3-row"><span class="c3-label">${t('3d.led')}</span>
      <button class="switch ${prefs.led ? 'on' : ''}" data-led role="switch" aria-checked="${!!prefs.led}"><span class="knob"></span><span class="sw-txt">${prefs.led ? t('3d.ledOn') : t('3d.ledOff')}</span></button>
      <div class="swatches end">${temps}</div></div>` : ''}
    <div class="c3-row"><span class="c3-label">${t('3d.walls')}</span><div class="swatches">${wallBtns}</div>
      <button class="sq end" data-reset title="${esc(t('3d.reset'))}" aria-label="${esc(t('3d.reset'))}">${ICONS.reset}</button></div>`;
  host.onclick = (e) => {
    const b = e.target.closest('button');
    if (!b || b.disabled) return;
    if (b.dataset.evening !== undefined) onChange({ evening: b.dataset.evening === '1' });
    else if (b.dataset.led !== undefined) onChange({ led: !prefs.led });
    else if (b.dataset.curtains !== undefined) onChange({ curtains: prefs.curtains === false });
    else if (b.dataset.temp) onChange({ ledTemp: +b.dataset.temp });
    else if (b.dataset.wall) onChange({ wall: b.dataset.wall });
    else if (b.dataset.reset !== undefined) onChange({}, 'reset');
  };
}

// ---------- 3D room shape picker ----------
const SCENE_ICONS = {
  corner: '<path d="M6 19V6h13"/>',
  two: '<path d="M5 19V6h14v13"/>',
  outer: '<path d="M4 19V6h6v5h5V6h5"/>',
  round: '<path d="M3 7h5a4 4 0 0 0 8 0h5"/>',
  window: '<path d="M4 19V5h16v14"/><rect x="8.5" y="8" width="7" height="7"/><path d="M12 8v7"/>',
};
// 3D rooms to choose from ("Stūris" and "2 stūri" removed 2026-12-06: the other three show more)
export const SCENES_SHOWN = ['outer', 'round', 'window'];
export function renderScenePicker(host, current, onPick) {
  host.innerHTML = SCENES_SHOWN.map((k) => `<button class="${k === current ? 'on' : ''}" data-scene="${k}" title="${esc(t('scene.' + k + 'Hint'))}" aria-pressed="${k === current}">
    <svg viewBox="0 0 24 24">${SCENE_ICONS[k]}</svg><span>${t('scene.' + k)}</span></button>`).join('');
  host.onclick = (e) => {
    const b = e.target.closest('[data-scene]');
    if (b) onPick(b.dataset.scene);
  };
}

// ---------- modals ----------
// extraHtml: trusted markup from the app itself (e.g. a small drawing), shown under the text.
export function confirmModal(host, text, okLabel, cancelLabel, extraHtml = '') {
  return new Promise((resolve) => {
    host.innerHTML = `<div class="modal-box" role="dialog" aria-modal="true"><p>${esc(text)}</p>${extraHtml}<div class="modal-btns">${cancelLabel ? `<button class="btn sec" data-v="0">${esc(cancelLabel)}</button>` : ''}<button class="btn primary" data-v="1">${esc(okLabel)}</button></div></div>`;
    host.hidden = false;
    host.onclick = (e) => {
      const b = e.target.closest('button[data-v]');
      if (!b && e.target !== host) return;
      host.hidden = true;
      resolve(b ? b.dataset.v === '1' : false);
    };
  });
}

// Ask for a short text (e.g. a name). Resolves to the text, or null when cancelled.
export function promptModal(host, text, value, okLabel, cancelLabel) {
  return new Promise((resolve) => {
    host.innerHTML = `<div class="modal-box" role="dialog" aria-modal="true"><p>${esc(text)}</p>
      <input class="prompt-input" type="text" maxlength="60" value="${esc(value)}">
      <div class="modal-btns"><button class="btn sec" data-v="0">${esc(cancelLabel)}</button><button class="btn primary" data-v="1">${esc(okLabel)}</button></div></div>`;
    host.hidden = false;
    const inp = host.querySelector('input');
    inp.focus(); inp.select();
    const done = (ok) => { const v = inp.value.trim(); host.hidden = true; host.onclick = null; resolve(ok && v ? v : null); };
    inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') done(true); if (e.key === 'Escape') { e.stopPropagation(); done(false); } });
    host.onclick = (e) => {
      const b = e.target.closest('button[data-v]');
      if (!b && e.target !== host) return;
      done(b ? b.dataset.v === '1' : false);
    };
  });
}
