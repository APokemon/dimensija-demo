// Step 2 "Montāža": how the cornice is fixed (standard, curtain rail, LED) and the LED settings,
// next to the large 3D view. Ends with the choice: work out a room, or go straight to the request.

import { t } from './i18n.js';
import { esc, ICONS, MOUNT_PICS, sliderRow } from './ui.js';
import { round } from './geometry.js';

export const mountTypeOf = (d) => (['led', 'curtain'].includes(d.mounting.type) ? d.mounting.type : 'standard');

export function mountCardsHtml(ty, list = false) {
  const card = (k) => `<button class="mount-card ${k === ty ? 'on' : ''}" data-mount="${k}" role="radio" aria-checked="${k === ty}">
    ${MOUNT_PICS[k]}<span><b>${t('mount.' + k)}</b><small>${t('mount.' + k + 'Hint')}</small></span></button>`;
  return `<div class="mount-cards ${list ? 'list' : 'three'}" role="radiogroup" aria-label="${esc(t('mount.title'))}">${card('standard')}${card('curtain')}${card('led')}</div>`;
}

// ctx: { phone, limits, getDesign, getProfile, onMount(type), onGap(mm, commit), onRoom, onRequest }
export function renderMountPanel(host, ctx) {
  const d = ctx.getDesign(), prof = ctx.getProfile(), L = ctx.limits;
  const ty = mountTypeOf(d);
  const gap = d.mounting.ledGap ?? prof.gap;
  const led = ty === 'led'
    ? `<div class="mp-led"><p class="sp-hint">${t('led.text')}</p>
        ${sliderRow({ id: 'mgap', label: t('panel.ledGap'), path: 'mounting.ledGap', min: 0, max: L.led.gapMaxMm, step: 1, nmin: 0, nmax: L.led.gapMaxMm, value: gap })}
        <p class="hint">${t('led.gapAuto')}</p></div>`
    : '';
  const go = `<div class="mp-go">
      <button class="btn sec wide big" data-go="room">${t('mount.toRoom')}</button>
      <button class="btn primary wide big" data-go="request"><span>${t('mount.toRequest')}</span>${ICONS.arrow}</button></div>`;
  host.innerHTML = `<div class="mp-head">${ctx.phone ? '' : `<h2 class="sp-title">${t('mount.title')}</h2>`}<p class="sp-hint">${t('mount.stepHint')}</p></div>
    <div class="mp-body">${mountCardsHtml(ty, !ctx.phone)}${led}</div>
    ${ctx.phone ? '' : `<div class="mp-foot"><p class="hint">${t('mount.roomOpt')}</p>${go}</div>`}`;
  host.onclick = (e) => {
    const m = e.target.closest('[data-mount]');
    if (m) { ctx.onMount(m.dataset.mount); return; }
    const g = e.target.closest('[data-go]');
    if (g) { if (g.dataset.go === 'room') ctx.onRoom(); else ctx.onRequest(); }
  };
  host.oninput = (e) => {
    const inp = e.target;
    if (inp.type !== 'range') return;
    const v = parseFloat(inp.value);
    if (!isFinite(v)) return;
    ctx.onGap(v, false);
    const twin = host.querySelector('#n-mgap');
    if (twin) twin.value = round(v, 1);
  };
  host.onchange = (e) => {
    const inp = e.target;
    if (!inp.dataset.path) return;
    const v = parseFloat(String(inp.value).replace(',', '.'));
    if (!isFinite(v)) return;
    ctx.onGap(Math.min(+inp.max, Math.max(+inp.min, v)), true);
  };
}

// Keep the slider in step with the design while it is being dragged (no re-render).
export function syncMountPanel(host, gap) {
  for (const id of ['#r-mgap', '#n-mgap']) {
    const inp = host.querySelector(id);
    if (inp && inp !== document.activeElement) inp.value = round(gap, id === '#r-mgap' ? 2 : 1);
  }
}

// Phone: the two buttons that end the step sit in the fixed bar at the bottom.
export function phoneGoHtml() {
  // phone, bottom bar of "3D apskate": back to the shape, the summary (request) in the middle, the room calculator (next step) on the right
  return `<div class="mp-go three">
    <button class="btn sec big mp-back" data-go="forma" aria-label="${t('step.forma')}">${ICONS.back}</button>
    <button class="btn sec big" data-go="request"><span>${t('step.kops')}</span></button>
    <button class="btn primary big" data-go="room"><span>${t('mount.toRoom')}</span>${ICONS.arrow}</button></div>`;
}
