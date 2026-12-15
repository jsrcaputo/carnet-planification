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
import { todayISO, inYear, mondayOf, lessonIndex, formatDate } from '../../js/calendar.js';
import { buildDemoDoc } from '../../js/demo.js';
import { search as runGlobalSearch } from '../../js/search.js';
import { newLesson } from '../../js/moves.js';
import { openJsonFile, saveJsonFile, attachFileHandle, clearLinkedFile } from '../../js/ui/file-save.js';
import { CLOUD_CONFIG, isCloudConfigured } from '../../js/cloud-config.js';
import { AUTH_STORAGE_KEY, createCloudClient } from '../../js/cloud.js';
import { CLOUD_META_KEY, createCloudSync } from '../../js/cloud-sync.js';
import { projectSubstitution, substitutionHtml, projectWeek, weekHtml } from '../../js/print.js';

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
  const [substitutionState, setSubstitutionState] = useState({ open: false, startDate: '', endDate: '' });
  const [accountState, setAccountState] = useState({ open: false, mode: 'login' });
  const [cloudClient, setCloudClient] = useState(null);
  const [cloudSync, setCloudSync] = useState(null);
  const [cloudUser, setCloudUser] = useState(null);
  const [cloudStatus, setCloudStatus] = useState({ state: 'signed_out', message: '', conflict: null });
  const [cloudLoading, setCloudLoading] = useState(true);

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
  const openSubstitution = useCallback((startDate, endDate = startDate) => {
    setSubstitutionState({ open: true, startDate: startDate || todayISO(), endDate: endDate || startDate || todayISO() });
  }, []);
  const closeSubstitution = useCallback(() => {
    setSubstitutionState((state) => ({ ...state, open: false }));
  }, []);
  const openAccount = useCallback((mode = 'login') => {
    setAccountState({ open: true, mode });
  }, []);
  const closeAccount = useCallback(() => {
    setAccountState((state) => ({ ...state, open: false }));
  }, []);

  const storeRef = useRef(null);
  const cloudClientRef = useRef(null);
  const cloudSyncRef = useRef(null);
  const storeUnsubscribeRef = useRef(null);
  const cloudCleanupRef = useRef(null);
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
    let cleanupCloud = () => {};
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
        storeUnsubscribeRef.current?.();
        storeUnsubscribeRef.current = store.subscribe((next) => {
          setDoc(next);
          setIsDemo(store.isDemo());
          setCanUndo(store.canUndo());
        });
        const today = todayISO();
        setDate(inYear(initial, today) ? today : initial.year.debut);

        const client = createCloudClient(CLOUD_CONFIG);
        const sync = createCloudSync({
          client,
          store,
          cat: catalog,
          storage: localStorage,
          hasUserData: (current) => hasUserData(current)
            || current.calendarExceptions.length > 0
            || Object.values(current.timetable.template).some((cell) => cell?.catalogId),
          normalizeDoc,
          onStatusChange: setCloudStatus,
          onRemoteApply: (remoteDoc) => {
            store.replace(remoteDoc);
            const now = todayISO();
            setDate(inYear(remoteDoc, now) ? now : remoteDoc.year.debut);
          },
          onConflict: () => setAccountState({ open: true, mode: 'conflict' }),
          onNotice: showToast,
        });
        cloudClientRef.current = client;
        cloudSyncRef.current = sync;
        setCloudClient(client);
        setCloudSync(sync);
        setCloudUser(client.getUser());
        const unsubscribeStore = store.subscribe(() => sync.onLocalChange());
        const unsubscribeAuth = client.onAuthChange((session) => setCloudUser(session?.user || null));
        cleanupCloud = () => {
          unsubscribeStore();
          unsubscribeAuth();
          if (cloudClientRef.current === client) cloudClientRef.current = null;
          if (cloudSyncRef.current === sync) cloudSyncRef.current = null;
        };
        cloudCleanupRef.current = cleanupCloud;
        try {
          const authResult = await client.init();
          if (!active) return;
          setCloudUser(client.getUser());
          if (authResult.event === 'recovery') {
            setAccountState({ open: true, mode: 'recovery' });
          } else if (authResult.event === 'error' && authResult.error) {
            showToast(authResult.error);
          }
          if (client.isAuthenticated()) await sync.reconcile();
        } catch (err) {
          if (active) setCloudStatus({ state: 'error', message: err?.message || 'Initialisation cloud impossible.', conflict: null });
        } finally {
          if (active) setCloudLoading(false);
        }
      } catch (err) {
        if (!active) return;
        setBootError(`Impossible de charger le catalogue pédagogique (pda.json) : ${err.message}`);
      }
    })();
    return () => {
      active = false;
      cleanupCloud();
      storeUnsubscribeRef.current?.();
      storeUnsubscribeRef.current = null;
      if (cloudCleanupRef.current === cleanupCloud) cloudCleanupRef.current = null;
    };
  }, [showToast]);

  useEffect(() => {
    if (!cloudClient || !cloudSync || !cat) return undefined;
    const handleStorage = (event) => {
      if (event.key === AUTH_STORAGE_KEY) {
        cloudClient.syncSessionFromStorage();
        if (cloudClient.isAuthenticated()) void cloudSync.reconcile();
        return;
      }
      if (event.key === CLOUD_META_KEY) {
        cloudSync.syncMetaFromStorage();
        return;
      }
      if (event.key !== STORAGE_KEY || storeRef.current?.isDemo()) return;
      const loaded = loadDoc(localStorage, cat);
      if (loaded.doc && !loaded.errors.length) storeRef.current?.replace(loaded.doc);
    };
    const handleVisible = () => {
      if (document.visibilityState === 'hidden') void cloudSync.flush({ keepalive: true });
      else if (document.visibilityState === 'visible') void cloudSync.checkRemoteUpdates();
    };
    const handlePageHide = () => { void cloudSync.flush({ keepalive: true }); };
    const handleOnline = () => { void cloudSync.flush(); };
    window.addEventListener('storage', handleStorage);
    window.addEventListener('online', handleOnline);
    window.addEventListener('pagehide', handlePageHide);
    document.addEventListener('visibilitychange', handleVisible);
    return () => {
      window.removeEventListener('storage', handleStorage);
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('pagehide', handlePageHide);
      document.removeEventListener('visibilitychange', handleVisible);
    };
  }, [cloudClient, cloudSync, cat]);

  useEffect(() => {
    let preparedByShortcut = false;
    const preparePrint = () => {
      if (document.body.dataset.print) return;
      const root = document.getElementById('print-root');
      const current = storeRef.current?.get();
      if (!root || !current || !cat) return;
      if (view === 'year') {
        const content = document.querySelector('[data-print-content="annual"]');
        if (!content) return;
        root.innerHTML = `<section class="print-annual">${content.innerHTML}</section>`;
        document.body.dataset.print = 'annual';
      } else if (view === 'day') {
        root.innerHTML = substitutionHtml(projectSubstitution(current, cat, date, {
          groupId: activeGroupId,
          includeAll: true,
        }));
        document.body.dataset.print = 'sub';
      } else {
        const monday = mondayOf(date);
        const title = `Semaine du ${formatDate(monday, { day: 'numeric', month: 'long', year: 'numeric' })}`;
        root.innerHTML = weekHtml(
          current,
          cat,
          projectWeek(current, cat, monday, activeGroupId),
          title,
          current.weekMemos?.[monday] || '',
          { groupId: activeGroupId },
        );
        document.body.dataset.print = 'week';
      }
      preparedByShortcut = true;
    };
    const cleanupPrint = () => {
      if (!preparedByShortcut) return;
      delete document.body.dataset.print;
      const root = document.getElementById('print-root');
      if (root) root.innerHTML = '';
      preparedByShortcut = false;
    };
    window.addEventListener('beforeprint', preparePrint);
    window.addEventListener('afterprint', cleanupPrint);
    return () => {
      window.removeEventListener('beforeprint', preparePrint);
      window.removeEventListener('afterprint', cleanupPrint);
      cleanupPrint();
    };
  }, [cat, view, date, activeGroupId]);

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

  const finishCloudSignIn = useCallback(async () => {
    const client = cloudClientRef.current;
    const sync = cloudSyncRef.current;
    if (!client?.isAuthenticated() || !sync) {
      return { ok: false, error: 'Connexion cloud indisponible pour le moment.' };
    }
    const result = await sync.reconcile();
    const state = sync.getState();
    if (result?.error) return { ok: false, error: result.error };
    if (['error', 'offline', 'expired'].includes(state.state)) {
      return { ok: false, error: state.message || 'Synchronisation initiale impossible.' };
    }
    if (state.state !== 'conflict') {
      setAccountState((state) => ({ ...state, open: false }));
    }
    setShowLanding(false);
    return { ok: true };
  }, []);

  const signOutCloud = useCallback(async ({ clearLocal = false } = {}) => {
    const client = cloudClientRef.current;
    const sync = cloudSyncRef.current;
    if (!client) return false;
    await client.signOut();
    sync?.clearMeta();
    if (clearLocal && cat) {
      clearLinkedFile();
      storeRef.current?.replace(defaultDoc(cat, todayISO()));
      setActiveGroupId('');
      try { localStorage.removeItem(ACTIVE_GROUP_KEY); } catch {}
      showToast('Déconnecté et cache local vidé.');
    } else {
      showToast('Déconnecté. Vos données locales restent disponibles.');
    }
    return true;
  }, [cat, showToast]);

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
    accountState,
    openAccount,
    closeAccount,
    cloudClient,
    cloudSync,
    cloudUser,
    cloudStatus,
    cloudLoading,
    cloudConfigured: cloudClient?.isConfigured() ?? isCloudConfigured(),
    finishCloudSignIn,
    signOutCloud,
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
    substitutionState,
    openSubstitution,
    closeSubstitution,
    pendingRemindersCount,
    storageKey: STORAGE_KEY,
  }), [
    cat, doc, bootError, isDemo, showLanding, skipNextTime, toggleSkipNextTime,
    enterLocal, enterDemo, exitDemo, view, date, activeGroupId, changeActiveGroup,
    theme, toggleTheme, canUndo, undo, commit, exportJson, openJsonBackup,
    replaceImportedDoc, planningHasData,
    accountState, openAccount, closeAccount, cloudClient, cloudSync, cloudUser,
    cloudStatus, cloudLoading, finishCloudSignIn, signOutCloud,
    toastMsg, showToast, searchOpen,
    searchItems, toolsSheet, settingsState, openSettings, closeSettings, pendingRemindersCount,
    lessonEditor, openLessonEditor, closeLessonEditor,
    substitutionState, openSubstitution, closeSubstitution,
  ]);

  return <PlanifContext.Provider value={value}>{children}</PlanifContext.Provider>;
}

export function usePlanif() {
  const ctx = useContext(PlanifContext);
  if (!ctx) throw new Error('usePlanif must be used inside PlanifProvider');
  return ctx;
}
