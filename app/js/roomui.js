// Step 2 "Telpa": the room calculator page. A plan of the room seen from above (0.5 m grid);
// walls are lettered A, B, C… clockwise. Type a wall's length in the list or on the plan,
// tap a wall to add a corner, drag corners. The result (metres, pieces, corners, blocks,
// price) can be carried into the request, or the step can be skipped.

import { t, num } from './i18n.js';
import { esc, ICONS } from './ui.js';
import * as R from './room.js';

const r2 = (v) => Math.round(v * 100) / 100;
const fmtM = (v) => (Math.round(v * 100) / 100).toFixed(2).replace('.', ',');
const fmtM1 = (v) => (Math.round(v * 10) / 10).toFixed(1).replace('.', ',');

// ctx: { phone, getFig, pieceM, currency, onUse(result), onSkip, onBack, toast }
export function openRoomPage(host, ctx) {
  const room = R.loadRoom();
  let selWall = -1, prefer = null, drag = null;

  const result = () => {
    const T = R.totals(room, ctx.pieceM);
    const fig = ctx.getFig();
    const blocks = fig && fig.ok ? Math.ceil(T.pieces / fig.count) : null;
    const price = fig && fig.ok && fig.pricePerM != null ? Math.round(T.pieces * ctx.pieceM * fig.pricePerM) : null;
    return { ...T, blocks, perBlock: fig && fig.ok ? fig.count : null, price };
  };

  const resultText = (T) => {
    const L = [t('room.copyTitle')];
    for (const w of T.walls) L.push(`${t('room.wall', { n: w.name })}: ${fmtM(w.L)} m${w.on ? ` · ${w.pieces} ${t('room.pcs')}` : ` · ${t('room.noCornice')}`}`);
    L.push('', `${t('room.total')}: ${fmtM(T.metres)} m`, `${t('room.inner')}: ${T.inner}`, `${t('room.outer')}: ${T.outer}`, `${t('room.pieces', { len: num(ctx.pieceM) })}: ${T.pieces}`);
    if (T.blocks != null) L.push(`${t('room.blocks')}: ${T.blocks}`);
    if (T.price != null) L.push(`${t('room.price')}: ~${T.price} ${ctx.currency}`);
    return L.join('\n');
  };

  // ---- plan drawing ----
  const planSvg = (pxW) => {
    const b = R.bounds(room), padX = ctx.phone ? 1.6 : 1.4, padY = 1.0;
    const x0 = b.x0 - padX, y0 = b.y0 - padY, w = b.x1 - b.x0 + 2 * padX, h = b.y1 - b.y0 + 2 * padY;
    const k = w / Math.max(200, pxW); // metres per screen pixel
    const fs = 12.5 * k;
    const sgn = (() => { let s = 0; room.verts.forEach((a, i) => { const c = room.verts[(i + 1) % room.verts.length]; s += a.x * c.y - c.x * a.y; }); return Math.sign(s) || 1; })();
    const P = [];
    P.push(`<defs><pattern id="rg" width="0.5" height="0.5" patternUnits="userSpaceOnUse"><path d="M0.5 0H0V0.5" fill="none" stroke="#ebe5db" stroke-width="${k}"/></pattern></defs>`);
    P.push(`<rect x="${x0}" y="${y0}" width="${w}" height="${h}" fill="url(#rg)"/>`);
    const vs = room.verts, n = vs.length;
    P.push(`<path d="M${vs.map((v) => `${v.x} ${v.y}`).join('L')}Z" fill="#fff" stroke="#1B1916" stroke-width="${7 * k}" stroke-linejoin="miter"/>`);
    // cornice lines just inside the walls
    for (let i = 0; i < n; i++) {
      const a = vs[i], c = vs[(i + 1) % n], L = Math.hypot(c.x - a.x, c.y - a.y);
      if (L < 0.02) continue;
      const d = { x: (c.x - a.x) / L, y: (c.y - a.y) / L }, nn = { x: -d.y * sgn, y: d.x * sgn }, o = 9 * k;
      const col = selWall === i ? '#1D5FD1' : room.on[i] ? '#B08A5A' : '#cfc7bb';
      P.push(`<line x1="${a.x + nn.x * o}" y1="${a.y + nn.y * o}" x2="${c.x + nn.x * o}" y2="${c.y + nn.y * o}" stroke="${col}" stroke-width="${(selWall === i ? 4 : 3) * k}" ${room.on[i] ? '' : `stroke-dasharray="${5 * k} ${4 * k}"`}/>`);
      if (selWall === i) P.push(`<line x1="${a.x}" y1="${a.y}" x2="${c.x}" y2="${c.y}" stroke="#1D5FD1" stroke-width="${7 * k}"/>`);
      // tap target to add a corner
      P.push(`<line x1="${a.x}" y1="${a.y}" x2="${c.x}" y2="${c.y}" stroke="transparent" stroke-width="${22 * k}" data-wall="${i}" class="w-hit"/>`);
    }
    // corners
    const cs = R.corners(room);
    for (const c of cs) {
      const v = vs[c.k];
      if (c.inner) P.push(`<circle cx="${v.x}" cy="${v.y}" r="${6.5 * k}" fill="#1B1916" stroke="#fff" stroke-width="${2 * k}"/>`);
      else P.push(`<rect x="${v.x - 6 * k}" y="${v.y - 6 * k}" width="${12 * k}" height="${12 * k}" fill="#E0892B" stroke="#fff" stroke-width="${2 * k}" transform="rotate(45 ${v.x} ${v.y})"/>`);
    }
    // corner drag targets (for two points on the same spot only the preferred one)
    const seen = new Set();
    const order = vs.map((_, i) => i).sort((a, b) => (a === prefer ? -1 : b === prefer ? 1 : 0));
    for (const i of order) {
      const v = vs[i], key = `${v.x.toFixed(3)},${v.y.toFixed(3)}`;
      if (seen.has(key)) continue;
      seen.add(key);
      P.push(`<circle cx="${v.x}" cy="${v.y}" r="${16 * k}" fill="transparent" data-v="${i}" class="v-hit"/>`);
      if (i === prefer) P.push(`<circle cx="${v.x}" cy="${v.y}" r="${11 * k}" fill="none" stroke="#1D5FD1" stroke-width="${2.5 * k}" pointer-events="none"/>`);
    }
    // wall labels outside the room
    for (let i = 0; i < n; i++) {
      const a = vs[i], c = vs[(i + 1) % n], L = Math.hypot(c.x - a.x, c.y - a.y);
      if (L < 0.02) continue;
      const d = { x: (c.x - a.x) / L, y: (c.y - a.y) / L }, nn = { x: d.y * sgn, y: -d.x * sgn };
      const m = { x: (a.x + c.x) / 2 + nn.x * 26 * k, y: (a.y + c.y) / 2 + nn.y * 22 * k };
      const txt = `${R.wallName(room, i)} · ${fmtM(L)} m`, tw = txt.length * fs * 0.6 + fs * 1.2;
      const sel = selWall === i;
      P.push(`<g class="w-lbl" data-lbl="${i}"><rect x="${m.x - tw / 2}" y="${m.y - fs}" width="${tw}" height="${fs * 2}" rx="${fs * 0.45}" fill="${sel ? '#F3F7FE' : '#fff'}" stroke="${sel ? '#1D5FD1' : '#857a6e'}" stroke-width="${1.2 * k}" ${sel ? '' : `stroke-dasharray="${3 * k} ${2.5 * k}"`}/>
        <text x="${m.x}" y="${m.y}" font-size="${fs}" text-anchor="middle" dominant-baseline="central" fill="${sel ? '#1D5FD1' : '#1B1916'}" font-weight="600">${esc(txt)}</text></g>`);
    }
    return { svg: `<svg class="plan-svg" viewBox="${x0} ${y0} ${w} ${h}" preserveAspectRatio="xMidYMid meet">${P.join('')}</svg>`, x0, y0, w, h };
  };

  let planView = null;
  const drawPlan = () => {
    const box = host.querySelector('.plan-box');
    if (!box) return;
    const pv = planSvg(box.clientWidth || 600);
    planView = pv;
    box.innerHTML = pv.svg;
  };

  const toMetres = (svg, e) => {
    const r = svg.getBoundingClientRect(), pv = planView;
    const s = Math.min(r.width / pv.w, r.height / pv.h);
    const ox = r.left + (r.width - pv.w * s) / 2, oy = r.top + (r.height - pv.h * s) / 2;
    return { x: pv.x0 + (e.clientX - ox) / s, y: pv.y0 + (e.clientY - oy) / s };
  };

  // ---- the page ----
  const wallsHtml = () => {
    const T = R.totals(room, ctx.pieceM);
    return T.walls.map((w) => `<div class="wall-row ${selWall === w.i ? 'sel' : ''}" data-row="${w.i}">
      <span class="wl">${w.name}</span><span class="wn">${t('room.wall', { n: w.name })}</span>
      <span class="numbox"><input type="number" step="0.05" min="0.1" inputmode="decimal" value="${r2(w.L).toFixed(2)}" data-len="${w.i}" aria-label="${esc(t('room.wall', { n: w.name }))}"><span class="unit">m</span></span>
      <label class="wc" title="${esc(t('room.corniceHint'))}"><input type="checkbox" data-on="${w.i}" ${w.on ? 'checked' : ''} aria-label="${esc(t('room.cornice'))}"></label></div>`).join('');
  };

  const resultHtml = (T) => {
    const rows = [
      [t('room.inner'), t('room.innerHint'), String(T.inner)],
      [t('room.outer'), t('room.outerHint'), String(T.outer)],
      [t('room.pieces', { len: num(ctx.pieceM) }), t('room.piecesHint'), t('room.pcsN', { n: T.pieces })],
      [t('room.blocks'), T.perBlock ? t('room.blocksHint', { n: T.perBlock }) : t('fig.busy'), T.blocks != null ? String(T.blocks) : '…'],
      [t('room.price'), t('room.priceHint'), T.price != null ? `~${T.price} ${ctx.currency}` : '…'],
    ];
    return `<div class="res-big"><b>${fmtM1(T.metres)} m</b><span>${t('room.ofCornice')}</span></div>
      ${rows.map(([k, s, v]) => `<div class="res-row"><div><b>${k}</b><small>${s}</small></div><span>${v}</span></div>`).join('')}
      <p class="res-note">${t('room.note')}</p>`;
  };

  const render = () => {
    const T = result();
    const phone = ctx.phone;
    const head = `<button class="link-back" data-back>${ICONS.back}${t('step.forma')}</button><h1>${t('room.title')}</h1><p class="lead">${t('room.lead')}</p>`;
    const wallsCard = `<div class="walls-head"><span>${t('room.walls')}</span><span>${t('room.cornice')}</span></div><div class="walls">${wallsHtml()}</div>
      <p class="hint">${t('room.addHint')}</p><button class="link" data-reset>${ICONS.reset}${t('room.reset')}</button>`;
    const planCard = `<div class="plan-card"><div class="plan-head"><b>${t('room.plan')}</b><span>${t('room.planHint')}</span></div><div class="plan-box"></div>
      <div class="plan-legend"><span><i class="lg-in"></i>${t('room.innerShort')}</span><span><i class="lg-out"></i>${t('room.outerShort')}</span><small>${t('room.planHelp')}</small></div></div>`;
    const useBtn = `<button class="btn primary big wide" data-use>${t('room.use', { n: T.pieces })}${ICONS.arrow}</button>`;
    const copyBtn = `<button class="btn sec wide" data-copy>${t('room.copy')}</button>`;
    const skipBtn = `<button class="btn sec big wide skip" data-skip>${t('room.skip')}</button>`;
    if (phone) {
      host.innerHTML = `<div class="page-in room phone">${head}${planCard}
        <div class="res-grid">${[
          [t('room.cornice2'), `${fmtM1(T.metres)} m`], [t('room.inner'), T.inner], [t('room.outer'), T.outer],
          [t('room.pieces', { len: num(ctx.pieceM) }), T.pieces], [t('room.blocks'), T.blocks ?? '…'], [t('room.price'), T.price != null ? `~${T.price} ${ctx.currency}` : '…'],
        ].map(([k, v]) => `<div><span>${k}</span><b>${v}</b></div>`).join('')}</div>
        <p class="res-note">${t('room.note')}</p>
        <div class="card-plain">${wallsCard}</div>
        ${copyBtn}<div class="sticky-foot">${useBtn}${skipBtn}</div></div>`;
    } else {
      host.innerHTML = `<div class="room-grid">
        <section class="room-left card-plain">${head}${wallsCard}<div class="grow"></div>${skipBtn}</section>
        <section class="room-mid">${planCard}</section>
        <section class="room-right card-plain"><div class="sp-label">${t('room.result')}</div>${resultHtml(T)}<div class="grow"></div>${useBtn}${copyBtn}</section></div>`;
    }
    drawPlan();
  };

  const commit = () => { R.saveRoom(room); render(); };

  // inline length editing on the plan
  const editLabel = (i, anchor) => {
    const box = host.querySelector('.plan-box');
    const r = anchor.getBoundingClientRect(), br = box.getBoundingClientRect();
    box.querySelector('.plan-input')?.remove();
    const wrap = document.createElement('div');
    wrap.className = 'plan-input';
    wrap.style.left = `${r.left - br.left + r.width / 2}px`; wrap.style.top = `${r.top - br.top + r.height / 2}px`;
    wrap.innerHTML = `<input type="number" step="0.05" min="0.1" inputmode="decimal" value="${r2(R.wallLen(room, i)).toFixed(2)}"><span>m</span>`;
    box.appendChild(wrap);
    const inp = wrap.querySelector('input');
    inp.focus(); inp.select();
    let done = false;
    const finish = (ok) => {
      if (done) return; done = true;
      const v = parseFloat(String(inp.value).replace(',', '.'));
      wrap.remove();
      if (ok && isFinite(v)) { R.setWallLen(room, i, v); commit(); }
    };
    inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') finish(true); if (e.key === 'Escape') { e.stopPropagation(); finish(false); } });
    inp.addEventListener('blur', () => finish(true));
  };

  host.onclick = async (e) => {
    if (e.target.closest('[data-back]')) { ctx.onBack(); return; }
    if (e.target.closest('[data-skip]')) { ctx.onSkip(); return; }
    if (e.target.closest('[data-use]')) { ctx.onUse({ ...result(), text: resultText(result()) }); return; }
    if (e.target.closest('[data-copy]')) {
      const txt = resultText(result());
      try { await navigator.clipboard.writeText(txt); ctx.toast(t('room.copied')); } catch { ctx.toast(t('sum.copyFailed')); }
      return;
    }
    if (e.target.closest('[data-reset]')) {
      const fresh = R.newRoom(); room.verts = fresh.verts; room.on = fresh.on; selWall = -1; prefer = null; commit(); return;
    }
    const row = e.target.closest('[data-row]');
    if (row && !e.target.closest('input')) { selWall = +row.dataset.row; render(); }
  };
  host.addEventListener('focusin', (e) => {
    const inp = e.target.closest('[data-len]');
    if (inp && selWall !== +inp.dataset.len) {
      selWall = +inp.dataset.len;
      host.querySelectorAll('.wall-row').forEach((r) => r.classList.toggle('sel', +r.dataset.row === selWall));
      drawPlan();
    }
  });
  host.onchange = (e) => {
    const len = e.target.closest('[data-len]');
    if (len) {
      const v = parseFloat(String(len.value).replace(',', '.'));
      if (isFinite(v)) R.setWallLen(room, +len.dataset.len, v);
      commit(); return;
    }
    const on = e.target.closest('[data-on]');
    if (on) { room.on[+on.dataset.on] = on.checked; commit(); }
  };

  // plan: tap a wall to add a corner, drag corners, tap a label to type a length
  host.addEventListener('pointerdown', (e) => {
    const svg = e.target.closest('.plan-svg');
    if (!svg) return;
    const lbl = e.target.closest('[data-lbl]');
    if (lbl) { e.preventDefault(); selWall = +lbl.dataset.lbl; drawPlan(); editLabel(selWall, svg.querySelector(`[data-lbl="${selWall}"]`)); return; }
    const vh = e.target.closest('[data-v]');
    if (vh) {
      e.preventDefault();
      svg.setPointerCapture(e.pointerId);
      drag = { k: +vh.dataset.v, start: toMetres(svg, e), moved: false };
      return;
    }
    const wh = e.target.closest('[data-wall]');
    if (wh) {
      e.preventDefault();
      const i = +wh.dataset.wall, p = toMetres(svg, e);
      const a = room.verts[i], c = room.verts[(i + 1) % room.verts.length];
      const tt = R.isHoriz(room, i) ? (p.x - a.x) / ((c.x - a.x) || 1) : (p.y - a.y) / ((c.y - a.y) || 1);
      const k = R.addCorner(room, i, p);
      prefer = tt > 0.5 ? k + 1 : k; // drag the part nearer the end that was tapped
      selWall = -1;
      R.saveRoom(room);
      render();
      ctx.toast(t('room.cornerAdded'));
    }
  });
  host.addEventListener('pointermove', (e) => {
    if (!drag) return;
    const svg = host.querySelector('.plan-svg');
    if (!svg) return;
    const p = toMetres(svg, e);
    if (!drag.moved && Math.hypot(p.x - drag.start.x, p.y - drag.start.y) < 0.05) return;
    drag.moved = true;
    const snap = (v) => Math.round(v * 20) / 20; // 5 cm
    R.moveCorner(room, drag.k, { x: snap(p.x), y: snap(p.y) });
    prefer = drag.k;
    drawPlan();
  });
  const endDrag = () => {
    if (!drag) return;
    const moved = drag.moved;
    drag = null;
    if (moved) { R.tidy(room); prefer = null; commit(); }
  };
  host.addEventListener('pointerup', endDrag);
  host.addEventListener('pointercancel', endDrag);

  const ro = new ResizeObserver(() => drawPlan());
  render();
  ro.observe(host); // the plan box is rebuilt on every render, so watch the page instead
  return { refresh: () => render(), close: () => ro.disconnect(), result };
}
