import { loadLang, t, num } from './i18n.js';
import { Store, loadPrefs, savePrefs } from './state.js';
import { designFromTemplate, TEMPLATES } from './templates.js';
import { readProfileFile } from './importprof.js';
import { openImport } from './importui.js';
import { listLibrary, saveToLibrary, removeFromLibrary, getFromLibrary } from './library.js';
import { computeProfile, setProfileLimits, mountType } from './profile.js';
import { shapeMetrics, breaksLimits, limitSpot } from './validate.js';
import { Editor2D } from './editor2d.js';
import { View3D } from './view3d.js';
import * as FE from './freeedit.js';
import { buildFace, scaleElements } from './blocks.js';
import { toSimpleDesign, compareSvg } from './modeswitch.js';
import { applyPhoneFontScale } from './phonefont.js';
import { anchorsToFree } from './ornaments.js';
import { openDrawPad } from './drawpad.js';
import { pickImageFile, loadImage, openCalibration } from './sketchui.js';
import { openExport } from './exportui.js';
import { makeFigures } from './figures.js';
import { renderSummary } from './summaryui.js';
import { openRoomPage } from './roomui.js';
import { renderStart, renderCatalog, renderAllDesigns } from './startui.js';
import { renderMountPanel, syncMountPanel, phoneGoHtml } from './mountui.js';
import { designCodeFromHash, decodeDesign } from './share.js';
import {
  SidePanel, renderStats,
  render3DControls, renderScenePicker, confirmModal, promptModal, esc, ICONS,
} from './ui.js';

const $ = (s) => document.querySelector(s);

const TOOL_ICONS = {
  select: '<svg viewBox="0 0 24 24"><path d="M6 4l12 7-5.5 1.5L10 18z"/></svg>',
  add: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="3"/><path d="M12 3v4M12 17v4M3 12h4M17 12h4"/></svg>',
  measure: '<svg viewBox="0 0 24 24"><path d="M3 17L17 3l4 4L7 21z"/><path d="M7 13l2 2M10 10l2 2M13 7l2 2"/></svg>',
  import: '<svg viewBox="0 0 24 24"><path d="M12 15V4M7 10l5 5 5-5M4 19h16"/></svg>',
  swap: '<svg viewBox="0 0 24 24"><path d="M12 3v18"/><path d="M8 7L4 12l4 5V7zM16 7l4 5-4 5V7z"/></svg>',
  stretch: '<svg viewBox="0 0 24 24"><path d="M12 3v18M8 8l-4 4 4 4M16 8l4 4-4 4"/></svg>',
  save: '<svg viewBox="0 0 24 24"><path d="M5 4h11l3 3v13H5z"/><path d="M8 4v5h7V4M8 20v-6h8v6"/></svg>',
};
const FS_ON = '<svg viewBox="0 0 24 24"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/></svg>';
const FS_OFF = '<svg viewBox="0 0 24 24"><path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5"/></svg>';

async function main() {
  await loadLang('lv');
  const limits = await (await fetch('../config/limits.json')).json();
  setProfileLimits(limits);
  const production = await (await fetch('../config/production.json')).json();
  const shop = await (await fetch('../config/shop.json')).json();
  const figures = makeFigures(production, shop);
  const pieceM = production.materials[0].length / 1000;
  document.title = `${t('app.title')} · ${t('app.brand')}`;

  // Layout: forced by ?layout=phone|desktop, otherwise by screen width.
  const params = new URLSearchParams(location.search);
  const forced = params.get('layout');
  const mq = window.matchMedia('(max-width: 760px)');
  const isPhone = () => (forced ? forced === 'phone' : mq.matches);
  const applyLayout = () => {
    document.body.classList.toggle('layout-phone', isPhone());
    document.body.classList.toggle('layout-desktop', !isPhone());
  };
  // phone: the shape screen fills exactly the space under the top bars (drawing stays in view)
  const measureChrome = () => {
    const h = (document.querySelector('.topbar')?.offsetHeight || 0) + (document.querySelector('#stepsBar')?.offsetHeight || 0);
    document.documentElement.style.setProperty('--chrome', h + 'px');
  };
  window.addEventListener('resize', measureChrome);
  applyLayout();
  applyPhoneFontScale(); // phone: all text a third smaller

  const saved = Store.loadSaved();
  // a shared link (#d=...) opens that design directly
  const sharedCode = designCodeFromHash();
  const shared = sharedCode ? await decodeDesign(sharedCode) : null;
  if (sharedCode) history.replaceState(null, '', location.pathname + location.search);
  const store = new Store(shared || saved || designFromTemplate('vk21'));
  const prefs = loadPrefs();
  store.ui = { selEl: -1, sel: null, snap: true, paletteOpen: false, ornOpen: false, multi: [], selOrn: -1, ornPalOpen: false };

  let prof = computeProfile(store.design);
  const warnings = []; // production checks are not shown: the editor keeps to the limits itself
  let metrics = shapeMetrics(prof);
  let guardProf = null;
  // Refuse edits that take the shape past a limit (PROJEKTS.md J1-J5); the control just stops.
  // The last refusal (why and where), for a short hint on the drawing or a message.
  let lastRefusal = null;
  const limitText = (why) => t('limit.' + why, { a: limits.minOuterAngleDeg, r: limits.minRadiusConvexMm, ri: limits.minRadiusConcaveMm, l: limits.minLipMm, hmin: limits.heightMm.min, hmax: limits.heightMm.max, dmin: limits.depthMm.min, dmax: limits.depthMm.max });
  store.guard = (d) => {
    const p = computeProfile(d);
    const m1 = shapeMetrics(p);
    const why = breaksLimits(metrics, m1, limits);
    if (why) { lastRefusal = { why, at: limitSpot(why, m1), text: limitText(why) }; return false; }
    guardProf = p;
    return true;
  };
  // a typed value or a slider step that is refused says why (at most every 1.5 s)
  let refuseToastAt = 0;
  store.onRefuse = () => {
    if (!lastRefusal || performance.now() - refuseToastAt < 1500) return;
    refuseToastAt = performance.now();
    toast(lastRefusal.text, 2600);
  };
  const getProfile = () => prof;
  let view3dReady = false;

  // ---- static labels ----
  if (params.get('back')) {
    const bl = $('#backLink');
    bl.hidden = false;
    bl.title = t('top.back');
    bl.setAttribute('aria-label', t('top.back'));
    bl.querySelector('span').textContent = t('top.backShort');
  }
  $('#brandName').textContent = t('app.brand');
  $('#brandSub').textContent = t('app.title');
  const label = (id, key) => { const b = $(id); b.title = t(key); b.setAttribute('aria-label', t(key)); };
  label('#btnUndo', 'top.undo'); label('#btnRedo', 'top.redo'); label('#btnMenu', 'menu.title');
  label('#btnZoomOut', 'view.zoomOut'); label('#btnZoomIn', 'view.zoomIn'); label('#btnFit', 'view.fit');
  label('#btnFull2d', 'view.full2d'); label('#btnFull3d', '3d.full'); label('#btnFullPhone', 'view.fullPhone');
  $('#btnDone span').textContent = t('top.done');
  $('#btnDone').title = t('top.doneTitle');
  $('#tab2d').textContent = t('tabs.2d');
  $('#tab3d').textContent = t('tabs.3d');
  $('#title2d').textContent = t('tabs.2d');
  $('#hint2d').textContent = t('view.hint2d');
  $('#title3d').textContent = t('tabs.3d');
  $('#hint3d').textContent = t('3d.hintShort');
  $('#mfgLabel').textContent = t('free.mfg');
  $('#cmpLabel').textContent = t('free.compare');
  const phoneNextHtml = `<button class="btn primary sheet-next" data-go="montaza"><span>${t('step.next')}</span>${ICONS.arrow}</button>`;

  // ---- phone: a short card in the middle after a profile is made from a sketch ----
  let tipT = 0;
  const showTips = () => {
    let el = $('#tipCard');
    if (!el) { el = document.createElement('div'); el.id = 'tipCard'; el.className = 'tip-card'; document.body.appendChild(el); }
    el.innerHTML = `<b>${t('tip.title')}</b><ol><li>${t('tip.edit')}</li><li>${t('tip.3d')}</li><li>${t('tip.pc')}</li></ol><button class="btn sm">${t('tip.ok')}</button>`;
    el.hidden = false;
    const hide = () => { el.hidden = true; clearTimeout(tipT); document.removeEventListener('pointerdown', hide, true); };
    clearTimeout(tipT); tipT = setTimeout(hide, 8000);
    setTimeout(() => document.addEventListener('pointerdown', hide, true), 50);
  };
  const doneMessage = (alt) => { if (isPhone()) showTips(); else toast((alt && alt.note) || t('sketch.done'), alt && alt.note ? 5200 : undefined); };

  // ---- toast ----
  let toastT = 0;
  const toast = (text, ms = 3200) => {
    const el = $('#toast');
    el.textContent = text; el.hidden = false;
    el.classList.remove('on'); void el.offsetWidth; el.classList.add('on');
    clearTimeout(toastT); toastT = setTimeout(() => { el.classList.remove('on'); el.hidden = true; }, ms);
  };

  // ---- 2D editor and 3D view ----
  const onDimEdit = (axis, val) => store.update((d) => {
    if (axis === 'gap') { d.mounting.ledGap = Math.min(limits.led.gapMaxMm, Math.max(0, val)); return; }
    const v = Math.min(500, Math.max(10, val));
    if (d.mode === 'block') d.blocks = scaleElements(d.blocks, axis, v);
    else FE.scaleFace(d.face, axis, v);
  }, { reason: 'value' });

  const editor = new Editor2D($('#editorHost'), store, getProfile, {
    getRefusal: () => lastRefusal,
    onSelect: (why) => {
      const openSheet = () => { if (!store.ui.sheetOpen) store.ui.sheetOpenedAt = performance.now(); store.ui.sheetOpen = true; };
      if (isPhone() && why === 'el') { store.ui.ornOpen = false; openSheet(); }
      if (isPhone() && why === 'clear') store.ui.sheetOpen = false; // a tap on empty space closes the panel
      if (why === 'orn') { store.ui.ornOpen = true; if (isPhone()) openSheet(); }
      if (isPhone() && why === 'sel' && store.design.mode === 'free') openSheet();
      side.render();
      if (why === 'orn' && !isPhone()) requestAnimationFrame(() => $('#side .orn-item.sel')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }));
      if (why === 'el' && !isPhone()) side.reveal(store.ui.selEl);
      if (store.design.mode === 'free') renderExpertTools();
    },
    canEditFree: () => true, // expert editing works on the phone too (experiment, 2026-12-06)
    onDimEdit,
  });
  const view = new View3D($('#view3dHost'));
  if (!view.ok) $('#view3dHost').textContent = t('3d.noWebgl');

  // ---- expert mode state ----
  let compareSel = '', beforeFree = null, freeAt = null, importRef = null;
  editor.overlay.mfg = false;
  editor.overlay.minT = limits.minThicknessMm;
  editor.overlay.minR = limits.minRadiusConvexMm;

  const side = new SidePanel($('#side'), store, {
    limits, getProfile, isPhone, toast,
    onSelect: () => { editor.render(); },
    onMode: (m) => (m === 'expert' ? convertToFree() : backToSimple()),
    onNext: () => setView('montaza'),
    onPrefs: (p) => { Object.assign(prefs, p); savePrefs(prefs); },
    onTool: (name) => { if (name === 'zoomsel') editor.zoomToSelection(); },
  });

  // ---- views and steps ----
  const STEP_OF = { forma: 0, montaza: 1, telpa: 2, kops: 3 };
  let viewName = 'start', startSub = 'home';
  const renderSteps = () => {
    const cur = STEP_OF[viewName] ?? -1;
    const keys = ['forma', 'montaza', 'telpa', 'kops'];
    $('#steps').innerHTML = keys.map((k, i) => `${i ? '<span class="st-line"></span>' : ''}<button class="st ${i === cur ? 'cur' : i < cur ? 'done' : ''}" data-step="${k}" ${i === cur ? 'aria-current="step"' : ''}>
      <span class="st-dot">${i < cur ? '<svg viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>' : i + 1}</span>${t('step.' + k)}</button>`).join('');
    $('#stepsBar').innerHTML = keys.map((k, i) => `<button class="sb ${i === cur ? 'cur' : i < cur ? 'done' : ''}" data-step="${k}"><i></i><span>${i + 1}. ${t('step.' + k)}</span></button>`).join('');
  };
  const onStepClick = (e) => { const b = e.target.closest('[data-step]'); if (b) setView(b.dataset.step); };
  $('#steps').addEventListener('click', onStepClick);
  $('#stepsBar').addEventListener('click', onStepClick);

  let roomPage = null;
  const req = { metres: '', room: null, name: '', contact: '', note: '' };

  const setView = (name, sub) => {
    if (roomPage) { roomPage.close(); roomPage = null; }
    viewName = name;
    if (sub) startSub = sub;
    closeMenu(); closePop();
    if (document.body.classList.contains('full2d')) setFull2d(false);
    if (document.body.classList.contains('full3d')) setFull3d(false);
    document.body.dataset.view = name;
    const shape = name === 'forma' || name === 'montaza';
    $('#viewForma').hidden = !shape;
    if (name !== 'forma') document.body.classList.remove('part-open', 'sheet-closed');
    $('#viewStart').hidden = name !== 'start';
    $('#viewRoom').hidden = name !== 'telpa';
    $('#viewSummary').hidden = name !== 'kops';
    renderSteps();
    if (name === 'start') showStart(startSub);
    if (shape) {
      measureChrome();
      requestAnimationFrame(() => { editor.onResize(); view.resize(); if (!view3dReady || name === 'montaza') { view.resetView(); view3dReady = true; } });
    }
    if (name === 'forma') side.render();
    renderExpertTools();
    renderMount();
    renderPhoneNext();
    update3DControls();
    if (name === 'telpa') {
      fig = figures.compute(prof);
      roomPage = openRoomPage($('#viewRoom'), {
        phone: isPhone(), getFig: () => fig, pieceM, currency: shop.currency || '€', toast, mount: mountType(store.design),
        onBack: () => setView('montaza'),
        onSkip: () => setView('kops'),
        onUse: (res) => {
          req.room = res;
          req.metres = String(Math.round(res.metres * 10) / 10);
          setView('kops');
          toast(t('room.used', { n: res.pieces }));
        },
      });
    }
    if (name === 'kops') showSummary();
    window.scrollTo(0, 0);
    for (const id of ['#viewStart', '#viewRoom', '#viewSummary']) $(id).scrollTop = 0;
  };

  // ---- start page ----
  const showStart = (sub = 'home') => {
    startSub = sub;
    const host = $('#viewStart');
    const openLib = (id) => { const it = getFromLibrary(id); if (!it) return; setRef(null); applyDesign(it.design); setView('forma'); toast(t('lib.opened', { name: it.name })); };
    if (sub === 'catalog') {
      renderCatalog(host, {
        onPick: (id) => { setRef(null); applyDesign(designFromTemplate(id)); setView('forma'); },
        onBack: () => showStart('home'),
      });
    } else if (sub === 'all') {
      renderAllDesigns(host, {
        library: listLibrary(), onOpen: openLib, onBack: () => showStart('home'),
        onDelete: async (id) => {
          const it = getFromLibrary(id);
          if (it && await confirmModal($('#modal'), t('lib.confirmDelete', { name: it.name }), t('lib.delete'), t('gallery.close'))) { removeFromLibrary(id); showStart('all'); }
        },
      });
    } else {
      renderStart(host, {
        phone: isPhone(), library: listLibrary(), hasCurrent: !!saved || store.canUndo(),
        onCatalog: () => showStart('catalog'),
        onPhoto: () => startFromPhoto(),
        onDraw: () => startDrawing(null),
        onOpen: openLib,
        onAll: () => showStart('all'),
        onContinue: () => setView('forma'),
        onImport: () => startImport(),
      });
    }
    host.scrollTop = 0;
  };

  // ---- summary page ----
  const showSummary = () => {
    fig = figures.compute(prof);
    renderSummary($('#viewSummary'), {
      phone: isPhone(), design: store.design, prof, warnings, fig, figures, shop, req, toast,
      snapshot: view.ok ? () => view.snapshot(isPhone() ? 720 : 1100, isPhone() ? 520 : 600) : null,
      onEdit: () => setView('forma'),
      onRoom: () => setView('telpa'),
      onSave: () => saveMine(),
    });
  };

  // ---- the ⋯ menu ----
  const menu = $('#menu');
  const closeMenu = () => { menu.hidden = true; $('#btnMenu').setAttribute('aria-expanded', 'false'); };
  const openMenu = () => {
    const items = [
      ['new', ICONS.plus, t('menu.new')],
      ['save', TOOL_ICONS.save, t('lib.saveMine')],
      ['mine', ICONS.dup, t('menu.mine')],
      ...(isPhone() && viewName === 'forma' ? [['mode', ICONS.bolt, t(store.design.mode === 'free' ? 'menu.toSimple' : 'menu.toExpert')]] : []),
      ['-', '', t('menu.workshop')],
      ['files', TOOL_ICONS.import, t('menu.files')],
      ...(isPhone() ? [] : [['import', TOOL_ICONS.import, t('menu.import')]]),
    ];
    menu.innerHTML = items.map(([k, ic, txt]) => (k === '-' ? `<div class="menu-sep">${txt}</div>` : `<button role="menuitem" data-m="${k}">${ic}<span>${txt}</span></button>`)).join('');
    menu.hidden = false;
    $('#btnMenu').setAttribute('aria-expanded', 'true');
  };
  $('#btnMenu').addEventListener('click', (e) => { e.stopPropagation(); menu.hidden ? openMenu() : closeMenu(); });
  menu.addEventListener('click', (e) => {
    const b = e.target.closest('[data-m]');
    if (!b) return;
    closeMenu();
    const m = b.dataset.m;
    if (m === 'new') setView('start', 'home');
    if (m === 'save') saveMine();
    if (m === 'mine') setView('start', 'all');
    if (m === 'files') { prof = computeProfile(store.design); openExport($('#modal'), { prof, cfg: production }); }
    if (m === 'import') startImport();
    if (m === 'mode') { if (store.design.mode === 'free') backToSimple(); else convertToFree(); }
  });
  document.addEventListener('click', (e) => { if (!menu.hidden && !menu.contains(e.target)) closeMenu(); });

  const saveMine = async () => {
    const name0 = t('lib.defaultName', { h: Math.round(prof.H), d: Math.round(prof.D) });
    const nm = await promptModal($('#modal'), t('lib.ask'), name0, t('lib.save'), t('gallery.close'));
    if (nm) toast(saveToLibrary(nm, store.design) ? t('lib.saved', { name: nm }) : t('lib.failed'));
  };

  // ---- production check: not shown any more (PROJEKTS.md: production info stays out of the way) ----
  const pop = $('#checkPop');
  const closePop = () => { pop.hidden = true; };
  const showCheck = () => {
    $('#chip2d').hidden = true;
    $('#chipPhone').hidden = true;
    $('#checkPane').hidden = true;
    closePop();
  };

  // ---- 3D controls ----
  const update3DControls = () => render3DControls($('#controls3d'), prefs, mountType(store.design), (p, action) => {
    if (action === 'reset') { view.resetView(); return; }
    Object.assign(prefs, p);
    savePrefs(prefs);
    view.setPrefs(prefs);
    update3DControls();
  }, { full: viewName === 'montaza' });

  // ---- step 2: mounting next to the large 3D view ----
  const setMount = (type) => store.update((d) => { d.mounting.type = type; if (type === 'led') d.mounting.ledGap = null; });
  const renderMount = () => {
    const desk = $('#mountWrap'), ph = $('#mountHost');
    if (viewName !== 'montaza') { desk.innerHTML = ''; ph.innerHTML = ''; return; }
    const host = isPhone() ? ph : desk;
    (isPhone() ? desk : ph).innerHTML = '';
    renderMountPanel(host, {
      phone: isPhone(), limits, getDesign: () => store.design, getProfile,
      onMount: setMount,
      onGap: (v, commit) => store.update((d) => { d.mounting.ledGap = Math.min(limits.led.gapMaxMm, Math.max(0, v)); }, { commit, reason: commit ? 'value' : 'slider' }),
      onRoom: () => setView('telpa'),
      onRequest: () => setView('kops'),
    });
  };
  // phone: the fixed bar at the bottom (step 1: next; step 2: room or request)
  const renderPhoneNext = () => {
    $('#phoneNext').innerHTML = viewName === 'montaza' ? phoneGoHtml() : phoneNextHtml;
  };
  const showScenes = () => renderScenePicker($('#scenePick'), prefs.scene, (k) => { prefs.scene = k; savePrefs(prefs); view.setPrefs(prefs); showScenes(); });
  if (view.ok) showScenes(); else $('#scenePick').remove();

  // ---- top bar ----
  const refreshToolbar = () => {
    $('#btnUndo').disabled = !store.canUndo();
    $('#btnRedo').disabled = !store.canRedo();
  };
  $('#btnUndo').addEventListener('click', () => store.undo());
  $('#btnRedo').addEventListener('click', () => store.redo());
  $('#btnDone').addEventListener('click', () => setView('montaza'));
  $('#phoneNext').addEventListener('click', (e) => {
    const b = e.target.closest('[data-go]');
    if (!b) return;
    const go = b.dataset.go;
    setView(go === 'room' ? 'telpa' : go === 'request' ? 'kops' : go);
  });
  $('#btnZoomIn').addEventListener('click', () => editor.zoom(1 / 1.25));
  $('#btnZoomOut').addEventListener('click', () => editor.zoom(1.25));
  $('#btnFit').addEventListener('click', () => editor.fit());

  let raf3d = 0;
  const schedule3D = () => {
    if (raf3d) return;
    raf3d = requestAnimationFrame(() => { raf3d = 0; view.setProfile(prof); });
  };

  // Live figures (pieces per block, price) take a moment to work out,
  // so they are computed shortly after the person stops editing.
  let fig = null, idleT = 0;
  const showStats = () => {
    const expert = store.design.mode === 'free' && !isPhone();
    renderStats($('#stats'), prof, fig, { expert, phone: isPhone(), points: expert ? FE.nodeCount(store.design.face) : 0, currency: shop.currency, onEdit: onDimEdit });
  };
  const scheduleIdle = () => {
    clearTimeout(idleT);
    idleT = setTimeout(() => {
      fig = figures.compute(prof);
      showStats();
      showCheck();
    }, 280);
  };

  // ---- expert mode layout ----
  const renderExpertTools = () => {
    const freeAny = store.design.mode === 'free';
    const free = freeAny && !isPhone() && viewName === 'forma';
    document.body.classList.toggle('expert', free);
    // phone (experiment): the expert tools as a small bar over the drawing
    document.body.classList.toggle('expert-phone', freeAny && isPhone());
    $('#exTools').hidden = !freeAny;
    $('#expertHead').hidden = !free;
    $('#hint2d').hidden = free;
    // what the colours along the face mean
    $('#mfgLegend').hidden = true;
    if (!freeAny) return;
    const stretchOn = !!(store.design.face.stretch && store.design.face.stretch.on);
    const tool = editor.measureMode ? 'measure' : editor.tool || 'select';
    const tb = (k, on, key) => `<button class="tool ${on ? 'on' : ''}" data-tool="${k}" aria-label="${esc(t('tool.' + k))}" data-tip="${esc(t('tool.' + k) + (key ? ` · ${key}` : ''))}">${TOOL_ICONS[k]}</button>`;
    $('#exTools').innerHTML = `${tb('select', tool === 'select', 'V')}${tb('add', tool === 'add', 'P')}${tb('measure', tool === 'measure', 'M')}<span class="tsep"></span>
      ${tb('swap', false)}${tb('stretch', stretchOn)}<span class="tsep"></span>${tb('save', false)}`;
    $('#mfgSwitch').closest('label').hidden = true;
    const opts = [
      { value: '', label: t('free.compareNone') },
      ...(beforeFree ? [{ value: 'before', label: t('free.compareBefore') }] : []),
      ...(importRef ? [{ value: 'import', label: t('free.compareImport') }] : []),
      ...listLibrary().map((x) => ({ value: 'lib:' + x.id, label: t('free.compareLib', { name: x.name }) })),
      ...TEMPLATES.map((tp) => ({ value: 'tpl:' + tp.id, label: t(`tpl.${tp.id}.name`) })),
    ];
    $('#cmpSelect').innerHTML = opts.map((o) => `<option value="${esc(o.value)}" ${o.value === compareSel ? 'selected' : ''}>${esc(o.label)}</option>`).join('');
  };
  const setTool = (k) => {
    if (k === 'measure') { editor.tool = 'select'; editor.setMeasureMode(!editor.measureMode); if (editor.measureMode) toast(t('free.measureStart')); }
    else { if (editor.measureMode) editor.setMeasureMode(false); editor.setTool(k); if (k === 'add') toast(t('tool.addHint')); }
    renderExpertTools();
  };
  $('#exTools').addEventListener('click', (e) => {
    const b = e.target.closest('[data-tool]');
    if (!b) return;
    const k = b.dataset.tool;
    if (k === 'select' || k === 'add' || k === 'measure') setTool(k);
    if (k === 'swap') { store.update((d) => { FE.swapWallCeiling(d.face); [d.back.wallGlue, d.back.ceilGlue] = [d.back.ceilGlue, d.back.wallGlue]; }); editor.fit(); }
    if (k === 'stretch') {
      const on = !(store.design.face.stretch && store.design.face.stretch.on);
      store.update((d) => { d.face.stretch = on ? { ...FE.defaultStretch(d.face), ...(d.face.stretch || {}), on: true } : { ...(d.face.stretch || {}), on: false }; });
      if (on) toast(t('free.stretchHint'), 5000);
    }
    if (k === 'save') saveMine();
  });
  $('#cmpSelect').addEventListener('change', (e) => { compareSel = e.target.value; applyCompare(); });
  const applyCompare = () => {
    let rings = null;
    if (compareSel === 'before' && beforeFree) rings = computeProfile(beforeFree).material;
    else if (compareSel === 'import' && importRef) rings = [importRef];
    else if (compareSel.startsWith('tpl:')) rings = computeProfile(designFromTemplate(compareSel.slice(4))).material;
    else if (compareSel.startsWith('lib:')) { const it = getFromLibrary(compareSel.slice(4)); if (it) rings = computeProfile(it.design).material; }
    editor.overlay.compare = rings ? { rings } : null;
    editor.render();
  };

  // ---- refresh after every change ----
  // choosing the curtain-rail type shows the window scene, where the curtains hang
  let lastType = mountType(store.design);
  const followType = () => {
    const ty = mountType(store.design);
    if (ty === lastType) return;
    lastType = ty;
    if (ty === 'curtain' && prefs.scene !== 'window' && view.ok) { prefs.scene = 'window'; savePrefs(prefs); view.setPrefs(prefs); showScenes(); }
  };
  const refresh = (reason) => {
    followType();
    prof = guardProf || computeProfile(store.design);
    guardProf = null;
    metrics = shapeMetrics(prof);
    editor.warnings = warnings;
    editor.compactMarkers = isPhone();
    if (['replace', 'undo', 'redo', 'mode'].includes(reason)) editor.fit(); else { editor.render(); editor.maybeRefit(); }
    schedule3D();
    showStats();
    showCheck();
    scheduleIdle();
    if (reason === 'slider' || reason === 'drag') side.sync(); else side.render();
    refreshToolbar();
    update3DControls();
    renderExpertTools();
    if (viewName === 'montaza') { if (reason === 'slider') syncMountPanel(isPhone() ? $('#mountHost') : $('#mountWrap'), prof.gap); else renderMount(); }
  };
  store.subscribe((d, reason) => {
    // keep selections valid
    const ui = store.ui;
    if (d.mode === 'block' && ui.selEl >= d.blocks.length) ui.selEl = -1;
    if (ui.selOrn >= (d.ornaments || []).length) ui.selOrn = -1;
    if (d.mode === 'free' && d.face && ui.multi) ui.multi = ui.multi.filter((i) => i < FE.nodeCount(d.face));
    if (d.mode !== 'free') { ui.multi = []; if (editor.measureMode) editor.setMeasureMode(false); editor.setTool('select'); }
    if (d.mode === 'free' && ui.sel && d.face) {
      if (ui.sel.kind === 'node' && ui.sel.i >= FE.nodeCount(d.face)) ui.sel = null;
      else if (ui.sel.kind !== 'node' && ui.sel.i >= d.face.segs.length) ui.sel = null;
    }
    if (reason === 'commit') { refreshToolbar(); return; }
    refresh(reason);
  });

  const applyDesign = (design) => {
    store.ui.selEl = -1; store.ui.sel = null; store.ui.paletteOpen = false; store.ui.multi = []; store.ui.ornOpen = false;
    store.ui.selOrn = -1; store.ui.ornPalOpen = false;
    compareSel = ''; editor.overlay.compare = null;
    beforeFree = null; freeAt = null;
    store.replace(design);
    view.resetView();
  };

  // ---- start from a sketch: photo or hand drawing ----
  const setRef = (ref) => {
    editor.setRef(ref);
    const b = $('#btnRef');
    b.hidden = !ref;
    b.classList.add('on');
    b.title = t('view.refHide');
  };
  $('#btnRef').addEventListener('click', () => {
    editor.refVisible = !editor.refVisible;
    $('#btnRef').classList.toggle('on', editor.refVisible);
    $('#btnRef').title = t(editor.refVisible ? 'view.refHide' : 'view.refShow');
    editor.render();
  });

  const startFromPhoto = async () => {
    const file = await pickImageFile();
    if (!file) return;
    let img;
    try { img = await loadImage(file); } catch { await confirmModal($('#modal'), t('calib.loadFail'), t('gallery.close')); return; }
    openCalibration(img, {
      onDone: (design, ref, alt) => {
        applyDesign(design);
        if (design.mode === 'free' && alt && alt.simple) beforeFree = alt.simple; // "Vienkārši" goes back to it
        setRef(ref);
        setView('forma');
        if (isPhone()) showTab('2d');
        doneMessage(alt);
      },
      onDrawOver: (ref) => startDrawing(ref),
      onCancel: () => {},
    });
  };

  const startDrawing = (ref) => {
    openDrawPad({
      ref,
      onUse: (design, alt) => {
        applyDesign(design);
        if (design.mode === 'free' && alt && alt.simple) beforeFree = alt.simple; // "Vienkārši" goes back to it
        setRef(ref);
        setView('forma');
        if (isPhone()) showTab('2d');
        doneMessage(alt);
      },
      onClose: () => {},
    });
  };

  // ---- import of CorelDRAW / cutting / DXF files ----
  const startImport = async (file) => {
    if (!file) {
      file = await new Promise((resolve) => {
        const inp = document.createElement('input');
        inp.type = 'file'; inp.accept = '.pdf,.svg,.plt,.hpgl,.hpg,.dxf,.dwg';
        inp.onchange = () => resolve(inp.files[0] || null);
        inp.click();
      });
      if (!file) return;
    }
    let cands = [];
    try { cands = await readProfileFile(file); } catch (err) {
      if (err && err.message === 'dwg') { await confirmModal($('#modal'), t('imp.dwg'), t('gallery.close')); return; }
      cands = [];
    }
    if (!cands.length) { await confirmModal($('#modal'), t('imp.nothing'), t('gallery.close')); return; }
    openImport($('#modal'), cands, file.name, {
      onUse: (built) => {
        setRef(null);
        beforeFree = null;
        importRef = built.original;
        applyDesign(built.design);
        compareSel = 'import'; applyCompare();
        setView('forma');
        toast(t('imp.done', { n: built.info.points }), 5200);
      },
    });
  };
  // a file can also be dropped onto the start page
  $('#viewStart').addEventListener('dragover', (e) => { if ([...(e.dataTransfer?.items || [])].some((i) => i.kind === 'file')) { e.preventDefault(); $('#viewStart').classList.add('drop'); } });
  $('#viewStart').addEventListener('dragleave', (e) => { if (e.target === $('#viewStart')) $('#viewStart').classList.remove('drop'); });
  $('#viewStart').addEventListener('drop', (e) => {
    $('#viewStart').classList.remove('drop');
    const f = e.dataTransfer?.files?.[0];
    if (!f) return;
    e.preventDefault();
    startImport(f);
  });
  $('#editorHost').addEventListener('dragover', (e) => { if (!isPhone() && [...(e.dataTransfer?.items || [])].some((i) => i.kind === 'file')) { e.preventDefault(); $('#editorHost').classList.add('drop'); } });
  $('#editorHost').addEventListener('dragleave', () => $('#editorHost').classList.remove('drop'));
  $('#editorHost').addEventListener('drop', (e) => {
    $('#editorHost').classList.remove('drop');
    const f = e.dataTransfer?.files?.[0];
    if (!f) return;
    e.preventDefault();
    startImport(f);
  });

  // ---- simple ↔ expert ----
  const convertToFree = async () => {
    if (store.design.mode === 'free') return;
    const ok = await confirmModal($('#modal'), t('mode.toExpert'), t('mode.expert'), t('gallery.close'));
    if (!ok) return;
    store.ui.sel = null;
    beforeFree = structuredClone(store.design);
    store.update((d) => {
      const bf = buildFace(d.blocks);
      anchorsToFree(d, bf);
      d.face = FE.faceFromBlocks(bf);
      d.mode = 'free';
    }, { reason: 'mode' });
    freeAt = JSON.stringify(store.design.face); // unchanged face → the same elements come back
  };
  // Expert → simple keeps the profile: the face becomes elements. When nothing changed since
  // switching, the old elements come back exactly; a difference over 0.5 mm is shown and asked about.
  const backToSimple = async () => {
    if (store.design.mode !== 'free') return;
    const r = toSimpleDesign(store.design, { before: beforeFree, freeAt });
    if (!r) {
      const ok = await confirmModal($('#modal'), t('mode.noSimple'), t('mode.noSimpleOk'), t('gallery.close'));
      if (ok) setView('start', 'catalog');
      return;
    }
    if (r.dev > 0.5) {
      const ok = await confirmModal($('#modal'), t('mode.simpleDiff', { d: num(Math.round(r.dev * 10) / 10) }), t('mode.switchAnyway'), t('mode.stayExpert'),
        `${compareSvg(store.design.face, buildFace(r.design.blocks))}<p class="mode-cmp-key"><span class="k1"></span>${t('mode.cmpExpert')}<span class="k2"></span>${t('mode.cmpSimple')}</p>`);
      if (!ok) return;
    }
    store.ui.sel = null; store.ui.multi = []; store.ui.selEl = -1;
    beforeFree = null; freeAt = null;
    store.replace(r.design, { reason: 'mode' });
  };

  // ---- phone: 2D / 3D tabs ----
  const showTab = (tab) => {
    document.body.dataset.tab = tab;
    $('#tab2d').classList.toggle('on', tab === '2d');
    $('#tab3d').classList.toggle('on', tab === '3d');
    requestAnimationFrame(() => { editor.onResize(); view.resize(); });
  };
  $('#tab2d').addEventListener('click', () => showTab('2d'));
  $('#tab3d').addEventListener('click', () => showTab('3d'));
  showTab('2d');

  // ---- full screen: 2D and 3D ----
  const goFullscreen = (on) => {
    const doc = document.documentElement;
    if (on && !document.fullscreenElement && doc.requestFullscreen) doc.requestFullscreen().catch(() => {});
    if (!on && document.fullscreenElement && document.exitFullscreen) document.exitFullscreen().catch(() => {});
  };
  const setFull2d = (on) => {
    document.body.classList.toggle('full2d', on);
    $('#btnFull2d').innerHTML = on ? FS_OFF : FS_ON;
    label('#btnFull2d', on ? 'view.exitFull' : 'view.full2d');
    if (on && isPhone()) showTab('2d');
    goFullscreen(on);
    requestAnimationFrame(() => requestAnimationFrame(() => editor.fit()));
  };
  const setFull3d = (on) => {
    document.body.classList.toggle('full3d', on);
    $('#btnFull3d').innerHTML = on ? FS_OFF : FS_ON;
    label('#btnFull3d', on ? '3d.exitFull' : '3d.full');
    if (on && isPhone()) showTab('3d');
    goFullscreen(on);
    requestAnimationFrame(() => requestAnimationFrame(() => { view.resize(); view.resetView(); }));
  };
  $('#btnFull2d').innerHTML = FS_ON;
  $('#btnFull3d').innerHTML = FS_ON;
  $('#btnFull2d').addEventListener('click', () => setFull2d(!document.body.classList.contains('full2d')));
  $('#btnFull3d').addEventListener('click', () => setFull3d(!document.body.classList.contains('full3d')));
  $('#btnFullPhone').addEventListener('click', () => (document.body.dataset.tab === '3d' ? setFull3d(true) : setFull2d(true)));
  document.addEventListener('fullscreenchange', () => {
    if (document.fullscreenElement) return;
    if (document.body.classList.contains('full3d')) setFull3d(false);
    if (document.body.classList.contains('full2d')) setFull2d(false);
  });
  if (!view.ok) $('#btnFull3d').remove();

  // ---- keyboard ----
  document.addEventListener('keydown', (e) => {
    const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement.tagName) && document.activeElement.type !== 'range' && document.activeElement.type !== 'checkbox';
    const modalOpen = !$('#modal').hidden || document.querySelector('.drawpad, .overlay.calib:not([hidden])');
    const inEditor = viewName === 'forma' && !modalOpen;
    if (e.key === 'Escape') {
      if (!menu.hidden) { closeMenu(); return; }
      if (!pop.hidden) { closePop(); return; }
      if (['export', 'summary', 'import'].some((c) => $('#modal').classList.contains(c))) { $('#modal [data-close]')?.click(); return; }
      if (editor.measureMode) { setTool('select'); return; }
      if (document.body.classList.contains('full2d')) { setFull2d(false); return; }
      if (document.body.classList.contains('full3d')) { setFull3d(false); return; }
      return;
    }
    if (typing || !inEditor) return;
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey ? store.redo() : store.undo(); return; }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') { e.preventDefault(); store.redo(); return; }
    if (store.design.mode !== 'free' || isPhone()) return;
    const ui = store.ui;
    if (e.key === 'Delete' || e.key === 'Backspace') {
      const multi = ui.multi && ui.multi.length > 1 ? ui.multi.slice() : null;
      if (multi) { ui.multi = []; ui.sel = null; store.update((d) => { FE.deleteNodes(d.face, multi); }); }
      else if (ui.sel && ui.sel.kind === 'node') { const i = ui.sel.i; ui.sel = null; store.update((d) => { FE.deleteNode(d.face, i); }); }
    } else if (e.key.startsWith('Arrow')) {
      const idxs = ui.multi && ui.multi.length > 1 ? ui.multi : ui.sel && ui.sel.kind === 'node' ? [ui.sel.i] : null;
      if (!idxs) return;
      e.preventDefault();
      const st = e.altKey ? 0.1 : e.shiftKey ? 10 : 1;
      const dx = e.key === 'ArrowLeft' ? -st : e.key === 'ArrowRight' ? st : 0, dy = e.key === 'ArrowUp' ? -st : e.key === 'ArrowDown' ? st : 0;
      store.update((d) => { FE.moveNodes(d.face, idxs, dx, dy); }, { reason: 'value' });
    } else if (!e.ctrlKey && !e.metaKey && !e.altKey) {
      const k = e.key.toLowerCase();
      if (k === 'm') setTool('measure');
      else if (k === 'v') setTool('select');
      else if (k === 'p') setTool('add');
      else if (k === 'f') editor.zoomToSelection();
    }
  });

  window.addEventListener('resize', () => { if (viewName === 'forma') renderExpertTools(); });
  if (!forced) mq.addEventListener('change', () => { applyLayout(); setView(viewName); refresh('layout'); });

  view.setPrefs(prefs);
  refresh('replace');
  // The start page is always shown first; a shared link opens its design straight away.
  if (shared) { setView('forma'); toast(t('share.opened')); }
  else {
    setView('start', 'home');
    if (sharedCode) toast(t('share.broken'));
  }
  document.body.classList.add('ready');
  window.__designer = { store, getProfile, editor, view, limits, production, shop, figures, getFig: () => fig, getMetrics: () => metrics, setView, req }; // handy for debugging
}

main().catch((err) => {
  console.error(err);
  document.body.insertAdjacentHTML('beforeend', `<pre class="fatal">${String(err && err.stack || err)}</pre>`);
});
