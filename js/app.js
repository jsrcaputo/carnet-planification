import { buildCatalog, roleOf } from './catalog.js';
import { createStore } from './store.js';
import { loadDoc, defaultDoc, normalizeDoc, cloneForNewYear, exportFilename, hasUserData as hasPlanningData, STORAGE_KEY } from './storage.js';
import { todayISO, addDays, addMonths, mondayOf, formatDate, termWeekInfo, inYear, isValidISO, weekday } from './calendar.js';
import { isBlankLesson, clearBlankLessons } from './moves.js';
import { search } from './search.js';
import { buildDemoDoc } from './demo.js';
import { esc } from './util.js';
import { $, $$, toast, openMenu, isMenuOpen, confirmDialog, formDialog } from './ui/dom.js';
import { icon } from './ui/icons.js';
import { openLessonDialog } from './ui/lesson-dialog.js';
import { openSettings } from './ui/settings.js';
import { renderSidePanel, reminderCounts } from './ui/side-panel.js';
import { enterApp, initLanding, isLandingOpen, openAbout, openSources, setLandingInfo } from './ui/landing.js';
import { openJsonFile, saveJsonFile, attachFileHandle, hasLinkedFile, linkedFileName, clearLinkedFile } from './ui/file-save.js';
import { applyTemplateDialog, duplicateWeekDialog, pickFromBackupDialog, shortcutsHelpDialog } from './ui/actions.js';
import { CLOUD_CONFIG, isCloudConfigured } from './cloud-config.js';
import { createCloudClient, AUTH_STORAGE_KEY } from './cloud.js';
import { createCloudSync, CLOUD_META_KEY } from './cloud-sync.js';
import {
  openAuthDialog, openAccountDialog, openSyncChoiceDialog, openRecoveryPasswordDialog,
  openCloudSetupDialog, syncStatusInfo,
} from './ui/account.js';
import { renderAnnual, printAnnual, annualPrintPayload, openTermReport, openNotionLessonsDialog } from './views/annual.js';
import { renderDashboard } from './views/dashboard.js';
import { renderMonth } from './views/monthly.js';
import { renderWeek } from './views/weekly.js';
import { renderDay } from './views/daily.js';
import { projectWeek, weekHtml, projectSubstitution, substitutionHtml, printHtml } from './print.js';

const VIEWS = { dashboard: renderDashboard, year: renderAnnual, month: renderMonth, week: renderWeek, day: renderDay };
const WEEK_MS = 7 * 24 * 3600 * 1000;
const FIRST_BACKUP_MIN_LESSONS = 5;
const ACTIVE_GROUP_KEY = 'maplanif.activeGroup';
const THEME_KEY = 'maplanif.theme';
const WELCOME_KEY = 'maplanif.welcomeDismissed';

const narrowMq = window.matchMedia('(max-width: 1100px)');
const compactDesktopMq = window.matchMedia('(max-width: 1399px)');
const isNarrow = () => narrowMq.matches;
const isCompactDesktop = () => !narrowMq.matches && compactDesktopMq.matches;

function captureFocusTarget() {
  const a = document.activeElement;
  if (!a || a === document.body) return null;
  if (a.hasAttribute?.('data-target-notion') && a.hasAttribute?.('data-term')) {
    return `[data-target-notion="${CSS.escape(a.getAttribute('data-target-notion'))}"][data-term="${CSS.escape(a.getAttribute('data-term'))}"]`;
  }
  if (a.hasAttribute?.('data-target-comp') && a.hasAttribute?.('data-term')) {
    return `[data-target-comp="${CSS.escape(a.getAttribute('data-target-comp'))}"][data-term="${CSS.escape(a.getAttribute('data-term'))}"]`;
  }
  if (a.hasAttribute?.('data-plan-toggle') && a.hasAttribute?.('data-term')) {
    return `[data-plan-toggle="${CSS.escape(a.getAttribute('data-plan-toggle'))}"][data-term="${CSS.escape(a.getAttribute('data-term'))}"]`;
  }
  for (const attr of ['data-master-notion', 'data-prep', 'data-custom-prep', 'data-priority-prep', 'data-toggle-due', 'data-prep-due', 'data-day-prep', 'data-quick-done', 'data-done', 'data-sub', 'data-idea', 'data-lesson']) {
    if (a.hasAttribute?.(attr)) return `[${attr}="${CSS.escape(a.getAttribute(attr))}"]`;
  }
  if (a.matches?.('[data-idea-input]')) return '[data-idea-input]';
  if (a.matches?.('[data-idea-form] select')) return '[data-idea-form] select';
  if (a.matches?.('[data-custom-prep-input]')) return '[data-custom-prep-input]';
  if (a.matches?.('[data-week-memo]')) return '[data-week-memo]';
  for (const attr of ['data-pin-tool', 'data-close-tool']) {
    if (a.hasAttribute?.(attr)) return `[${attr}="${CSS.escape(a.getAttribute(attr))}"]`;
  }
  for (const attr of ['data-dash-search', 'data-dash-subject', 'data-dash-level']) {
    if (a.hasAttribute?.(attr)) return `[${attr}]`;
  }
  return null;
}

function captureScrolls(root) {
  const saved = [];
  root.querySelectorAll('.grid-scroll, .table-scroll').forEach((el, idx) => {
    if (el.scrollLeft || el.scrollTop) saved.push({ idx, left: el.scrollLeft, top: el.scrollTop });
  });
  return saved;
}

function restoreScrolls(root, saved) {
  if (!saved.length) return;
  const els = root.querySelectorAll('.grid-scroll, .table-scroll');
  for (const s of saved) {
    if (els[s.idx]) {
      els[s.idx].scrollLeft = s.left;
      els[s.idx].scrollTop = s.top;
    }
  }
}

function hasUserData(d) {
  return hasPlanningData(d)
    || d.calendarExceptions.length > 0
    || Object.values(d.timetable.template).some((t) => t && t.catalogId);
}

async function boot() {
  initLanding();
  let pda;
  try {
    const res = await fetch('./pda.json', { cache: 'no-cache' });
    if (!res.ok) throw new Error(res.status);
    pda = await res.json();
  } catch {
    $('#view').innerHTML = `<div class="notice error">Impossible de charger <code>pda.json</code>. Ouvrez Ma planif depuis GitHub Pages ou un petit serveur local (ex. <code>npx serve</code>), pas en double-cliquant le fichier.</div>`;
    $('#landingInfo').textContent = 'Impossible de charger le catalogue pédagogique. Ouvrez le carnet pour afficher les instructions.';
    return;
  }
  const cat = buildCatalog(pda);
  $('#btnLandingSources')?.addEventListener('click', () => openSources(cat));
  const today = todayISO();
  const loaded = loadDoc(localStorage, cat);
  const startup = [];
  let doc = loaded.doc;
  let firstSetupPending = !loaded.doc && !loaded.errors.length;
  let cloudReady = Promise.resolve();
  if (loaded.raw) {
    try { localStorage.setItem(`${STORAGE_KEY}.corrompu`, loaded.raw); } catch { /* best effort */ }
    startup.push({ kind: 'error', text: `${loaded.errors[0]} Une copie a été conservée (clé « ${STORAGE_KEY}.corrompu »). Importez une sauvegarde .json pour récupérer vos données.` });
  } else if (loaded.errors.length) {
    startup.push({ kind: 'error', text: `Données locales incohérentes : ${loaded.errors.slice(0, 2).join(' ')} Exportez une sauvegarde avant de continuer.` });
  }
  if (!doc) doc = defaultDoc(cat, today);

  let pendingScope = 'all';
  let dirtySinceFileSave = false;
  let suppressDirtyMark = false;
  const store = createStore(doc, localStorage, { onError: (msg) => toast(msg, { kind: 'error' }) });
  const isLocalDev = ['localhost', '127.0.0.1'].includes(window.location.hostname);
  const showCloudUi = isCloudConfigured() || isLocalDev;
  const cloudClient = createCloudClient(CLOUD_CONFIG);
  let conflictDialogOpen = false;
  let cloudSync;
  const cloudCtx = {
    client: cloudClient,
    get sync() { return cloudSync; },
    store,
    cat,
    exportJson: (...a) => exportJson(...a),
    refreshUi: () => render('chrome'),
    onSignedIn: async () => {
      render('chrome');
      await cloudSync.reconcile();
      render('chrome');
      if (isLandingOpen() && cloudSync.getState().state !== 'conflict') {
        enterApp();
      }
    },
    onSignedOut: async ({ clearLocal = false } = {}) => {
      await cloudClient.signOut();
      cloudSync.clearMeta();
      if (clearLocal) {
        clearLinkedFile();
        dirtySinceFileSave = false;
        suppressDirtyMark = true;
        store.replace(defaultDoc(cat, todayISO()));
        suppressDirtyMark = false;
        try { localStorage.removeItem(ACTIVE_GROUP_KEY); } catch { /* ignore */ }
        savedGroup = '';
        ui.groupId = '';
        toast('Déconnecté et cache local vidé.');
      } else {
        toast('Déconnecté. Vos données locales restent disponibles.');
      }
      render('chrome');
    },
    onAccountDeleted: async () => {
      render('chrome');
      toast('Compte cloud et données supprimés.');
    },
  };
  const promptConflictOnce = async (conflict) => {
    if (conflictDialogOpen || !conflict) return;
    conflictDialogOpen = true;
    try { await openSyncChoiceDialog(cloudCtx, conflict); }
    finally { conflictDialogOpen = false; }
  };
  cloudSync = createCloudSync({
    client: cloudClient,
    store,
    cat,
    storage: localStorage,
    hasUserData,
    normalizeDoc,
    onStatusChange: () => render('chrome'),
    onRemoteApply(remoteDoc) {
      firstSetupPending = false;
      suppressDirtyMark = true;
      dirtySinceFileSave = false;
      store.replace(remoteDoc);
      suppressDirtyMark = false;
      ui.date = inYear(remoteDoc, todayISO()) ? todayISO() : remoteDoc.year.debut;
      ui.welcome = false;
    },
    onConflict: (conflict) => { promptConflictOnce(conflict); },
    onNotice: (msg) => toast(msg),
  });
  const openCloudAction = () => {
    if (!cloudClient.isConfigured()) return openCloudSetupDialog();
    if (cloudClient.isAuthenticated()) return openAccountDialog(cloudCtx);
    return openAuthDialog(cloudCtx);
  };
  let savedGroup = '';
  let welcomeDismissed = false;
  try {
    savedGroup = localStorage.getItem(ACTIVE_GROUP_KEY) || '';
    welcomeDismissed = localStorage.getItem(WELCOME_KEY) === '1';
  } catch { /* ignore */ }

  const flushers = new Map();

  const ui = {
    view: doc.preferences.view,
    date: inYear(doc, today) ? today : doc.year.debut,
    groupId: savedGroup,
    niveauId: '',
    annualMode: 'planner',
    annualSubject: '',
    annualFilter: 'all',
    annualHideSeen: false,
    annualPickerOpen: false,
    annualPickerTarget: undefined,
    annualPrioOnly: false,
    annualPickerFilter: '',
    annualPickerQuery: '',
    annualMobileTerm: undefined,
    dashboardQuery: '',
    dashboardSubject: '',
    highlightNotionId: '',
    reminderDismissed: false,
    openTools: { memo: false, prep: false, ideas: false },
    pinnedTools: { memo: false, prep: false, ideas: false },
    welcome: !welcomeDismissed,
  };
  let openedDuringClick = false;

  function syncContext(d) {
    if (d.groups.length <= 1) ui.groupId = '';
    else if (ui.groupId && !d.groups.some((g) => g.id === ui.groupId)) ui.groupId = '';
    const group = d.groups.find((g) => g.id === ui.groupId);
    const role = roleOf(cat, d);
    const niveaux = group?.niveauIds.length ? group.niveauIds : d.profile.niveauIds.length ? d.profile.niveauIds : role?.niveauxDisponibles || [];
    if (!niveaux.includes(ui.niveauId)) ui.niveauId = niveaux[0] || '';
    return niveaux;
  }

  function step(dir) {
    const d = ui.date;
    if (ui.view === 'month') ui.date = addMonths(d, dir);
    else if (ui.view === 'week') ui.date = addDays(d, 7 * dir);
    else if (ui.view === 'day') {
      let n = addDays(d, dir);
      while (weekday(n) > 5) n = addDays(n, dir);
      ui.date = n;
    } else return;
    render('all');
  }

  const ctx = {
    cat,
    ui,
    store,
    doc: () => store.get(),
    niveaux: () => syncContext(store.get()),
    step,
    registerFlush(key, fn) {
      if (fn) flushers.set(key, fn);
      else flushers.delete(key);
    },
    flushPending() {
      for (const fn of flushers.values()) {
        try { fn(); } catch { /* best effort */ }
      }
    },
    goToday() {
      ui.date = todayISO();
      render('all');
    },
    goDate(iso) {
      if (isValidISO(iso)) { ui.date = iso; render('all'); }
    },
    setUI(patch, scope = 'all') {
      Object.assign(ui, patch);
      if (patch.view && patch.view !== store.get().preferences.view) {
        pendingScope = 'all';
        store.update((d) => { d.preferences.view = patch.view; });
      } else {
        render(scope);
      }
    },
    run(fn, opts = {}) {
      pendingScope = opts.scope || 'all';
      let r;
      if (opts.replace) {
        r = store.replace(fn(), { undoLabel: opts.undoLabel }) ? { ok: true } : { ok: false, error: 'Non enregistré.' };
      } else {
        r = store.update(fn, { undoLabel: opts.undoLabel });
      }
      pendingScope = 'all';
      if (!r || r.ok === false) {
        if (!opts.silent) toast(r?.error || 'Action impossible.', { kind: 'error' });
        return r || { ok: false };
      }
      if (opts.success) ctx.toast(opts.success, { undo: opts.undoToast });
      return r;
    },
    toast(msg, { undo = false, kind = 'info' } = {}) {
      toast(msg, { kind, action: undo && store.canUndo() ? 'Annuler' : null, onAction: () => ctx.undo() });
    },
    undo() {
      if (!store.canUndo()) { toast('Rien à annuler.'); return; }
      pendingScope = 'all';
      const label = store.undo();
      if (label) toast(`Annulé : ${label}.`, { action: store.canRedo() ? 'Rétablir' : null, onAction: () => ctx.redo() });
    },
    redo() {
      if (!store.canRedo()) { toast('Rien à rétablir.'); return; }
      pendingScope = 'all';
      const label = store.redo();
      if (label) toast(`Rétabli : ${label}.`);
    },
    isPanelOpen() {
      return Object.values(ui.openTools).some(Boolean);
    },
    openTool(name, { toggle = false } = {}) {
      if (!(name in ui.openTools)) return;
      if (toggle && ui.openTools[name]) { ctx.closeTool(name); return; }
      openedDuringClick = true;
      ctx.flushPending();
      for (const key of Object.keys(ui.openTools)) {
        if (!ui.pinnedTools[key]) ui.openTools[key] = false;
      }
      ui.openTools[name] = true;
      render('chrome-side');
    },
    closeTool(name) {
      if (!(name in ui.openTools)) return;
      ctx.flushPending();
      ui.openTools[name] = false;
      ui.pinnedTools[name] = false;
      if (!ui.openTools.memo) ctx.registerFlush('weekMemo', null);
      render('chrome-side');
      $(`[data-open-section="${name}"]`)?.focus({ preventScroll: true });
    },
    toggleToolPin(name) {
      if (!(name in ui.pinnedTools)) return;
      ctx.flushPending();
      ui.pinnedTools[name] = !ui.pinnedTools[name];
      render('side');
    },
    closeTransientTools(except = '') {
      const closing = Object.keys(ui.openTools).filter((key) => ui.openTools[key] && !ui.pinnedTools[key] && key !== except);
      if (!closing.length) return;
      ctx.flushPending();
      for (const key of closing) ui.openTools[key] = false;
      if (!ui.openTools.memo) ctx.registerFlush('weekMemo', null);
      if (ctx.isPanelOpen()) {
        for (const key of closing) {
          const section = $(`[data-panel-section="${key}"]`);
          if (section) section.hidden = true;
        }
      }
      render('chrome');
    },
    exportJson,
    printCurrent,
    viewHeaderNavHtml(titleText) {
      const d = store.get();
      const info = termWeekInfo(d, ui.date);
      return `<div class="view-nav-cluster">
        <div class="date-nav">
          <button type="button" class="icon-btn btn-nav" data-nav-prev aria-label="Précédent" title="Précédent (←)">${icon('chevronLeft', 'ico')}</button>
          <button type="button" class="btn btn-ghost btn-today" data-nav-today title="Aujourd'hui (A)">Aujourd'hui</button>
          <button type="button" class="icon-btn btn-nav" data-nav-next aria-label="Suivant" title="Suivant (→)">${icon('chevronRight', 'ico')}</button>
          <div class="date-title-wrap">
            <button type="button" class="date-title-btn" data-nav-pick-btn title="Choisir une date">
              <h2 class="view-title">${esc(titleText)}</h2>
              ${icon('calendar', 'ico ico-sm date-title-ico')}
            </button>
            <input type="date" class="sr-date-pick" data-nav-pick value="${esc(ui.date)}" aria-label="Aller à la date">
          </div>
          <span class="term-badge num">${info ? `Étape ${info.termIndex} — Sem. ${info.week}/${info.total}` : 'Hors étape'}</span>
        </div>
      </div>`;
    },
    bindViewHeaderNav(el) {
      el.querySelector('[data-nav-prev]')?.addEventListener('click', () => step(-1));
      el.querySelector('[data-nav-next]')?.addEventListener('click', () => step(1));
      el.querySelector('[data-nav-today]')?.addEventListener('click', () => ctx.goToday());
      const pick = el.querySelector('[data-nav-pick]');
      const pickBtn = el.querySelector('[data-nav-pick-btn]');
      if (pick && pickBtn) {
        pickBtn.addEventListener('click', () => {
          try {
            if (typeof pick.showPicker === 'function') pick.showPicker();
            else pick.focus();
          } catch {
            pick.focus();
          }
        });
        pick.addEventListener('change', (e) => ctx.goDate(e.target.value));
      }
    },
  };

  function isSetupDone(d) {
    const hasTemplate = Object.values(d.timetable.template).some((t) => t && t.catalogId);
    const hasLessons = d.lessons.some((l) => !isBlankLesson(l));
    return (hasTemplate && d.calendarExceptions.length > 0 && d.lessons.length > 0) || hasLessons;
  }

  function toggleTheme() {
    ctx.run((x) => { x.preferences.theme = x.preferences.theme === 'dark' ? 'light' : 'dark'; }, { scope: 'chrome' });
  }

  function renderHeader(d) {
    const isDark = d.preferences.theme === 'dark';
    document.documentElement.classList.toggle('theme-dark', isDark);
    try { localStorage.setItem(THEME_KEY, isDark ? 'dark' : 'light'); } catch { /* ignore */ }
    document.body.dataset.density = d.preferences.density;

    const panelOpen = ctx.isPanelOpen();
    document.body.classList.toggle('tools-open', panelOpen);
    document.body.classList.toggle('tools-pinned', Object.values(ui.pinnedTools).some(Boolean));
    const counts = reminderCounts(d, mondayOf(ui.date));
    const sideRail = $('#sideRail');
    const railHtml = `<button type="button" class="icon-btn panel-rail-button" data-open-section="memo" aria-controls="tool-memo" aria-expanded="${ui.openTools.memo}" title="Mémo de la semaine" aria-label="Mémo de la semaine">${icon('note', 'ico ico-sm')}</button>
      <button type="button" class="icon-btn panel-rail-button" data-open-section="prep" aria-controls="tool-prep" aria-expanded="${ui.openTools.prep}" title="Ne pas oublier" aria-label="Ne pas oublier : ${counts.normal} rappel(s) non prioritaire(s), ${counts.priority} prioritaire(s), ${counts.overdue} en retard">${icon('checklist', 'ico ico-sm')}${!ui.openTools.prep && counts.normal ? `<span class="panel-badge num" aria-hidden="true">${counts.normal > 99 ? '99+' : counts.normal}</span>` : ''}${!ui.openTools.prep && counts.priority ? `<span class="panel-badge panel-badge-priority num" aria-hidden="true">${counts.priority > 99 ? '99+' : counts.priority}</span>` : ''}${!ui.openTools.prep && counts.overdue ? '<span class="panel-badge panel-badge-overdue" aria-hidden="true">!</span>' : ''}</button>
      <button type="button" class="icon-btn panel-rail-button" data-open-section="ideas" aria-controls="tool-ideas" aria-expanded="${ui.openTools.ideas}" title="Bac à idées" aria-label="Bac à idées">${icon('lightbulb', 'ico ico-sm')}</button>`;
    const railState = `${ui.openTools.memo}:${ui.openTools.prep}:${ui.openTools.ideas}:${counts.normal}:${counts.priority}:${counts.overdue}`;
    if (sideRail.dataset.state !== railState) {
      sideRail.innerHTML = railHtml;
      sideRail.dataset.state = railState;
    }
    $('#sideContent').inert = !panelOpen;
    $('#sideContent').setAttribute('aria-hidden', String(!panelOpen));

    // Adaptive single-group vs multi-group switcher
    const multiGroup = d.groups.length > 1;
    const switcher = $('#groupSwitcher');
    if (switcher) switcher.classList.toggle('is-multi', multiGroup);
    const groupLabel = $('#activeGroupLabel');
    const groupSelect = $('#activeGroup');
    const btnGroups = $('#btnGroups');
    const singleBtn = $('#singleGroupBtn');
    if (groupLabel) groupLabel.hidden = !multiGroup;
    if (groupSelect) {
      groupSelect.hidden = !multiGroup;
      if (multiGroup) {
        groupSelect.innerHTML = `<option value="">Tous les groupes</option>${d.groups.map((g) => `<option value="${esc(g.id)}">${esc(g.nom || 'Groupe sans nom')}</option>`).join('')}`;
        groupSelect.value = ui.groupId;
      }
    }
    if (btnGroups) btnGroups.hidden = !multiGroup;
    if (singleBtn) {
      singleBtn.hidden = multiGroup;
      if (!multiGroup) {
        singleBtn.innerHTML = `${icon('users', 'ico ico-sm')}<span>${esc(d.groups[0]?.nom || 'Mon groupe')}</span>`;
      }
    }

    // Desktop left sidebar footer (cloud account + file-first save + settings + theme + status note)
    const cloudInfo = syncStatusInfo(cloudSync.getState(), {
      isConfigured: cloudClient.isConfigured(),
      isAuthenticated: cloudClient.isAuthenticated(),
      isDemo: store.isDemo(),
    });
    const sbAccount = $('#btnSidebarAccount');
    const sbAccountLbl = $('#sidebarAccountLabel');
    const sbSyncDot = $('#sidebarSyncDot');
    const topAccount = $('#btnAccount');
    const topSyncDot = $('#topbarSyncDot');
    const showDot = cloudClient.isAuthenticated() && !store.isDemo();
    if (sbAccount) {
      sbAccount.hidden = !showCloudUi;
      sbAccount.title = cloudClient.isAuthenticated()
        ? `${cloudClient.getUser()?.email || 'Compte'} — ${cloudInfo.label}`
        : cloudInfo.label;
      sbAccount.classList.toggle('is-authed', cloudClient.isAuthenticated());
    }
    if (sbAccountLbl) {
      sbAccountLbl.textContent = cloudClient.isAuthenticated()
        ? (cloudClient.getUser()?.email || 'Mon compte')
        : cloudInfo.label;
    }
    if (sbSyncDot) {
      sbSyncDot.hidden = !showDot;
      sbSyncDot.className = `sync-dot is-${cloudInfo.tone}`;
    }
    if (topAccount) {
      topAccount.hidden = !showCloudUi;
      topAccount.title = sbAccount?.title || cloudInfo.label;
      topAccount.classList.toggle('is-authed', cloudClient.isAuthenticated());
    }
    if (topSyncDot) {
      topSyncDot.hidden = !showDot;
      topSyncDot.className = `sync-dot is-${cloudInfo.tone}`;
    }

    const sbSave = $('#btnSidebarSave');
    const sbSaveLbl = $('#sidebarSaveLabel');
    const sbDot = $('#unsavedDot');
    const showUnsaved = dirtySinceFileSave && !store.isDemo();
    if (sbSave) {
      sbSave.disabled = store.isDemo();
      sbSave.classList.toggle('has-unsaved', showUnsaved);
      sbSave.title = hasLinkedFile()
        ? `Enregistrer dans « ${linkedFileName()} » (Ctrl+S)`
        : 'Enregistrer votre fichier de sauvegarde .json (Ctrl+S)';
    }
    if (sbSaveLbl) {
      sbSaveLbl.textContent = hasLinkedFile() ? 'Enregistrer (Ctrl+S)' : 'Enregistrer (.json)';
    }
    if (sbDot) sbDot.hidden = !showUnsaved;

    const sbTheme = $('#btnSidebarTheme');
    if (sbTheme) {
      sbTheme.innerHTML = `${icon(isDark ? 'sun' : 'moon', 'ico ico-sm')}<span>${isDark ? 'Thème clair' : 'Thème sombre'}</span>`;
    }
    const sbNote = $('#sidebarLocalNote');
    if (sbNote) {
      sbNote.textContent = store.isDemo()
        ? 'Mode démo · rien n’est enregistré'
        : hasLinkedFile()
          ? `Fichier lié : ${linkedFileName()}`
          : cloudClient.isAuthenticated()
            ? cloudInfo.label
            : showUnsaved
              ? 'Modifications non enregistrées (.json)'
              : d.preferences.lastExportAt
                ? `Sauvegarde du ${formatDate(d.preferences.lastExportAt.slice(0, 10), { day: 'numeric', month: 'short' })}`
                : 'Cache local · sauvegardez en .json';
    }

    $('#yearPill').textContent = d.year.libelle || '';
    $('#yearPill').hidden = false;
    $$('.view-tabs [data-view]').forEach((b) => b.setAttribute('aria-current', b.dataset.view === ui.view ? 'page' : 'false'));
    const btnUndo = $('#btnUndo');
    btnUndo.disabled = !store.canUndo();
    btnUndo.title = store.canUndo() ? `Annuler : ${store.undoLabel()} (Ctrl+Z)` : 'Rien à annuler';
    const labels = {
      dashboard: 'Tableau de bord',
      year: `Année ${d.year.libelle}`,
      month: formatDate(ui.date, { month: 'long', year: 'numeric' }),
      week: `${formatDate(mondayOf(ui.date), { day: 'numeric', month: 'short' })} – ${formatDate(addDays(mondayOf(ui.date), 4), { day: 'numeric', month: 'short', year: 'numeric' })}`,
      day: formatDate(ui.date, { weekday: 'long', day: 'numeric', month: 'long' }),
    };
    document.title = `Ma planif — ${labels[ui.view]}`;
  }

  function renderBanners(d) {
    const items = [...startup];
    const cloudState = cloudSync.getState();
    const cloudSyncedOk = cloudClient.isAuthenticated()
      && ['synced', 'idle', 'syncing', 'pending'].includes(cloudState.state);
    if (store.isDemo()) {
      items.push({ kind: 'demo', text: 'Démo 2026-2027 : données fictives avec horaire modèle. Rien n’est enregistré.', action: 'Quitter la démo', run: () => { exitDemo(); toast('Retour à vos données.'); } });
    } else {
      if (cloudState.state === 'conflict' && cloudState.conflict) {
        items.push({ kind: 'warn', text: 'Deux versions de votre planification existent (cet appareil et le cloud).', action: 'Choisir la version', run: () => promptConflictOnce(cloudState.conflict) });
      } else if (cloudState.state === 'expired') {
        items.push({ kind: 'error', text: 'Votre session cloud a expiré. Vos modifications locales restent enregistrées ici.', action: 'Se reconnecter', run: () => openAuthDialog(cloudCtx) });
      } else if (cloudState.state === 'error' && cloudState.message) {
        items.push({ kind: 'warn', text: `Synchro cloud : ${cloudState.message}`, action: 'Réessayer', run: () => cloudSync.flush() });
      }
      if (ui.welcome && !isSetupDone(d)) {
      const hasProfil = d.groups.length > 1 || (d.groups[0]?.nom && d.groups[0].nom !== 'Mon groupe') || d.profile.roleId !== 'titulaire' || d.profile.niveauIds.join(',') !== '4';
      const hasConges = d.calendarExceptions.length > 0;
      const hasTpl = Object.values(d.timetable.template).some((t) => t && t.catalogId);
      const hasLessons = d.lessons.length > 0;
      items.push({
        kind: 'onboarding',
        html: `<div class="onboard-bar">
          <div class="onboard-head">
            <strong>Démarrage rapide</strong>
          </div>
          <div class="onboard-steps">
            <button type="button" class="onboard-step ${hasProfil ? 'is-done' : ''}" data-ob="profil"><span class="step-num">1</span>Profil et niveau</button>
            <button type="button" class="onboard-step ${hasConges ? 'is-done' : ''}" data-ob="calendrier"><span class="step-num">2</span>Année et congés</button>
            <button type="button" class="onboard-step ${hasTpl ? 'is-done' : ''}" data-ob="horaire"><span class="step-num">3</span>Horaire-type</button>
            <button type="button" class="onboard-step ${hasLessons ? 'is-done' : ''}" data-ob-fill ${hasTpl ? '' : 'disabled title="Configurez d’abord votre horaire-type"'}><span class="step-num">4</span>Remplir ma 1re semaine</button>
          </div>
        </div>`,
        action2: 'Essayer la démo',
        run2: () => startDemo(),
        dismiss: () => {
          ui.welcome = false;
          try { localStorage.setItem(WELCOME_KEY, '1'); } catch { /* ignore */ }
        },
      });
    } else if (!cloudSyncedOk && !ui.reminderDismissed && d.lessons.length >= FIRST_BACKUP_MIN_LESSONS) {
      const last = d.preferences.lastExportAt ? Date.parse(d.preferences.lastExportAt) : 0;
      if (!last || Date.now() - last > WEEK_MS) {
        items.push({ kind: 'warn', text: last ? `Dernière sauvegarde .json il y a ${Math.floor((Date.now() - last) / 86400000)} jours. Vos données ne vivent que dans ce navigateur.` : 'Pensez à exporter une sauvegarde .json : vos données ne vivent que dans ce navigateur.', action: 'Exporter maintenant', run: exportJson, dismiss: () => { ui.reminderDismissed = true; } });
      }
    }
    }
    const host = $('#banners');
    host.innerHTML = items.map((b, i) => `<div class="banner banner-${b.kind}" role="${b.kind === 'error' ? 'alert' : 'status'}">${b.html || `<span>${esc(b.text)}</span>`}
      ${b.action ? `<button type="button" class="btn btn-sm btn-primary" data-b="${i}" data-k="run">${esc(b.action)}</button>` : ''}
      ${b.action2 ? `<button type="button" class="btn btn-sm btn-ghost" data-b="${i}" data-k="run2">${esc(b.action2)}</button>` : ''}
      ${b.dismiss || b.kind === 'error' ? `<button type="button" class="icon-btn btn-sm" data-b="${i}" data-k="dismiss" aria-label="Masquer">${icon('close', 'ico ico-sm')}</button>` : ''}</div>`).join('');
    host.onclick = (e) => {
      if (e.target.closest('[data-ob-fill]')) { applyTemplateDialog(ctx, mondayOf(ui.date)); return; }
      const ob = e.target.closest('[data-ob]');
      if (ob) { openSettings(ctx, ob.dataset.ob, { onboarding: true }); return; }
      const b = e.target.closest('[data-b]');
      if (!b) return;
      const item = items[Number(b.dataset.b)];
      if (b.dataset.k === 'dismiss') {
        if (item.dismiss) item.dismiss(); else startup.splice(startup.indexOf(item), 1);
        render('chrome');
      } else item[b.dataset.k]?.();
    };
  }

  function renderLandingInfo(d) {
    const authed = cloudClient.isAuthenticated();
    const configured = cloudClient.isConfigured();
    const isDemo = store.isDemo();
    const hasData = hasUserData(d);
    const modesEl = $('#landingModes');
    const cardCloud = $('#landingCardCloud');
    const cardLocal = $('#landingCardLocal');
    const cardSingle = $('#landingCardSingle');
    const leadEl = $('#landingLead');
    const demoBtn = $('#btnLandingDemo');
    if (demoBtn) demoBtn.hidden = isDemo;

    const cloudState = cloudSync.getState();
    const cloudInfo = syncStatusInfo(cloudState, {
      isConfigured: configured,
      isAuthenticated: authed,
      isDemo,
    });

    const singleMode = isDemo || !showCloudUi || !configured || authed;
    if (modesEl) modesEl.classList.toggle('is-single', singleMode);
    if (cardCloud) cardCloud.hidden = singleMode;
    if (cardLocal) cardLocal.hidden = singleMode;
    if (cardSingle) cardSingle.hidden = !singleMode;

    if (singleMode) {
      const statusEl = $('#landingSingleStatus');
      const titleEl = $('#landingSingleTitle');
      const descEl = $('#landingSingleDesc');
      const enterLbl = $('#btnEnterSingleLabel');
      const altBtn = $('#btnLandingSingleAlt');

      if (isDemo) {
        if (leadEl) leadEl.textContent = 'Vous explorez actuellement une planification fictive.';
        if (statusEl) statusEl.innerHTML = '<span class="landing-status-dot is-muted"></span><span>Mode démonstration</span>';
        if (titleEl) titleEl.textContent = 'Planification de démonstration';
        if (descEl) descEl.textContent = 'Données fictives : rien n’est enregistré sur votre appareil ni dans un compte.';
        if (enterLbl) enterLbl.textContent = 'Continuer la démo';
        if (altBtn) {
          altBtn.hidden = false;
          altBtn.textContent = 'Revenir à l’écran d’accueil';
        }
      } else if (authed) {
        const email = cloudClient.getUser()?.email || '';
        const dotCls = cloudInfo.tone === 'danger' ? 'is-danger' : cloudInfo.tone === 'warn' ? 'is-warn' : '';
        if (leadEl) leadEl.textContent = 'Bon retour. Votre planification est prête et se met à jour sur tous vos appareils.';
        if (statusEl) {
          statusEl.innerHTML = `<span class="landing-status-dot ${dotCls}"></span><span>${esc(email ? `${email} · ${cloudInfo.short}` : cloudInfo.label)}</span>`;
        }
        if (titleEl) titleEl.textContent = 'Ma planification';
        if (descEl) {
          descEl.textContent = hasData
            ? `Votre planification (${d.lessons.length} séance(s)) est prête sur cet appareil.`
            : 'Votre compte est prêt. Configurez votre horaire et votre année scolaire en quelques minutes.';
        }
        if (enterLbl) enterLbl.textContent = hasData ? 'Ouvrir ma planification' : 'Configurer mon année';
        if (altBtn) {
          altBtn.hidden = false;
          altBtn.textContent = cloudState.state === 'expired' ? 'Se reconnecter' : 'Gérer mon compte';
        }
      } else {
        if (leadEl) leadEl.textContent = 'Horaire, notions du programme et suivi annuel réunis au même endroit. Prenez le contrôle de votre planif.';
        if (statusEl) statusEl.innerHTML = '<span class="landing-status-dot is-muted"></span><span>Sur cet appareil</span>';
        if (titleEl) titleEl.textContent = 'Ma planification';
        if (descEl) {
          descEl.textContent = d.lessons.length > 0
            ? `Votre planification (${d.lessons.length} séance(s)) vous attend sur cet appareil.`
            : 'Envie de travailler simplement sur cet appareil ? Configurez votre horaire et votre année scolaire ici.';
        }
        if (enterLbl) enterLbl.textContent = hasData ? 'Ouvrir ma planification' : 'Configurer mon année';
        if (altBtn) altBtn.hidden = true;
      }
      setLandingInfo({ year: d.year.libelle || '', info: '' });
      return;
    }

    if (leadEl) leadEl.textContent = 'Horaire, notions du programme et suivi annuel réunis au même endroit. Prenez le contrôle de votre planif.';
    cardCloud?.classList.add('is-featured');
    cardLocal?.classList.remove('is-featured');
    $('#btnLandingCloud')?.classList.add('landing-button-primary');
    $('#btnEnter')?.classList.remove('landing-button-primary');

    const cloudBadge = $('#landingCloudBadge');
    const cloudDesc = $('#landingCloudDesc');
    if (cloudBadge) cloudBadge.textContent = 'Synchronisé';
    if (cloudDesc) {
      cloudDesc.textContent = 'Envie d’accéder à votre planification où que vous soyez ? Connectez-vous pour synchroniser vos données sur tous vos appareils.';
    }

    const localDesc = $('#landingLocalDesc');
    const enterLbl = $('#btnEnterLabel');
    if (localDesc) {
      if (d.preferences.lastExportAt) {
        localDesc.textContent = `Envie de travailler simplement sur cet appareil, même sans Internet ? Vos données restent ici (dernière copie enregistrée le ${formatDate(d.preferences.lastExportAt.slice(0, 10), { day: 'numeric', month: 'short' })}).`;
      } else {
        localDesc.textContent = 'Envie de travailler simplement sur cet appareil, même sans Internet ? Vos données restent ici et vous pourrez enregistrer une copie en fichier à tout moment.';
      }
    }
    if (enterLbl) enterLbl.textContent = hasData ? 'Ouvrir ma planification' : 'Commencer sans compte';
    setLandingInfo({ year: d.year.libelle || '', info: '' });
  }

  function render(scope = 'all') {
    const d = store.get();
    ui.view = d.preferences.view in VIEWS ? d.preferences.view : 'week';
    syncContext(d);
    const focusSel = scope !== 'chrome' ? captureFocusTarget() : null;
    renderHeader(d);
    renderBanners(d);
    renderLandingInfo(d);

    if (scope === 'all') {
      const main = $('#view');
      const scrolls = captureScrolls(main);
      const viewChanged = main.dataset.view !== ui.view;
      for (const k of ['onclick', 'oninput', 'onchange', 'onkeydown', 'ondragstart', 'ondragend', 'ondragover', 'ondragleave', 'ondrop']) main[k] = null;
      main.dataset.view = ui.view;
      VIEWS[ui.view](ctx, main);
      restoreScrolls(main, scrolls);
      if (viewChanged) {
        main.classList.remove('view-enter');
        void main.offsetWidth;
        main.classList.add('view-enter');
      }
    }

    if ((scope === 'all' || scope === 'side' || scope === 'chrome-side') && (ctx.isPanelOpen() || !$('#sideContent').firstElementChild)) {
      renderSidePanel(ctx, $('#sideContent'));
    }

    if (focusSel) {
      const target = document.querySelector(focusSel);
      target?.focus?.({ preventScroll: true });
    }

    if (ui.highlightNotionId && ui.view === 'year') {
      const row = document.querySelector(`[data-notion-row="${CSS.escape(ui.highlightNotionId)}"]`);
      ui.highlightNotionId = '';
      if (row) {
        row.scrollIntoView({ behavior: 'auto', block: 'center' });
        row.classList.add('is-flash');
        setTimeout(() => row.classList.remove('is-flash'), 2300);
      }
    }
  }

  async function exportJson({ saveAs = false } = {}) {
    if (store.isDemo()) {
      toast('Quittez la démo pour enregistrer votre propre fichier .json.');
      return false;
    }
    ctx.flushPending();
    const d = store.get();
    const res = await saveJsonFile(exportFilename(d, todayISO()), JSON.stringify(d, null, 2), { saveAs });
    if (!res.ok) return false;
    dirtySinceFileSave = false;
    suppressDirtyMark = true;
    pendingScope = 'chrome';
    store.update((x) => { x.preferences.lastExportAt = new Date().toISOString(); });
    pendingScope = 'all';
    suppressDirtyMark = false;
    if (res.mode === 'file') {
      toast(`Enregistré dans « ${res.name} ».`);
    } else {
      toast('Sauvegarde .json téléchargée — conservez-la dans OneDrive ou sur votre ordinateur.');
    }
    return true;
  }

  async function importJson(droppedFile = null) {
    let file = droppedFile;
    let handle = null;
    if (!file) {
      const picked = await openJsonFile();
      if (!picked) return false;
      file = picked.file;
      handle = picked.handle;
    }
    let raw;
    try { raw = JSON.parse(await file.text()); } catch { toast('Ce fichier n’est pas un JSON valide.', { kind: 'error' }); return false; }
    const { doc: next, errors, warnings } = normalizeDoc(raw, cat);
    if (errors.length) {
      await formDialog({ title: 'Import refusé', body: `<p>Le fichier n'a pas été importé ; vos données actuelles sont intactes.</p><ul class="preview-list">${errors.slice(0, 12).map((e) => `<li>${esc(e)}</li>`).join('')}</ul>`, actions: [{ label: 'Fermer', value: 'ok', primary: true }] });
      return false;
    }
    const cur = store.get();
    const curHasData = hasUserData(cur);
    const res = await formDialog({
      title: 'Ouvrir une sauvegarde',
      body: `<p>${curHasData ? 'Remplacer les données actuelles par' : 'Ouvrir la sauvegarde'} « <strong>${esc(next.year.libelle)}</strong> » ?</p>
        <div class="import-compare">
          <div><small>Actuel (${esc(cur.year.libelle)})</small><strong class="num">${cur.lessons.length} séance(s) · ${cur.ideas.length} idée(s)</strong></div>
          <div><small>Fichier (${esc(next.year.libelle)})</small><strong class="num">${next.lessons.length} séance(s) · ${next.ideas.length} idée(s)</strong></div>
        </div>
        ${warnings.length ? `<ul class="preview-list warn">${warnings.map((w) => `<li>${esc(w)}</li>`).join('')}</ul>` : ''}
        <p class="hint">Ctrl+Z annule l'import après coup.${handle ? ' Enregistrer (Ctrl+S) mettra directement à jour ce fichier.' : ''}</p>`,
      actions: curHasData
        ? [
          { label: 'Annuler', value: 'cancel' },
          { label: 'Ouvrir', value: 'import' },
          { label: 'Enregistrer l’actuel puis ouvrir', value: 'backup_import', primary: true, icon: icon('save', 'ico ico-sm') },
        ]
        : [
          { label: 'Annuler', value: 'cancel' },
          { label: 'Ouvrir', value: 'import', primary: true, icon: icon('upload', 'ico ico-sm') },
        ],
    });
    if (!res || res.action === 'cancel') return false;
    if (res.action === 'backup_import' && !(await exportJson({ saveAs: true }))) return false;
    if (store.isDemo()) exitDemo();
    attachFileHandle(handle);
    dirtySinceFileSave = false;
    suppressDirtyMark = true;
    const replaced = store.replace(next, { undoLabel: 'import' });
    suppressDirtyMark = false;
    if (replaced) {
      firstSetupPending = false;
      ui.date = inYear(next, todayISO()) ? todayISO() : next.year.debut;
      ui.welcome = false;
      ctx.toast(handle ? `Fichier « ${file.name} » ouvert (Ctrl+S l’enregistrera directement).` : 'Sauvegarde ouverte.', { undo: true });
      return true;
    }
    return false;
  }

  async function newYear() {
    if (store.isDemo()) { toast('Quittez la démo avant de créer une nouvelle année.'); return; }
    let keepAnnual = true;
    const res = await formDialog({
      title: 'Nouvelle année (cloner)',
      body: `<p>Créer une nouvelle année à partir de celle-ci ? Profil, groupes, horaire, couleurs, blocs perso, tags, routines et bloc de suppléance sont conservés ; séances, suivi, mémos et pédagos/congés sont vidés.</p>
        <label class="check"><input type="checkbox" name="keepAnnual" checked> Conserver mon planificateur annuel (thèmes, notions ciblées et compétences au bulletin)</label>
        <p class="hint" style="margin:0">Une sauvegarde .json de l’année actuelle sera d’abord enregistrée. Vérifiez ensuite les dates et regénérez vos routines dans Paramètres › Horaire.</p>`,
      actions: [{ label: 'Annuler', value: 'cancel' }, { label: 'Sauvegarder puis cloner', value: 'ok', primary: true, icon: icon('refresh', 'ico ico-sm') }],
      onSubmit(_, form) {
        keepAnnual = Boolean(form.keepAnnual?.checked);
        return true;
      },
    });
    if (!res || res.action !== 'ok') return;
    if (!(await exportJson())) return;
    clearLinkedFile();
    const next = cloneForNewYear(store.get(), { keepAnnualTargets: keepAnnual });
    if (store.replace(next, { undoLabel: 'nouvelle année' })) {
      ui.date = next.year.debut;
      openSettings(ctx, 'annee');
    }
  }

  function startDemo() {
    if (store.isDemo()) return;
    const demo = buildDemoDoc(cat, todayISO());
    demo.preferences.theme = store.get().preferences.theme;
    store.enterDemo(demo);
    ui.date = inYear(store.get(), todayISO()) ? todayISO() : store.get().year.debut;
    ui.groupId = '';
    render('all');
  }

  function exitDemo() {
    ui.groupId = savedGroup;
    store.exitDemo();
  }

  async function eraseAll() {
    const signedIn = cloudClient.isAuthenticated();
    const ok = await confirmDialog(
      signedIn
        ? 'Effacer toutes les données de ce navigateur et vous déconnecter ? Votre compte cloud restera intact.'
        : 'Effacer toutes les données de ce navigateur ? Cette action ne peut pas être annulée après rechargement.',
      { title: 'Tout effacer', ok: 'Exporter puis effacer', danger: true },
    );
    if (!ok) return;
    await exportJson();
    if (signedIn) {
      await cloudClient.signOut();
      cloudSync.clearMeta();
    }
    clearLinkedFile();
    dirtySinceFileSave = false;
    ui.welcome = true;
    try { localStorage.removeItem(WELCOME_KEY); } catch { /* ignore */ }
    store.replace(defaultDoc(cat, todayISO()), { undoLabel: 'effacement' });
  }

  async function cleanBlanks() {
    const blanks = store.get().lessons.filter(isBlankLesson).length;
    if (!blanks) { toast('Aucune séance vide à nettoyer.'); return; }
    const ok = await confirmDialog(`Supprimer ${blanks} séance(s) vide(s) non modifiée(s) (« À planifier… » sans notes, notions ni matériel) ?`, {
      title: 'Nettoyer les séances vides', ok: 'Nettoyer',
      details: '<p class="hint">Vos séances remplies, faites ou verrouillées sont intactes. Ctrl+Z annule le nettoyage.</p>',
    });
    if (!ok) return;
    ctx.run((d) => clearBlankLessons(d), { undoLabel: 'nettoyage séances vides', success: `${blanks} séance(s) vide(s) retirée(s).`, undoToast: true });
  }

  function printCurrent() {
    ctx.flushPending();
    const d = store.get();
    if (ui.view === 'year' || ui.view === 'dashboard') printAnnual(ctx);
    else if (ui.view === 'day') printHtml('sub', substitutionHtml(projectSubstitution(d, cat, ui.date, { groupId: ui.groupId })));
    else {
      const monday = mondayOf(ui.date);
      printHtml('week', weekHtml(d, cat, projectWeek(d, cat, monday, ui.groupId), `Semaine du ${formatDate(monday, { day: 'numeric', month: 'long', year: 'numeric' })}`, d.weekMemos?.[monday] || '', { groupId: ui.groupId }));
    }
  }

  // Dynamic --topbar-h for sticky side-panel and sticky annual table headers.
  const topbarEl = $('#topbar');
  const syncTopbarHeight = () => {
    if (topbarEl) document.documentElement.style.setProperty('--topbar-h', `${Math.ceil(topbarEl.getBoundingClientRect().height)}px`);
  };
  syncTopbarHeight();
  if (typeof ResizeObserver === 'function' && topbarEl) {
    new ResizeObserver(syncTopbarHeight).observe(topbarEl);
  }
  window.addEventListener('resize', syncTopbarHeight);

  // Sync across multiple browser tabs on the same localStorage keys.
  window.addEventListener('storage', (e) => {
    if (e.key === AUTH_STORAGE_KEY) {
      cloudClient.syncSessionFromStorage();
      render('chrome');
      return;
    }
    if (e.key === CLOUD_META_KEY) {
      cloudSync.syncMetaFromStorage();
      render('chrome');
      return;
    }
    if (e.key !== STORAGE_KEY || store.isDemo()) return;
    const reloaded = loadDoc(localStorage, cat);
    if (reloaded.doc && !reloaded.errors.length) {
      firstSetupPending = false;
      suppressDirtyMark = true;
      store.replace(reloaded.doc);
      suppressDirtyMark = false;
      toast('Données synchronisées depuis un autre onglet.');
    }
  });

  let reminderDay = todayISO();
  function refreshReminderDay() {
    const day = todayISO();
    if (day === reminderDay) return;
    reminderDay = day;
    ctx.flushPending();
    render(ctx.isPanelOpen() ? 'side' : 'chrome');
  }
  function scheduleReminderDay() {
    const midnight = new Date();
    midnight.setHours(24, 0, 0, 0);
    setTimeout(() => {
      refreshReminderDay();
      scheduleReminderDay();
    }, midnight - Date.now() + 100);
  }
  scheduleReminderDay();

  // Flush debounced edits before print, tab hide, reconnect, or page close
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      ctx.flushPending();
      cloudSync.flush({ keepalive: true });
    } else if (document.visibilityState === 'visible') {
      refreshReminderDay();
      cloudSync.checkRemoteUpdates();
    }
  });
  window.addEventListener('online', () => {
    cloudSync.flush();
  });
  window.addEventListener('pagehide', () => {
    ctx.flushPending();
    cloudSync.flush({ keepalive: true });
  });
  window.addEventListener('beforeprint', () => {
    ctx.flushPending();
    const root = document.getElementById('print-root');
    if (document.body.dataset.print || !root || root.innerHTML) return;
    const d = store.get();
    if (ui.view === 'year' || ui.view === 'dashboard') {
      const { mode, html } = annualPrintPayload(ctx);
      root.innerHTML = html;
      document.body.dataset.print = mode;
    } else if (ui.view === 'day') {
      root.innerHTML = substitutionHtml(projectSubstitution(d, cat, ui.date, { groupId: ui.groupId }));
      document.body.dataset.print = 'sub';
    } else {
      const monday = mondayOf(ui.date);
      root.innerHTML = weekHtml(d, cat, projectWeek(d, cat, monday, ui.groupId), `Semaine du ${formatDate(monday, { day: 'numeric', month: 'long', year: 'numeric' })}`, d.weekMemos?.[monday] || '', { groupId: ui.groupId });
      document.body.dataset.print = 'week';
    }
  });
  window.addEventListener('afterprint', () => {
    delete document.body.dataset.print;
    const root = document.getElementById('print-root');
    if (root) root.innerHTML = '';
  });

  // Landing & Header events
  $('#btnLandingDemo').disabled = false;
  $('#btnLandingDemo').onclick = () => { enterApp({ immediate: true }); startDemo(); };
  $('#btnLandingSignup')?.addEventListener('click', () => {
    if (!cloudClient.isConfigured()) return openCloudSetupDialog();
    return openAuthDialog(cloudCtx, { initialMode: 'signup' });
  });
  $('#btnLandingSingleAlt')?.addEventListener('click', () => {
    if (store.isDemo()) { exitDemo(); toast('Mode démonstration fermé.'); return; }
    if (cloudSync.getState().state === 'expired') return openAuthDialog(cloudCtx, { initialMode: 'login' });
    return openCloudAction();
  });

  document.addEventListener('pointerdown', (e) => {
    document.querySelectorAll('.actions-disclosure[open]').forEach((details) => {
      if (!details.contains(e.target)) details.open = false;
    });
  });
  document.addEventListener('click', () => { openedDuringClick = false; }, true);
  document.addEventListener('click', (e) => {
    const action = e.target.closest?.('.actions-list button');
    if (action) action.closest('details').open = false;
  });
  document.addEventListener('keydown', (e) => {
    const details = e.target.closest?.('.actions-disclosure[open]');
    if (e.key !== 'Escape' || !details) return;
    e.preventDefault();
    details.open = false;
    details.querySelector('summary').focus();
  });

  $$('.view-tabs [data-view]').forEach((b) => b.addEventListener('click', () => ctx.setUI({ view: b.dataset.view })));
  $('#activeGroup').onchange = (e) => {
    const groupId = e.target.value;
    if (!store.isDemo()) {
      savedGroup = groupId;
      try { localStorage.setItem(ACTIVE_GROUP_KEY, groupId); }
      catch { toast('Le groupe sélectionné ne pourra pas être mémorisé.', { kind: 'error' }); }
    }
    ctx.setUI({ groupId });
  };
  $('#btnGroups').onclick = () => openSettings(ctx, 'profil');
  $('#singleGroupBtn')?.addEventListener('click', () => openSettings(ctx, 'profil'));
  $('#btnSidebarAccount')?.addEventListener('click', openCloudAction);
  $('#btnAccount')?.addEventListener('click', openCloudAction);
  $('#btnLandingCloud')?.addEventListener('click', () => {
    if (!cloudClient.isConfigured()) return openCloudSetupDialog();
    return openAuthDialog(cloudCtx, { initialMode: 'login' });
  });
  $('#btnSidebarSave')?.addEventListener('click', () => exportJson());
  $('#btnSidebarSettings')?.addEventListener('click', () => openSettings(ctx));
  $('#btnSidebarTheme')?.addEventListener('click', toggleTheme);
  $('#btnUndo').onclick = () => ctx.undo();
  $('#sideRail').onclick = (e) => {
    const button = e.target.closest('[data-open-section]');
    if (!button) return;
    const name = button.dataset.openSection;
    ctx.openTool(name, { toggle: true });
    if (ui.openTools[name]) $(`[data-panel-section="${name}"] textarea, [data-panel-section="${name}"] input`)?.focus({ preventScroll: true });
  };
  document.addEventListener('click', (e) => {
    if (openedDuringClick) return;
    const path = e.composedPath();
    if (path.includes($('#sideRail'))) return;
    const section = path.find((node) => node.dataset?.panelSection);
    ctx.closeTransientTools(section?.dataset.panelSection || '');
  });

  let lastNarrow = isNarrow();
  let lastCompact = isCompactDesktop();
  const onViewportChange = () => {
    const nowNarrow = isNarrow();
    const nowCompact = isCompactDesktop();
    if (nowNarrow !== lastNarrow || nowCompact !== lastCompact) {
      lastNarrow = nowNarrow;
      lastCompact = nowCompact;
      render('chrome-side');
    }
  };
  narrowMq.addEventListener('change', onViewportChange);
  compactDesktopMq.addEventListener('change', onViewportChange);
  window.addEventListener('resize', onViewportChange);

  $('#btnSearchToggle').onclick = () => {
    const header = $('#topbar');
    const open = header.classList.toggle('search-open');
    $('#btnSearchToggle').setAttribute('aria-expanded', String(open));
    syncTopbarHeight();
    if (open) $('#search').focus();
  };

  $('#btnMenu').onclick = (e) => {
    const d = store.get();
    const blankCount = d.lessons.filter(isBlankLesson).length;
    const printLabel = ui.view === 'year' || ui.view === 'dashboard' ? 'Imprimer la planification annuelle' : ui.view === 'day' ? 'Imprimer la feuille de suppléance' : 'Imprimer la semaine';
    const lastExp = d.preferences.lastExportAt
      ? `Dernière sauvegarde : ${formatDate(d.preferences.lastExportAt.slice(0, 10), { day: 'numeric', month: 'short', year: 'numeric' })}`
      : 'Aucune sauvegarde .json encore';
    openMenu(e.currentTarget, [
      { section: 'Planification' },
      { label: 'Paramètres', icon: icon('settings', 'ico ico-sm'), run: () => openSettings(ctx) },
      { label: 'Horaire et horaire-type', icon: icon('clock', 'ico ico-sm'), run: () => openSettings(ctx, 'horaire') },
      ui.view !== 'week' && { label: 'Remplir cette semaine (horaire-type)', icon: icon('grid', 'ico ico-sm'), run: () => applyTemplateDialog(ctx, mondayOf(ui.date)) },
      ui.view !== 'week' && { label: 'Dupliquer la semaine', icon: icon('copy', 'ico ico-sm'), run: () => duplicateWeekDialog(ctx, mondayOf(ui.date)) },
      { label: "Mini-bilan de l'étape", icon: icon('chart', 'ico ico-sm'), run: () => { const info = termWeekInfo(store.get(), ui.date); openTermReport(ctx, info ? info.termIndex - 1 : 0); } },
      { label: printLabel, icon: icon('print', 'ico ico-sm'), run: printCurrent },
      blankCount > 0 && { label: `Nettoyer ${blankCount} séance(s) vide(s)…`, icon: icon('broom', 'ico ico-sm'), run: cleanBlanks },
      '-',
      { section: 'Sauvegarde et archives' },
      showCloudUi && (() => {
        const cInfo = syncStatusInfo(cloudSync.getState(), {
          isConfigured: cloudClient.isConfigured(),
          isAuthenticated: cloudClient.isAuthenticated(),
          isDemo: store.isDemo(),
        });
        return {
          label: cloudClient.isAuthenticated()
            ? `Compte cloud (${cloudClient.getUser()?.email || ''})`
            : cloudClient.isConfigured()
              ? 'Se connecter / Synchroniser…'
              : 'Synchro cloud (à configurer)…',
          icon: icon(cInfo.iconName, 'ico ico-sm'),
          run: openCloudAction,
        };
      })(),
      { label: hasLinkedFile() ? `Enregistrer (${linkedFileName()})` : 'Enregistrer (.json)  Ctrl+S', icon: icon('save', 'ico ico-sm'), disabled: store.isDemo(), run: () => exportJson() },
      hasLinkedFile() && { label: 'Enregistrer une copie (.json)…', icon: icon('download', 'ico ico-sm'), disabled: store.isDemo(), run: () => exportJson({ saveAs: true }) },
      { label: 'Ouvrir un fichier (.json)…', icon: icon('upload', 'ico ico-sm'), run: () => importJson() },
      { label: 'Puiser dans une sauvegarde (.json)…', icon: icon('archive', 'ico ico-sm'), run: () => pickFromBackupDialog(ctx) },
      { label: 'Nouvelle année (cloner)…', icon: icon('refresh', 'ico ico-sm'), run: newYear },
      store.isDemo() ? { label: 'Quitter la démo', icon: icon('close', 'ico ico-sm'), run: exitDemo } : { label: 'Mode Démo', icon: icon('sparkles', 'ico ico-sm'), run: startDemo },
      { meta: lastExp },
      '-',
      { section: 'Affichage et aide' },
      { label: d.preferences.theme === 'dark' ? 'Passer au thème clair' : 'Passer au thème sombre', icon: icon(d.preferences.theme === 'dark' ? 'sun' : 'moon', 'ico ico-sm'), run: toggleTheme },
      { label: d.preferences.density === 'compact' ? 'Densité confort' : 'Densité compacte', icon: icon('densityCompact', 'ico ico-sm'), run: () => ctx.run((x) => { x.preferences.density = x.preferences.density === 'compact' ? 'confort' : 'compact'; }, { scope: 'chrome' }) },
      { label: 'Raccourcis clavier (?)', icon: icon('keyboard', 'ico ico-sm'), run: shortcutsHelpDialog },
      { label: 'À propos', icon: icon('info', 'ico ico-sm'), run: openAbout },
      { label: 'Sources pédagogiques', icon: icon('info', 'ico ico-sm'), run: () => openSources(cat) },
      '-',
      { section: 'Zone sensible' },
      { label: 'Tout effacer…', icon: icon('trash', 'ico ico-sm'), danger: true, disabled: store.isDemo(), run: eraseAll },
    ]);
  };

  // Omniscient search (lessons, ideas, PDA notions, memos & day notes)
  const input = $('#search');
  const results = $('#searchResults');
  let found = [];
  let timer;
  const closeSearch = () => { clearTimeout(timer); results.hidden = true; input.setAttribute('aria-expanded', 'false'); };
  const closeMobileSearchBar = () => {
    $('#topbar')?.classList.remove('search-open');
    $('#btnSearchToggle')?.setAttribute('aria-expanded', 'false');
    syncTopbarHeight();
  };
  const choose = (r) => {
    closeSearch();
    closeMobileSearchBar();
    if (!r) return;
    if (r.kind === 'lesson') {
      ctx.setUI({ date: r.date, view: ui.view === 'year' ? 'week' : ui.view });
      openLessonDialog(ctx, r.id);
    } else if (r.kind === 'idea') {
      ctx.openTool('ideas');
      setTimeout(() => $(`[data-idea="${CSS.escape(r.id)}"]`)?.focus(), 50);
    } else if (r.kind === 'memo') {
      ctx.setUI({ date: r.date, view: 'week' });
      ctx.openTool('memo');
    } else if (r.kind === 'dayNote') {
      ctx.setUI({ date: r.date, view: 'day' });
    } else {
      const n = cat.notionById.get(r.id);
      if (!n) return;
      const niveaux = syncContext(store.get());
      const nv = niveaux.includes(ui.niveauId) && n.niveaux.includes(ui.niveauId)
        ? ui.niveauId
        : n.niveaux.find((x) => niveaux.includes(x));
      if (!nv) {
        openNotionLessonsDialog(ctx, n.id);
        return;
      }
      ctx.setUI({ view: 'year', annualMode: 'tracking', annualSubject: n.matiereId, annualFilter: 'all', highlightNotionId: n.id, niveauId: nv });
    }
  };
  const updateSearch = (expanded = false) => {
    clearTimeout(timer);
    if (!input.value.trim()) {
      found = [];
      results.innerHTML = '';
      closeSearch();
      return;
    }
    const options = { groupId: ui.groupId, niveauId: ui.niveauId };
    const all = search(store.get(), cat, input.value, 25, todayISO(), { ...options, expanded: true });
    found = expanded ? all : search(store.get(), cat, input.value, 25, todayISO(), options);
    if (!found.length) {
      results.innerHTML = '<li class="search-empty" role="presentation">Aucun résultat</li>';
    } else {
      let lastGroup = '';
      results.innerHTML = found.map((r, i) => {
        const head = r.group && r.group !== lastGroup ? `<li class="search-group" role="presentation">${esc(r.group)}</li>` : '';
        lastGroup = r.group;
        return `${head}<li role="option" data-i="${i}" tabindex="-1" style="--c:${esc(r.color || 'var(--line)')}"><strong>${esc(r.title)}</strong><small>${esc(r.subtitle || '')}</small></li>`;
      }).join('');
      if (all.length > found.length) {
        results.innerHTML += `<li role="option" data-more tabindex="-1"><strong>Afficher les ${all.length - found.length} autres résultats</strong></li>`;
      }
    }
    results.hidden = false;
    input.setAttribute('aria-expanded', 'true');
  };
  input.addEventListener('input', () => {
    clearTimeout(timer);
    found = [];
    closeSearch();
    timer = setTimeout(() => updateSearch(), 60);
  });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); updateSearch(); choose(found[0]); }
    if (e.key === 'Escape') { clearTimeout(timer); input.value = ''; found = []; closeSearch(); closeMobileSearchBar(); }
    if (e.key === 'ArrowDown') { e.preventDefault(); if (results.hidden) updateSearch(); results.querySelector('[data-i], [data-more]')?.focus(); }
  });
  results.addEventListener('keydown', (e) => {
    const li = e.target.closest('[data-i], [data-more]');
    if (!li) return;
    const opts = [...results.querySelectorAll('[data-i], [data-more]')];
    const idx = opts.indexOf(li);
    if (e.key === 'Enter') {
      e.preventDefault();
      if (li.hasAttribute('data-more')) { updateSearch(true); results.querySelector(`[data-i="${idx}"]`)?.focus(); }
      else choose(found[Number(li.dataset.i)]);
    }
    if (e.key === 'ArrowDown') { e.preventDefault(); opts[idx + 1]?.focus(); }
    if (e.key === 'ArrowUp') { e.preventDefault(); (opts[idx - 1] || input).focus(); }
    if (e.key === 'Escape') { e.preventDefault(); closeSearch(); input.focus(); }
  });
  results.addEventListener('click', (e) => {
    if (e.target.closest('[data-more]')) { const idx = found.length; updateSearch(true); results.querySelector(`[data-i="${idx}"]`)?.focus(); return; }
    const li = e.target.closest('[data-i]');
    if (li) choose(found[Number(li.dataset.i)]);
  });
  document.addEventListener('pointerdown', (e) => { if (!e.target.closest('.search')) closeSearch(); });

  // Global shortcuts (Ctrl+S always saves file even while typing; others bypassed in dialogs/menus)
  document.addEventListener('keydown', (e) => {
    const k = e.key.toLowerCase();
    if ((e.ctrlKey || e.metaKey) && k === 's' && !isLandingOpen()) {
      e.preventDefault();
      exportJson();
      return;
    }
    if (isLandingOpen() || document.querySelector('dialog[open]') || isMenuOpen() || !results.hidden) return;
    const typing = e.target.closest?.('input, textarea, select, [contenteditable]');
    if ((e.ctrlKey || e.metaKey) && !typing) {
      if (k === 'z' && !e.shiftKey) { e.preventDefault(); ctx.undo(); return; }
      if ((k === 'z' && e.shiftKey) || k === 'y') { e.preventDefault(); ctx.redo(); return; }
    }
    if (e.key === 'Escape' && ui.view === 'year' && ui.annualPickerOpen) {
      if (e.target.matches?.('[data-picker-search]') && e.target.value) {
        e.target.value = '';
        e.target.dispatchEvent(new Event('input', { bubbles: true }));
        return;
      }
      if (e.key === 'Escape' && e.target.closest?.('#sideContent')) {
        ctx.closeTransientTools();
        return;
      }
      e.preventDefault();
      ctx.setUI({ annualPickerOpen: false });
      return;
    }
    if (typing) return;
    if (e.key === '/' || ((e.ctrlKey || e.metaKey) && k === 'k')) {
      e.preventDefault();
      $('#topbar').classList.add('search-open');
      $('#btnSearchToggle').setAttribute('aria-expanded', 'true');
      syncTopbarHeight();
      input.focus();
    } else if (e.key === '?' && !e.ctrlKey && !e.metaKey && !e.altKey) {
      e.preventDefault();
      shortcutsHelpDialog();
    } else if (e.key === 'Escape' && ctx.isPanelOpen()) {
      ctx.closeTransientTools();
    } else if (!e.ctrlKey && !e.metaKey && !e.altKey) {
      const inComposite = e.target.closest?.('.view-tabs, .seg-control, [role="tablist"], [role="group"], [role="radiogroup"]');
      if (!inComposite && e.key === 'ArrowLeft' && ui.view !== 'year') { e.preventDefault(); step(-1); }
      else if (!inComposite && e.key === 'ArrowRight' && ui.view !== 'year') { e.preventDefault(); step(1); }
      else if (k === 'a' && ui.view !== 'year') { e.preventDefault(); ctx.goToday(); }
      else if (e.key === '1') ctx.setUI({ view: 'year' });
      else if (e.key === '2') ctx.setUI({ view: 'month' });
      else if (e.key === '3') ctx.setUI({ view: 'week' });
      else if (e.key === '4') ctx.setUI({ view: 'day' });
    }
  });

  store.subscribe(() => {
    if (!suppressDirtyMark && !store.isDemo()) dirtySinceFileSave = true;
    render(pendingScope);
    cloudSync.onLocalChange();
  });
  render('all');

  if (cloudClient.isConfigured()) {
    cloudReady = cloudClient.init().then(async (res) => {
      if (res.event === 'error' && res.error) {
        toast(res.error, { kind: 'error' });
      }
      if (res.event === 'recovery') {
        await openRecoveryPasswordDialog(cloudCtx);
      }
      if (cloudClient.isAuthenticated()) {
        if (res.event === 'signed_in') {
          toast('Connecté à votre compte cloud.');
        }
        await cloudSync.reconcile();
      }
      render('chrome');
    }).catch(() => {
      render('chrome');
    });
  }

  const startFirstSetup = async () => {
    await cloudReady;
    if (!firstSetupPending || isLandingOpen() || store.isDemo()) return;
    if (cloudClient.isAuthenticated() && !['idle', 'synced', 'pending'].includes(cloudSync.getState().state)) return;
    const activeDialog = document.querySelector('dialog[open]');
    if (activeDialog) {
      activeDialog.addEventListener('close', startFirstSetup, { once: true });
      return;
    }
    firstSetupPending = false;
    await openSettings(ctx, 'profil', { onboarding: true });
  };
  window.addEventListener('maplanif:entered', startFirstSetup);
  if (!isLandingOpen()) startFirstSetup();
}

boot();
