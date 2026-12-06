// "Ornamenti" section of the shape panel: the ornament catalogue, the list of bands on
// this design, and the editor of the selected band (face, sizes, position, remove).

import { t, num } from './i18n.js';
import { round } from './geometry.js';
import { makeElement } from './blocks.js';
import { ORN_TYPES, ORN_ORDER, makeOrnament, ornPreviewSvg, straightFaces, bestFace, usedFaces } from './ornaments.js';
import { esc, ICONS, sliderRow } from './ui.js';

const sizeTxt = (h, d) => t('orn.size', { h: num(round(h)), d: num(round(d)) });

function catalogHtml() {
  return `<div class="orn-grid" id="ornCatalog">${ORN_ORDER.map((ty) => `<button class="orn-card" data-act="ornadd" data-type="${ty}">
    ${ornPreviewSvg(makeOrnament(ty), { w: 132, hgt: 40 })}
    <span><b>${t('orn.' + ty)}</b><small>${t('orn.' + ty + '.desc')}</small></span></button>`).join('')}</div>`;
}

function faceOptions(d, prof, o) {
  const faces = straightFaces(d, prof.abs);
  const cur = d.mode === 'free' ? String(o.seg) : o.el;
  const opts = faces.map((f) => {
    const name = d.mode === 'free' ? t('orn.faceLine', { a: f.seg + 1, b: f.seg + 2 }) : `${t('el.' + f.el.type)} (${f.elIdx + 1}.)`;
    return `<option value="${esc(f.key)}" ${f.key === cur ? 'selected' : ''}>${esc(name)} · ${num(round(f.L))} mm</option>`;
  });
  if (!faces.some((f) => f.key === cur)) opts.unshift(`<option value="" selected disabled>${t('orn.noFace')}</option>`);
  return opts.join('');
}

function itemHtml(d, prof, ui, o, i) {
  const pl = (prof.ornaments || [])[i] || { ok: false };
  const def = ORN_TYPES[o.type];
  if (!def) return '';
  const warn = !pl.ok ? `<span class="orn-warn" title="${esc(t('orn.noFace'))}">${ICONS.warn}</span>` : '';
  const size = pl.ok ? sizeTxt(pl.h, pl.d) : t('orn.noFace');
  if (ui.selOrn !== i) {
    return `<button class="orn-item" data-act="ornsel" data-i="${i}">${ornPreviewSvg(o, { w: 54, hgt: 26, cls: 'orn-pic sm' })}
      <span class="el-name">${t('orn.' + o.type)}</span>${warn}<span class="el-size">${size}</span></button>`;
  }
  const rows = def.params.map((p) => {
    let [min, max] = def.ranges[p];
    if (p === 'h' && pl.ok) max = Math.max(min, Math.floor(pl.room * 2) / 2);
    return sliderRow({ id: `o${i}${p}`, label: t('orn.param.' + p), path: `ornaments.${i}.${p}`, min, max, step: 0.5, nmin: min, nmax: max, value: o[p] });
  });
  if (pl.ok) {
    const free = Math.floor(((pl.face.L - pl.h) / 2 - 1) * 2) / 2;
    if (free >= 0.5) rows.push(sliderRow({ id: `o${i}shift`, label: t('orn.param.shift'), path: `ornaments.${i}.shift`, min: -free, max: free, step: 0.5, nmin: -free, nmax: free, value: Math.max(-free, Math.min(free, o.shift || 0)) }));
  }
  const notes = [];
  if (!pl.ok) notes.push(`<p class="orn-note bad">${ICONS.warn}<span>${t('orn.noFaceText')}</span></p>`);
  else if (pl.clipped) notes.push(`<p class="orn-note">${ICONS.warn}<span>${t('orn.clipped', { l: num(round(pl.face.L)), h: num(round(pl.h)) })}</span></p>`);
  return `<div class="orn-item sel" data-orn="${i}">
    <div class="el-head" data-act="ornsel" data-i="${i}">${ornPreviewSvg(o, { w: 54, hgt: 26, cls: 'orn-pic sm' })}<b>${t('orn.' + o.type)}</b><span class="el-pos">${size}</span></div>
    <div class="el-body">
      <div class="row"><label for="of-${i}">${t('orn.face')}</label><select class="orn-face" id="of-${i}" data-act="ornface" data-i="${i}">${faceOptions(d, prof, o)}</select></div>
      ${notes.join('')}${rows.join('')}
      <p class="hint">${t('orn.separate')}</p>
    </div>
    <div class="el-acts"><button class="btn sm sec danger wide" data-act="orndel" data-i="${i}">${ICONS.del}<span>${t('orn.remove')}</span></button></div></div>`;
}

export function ornamentsHtml(d, ui, prof, { closable = false } = {}) {
  const list = d.ornaments || [];
  let html = `<section class="orn-sec">
    <div class="orn-head"><span class="sp-label">${t('orn.title')}${list.length ? ` · ${list.length}` : ''}</span>
      ${closable && ui.ornPalOpen ? '' : `<button class="link-btn ${ui.ornPalOpen ? 'on' : ''}" data-act="ornpal" aria-expanded="${!!ui.ornPalOpen}">${ui.ornPalOpen ? ICONS.x : ICONS.plus}${t(ui.ornPalOpen ? 'orn.closeCatalog' : 'orn.addShort')}</button>`}
      ${closable ? `<button class="link-btn orn-hide" data-act="ornclose">${t('orn.hide')}</button>` : ''}</div>`;
  if (ui.ornPalOpen) html += `<p class="sp-hint">${t('orn.catalogHint')}</p>${catalogHtml()}`;
  else if (!list.length) html += `<p class="sp-hint">${t('orn.hint')}</p>`;
  html += `<div class="orn-list">${list.map((o, i) => itemHtml(d, prof, ui, o, i)).join('')}</div>`;
  return html + '</section>';
}

// Add a band from the catalogue on the best free straight face. In simple mode, when no face is
// big enough, the tallest upright strip without a band grows to fit it (or one is added just above
// the bottom element).
function addOrnament(store, type, ctx) {
  const d = store.design, prof = ctx.getProfile();
  const def = ORN_TYPES[type];
  const need = Math.max(def.ranges.h[0], def.defaults.h * 0.6);
  const f = bestFace(d, prof.abs, need);
  if (!f && d.mode === 'free') { ctx.toast(t('orn.noFaceFree'), 5200); return; }
  const o = makeOrnament(type);
  let grown = 0;
  store.ui.ornPalOpen = false;
  store.update((dd) => {
    if (!Array.isArray(dd.ornaments)) dd.ornaments = [];
    if (f) {
      if (dd.mode === 'free') o.seg = f.seg; else o.el = f.key;
      o.h = Math.min(def.defaults.h, Math.floor((f.L - 2) * 2) / 2);
    } else {
      grown = def.defaults.h + 6;
      const used = usedFaces(dd);
      let k = -1;
      dd.blocks.forEach((e, j) => { if (e.type === 'vflat' && !used.has(e.id) && (k < 0 || e.h > dd.blocks[k].h)) k = j; });
      if (k >= 0) dd.blocks[k].h = grown;
      else { k = Math.min(1, dd.blocks.length); dd.blocks.splice(k, 0, makeElement('vflat', { h: grown })); }
      o.el = dd.blocks[k].id;
    }
    dd.ornaments.push(o);
    store.ui.selOrn = dd.ornaments.length - 1;
  });
  ctx.onSelect();
  ctx.toast(grown ? t('orn.grown', { h: grown }) : t('orn.added', { name: t('orn.' + type) }), grown ? 5200 : 3200);
}

export function bindOrnaments(host, store, ctx, rerender) {
  host.addEventListener('click', (e) => {
    const b = e.target.closest('[data-act]');
    if (!b || b.disabled || b.tagName === 'SELECT') return;
    const act = b.dataset.act, ui = store.ui;
    if (act === 'ornpal') {
      ui.ornPalOpen = !ui.ornPalOpen;
      rerender();
      if (ui.ornPalOpen) requestAnimationFrame(() => host.querySelector('#ornCatalog')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }));
    } else if (act === 'ornadd') {
      addOrnament(store, b.dataset.type, ctx);
      requestAnimationFrame(() => host.querySelector('.orn-item.sel')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }));
    } else if (act === 'ornsel') {
      const i = +b.dataset.i;
      ui.selOrn = ui.selOrn === i ? -1 : i;
      ui.ornPalOpen = false;
      rerender(); ctx.onSelect();
    } else if (act === 'orndel') {
      const i = +b.dataset.i;
      ui.selOrn = -1;
      store.update((d) => { d.ornaments.splice(i, 1); });
      ctx.onSelect();
    }
  });
  host.addEventListener('change', (e) => {
    const s = e.target;
    if (s.dataset.act !== 'ornface' || !s.value) return;
    const i = +s.dataset.i;
    store.update((d) => {
      const o = d.ornaments[i];
      if (!o) return;
      if (d.mode === 'free') o.seg = +s.value; else o.el = s.value;
      o.shift = 0;
    });
  });
}
