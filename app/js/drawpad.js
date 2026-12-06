// Full-screen drawing pad for "draw it yourself": the person draws the profile (in one or more
// strokes, freehand or straight lines), presses "Done", sees the generated profile on top of
// the drawing, and either uses it or goes back to keep drawing.

import { t } from './i18n.js';
import { normalizeStroke, sketchToBlocks, designFromSketch, sketchToFace, designFromFace, sketchToClean, repeatsText, faceToBlocks } from './sketch.js';
import { computeProfile } from './profile.js';
import { blockTotals } from './blocks.js';
import { sketchToTidy } from './sketchnorm.js';

const SNAP_PX = 16;          // endpoints closer than this (screen px) join up
const ANGLE_SNAP = 7;        // degrees: straight lines snap to 0 / 45 / 90

const ICON = {
  close: '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg>',
  free: '<svg viewBox="0 0 24 24"><path d="M4 19c3-1 4-6 8-8s5-5 8-7"/></svg>',
  line: '<svg viewBox="0 0 24 24"><path d="M5 19L19 5"/><circle cx="5" cy="19" r="1.6"/><circle cx="19" cy="5" r="1.6"/></svg>',
  undo: '<svg viewBox="0 0 24 24"><path d="M9 14L4 9l5-5"/><path d="M4 9h10a6 6 0 0 1 0 12h-3"/></svg>',
  redo: '<svg viewBox="0 0 24 24"><path d="M15 14l5-5-5-5"/><path d="M20 9H10a6 6 0 0 0 0 12h3"/></svg>',
  clear: '<svg viewBox="0 0 24 24"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/></svg>',
  photo: '<svg viewBox="0 0 24 24"><rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="9" cy="10" r="1.8"/><path d="M21 16l-5-5-8 8"/></svg>',
  check: '<svg viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>',
  back: '<svg viewBox="0 0 24 24"><path d="M15 6l-6 6 6 6"/></svg>',
};

// ref: optional reference photo {url, w, h, matrix, H, D}. onUse(design) when accepted.
export function openDrawPad({ ref = null, onUse, onClose }) {
  const ov = document.createElement('div');
  ov.className = 'drawpad';
  ov.innerHTML = `
    <header class="dp-top">
      <button class="dp-icon" data-a="close" title="${t('pad.close')}" aria-label="${t('pad.close')}">${ICON.close}</button>
      <h2>${t('pad.title')}</h2>
      <button class="btn dp-done" data-a="done">${ICON.check}<span>${t('pad.done')}</span></button>
    </header>
    <div class="dp-stage"><svg class="dp-svg"></svg><div class="dp-hint"></div></div>
    <footer class="dp-tools">
      <div class="dp-seg" role="group">
        <button data-tool="free" class="on" title="${t('pad.free')}">${ICON.free}<span>${t('pad.free')}</span></button>
        <button data-tool="line" title="${t('pad.line')}">${ICON.line}<span>${t('pad.line')}</span></button>
      </div>
      <div class="dp-acts">
        <button class="dp-icon" data-a="undo" title="${t('pad.undo')}" aria-label="${t('pad.undo')}">${ICON.undo}</button>
        <button class="dp-icon" data-a="redo" title="${t('pad.redo')}" aria-label="${t('pad.redo')}">${ICON.redo}</button>
        <button class="dp-icon" data-a="clear" title="${t('pad.clear')}" aria-label="${t('pad.clear')}">${ICON.clear}</button>
        ${ref ? `<button class="dp-icon on" data-a="photo" title="${t('pad.photo')}" aria-label="${t('pad.photo')}">${ICON.photo}</button>` : ''}
      </div>
    </footer>
    <footer class="dp-preview" hidden>
      <div class="dp-info"><b>${t('pad.previewTitle')}</b><span class="dp-stats"></span></div>
      <div class="seg2 dp-mode" role="group" aria-label="${t('pad.modeLabel')}"><button data-pm="tidyb" class="on" title="${t('pad.modeTidyBlocksTip')}">${t('pad.modeTidyBlocks')}<span class="rec-tag">${t('pad.recPhone')}</span></button><button data-pm="tidy" title="${t('pad.modeTidyTip')}">${t('pad.modeTidy')}</button><button data-pm="precise" title="${t('pad.modePreciseTip')}">${t('pad.modePrecise')}</button><button data-pm="simple" hidden title="${t('pad.modeSimpleTip')}">${t('pad.modeSimple')}</button><button data-pm="detail" hidden title="${t('pad.modeDetailTip')}">${t('pad.modeDetail')}</button><button data-pm="clean" hidden title="${t('pad.modeCleanTip')}">${t('pad.modeClean')}</button><button data-pm="guess" hidden title="${t('pad.modeGuessTip')}">${t('pad.modeGuess')}</button><button data-pm="gblock" hidden title="${t('pad.modeGuessBlocksTip')}">${t('pad.modeGuessBlocks')}</button></div>
      <div class="dp-pbtns">
        <button class="btn ghost" data-a="back">${ICON.back}<span>${t('pad.back')}</span></button>
        <button class="btn primary" data-a="use">${t('pad.use')}</button>
      </div>
    </footer>`;
  document.body.appendChild(ov);

  const svg = ov.querySelector('.dp-svg');
  const stage = ov.querySelector('.dp-stage');
  const hint = ov.querySelector('.dp-hint');
  let strokes = [];            // [[{x,y} mm, ...], ...]
  let past = [], future = [];  // undo / redo snapshots of `strokes`
  let tool = 'free';
  let live = null;             // stroke being drawn
  let pointerId = null;
  let showPhoto = true;
  let preview = null;          // {design, prof} while showing the result
  // which interpretation is shown. Only 'tidyb', 'tidy' and 'precise' have buttons now; the others are
  // hidden (to be removed later, see PROJEKTS.md)
  let pmode = 'tidyb';
  let results = null;          // both interpretations of the current drawing
  let view = { x: -14, y: -14, s: 3 }; // s = screen px per mm

  const setHint = (key) => { hint.textContent = key ? t(key) : ''; hint.hidden = !key; };

  // ---- layout ----
  const fit = () => {
    const w = stage.clientWidth, h = stage.clientHeight;
    if (!w || !h) return;
    const extent = ref ? Math.max(ref.H || 100, ref.D || 100) * 1.45 : 150; // mm visible along the shorter side
    const margin = 46; // px for the wall / ceiling bands
    view.s = Math.min((w - margin * 1.4) / extent, (h - margin * 1.4) / extent);
    view.x = -margin / view.s;
    view.y = -margin / view.s;
    render();
  };
  const toMm = (e) => {
    const r = svg.getBoundingClientRect();
    return { x: view.x + (e.clientX - r.left) / view.s, y: view.y + (e.clientY - r.top) / view.s };
  };

  // ---- drawing ----
  const snapEnd = (p, exclude) => {
    const tol = SNAP_PX / view.s;
    let best = null, bd = tol;
    for (const st of strokes) {
      if (st === exclude) continue;
      for (const q of [st[0], st[st.length - 1]]) {
        const d = Math.hypot(q.x - p.x, q.y - p.y);
        if (d < bd) { bd = d; best = { ...q }; }
      }
    }
    if (best) return best;
    const out = { ...p };
    if (Math.abs(out.x) < tol) out.x = 0;
    if (Math.abs(out.y) < tol) out.y = 0;
    return out;
  };
  const snapAngle = (a, b) => {
    const dx = b.x - a.x, dy = b.y - a.y, L = Math.hypot(dx, dy);
    if (L < 1e-6) return b;
    const ang = Math.atan2(dy, dx) * 180 / Math.PI;
    const k = Math.round(ang / 45) * 45;
    if (Math.abs(ang - k) > ANGLE_SNAP) return b;
    const r = k * Math.PI / 180;
    return { x: a.x + Math.cos(r) * L, y: a.y + Math.sin(r) * L };
  };

  const commit = (next) => { past.push(strokes); future = []; strokes = next; updateButtons(); render(); };

  svg.addEventListener('pointerdown', (e) => {
    if (preview) return;
    e.preventDefault();
    if (pointerId !== null) { live = null; pointerId = null; render(); return; } // second finger: cancel
    pointerId = e.pointerId;
    svg.setPointerCapture(e.pointerId);
    const p = snapEnd(toMm(e));
    live = tool === 'line' ? [p, p] : [p];
    setHint(null);
    render();
  });
  svg.addEventListener('pointermove', (e) => {
    if (e.pointerId !== pointerId || !live) return;
    const p = toMm(e);
    if (tool === 'line') {
      let q = snapAngle(live[0], p);
      const s = snapEnd(q);
      if (s.x !== q.x || s.y !== q.y) q = s;
      live[1] = q;
    } else {
      const last = live[live.length - 1];
      if (Math.hypot(p.x - last.x, p.y - last.y) * view.s < 2) return;
      live.push(p);
    }
    requestRender();
  });
  const endStroke = (e) => {
    if (e.pointerId !== pointerId) return;
    pointerId = null;
    const st = live;
    live = null;
    if (!st) return;
    if (tool === 'free' && st.length > 1) st[st.length - 1] = snapEnd(st[st.length - 1]);
    let len = 0;
    for (let i = 1; i < st.length; i++) len += Math.hypot(st[i].x - st[i - 1].x, st[i].y - st[i - 1].y);
    if (len * view.s < 6) { render(); return; }
    commit([...strokes, st]);
  };
  svg.addEventListener('pointerup', endStroke);
  svg.addEventListener('pointercancel', (e) => { if (e.pointerId === pointerId) { pointerId = null; live = null; render(); } });

  let raf = 0;
  const requestRender = () => { if (!raf) raf = requestAnimationFrame(() => { raf = 0; render(); }); };

  // Join the strokes into one line, each one continuing from the nearest end of the previous.
  const chain = () => {
    if (!strokes.length) return null;
    let out = strokes[0].slice();
    for (let i = 1; i < strokes.length; i++) {
      let st = strokes[i];
      const end = out[out.length - 1], start = out[0];
      const d = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
      const options = [
        [d(end, st[0]), () => out.concat(st)],
        [d(end, st[st.length - 1]), () => out.concat(st.slice().reverse())],
        [d(start, st[st.length - 1]), () => st.concat(out)],
        [d(start, st[0]), () => st.slice().reverse().concat(out)],
      ];
      options.sort((a, b) => a[0] - b[0]);
      out = options[0][1]();
    }
    return out;
  };

  // ---- render ----
  const render = () => {
    const w = stage.clientWidth, h = stage.clientHeight;
    const vw = w / view.s, vh = h / view.s;
    const f = (n) => +n.toFixed(3);
    const px = 1 / view.s;
    svg.setAttribute('viewBox', `${f(view.x)} ${f(view.y)} ${f(vw)} ${f(vh)}`);
    const P = [];
    P.push(`<defs>
      <pattern id="dpg10" width="10" height="10" patternUnits="userSpaceOnUse"><path d="M10 0H0V10" fill="none" stroke="#e6ddcf" stroke-width="${f(px)}"/></pattern>
      <pattern id="dpg50" width="50" height="50" patternUnits="userSpaceOnUse"><path d="M50 0H0V50" fill="none" stroke="#d3c5b1" stroke-width="${f(px * 1.2)}"/></pattern>
      <pattern id="dphatch" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="6" height="6" fill="#ece5da"/><path d="M0 0V6" stroke="#c4b8a8" stroke-width="${f(px * 1.2)}"/></pattern>
    </defs>`);
    P.push(`<rect x="0" y="0" width="${f(vw + 10)}" height="${f(vh + 10)}" fill="url(#dpg10)"/>`);
    P.push(`<rect x="0" y="0" width="${f(vw + 10)}" height="${f(vh + 10)}" fill="url(#dpg50)"/>`);
    if (ref && showPhoto) P.push(`<image href="${ref.url}" width="${ref.w}" height="${ref.h}" transform="matrix(${ref.matrix.map(f).join(' ')})" opacity="0.55" preserveAspectRatio="none"/>`);
    // wall and ceiling
    P.push(`<rect x="${f(view.x)}" y="${f(view.y)}" width="${f(-view.x)}" height="${f(vh + 10)}" fill="url(#dphatch)"/>`);
    P.push(`<rect x="${f(view.x)}" y="${f(view.y)}" width="${f(vw + 10)}" height="${f(-view.y)}" fill="url(#dphatch)"/>`);
    P.push(`<path d="M0 ${f(view.y + vh)}V0H${f(view.x + vw)}" fill="none" stroke="#6b6157" stroke-width="${f(px * 1.6)}"/>`);
    // rulers: every 50 mm
    const fs = 11 * px;
    for (let x = 50; x < view.x + vw; x += 50) P.push(`<text x="${x}" y="${f(-4 * px)}" font-size="${f(fs)}" text-anchor="middle" class="dp-ruler">${x}</text>`);
    for (let y = 50; y < view.y + vh; y += 50) P.push(`<text x="${f(-5 * px)}" y="${y}" font-size="${f(fs)}" text-anchor="end" dominant-baseline="central" class="dp-ruler">${y}</text>`);
    P.push(`<text x="${f(view.x / 2)}" y="${f(Math.min(view.y + vh - 40 * px, 130))}" font-size="${f(fs)}" class="dp-band" transform="rotate(-90 ${f(view.x / 2)} ${f(Math.min(view.y + vh - 40 * px, 130))})" text-anchor="middle" dominant-baseline="central">${t('view.wall')}</text>`);
    P.push(`<text x="${f(Math.min(view.x + vw - 50 * px, 130))}" y="${f(view.y / 2)}" font-size="${f(fs)}" class="dp-band" text-anchor="middle" dominant-baseline="central">${t('view.ceiling')}</text>`);

    // generated profile (preview step)
    if (preview) {
      const ring = preview.prof.material.map((r) => 'M' + r.map((p) => `${f(p.x)} ${f(p.y)}`).join('L') + 'Z').join('');
      P.push(`<path d="${ring}" fill="#f3ede3" fill-opacity="0.92" fill-rule="evenodd" stroke="#2a2520" stroke-width="${f(px * 2.2)}" stroke-linejoin="round"/>`);
    }
    // empty pad: a faint example line from the wall to the ceiling instead of a pop-up
    if (!strokes.length && !live && !preview && !ref) {
      const g = '#c4b8a9';
      P.push(`<path d="M0 90C28 90 22 30 50 30S62 0 90 0" fill="none" stroke="${g}" stroke-width="${f(px * 2.4)}" stroke-dasharray="${f(px * 8)} ${f(px * 6)}" stroke-linecap="round"/>`);
      // starts at the ceiling (dot), the arrow points at the wall
      P.push(`<circle cx="90" cy="0" r="${f(px * 6)}" fill="${g}"/>`);
      P.push(`<path d="M${f(px * 10)} ${f(90 - px * 6)}L0 90L${f(px * 10)} ${f(90 + px * 6)}" fill="none" stroke="${g}" stroke-width="${f(px * 2.4)}" stroke-linecap="round" stroke-linejoin="round"/>`);
    }
    // strokes
    const sw = f(px * 3.2);
    const op = preview ? ' opacity="0.45"' : '';
    for (const st of strokes) {
      if (st.length < 2) continue;
      P.push(`<path d="M${st.map((p) => `${f(p.x)} ${f(p.y)}`).join('L')}" fill="none" stroke="#b5773a" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round"${op}/>`);
    }
    if (!preview) {
      for (const st of strokes) for (const q of [st[0], st[st.length - 1]]) P.push(`<circle cx="${f(q.x)}" cy="${f(q.y)}" r="${f(px * 4.5)}" fill="#fff" stroke="#b5773a" stroke-width="${f(px * 1.8)}"/>`);
      if (live && live.length > 1) P.push(`<path d="M${live.map((p) => `${f(p.x)} ${f(p.y)}`).join('L')}" fill="none" stroke="#8a5523" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round"/>`);
    }
    svg.innerHTML = P.join('');
  };

  const updateButtons = () => {
    ov.querySelector('[data-a="undo"]').disabled = !past.length;
    ov.querySelector('[data-a="redo"]').disabled = !future.length;
    ov.querySelector('[data-a="clear"]').disabled = !strokes.length;
    ov.querySelector('[data-a="done"]').disabled = !strokes.length;
  };

  // ---- steps ----
  const showPreview = () => {
    const raw = chain();
    const pts = raw && normalizeStroke(raw);
    const H = pts ? pts[0].y : 0, D = pts ? pts[pts.length - 1].x : 0;
    const blocks = pts && H >= 8 && D >= 8 && sketchToBlocks(pts);
    if (!blocks || !blocks.length) { setHint(strokes.length ? 'pad.fail' : 'pad.empty'); hint.classList.add('warn'); return; }
    const simple = designFromSketch(blocks);
    const tot = blockTotals(blocks);
    const face = sketchToFace(pts);
    const detail = face ? designFromFace(face) : null;
    const raw2 = normalizeStroke(raw, true); // the line exactly as drawn, steps back included
    const faceP = raw2 && sketchToFace(raw2, undefined, { precise: true });
    const precise = faceP ? designFromFace(faceP) : null;
    const faceC = raw2 && sketchToClean(raw2);
    const clean = faceC ? designFromFace(faceC) : null;
    const reps = [];
    const faceG = raw2 && sketchToClean(raw2, undefined, { repeats: reps });
    const guess = faceG ? designFromFace(faceG) : null;
    const gBlocks = faceG && faceToBlocks(faceG);
    const gblock = gBlocks ? designFromSketch(gBlocks) : null;
    const gTot = gBlocks && blockTotals(gBlocks);
    const gblockInfo = gBlocks && t(reps.length ? 'pad.previewGuessBlocks' : 'pad.previewGuessBlocksNone', { n: gBlocks.length, h: Math.round(gTot.h), d: Math.round(gTot.w), k: repeatsText(reps) });
    const guessInfo = faceG && t(reps.length ? 'pad.previewGuess' : 'pad.previewGuessNone', { n: faceG.segs.length + 1, h: Math.round(faceG.start.y), d: Math.round(faceG.segs[faceG.segs.length - 1].to.x), k: repeatsText(reps) });
    const faceT = raw2 && sketchToTidy(raw2);
    const tidy = faceT ? designFromFace(faceT) : null;
    const tBlocks = faceT && faceToBlocks(faceT);
    const tidyb = tBlocks ? designFromSketch(tBlocks) : null;
    const tTot = tBlocks && blockTotals(tBlocks);
    results = {
      tidy: tidy ? { design: tidy, prof: computeProfile(tidy), info: t('pad.previewTidy', { n: faceT.segs.length + 1, h: Math.round(faceT.start.y), d: Math.round(faceT.segs[faceT.segs.length - 1].to.x) }) } : null,
      tidyb: tidyb ? { design: tidyb, prof: computeProfile(tidyb), info: t('pad.previewTidyBlocks', { n: tBlocks.length, h: Math.round(tTot.h), d: Math.round(tTot.w) }) } : null,
      simple: { design: simple, prof: computeProfile(simple), info: t('pad.previewInfo', { n: blocks.length, h: Math.round(tot.h), d: Math.round(tot.w) }) },
      detail: detail ? { design: detail, prof: computeProfile(detail), info: t('pad.previewDetail', { n: face.segs.length + 1, h: Math.round(H), d: Math.round(D) }) } : null,
      precise: precise ? { design: precise, prof: computeProfile(precise), info: t('pad.previewPrecise', { n: faceP.segs.length + 1, h: Math.round(precise.face.start.y), d: Math.round(faceP.segs[faceP.segs.length - 1].to.x) }) } : null,
      clean: clean ? { design: clean, prof: computeProfile(clean), info: t('pad.previewClean', { n: faceC.segs.length + 1, h: Math.round(faceC.start.y), d: Math.round(faceC.segs[faceC.segs.length - 1].to.x) }) } : null,
      guess: guess ? { design: guess, prof: computeProfile(guess), info: guessInfo, note: guessInfo && t(reps.length ? 'sketch.doneGuess' : 'sketch.doneGuessNone', { k: repeatsText(reps) }) } : null,
      gblock: gblock ? { design: gblock, prof: computeProfile(gblock), info: gblockInfo, note: t(reps.length ? 'sketch.doneGuessBlocks' : 'sketch.doneGuessNone', { k: repeatsText(reps) }) } : null,
    };
    ov.querySelector('[data-pm="guess"]').disabled = !guess;
    ov.querySelector('[data-pm="tidy"]').disabled = !tidy;
    ov.querySelector('[data-pm="tidyb"]').disabled = !tidyb;
    ov.querySelector('[data-pm="gblock"]').disabled = !gblock;
    ov.querySelector('[data-pm="detail"]').disabled = !detail;
    ov.querySelector('[data-pm="precise"]').disabled = !precise;
    ov.querySelector('[data-pm="clean"]').disabled = !clean;
    showMode([pmode, 'tidyb', 'tidy', 'precise', 'simple'].find((m) => results[m]));
    ov.classList.add('previewing');
    ov.querySelector('.dp-tools').hidden = true;
    ov.querySelector('.dp-preview').hidden = false;
    ov.querySelector('[data-a="done"]').hidden = true;
    setHint(null);
    render();
  };
  function showMode(m) {
    pmode = m;
    preview = results[m];
    ov.querySelectorAll('[data-pm]').forEach((b) => b.classList.toggle('on', b.dataset.pm === m));
    ov.querySelector('.dp-stats').textContent = preview.info;
    ov.querySelector('.dp-stats').title = preview.info; // full text when it is cut short
    if (ov.classList.contains('previewing')) render();
  }
  const backToDrawing = () => {
    preview = null;
    ov.classList.remove('previewing');
    ov.querySelector('.dp-tools').hidden = false;
    ov.querySelector('.dp-preview').hidden = true;
    ov.querySelector('[data-a="done"]').hidden = false;
    render();
  };

  const close = () => { ro.disconnect(); document.removeEventListener('keydown', onKey, true); ov.remove(); };
  const undo = () => { if (!past.length) return; future.push(strokes); strokes = past.pop(); updateButtons(); render(); };
  const redo = () => { if (!future.length) return; past.push(strokes); strokes = future.pop(); updateButtons(); render(); };

  ov.addEventListener('click', (e) => {
    const pm = e.target.closest('[data-pm]');
    if (pm && results && !pm.disabled) { showMode(pm.dataset.pm); return; }
    const tb = e.target.closest('[data-tool]');
    if (tb) {
      tool = tb.dataset.tool;
      ov.querySelectorAll('[data-tool]').forEach((b) => b.classList.toggle('on', b === tb));
      return;
    }
    const b = e.target.closest('[data-a]');
    if (!b || b.disabled) return;
    hint.classList.remove('warn');
    switch (b.dataset.a) {
      case 'close': close(); onClose && onClose(); break;
      case 'undo': undo(); break;
      case 'redo': redo(); break;
      case 'clear': commit([]); break;
      case 'photo': showPhoto = !showPhoto; b.classList.toggle('on', showPhoto); render(); break;
      case 'done': showPreview(); break;
      case 'back': backToDrawing(); break;
      case 'use': { const d = preview.design, note = preview.note; const simple = results.simple.design; close(); onUse(d, { simple, note }); break; }
    }
  });
  // keyboard: handled here so the designer underneath does not react
  const onKey = (e) => {
    const k = e.key.toLowerCase();
    if ((e.ctrlKey || e.metaKey) && k === 'z') { e.preventDefault(); if (!preview) (e.shiftKey ? redo() : undo()); }
    else if ((e.ctrlKey || e.metaKey) && k === 'y') { e.preventDefault(); if (!preview) redo(); }
    else if (k === 'escape') { if (preview) backToDrawing(); }
    else return;
    e.stopImmediatePropagation();
  };
  document.addEventListener('keydown', onKey, true);

  const ro = new ResizeObserver(fit);
  ro.observe(stage);
  setHint(null); // the empty pad shows a faint example line instead
  updateButtons();
  return close;
}
