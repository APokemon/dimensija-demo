// Interface texts live in /app/i18n/<lang>.json.

let dict = {};

export async function loadLang(lang = 'lv') {
  const res = await fetch(`i18n/${lang}.json`);
  dict = await res.json();
}

const fmt = (v) => (typeof v === 'number' ? String(Math.round(v * 10) / 10).replace('.', ',') : v);

export function t(key, params = {}) {
  const s = dict[key] ?? key;
  return s.replace(/\{(\w+)\}/g, (_, k) => (params[k] !== undefined ? fmt(params[k]) : `{${k}}`));
}

export const num = fmt;
