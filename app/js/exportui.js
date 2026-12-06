// "Production files" dialog: picks the material, shows how the pieces are arranged on the
// block, and downloads the cutting file (.plt) and the CorelDRAW drawing (.svg).

import { t, num } from './i18n.js';
import { pieceOutline, nest, toPlt, toSvg, nestPreviewSvg, toDxf } from './cutfile.js';

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

function download(name, text, type) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement('a');
  a.href = url; a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const ICON_DL = '<svg viewBox="0 0 24 24"><path d="M12 4v11M7 10l5 5 5-5M5 20h14"/></svg>';

export function openExport(host, { prof, cfg, onClose }) {
  const { ring, parts } = pieceOutline(prof);
  const mats = cfg.materials;
  let matId = mats[0].id;
  const results = new Map();
  const H = Math.round(prof.H), D = Math.round(prof.D);
  const baseName = `karnize-${H}x${D}`;

  const close = () => { host.hidden = true; host.classList.remove('export'); host.innerHTML = ''; onClose?.(); };

  const render = () => {
    const mat = mats.find((m) => m.id === matId);
    let res = results.get(matId);
    const busy = !res && ring;
    host.innerHTML = `<div class="modal-box export-box" role="dialog" aria-modal="true" aria-label="${esc(t('export.title'))}">
      <div class="exp-head"><h3>${t('export.title')}</h3><button class="icon exp-x" data-close aria-label="${esc(t('gallery.close'))}"><svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg></button></div>
      <p class="exp-lead">${t('export.lead')}</p>
      <div class="exp-row"><span class="exp-label">${t('export.material')}</span>
        <div class="seg exp-mats">${mats.map((m) => `<button data-mat="${m.id}" class="${m.id === matId ? 'on' : ''}">${esc(m.name)} <small>${m.width} × ${m.height} × ${m.length}</small></button>`).join('')}</div></div>
      <div class="exp-preview">${!ring ? '' : busy ? `<div class="exp-busy">${t('export.busy')}</div>` : nestPreviewSvg(res)}</div>
      <div class="exp-stats">${!ring ? `<span class="exp-err">${t('export.noProfile')}</span>`
        : busy ? '' : res.ok
          ? t('export.count', { n: res.count, m: Math.round(res.count * mat.length / 100) / 10 })
            + (res.passes === 2 ? `<br><small>${t(res.ownFile ? 'export.twoFiles' : 'export.twoPasses', { a: res.pieces.length, b: res.row2.length })}</small>` : '')
            + (res.entryOnBack ? '' : `<br><small class="exp-err">${t('export.entryFront')}</small>`)
          : `<span class="exp-err">${res.reason === 'height' ? t('export.tooHigh', { h: Math.round(res.minHeight), max: Math.round(res.hMax) }) : t('export.tooWide')}</span>`}</div>
      ${parts > 1 ? `<p class="exp-warn">${t('export.parts')}</p>` : ''}
      <div class="exp-btns">
        <button class="btn primary" data-dl="plt" ${res && res.ok ? '' : 'disabled'}>${ICON_DL}${t('export.plt')}</button>
        <button class="btn" data-dl="svg" ${res ? '' : 'disabled'}>${ICON_DL}${t('export.svg')}</button>
        <button class="btn" data-dl="dxf" ${ring ? '' : 'disabled'}>${ICON_DL}${t('export.dxf')}</button>
      </div>
      <p class="exp-note">${t('export.note')}</p>
    </div>`;
    if (busy) {
      // let the "arranging…" message show before the search runs
      setTimeout(() => {
        results.set(matId, nest(ring, mat, cfg));
        if (!host.hidden) render();
      }, 30);
    }
  };

  host.onclick = (e) => {
    if (e.target === host || e.target.closest('[data-close]')) { close(); return; }
    const mb = e.target.closest('[data-mat]');
    if (mb) { matId = mb.dataset.mat; render(); return; }
    const dl = e.target.closest('[data-dl]');
    if (!dl || dl.disabled) return;
    const mat = mats.find((m) => m.id === matId);
    const res = results.get(matId);
    const file = `${baseName}-${mat.name.toLowerCase()}`;
    if (dl.dataset.dl === 'dxf') { download(`${baseName}.dxf`, toDxf(ring), 'application/dxf'); return; }
    if (dl.dataset.dl === 'plt') {
      if (res.ownFile) {
        // two passes with different pieces: one file each (turn the block over in between)
        download(`${file}-1.plt`, toPlt(res, cfg, 1), 'application/octet-stream');
        setTimeout(() => download(`${file}-2.plt`, toPlt(res, cfg, 2), 'application/octet-stream'), 400);
      } else download(`${file}.plt`, toPlt(res, cfg), 'application/octet-stream');
    } else {
      const date = new Date().toLocaleDateString('lv-LV');
      const svg = toSvg(prof, ring, res, {
        title: t('export.svgTitle', { h: num(prof.H), d: num(prof.D) }),
        sub: t('export.svgSub', { date }),
        materialLine: t('export.svgMaterial', { name: mat.name, w: mat.width, h: mat.height, l: mat.length }) + (res.ok ? ' · ' + t('export.count', { n: res.count, m: Math.round(res.count * mat.length / 100) / 10 }) : ''),
        note: res.ok ? '' : t('export.svgNoFit'),
      });
      download(`${file}.svg`, svg, 'image/svg+xml');
    }
  };
  host.classList.add('export');
  host.hidden = false;
  render();
}
