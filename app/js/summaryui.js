// Step 3 "Kopsavilkums": the design (3D picture with the profile as an inset), its figures,
// production notes, a share link, and the quote request. Nothing is sent anywhere yet: the
// request is copied, to be pasted into an e-mail or a message. Every design is checked by the
// workshop's craftsman before it is made, so the result is a request, not an order.

import { t, num } from './i18n.js';
import { thumbnailSvg } from './editor2d.js';
import { shareLink } from './share.js';
import { esc, ICONS, one } from './ui.js';

const r1 = (v) => Math.round(v * 10) / 10;
// "Zobiņi 20 × 8 mm, Meandrs 25 × 5 mm" for the ornament bands on the design
const ornText = (prof) => (prof.ornaments || []).filter((p) => p.ok)
  .map((p) => `${t('orn.' + p.o.type)} ${t('orn.size', { h: num(r1(p.h)), d: num(r1(p.d)) })}`).join(', ');
const ICON_LINK = '<svg viewBox="0 0 24 24"><path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/></svg>';
const ICON_COPY = '<svg viewBox="0 0 24 24"><rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3"/></svg>';
const ICON_PEN = '<svg viewBox="0 0 24 24"><path d="M4 20l4-1 11-11-3-3L5 16z"/></svg>';
const ICON_PHONE = '<svg viewBox="0 0 24 24"><path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2"/></svg>';
const ICON_SAVE = '<svg viewBox="0 0 24 24"><path d="M5 4h11l3 3v13H5z"/><path d="M8 4v5h7V4M8 20v-6h8v6"/></svg>';

async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch { /* fall back below */ }
  const ta = document.createElement('textarea');
  ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
  document.body.appendChild(ta); ta.select();
  let ok = false;
  try { ok = document.execCommand('copy'); } catch { ok = false; }
  ta.remove();
  return ok;
}

// ctx: { phone, design, prof, warnings, fig, figures, shop, snapshot, req, onEdit, onRoom, onSave, toast }
// req (kept by the caller between visits): { metres, room, name, contact, note }
export async function renderSummary(host, ctx) {
  const { design, prof, warnings, fig, figures, shop, req } = ctx;
  const led = design.mounting.type === 'led';
  const link = await shareLink(design);
  const cur = shop.currency || '€';
  const pieceM = figures.material.length / 1000;

  const order = () => {
    if (req.room && Math.abs(parseFloat(req.metres) - r1(req.room.metres)) < 0.001) {
      const pieces = req.room.pieces;
      return {
        pieces, fromRoom: true,
        blocks: fig && fig.ok ? Math.ceil(pieces / fig.count) : null,
        total: fig && fig.ok && fig.pricePerM != null ? Math.round(pieces * pieceM * fig.pricePerM) : null,
      };
    }
    const o = figures.order(fig, parseFloat(String(req.metres).replace(',', '.')));
    return o ? { ...o, fromRoom: false } : null;
  };
  const orderHtml = () => {
    const o = order();
    if (!o) return `<span class="muted">${t('sum.orderEmpty')}</span>`;
    return `<b>${o.total != null ? `~${o.total} ${cur}` : '—'}</b><small>${t(o.fromRoom ? 'sum.orderRoom' : 'sum.orderLine2', { pieces: o.pieces, len: num(pieceM), blocks: o.blocks ?? '…' })}</small>`;
  };

  const requestText = () => {
    const L = [t('sum.mailIntro'), ''];
    L.push(`${t('stats.height')}: ${num(r1(prof.H))} mm`, `${t('stats.depth')}: ${num(r1(prof.D))} mm`);
    L.push(`${t('sum.mounting')}: ${led ? t('sum.mountLed', { g: num(r1(prof.gap)) }) : t('sum.mountStd')}`);
    if (ornText(prof)) L.push(`${t('orn.title')}: ${ornText(prof)} (${t('orn.separateShort')})`);
    L.push(`${t('sum.material')}: XPS`);
    const o = order();
    if (req.metres) L.push(`${t('sum.metresMail')}: ${String(req.metres).replace('.', ',')} m${o ? ` (${o.pieces} ${t('room.pcs')} · ${o.blocks ?? '?'} ${t('sum.blocksWord')}${o.total != null ? ` · ~${o.total} ${cur}` : ''})` : ''}`);
    if (fig && fig.ok && fig.pricePerM != null) L.push(`${t('fig.price')}: ${t('fig.priceVal', { p: num(fig.pricePerM), c: cur })}`);
    if (req.room && req.room.text) L.push('', req.room.text);
    if (warnings.length) L.push('', t(one(warnings.length) ? 'sum.mailWarningsOne' : 'sum.mailWarnings', { n: warnings.length }), ...warnings.map((w, k) => `${k + 1}. ${t(w.key, w.params)}`));
    if (req.note) L.push('', `${t('sum.note')}: ${req.note}`);
    L.push('', `${t('sum.name')}: ${req.name || ''}`, `${t('sum.contact')}: ${req.contact || ''}`, '', `${t('sum.mailLink')}:`, link);
    return L.join('\n');
  };

  const shot = ctx.snapshot ? ctx.snapshot() : null;
  const cells = [
    [t('stats.height'), `${num(r1(prof.H))} mm`],
    [t('stats.depth'), `${num(r1(prof.D))} mm`],
    [t('sum.mounting'), led ? t('sum.mountLed', { g: num(r1(prof.gap)) }) : t('sum.mountStd')],
    ...(ornText(prof) ? [[t('orn.title'), ornText(prof)]] : []),
    [t('sum.perBlock'), fig && fig.ok ? t('sum.perBlockVal', { n: fig.count, m: num(r1(fig.metresPerBlock)) }) : (fig ? t('fig.noFit') : '…')],
    [t('fig.price'), fig && fig.ok && fig.pricePerM != null ? t('fig.priceVal', { p: num(fig.pricePerM), c: cur }) : '…'],
    [t('sum.material'), 'XPS'],
  ];
  const shortLink = link.replace(/^https?:\/\//, '').replace(/(#d=).*/, '$1…');
  const warnStrip = warnings.length
    ? `<div class="sum-warn">${ICONS.warn}<span>${t(one(warnings.length) ? 'sum.warnOne' : 'sum.warnMany', { n: warnings.length })}</span><button class="link" data-edit>${t('sum.fixMyself')}</button></div>`
    : `<div class="sum-ok">${ICONS.check}<span>${t('sum.statusOk')}</span></div>`;
  const phoneLine = shop.contact && shop.contact.phone ? `<a class="sum-phone" href="tel:${esc(shop.contact.phone.replace(/\s/g, ''))}">${ICON_PHONE}${t('sum.orCall', { phone: esc(shop.contact.phone) })}</a>` : '';

  const left = `<h1>${t('sum.title2')}</h1><p class="lead">${t('sum.lead')}</p>
    <div class="sum-card">
      <div class="sum-shot">${shot ? `<img src="${shot}" alt="${esc(t('sum.shotAlt'))}">` : ''}<span class="sum-inset">${thumbnailSvg(prof)}</span></div>
      <div class="sum-cells">${cells.map(([k, v]) => `<div><span>${k}</span><b>${esc(v)}</b></div>`).join('')}</div>
    </div>
    ${ctx.phone ? `<p class="sum-fine">${t('sum.priceNote')}</p>` : ''}
    ${warnStrip}
    <div class="sum-share"><div><b>${t('sum.shareTitle')}</b><small>${esc(shortLink)} · ${t('sum.shareHint2')}</small></div>
      <button class="btn sec" data-copylink>${ICON_LINK}<span>${t('sum.copyLink')}</span></button></div>
    <button class="btn sec save-btn" data-save>${ICON_SAVE}<span>${t('lib.saveMine')}</span></button>`;

  const form = `<form class="sum-form" onsubmit="return false" autocomplete="on">
    <h2>${t('sum.quoteTitle')}</h2><p class="muted">${t('sum.reply')}</p>
    <div class="f-row"><label for="sumM">${t('sum.metres')}</label><button type="button" class="link" data-room>${ICON_PEN}${t('sum.byRoom')}</button></div>
    <div class="f-metres"><span class="numbox big"><input id="sumM" type="number" name="metres" min="0" step="0.1" inputmode="decimal" value="${esc(req.metres || '')}" placeholder="${esc(t('sum.metresPh'))}"><span class="unit">m</span></span>
      <div class="f-order" id="sumOrder">${orderHtml()}</div></div>
    <label class="f"><span>${t('sum.name')}</span><input name="name" autocomplete="name" value="${esc(req.name || '')}"></label>
    <label class="f"><span>${t('sum.contact')}</span><input name="contact" autocomplete="tel" value="${esc(req.contact || '')}" placeholder="${esc(t('sum.contactPh'))}"></label>
    <label class="f"><span>${t('sum.note')}</span><textarea name="note" rows="3" placeholder="${esc(t('sum.notePh'))}">${esc(req.note || '')}</textarea></label>
    <div class="sum-check">${ICONS.wrench}<span>${t('sum.checkNote')}</span></div>
    ${ctx.phone ? '' : `<button type="button" class="btn primary big wide" data-copyreq>${ICON_COPY}<span>${t('sum.copyRequest')}</span></button>`}
    <p class="sum-fine">${t('sum.copyHint2')}</p>
    ${phoneLine}
  </form>`;

  host.innerHTML = ctx.phone
    ? `<div class="page-in sum phone">${left}<div class="sum-sep"></div>${form}
        <div class="sticky-foot"><button class="btn primary big wide" data-copyreq>${ICON_COPY}<span>${t('sum.copyRequest')}</span></button></div></div>`
    : `<div class="sum-grid"><section class="sum-left">${left}</section><section class="sum-right card-plain">${form}</section></div>`;

  host.oninput = (e) => {
    const n = e.target.name;
    if (!n) return;
    req[n] = e.target.value;
    if (n === 'metres') { if (req.room && Math.abs(parseFloat(req.metres) - r1(req.room.metres)) > 0.001) req.room = null; host.querySelector('#sumOrder').innerHTML = orderHtml(); }
  };
  host.onclick = async (e) => {
    if (e.target.closest('[data-edit]')) { ctx.onEdit(); return; }
    if (e.target.closest('[data-room]')) { ctx.onRoom(); return; }
    if (e.target.closest('[data-save]')) { ctx.onSave(); return; }
    if (e.target.closest('[data-copylink]')) { ctx.toast((await copyText(link)) ? t('sum.linkCopied') : link); return; }
    if (e.target.closest('[data-copyreq]')) { ctx.toast((await copyText(requestText())) ? t('sum.requestCopied') : t('sum.copyFailed')); }
  };
  return { requestText };
}
