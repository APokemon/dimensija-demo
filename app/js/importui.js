// Import dialog: pick which outline of the file is the profile, check that the wall and the
// ceiling were found the right way round (swap if not), then open it in the expert mode.

import { t, num } from './i18n.js';
import { detectFrame, toDesignCoords, buildDesign } from './importprof.js';

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const n2 = (v) => Math.round(v * 100) / 100;
const X = '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg>';

function ringThumb(ring) {
  const xs = ring.map((p) => p.x), ys = ring.map((p) => p.y);
  const x0 = Math.min(...xs), y0 = Math.min(...ys), w = Math.max(...xs) - x0 || 1, h = Math.max(...ys) - y0 || 1, pad = Math.max(w, h) * 0.08;
  return `<svg viewBox="${n2(x0 - pad)} ${n2(y0 - pad)} ${n2(w + 2 * pad)} ${n2(h + 2 * pad)}"><path d="M${ring.map((p) => `${n2(p.x)} ${n2(p.y)}`).join('L')}Z" fill="#f3ede3" stroke="#2a2520" stroke-width="${n2(Math.max(w, h) / 90)}"/></svg>`;
}

function facePath(face) {
  let d = `M${n2(face.start.x)} ${n2(face.start.y)}`;
  for (const s of face.segs) d += s.type === 'line' ? `L${n2(s.to.x)} ${n2(s.to.y)}` : `C${n2(s.c1.x)} ${n2(s.c1.y)} ${n2(s.c2.x)} ${n2(s.c2.y)} ${n2(s.to.x)} ${n2(s.to.y)}`;
  return d;
}

export function openImport(host, cands, fileName, { onUse }) {
  let pick = 0, swap = false, built = null;
  const close = () => { host.hidden = true; host.classList.remove('import'); host.innerHTML = ''; };

  const preview = () => {
    if (!built) return `<div class="imp-err">${t('imp.noFrame')}</div>`;
    const Q = built.original, { H, D } = built.info;
    const s = Math.max(H, D), pad = s * 0.16, sw = s / 160;
    const wallYs = Q.filter((p) => p.x === 0).map((p) => p.y), ceilXs = Q.filter((p) => p.y === 0).map((p) => p.x);
    const fs = s / 16;
    return `<svg viewBox="${n2(-pad)} ${n2(-pad)} ${n2(D + 2 * pad)} ${n2(H + 2 * pad)}" class="imp-svg">
      <path d="M0 ${n2(H + pad)}V0H${n2(D + pad)}" fill="none" stroke="#c4b8a8" stroke-width="${n2(sw * 1.2)}"/>
      <path d="M${Q.map((p) => `${n2(p.x)} ${n2(p.y)}`).join('L')}Z" fill="#f3ede3" stroke="#857a6e" stroke-width="${n2(sw)}"/>
      <path d="${facePath(built.design.face)}" fill="none" stroke="#2a2520" stroke-width="${n2(sw * 2.4)}" stroke-linecap="round"/>
      ${wallYs.length ? `<line x1="0" y1="${n2(Math.min(...wallYs))}" x2="0" y2="${n2(Math.max(...wallYs))}" stroke="#2f6fd1" stroke-width="${n2(sw * 5)}"/>` : ''}
      ${ceilXs.length ? `<line x1="${n2(Math.min(...ceilXs))}" y1="0" x2="${n2(Math.max(...ceilXs))}" y2="0" stroke="#2f9e44" stroke-width="${n2(sw * 5)}"/>` : ''}
      <text x="${n2(-pad * 0.45)}" y="${n2(H * 0.55)}" font-size="${n2(fs)}" fill="#2f6fd1" font-weight="700" text-anchor="middle" transform="rotate(-90 ${n2(-pad * 0.45)} ${n2(H * 0.55)})">${t('view.wall')}</text>
      <text x="${n2(D * 0.55)}" y="${n2(-pad * 0.35)}" font-size="${n2(fs)}" fill="#2f9e44" font-weight="700" text-anchor="middle">${t('view.ceiling')}</text>
    </svg>`;
  };

  const render = () => {
    const c = cands[pick];
    const fr = detectFrame(c.ring, swap);
    built = fr ? buildDesign(toDesignCoords(c.ring, fr)) : null;
    const info = built ? t('imp.info', { h: num(Math.round(built.info.H * 10) / 10), d: num(Math.round(built.info.D * 10) / 10), n: built.info.points })
      + ' · ' + t(built.info.hollow ? 'imp.hollow' : 'imp.solid') : '';
    host.innerHTML = `<div class="modal-box import-box" role="dialog" aria-modal="true" aria-labelledby="imp-title">
      <div class="exp-head"><h3 id="imp-title">${t('imp.title')}</h3><button class="icon exp-x" data-close aria-label="${esc(t('gallery.close'))}">${X}</button></div>
      <p class="exp-lead">${esc(fileName)} · ${t(cands.length > 1 ? 'imp.foundMany' : 'imp.foundOne', { n: cands.length })}</p>
      ${cands.length > 1 ? `<div class="imp-cands">${cands.map((cc, k) => `<button class="imp-cand ${k === pick ? 'on' : ''}" data-cand="${k}" title="${esc(t('imp.pick'))}">${ringThumb(cc.ring)}</button>`).join('')}</div>` : ''}
      <div class="imp-main">
        <div class="imp-prev">${preview()}</div>
        <div class="imp-side">
          <p class="imp-info">${info}</p>
          <p class="hint">${t('imp.check')}</p>
          <button class="btn" data-act="swap" ${built || cands.length ? '' : 'disabled'}>${t('imp.swap')}</button>
          <p class="hint">${t('imp.note')}</p>
        </div>
      </div>
      <div class="exp-btns imp-btns"><button class="btn ghost" data-close>${t('calib.cancel')}</button><button class="btn primary" data-act="use" ${built ? '' : 'disabled'}>${t('imp.use')}</button></div>
    </div>`;
  };

  host.onclick = (e) => {
    if (e.target === host || e.target.closest('[data-close]')) { close(); return; }
    const c = e.target.closest('[data-cand]');
    if (c) { pick = +c.dataset.cand; swap = false; render(); return; }
    const b = e.target.closest('[data-act]');
    if (!b || b.disabled) return;
    if (b.dataset.act === 'swap') { swap = !swap; render(); }
    if (b.dataset.act === 'use' && built) { close(); onUse(built); }
  };
  host.classList.add('import');
  host.hidden = false;
  render();
}
