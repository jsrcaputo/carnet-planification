// Page d'accueil « Carnet de notes primaire » affichée avant la vue principale.
const SKIP_KEY = 'maplanif.accueil';
const LEAVE_MS = 380;

const root = document.documentElement;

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

export function enterApp() {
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
  if (reduce) { finish(); return; }
  root.classList.add('landing-leaving');
  setTimeout(finish, LEAVE_MS);
}

export function showLanding() {
  root.classList.remove('landing-leaving');
  root.classList.add('landing-on');
  window.scrollTo(0, 0);
  document.getElementById('btnEnter')?.focus();
}

export function setLandingInfo({ year = '', info = '' } = {}) {
  const y = document.getElementById('landingYear');
  const i = document.getElementById('landingInfo');
  if (y) y.textContent = year;
  if (i) i.textContent = info;
}

export function initLanding() {
  const skip = document.getElementById('landingSkip');
  if (skip) {
    skip.checked = readSkip();
    skip.addEventListener('change', () => writeSkip(skip.checked));
  }
  document.getElementById('btnEnter')?.addEventListener('click', enterApp);
  document.getElementById('btnHome')?.addEventListener('click', showLanding);
  document.addEventListener('keydown', (e) => {
    if (!isLandingOpen() || e.key !== 'Enter' || e.target.closest?.('input, button')) return;
    e.preventDefault();
    enterApp();
  });
  if (isLandingOpen()) document.getElementById('btnEnter')?.focus();
}
