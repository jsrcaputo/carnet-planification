import { buildCatalog, roleOf, niveauName, shortNiveau } from './catalog.js';
import { createStore } from './store.js';
import { loadDoc, defaultDoc, normalizeDoc, cloneForNewYear, hasUserData, exportFilename, STORAGE_KEY } from './storage.js';
import { todayISO, addDays, addMonths, mondayOf, formatDate, termWeekInfo, inYear, isValidISO, weekday } from './calendar.js';
import { search } from './search.js';
import { buildDemoDoc } from './demo.js';
import { esc } from './util.js';
import { $, $$, toast, openMenu, confirmDialog, formDialog, download, pickFile } from './ui/dom.js';
import { openLessonDialog } from './ui/lesson-dialog.js';
import { openSettings } from './ui/settings.js';
import { renderSidePanel } from './ui/side-panel.js';
import { applyTemplateDialog, duplicateWeekDialog } from './ui/actions.js';
import { renderAnnual, printAnnual, openTermReport } from './views/annual.js';
import { renderMonth } from './views/monthly.js';
import { renderWeek } from './views/weekly.js';
import { renderDay } from './views/daily.js';
import { projectWeek, weekHtml, projectSubstitution, substitutionHtml, printHtml } from './print.js';

const VIEWS = { year: renderAnnual, month: renderMonth, week: renderWeek, day: renderDay };
const WEEK_MS = 7 * 24 * 3600 * 1000;
const narrowMq = window.matchMedia('(max-width: 1100px)');
const isNarrow = () => narrowMq.matches;

async function boot() {
  let pda;
  try {
    const res = await fetch('./pda.json', { cache: 'no-cache' });
    if (!res.ok) throw new Error(res.status);
    pda = await res.json();
  } catch {
    $('#view').innerHTML = `<div class="notice error">Impossible de charger <code>pda.json</code>. Ouvrez Ma planif depuis GitHub Pages ou un petit serveur local (ex. <code>npx serve</code>), pas en double-cliquant le fichier.</div>`;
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

  const store = createStore(doc, localStorage, { onError: (msg) => toast(msg, { kind: 'error' }) });
  const ui = {
    view: doc.preferences.view,
    date: inYear(doc, today) ? today : doc.year.debut,
    groupId: '',
    niveauId: '',
    annualSubject: '',
    reminderDismissed: false,
    drawerOpen: false,
    welcome: firstVisit,
  };

  const ctx = {
    cat,
    ui,
    store,
    doc: () => store.get(),
    setUI(patch) {
      Object.assign(ui, patch);
      if (patch.view && patch.view !== store.get().preferences.view) {
        store.update((d) => { d.preferences.view = patch.view; });
      } else render();
    },
    run(fn, opts = {}) {
      let r;
      if (opts.replace) {
        r = store.replace(fn(), { undoLabel: opts.undoLabel }) ? { ok: true } : { ok: false, error: 'Non enregistré.' };
      } else {
        r = store.update(fn, { undoLabel: opts.undoLabel });
      }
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
      const label = store.undo();
      if (label) toast(`Annulé : ${label}.`);
    },
    isPanelOpen() {
      return isNarrow() ? ui.drawerOpen : store.get().preferences.panelOpen;
    },
    togglePanel(open) {
      // Sur écran étroit, le panneau est un tiroir temporaire : fermé au chargement, jamais persisté.
      if (isNarrow()) { ui.drawerOpen = open ?? !ui.drawerOpen; render(); return; }
      store.update((d) => { d.preferences.panelOpen = open ?? !d.preferences.panelOpen; });
    },
  };

  function syncContext(d) {
    if (ui.groupId && !d.groups.some((g) => g.id === ui.groupId)) ui.groupId = '';
    const group = d.groups.find((g) => g.id === ui.groupId);
    const role = roleOf(cat, d);
    const niveaux = group?.niveauIds.length ? group.niveauIds : d.profile.niveauIds.length ? d.profile.niveauIds : role?.niveauxDisponibles || [];
    if (!niveaux.includes(ui.niveauId)) ui.niveauId = niveaux[0] || '';
    return niveaux;
  }

  function renderHeader(d, niveaux) {
    const html = document.documentElement;
    html.classList.toggle('theme-dark', d.preferences.theme === 'dark');
    document.body.dataset.density = d.preferences.density;
    const panelOpen = ctx.isPanelOpen();
    document.body.classList.toggle('panel-open', panelOpen);
    $('#btnPanel').setAttribute('aria-expanded', String(panelOpen));
    $('#btnDensity').textContent = d.preferences.density === 'compact' ? '▤' : '☰';
    $('#btnDensity').title = `Densité : ${d.preferences.density === 'compact' ? 'Compact' : 'Confort'} (cliquer pour changer)`;
    $('#btnPanel').textContent = '💡';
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
    $('#dateLabel').textContent = labels[ui.view];
    $('#datePick').value = ui.date;
    const info = termWeekInfo(d, ui.date);
    $('#termBadge').textContent = info ? `Étape ${info.termIndex} — Sem. ${info.week}/${info.total}` : 'Hors étape';
    $('#groupField').hidden = d.groups.length < 2;
    $('#groupSelect').innerHTML = `<option value="">Tous les groupes</option>${d.groups.map((g) => `<option value="${esc(g.id)}" ${g.id === ui.groupId ? 'selected' : ''}>${esc(g.nom || 'Groupe sans nom')}</option>`).join('')}`;
    $('#niveauSelect').innerHTML = niveaux.map((n) => `<option value="${esc(n)}" ${n === ui.niveauId ? 'selected' : ''}>${esc(niveaux.length > 3 ? shortNiveau(n) : niveauName(cat, n))}</option>`).join('');
    document.title = `Ma planif — ${labels[ui.view]}`;
  }

  function renderBanners(d) {
    const items = [...startup];
    if (store.isDemo()) items.push({ kind: 'demo', text: 'Mode Démo : données fictives, rien n’est enregistré.', action: 'Quitter la démo', run: () => { store.exitDemo(); toast('Retour à vos données.'); } });
    else if (ui.welcome && !hasUserData(d)) {
      items.push({ kind: 'info', text: `Bienvenue dans Ma planif ! Profil actuel : ${roleOf(cat, d)?.nom || '—'}. Ajustez l'année, le profil et l'horaire, ou explorez avec la démo.`, action: 'Paramètres', run: () => openSettings(ctx, 'profil'), action2: 'Essayer la démo', run2: () => startDemo(), dismiss: () => { ui.welcome = false; } });
    } else if (!ui.reminderDismissed && hasUserData(d)) {
      const last = d.preferences.lastExportAt ? Date.parse(d.preferences.lastExportAt) : 0;
      if (!last || Date.now() - last > WEEK_MS) {
        items.push({ kind: 'warn', text: last ? `Dernière sauvegarde .json il y a ${Math.floor((Date.now() - last) / 86400000)} jours. Vos données ne vivent que dans ce navigateur.` : 'Aucune sauvegarde .json encore : vos données ne vivent que dans ce navigateur.', action: 'Exporter maintenant', run: exportJson, dismiss: () => { ui.reminderDismissed = true; } });
      }
    }
    const host = $('#banners');
    host.innerHTML = items.map((b, i) => `<div class="banner banner-${b.kind}" role="${b.kind === 'error' ? 'alert' : 'status'}"><span>${esc(b.text)}</span>
      ${b.action ? `<button type="button" class="btn btn-sm btn-primary" data-b="${i}" data-k="run">${esc(b.action)}</button>` : ''}
      ${b.action2 ? `<button type="button" class="btn btn-sm btn-ghost" data-b="${i}" data-k="run2">${esc(b.action2)}</button>` : ''}
      ${b.dismiss || b.kind === 'error' ? `<button type="button" class="icon-btn btn-sm" data-b="${i}" data-k="dismiss" aria-label="Masquer">✕</button>` : ''}</div>`).join('');
    host.onclick = (e) => {
      const b = e.target.closest('[data-b]');
      if (!b) return;
      const item = items[Number(b.dataset.b)];
      if (b.dataset.k === 'dismiss') {
        if (item.dismiss) item.dismiss(); else startup.splice(startup.indexOf(item), 1);
        render();
      } else item[b.dataset.k]?.();
    };
  }

  function render() {
    const d = store.get();
    ui.view = d.preferences.view in VIEWS ? d.preferences.view : 'week';
    const niveaux = syncContext(d);
    renderHeader(d, niveaux);
    renderBanners(d);
    const main = $('#view');
    for (const k of ['onclick', 'onchange', 'onkeydown', 'ondragstart', 'ondragend', 'ondragover', 'ondragleave', 'ondrop']) main[k] = null;
    main.dataset.view = ui.view;
    VIEWS[ui.view](ctx, main);
    renderSidePanel(ctx, $('#side'));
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
    render();
  }

  function exportJson() {
    const d = store.get();
    download(exportFilename(d, todayISO()), JSON.stringify(d, null, 2));
    if (!store.isDemo()) store.update((x) => { x.preferences.lastExportAt = new Date().toISOString(); });
    toast('Sauvegarde .json téléchargée.');
  }

  async function importJson() {
    const file = await pickFile();
    if (!file) return;
    let raw;
    try { raw = JSON.parse(await file.text()); } catch { toast('Ce fichier n’est pas un JSON valide.', { kind: 'error' }); return; }
    const { doc: next, errors, warnings } = normalizeDoc(raw, cat);
    if (errors.length) {
      await formDialog({ title: 'Import refusé', body: `<p>Le fichier n'a pas été importé; vos données actuelles sont intactes.</p><ul class="preview-list">${errors.slice(0, 12).map((e) => `<li>${esc(e)}</li>`).join('')}</ul>`, actions: [{ label: 'Fermer', value: 'ok', primary: true }] });
      return;
    }
    const ok = await confirmDialog(`Remplacer les données actuelles par « ${next.year.libelle} » (${next.lessons.length} séance(s), ${next.ideas.length} idée(s)) ?`, {
      title: 'Importer une sauvegarde', ok: 'Importer',
      details: `${warnings.length ? `<ul class="preview-list warn">${warnings.map((w) => `<li>${esc(w)}</li>`).join('')}</ul>` : ''}<p class="hint">Conseil : exportez d'abord l'état actuel. Ctrl+Z annule l'import.</p>`,
    });
    if (!ok) return;
    if (store.isDemo()) store.exitDemo();
    if (store.replace(next, { undoLabel: 'import' })) {
      ui.date = inYear(next, todayISO()) ? todayISO() : next.year.debut;
      ui.welcome = false;
      ctx.toast('Import réussi.', { undo: true });
    }
  }

  async function newYear() {
    if (store.isDemo()) { toast('Quittez la démo avant de créer une nouvelle année.'); return; }
    const ok = await confirmDialog('Créer une nouvelle année à partir de celle-ci ? Profil, groupes, horaire, couleurs, blocs perso, tags, routines et bloc de suppléance sont conservés; séances, objectifs, suivi et pédagos/congés sont vidés.', {
      title: 'Nouvelle année (cloner)', ok: 'Sauvegarder puis cloner',
      details: '<p class="hint">Une sauvegarde .json de l’année actuelle sera d’abord téléchargée. Vérifiez ensuite les dates proposées.</p>',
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
    store.enterDemo(buildDemoDoc(cat, todayISO()));
    ui.date = inYear(store.get(), todayISO()) ? todayISO() : store.get().year.debut;
    ui.groupId = '';
    render();
  }

  async function eraseAll() {
    const ok = await confirmDialog('Effacer toutes les données de ce navigateur ? Cette action ne peut pas être annulée après rechargement.', { title: 'Tout effacer', ok: 'Exporter puis effacer', danger: true });
    if (!ok) return;
    exportJson();
    store.replace(defaultDoc(cat, todayISO()), { undoLabel: 'effacement' });
    ui.welcome = true;
  }

  function printCurrent() {
    const d = store.get();
    if (ui.view === 'year') printAnnual(ctx);
    else if (ui.view === 'day') printHtml('sub', substitutionHtml(projectSubstitution(d, cat, ui.date)));
    else {
      const monday = mondayOf(ui.date);
      printHtml('week', weekHtml(d, cat, projectWeek(d, cat, monday, ui.groupId), `Semaine du ${formatDate(monday, { day: 'numeric', month: 'long', year: 'numeric' })}`));
    }
  }

  // Header events
  $$('.view-tabs [data-view]').forEach((b) => b.addEventListener('click', () => ctx.setUI({ view: b.dataset.view })));
  $('#btnPrev').onclick = () => step(-1);
  $('#btnNext').onclick = () => step(1);
  $('#btnToday').onclick = () => { ui.date = todayISO(); render(); };
  $('#datePick').onchange = (e) => { if (isValidISO(e.target.value)) { ui.date = e.target.value; render(); } };
  $('#groupSelect').onchange = (e) => ctx.setUI({ groupId: e.target.value });
  $('#niveauSelect').onchange = (e) => ctx.setUI({ niveauId: e.target.value });
  $('#btnUndo').onclick = () => ctx.undo();
  $('#btnTheme').onclick = () => store.update((d) => { d.preferences.theme = d.preferences.theme === 'dark' ? 'light' : 'dark'; });
  $('#btnDensity').onclick = () => store.update((d) => { d.preferences.density = d.preferences.density === 'compact' ? 'confort' : 'compact'; });
  $('#btnPanel').onclick = () => ctx.togglePanel();
  narrowMq.addEventListener('change', () => { ui.drawerOpen = false; render(); });
  $('#btnMenu').onclick = (e) => openMenu(e.currentTarget, [
    { label: 'Paramètres', icon: '⚙', run: () => openSettings(ctx) },
    { label: 'Horaire et horaire-type', icon: '🕘', run: () => openSettings(ctx, 'horaire') },
    { label: "Appliquer l'horaire-type à l'année", icon: '▦', run: () => applyTemplateDialog(ctx) },
    { label: 'Dupliquer la semaine', icon: '⧉', run: () => duplicateWeekDialog(ctx, mondayOf(ui.date)) },
    { label: "Mini-bilan de l'étape", icon: '📊', run: () => { const info = termWeekInfo(store.get(), ui.date); openTermReport(ctx, info ? info.termIndex - 1 : 0); } },
    { label: 'Imprimer la vue', icon: '🖨', run: printCurrent },
    '-',
    { label: 'Exporter (.json)', icon: '⤓', run: exportJson },
    { label: 'Importer (.json)…', icon: '⤒', run: importJson },
    { label: 'Nouvelle année (cloner)…', icon: '⟳', run: newYear },
    store.isDemo() ? { label: 'Quitter la démo', icon: '✕', run: () => store.exitDemo() } : { label: 'Mode Démo', icon: '✨', run: startDemo },
    '-',
    { label: 'Tout effacer…', icon: '🗑', danger: true, disabled: store.isDemo(), run: eraseAll },
  ]);

  // Search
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
      if (!ctx.isPanelOpen()) ctx.togglePanel(true);
      setTimeout(() => $(`[data-idea="${CSS.escape(r.id)}"]`)?.focus(), 50);
    } else {
      const n = cat.notionById.get(r.id);
      const niveaux = syncContext(store.get());
      const nv = n.niveaux.find((x) => niveaux.includes(x));
      ctx.setUI({ view: 'year', annualSubject: n.matiereId, ...(nv ? { niveauId: nv } : {}) });
    }
  };
  let timer;
  input.addEventListener('input', () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      found = search(store.get(), cat, input.value);
      results.innerHTML = found.length
        ? found.map((r, i) => `<li role="option" data-i="${i}" tabindex="-1" style="--c:${esc(r.color || 'var(--line)')}"><strong>${esc(r.title)}</strong><small>${esc(r.subtitle || '')}</small></li>`).join('')
        : input.value.trim() ? '<li class="hint">Aucun résultat</li>' : '';
      results.hidden = !input.value.trim();
      input.setAttribute('aria-expanded', String(!results.hidden));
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
    if (e.key === 'Enter') choose(found[Number(li.dataset.i)]);
    if (e.key === 'ArrowDown') { e.preventDefault(); li.nextElementSibling?.focus(); }
    if (e.key === 'ArrowUp') { e.preventDefault(); (li.previousElementSibling || input).focus(); }
    if (e.key === 'Escape') { closeSearch(); input.focus(); }
  });
  results.addEventListener('click', (e) => {
    const li = e.target.closest('[data-i]');
    if (li) choose(found[Number(li.dataset.i)]);
  });
  document.addEventListener('pointerdown', (e) => { if (!e.target.closest('.search')) closeSearch(); });

  // Global shortcuts
  document.addEventListener('keydown', (e) => {
    if (document.querySelector('dialog[open]')) return;
    const typing = e.target.closest?.('input, textarea, select, [contenteditable]');
    if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === 'z' && !typing) { e.preventDefault(); ctx.undo(); return; }
    if (typing) return;
    if (e.key === '/' || ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k')) { e.preventDefault(); input.focus(); }
    else if (e.key === 'Escape' && isNarrow() && ui.drawerOpen) ctx.togglePanel(false);
  });

  store.subscribe(render);
  render();
}

boot();
