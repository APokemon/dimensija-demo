// Phone layout: text a third smaller (2026-12-06); titles, buttons, tabs and main labels 15% less so. Every style rule that sets a text size gets a
// phone-only copy with the size × SCALE, added in the same order and with a higher specificity, so
// the relations between headings, labels and buttons stay as on the computer. Input fields stay at
// 16 px (smaller ones make iPhones zoom in when tapped); the 2D drawing's labels are not CSS rules
// and stay as they are.

const SCALE = 0.67;
// titles, buttons, tabs and main labels: 15% larger than the rest (0.67 × 1.15)
const KEY_SCALE = 0.77;
const KEY = /(^|[\s>.#])(h1|h2|h3|btn|tb-done|tab|seg2|seg3|seg4|mode-sw|sheet-tabs|sheet-peek|sheet-toggle|pe-title|el-name|sc-txt|sc-body|start-card|start-import|dp-head|dp-top|dp-title|title|brand|mount-card|tool|res-big|stat-chip|link-back)\b/;

function phoneSelector(sel) {
  if (/layout-desktop/.test(sel)) return null;
  if (/^(html|:root)\b/.test(sel)) return null;
  if (/^body/.test(sel)) return 'html ' + sel.replace(/^body/, 'body.layout-phone');
  return 'html body.layout-phone ' + sel;
}

function sizeOf(style) {
  const fs = style.fontSize;
  if (fs && fs.endsWith('px')) return parseFloat(fs);
  // shorthand with var() (e.g. "700 16px var(--serif)") leaves the long-hands empty
  const m = /(\d+(?:\.\d+)?)px/.exec(style.getPropertyValue('font') || '');
  return m ? parseFloat(m[1]) : null;
}

export function applyPhoneFontScale() {
  if (document.getElementById('phone-font')) return;
  // buttons without a size of their own inherit the small body text: give them the key size
  const out = [`html body.layout-phone button { font-size: ${(15 * KEY_SCALE).toFixed(2)}px; }`];
  const walk = (rule) => {
    if (rule.cssRules && !(rule instanceof CSSStyleRule)) {
      // keep @media and similar wrappers
      const inner = [];
      const saved = out.length;
      for (const r of rule.cssRules) walk(r);
      if (rule instanceof CSSMediaRule && out.length > saved) {
        inner.push(...out.splice(saved));
        out.push(`@media ${rule.conditionText} { ${inner.join('\n')} }`);
      }
      return;
    }
    if (!(rule instanceof CSSStyleRule)) return;
    const px = sizeOf(rule.style);
    if (!px) return;
    const sels = rule.selectorText.split(',').map((s) => phoneSelector(s.trim())).filter(Boolean);
    if (!sels.length) return;
    const k = KEY.test(rule.selectorText) ? KEY_SCALE : SCALE;
    out.push(`${sels.join(', ')} { font-size: ${(px * k).toFixed(2)}px; }`);
  };
  for (const sheet of document.styleSheets) {
    let rules;
    try { rules = sheet.cssRules; } catch { continue; }
    for (const r of rules) walk(r);
  }
  out.push('html body.layout-phone input, html body.layout-phone select, html body.layout-phone textarea { font-size: 16px; }');
  const el = document.createElement('style');
  el.id = 'phone-font';
  el.textContent = out.join('\n');
  document.head.appendChild(el);
}
