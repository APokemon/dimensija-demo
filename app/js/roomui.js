// Step 3 "Telpas kalkulators": a plan of the room seen from above (0.5 m grid); walls are
// lettered A, B, C… clockwise. Drag a wall to move it, drag a corner, tap a wall to change it
// (length, cornice on/off, mounting type, a round niche, a new corner). The result (metres,
// pieces, corners, price) stays in view and can be carried into the request.
//
// Phone: the plan does not take the finger unless it starts on a wall, corner or niche, so the
// page scrolls by swiping over the plan too; the result and the "use" button sit in a bar at
// the bottom of the screen.

import { t, num } from './i18n.js';
import { esc, ICONS } from './ui.js';
import * as R from './room.js';

const r2 = (v) => Math.round(v * 100) / 100;
const fmtM = (v) => (Math.round(v * 100) / 100).toFixed(2).replace('.', ',');
const fmtM1 = (v) => (Math.round(v * 10) / 10).toFixed(1).replace('.', ',');
const parseM = (s) => parseFloat(String(s).replace(',', '.').replace(/[^\d.-]/g, ''));
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

const MT_SHORT = { standard: 'room.mtStd', curtain: 'room.mtCurtain', led: 'room.mtLed' };
const MT_FULL = { standard: 'mount.standard', curtain: 'mount.curtain', led: 'mount.led' };
const MT_COL = { standard: '#B08A5A', curtain: '#2F8A74', led: '#E0A21A' };
const COL = { ink: '#1B1916', blue: '#1D5FD1', off: '#cfc7bb', grid: '#ebe5db', outer: '#E0892B' };

const IC = {
  undo: '<svg viewBox="0 0 24 24"><path d="M9 14L4 9l5-5"/><path d="M4 9h10a6 6 0 0 1 0 12h-3"/></svg>',
  niche: '<svg viewBox="0 0 24 24"><path d="M3 8h5a4 4 0 0 0 8 0h5"/></svg>',
  corner: '<svg viewBox="0 0 24 24"><path d="M3 8h8v8h10"/></svg>',
};

// ctx: { phone, getFig, pieceM, currency, mount, onUse(result), onSkip, onBack, toast }
export function openRoomPage(host, ctx) {
  const room = R.loadRoom();
  const mount0 = R.MOUNTS.includes(ctx.mount) ? ctx.mount : 'standard';
  let sel = { w: 0, n: null };   // selected wall, and niche in it (or null)
  let prefer = null;             // a corner just added: its handle is shown and wins the tap
  let drag = null, guides = [], planView = null;
  const history = [];
  const off = new AbortController(); // removes this page's listeners from the shared host on close
  const sig = { signal: off.signal };

  const realWall = (i) => i >= 0 && i < room.verts.length && R.wallLen(room, i) >= 0.02;
  if (!realWall(sel.w)) sel.w = room.verts.findIndex((_, i) => realWall(i));

  const result = () => {
    const T = R.totals(room, ctx.pieceM, mount0);
    const fig = ctx.getFig();
    const blocks = fig && fig.ok ? Math.ceil(T.pieces / fig.count) : null;
    const price = fig && fig.ok && fig.pricePerM != null ? Math.round(T.pieces * ctx.pieceM * fig.pricePerM) : null;
    return { ...T, blocks, perBlock: fig && fig.ok ? fig.count : null, price };
  };
  const mixed = (T) => Object.keys(T.byMount).length > 1;

  const resultText = (T) => {
    const L = [t('room.copyTitle')];
    for (const w of T.walls) {
      const bits = [`${fmtM(w.L)} m`];
      if (!w.on) bits.push(t('room.noCornice'));
      else {
        bits.push(`${w.pieces} ${t('room.pcs')}`);
        if (mixed(T)) bits.push(t(MT_FULL[w.mt]));
        for (const q of w.niches) bits.push(t('room.nicheTxt', { w: fmtM(q.w), d: fmtM(q.d) }));
      }
      L.push(`${t('room.wall', { n: w.name })}: ${bits.join(' · ')}`);
    }
    L.push('', `${t('room.total')}: ${fmtM(T.metres)} m` + (T.curved > 0 ? ` (${t('room.straight').toLowerCase()} ${fmtM(T.straight)} m, ${t('room.curved').toLowerCase()} ${fmtM(T.curved)} m)` : ''));
    L.push(`${t('room.inner')}: ${T.inner}`, `${t('room.outer')}: ${T.outer}`, `${t('room.pieces', { len: num(ctx.pieceM) })}: ${T.pieces}`);
    if (mixed(T)) L.push(`${t('room.mount')}: ${R.MOUNTS.filter((m) => T.byMount[m]).map((m) => `${t(MT_FULL[m])} ${fmtM1(T.byMount[m])} m`).join(' · ')}`);
    if (T.blocks != null) L.push(`${t('room.blocks')}: ${T.blocks}`);
    if (T.price != null) L.push(`${t('room.price')}: ~${T.price} ${ctx.currency}`);
    return L.join('\n');
  };

  // ---------- plan drawing ----------
  // fixed: the view to keep while dragging (the plan must not zoom under the finger)
  const planSvg = (pxW, pxH, fixed = null) => {
    pxW = Math.max(200, pxW); pxH = Math.max(160, pxH);
    let x0, y0, w, h;
    if (fixed) ({ x0, y0, w, h } = fixed);
    else {
      // room around the walls for the labels: wider at the sides, where "B 4,00" lies across
      const b = R.bounds(room), padX = ctx.phone ? 70 : 84, padY = ctx.phone ? 40 : 56;
      const bw = Math.max(1, b.x1 - b.x0), bh = Math.max(1, b.y1 - b.y0);
      const s = Math.min((pxW - 2 * padX) / bw, (pxH - 2 * padY) / bh);
      w = pxW / s; h = pxH / s; x0 = (b.x0 + b.x1) / 2 - w / 2; y0 = (b.y0 + b.y1) / 2 - h / 2;
    }
    const k = w / pxW; // metres per screen pixel
    const fs = 12.5 * k;
    const vs = room.verts, N = vs.length;
    const P = [];
    P.push(`<defs><pattern id="rg" x="0" y="0" width="0.5" height="0.5" patternUnits="userSpaceOnUse"><path d="M0.5 0H0V0.5" fill="none" stroke="${COL.grid}" stroke-width="${k}"/></pattern></defs>`);
    P.push(`<rect x="${x0}" y="${y0}" width="${w}" height="${h}" fill="url(#rg)"/>`);

    // walls with their niches, as one outline
    const geo = vs.map((_, i) => room.ni[i].map((q) => R.nicheGeom(room, i, q)));
    const pts = [];
    for (let i = 0; i < N; i++) { pts.push(vs[i]); for (const g of geo[i]) pts.push(...g.pts); }
    const outline = `M${pts.map((v) => `${v.x} ${v.y}`).join('L')}Z`;
    P.push(`<path d="${outline}" fill="#fff" stroke="${COL.ink}" stroke-width="${7 * k}" stroke-linejoin="miter"/>`);

    // cornice lines just inside the walls; colour = mounting type
    const o = 9 * k;
    const hits = [];
    for (let i = 0; i < N; i++) {
      const a = vs[i], c = vs[(i + 1) % N], L = Math.hypot(c.x - a.x, c.y - a.y);
      if (L < 0.02) continue;
      const d = { x: (c.x - a.x) / L, y: (c.y - a.y) / L }, nn = R.inward(room, i);
      const on = room.on[i], mt = room.mt[i] || mount0;
      const col = on ? MT_COL[mt] : COL.off;
      const dash = on ? '' : `stroke-dasharray="${5 * k} ${4 * k}"`;
      const sw = 3 * k;
      // straight pieces between the niches
      // the lines of two walls meet exactly in the corner (shorter at an inner corner, longer at an outer one)
      const ends = (j) => (R.wallLen(room, j) < 0.02 ? 0 : (() => { const m = R.inward(room, j); return (m.x * d.x + m.y * d.y) * o; })());
      const cuts = [ends(i - 1 < 0 ? N - 1 : i - 1)];
      for (const q of room.ni[i]) cuts.push(q.t * L - q.w / 2, q.t * L + q.w / 2);
      cuts.push(L + ends((i + 1) % N));
      let line = '';
      for (let s = 0; s < cuts.length; s += 2) {
        const p1 = { x: a.x + d.x * cuts[s] + nn.x * o, y: a.y + d.y * cuts[s] + nn.y * o };
        const p2 = { x: a.x + d.x * cuts[s + 1] + nn.x * o, y: a.y + d.y * cuts[s + 1] + nn.y * o };
        line += `M${p1.x} ${p1.y}L${p2.x} ${p2.y}`;
      }
      for (const g of geo[i]) {
        const rr = Math.max(g.r - o, g.r * 0.5);
        const arc = [];
        for (let s2 = 0; s2 <= 16; s2++) { const f = -g.th + (2 * g.th * s2) / 16; arc.push(`${g.ctr.x + rr * (g.out.x * Math.cos(f) + g.d.x * Math.sin(f))} ${g.ctr.y + rr * (g.out.y * Math.cos(f) + g.d.y * Math.sin(f))}`); }
        line += `M${arc.join('L')}`;
      }
      if (on && mt === 'led') P.push(`<path d="${line}" fill="none" stroke="${col}" stroke-opacity=".28" stroke-width="${9 * k}" stroke-linecap="round"/>`);
      P.push(`<path d="${line}" fill="none" stroke="${col}" stroke-width="${sw}" ${dash}/>`);
      if (on && mt === 'curtain') P.push(`<path d="${line}" fill="none" stroke="${col}" stroke-width="${1.2 * k}" transform="translate(${nn.x * 5 * k} ${nn.y * 5 * k})"/>`);
      // the selected wall
      if (sel.w === i && sel.n == null) P.push(`<line x1="${a.x}" y1="${a.y}" x2="${c.x}" y2="${c.y}" stroke="${COL.blue}" stroke-width="${7 * k}" stroke-linecap="square"/>`);
      hits.push(`<line x1="${a.x}" y1="${a.y}" x2="${c.x}" y2="${c.y}" stroke="transparent" stroke-width="${(ctx.phone ? 30 : 20) * k}" data-wall="${i}" class="w-hit"/>`);
      geo[i].forEach((g, j) => {
        const isSel = sel.w === i && sel.n === j;
        if (isSel) P.push(`<path d="M${g.pts.map((v) => `${v.x} ${v.y}`).join('L')}" fill="none" stroke="${COL.blue}" stroke-width="${7 * k}"/>`);
        hits.push(`<path d="M${g.pts.map((v) => `${v.x} ${v.y}`).join('L')}Z" fill="transparent" stroke="transparent" stroke-width="${(ctx.phone ? 26 : 18) * k}" data-niche="${i}:${j}" class="n-hit"/>`);
      });
    }
    P.push(...hits);

    // snapping guides while dragging: lined up with another corner
    for (const g of guides) {
      const st = `stroke="${COL.blue}" stroke-width="${1.2 * k}" stroke-dasharray="${5 * k} ${4 * k}" pointer-events="none"`;
      if (g.type === 'v') P.push(`<line x1="${g.x}" y1="${y0}" x2="${g.x}" y2="${y0 + h}" ${st}/>`);
      else P.push(`<line x1="${x0}" y1="${g.y}" x2="${x0 + w}" y2="${g.y}" ${st}/>`);
    }

    // corner marks: inner = dot, outer = diamond (also where a niche leaves the wall)
    const diamond = (v) => `<rect x="${v.x - 5.5 * k}" y="${v.y - 5.5 * k}" width="${11 * k}" height="${11 * k}" fill="${COL.outer}" stroke="#fff" stroke-width="${2 * k}" transform="rotate(45 ${v.x} ${v.y})" pointer-events="none"/>`;
    for (const c of R.corners(room)) {
      const v = vs[c.k];
      if (c.inner) P.push(`<circle cx="${v.x}" cy="${v.y}" r="${6 * k}" fill="${COL.ink}" stroke="#fff" stroke-width="${2 * k}" pointer-events="none"/>`);
      else P.push(diamond(v));
    }
    for (let i = 0; i < N; i++) if (room.on[i]) for (const g of geo[i]) P.push(diamond(g.a), diamond(g.b));

    // the selected niche: how far it is from the wall's first corner
    if (sel.n != null && geo[sel.w] && geo[sel.w][sel.n]) {
      const g = geo[sel.w][sel.n], a = vs[sel.w], nn = R.inward(room, sel.w), off = 26 * k;
      const p1 = { x: a.x + nn.x * off, y: a.y + nn.y * off }, p2 = { x: g.a.x + nn.x * off, y: g.a.y + nn.y * off };
      const dist = Math.hypot(g.a.x - a.x, g.a.y - a.y);
      if (dist > 0.05) {
        P.push(`<path d="M${p1.x} ${p1.y}L${p2.x} ${p2.y}M${p1.x - nn.x * 5 * k} ${p1.y - nn.y * 5 * k}L${p1.x + nn.x * 5 * k} ${p1.y + nn.y * 5 * k}M${p2.x - nn.x * 5 * k} ${p2.y - nn.y * 5 * k}L${p2.x + nn.x * 5 * k} ${p2.y + nn.y * 5 * k}" stroke="${COL.blue}" stroke-width="${1.3 * k}" pointer-events="none"/>`);
        const m = { x: (p1.x + p2.x) / 2 + nn.x * 11 * k, y: (p1.y + p2.y) / 2 + nn.y * 11 * k };
        P.push(`<text x="${m.x}" y="${m.y}" font-size="${fs * 0.9}" text-anchor="middle" dominant-baseline="central" fill="${COL.blue}" font-weight="600">${fmtM(dist)}</text>`);
      }
    }

    // corner drag targets (for two points on the same spot only the preferred one)
    const seen = new Set();
    const order = vs.map((_, i) => i).sort((a, b) => (a === prefer ? -1 : b === prefer ? 1 : 0));
    for (const i of order) {
      const v = vs[i], key = `${v.x.toFixed(3)},${v.y.toFixed(3)}`;
      if (seen.has(key)) continue;
      seen.add(key);
      P.push(`<circle cx="${v.x}" cy="${v.y}" r="${(ctx.phone ? 20 : 15) * k}" fill="transparent" data-v="${i}" class="v-hit"/>`);
      if (i === prefer) P.push(`<circle cx="${v.x}" cy="${v.y}" r="${12 * k}" fill="${COL.blue}" fill-opacity=".15" stroke="${COL.blue}" stroke-width="${2.5 * k}" class="pulse" pointer-events="none"/>`);
    }

    // wall labels outside the room: "A 5,00" where there is room, else just the letter; never on top of each other
    const boxes = [];
    const free = (bx) => boxes.every((o2) => bx.x1 < o2.x0 || bx.x0 > o2.x1 || bx.y1 < o2.y0 || bx.y0 > o2.y1);
    const order2 = vs.map((_, i) => i).filter((i) => R.wallLen(room, i) >= 0.02).sort((a, b) => (b === sel.w) - (a === sel.w) || R.wallLen(room, b) - R.wallLen(room, a));
    for (const i of order2) {
      const a = vs[i], c = vs[(i + 1) % N], L = R.wallLen(room, i);
      const d = { x: (c.x - a.x) / L, y: (c.y - a.y) / L }, nn = R.inward(room, i), out = { x: -nn.x, y: -nn.y };
      // the middle of the longest straight stretch (not on a niche)
      const cuts = [0];
      for (const q of room.ni[i]) cuts.push(q.t * L - q.w / 2, q.t * L + q.w / 2);
      cuts.push(L);
      let best = [0, L], bl = -1;
      for (let s = 0; s < cuts.length; s += 2) if (cuts[s + 1] - cuts[s] > bl) { bl = cuts[s + 1] - cuts[s]; best = [cuts[s], cuts[s + 1]]; }
      const mc = (best[0] + best[1]) / 2;
      const name = R.wallName(room, i), full = `${name}  ${fmtM(L)}`;
      const isSel = sel.w === i && sel.n == null;
      const tries = [];
      if (bl / k > full.length * 7.6 + 26 || isSel) tries.push([full, 21]);
      tries.push([name, 17], [name, 34], [name, 51]);
      let pick = null;
      for (const [txt, off] of tries) {
        const tw = txt.length > 1 ? txt.length * fs * 0.6 + fs * 1.3 : fs * 2;
        // the label's near edge `off` px from the wall, whichever way it lies
        const half = Math.abs(out.x) * tw / 2 + Math.abs(out.y) * fs;
        const m = { x: a.x + d.x * mc + out.x * (off * k - fs + half), y: a.y + d.y * mc + out.y * (off * k - fs + half) };
        const bx = { x0: m.x - tw / 2, x1: m.x + tw / 2, y0: m.y - fs, y1: m.y + fs };
        if (free(bx)) { pick = { txt, m, tw, bx }; break; }
        if (!pick) pick = { txt, m, tw, bx, forced: true };
      }
      boxes.push(pick.bx);
      const { txt, m, tw } = pick;
      P.push(`<g class="w-lbl" data-lbl="${i}"><rect x="${m.x - tw / 2}" y="${m.y - fs}" width="${tw}" height="${fs * 2}" rx="${fs}" fill="${isSel ? COL.blue : '#fff'}" stroke="${isSel ? COL.blue : '#d6cec2'}" stroke-width="${1.2 * k}"/>
        <text x="${m.x}" y="${m.y}" font-size="${fs}" text-anchor="middle" dominant-baseline="central" fill="${isSel ? '#fff' : COL.ink}" font-weight="600">${esc(txt)}</text></g>`);
    }
    return { svg: `<svg class="plan-svg" viewBox="${x0} ${y0} ${w} ${h}" preserveAspectRatio="xMidYMid meet">${P.join('')}</svg>`, x0, y0, w, h };
  };

  const drawPlan = () => {
    const box = host.querySelector('.plan-box');
    if (!box) return;
    planView = planSvg(box.clientWidth || 600, box.clientHeight || 400, drag && drag.moved ? drag.view : null);
    box.innerHTML = planView.svg;
  };

  const toMetres = (e) => {
    const svg = host.querySelector('.plan-svg');
    const r = svg.getBoundingClientRect(), pv = planView;
    const s = Math.min(r.width / pv.w, r.height / pv.h);
    const ox = r.left + (r.width - pv.w * s) / 2, oy = r.top + (r.height - pv.h * s) / 2;
    return { x: pv.x0 + (e.clientX - ox) / s, y: pv.y0 + (e.clientY - oy) / s };
  };

  // ---------- the page ----------
  const stepper = (k, v) => `<div class="stepper"><button data-step="-1" data-k="${k}" aria-label="−">−</button>
    <label><input data-k="${k}" type="text" inputmode="decimal" value="${fmtM(v)}" aria-label="${esc(k)}"><span>m</span></label>
    <button data-step="1" data-k="${k}" aria-label="+">+</button></div>`;

  const chipsHtml = () => {
    const T = R.totals(room, ctx.pieceM, mount0);
    return T.walls.map((w) => `<button class="wchip ${sel.w === w.i ? 'sel' : ''} ${w.on ? '' : 'off'}" data-selwall="${w.i}">
      <i style="background:${w.on ? MT_COL[w.mt] : COL.off}"></i><b>${w.name}</b>${fmtM(w.L)}${w.niches.length ? `<span class="nmark">${IC.niche}</span>` : ''}</button>`).join('');
  };

  const wallPanel = (i) => {
    const L = R.wallLen(room, i), name = R.wallName(room, i), on = room.on[i], mt = room.mt[i] || mount0;
    return `<div class="selp">
      <div class="selp-head"><span class="wl">${name}</span><b>${t('room.wall', { n: name })}</b>
        <button class="switch sw-c ${on ? 'on' : ''}" data-on="${i}" role="switch" aria-checked="${on}"><span>${t('room.cornice2')}</span><span class="knob"></span></button></div>
      <div class="selp-row"><span>${t('room.len')}</span>${stepper('len', L)}</div>
      ${on ? `<div class="selp-row col"><span>${t('room.mount')}</span><div class="seg3 mt-seg">${R.MOUNTS.map((m) => `<button data-mt="${m}" class="${m === mt ? 'on' : ''}"><i style="background:${MT_COL[m]}"></i>${t(MT_SHORT[m])}</button>`).join('')}</div></div>` : ''}
      <div class="selp-acts">
        ${room.ni[i].map((q, j) => `<button class="btn sm nchip" data-selniche="${i}:${j}">${IC.niche}${t('room.niche')} ${fmtM(q.w)} m</button>`).join('')}
        <button class="btn sm" data-addniche>${ICONS.plus}${t('room.addNiche')}</button>
        <button class="btn sm" data-addcorner>${ICONS.plus}${t('room.addCorner')}</button>
      </div></div>`;
  };

  const nichePanel = (i, j) => {
    const q = room.ni[i][j], L = R.wallLen(room, i), name = R.wallName(room, i);
    const half = Math.abs(q.d - q.w / 2) < 0.006;
    return `<div class="selp">
      <div class="selp-head"><button class="link-back" data-selwall="${i}">${ICONS.back}${t('room.wall', { n: name })}</button>
        <b class="selp-title">${IC.niche}${t('room.niche')}</b>
        <button class="btn sm danger" data-delniche>${ICONS.del}${t('room.nicheDel')}</button></div>
      <div class="selp-row"><span>${t('room.nicheW')}</span>${stepper('nw', q.w)}</div>
      <div class="selp-row"><span>${t('room.nicheD')}${half ? `<small>${t('room.nicheHalf')}</small>` : ''}</span>${stepper('nd', q.d)}</div>
      <div class="selp-row"><span>${t('room.nicheAt')}</span>${stepper('nx', q.t * L - q.w / 2)}</div>
      <p class="hint">${t('room.nicheHint')}</p></div>`;
  };

  const panelHtml = () => (sel.n != null && room.ni[sel.w] && room.ni[sel.w][sel.n] ? nichePanel(sel.w, sel.n) : wallPanel(sel.w));

  const resultHtml = (T) => {
    const rows = [];
    if (T.curved > 0) rows.push([t('room.straight'), `${fmtM1(T.straight)} m`], [t('room.curved'), `${fmtM1(T.curved)} m`]);
    rows.push([`<i class="lg-in"></i>${t('room.inner')}`, String(T.inner)], [`<i class="lg-out"></i>${t('room.outer')}`, String(T.outer)]);
    rows.push([t('room.pieces', { len: num(ctx.pieceM) }), t('room.pcsN', { n: T.pieces })]);
    if (mixed(T)) for (const m of R.MOUNTS) if (T.byMount[m]) rows.push([`<i class="lg-mt" style="background:${MT_COL[m]}"></i>${t(MT_FULL[m])}`, `${fmtM1(T.byMount[m])} m`]);
    rows.push([t('room.price'), T.price != null ? `~${T.price} ${ctx.currency}` : '…']);
    return `<div class="res-big"><b>${fmtM1(T.metres)} m</b><span>${t('room.ofCornice')}</span></div>
      ${rows.map(([k, v]) => `<div class="res-row"><b>${k}</b><span>${v}</span></div>`).join('')}
      <p class="res-note">${t(T.curved > 0 ? 'room.noteCurved' : 'room.note')}</p>`;
  };

  const planCard = () => `<div class="plan-card"><div class="plan-box"></div>
    <div class="plan-foot"><span>${t('room.hint')}</span>
      <button class="icon-sq" data-undo ${history.length ? '' : 'disabled'} title="${esc(t('room.undo'))}" aria-label="${esc(t('room.undo'))}">${IC.undo}</button>
      <button class="icon-sq" data-reset title="${esc(t('room.reset'))}" aria-label="${esc(t('room.reset'))}">${ICONS.reset}</button></div></div>`;

  const render = () => {
    const T = result();
    const copyBtn = `<button class="btn sec wide" data-copy>${t('room.copy')}</button>`;
    const chips = `<div class="wchips">${chipsHtml()}</div>`;
    if (ctx.phone) {
      host.innerHTML = `<div class="page-in room phone">
        <div class="room-top"><button class="link-back" data-back>${ICONS.back}${t('step.montaza')}</button><button class="link" data-skip>${t('room.skip')}</button></div>
        <h1>${t('room.title')}</h1>
        ${planCard()}${chips}<div class="card-plain sel-card">${panelHtml()}</div>
        <div class="card-plain res-card"><div class="sp-label">${t('room.result')}</div>${resultHtml(T)}${copyBtn}</div>
        <div class="room-bar"><div class="rb-num"><b>${fmtM1(T.metres)} m</b><span>${t('room.pcsN', { n: T.pieces })}${T.price != null ? ` · ~${T.price} ${ctx.currency}` : ''}</span></div>
          <button class="btn primary big" data-use>${t('room.useShort')}${ICONS.arrow}</button></div></div>`;
    } else {
      host.innerHTML = `<div class="room-grid">
        <section class="room-left card-plain"><button class="link-back" data-back>${ICONS.back}${t('step.montaza')}</button>
          <h1>${t('room.title')}</h1><p class="lead">${t('room.lead')}</p>
          <div class="sp-label">${t('room.walls')}</div>${chips}<div class="sel-card">${panelHtml()}</div>
          <div class="grow"></div><button class="btn sec big wide skip" data-skip>${t('room.skip')}</button></section>
        <section class="room-mid">${planCard()}</section>
        <section class="room-right card-plain"><div class="sp-label">${t('room.result')}</div>${resultHtml(T)}<div class="grow"></div>
          <button class="btn primary big wide" data-use>${t('room.use', { n: T.pieces })}${ICONS.arrow}</button>${copyBtn}</section></div>`;
    }
    drawPlan();
  };

  // ---------- changes ----------
  const anchor = () => {
    if (sel.n != null && room.ni[sel.w] && room.ni[sel.w][sel.n]) return { niche: true, p: R.nicheGeom(room, sel.w, room.ni[sel.w][sel.n], 2).apex };
    const a = room.verts[sel.w] || room.verts[0], b = room.verts[(sel.w + 1) % room.verts.length] || a;
    return { niche: false, p: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } };
  };
  // after walls were joined or split: select what is nearest to where the selection was
  const reselect = (an) => {
    let best = null;
    const N = room.verts.length;
    if (an.niche) {
      for (let i = 0; i < N; i++) room.ni[i].forEach((q, j) => { const g = R.nicheGeom(room, i, q, 2).apex, dd = Math.hypot(g.x - an.p.x, g.y - an.p.y); if (!best || dd < best.dd) best = { dd, w: i, n: j }; });
      if (best && best.dd < 0.5) { sel = { w: best.w, n: best.n }; return; }
      best = null;
    }
    for (let i = 0; i < N; i++) {
      if (!realWall(i)) continue;
      const a = room.verts[i], b = room.verts[(i + 1) % N];
      const dx = b.x - a.x, dy = b.y - a.y, l2 = dx * dx + dy * dy;
      const u = l2 ? clamp(((an.p.x - a.x) * dx + (an.p.y - a.y) * dy) / l2, 0, 1) : 0;
      const dd = Math.hypot(a.x + dx * u - an.p.x, a.y + dy * u - an.p.y);
      if (!best || dd < best.dd) best = { dd, w: i };
    }
    sel = { w: best ? best.w : 0, n: null };
  };

  const save = () => { R.saveRoom(room); render(); };
  const take = (c) => { room.verts = c.verts; room.on = c.on; room.mt = c.mt; room.ni = c.ni; };
  const remember = (before) => { history.push(before); if (history.length > 40) history.shift(); };

  // why a change was not allowed, at most every 1.5 s
  let warnAt = 0;
  const warn = (why, force = false) => {
    if (!why || (!force && performance.now() - warnAt < 1500)) return;
    warnAt = performance.now();
    ctx.toast(t('room.rule.' + why, { w: R.ROOM_RULES.minWall * 100, g: R.ROOM_RULES.minGap * 100, a: R.ROOM_RULES.minSize, b: R.ROOM_RULES.maxSize }));
  };

  // try a change on a copy; keep it only if the room is still a real one
  const attempt = (fn) => {
    const c = structuredClone(room);
    if (fn(c) === false) return false;
    R.fitNiches(c);
    const why = R.roomProblem(c, room);
    if (why) { warn(why, true); return false; }
    remember(structuredClone(room));
    take(c);
    return true;
  };

  const setVal = (k, v) => {
    if (!isFinite(v)) return;
    const i = sel.w, j = sel.n;
    let q0 = null;
    attempt((c) => {
      if (k === 'len') return R.setWallLen(c, i, Math.max(0.1, r2(v)));
      const q = c.ni[i][j];
      if (!q) return false;
      q0 = q;
      const L = R.wallLen(c, i);
      if (k === 'nw') {
        const half = Math.abs(q.d - q.w / 2) < 0.006;
        q.w = r2(clamp(v, R.NICHE.minW, R.NICHE.maxW));
        if (half || q.d > q.w / 2) q.d = r2(q.w / 2);
      } else if (k === 'nd') q.d = r2(clamp(v, R.NICHE.minD, q.w / 2));
      else if (k === 'nx') q.t = (Math.max(0, v) + q.w / 2) / L;
      return true;
    });
    // niches are kept in order along the wall: find the edited one again
    if (q0) { const jj = room.ni[i].findIndex((q) => q.t === q0.t && q.w === q0.w); if (jj >= 0) sel = { w: i, n: jj }; }
    save();
  };
  const STEP = { len: 0.1, nw: 0.1, nd: 0.05, nx: 0.05 };
  const curVal = (k) => {
    if (k === 'len') return R.wallLen(room, sel.w);
    const q = room.ni[sel.w][sel.n];
    return k === 'nw' ? q.w : k === 'nd' ? q.d : q.t * R.wallLen(room, sel.w) - q.w / 2;
  };

  // a new corner in the middle of the longest straight stretch of the selected wall
  const addCornerHere = () => {
    const i = sel.w, L = R.wallLen(room, i);
    const cuts = [0];
    for (const q of room.ni[i]) cuts.push(q.t * L - q.w / 2, q.t * L + q.w / 2);
    cuts.push(L);
    let best = null;
    for (let s = 0; s < cuts.length; s += 2) if (!best || cuts[s + 1] - cuts[s] > best[1] - best[0]) best = [cuts[s], cuts[s + 1]];
    if (best[1] - best[0] < 2 * R.ROOM_RULES.minWall) { ctx.toast(t('room.rule.short', { w: R.ROOM_RULES.minWall * 100 })); return; }
    const a = room.verts[i], b = room.verts[(i + 1) % room.verts.length];
    const m = (best[0] + best[1]) / 2 / L;
    const before = structuredClone(room);
    const k = R.addCorner(room, i, { x: a.x + (b.x - a.x) * m, y: a.y + (b.y - a.y) * m });
    if (k < 0) return;
    remember(before);
    prefer = k + 1;
    sel = { w: i, n: null };
    ctx.toast(t('room.cornerAdded'));
    save();
  };

  host.onclick = async (e) => {
    const T = e.target;
    if (T.closest('[data-back]')) { ctx.onBack(); return; }
    if (T.closest('[data-skip]')) { ctx.onSkip(); return; }
    if (T.closest('[data-use]')) { const res = result(); ctx.onUse({ ...res, text: resultText(res) }); return; }
    if (T.closest('[data-copy]')) {
      try { await navigator.clipboard.writeText(resultText(result())); ctx.toast(t('room.copied')); } catch { ctx.toast(t('sum.copyFailed')); }
      return;
    }
    if (T.closest('[data-undo]')) {
      if (!history.length) return;
      const an = anchor();
      take(history.pop()); prefer = null; reselect(an); save(); return;
    }
    if (T.closest('[data-reset]')) {
      remember(structuredClone(room));
      take(R.newRoom()); sel = { w: 0, n: null }; prefer = null; save(); return;
    }
    const sw = T.closest('[data-selwall]');
    if (sw) { sel = { w: +sw.dataset.selwall, n: null }; prefer = null; render(); return; }
    const sn = T.closest('[data-selniche]');
    if (sn) { const [i, j] = sn.dataset.selniche.split(':').map(Number); sel = { w: i, n: j }; render(); return; }
    const on = T.closest('[data-on]');
    if (on) { remember(structuredClone(room)); room.on[+on.dataset.on] = !room.on[+on.dataset.on]; save(); return; }
    const mt = T.closest('[data-mt]');
    if (mt) {
      const v = mt.dataset.mt === mount0 ? null : mt.dataset.mt;
      if (room.mt[sel.w] !== v) { remember(structuredClone(room)); room.mt[sel.w] = v; save(); }
      return;
    }
    const st = T.closest('[data-step]');
    if (st) { const k = st.dataset.k; setVal(k, r2(curVal(k) + (+st.dataset.step) * STEP[k])); return; }
    if (T.closest('[data-addniche]')) {
      const before = structuredClone(room);
      const j = R.addNiche(room, sel.w);
      if (j < 0) { ctx.toast(t('room.nicheNoRoom')); return; }
      const why = R.roomProblem(room);
      if (why) { take(before); ctx.toast(t('room.nicheNoRoom')); return; }
      remember(before);
      sel = { w: sel.w, n: j };
      ctx.toast(t('room.nicheAdded'));
      save(); return;
    }
    if (T.closest('[data-addcorner]')) { addCornerHere(); return; }
    if (T.closest('[data-delniche]')) {
      remember(structuredClone(room));
      room.ni[sel.w].splice(sel.n, 1); sel = { w: sel.w, n: null }; save(); return;
    }
  };
  host.onchange = (e) => {
    const inp = e.target.closest('input[data-k]');
    if (inp) setVal(inp.dataset.k, parseM(inp.value));
  };
  host.onkeydown = (e) => { if (e.key === 'Enter' && e.target.matches('input[data-k]')) e.target.blur(); };

  // ---------- plan: drag walls, corners and niches; tap a wall or niche to select it ----------
  const HIT = '[data-v],[data-niche],[data-wall],[data-lbl]';
  // a finger that starts on something draggable must not scroll the page; anywhere else it may
  const onTouchStart = (e) => { if (e.target.closest && e.target.closest('.plan-svg') && e.target.closest(HIT)) e.preventDefault(); };
  host.addEventListener('touchstart', onTouchStart, { passive: false, signal: off.signal });

  host.addEventListener('pointerdown', (e) => {
    if (!e.target.closest('.plan-svg')) return;
    const hit = e.target.closest(HIT);
    if (!hit) return;
    e.preventDefault();
    // a field being typed in: finish it first (its change re-draws the page)
    const ae = document.activeElement;
    if (ae && ae.matches && ae.matches('input[data-k]')) { ae.blur(); return; }
    const box = host.querySelector('.plan-box');
    try { box.setPointerCapture(e.pointerId); } catch { /* not capturable */ }
    const p = toMetres(e);
    drag = { id: e.pointerId, start: p, cx: e.clientX, cy: e.clientY, moved: false, view: planView, before: structuredClone(room) };
    if (hit.dataset.v != null) { drag.kind = 'corner'; drag.k = +hit.dataset.v; }
    else if (hit.dataset.niche) {
      const [i, j] = hit.dataset.niche.split(':').map(Number);
      const L = R.wallLen(room, i), a = room.verts[i], b = room.verts[(i + 1) % room.verts.length];
      Object.assign(drag, { kind: 'niche', i, j, d: { x: (b.x - a.x) / L, y: (b.y - a.y) / L }, c0: room.ni[i][j].t * L });
    } else { drag.kind = 'wall'; drag.i = +(hit.dataset.wall ?? hit.dataset.lbl); }
  }, sig);

  // move as far along the finger's way as the room stays real, so a fast drag cannot jump through a wall
  const walk = (from, q, apply) => {
    const tryAt = (pt) => { const c = structuredClone(room); apply(c, pt); R.fitNiches(c); return R.roomProblem(c, room) ? null : c; };
    const at = (m) => ({ x: from.x + (q.x - from.x) * m, y: from.y + (q.y - from.y) * m });
    const steps = Math.max(1, Math.ceil(Math.hypot(q.x - from.x, q.y - from.y) / 0.05));
    let ok = null, lo = 0, hi = 1, blocked = false;
    for (let st = 1; st <= steps; st++) {
      const c = tryAt(st === steps ? q : at(st / steps));
      if (c) { ok = c; lo = st / steps; } else { hi = st / steps; blocked = true; break; }
    }
    if (blocked) {
      for (let it = 0; it < 4; it++) { const m = (lo + hi) / 2, c = tryAt(at(m)); if (c) { lo = m; ok = c; } else hi = m; }
      const c = structuredClone(room); apply(c, at(hi)); R.fitNiches(c);
      warn(R.roomProblem(c, room) || 'cross');
    }
    if (ok) take(ok);
  };

  host.addEventListener('pointermove', (e) => {
    if (!drag || e.pointerId !== drag.id || !host.querySelector('.plan-svg')) return;
    e.preventDefault();
    if (!drag.moved && Math.hypot(e.clientX - drag.cx, e.clientY - drag.cy) < 6) return;
    drag.moved = true;
    const p = toMetres(e);
    const snap = (v) => Math.round(v * 20) / 20; // 5 cm
    const box = host.querySelector('.plan-box');
    const tol = (planView.w / Math.max(200, box ? box.clientWidth : 600)) * 12; // ~12 px
    const vs = room.verts, N = vs.length;
    guides = [];
    // line up with the other corners (not the ones that move along)
    const lineUp = (pt, moving, axes) => {
      let gx = null, gy = null;
      vs.forEach((v, i) => {
        if (moving.has(i)) return;
        if (axes.x && Math.abs(v.x - pt.x) < tol && (gx == null || Math.abs(v.x - pt.x) < Math.abs(gx - pt.x))) gx = v.x;
        if (axes.y && Math.abs(v.y - pt.y) < tol && (gy == null || Math.abs(v.y - pt.y) < Math.abs(gy - pt.y))) gy = v.y;
      });
      const q = { x: snap(pt.x), y: snap(pt.y) };
      if (gx != null) { q.x = gx; guides.push({ type: 'v', x: gx }); }
      if (gy != null) { q.y = gy; guides.push({ type: 'h', y: gy }); }
      return q;
    };
    // No wall may end up shorter than the minimum (30 cm). Coordinates where a wall next to the
    // moving corner would be 0 long: within half the minimum the corner snaps onto that line (the
    // wall disappears, which is how a corner is removed); a little further away it is held a full
    // minimum off. Used for every point on the way too, so dragging a corner back never gets stuck.
    const at = (j) => vs[((j % N) + N) % N];
    const minW = R.ROOM_RULES.minWall;
    const snapMin = (pt, cand) => {
      const q = { ...pt }, hits = [];
      for (const ax of ['x', 'y']) {
        for (let pass = 0; pass < 2; pass++) {
          let best = null;
          for (const c of cand[ax]) { const dd = Math.abs(q[ax] - c); if (dd < minW - 1e-6 && (!best || dd < best.dd)) best = { c, dd }; }
          if (!best) break;
          if (best.dd < minW / 2) { q[ax] = best.c; hits.push({ ax, c: best.c }); break; }
          q[ax] = r2(best.c + Math.sign(q[ax] - best.c) * minW);
        }
      }
      return { q, hits };
    };
    const showHits = (hits) => { for (const h of hits) guides.push(h.ax === 'x' ? { type: 'v', x: h.c } : { type: 'h', y: h.c }); };
    if (drag.kind === 'corner') {
      const k = drag.k;
      // corners k-1 and k+1 move along with k on one axis; on the other, and corners k±2 on both, they stay
      const movesOn = (j) => (j === -1 ? (R.isHoriz(room, k - 1) ? 'y' : 'x') : j === 1 ? (R.isHoriz(room, k) ? 'y' : 'x') : null);
      const cand = { x: [], y: [] };
      for (const j of [-2, -1, 1, 2]) for (const ax of ['x', 'y']) if (movesOn(j) !== ax) cand[ax].push(at(k + j)[ax]);
      const sm = snapMin(lineUp(p, new Set([k, (k + 1) % N, (k - 1 + N) % N]), { x: true, y: true }), cand);
      showHits(sm.hits);
      walk({ ...vs[k] }, sm.q, (c, pt) => R.moveCorner(c, k, snapMin(pt, cand).q));
      prefer = k;
    } else if (drag.kind === 'wall') {
      const i = drag.i, hz = R.isHoriz(room, i), a = drag.before.verts[i], ax = hz ? 'y' : 'x';
      const target = hz ? { x: a.x, y: a.y + (p.y - drag.start.y) } : { x: a.x + (p.x - drag.start.x), y: a.y };
      const cand = { x: [], y: [] };
      cand[ax].push(at(i - 1)[ax], at(i + 2)[ax]); // the walls on either side get 0 long here
      const sm = snapMin(lineUp(target, new Set([i, (i + 1) % N]), { x: !hz, y: hz }), cand);
      const q = sm.q;
      showHits(sm.hits);
      if (hz) q.x = vs[i].x; else q.y = vs[i].y;
      walk({ ...vs[i] }, q, (c, pt) => R.moveWall(c, i, snapMin(pt, cand).q[ax]));
      sel = { w: i, n: null };
    } else if (drag.kind === 'niche') {
      const { i, j, d } = drag, q = room.ni[i][j];
      const L = R.wallLen(room, i);
      const s = (p.x - drag.start.x) * d.x + (p.y - drag.start.y) * d.y;
      const list = room.ni[i];
      const lo = j ? list[j - 1].t * L + list[j - 1].w / 2 + R.NICHE.gap + q.w / 2 : R.NICHE.margin + q.w / 2;
      const hi = j < list.length - 1 ? list[j + 1].t * L - list[j + 1].w / 2 - R.NICHE.gap - q.w / 2 : L - R.NICHE.margin - q.w / 2;
      const c = clamp(snap(drag.c0 + s), lo, hi);
      const cp = structuredClone(room);
      cp.ni[i][j].t = c / L;
      const why = R.roomProblem(cp, room);
      if (!why) take(cp); else warn(why);
      sel = { w: i, n: j };
    }
    drawPlan();
  }, sig);

  const endDrag = (e) => {
    if (!drag || (e && e.pointerId !== drag.id)) return;
    const d = drag;
    drag = null; guides = [];
    if (!d.moved) {
      // a tap: select what was tapped
      if (d.kind === 'wall') sel = { w: d.i, n: null };
      else if (d.kind === 'niche') sel = { w: d.i, n: d.j };
      if (d.kind !== 'corner') prefer = null;
      render();
      return;
    }
    const an = anchor();
    R.tidy(room);
    R.fitNiches(room);
    // a wall under 30 cm left at the end (a very shallow step): undo the drag
    const why = R.roomProblem(room);
    if (why) { warn(why, true); take(d.before); R.tidy(room); }
    else remember(d.before);
    prefer = null;
    reselect(an);
    save();
  };
  host.addEventListener('pointerup', endDrag, sig);
  host.addEventListener('pointercancel', endDrag, sig);

  const ro = new ResizeObserver(() => { if (!drag) drawPlan(); });
  render();
  ro.observe(host); // the plan box is rebuilt on every render, so watch the page instead
  return {
    refresh: () => render(),
    close: () => { ro.disconnect(); off.abort(); },
    result,
  };
}
