// Start page: three ways to begin, "Mani dizaini" (designs saved with a name), the catalogue
// and the full list of saved designs. Rendered as a page under the top bar.

import { t } from './i18n.js';
import { TEMPLATES, designFromTemplate } from './templates.js';
import { computeProfile } from './profile.js';
import { thumbnailSvg } from './editor2d.js';
import { round } from './geometry.js';
import { esc, ICONS } from './ui.js';

const PIC_PHOTO = `<svg viewBox="0 0 220 150" class="start-ill"><g transform="rotate(-4 110 75)"><rect x="38" y="14" width="144" height="122" rx="4" fill="#fff" stroke="#d9d2c6"/>
  <path d="M58 30V118M58 30H168" stroke="#857a6e" stroke-width="1.6" fill="none"/>
  <path d="M60 112c22-2 22-20 40-30s18-34 40-40 18-6 26-10" stroke="#1B1916" stroke-width="2" fill="none" stroke-dasharray="4 4"/>
  <circle cx="58" cy="30" r="8" fill="#1D5FD1"/><text x="58" y="34" font-size="10" fill="#fff" text-anchor="middle" font-weight="700">1</text>
  <circle cx="58" cy="114" r="8" fill="#1D5FD1"/><text x="58" y="118" font-size="10" fill="#fff" text-anchor="middle" font-weight="700">2</text>
  <circle cx="166" cy="30" r="8" fill="#1D5FD1"/><text x="166" y="34" font-size="10" fill="#fff" text-anchor="middle" font-weight="700">3</text></g>
  <rect x="150" y="98" width="40" height="34" rx="9" fill="#1B1916"/><path d="M161 109h4l2-3h6l2 3h4v13h-18z" fill="none" stroke="#fff" stroke-width="1.6"/><circle cx="170" cy="116" r="3.5" fill="none" stroke="#fff" stroke-width="1.6"/></svg>`;

const PIC_DRAW = `<svg viewBox="0 0 220 150" class="start-ill"><defs><pattern id="sg" width="12" height="12" patternUnits="userSpaceOnUse"><path d="M12 0H0V12" fill="none" stroke="#ece6dc"/></pattern></defs>
  <rect x="30" y="8" width="160" height="134" fill="url(#sg)"/><path d="M52 138V26H188" fill="none" stroke="#857a6e" stroke-width="1.6"/>
  <path d="M52 124c14 0 18-14 26-26s18-26 34-34 26-6 40-26" fill="none" stroke="#1B1916" stroke-width="3" stroke-linecap="round"/>
  <g transform="translate(150 26) rotate(40)"><rect x="-5" y="-22" width="10" height="34" rx="2" fill="#E9B44C" stroke="#1B1916" stroke-width="1.6"/><path d="M-5 12l5 9 5-9" fill="#F6E2B5" stroke="#1B1916" stroke-width="1.6"/></g></svg>`;

function thumbs() {
  return ['vk14', 'vk21', 'vk24'].map((id) => {
    const p = computeProfile(designFromTemplate(id));
    return `<span class="mini-tpl"><span class="mini-pic">${thumbnailSvg(p)}</span><small>${esc(t(`tpl.${id}.name`))}</small></span>`;
  }).join('');
}

function designRow(it) {
  const p = computeProfile(it.design);
  const led = it.design.mounting && it.design.mounting.type === 'led';
  return `<button class="my-row" data-lib="${esc(it.id)}">
    <span class="my-pic">${thumbnailSvg(p)}</span>
    <span class="my-txt"><b>${esc(it.name)}</b><small>${t('gallery.size', { h: round(p.H, 0), d: round(p.D, 0) })}${led ? ' · LED' : ''}</small></span>
    <span class="my-chev">${ICONS.chev}</span></button>`;
}

// opts: { phone, library: [...], hasCurrent, onCatalog, onPhoto, onDraw, onOpen(id), onAll, onContinue }
export function renderStart(host, opts) {
  const lib = opts.library;
  const phone = opts.phone;
  const cards = phone
    ? `<div class="start-list">
        <button class="start-card row" data-go="catalog"><span class="sc-ico">${thumbnailSvg(computeProfile(designFromTemplate('vk21')))}</span><span class="sc-txt"><b>${t('start.catalog')}</b><small>${t('start.catalogHintPhone')}</small></span>${ICONS.chev}</button>
        <button class="start-card row" data-go="photo"><span class="sc-ico ico"><svg viewBox="0 0 24 24"><path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/></svg></span><span class="sc-txt"><b>${t('sketch.photo')}</b><small>${t('start.photoHintPhone')}</small></span>${ICONS.chev}</button>
        <button class="start-card row" data-go="draw"><span class="sc-ico ico"><svg viewBox="0 0 24 24"><path d="M4 20l4-1 11-11-3-3L5 16z"/><path d="M14 6l3 3"/></svg></span><span class="sc-txt"><b>${t('sketch.draw')}</b><small>${t('start.drawHintPhone')}</small></span>${ICONS.chev}</button>
      </div>`
    : `<div class="start-cards">
        <button class="start-card" data-go="catalog"><span class="sc-pic"><span class="sc-badge"><svg viewBox="0 0 24 24"><path d="M4 20l4-1 11-11-3-3L5 16z"/></svg>${t('start.badge')}</span><span class="mini-tpls">${thumbs()}</span></span>
          <span class="sc-body"><b>${t('start.catalog')}</b><small>${t('start.catalogHint')}</small><span class="sc-go">${t('start.go')}${ICONS.arrow}</span></span></button>
        <button class="start-card" data-go="photo"><span class="sc-pic">${PIC_PHOTO}</span>
          <span class="sc-body"><b>${t('sketch.photo')}</b><small>${t('start.photoHint')}</small><span class="sc-go">${t('start.go')}${ICONS.arrow}</span></span></button>
        <button class="start-card" data-go="draw"><span class="sc-pic">${PIC_DRAW}</span>
          <span class="sc-body"><b>${t('sketch.draw')}</b><small>${t('start.drawHint')}</small><span class="sc-go">${t('start.go')}${ICONS.arrow}</span></span></button>
      </div>`;
  const mine = lib.length
    ? `<div class="my-head"><h3>${t('start.mine')}</h3><span class="my-lead">${t('start.mineLead')}</span>${lib.length > (phone ? 2 : 3) ? `<button class="link" data-go="all">${t('start.all', { n: lib.length })}${ICONS.arrow}</button>` : ''}</div>
       <div class="my-grid">${lib.slice(0, phone ? 2 : 3).map(designRow).join('')}</div>`
    : '';
  const imp = `<button class="start-import" data-go="import">
      <span class="si-ico"><svg viewBox="0 0 24 24"><path d="M12 15V4M7 10l5 5 5-5M4 19h16"/></svg></span>
      <span class="si-txt"><b>${t('start.import')}</b><small>${t(phone ? 'start.importHintPhone' : 'start.importHint')}</small></span>${ICONS.chev}</button>`;
  const cont = opts.hasCurrent ? `<button class="continue" data-go="continue">${t('start.continue')}${ICONS.arrow}</button>` : '';
  const steps = phone ? '' : `<ol class="how">
      <li><span>1</span><div><b>${t('step.forma')}</b><small>${t('start.how1')}</small></div></li>
      <li><span>2</span><div><b>${t('step.telpa')}</b><small>${t('start.how2')}</small></div></li>
      <li><span>3</span><div><b>${t('step.kops')}</b><small>${t('start.how3')}</small></div></li></ol>`;
  host.innerHTML = `<div class="page-in start">
    <h1>${t('start.title')}</h1><p class="lead">${t(phone ? 'start.leadPhone' : 'start.lead')}</p>
    ${cards}${imp}${cont}${mine}${steps}</div>`;
  host.onclick = (e) => {
    const b = e.target.closest('[data-go],[data-lib]');
    if (!b) return;
    if (b.dataset.lib) { opts.onOpen(b.dataset.lib); return; }
    const g = b.dataset.go;
    if (g === 'catalog') opts.onCatalog();
    else if (g === 'photo') opts.onPhoto();
    else if (g === 'draw') opts.onDraw();
    else if (g === 'all') opts.onAll();
    else if (g === 'continue') opts.onContinue();
    else if (g === 'import') opts.onImport();
  };
}

// opts: { onPick(id), onBack }
export function renderCatalog(host, opts) {
  const card = (tpl) => {
    const d = designFromTemplate(tpl.id);
    const p = computeProfile(d);
    return `<button class="tpl" data-id="${tpl.id}">
      <span class="tpl-pic">${thumbnailSvg(p)}${d.mounting.type === 'led' ? '<span class="badge">LED</span>' : ''}</span>
      <span class="tpl-meta"><b>${t(`tpl.${tpl.id}.name`)}</b><span class="tpl-size">${t('gallery.size', { h: round(p.H, 0), d: round(p.D, 0) })}</span>
      <small>${t(`tpl.${tpl.id}.desc`)}</small></span></button>`;
  };
  host.innerHTML = `<div class="page-in">
    <button class="link-back" data-back>${ICONS.back}${t('start.back')}</button>
    <h1>${t('gallery.title')}</h1><p class="lead">${t('gallery.lead')}</p>
    <h4 class="grp">${t('gallery.catalog')}</h4><div class="tpl-grid">${TEMPLATES.filter((x) => x.group === 'catalog').map(card).join('')}</div>
    <h4 class="grp">${t('gallery.ideas')}</h4><div class="tpl-grid">${TEMPLATES.filter((x) => x.group === 'ideas').map(card).join('')}</div></div>`;
  host.onclick = (e) => {
    if (e.target.closest('[data-back]')) { opts.onBack(); return; }
    const b = e.target.closest('[data-id]');
    if (b) opts.onPick(b.dataset.id);
  };
}

// opts: { library, onOpen(id), onDelete(id), onBack }
export function renderAllDesigns(host, opts) {
  const lib = opts.library;
  host.innerHTML = `<div class="page-in">
    <button class="link-back" data-back>${ICONS.back}${t('start.back')}</button>
    <h1>${t('start.mine')}</h1><p class="lead">${t('start.mineLead')}</p>
    ${lib.length ? `<div class="my-grid all">${lib.map((it) => `<div class="my-cell">${designRow(it)}<button class="sq danger" data-del="${esc(it.id)}" title="${esc(t('lib.delete'))}" aria-label="${esc(t('lib.delete'))}">${ICONS.del}</button></div>`).join('')}</div>`
      : `<p class="hint">${t('start.mineEmpty')}</p>`}</div>`;
  host.onclick = (e) => {
    if (e.target.closest('[data-back]')) { opts.onBack(); return; }
    const del = e.target.closest('[data-del]');
    if (del) { opts.onDelete(del.dataset.del); return; }
    const b = e.target.closest('[data-lib]');
    if (b) opts.onOpen(b.dataset.lib);
  };
}
