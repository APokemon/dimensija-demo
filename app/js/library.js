// "Mani profili": designs saved by name in this browser.

const KEY = 'dimensija.designer.library.v1';

export function listLibrary() {
  try {
    const a = JSON.parse(localStorage.getItem(KEY) || '[]');
    return Array.isArray(a) ? a.filter((x) => x && x.design && x.design.schema === 1) : [];
  } catch { return []; }
}

function store(items) {
  try { localStorage.setItem(KEY, JSON.stringify(items)); return true; } catch { return false; }
}

export function saveToLibrary(name, design) {
  const items = listLibrary();
  const id = 'p' + Date.now().toString(36);
  items.unshift({ id, name: String(name).slice(0, 60), date: new Date().toISOString(), design: structuredClone(design) });
  return store(items) ? id : null;
}

export function removeFromLibrary(id) {
  store(listLibrary().filter((x) => x.id !== id));
}

export function getFromLibrary(id) {
  return listLibrary().find((x) => x.id === id) || null;
}
