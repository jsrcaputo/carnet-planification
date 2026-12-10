import { formDialog } from './dom.js';
import { pedagogicalSourceList } from './pedagogy.js';

// Page d'accueil affichée avant la vue principale.
const SKIP_KEY = 'maplanif.accueil';
const LEAVE_MS = 380;

const root = document.documentElement;
let ambientTimer = null;

export function openAbout() {
  return formDialog({
    title: 'À propos',
    body: `<p>Ma planif est un outil indépendant de planification pour le préscolaire, le primaire et l’accueil, utilisable sans compte sur cet appareil ou avec une synchronisation entre appareils.</p>
      <p class="hint"><strong>Sans compte :</strong> votre planification reste enregistrée sur cet appareil, et vous pouvez en sauvegarder une copie en fichier (<code>.json</code>) dans le menu à tout moment.</p>
      <p class="hint" style="margin:0"><strong>Avec un compte (optionnel) :</strong> connexion par Google personnel ou courriel/mot de passe, données hébergées au Canada sans aucun dossier d’élève, avec export et suppression de compte possibles en tout temps (<a href="confidentialite.html" target="_blank" rel="noopener">Politique de confidentialité</a>).</p>`,
    actions: [{ label: 'Fermer', value: 'ok', primary: true }],
  });
}

export function openSources(cat) {
  const refs = pedagogicalSourceList(cat);
  return formDialog({
    title: 'Sources pédagogiques',
    body: `<p>Le catalogue réunit des repères du PFEQ, du Programme-cycle de l’éducation préscolaire et de l’intégration linguistique, scolaire et sociale (ILSS). Il ne remplace pas les documents officiels.</p>
      ${refs.length ? `<ul class="pedagogical-sources">${refs.map((ref) => `<li>${ref}</li>`).join('')}</ul>` : ''}
      <p>La fiche d’une notion distingue ses sources, les exemples et les critères résumés. Les références sont aussi dans le <a href="pda.json" target="_blank" rel="noopener">catalogue pédagogique (JSON)</a>.</p>`,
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

/** Surligne la vraie journée de la semaine (lundi=1 à vendredi=5); aucune colonne la fin de semaine. */
export function syncMiniWeekToday(rootEl = document, now = new Date()) {
  const dow = now.getDay();
  const isSchoolDay = dow >= 1 && dow <= 5;
  rootEl.querySelectorAll('.mini-week .mw-col[data-dow]').forEach((col) => {
    const colDow = Number(col.dataset.dow);
    col.classList.toggle('is-today', isSchoolDay && colDow === dow);
    col.classList.toggle('is-past', isSchoolDay && colDow < dow);
  });
}

function slotState(slot) {
  if (slot.classList.contains('is-brand')) return 'is-brand';
  if (slot.classList.contains('is-accent')) return 'is-accent';
  return '';
}

function applySlotState(slot, state) {
  slot.classList.remove('is-brand', 'is-accent');
  if (state) slot.classList.add(state);
}

function spawnVapor(fxLayer, miniRect, slot, state) {
  const r = slot.getBoundingClientRect();
  if (!r.width || !r.height) return;
  const cx = r.left - miniRect.left + r.width / 2;
  const top = r.top - miniRect.top;
  const colorVar = state === 'is-accent' ? 'var(--accent)' : 'var(--brand-fg)';

  const vapor = document.createElement('span');
  vapor.className = 'mw-vapor';
  vapor.style.left = `${cx}px`;
  vapor.style.top = `${top - 5}px`;
  vapor.style.width = `${Math.max(30, r.width * 1.35)}px`;
  vapor.style.height = `${r.height + 14}px`;
  vapor.style.setProperty('--vc', colorVar);
  vapor.addEventListener('animationend', () => vapor.remove(), { once: true });
  setTimeout(() => vapor.remove(), 1450);
  fxLayer.append(vapor);

  for (let i = 0; i < 7; i++) {
    const spark = document.createElement('span');
    spark.className = 'mw-spark';
    const size = (2.5 + Math.random() * 1.7).toFixed(1);
    const px = r.left - miniRect.left + r.width * (0.1 + i * 0.13);
    const py = top + r.height * (0.18 + Math.random() * 0.55);
    const dx = ((Math.random() - 0.5) * 28).toFixed(1);
    const dy = (-18 - Math.random() * 14).toFixed(1);
    spark.style.width = `${size}px`;
    spark.style.height = `${size}px`;
    spark.style.left = `${px}px`;
    spark.style.top = `${py}px`;
    spark.style.setProperty('--vc', colorVar);
    spark.style.setProperty('--dx', `${dx}px`);
    spark.style.setProperty('--dy', `${dy}px`);
    spark.style.setProperty('--dur', `${980 + Math.round(Math.random() * 340)}ms`);
    spark.style.setProperty('--delay', `${i * 55}ms`);
    spark.addEventListener('animationend', () => spark.remove(), { once: true });
    setTimeout(() => spark.remove(), 1600);
    fxLayer.append(spark);
  }
}

function startMiniWeekAmbient() {
  if (ambientTimer) return;
  const isReduce = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

  const tick = () => {
    ambientTimer = setTimeout(tick, 2200 + Math.round(Math.random() * 600));
    if (!isLandingOpen() || document.hidden) return;
    const mini = document.querySelector('.mini-week');
    const fx = mini?.querySelector('.mw-fx');
    if (!mini || !fx) return;
    const slots = [...mini.querySelectorAll('.mw-slot')].filter((s) => !s.classList.contains('is-morph-out') && !s.classList.contains('is-morph-in'));
    const filled = slots.filter((s) => slotState(s));
    if (!filled.length) return;
    const a = filled[Math.floor(Math.random() * filled.length)];
    const colA = a.closest('.mw-col');
    const stateA = slotState(a);
    const candidates = slots.filter((s) => s !== a && s.closest('.mw-col') !== colA && slotState(s) !== stateA);
    if (!candidates.length) return;
    const b = candidates[Math.floor(Math.random() * candidates.length)];
    const stateB = slotState(b);
    const miniRect = mini.getBoundingClientRect();
    if (!miniRect.width) return;

    a.classList.add('is-morph-out');
    b.classList.add('is-morph-out');
    if (!isReduce()) {
      spawnVapor(fx, miniRect, a, stateA);
      if (stateB) spawnVapor(fx, miniRect, b, stateB);
    }

    setTimeout(() => {
      applySlotState(a, stateB);
      applySlotState(b, stateA);
      a.classList.remove('is-morph-out');
      b.classList.remove('is-morph-out');
      a.classList.add('is-morph-in');
      b.classList.add('is-morph-in');
      setTimeout(() => {
        a.classList.remove('is-morph-in');
        b.classList.remove('is-morph-in');
      }, 560);
    }, 460);
  };

  ambientTimer = setTimeout(tick, 850);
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
    window.dispatchEvent(new Event('maplanif:entered'));
  };
  if (reduce || immediate) { finish(); return; }
  root.classList.add('landing-leaving');
  setTimeout(finish, LEAVE_MS);
}

export function showLanding() {
  root.classList.remove('landing-leaving');
  root.classList.add('landing-on');
  syncMiniWeekToday();
  window.scrollTo(0, 0);
  focusPrimaryLandingAction();
}

function focusPrimaryLandingAction() {
  const single = document.getElementById('landingCardSingle');
  if (single && !single.hidden) {
    document.getElementById('btnEnterSingle')?.focus();
    return;
  }
  const localCard = document.getElementById('landingCardLocal');
  if (localCard?.classList.contains('is-featured')) {
    document.getElementById('btnEnter')?.focus();
  } else {
    document.getElementById('btnLandingCloud')?.focus();
  }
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
  document.getElementById('btnEnter')?.addEventListener('click', () => enterApp());
  document.getElementById('btnEnterSingle')?.addEventListener('click', () => enterApp());
  document.getElementById('btnLandingAbout')?.addEventListener('click', openAbout);
  document.getElementById('btnHome')?.addEventListener('click', showLanding);

  syncMiniWeekToday();
  startMiniWeekAmbient();

  document.addEventListener('keydown', (e) => {
    if (!isLandingOpen() || document.querySelector('dialog[open]') || e.key !== 'Enter' || e.target.closest?.('input, button, a, summary, select, textarea')) return;
    const single = document.getElementById('landingCardSingle');
    const localCard = document.getElementById('landingCardLocal');
    if ((single && !single.hidden) || localCard?.classList.contains('is-featured')) {
      e.preventDefault();
      enterApp();
    }
  });
  if (isLandingOpen()) focusPrimaryLandingAction();
}
