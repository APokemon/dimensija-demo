// "Start from a sketch": picking a photo and marking the wall, ceiling and profile ends on it.

import { t } from './i18n.js';
import { sketchToTidy } from './sketchnorm.js';
import { traceImage, sketchToBlocks, designFromSketch, photoFrame, sketchToFace, designFromFace, sketchToClean, repeatsText, faceToBlocks } from './sketch.js';

const MAX_SIDE = 1400;

export function pickImageFile() {
  return new Promise((resolve) => {
    const inp = document.createElement('input');
    inp.type = 'file';
    inp.accept = 'image/*';
    inp.style.display = 'none';
    document.body.appendChild(inp);
    inp.addEventListener('change', () => { resolve(inp.files[0] || null); inp.remove(); }, { once: true });
    inp.click();
  });
}

// Decode, downscale and keep both a data URL (for showing) and the pixels (for tracing).
export async function loadImage(file) {
  const url = URL.createObjectURL(file);
  try {
    const im = new Image();
    im.src = url;
    await im.decode();
    const k = Math.min(1, MAX_SIDE / Math.max(im.naturalWidth, im.naturalHeight));
    const cv = document.createElement('canvas');
    cv.width = Math.round(im.naturalWidth * k);
    cv.height = Math.round(im.naturalHeight * k);
    const cx = cv.getContext('2d', { willReadFrequently: true });
    cx.drawImage(im, 0, 0, cv.width, cv.height);
    return { w: cv.width, h: cv.height, pixels: cx.getImageData(0, 0, cv.width, cv.height), url: cv.toDataURL('image/jpeg', 0.85) };
  } finally {
    URL.revokeObjectURL(url);
  }
}

const MARKS = [
  { key: 'C', label: 'calib.corner', hint: 'calib.cornerHint', n: 1 },
  { key: 'W', label: 'calib.wall', hint: 'calib.wallHint', n: 2 },
  { key: 'E', label: 'calib.ceil', hint: 'calib.ceilHint', n: 3 },
];

// Shows the photo with three draggable markers. Calls onDone(design, ref) when the profile was
// recognised, onDrawOver(ref) when the person prefers to trace it by hand, onCancel otherwise.
export function openCalibration(img, { onDone, onDrawOver, onCancel }) {
  const ov = document.createElement('div');
  ov.className = 'overlay calib';
  ov.innerHTML = `<div class="calib-box" role="dialog" aria-modal="true" aria-labelledby="calib-title">
    <div class="calib-head"><h2 id="calib-title">${t('calib.title')}</h2><p>${t('calib.lead')}</p></div>
    <div class="calib-legend">${MARKS.map((m) => `<span class="calib-chip m${m.key}"><i>${m.n}</i><b>${t(m.label)}</b><small>${t(m.hint)}</small></span>`).join('')}</div>
    <div class="calib-stage-wrap"><div class="calib-stage"><img alt=""><svg></svg></div></div>
    <div class="calib-foot">
      <label>${t('calib.height')}<span class="numbox"><input type="number" id="calH" min="10" max="500" step="1" inputmode="decimal"><span class="unit">mm</span></span></label>
      <label>${t('calib.depth')}<span class="numbox"><input type="number" id="calD" min="10" max="500" step="1" inputmode="decimal"><span class="unit">mm</span></span></label>
      <div class="calib-mode"><span>${t('pad.modeLabel')}</span><div class="seg2" role="group"><button data-pm="tidyb" class="on" title="${t('pad.modeTidyBlocksTip')}">${t('pad.modeTidyBlocks')}<span class="rec-tag">${t('pad.recPhone')}</span></button><button data-pm="tidy" title="${t('pad.modeTidyTip')}">${t('pad.modeTidy')}</button><button data-pm="precise" title="${t('pad.modePreciseTip')}">${t('pad.modePrecise')}</button><button data-pm="simple" hidden title="${t('pad.modeSimpleTip')}">${t('pad.modeSimple')}</button><button data-pm="detail" hidden title="${t('pad.modeDetailTip')}">${t('pad.modeDetail')}</button><button data-pm="clean" hidden title="${t('pad.modeCleanTip')}">${t('pad.modeClean')}</button><button data-pm="guess" hidden title="${t('pad.modeGuessTip')}">${t('pad.modeGuess')}</button><button data-pm="gblock" hidden title="${t('pad.modeGuessBlocksTip')}">${t('pad.modeGuessBlocks')}</button></div></div>
      <p class="calib-err" hidden></p>
      <div class="calib-btns">
        <button class="btn ghost" data-a="cancel">${t('calib.cancel')}</button>
        <button class="btn ghost" data-a="draw">${t('calib.drawOver')}</button>
        <button class="btn primary" data-a="go">${t('calib.go')}</button>
      </div>
    </div></div>`;
  document.body.appendChild(ov);

  const stage = ov.querySelector('.calib-stage');
  const wrap = ov.querySelector('.calib-stage-wrap');
  const svg = ov.querySelector('svg');
  const imgEl = ov.querySelector('img');
  const inH = ov.querySelector('#calH'), inD = ov.querySelector('#calD');
  const err = ov.querySelector('.calib-err');
  imgEl.src = img.url;
  svg.setAttribute('viewBox', `0 0 ${img.w} ${img.h}`);

  const pts = {
    C: { x: img.w * 0.3, y: img.h * 0.3 },
    W: { x: img.w * 0.3, y: img.h * 0.72 },
    E: { x: img.w * 0.68, y: img.h * 0.3 },
  };
  let scale = 1;
  let dTouched = false;
  const len = (a, b) => Math.hypot(b.x - a.x, b.y - a.y);
  inH.value = 100;
  const autoD = () => { if (!dTouched) inD.value = Math.max(10, Math.round(+inH.value * len(pts.C, pts.E) / Math.max(1, len(pts.C, pts.W)))); };
  autoD();
  inH.addEventListener('input', autoD);
  inD.addEventListener('input', () => { dTouched = true; });

  const layout = () => {
    const aw = wrap.clientWidth, ah = wrap.clientHeight;
    scale = Math.min(aw / img.w, ah / img.h);
    stage.style.width = `${img.w * scale}px`;
    stage.style.height = `${img.h * scale}px`;
    draw();
  };

  const draw = () => {
    const u = 1 / scale; // image pixels per screen pixel
    const { C, W, E } = pts;
    const F = { x: W.x + E.x - C.x, y: W.y + E.y - C.y };
    const r = 13 * u;
    const mark = (k, n) => `<g class="mk m${k}" data-k="${k}">
      <circle cx="${pts[k].x}" cy="${pts[k].y}" r="${r * 2.4}" class="mk-hit"/>
      <circle cx="${pts[k].x}" cy="${pts[k].y}" r="${r}" class="mk-dot" stroke-width="${2.5 * u}"/>
      <path d="M${pts[k].x - r * 0.45} ${pts[k].y}h${r * 0.9}M${pts[k].x} ${pts[k].y - r * 0.45}v${r * 0.9}" class="mk-x" stroke-width="${1.5 * u}"/>
      <text x="${pts[k].x + r * 1.15}" y="${pts[k].y - r * 1.15}" font-size="${14 * u}" class="mk-n">${n}</text></g>`;
    svg.innerHTML = `
      <path d="M${F.x} ${F.y}L${W.x} ${W.y}M${F.x} ${F.y}L${E.x} ${E.y}" class="frame" stroke-width="${1.5 * u}" stroke-dasharray="${6 * u} ${5 * u}"/>
      <path d="M${W.x + (W.x - C.x) * 0.15} ${W.y + (W.y - C.y) * 0.15}L${C.x} ${C.y}L${E.x + (E.x - C.x) * 0.15} ${E.y + (E.y - C.y) * 0.15}" class="axes" stroke-width="${3 * u}"/>
      ${MARKS.map((m) => mark(m.key, m.n)).join('')}`;
  };

  // dragging markers
  let drag = null;
  const toImg = (e) => {
    const r = svg.getBoundingClientRect();
    return { x: Math.max(0, Math.min(img.w, (e.clientX - r.left) / scale)), y: Math.max(0, Math.min(img.h, (e.clientY - r.top) / scale)) };
  };
  svg.addEventListener('pointerdown', (e) => {
    const p = toImg(e);
    let best = null, bd = 34 / scale;
    for (const k of Object.keys(pts)) { const d = len(p, pts[k]); if (d < bd) { bd = d; best = k; } }
    if (!best) return;
    e.preventDefault();
    svg.setPointerCapture(e.pointerId);
    drag = { k: best, dx: pts[best].x - p.x, dy: pts[best].y - p.y };
    svg.classList.add('dragging');
  });
  svg.addEventListener('pointermove', (e) => {
    if (!drag) return;
    const p = toImg(e);
    pts[drag.k] = { x: p.x + drag.dx, y: p.y + drag.dy };
    autoD();
    draw();
  });
  const end = () => { drag = null; svg.classList.remove('dragging'); };
  svg.addEventListener('pointerup', end);
  svg.addEventListener('pointercancel', end);

  const ro = new ResizeObserver(layout);
  ro.observe(wrap);
  imgEl.addEventListener('load', layout);

  const close = () => { ro.disconnect(); ov.remove(); };
  // only 'tidyb', 'tidy' and 'precise' have buttons now; the others are hidden (to be removed later)
  let mode = 'tidyb'; // 'simple' (elements), 'detail' (points and curves), 'precise' (every detail), 'clean' (precise, tidied), 'guess' (clean, repeats made equal) or 'gblock' (guess, as simple-mode elements); 'tidy' / 'tidyb': the tidy reading (sketchnorm.js) in expert or simple mode
  const sizes = () => ({ H: Math.max(10, Math.min(500, +inH.value || 100)), D: Math.max(10, Math.min(500, +inD.value || 100)) });
  const ref = () => {
    const { H, D } = sizes();
    return { url: img.url, w: img.w, h: img.h, H, D, matrix: photoFrame(pts.C, pts.W, pts.E, H, D).svgMatrix() };
  };

  ov.addEventListener('click', (e) => {
    const pm = e.target.closest('[data-pm]');
    if (pm) { mode = pm.dataset.pm; ov.querySelectorAll('[data-pm]').forEach((b) => b.classList.toggle('on', b === pm)); return; }
    const a = e.target.closest('[data-a]');
    if (!a) return;
    if (a.dataset.a === 'cancel') { close(); onCancel && onCancel(); return; }
    if (a.dataset.a === 'draw') { const r = ref(); close(); onDrawOver(r); return; }
    if (a.dataset.a === 'go') {
      const { H, D } = sizes();
      const line = traceImage(img.pixels, pts.C, pts.W, pts.E, H, D);
      const blocks = line && sketchToBlocks(line, { h: H, w: D });
      if (!blocks || !blocks.length) { err.textContent = t('calib.fail'); err.hidden = false; return; }
      const r = ref();
      const simple = designFromSketch(blocks);
      let face = mode === 'detail' ? sketchToFace(line, { h: H, w: D }) : null;
      let note = null, result = null;
      if (mode === 'tidy' || mode === 'tidyb') {
        const exact = traceImage(img.pixels, pts.C, pts.W, pts.E, H, D, true); // keeps steps back
        face = exact && sketchToTidy(exact);
        if (face && mode === 'tidyb') {
          const els = faceToBlocks(face);
          face = null;
          if (els) result = designFromSketch(els);
        }
      }
      if (mode === 'precise' || mode === 'clean' || mode === 'guess' || mode === 'gblock') {
        const exact = traceImage(img.pixels, pts.C, pts.W, pts.E, H, D, true); // keeps steps back
        const guessing = mode === 'guess' || mode === 'gblock';
        const reps = guessing ? [] : null;
        face = exact && (mode === 'precise' ? sketchToFace(exact, { h: H, w: D }, { precise: true }) : sketchToClean(exact, { h: H, w: D }, { repeats: reps }));
        if (face && mode === 'gblock') {
          const els = faceToBlocks(face);
          face = null;
          if (els) result = designFromSketch(els);
        }
        if ((face || result) && guessing) note = t(reps.length ? (mode === 'gblock' ? 'sketch.doneGuessBlocks' : 'sketch.doneGuess') : 'sketch.doneGuessNone', { k: repeatsText(reps) });
      }
      close();
      onDone(result || (face ? designFromFace(face) : simple), r, { simple, note });
    }
  });
  ov.addEventListener('keydown', (e) => { if (e.key === 'Escape') { close(); onCancel && onCancel(); } });
  return close;
}
