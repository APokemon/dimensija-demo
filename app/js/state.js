// Design store with undo/redo and local autosave.

const SAVE_KEY = 'dimensija.designer.v1';

export class Store {
  constructor(design) {
    this.design = structuredClone(design);
    this.committed = JSON.stringify(this.design);
    this.undoStack = [];
    this.redoStack = [];
    this.listeners = new Set();
    this.ui = {};
  }
  subscribe(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  emit(reason) { for (const fn of this.listeners) fn(this.design, reason); }

  // Mutate the design. With commit: false the change is live but not yet an undo step
  // (used while dragging a slider or a point); call commit() when the gesture ends.
  // A guard (set by main.js) may refuse the change: the design then stays as it was, so a slider
  // or a dragged point simply stops at the limit. Returns false when refused.
  // quietRefuse: a refused change does not redraw anything (used while searching how far a
  // dragged point may go).
  update(mutator, { commit = true, reason = 'edit', quietRefuse = false } = {}) {
    const before = this.guard ? JSON.stringify(this.design) : null;
    mutator(this.design);
    if (this.guard && !this.guard(this.design)) {
      this.design = JSON.parse(before);
      if (!quietRefuse) { this.emit(reason); if (this.onRefuse) this.onRefuse(reason); }
      return false;
    }
    this.emit(reason);
    if (commit) this.commit();
    return true;
  }
  replace(design, { commit = true, reason = 'replace' } = {}) {
    this.design = structuredClone(design);
    this.emit(reason);
    if (commit) this.commit();
  }
  commit() {
    const now = JSON.stringify(this.design);
    if (now === this.committed) return;
    this.undoStack.push(this.committed);
    if (this.undoStack.length > 200) this.undoStack.shift();
    this.redoStack = [];
    this.committed = now;
    this.save();
    this.emit('commit');
  }
  undo() {
    if (!this.undoStack.length) return;
    this.redoStack.push(JSON.stringify(this.design));
    this.committed = this.undoStack.pop();
    this.design = JSON.parse(this.committed);
    this.save();
    this.emit('undo');
  }
  redo() {
    if (!this.redoStack.length) return;
    this.undoStack.push(JSON.stringify(this.design));
    this.committed = this.redoStack.pop();
    this.design = JSON.parse(this.committed);
    this.save();
    this.emit('redo');
  }
  canUndo() { return this.undoStack.length > 0; }
  canRedo() { return this.redoStack.length > 0; }
  save() { try { localStorage.setItem(SAVE_KEY, this.committed); } catch { /* storage unavailable */ } }
  static loadSaved() {
    try {
      const s = localStorage.getItem(SAVE_KEY);
      const d = s && JSON.parse(s);
      return d && d.schema === 1 ? d : null;
    } catch { return null; }
  }
}

const PREFS_KEY = 'dimensija.designer.prefs.v1';
export function loadPrefs() {
  const def = { led: true, curtains: true, evening: false, ledTemp: 3000, wall: 'sand', snap: true, scene: 'outer' };
  try {
    const p = { ...def, ...JSON.parse(localStorage.getItem(PREFS_KEY) || '{}') };
    if (!['outer', 'round', 'window'].includes(p.scene)) p.scene = 'outer'; // "corner" and "two" were removed
    return p;
  } catch { return def; }
}
export function savePrefs(p) { try { localStorage.setItem(PREFS_KEY, JSON.stringify(p)); } catch { /* ignore */ } }
