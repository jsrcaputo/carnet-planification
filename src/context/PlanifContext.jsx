import React, { createContext, useContext, useEffect, useMemo, useRef, useState, useCallback } from 'react';
import { buildCatalog } from '../../js/catalog.js';
import { createStore } from '../../js/store.js';
import {
  exportFilename,
  hasUserData,
  loadDoc,
  defaultDoc,
  normalizeDoc,
  STORAGE_KEY,
} from '../../js/storage.js';
import { todayISO, inYear, mondayOf, lessonIndex } from '../../js/calendar.js';
import { buildDemoDoc } from '../../js/demo.js';
import { search as runGlobalSearch } from '../../js/search.js';
import { newLesson } from '../../js/moves.js';
import { openJsonFile, saveJsonFile, attachFileHandle } from '../../js/ui/file-save.js';

const THEME_KEY = 'maplanif.theme';
const SKIP_KEY = 'maplanif.accueil';
const ACTIVE_GROUP_KEY = 'maplanif.activeGroup';

const PlanifContext = createContext(null);

export function PlanifProvider({ children }) {
  const [cat, setCat] = useState(null);
  const [bootError, setBootError] = useState('');
  const [doc, setDoc] = useState(null);
  const [isDemo, setIsDemo] = useState(false);
  const [showLanding, setShowLanding] = useState(() => {
    try { return localStorage.getItem(SKIP_KEY) !== 'skip'; } catch { return true; }
  });
  const [skipNextTime, setSkipNextTime] = useState(() => {
    try { return localStorage.getItem(SKIP_KEY) === 'skip'; } catch { return false; }
  });
  const [view, setView] = useState('week');
  const [date, setDate] = useState(() => todayISO());
  const [activeGroupId, setActiveGroupId] = useState(() => {
    try { return localStorage.getItem(ACTIVE_GROUP_KEY) || ''; } catch { return ''; }
  });
  const [theme, setTheme] = useState(() => {
    try { return localStorage.getItem(THEME_KEY) === 'dark' ? 'dark' : 'light'; } catch { return 'light'; }
  });
  const [canUndo, setCanUndo] = useState(false);
  const [toastMsg, setToastMsg] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [toolsSheet, setToolsSheet] = useState({ open: false, tab: 'memo' });
  const [settingsState, setSettingsState] = useState({ open: false, tab: 'profil' });
  const [lessonEditor, setLessonEditor] = useState(null);

  const openSettings = useCallback((tab = 'profil') => {
    setSettingsState({ open: true, tab });
  }, []);
  const closeSettings = useCallback(() => {
    setSettingsState((s) => ({ ...s, open: false }));
  }, []);
  const openLessonEditor = useCallback((lessonId, date, slotId, { action = '' } = {}) => {
    if (!doc) return;
    const lesson = (lessonId && doc.lessons.find((item) => item.id === lessonId))
      || (date && slotId ? lessonIndex(doc).byCell.get(`${date}|${slotId}`) : null)
      || (date && slotId ? newLesson(doc, date, slotId, { groupId: activeGroupId }) : null);
    if (lesson) {
      setLessonEditor({
        lesson,
        isNew: !doc.lessons.some((item) => item.id === lesson.id),
        action,
      });
    }
  }, [doc, activeGroupId]);
  const closeLessonEditor = useCallback(() => setLessonEditor(null), []);

  const storeRef = useRef(null);
  const toastTimerRef = useRef(null);

  const showToast = useCallback((message) => {
    setToastMsg(message);
    clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setToastMsg(''), 3200);
  }, []);

  // Sync dark mode class on <html>
  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') root.classList.add('dark');
    else root.classList.remove('dark');
    try { localStorage.setItem(THEME_KEY, theme); } catch {}
  }, [theme]);

  // Boot: load pda.json & existing local doc once into createStore(initial, localStorage)
  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const res = await fetch('./pda.json', { cache: 'no-cache' });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const pda = await res.json();
        if (!active) return;
        const catalog = buildCatalog(pda);
        setCat(catalog);
        const loaded = loadDoc(localStorage, catalog);
        const initial = loaded.doc || defaultDoc(catalog, todayISO(), 'titulaire');
        const store = createStore(initial, localStorage, {
          onError: (msg) => showToast(msg),
        });
        storeRef.current = store;
        setDoc(store.get());
        setCanUndo(store.canUndo());
        store.subscribe((next) => {
          setDoc(next);
          setIsDemo(store.isDemo());
          setCanUndo(store.canUndo());
        });
        const today = todayISO();
        setDate(inYear(initial, today) ? today : initial.year.debut);
      } catch (err) {
        if (!active) return;
        setBootError(`Impossible de charger le catalogue pédagogique (pda.json) : ${err.message}`);
      }
    })();
    return () => { active = false; };
  }, [showToast]);

  // Global keyboard shortcuts: / or Ctrl+K for search, Ctrl+Z for undo
  useEffect(() => {
    const onKeyDown = (e) => {
      if (showLanding) return;
      const tag = e.target?.tagName;
      const inField = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || e.target?.isContentEditable;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearchOpen((o) => !o);
        return;
      }
      if (!inField && e.key === '/') {
        e.preventDefault();
        setSearchOpen(true);
        return;
      }
      if (!inField && (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !e.shiftKey) {
        if (storeRef.current?.canUndo()) {
          e.preventDefault();
          storeRef.current.undo();
          showToast('Dernière action annulée.');
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [showLanding, showToast]);

  const enterLocal = useCallback(() => {
    const store = storeRef.current;
    if (store?.isDemo()) store.exitDemo();
    setShowLanding(false);
  }, []);

  const enterDemo = useCallback(() => {
    const store = storeRef.current;
    if (!cat || !store) return;
    const today = todayISO();
    const demoDoc = buildDemoDoc(cat, today);
    store.enterDemo(demoDoc);
    setDate(inYear(demoDoc, today) ? today : demoDoc.year.debut);
    setShowLanding(false);
    setView('week');
  }, [cat]);

  const exitDemo = useCallback(() => {
    const store = storeRef.current;
    if (store?.isDemo()) store.exitDemo();
    setShowLanding(true);
  }, []);

  const toggleSkipNextTime = useCallback((checked) => {
    setSkipNextTime(Boolean(checked));
    try {
      if (checked) localStorage.setItem(SKIP_KEY, 'skip');
      else localStorage.removeItem(SKIP_KEY);
    } catch {}
  }, []);

  const commit = useCallback((mutator, opts = {}) => {
    const store = storeRef.current;
    if (!store) return { ok: false };
    const res = store.update(mutator, { undoLabel: opts.undoLabel || '' });
    if (res?.ok && opts.success) showToast(opts.success);
    if (res && res.ok === false && res.error) showToast(res.error);
    return res;
  }, [showToast]);

  const exportJson = useCallback(async ({ saveAs = false } = {}) => {
    const store = storeRef.current;
    if (!store || store.isDemo()) {
      showToast('Quittez la démo pour enregistrer votre propre fichier .json.');
      return false;
    }
    const current = store.get();
    const saved = await saveJsonFile(
      exportFilename(current, todayISO()),
      JSON.stringify(current, null, 2),
      { saveAs },
    );
    if (!saved.ok) return false;
    store.update((draft) => {
      draft.preferences.lastExportAt = new Date().toISOString();
    });
    showToast(saved.mode === 'file'
      ? `Enregistré dans « ${saved.name} ».`
      : 'Sauvegarde .json téléchargée — conservez-la dans OneDrive ou sur votre ordinateur.');
    return true;
  }, [showToast]);

  const openJsonBackup = useCallback(async () => {
    if (!cat) return null;
    const picked = await openJsonFile();
    if (!picked) return null;
    let raw;
    try {
      raw = JSON.parse(await picked.file.text());
    } catch {
      showToast('Ce fichier n’est pas un JSON valide.');
      return null;
    }
    const normalized = normalizeDoc(raw, cat);
    if (normalized.errors.length || !normalized.doc) {
      showToast(`Import refusé : ${normalized.errors[0] || 'document invalide'}`);
      return null;
    }
    return { doc: normalized.doc, warnings: normalized.warnings, file: picked.file, handle: picked.handle };
  }, [cat, showToast]);

  const replaceImportedDoc = useCallback((next, handle) => {
    const store = storeRef.current;
    if (!store || !next) return false;
    if (store.isDemo()) store.exitDemo();
    const replaced = store.replace(next, { undoLabel: 'import' });
    if (!replaced) return false;
    attachFileHandle(handle);
    setDate(inYear(next, todayISO()) ? todayISO() : next.year.debut);
    showToast(handle
      ? `Fichier « ${handle.name} » ouvert.`
      : 'Sauvegarde ouverte. Vous pouvez annuler cet import.');
    return true;
  }, [showToast]);

  const undo = useCallback(() => {
    if (storeRef.current?.canUndo()) {
      storeRef.current.undo();
      showToast('Dernière action annulée.');
    }
  }, [showToast]);

  const changeActiveGroup = useCallback((gid) => {
    setActiveGroupId(gid);
    try { localStorage.setItem(ACTIVE_GROUP_KEY, gid); } catch {}
  }, []);

  const toggleTheme = useCallback(() => {
    setTheme((t) => (t === 'dark' ? 'light' : 'dark'));
  }, []);

  const searchItems = useCallback((query) => {
    if (!cat || !doc || !query.trim()) return [];
    return runGlobalSearch(cat, doc, query);
  }, [cat, doc]);

  const pendingRemindersCount = useMemo(() => {
    if (!doc) return 0;
    const mon = mondayOf(date);
    let count = 0;
    for (const [week, items] of Object.entries(doc.prepCustom || {})) {
      if (week <= mon) {
        count += items.filter((item) => !item.done).length;
      }
    }
    return count;
  }, [doc, date]);

  const planningHasData = doc ? hasUserData(doc) : false;

  const value = useMemo(() => ({
    cat,
    doc,
    bootError,
    isDemo,
    showLanding,
    setShowLanding,
    skipNextTime,
    toggleSkipNextTime,
    enterLocal,
    enterDemo,
    exitDemo,
    view,
    setView,
    date,
    setDate,
    activeGroupId,
    changeActiveGroup,
    theme,
    toggleTheme,
    canUndo,
    undo,
    commit,
    exportJson,
    openJsonBackup,
    replaceImportedDoc,
    hasUserData: planningHasData,
    toastMsg,
    showToast,
    searchOpen,
    setSearchOpen,
    searchItems,
    toolsSheet,
    setToolsSheet,
    settingsState,
    openSettings,
    closeSettings,
    lessonEditor,
    openLessonEditor,
    closeLessonEditor,
    pendingRemindersCount,
    storageKey: STORAGE_KEY,
  }), [
    cat, doc, bootError, isDemo, showLanding, skipNextTime, toggleSkipNextTime,
    enterLocal, enterDemo, exitDemo, view, date, activeGroupId, changeActiveGroup,
    theme, toggleTheme, canUndo, undo, commit, exportJson, openJsonBackup,
    replaceImportedDoc, planningHasData,
    toastMsg, showToast, searchOpen,
    searchItems, toolsSheet, settingsState, openSettings, closeSettings, pendingRemindersCount,
    lessonEditor, openLessonEditor, closeLessonEditor,
  ]);

  return <PlanifContext.Provider value={value}>{children}</PlanifContext.Provider>;
}

export function usePlanif() {
  const ctx = useContext(PlanifContext);
  if (!ctx) throw new Error('usePlanif must be used inside PlanifProvider');
  return ctx;
}
