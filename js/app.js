import { buildCatalog, roleOf } from './catalog.js';
import { createStore } from './store.js';
import { loadDoc, defaultDoc, normalizeDoc, cloneForNewYear, exportFilename, STORAGE_KEY } from './storage.js';
import { todayISO, addDays, addMonths, mondayOf, formatDate, termWeekInfo, inYear, isValidISO, weekday } from './calendar.js';
import { isBlankLesson, clearBlankLessons } from './moves.js';
import { search } from './search.js';
import { buildDemoDoc } from './demo.js';
import { esc } from './util.js';
import { $, $$, toast, openMenu, isMenuOpen, confirmDialog, formDialog, download, pickFile } from './ui/dom.js';
import { icon } from './ui/icons.js';
import { openLessonDialog } from './ui/lesson-dialog.js';
import { openSettings } from './ui/settings.js';
import { renderSidePanel } from './ui/side-panel.js';
import { enterApp, initLanding, isLandingOpen, openAbout, setLandingInfo } from './ui/landing.js';
import { applyTemplateDialog, duplicateWeekDialog } from './ui/actions.js';
import { renderAnnual, printAnnual, openTermReport } from './views/annual.js';
import { renderMonth } from './views/monthly.js';
import { renderWeek } from './views/weekly.js';
import { renderDay } from './views/daily.js';
import { projectWeek, weekHtml, projectSubstitution, substitutionHtml, printHtml } from './print.js';

const VIEWS = { year: renderAnnual, month: renderMonth, week: renderWeek, day: renderDay };
const WEEK_MS = 7 * 24 * 3600 * 1000;
const FIRST_BACKUP_MIN_LESSONS = 5;
const ACTIVE_GROUP_KEY = 'maplanif.activeGroup';
const narrowMq = window.matchMedia('(max-width: 1100px)');
const isNarrow = () => narrowMq.matches;

function captureFocusTarget() {
  const a = document.activeElement;
  if (!a || a === document.body) return null;
  for (const attr of ['data-prep', 'data-custom-prep', 'data-target-notion', 'data-target-comp', 'data-quick-done', 'data-idea', 'data-lesson']) {
    if (a.hasAttribute?.(attr)) return `[${attr}="${CSS.escape(a.getAttribute(attr))}"]`;
  }
  if (a.matches?.('[data-idea-input]')) return '[data-idea-input]';
  if (a.matches?.('[data-custom-prep-input]')) return '[data-custom-prep-input]';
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
  const today = todayISO();
  const loaded = loadDoc(localStorage, cat);
  const startup = [];
  let doc = loaded.doc;
  if (loaded.raw) {
    try { localStorage.setItem(`${STORAGE_KEY}.corrompu`, loaded.raw); } catch { /* best effort */ }
    startup.push({ kind: 'error', text: `${loaded.errors[0]} Une copie a été conservée (clé « ${STORAGE_KEY}.corrompu »). Importez une sauvegarde .json pour récupérer vos données.` });
  } else if (loaded.errors.length) {
    startup.push({ kind: 'error', text: `Données locales incohérentes : ${loaded.errors.slice(0, 2).join(' ')} Exportez une sauvegarde avant de continuer.` });
  }
  const firstVisit = !doc;
  if (!doc) {
    doc = defaultDoc(cat, today);
    if (window.matchMedia?.('(prefers-color-scheme: dark)').matches) doc.preferences.theme = 'dark';
  }

  let pendingScope = 'all';
  const store = createStore(doc, localStorage, { onError: (msg) => toast(msg, { kind: 'error' }) });
  let savedGroup = '';
  try { savedGroup = localStorage.getItem(ACTIVE_GROUP_KEY) || ''; }
  catch { toast('Impossible de retrouver le dernier groupe sélectionné.', { kind: 'error' }); }
  const ui = {
    view: doc.preferences.view,
    date: inYear(doc, today) ? today : doc.year.debut,
    groupId: savedGroup,
    niveauId: '',
    annualSubject: '',
    annualFilter: 'all',
    prepOnlyPending: false,
    highlightNotionId: '',
    reminderDismissed: false,
    drawerOpen: false,
    welcome: firstVisit,
  };

  function syncContext(d) {
    if (ui.groupId && !d.groups.some((g) => g.id === ui.groupId)) ui.groupId = '';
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
      if (label) toast(`Annulé : ${label}.`);
    },
    isPanelOpen() {
      return isNarrow() ? ui.drawerOpen : store.get().preferences.panelOpen;
    },
    togglePanel(open) {
      if (isNarrow()) {
        ui.drawerOpen = open ?? !ui.drawerOpen;
        render('chrome-side');
        if (!ui.drawerOpen) $('#btnPanel')?.focus();
        return;
      }
      pendingScope = 'chrome-side';
      store.update((d) => { d.preferences.panelOpen = open ?? !d.preferences.panelOpen; });
      pendingScope = 'all';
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
    return (hasTemplate && d.calendarExceptions.length > 0) || hasLessons;
  }

  function renderHeader(d) {
    const html = document.documentElement;
    html.classList.toggle('theme-dark', d.preferences.theme === 'dark');
    document.body.dataset.density = d.preferences.density;
    const panelOpen = ctx.isPanelOpen();
    document.body.classList.toggle('panel-open', panelOpen);
    $('#btnPanel').setAttribute('aria-expanded', String(panelOpen));
    $('#btnPanel').innerHTML = icon('panel', 'ico');
    $('#sideBackdrop').hidden = !(panelOpen && isNarrow());
    const groupSelect = $('#activeGroup');
    groupSelect.innerHTML = `<option value="">Tous les groupes</option>${d.groups.map((g) => `<option value="${esc(g.id)}">${esc(g.nom || 'Groupe sans nom')}</option>`).join('')}`;
    groupSelect.value = ui.groupId;
    $('#yearPill').textContent = d.year.libelle || '';
    $$('.view-tabs [data-view]').forEach((b) => b.setAttribute('aria-current', b.dataset.view === ui.view ? 'page' : 'false'));
    const btnUndo = $('#btnUndo');
    btnUndo.disabled = !store.canUndo();
    btnUndo.title = store.canUndo() ? `Annuler : ${store.undoLabel()} (Ctrl+Z)` : 'Rien à annuler';
    const labels = {
      year: `Année ${d.year.libelle}`,
      month: formatDate(ui.date, { month: 'long', year: 'numeric' }),
      week: `${formatDate(mondayOf(ui.date), { day: 'numeric', month: 'short' })} – ${formatDate(addDays(mondayOf(ui.date), 4), { day: 'numeric', month: 'short', year: 'numeric' })}`,
      day: formatDate(ui.date, { weekday: 'long', day: 'numeric', month: 'long' }),
    };
    document.title = `Ma planif — ${labels[ui.view]}`;
  }

  function renderBanners(d) {
    const items = [...startup];
    if (store.isDemo()) {
      items.push({ kind: 'demo', text: 'Mode Démo : données fictives, rien n’est enregistré.', action: 'Quitter la démo', run: () => { exitDemo(); toast('Retour à vos données.'); } });
    } else if (ui.welcome && !isSetupDone(d)) {
      const hasTpl = Object.values(d.timetable.template).some((t) => t && t.catalogId);
      const hasConges = d.calendarExceptions.length > 0;
      items.push({
        kind: 'onboarding',
        html: `<div class="onboard-bar">
          <div class="onboard-head">
            <strong>Démarrage rapide</strong>
            <span class="hint" style="margin:0">Profil actuel : ${esc(roleOf(cat, d)?.nom || '—')}</span>
          </div>
          <div class="onboard-steps">
            <button type="button" class="onboard-step" data-ob="profil"><span class="step-num">1</span>Profil et niveau</button>
            <button type="button" class="onboard-step ${hasConges ? 'is-done' : ''}" data-ob="conges"><span class="step-num">2</span>Année et congés</button>
            <button type="button" class="onboard-step ${hasTpl ? 'is-done' : ''}" data-ob="horaire"><span class="step-num">3</span>Horaire-type</button>
          </div>
        </div>`,
        action2: 'Essayer la démo',
        run2: () => startDemo(),
        dismiss: () => { ui.welcome = false; },
      });
    } else if (!ui.reminderDismissed && d.lessons.length >= FIRST_BACKUP_MIN_LESSONS) {
      const last = d.preferences.lastExportAt ? Date.parse(d.preferences.lastExportAt) : 0;
      if (!last || Date.now() - last > WEEK_MS) {
        items.push({ kind: 'warn', text: last ? `Dernière sauvegarde .json il y a ${Math.floor((Date.now() - last) / 86400000)} jours. Vos données ne vivent que dans ce navigateur.` : 'Pensez à exporter une sauvegarde .json : vos données ne vivent que dans ce navigateur.', action: 'Exporter maintenant', run: exportJson, dismiss: () => { ui.reminderDismissed = true; } });
      }
    }
    const host = $('#banners');
    host.innerHTML = items.map((b, i) => `<div class="banner banner-${b.kind}" role="${b.kind === 'error' ? 'alert' : 'status'}">${b.html || `<span>${esc(b.text)}</span>`}
      ${b.action ? `<button type="button" class="btn btn-sm btn-primary" data-b="${i}" data-k="run">${esc(b.action)}</button>` : ''}
      ${b.action2 ? `<button type="button" class="btn btn-sm btn-ghost" data-b="${i}" data-k="run2">${esc(b.action2)}</button>` : ''}
      ${b.dismiss || b.kind === 'error' ? `<button type="button" class="icon-btn btn-sm" data-b="${i}" data-k="dismiss" aria-label="Masquer">${icon('close', 'ico ico-sm')}</button>` : ''}</div>`).join('');
    host.onclick = (e) => {
      const ob = e.target.closest('[data-ob]');
      if (ob) { openSettings(ctx, ob.dataset.ob); return; }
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
    const done = d.lessons.filter((l) => l.statut === 'faite').length;
    const planned = d.lessons.filter((l) => l.statut === 'planifiee' && !isBlankLesson(l)).length;
    const info = d.lessons.length
      ? `${planned} séance${planned > 1 ? 's' : ''} à venir · ${done} séance${done > 1 ? 's' : ''} faite${done > 1 ? 's' : ''}`
      : 'Nouveau carnet : essayez la démo ou configurez votre année.';
    setLandingInfo({ year: d.year.libelle || '', info: store.isDemo() ? 'Mode démo (rien n’est enregistré)' : info });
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
      for (const k of ['onclick', 'onchange', 'onkeydown', 'ondragstart', 'ondragend', 'ondragover', 'ondragleave', 'ondrop']) main[k] = null;
      main.dataset.view = ui.view;
      VIEWS[ui.view](ctx, main);
      restoreScrolls(main, scrolls);
      if (viewChanged) {
        main.classList.remove('view-enter');
        void main.offsetWidth;
        main.classList.add('view-enter');
      }
    }

    if ((scope === 'all' || scope === 'side' || scope === 'chrome-side') && ctx.isPanelOpen()) {
      renderSidePanel(ctx, $('#side'));
    }

    if (focusSel) {
      const target = document.querySelector(focusSel);
      target?.focus?.({ preventScroll: true });
    }

    if (ui.highlightNotionId && ui.view === 'year') {
      const row = document.querySelector(`[data-notion-row="${CSS.escape(ui.highlightNotionId)}"]`);
      ui.highlightNotionId = '';
      if (row) {
        row.scrollIntoView({ behavior: 'smooth', block: 'center' });
        row.classList.add('is-flash');
        setTimeout(() => row.classList.remove('is-flash'), 1800);
      }
    }
  }

  function exportJson() {
    const d = store.get();
    download(exportFilename(d, todayISO()), JSON.stringify(d, null, 2));
    if (!store.isDemo()) {
      pendingScope = 'chrome';
      store.update((x) => { x.preferences.lastExportAt = new Date().toISOString(); });
      pendingScope = 'all';
    }
    toast('Sauvegarde .json téléchargée.');
  }

  async function importJson() {
    const file = await pickFile();
    if (!file) return;
    let raw;
    try { raw = JSON.parse(await file.text()); } catch { toast('Ce fichier n’est pas un JSON valide.', { kind: 'error' }); return; }
    const { doc: next, errors, warnings } = normalizeDoc(raw, cat);
    if (errors.length) {
      await formDialog({ title: 'Import refusé', body: `<p>Le fichier n'a pas été importé ; vos données actuelles sont intactes.</p><ul class="preview-list">${errors.slice(0, 12).map((e) => `<li>${esc(e)}</li>`).join('')}</ul>`, actions: [{ label: 'Fermer', value: 'ok', primary: true }] });
      return;
    }
    const cur = store.get();
    const res = await formDialog({
      title: 'Importer une sauvegarde',
      body: `<p>Remplacer les données actuelles par « <strong>${esc(next.year.libelle)}</strong> » ?</p>
        <div class="import-compare">
          <div><small>Actuel (${esc(cur.year.libelle)})</small><strong class="num">${cur.lessons.length} séance(s) · ${cur.ideas.length} idée(s)</strong></div>
          <div><small>Fichier (${esc(next.year.libelle)})</small><strong class="num">${next.lessons.length} séance(s) · ${next.ideas.length} idée(s)</strong></div>
        </div>
        ${warnings.length ? `<ul class="preview-list warn">${warnings.map((w) => `<li>${esc(w)}</li>`).join('')}</ul>` : ''}
        <p class="hint">Ctrl+Z annule l'import après coup.</p>`,
      actions: [
        { label: 'Annuler', value: 'cancel' },
        { label: 'Importer', value: 'import' },
        { label: 'Exporter l’actuel puis importer', value: 'backup_import', primary: true, icon: icon('download', 'ico ico-sm') },
      ],
    });
    if (!res || res.action === 'cancel') return;
    if (res.action === 'backup_import') exportJson();
    if (store.isDemo()) exitDemo();
    if (store.replace(next, { undoLabel: 'import' })) {
      ui.date = inYear(next, todayISO()) ? todayISO() : next.year.debut;
      ui.welcome = false;
      ctx.toast('Import réussi.', { undo: true });
    }
  }

  async function newYear() {
    if (store.isDemo()) { toast('Quittez la démo avant de créer une nouvelle année.'); return; }
    const ok = await confirmDialog('Créer une nouvelle année à partir de celle-ci ? Profil, groupes, horaire, couleurs, blocs perso, tags, routines et bloc de suppléance sont conservés ; séances, objectifs, suivi, mémos et pédagos/congés sont vidés.', {
      title: 'Nouvelle année (cloner)', ok: 'Sauvegarder puis cloner',
      details: '<p class="hint">Une sauvegarde .json de l’année actuelle sera d’abord téléchargée. Vérifiez ensuite les dates et regénérez vos routines dans Paramètres › Horaire.</p>',
    });
    if (!ok) return;
    exportJson();
    const next = cloneForNewYear(store.get());
    if (store.replace(next, { undoLabel: 'nouvelle année' })) {
      ui.date = next.year.debut;
      openSettings(ctx, 'annee');
    }
  }

  function startDemo() {
    if (store.isDemo()) return;
    store.enterDemo(buildDemoDoc(cat, todayISO()));
    ui.date = inYear(store.get(), todayISO()) ? todayISO() : store.get().year.debut;
    ui.groupId = '';
    render('all');
  }

  function exitDemo() {
    ui.groupId = savedGroup;
    store.exitDemo();
  }

  async function eraseAll() {
    const ok = await confirmDialog('Effacer toutes les données de ce navigateur ? Cette action ne peut pas être annulée après rechargement.', { title: 'Tout effacer', ok: 'Exporter puis effacer', danger: true });
    if (!ok) return;
    exportJson();
    ui.welcome = true;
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
    const d = store.get();
    if (ui.view === 'year') printAnnual(ctx);
    else if (ui.view === 'day') printHtml('sub', substitutionHtml(projectSubstitution(d, cat, ui.date, { groupId: ui.groupId })));
    else {
      const monday = mondayOf(ui.date);
      printHtml('week', weekHtml(d, cat, projectWeek(d, cat, monday, ui.groupId), `Semaine du ${formatDate(monday, { day: 'numeric', month: 'long', year: 'numeric' })}`, d.weekMemos?.[monday] || ''));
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

  // Sync across multiple browser tabs on the same localStorage key.
  window.addEventListener('storage', (e) => {
    if (e.key !== STORAGE_KEY || store.isDemo()) return;
    const reloaded = loadDoc(localStorage, cat);
    if (reloaded.doc && !reloaded.errors.length) {
      store.replace(reloaded.doc);
      toast('Données synchronisées depuis un autre onglet.');
    }
  });

  // Safe Ctrl+P fallback: populate #print-root if user presses Ctrl+P directly.
  window.addEventListener('beforeprint', () => {
    const root = document.getElementById('print-root');
    if (document.body.dataset.print || !root || root.innerHTML) return;
    const d = store.get();
    if (ui.view === 'day') {
      root.innerHTML = substitutionHtml(projectSubstitution(d, cat, ui.date, { groupId: ui.groupId }));
      document.body.dataset.print = 'sub';
    } else if (ui.view !== 'year') {
      const monday = mondayOf(ui.date);
      root.innerHTML = weekHtml(d, cat, projectWeek(d, cat, monday, ui.groupId), `Semaine du ${formatDate(monday, { day: 'numeric', month: 'long', year: 'numeric' })}`, d.weekMemos?.[monday] || '');
      document.body.dataset.print = 'week';
    }
  });
  window.addEventListener('afterprint', () => {
    delete document.body.dataset.print;
    const root = document.getElementById('print-root');
    if (root) root.innerHTML = '';
  });

  // Header events
  $('#btnLandingImport').disabled = false;
  $('#btnLandingImport').onclick = () => { enterApp({ immediate: true }); importJson(); };
  $('#btnLandingDemo').disabled = false;
  $('#btnLandingDemo').onclick = () => { enterApp({ immediate: true }); startDemo(); };
  document.addEventListener('pointerdown', (e) => {
    document.querySelectorAll('.actions-disclosure[open]').forEach((details) => {
      if (!details.contains(e.target)) details.open = false;
    });
  });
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
  $('#btnUndo').onclick = () => ctx.undo();
  $('#btnPanel').onclick = () => ctx.togglePanel();
  $('#sideBackdrop').onclick = () => ctx.togglePanel(false);
  let lastNarrow = isNarrow();
  const onViewportChange = () => {
    const nowNarrow = isNarrow();
    if (nowNarrow !== lastNarrow) {
      lastNarrow = nowNarrow;
      ui.drawerOpen = false;
      render('chrome-side');
    }
  };
  narrowMq.addEventListener('change', onViewportChange);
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
    const printLabel = ui.view === 'year' ? 'Imprimer le suivi annuel' : ui.view === 'day' ? 'Imprimer la feuille de suppléance' : 'Imprimer la semaine';
    const lastExp = d.preferences.lastExportAt
      ? `Dernière sauvegarde : ${formatDate(d.preferences.lastExportAt.slice(0, 10), { day: 'numeric', month: 'short', year: 'numeric' })}`
      : 'Aucune sauvegarde .json encore';
    openMenu(e.currentTarget, [
      { section: 'Planification' },
      { label: 'Paramètres', icon: icon('settings', 'ico ico-sm'), run: () => openSettings(ctx) },
      { label: 'Horaire et horaire-type', icon: icon('clock', 'ico ico-sm'), run: () => openSettings(ctx, 'horaire') },
      { label: 'Remplir cette semaine (horaire-type)', icon: icon('grid', 'ico ico-sm'), run: () => applyTemplateDialog(ctx, mondayOf(ui.date)) },
      { label: 'Dupliquer la semaine', icon: icon('copy', 'ico ico-sm'), run: () => duplicateWeekDialog(ctx, mondayOf(ui.date)) },
      { label: 'Feuille de suppléance (jour actif)', icon: icon('mail', 'ico ico-sm'), run: () => ctx.setUI({ view: 'day' }) },
      { label: "Mini-bilan de l'étape", icon: icon('chart', 'ico ico-sm'), run: () => { const info = termWeekInfo(store.get(), ui.date); openTermReport(ctx, info ? info.termIndex - 1 : 0); } },
      { label: printLabel, icon: icon('print', 'ico ico-sm'), run: printCurrent },
      blankCount > 0 && { label: `Nettoyer ${blankCount} séance(s) vide(s)…`, icon: icon('broom', 'ico ico-sm'), run: cleanBlanks },
      '-',
      { section: 'Sauvegarde' },
      { label: 'Exporter (.json)', icon: icon('download', 'ico ico-sm'), run: exportJson },
      { label: 'Importer (.json)…', icon: icon('upload', 'ico ico-sm'), run: importJson },
      { label: 'Nouvelle année (cloner)…', icon: icon('refresh', 'ico ico-sm'), run: newYear },
      store.isDemo() ? { label: 'Quitter la démo', icon: icon('close', 'ico ico-sm'), run: exitDemo } : { label: 'Mode Démo', icon: icon('sparkles', 'ico ico-sm'), run: startDemo },
      { meta: lastExp },
      '-',
      { section: 'Préférences' },
      { label: d.preferences.theme === 'dark' ? 'Passer au thème clair' : 'Passer au thème sombre', icon: icon(d.preferences.theme === 'dark' ? 'sun' : 'moon', 'ico ico-sm'), run: () => ctx.run((x) => { x.preferences.theme = x.preferences.theme === 'dark' ? 'light' : 'dark'; }, { scope: 'chrome' }) },
      { label: d.preferences.density === 'compact' ? 'Densité confort' : 'Densité compacte', icon: icon('densityCompact', 'ico ico-sm'), run: () => ctx.run((x) => { x.preferences.density = x.preferences.density === 'compact' ? 'confort' : 'compact'; }, { scope: 'chrome' }) },
      { label: 'À propos et sources pédagogiques', icon: icon('info', 'ico ico-sm'), run: openAbout },
      '-',
      { section: 'Zone sensible' },
      { label: 'Tout effacer…', icon: icon('trash', 'ico ico-sm'), danger: true, disabled: store.isDemo(), run: eraseAll },
    ]);
  };

  // Search (grouped by category)
  const input = $('#search');
  const results = $('#searchResults');
  let found = [];
  const closeSearch = () => { results.hidden = true; input.setAttribute('aria-expanded', 'false'); };
  const choose = (r) => {
    closeSearch();
    if (!r) return;
    if (r.kind === 'lesson') {
      ctx.setUI({ date: r.date, view: ui.view === 'year' ? 'week' : ui.view });
      openLessonDialog(ctx, r.id);
    } else if (r.kind === 'idea') {
      ui.panelSections = { ...ui.panelSections, memo: ui.panelSections?.memo ?? true, prep: ui.panelSections?.prep ?? true, ideas: true };
      if (!ctx.isPanelOpen()) ctx.togglePanel(true);
      else render('side');
      setTimeout(() => $(`[data-idea="${CSS.escape(r.id)}"]`)?.focus(), 50);
    } else {
      const n = cat.notionById.get(r.id);
      const niveaux = syncContext(store.get());
      const nv = n.niveaux.find((x) => niveaux.includes(x));
      ctx.setUI({ view: 'year', annualSubject: n.matiereId, annualFilter: 'all', highlightNotionId: n.id, ...(nv ? { niveauId: nv } : {}) });
    }
  };
  let timer;
  input.addEventListener('input', () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      found = search(store.get(), cat, input.value);
      if (!input.value.trim()) {
        results.innerHTML = '';
        closeSearch();
        return;
      }
      if (!found.length) {
        results.innerHTML = '<li class="search-empty" role="presentation">Aucun résultat</li>';
      } else {
        let lastGroup = '';
        results.innerHTML = found.map((r, i) => {
          const head = r.group && r.group !== lastGroup ? `<li class="search-group" role="presentation">${esc(r.group)}</li>` : '';
          lastGroup = r.group;
          return `${head}<li role="option" data-i="${i}" tabindex="-1" style="--c:${esc(r.color || 'var(--line)')}"><strong>${esc(r.title)}</strong><small>${esc(r.subtitle || '')}</small></li>`;
        }).join('');
      }
      results.hidden = false;
      input.setAttribute('aria-expanded', 'true');
    }, 60);
  });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); choose(found[0]); }
    if (e.key === 'Escape') { input.value = ''; closeSearch(); }
    if (e.key === 'ArrowDown') { e.preventDefault(); results.querySelector('[data-i]')?.focus(); }
  });
  results.addEventListener('keydown', (e) => {
    const li = e.target.closest('[data-i]');
    if (!li) return;
    const opts = [...results.querySelectorAll('[data-i]')];
    const idx = opts.indexOf(li);
    if (e.key === 'Enter') { e.preventDefault(); choose(found[Number(li.dataset.i)]); }
    if (e.key === 'ArrowDown') { e.preventDefault(); opts[idx + 1]?.focus(); }
    if (e.key === 'ArrowUp') { e.preventDefault(); (opts[idx - 1] || input).focus(); }
    if (e.key === 'Escape') { e.preventDefault(); closeSearch(); input.focus(); }
  });
  results.addEventListener('click', (e) => {
    const li = e.target.closest('[data-i]');
    if (li) choose(found[Number(li.dataset.i)]);
  });
  document.addEventListener('pointerdown', (e) => { if (!e.target.closest('.search')) closeSearch(); });

  // Global shortcuts (bypassed while a dialog, menu or search dropdown is open)
  document.addEventListener('keydown', (e) => {
    if (isLandingOpen() || document.querySelector('dialog[open]') || isMenuOpen() || !results.hidden) return;
    const typing = e.target.closest?.('input, textarea, select, [contenteditable]');
    if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === 'z' && !typing) { e.preventDefault(); ctx.undo(); return; }
    if (typing) return;
    if (e.key === '/' || ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k')) {
      e.preventDefault();
      $('#topbar').classList.add('search-open');
      $('#btnSearchToggle').setAttribute('aria-expanded', 'true');
      syncTopbarHeight();
      input.focus();
    } else if (e.key === 'Escape' && isNarrow() && ui.drawerOpen) {
      ctx.togglePanel(false);
    } else if (!e.ctrlKey && !e.metaKey && !e.altKey) {
      if (e.key === 'ArrowLeft' && ui.view !== 'year') { e.preventDefault(); step(-1); }
      else if (e.key === 'ArrowRight' && ui.view !== 'year') { e.preventDefault(); step(1); }
      else if (e.key.toLowerCase() === 'a' && ui.view !== 'year') { e.preventDefault(); ctx.goToday(); }
      else if (e.key === '1') ctx.setUI({ view: 'year' });
      else if (e.key === '2') ctx.setUI({ view: 'month' });
      else if (e.key === '3') ctx.setUI({ view: 'week' });
      else if (e.key === '4') ctx.setUI({ view: 'day' });
    }
  });

  store.subscribe(() => render(pendingScope));
  render('all');
}

boot();
