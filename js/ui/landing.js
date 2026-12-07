import { formDialog } from './dom.js';

// Page d'accueil affichée avant la vue principale.
const SKIP_KEY = 'maplanif.accueil';
const LEAVE_MS = 380;

const root = document.documentElement;
let dropHandler = null;

export function openAbout() {
  return formDialog({
    title: 'À propos',
    body: `<p>Ma planif est un outil indépendant de planification scolaire primaire au Québec, utilisable localement sans compte ou avec une synchronisation cloud optionnelle.</p>
      <p class="hint"><strong>Mode local (.json) :</strong> le navigateur garde un cache local, et votre fichier <code>.json</code> enregistré sur OneDrive, Google Drive ou clé USB sert de copie de sécurité. Utilisez <strong>Enregistrer (.json)</strong> (<code>Ctrl+S</code>) régulièrement.</p>
      <p class="hint" style="margin:0"><strong>Synchronisation cloud (optionnelle) :</strong> connexion par Google personnel ou courriel/mot de passe, données hébergées au Canada sans aucun dossier d’élève, avec export <code>.json</code> et suppression de compte possibles en tout temps (<a href="confidentialite.html" target="_blank" rel="noopener">Politique de confidentialité</a>).</p>`,
    actions: [{ label: 'Fermer', value: 'ok', primary: true }],
  });
}

export function openSources() {
  return formDialog({
    title: 'Sources pédagogiques',
    body: `<p>Le catalogue s’appuie sur le PFEQ, les Progressions des apprentissages (PDA), le Programme-cycle de l’éducation préscolaire (2021), le programme Culture et citoyenneté québécoise (CCQ 2024 et contenus obligatoires en éducation à la sexualité), les Cadres d’évaluation et les Apprentissages à prioriser du MEQ.</p>
      <p>Ces références figurent dans le <a href="pda.json" target="_blank" rel="noopener">catalogue pédagogique (JSON)</a>. Ajustez toujours le suivi selon les normes et modalités d’évaluation de votre école.</p>`,
    actions: [{ label: 'Fermer', value: 'ok', primary: true }],
  });
}

export function isLandingOpen() {
  return root.classList.contains('landing-on');
}

function readSkip() {
  try { return localStorage.getItem(SKIP_KEY) === 'skip'; } catch { return false; }
}

function writeSkip(skip) {
  try {
    if (skip) localStorage.setItem(SKIP_KEY, 'skip');
    else localStorage.removeItem(SKIP_KEY);
  } catch { /* stockage indisponible : préférence non conservée */ }
}

export function enterApp({ immediate = false } = {}) {
  if (!isLandingOpen() || root.classList.contains('landing-leaving')) return;
  const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  const finish = () => {
    root.classList.remove('landing-on', 'landing-leaving');
    const main = document.getElementById('view');
    main?.classList.remove('view-enter');
    void main?.offsetWidth;
    main?.classList.add('view-enter');
    main?.focus({ preventScroll: true });
    window.dispatchEvent(new Event('resize'));
  };
  if (reduce || immediate) { finish(); return; }
  root.classList.add('landing-leaving');
  setTimeout(finish, LEAVE_MS);
}

export function showLanding() {
  root.classList.remove('landing-leaving');
  root.classList.add('landing-on');
  window.scrollTo(0, 0);
  document.getElementById('btnEnter')?.focus();
}

export function setLandingInfo({ year = '', info = '', ctaLabel = '', termLabel = '' } = {}) {
  const y = document.getElementById('landingYear');
  const i = document.getElementById('landingInfo');
  const lbl = document.getElementById('btnEnterLabel');
  const pill = document.getElementById('landingTermPill');
  if (y) y.textContent = year;
  if (i) i.textContent = info;
  if (lbl && ctaLabel) lbl.textContent = ctaLabel;
  if (pill) pill.textContent = termLabel;
}

export function setLandingDropHandler(fn) {
  dropHandler = typeof fn === 'function' ? fn : null;
}

export function initLanding() {
  const skip = document.getElementById('landingSkip');
  if (skip) {
    skip.checked = readSkip();
    skip.addEventListener('change', () => writeSkip(skip.checked));
  }
  document.getElementById('btnEnter')?.addEventListener('click', () => enterApp());
  document.getElementById('btnLandingAbout')?.addEventListener('click', openAbout);
  document.getElementById('btnLandingSources')?.addEventListener('click', openSources);
  document.getElementById('btnHome')?.addEventListener('click', showLanding);

  // Drag & drop a .json backup directly onto the Import card
  const dropZone = document.getElementById('landingDropZone');
  if (dropZone) {
    const setOver = (on) => dropZone.classList.toggle('is-dragover', on);
    dropZone.addEventListener('dragover', (e) => {
      if (!dropHandler) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'copy';
      setOver(true);
    });
    dropZone.addEventListener('dragleave', (e) => {
      if (!dropZone.contains(e.relatedTarget)) setOver(false);
    });
    dropZone.addEventListener('drop', (e) => {
      e.preventDefault();
      setOver(false);
      const file = e.dataTransfer?.files?.[0];
      if (file && dropHandler) dropHandler(file);
    });
  }

  document.addEventListener('keydown', (e) => {
    if (!isLandingOpen() || document.querySelector('dialog[open]') || e.key !== 'Enter' || e.target.closest?.('input, button, a, summary, select, textarea')) return;
    e.preventDefault();
    enterApp();
  });
  if (isLandingOpen()) document.getElementById('btnEnter')?.focus();
}
