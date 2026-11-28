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
  update(mutator, { commit = true, reason = 'edit' } = {}) {
    mutator(this.design);
    this.emit(reason);
    if (commit) this.commit();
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
  const def = { led: true, evening: false, ledTemp: 3000, wall: 'sand', snap: true, scene: 'corner' };
  try { return { ...def, ...JSON.parse(localStorage.getItem(PREFS_KEY) || '{}') }; } catch { return def; }
}
export function savePrefs(p) { try { localStorage.setItem(PREFS_KEY, JSON.stringify(p)); } catch { /* ignore */ } }
