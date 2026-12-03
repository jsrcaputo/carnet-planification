// Single source of truth: every change goes command → validation → persistence → new state → views.
import { saveDoc } from './storage.js';

const MAX_HISTORY = 40;

export function createStore(initialDoc, storage, { onError = () => {} } = {}) {
  let state = initialDoc;
  let demo = false;
  let realDoc = null;
  let history = [];
  const listeners = new Set();

  const emit = () => listeners.forEach((fn) => fn(state));

  function commit(next, { undoLabel } = {}) {
    if (!demo) {
      try {
        saveDoc(storage, next);
      } catch (e) {
        const quota = e && (e.name === 'QuotaExceededError' || e.code === 22);
        onError(quota
          ? 'Stockage local plein : la modification n’a pas été enregistrée. Exportez votre .json puis allégez vos notes ou liens.'
          : `Enregistrement impossible : ${e.message}. Le dernier état valide est conservé.`);
        return false;
      }
    }
    if (undoLabel) {
      history.push({ doc: state, label: undoLabel });
      if (history.length > MAX_HISTORY) history.shift();
    }
    state = next;
    emit();
    return true;
  }

  return {
    get: () => state,
    isDemo: () => demo,
    canUndo: () => history.length > 0,
    undoLabel: () => history.at(-1)?.label || '',
    subscribe(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    /** Runs fn on a draft copy. fn may return { ok:false, error } or false to abort. */
    update(fn, opts = {}) {
      const draft = structuredClone(state);
      const result = fn(draft);
      if (result === false || (result && result.ok === false)) return result || { ok: false };
      return commit(draft, opts) ? result || { ok: true } : { ok: false, error: 'Non enregistré.' };
    },
    replace(doc, opts = {}) {
      const ok = commit(doc, opts);
      if (ok && !opts.undoLabel) history = [];
      return ok;
    },
    undo() {
      const h = history.pop();
      if (!h) return null;
      if (commit(h.doc)) return h.label;
      history.push(h);
      return null;
    },
    enterDemo(demoDoc) {
      if (demo) return;
      realDoc = state;
      demo = true;
      history = [];
      state = demoDoc;
      emit();
    },
    exitDemo() {
      if (!demo) return;
      demo = false;
      state = realDoc;
      realDoc = null;
      history = [];
      emit();
    },
  };
}
