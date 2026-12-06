import { formDialog } from './dom.js';

// Page d'accueil affichée avant la vue principale.
const SKIP_KEY = 'maplanif.accueil';
const LEAVE_MS = 380;

const root = document.documentElement;

export function openAbout() {
  return formDialog({
    title: 'À propos',
    body: `<p>Ma planif est un outil indépendant de planification scolaire primaire au Québec. Vos données restent dans ce navigateur ; exportez une sauvegarde <code>.json</code> pour les conserver ou les transférer entre la maison et l’école.</p>
      <p class="hint" style="margin:0"><strong>Travailler sur 2 appareils (maison ↔ école) :</strong> exportez votre sauvegarde <code>.json</code> sur une clé USB ou le nuage de votre CSS, puis importez-la sur l’autre ordinateur. Évitez d’y inscrire des renseignements personnels sur les élèves.</p>`,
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

export function setLandingInfo({ year = '', info = '', ctaLabel = '' } = {}) {
  const y = document.getElementById('landingYear');
  const i = document.getElementById('landingInfo');
  const lbl = document.getElementById('btnEnterLabel');
  if (y) y.textContent = year;
  if (i) i.textContent = info;
  if (lbl && ctaLabel) lbl.textContent = ctaLabel;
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
  document.addEventListener('keydown', (e) => {
    if (!isLandingOpen() || document.querySelector('dialog[open]') || e.key !== 'Enter' || e.target.closest?.('input, button, a, summary, select, textarea')) return;
    e.preventDefault();
    enterApp();
  });
  if (isLandingOpen()) document.getElementById('btnEnter')?.focus();
}
