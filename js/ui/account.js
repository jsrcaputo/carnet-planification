import { esc } from '../util.js';
import { formatDate } from '../calendar.js';
import { isSchoolEmail, generateNoncePair } from '../cloud.js';
import { formDialog, confirmDialog, toast } from './dom.js';
import { icon } from './icons.js';

let gsiLoadPromise = null;

function loadGoogleGsiScript() {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return Promise.reject(new Error('Navigateur requis.'));
  }
  if (window.google?.accounts?.id) return Promise.resolve(window.google);
  if (gsiLoadPromise) return gsiLoadPromise;
  gsiLoadPromise = new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'https://accounts.google.com/gsi/client';
    script.async = true;
    script.defer = true;
    script.onload = () => {
      if (window.google?.accounts?.id) resolve(window.google);
      else {
        gsiLoadPromise = null;
        reject(new Error('Service Google Identity indisponible.'));
      }
    };
    script.onerror = () => {
      gsiLoadPromise = null;
      script.remove();
      reject(new Error('Impossible de charger le bouton Google.'));
    };
    document.head.append(script);
  });
  return gsiLoadPromise;
}

const GOOGLE_G_SVG = `<svg class="auth-google-ico" viewBox="0 0 24 24" aria-hidden="true">
  <path fill="#4285F4" d="M23.5 12.3c0-.8-.1-1.6-.2-2.3H12v4.4h6.5a5.5 5.5 0 0 1-2.4 3.6v3h3.9c2.3-2.1 3.5-5.2 3.5-8.7Z"/>
  <path fill="#34A853" d="M12 24c3.2 0 6-1.1 8-2.9l-3.9-3c-1.1.7-2.5 1.2-4.1 1.2-3.1 0-5.8-2.1-6.8-5H1.2v3.1A12 12 0 0 0 12 24Z"/>
  <path fill="#FBBC05" d="M5.2 14.3A7.2 7.2 0 0 1 4.8 12c0-.8.1-1.6.4-2.3V6.6H1.2A12 12 0 0 0 0 12c0 1.9.5 3.8 1.2 5.4l4-3.1Z"/>
  <path fill="#EA4335" d="M12 4.7c1.8 0 3.3.6 4.6 1.8l3.4-3.4A11.9 11.9 0 0 0 12 0 12 12 0 0 0 1.2 6.6l4 3.1c1-2.9 3.7-5 6.8-5Z"/>
</svg>`;

function formatTimeShort(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleTimeString('fr-CA', { hour: '2-digit', minute: '2-digit' });
}

function formatDateTimeShort(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const day = formatDate(iso.slice(0, 10), { day: 'numeric', month: 'short' });
  const time = formatTimeShort(iso);
  return time ? `${day} à ${time}` : day;
}

export function syncStatusInfo(syncState, { isConfigured, isAuthenticated, isDemo } = {}) {
  if (!isConfigured) {
    return { tone: 'muted', label: 'Synchro (à configurer)', short: 'À configurer', iconName: 'cloud' };
  }
  if (!isAuthenticated) {
    return { tone: 'muted', label: 'Se connecter (synchro)', short: 'Hors compte', iconName: 'cloud' };
  }
  if (isDemo) {
    return { tone: 'muted', label: 'Synchro en pause (démo)', short: 'Démo', iconName: 'cloudOff' };
  }
  const s = syncState?.state || 'idle';
  if (s === 'syncing') return { tone: 'syncing', label: 'Synchronisation…', short: 'Synchro…', iconName: 'cloud' };
  if (s === 'pending') return { tone: 'pending', label: 'Enregistrement cloud…', short: 'En attente', iconName: 'cloud' };
  if (s === 'synced' || s === 'idle') {
    const t = formatTimeShort(syncState?.lastSyncedAt);
    return {
      tone: 'ok',
      label: t ? `Synchronisé · ${t}` : 'Synchronisé',
      short: 'Synchronisé',
      iconName: 'cloudCheck',
    };
  }
  if (s === 'offline') return { tone: 'warn', label: 'Hors ligne · enregistré ici', short: 'Hors ligne', iconName: 'cloudOff' };
  if (s === 'conflict') return { tone: 'danger', label: 'Conflit de synchro à choisir', short: 'Conflit', iconName: 'alert' };
  if (s === 'expired') return { tone: 'danger', label: 'Session expirée · reconnectez-vous', short: 'Reconnecter', iconName: 'alert' };
  return { tone: 'danger', label: 'Erreur de synchronisation', short: 'Erreur', iconName: 'cloudOff' };
}

export function openCloudSetupDialog() {
  return formDialog({
    title: 'Configurer la synchronisation Supabase',
    body: `<p>La synchronisation cloud est prête dans le code, mais vos clés Supabase ne sont pas encore renseignées.</p>
      <ol class="preview-list" style="max-height:none">
        <li>Créez un projet gratuit sur <strong>supabase.com</strong> (région <strong>Montréal / ca-central-1</strong>) et exécutez <code>supabase/schema.sql</code> dans le SQL Editor.</li>
        <li>Copiez l’URL du projet et la clé publique <code>anon</code> dans <code>js/cloud-config.js</code>.</li>
        <li>Configurez les URLs de redirection et le fournisseur Google selon <code>supabase/README.md</code>.</li>
      </ol>
      <p class="hint" style="margin:0">Sur un domaine de production, tant que <code>js/cloud-config.js</code> est vide, l’interface cloud reste automatiquement masquée.</p>`,
    actions: [{ label: 'Fermer', value: 'ok', primary: true }],
  });
}

export async function openAuthDialog(cloudCtx, { initialMode = 'login' } = {}) {
  const { client } = cloudCtx;
  let method = (initialMode === 'signup' || initialMode === 'forgot') ? 'email' : 'google';
  let emailMode = ['login', 'signup', 'forgot'].includes(initialMode) ? initialMode : 'login';
  let busy = false;
  let pendingConfirmEmail = '';
  let gisSignedIn = false;
  let gisMountStarted = false;

  const result = await formDialog({
    title: 'Synchroniser ma planification',
    className: 'auth-dialog',
    body: `<div class="auth-tabs seg-control" role="tablist" aria-label="Méthode de connexion">
        <button type="button" role="tab" data-auth-method="google" aria-selected="${method === 'google'}">Compte Google</button>
        <button type="button" role="tab" data-auth-method="email" aria-selected="${method === 'email'}">Courriel</button>
      </div>

      <div data-auth-oauth class="auth-oauth-panel">
        <p class="auth-oauth-lead">Connexion en un clic avec votre compte Google personnel — votre compte est créé automatiquement la 1re fois.</p>
        <div class="auth-gis-slot" data-google-gis-slot hidden></div>
        <button type="button" class="btn auth-google-btn" data-google-login>
          ${GOOGLE_G_SVG}
          <span>Continuer avec Google</span>
        </button>
        <p class="auth-warn-box">${icon('alert', 'ico ico-sm')}<span><strong>Utilisez votre compte Google personnel</strong> (ex. <code>@gmail.com</code>). Les comptes scolaires <code>.ggl</code> bloquent souvent les applications externes.</span></p>
      </div>

      <div data-auth-confirm class="auth-confirm-box" hidden></div>

      <div data-auth-fields class="auth-fields">
        <p class="hint" data-forgot-intro hidden style="margin:0">Entrez votre courriel pour recevoir un lien de réinitialisation de mot de passe.</p>
        <label class="field">
          <span>Courriel personnel</span>
          <input type="email" name="email" autocomplete="email" placeholder="prenom.nom@exemple.ca" required>
        </label>
        <p class="auth-school-warn" data-school-warn hidden>${icon('info', 'ico ico-sm')}<span>Conseil : utilisez plutôt votre courriel personnel afin de garder accès à vos planifications si vous changez d’école ou de CSS.</span></p>

        <label class="field" data-pw-wrap>
          <span>Mot de passe</span>
          <input type="password" name="password" autocomplete="current-password" minlength="8" placeholder="8 caractères minimum">
        </label>

        <label class="field" data-pw2-wrap hidden>
          <span>Confirmer le mot de passe</span>
          <input type="password" name="password2" autocomplete="new-password" minlength="8" placeholder="Répétez le mot de passe">
        </label>

        <div class="auth-inline-row" data-login-extras>
          <button type="button" class="link-btn" data-forgot>Mot de passe oublié ?</button>
          <button type="button" class="link-btn" data-to-signup>Pas de compte ? Créer un compte</button>
        </div>
        <div class="auth-inline-row" data-signup-extras hidden>
          <button type="button" class="link-btn" data-to-login>Déjà un compte ? Se connecter</button>
        </div>
        <div class="auth-inline-row" data-forgot-back hidden>
          <button type="button" class="link-btn" data-back-login>← Retour à la connexion</button>
        </div>
      </div>

      <p class="auth-privacy">${icon('shield', 'ico ico-sm')}<span>Hébergé au Canada · Aucune donnée d’élève · Suppression du compte possible en tout temps · <a href="confidentialite.html" target="_blank" rel="noopener">Confidentialité</a></span></p>`,
    actions: [
      { label: 'Fermer', value: 'cancel' },
      { label: 'Se connecter', value: 'submit', primary: true },
    ],
    onMount(form, dlg, showError) {
      const submitBtn = dlg.querySelector('button[data-action="submit"]');
      const cancelBtn = dlg.querySelector('button[data-action="cancel"]');
      const tabs = [...dlg.querySelectorAll('[data-auth-method]')];
      const oauthBox = dlg.querySelector('[data-auth-oauth]');
      const fieldsBox = dlg.querySelector('[data-auth-fields]');
      const confirmBox = dlg.querySelector('[data-auth-confirm]');
      const forgotIntro = dlg.querySelector('[data-forgot-intro]');
      const emailInput = form.elements.email;
      const pwWrap = dlg.querySelector('[data-pw-wrap]');
      const pwInput = form.elements.password;
      const pw2Wrap = dlg.querySelector('[data-pw2-wrap]');
      const pw2Input = form.elements.password2;
      const loginExtras = dlg.querySelector('[data-login-extras]');
      const signupExtras = dlg.querySelector('[data-signup-extras]');
      const forgotBack = dlg.querySelector('[data-forgot-back]');
      const schoolWarn = dlg.querySelector('[data-school-warn]');
      const googleBtn = dlg.querySelector('[data-google-login]');
      const gisSlot = dlg.querySelector('[data-google-gis-slot]');
      const googleClientId = client.getGoogleClientId?.() || '';
      let activeRawNonce = '';

      const mountGoogleGis = async () => {
        if (gisMountStarted || !googleClientId || !gisSlot || !dlg.isConnected) return;
        gisMountStarted = true;
        try {
          const [google] = await Promise.all([
            loadGoogleGsiScript(),
            new Promise((r) => requestAnimationFrame(r)),
          ]);
          if (!dlg.isConnected || !dlg.open) return;
          const renderGisButton = async () => {
            const { rawNonce, hashedNonce } = await generateNoncePair();
            activeRawNonce = rawNonce;
            google.accounts.id.initialize({
              client_id: googleClientId,
              nonce: hashedNonce,
              auto_select: false,
              ux_mode: 'popup',
              callback: async (resp) => {
                if (!dlg.isConnected || !dlg.open || busy) return;
                if (!resp?.credential) {
                  showError('Jeton Google manquant. Réessayez.');
                  return;
                }
                showError('');
                setBusy(true);
                try {
                  await client.signInWithGoogleIdToken(resp.credential, activeRawNonce);
                  gisSignedIn = true;
                  dlg.close();
                } catch (err) {
                  setBusy(false);
                  showError(err?.message || 'Connexion Google impossible.');
                  renderGisButton().catch(() => {});
                }
              },
            });
            gisSlot.innerHTML = '';
            gisSlot.hidden = false;
            googleBtn.hidden = true;
            const width = Math.min(400, Math.max(240, Math.floor(gisSlot.clientWidth || oauthBox.clientWidth || 360)));
            const isDark = document.documentElement.classList.contains('theme-dark');
            google.accounts.id.renderButton(gisSlot, {
              type: 'standard',
              theme: isDark ? 'filled_black' : 'outline',
              size: 'large',
              text: 'continue_with',
              shape: 'rectangular',
              locale: 'fr',
              width,
            });
          };
          await renderGisButton();
        } catch {
          gisMountStarted = false;
          if (gisSlot) gisSlot.hidden = true;
          googleBtn.hidden = false;
        }
      };

      const syncModeUi = () => {
        showError('');
        const isConfirmDone = Boolean(pendingConfirmEmail);
        tabs.forEach((b) => b.setAttribute('aria-selected', String(b.dataset.authMethod === method)));
        dlg.querySelector('.auth-tabs').hidden = isConfirmDone || (method === 'email' && emailMode === 'forgot');
        confirmBox.hidden = !isConfirmDone;
        if (isConfirmDone) {
          oauthBox.hidden = true;
          fieldsBox.hidden = true;
          submitBtn.hidden = true;
          cancelBtn.textContent = 'Fermer';
          confirmBox.innerHTML = `<p><strong>Vérifiez votre boîte de réception</strong></p>
            <p>Un courriel de confirmation vient d’être envoyé à <strong>${esc(pendingConfirmEmail)}</strong>. Cliquez sur le lien reçu pour activer votre compte, puis revenez vous connecter.</p>`;
          return;
        }

        const isGoogle = method === 'google';
        oauthBox.hidden = !isGoogle;
        fieldsBox.hidden = isGoogle;
        submitBtn.hidden = isGoogle;
        cancelBtn.textContent = isGoogle ? 'Fermer' : 'Annuler';
        if (isGoogle) {
          mountGoogleGis();
          return;
        }

        forgotIntro.hidden = emailMode !== 'forgot';
        pwWrap.hidden = emailMode === 'forgot';
        pwInput.disabled = emailMode === 'forgot';
        pwInput.autocomplete = emailMode === 'signup' ? 'new-password' : 'current-password';
        pw2Wrap.hidden = emailMode !== 'signup';
        pw2Input.disabled = emailMode !== 'signup';
        loginExtras.hidden = emailMode !== 'login';
        if (signupExtras) signupExtras.hidden = emailMode !== 'signup';
        forgotBack.hidden = emailMode !== 'forgot';
        submitBtn.textContent = emailMode === 'signup'
          ? 'Créer mon compte'
          : emailMode === 'forgot'
            ? 'Envoyer le lien'
            : 'Se connecter';
      };

      const setBusy = (on) => {
        busy = on;
        submitBtn.disabled = on;
        googleBtn.disabled = on;
      };

      emailInput.addEventListener('input', () => {
        schoolWarn.hidden = !isSchoolEmail(emailInput.value);
      });

      tabs.forEach((b) => b.addEventListener('click', () => {
        if (busy) return;
        method = b.dataset.authMethod;
        if (method === 'email' && emailMode === 'forgot') emailMode = 'login';
        syncModeUi();
        if (method === 'email') emailInput.focus();
      }));

      dlg.querySelector('[data-to-signup]')?.addEventListener('click', () => {
        if (busy) return;
        emailMode = 'signup';
        syncModeUi();
        emailInput.focus();
      });

      dlg.querySelector('[data-to-login]')?.addEventListener('click', () => {
        if (busy) return;
        emailMode = 'login';
        syncModeUi();
        emailInput.focus();
      });

      dlg.querySelector('[data-forgot]').addEventListener('click', () => {
        if (busy) return;
        emailMode = 'forgot';
        syncModeUi();
        emailInput.focus();
      });

      dlg.querySelector('[data-back-login]').addEventListener('click', () => {
        if (busy) return;
        emailMode = 'login';
        syncModeUi();
        emailInput.focus();
      });

      googleBtn.addEventListener('click', async () => {
        if (busy) return;
        showError('');
        setBusy(true);
        try {
          await client.startGoogleOAuth();
        } catch (err) {
          setBusy(false);
          showError(err?.message || 'Impossible d’ouvrir la connexion Google.');
        }
      });

      dlg._authUi = { syncModeUi, setBusy };
      syncModeUi();
    },
    async onSubmit(action, form, dlg) {
      if (action !== 'submit' || method === 'google') return true;
      if (busy) return false;
      const email = form.elements.email.value.trim();
      const pw = form.elements.password.value;
      const pw2 = form.elements.password2.value;
      if (!email || !email.includes('@')) return 'Entrez une adresse courriel valide.';

      if (emailMode === 'forgot') {
        dlg._authUi.setBusy(true);
        try {
          await client.resetPassword(email);
          toast(`Si un compte existe pour ${email}, un courriel de réinitialisation a été envoyé.`);
          return true;
        } catch (err) {
          return err?.message || 'Envoi impossible.';
        } finally {
          dlg._authUi.setBusy(false);
        }
      }

      if (!pw || pw.length < 8) return 'Le mot de passe doit contenir au moins 8 caractères.';
      if (emailMode === 'signup' && pw !== pw2) return 'Les deux mots de passe ne correspondent pas.';

      dlg._authUi.setBusy(true);
      try {
        if (emailMode === 'signup') {
          const res = await client.signUp(email, pw);
          if (!res.ok) return res.error || 'Création du compte impossible.';
          if (res.needsConfirmation) {
            pendingConfirmEmail = res.email || email;
            dlg._authUi.syncModeUi();
            return false;
          }
          return true;
        }
        await client.signInWithPassword(email, pw);
        return true;
      } catch (err) {
        return err?.message || 'Connexion impossible.';
      } finally {
        dlg._authUi.setBusy(false);
      }
    },
  });

  if ((result?.action === 'submit' || gisSignedIn) && client.isAuthenticated()) {
    await cloudCtx.onSignedIn();
  }
}

export async function openRecoveryPasswordDialog(cloudCtx) {
  const { client } = cloudCtx;
  let busy = false;
  const r = await formDialog({
    title: 'Nouveau mot de passe',
    body: `<p>Choisissez un nouveau mot de passe pour votre compte <strong>${esc(client.getUser()?.email || '')}</strong>.</p>
      <label class="field"><span>Nouveau mot de passe</span><input type="password" name="pw1" autocomplete="new-password" minlength="8" placeholder="8 caractères minimum" required></label>
      <label class="field"><span>Confirmer le mot de passe</span><input type="password" name="pw2" autocomplete="new-password" minlength="8" required></label>`,
    actions: [
      { label: 'Plus tard', value: 'cancel' },
      { label: 'Enregistrer', value: 'ok', primary: true },
    ],
    async onSubmit(action, form, dlg) {
      if (action !== 'ok') return true;
      if (busy) return false;
      const pw1 = form.elements.pw1.value;
      const pw2 = form.elements.pw2.value;
      if (!pw1 || pw1.length < 8) return 'Le mot de passe doit contenir au moins 8 caractères.';
      if (pw1 !== pw2) return 'Les deux mots de passe ne correspondent pas.';
      busy = true;
      dlg.querySelector('button[data-action="ok"]').disabled = true;
      try {
        await client.updatePassword(pw1);
        toast('Mot de passe mis à jour.');
        return true;
      } catch (err) {
        return err?.message || 'Mise à jour impossible.';
      } finally {
        busy = false;
        dlg.querySelector('button[data-action="ok"]').disabled = false;
      }
    },
  });
  return Boolean(r?.action === 'ok');
}

export async function openSyncChoiceDialog(cloudCtx, conflict) {
  if (!conflict) return false;
  const { sync, exportJson, refreshUi } = cloudCtx;
  const local = conflict.localDoc || {};
  const remote = conflict.remoteDoc || {};
  const remoteMeta = conflict.remoteRow || {};
  const remoteDate = formatDateTimeShort(remoteMeta.updated_at);
  let busy = false;

  const r = await formDialog({
    title: 'Deux versions de votre planification',
    body: `<p>${conflict.reason === 'revision'
      ? 'Votre planification a été modifiée ailleurs pendant que vous travailliez ici. Choisissez la version à conserver :'
      : 'Cet appareil et votre compte cloud contiennent tous les deux des données pour cette année scolaire. Quelle version conserver ?'}</p>
      <div class="import-compare">
        <div>
          <small>Cet appareil (local)</small>
          <strong>${esc(local.year?.libelle || 'Année')}</strong>
          <span class="meta-line num">${(local.lessons || []).length} séance(s) · ${(local.ideas || []).length} idée(s)</span>
        </div>
        <div>
          <small>Votre compte (cloud${remoteDate ? ` · ${esc(remoteDate)}` : ''})</small>
          <strong>${esc(remoteMeta.year_label || remote.year?.libelle || 'Année')}</strong>
          <span class="meta-line num">${(remote.lessons || []).length} séance(s) · ${(remote.ideas || []).length} idée(s)</span>
        </div>
      </div>
      <p class="hint" style="margin:0">Avant tout remplacement, l’autre version sera archivée dans votre compte cloud. Si cette sauvegarde échoue, rien ne sera remplacé.</p>`,
    actions: [
      { label: 'Exporter le local (.json)', value: 'export', left: true, icon: icon('download', 'ico ico-sm') },
      { label: 'Utiliser le cloud', value: 'remote', icon: icon('cloud', 'ico ico-sm') },
      { label: 'Garder cet appareil', value: 'local', primary: true },
    ],
    async onSubmit(action, _form, dlg) {
      if (action === 'export') {
        await exportJson({ saveAs: true });
        return false;
      }
      if (action !== 'remote' && action !== 'local') return true;
      if (busy) return false;
      busy = true;
      dlg.querySelectorAll('.dialog-foot button').forEach((b) => { b.disabled = true; });
      try {
        const res = await sync.resolveConflict(action);
        if (!res?.ok) {
          return res?.error || 'Synchronisation impossible pour le moment.';
        }
        toast(action === 'remote' ? 'Version du cloud chargée.' : 'Version de cet appareil enregistrée dans le cloud.');
        return true;
      } finally {
        busy = false;
        dlg.querySelectorAll('.dialog-foot button').forEach((b) => { b.disabled = false; });
      }
    },
  });

  refreshUi();
  return Boolean(r?.action === 'remote' || r?.action === 'local');
}

async function openChangePasswordDialog(client) {
  let busy = false;
  await formDialog({
    title: 'Changer mon mot de passe',
    body: `<label class="field"><span>Nouveau mot de passe</span><input type="password" name="pw1" autocomplete="new-password" minlength="8" placeholder="8 caractères minimum" required></label>
      <label class="field"><span>Confirmer le mot de passe</span><input type="password" name="pw2" autocomplete="new-password" minlength="8" required></label>`,
    actions: [
      { label: 'Annuler', value: 'cancel' },
      { label: 'Mettre à jour', value: 'ok', primary: true },
    ],
    async onSubmit(action, form, dlg) {
      if (action !== 'ok') return true;
      if (busy) return false;
      const pw1 = form.elements.pw1.value;
      const pw2 = form.elements.pw2.value;
      if (!pw1 || pw1.length < 8) return 'Le mot de passe doit contenir au moins 8 caractères.';
      if (pw1 !== pw2) return 'Les deux mots de passe ne correspondent pas.';
      busy = true;
      dlg.querySelector('button[data-action="ok"]').disabled = true;
      try {
        await client.updatePassword(pw1);
        toast('Mot de passe mis à jour.');
        return true;
      } catch (err) {
        return err?.message || 'Mise à jour impossible.';
      } finally {
        busy = false;
        dlg.querySelector('button[data-action="ok"]').disabled = false;
      }
    },
  });
}

async function confirmSignOutWithCacheOption() {
  let clearLocal = false;
  const r = await formDialog({
    title: 'Se déconnecter',
    body: `<p>Vous resterez libre d’utiliser l’application en mode local ou de vous reconnecter plus tard.</p>
      <label class="check"><input type="checkbox" name="clearLocal"> Vider aussi le cache de ce navigateur (recommandé sur un ordinateur partagé à l’école)</label>`,
    actions: [
      { label: 'Annuler', value: 'cancel' },
      { label: 'Se déconnecter', value: 'ok', primary: true },
    ],
    onSubmit(action, form) {
      if (action === 'ok') clearLocal = Boolean(form.elements.clearLocal?.checked);
      return true;
    },
  });
  return r?.action === 'ok' ? { confirmed: true, clearLocal } : { confirmed: false, clearLocal: false };
}

async function confirmDeleteAccountDialog(cloudCtx) {
  const { exportJson } = cloudCtx;
  const r = await formDialog({
    title: 'Supprimer mon compte cloud',
    body: `<p><strong>Cette action est définitive.</strong> Votre compte et toutes vos années enregistrées dans le cloud seront immédiatement supprimés.</p>
      <p class="hint">La copie actuellement ouverte dans ce navigateur restera intacte à moins que vous ne l’effaciez manuellement. Exportez un fichier <code>.json</code> par sécurité si besoin.</p>
      <label class="field"><span>Tapez <code>SUPPRIMER</code> pour confirmer</span><input type="text" name="confirmWord" autocomplete="off" placeholder="SUPPRIMER"></label>`,
    actions: [
      { label: 'Exporter (.json) d’abord', value: 'export', left: true, icon: icon('download', 'ico ico-sm') },
      { label: 'Annuler', value: 'cancel' },
      { label: 'Supprimer définitivement', value: 'delete', danger: true },
    ],
    async onSubmit(action, form) {
      if (action === 'export') {
        await exportJson({ saveAs: true });
        return false;
      }
      if (action !== 'delete') return true;
      if (form.elements.confirmWord.value.trim().toUpperCase() !== 'SUPPRIMER') {
        return 'Tapez exactement SUPPRIMER pour confirmer la suppression.';
      }
      return true;
    },
  });
  return r?.action === 'delete';
}

export async function openAccountDialog(cloudCtx) {
  const { client, sync, store, exportJson, refreshUi, onSignedOut, onAccountDeleted } = cloudCtx;
  if (!client.isAuthenticated()) {
    return openAuthDialog(cloudCtx);
  }
  const user = client.getUser();
  const provider = client.getProvider();
  const providerLabel = provider === 'google' ? 'Google' : 'Courriel et mot de passe';

  const statusHtml = () => {
    const info = syncStatusInfo(sync.getState(), {
      isConfigured: client.isConfigured(),
      isAuthenticated: client.isAuthenticated(),
      isDemo: store.isDemo(),
    });
    return `<span class="account-status-pill is-${esc(info.tone)}">${icon(info.iconName, 'ico ico-sm')}<span>${esc(info.label)}</span></span>`;
  };

  let closeAfterAction = null;

  await formDialog({
    title: 'Mon compte & synchronisation',
    className: 'account-dialog',
    body: `<div class="account-card">
        <div class="account-identity">
          <strong>${esc(user?.email || 'Compte connecté')}</strong>
          <span class="meta-line">Connexion : ${esc(providerLabel)}</span>
        </div>
        <div class="account-sync-row">
          <div data-acc-status>${statusHtml()}</div>
          <div class="account-sync-actions">
            <button type="button" class="btn btn-sm" data-acc-conflict hidden>Choisir la version</button>
            <button type="button" class="btn btn-sm btn-primary" data-acc-sync>${icon('refresh', 'ico ico-sm')}<span>Synchroniser</span></button>
          </div>
        </div>
      </div>

      <section class="account-section">
        <div class="account-section-head">
          <h3>Mes années dans le cloud</h3>
          <span class="meta-line" data-years-count></span>
        </div>
        <div class="account-years" data-acc-years>
          <p class="hint" style="margin:0">Chargement…</p>
        </div>
      </section>

      <div class="account-actions-grid">
        ${provider !== 'google' ? `<button type="button" class="btn" data-acc-pw>${icon('key', 'ico ico-sm')}<span>Changer le mot de passe</span></button>` : ''}
        <button type="button" class="btn" data-acc-export>${icon('download', 'ico ico-sm')}<span>Exporter (.json)</span></button>
        <button type="button" class="btn" data-acc-logout>${icon('logOut', 'ico ico-sm')}<span>Se déconnecter</span></button>
      </div>

      <p class="auth-privacy">${icon('shield', 'ico ico-sm')}<span>Loi 25 : données hébergées au Canada, sans aucun dossier d’élève. Vous pouvez exporter vos carnets ou supprimer votre compte à tout moment. <a href="confidentialite.html" target="_blank" rel="noopener">Politique de confidentialité</a></span></p>

      <div class="account-danger">
        <button type="button" class="btn btn-danger-ghost btn-sm" data-acc-delete>${icon('trash', 'ico ico-sm')}<span>Supprimer mon compte et mes données cloud…</span></button>
      </div>`,
    actions: [{ label: 'Fermer', value: 'close', primary: true }],
    onMount(_form, dlg, showError) {
      const statusHost = dlg.querySelector('[data-acc-status]');
      const conflictBtn = dlg.querySelector('[data-acc-conflict]');
      const syncBtn = dlg.querySelector('[data-acc-sync]');
      const yearsHost = dlg.querySelector('[data-acc-years]');
      const yearsCount = dlg.querySelector('[data-years-count]');

      const refreshStatus = () => {
        const st = sync.getState();
        statusHost.innerHTML = statusHtml();
        conflictBtn.hidden = st.state !== 'conflict';
        syncBtn.disabled = st.state === 'syncing' || store.isDemo();
      };

      const renderYears = async () => {
        yearsHost.innerHTML = '<p class="hint" style="margin:0">Chargement…</p>';
        try {
          const rows = await client.listNotebooks();
          const currentYearId = store.get().year.id;
          yearsCount.textContent = `${rows.length} / 15`;
          if (!rows.length) {
            yearsHost.innerHTML = '<p class="hint" style="margin:0">Aucune année enregistrée dans le cloud pour l’instant.</p>';
            return;
          }
          yearsHost.innerHTML = rows.map((row) => {
            const active = row.year_id === currentYearId;
            const label = row.year_label || row.year_id;
            const dateStr = formatDateTimeShort(row.updated_at);
            return `<div class="account-year-row ${active ? 'is-active' : ''}" data-year-row="${esc(row.year_id)}">
              <div class="account-year-copy">
                <strong>${esc(label)}${active ? ' <span class="year-pill">Ouverte</span>' : ''}</strong>
                <small class="meta-line num">Rév. ${esc(String(row.revision || 1))}${dateStr ? ` · ${esc(dateStr)}` : ''}</small>
              </div>
              <div class="account-year-btns">
                ${!active ? `<button type="button" class="btn btn-sm" data-year-open="${esc(row.year_id)}">Ouvrir</button>` : ''}
                ${!active ? `<button type="button" class="icon-btn btn-sm is-danger" data-year-del="${esc(row.year_id)}" title="Supprimer cette année du cloud" aria-label="Supprimer ${esc(label)} du cloud">${icon('trash', 'ico ico-sm')}</button>` : ''}
              </div>
            </div>`;
          }).join('');
        } catch (err) {
          yearsHost.innerHTML = `<p class="hint" style="margin:0">${esc(err?.message || 'Liste indisponible hors-ligne.')}</p>`;
        }
      };

      yearsHost.addEventListener('click', async (e) => {
        const openBtn = e.target.closest('[data-year-open]');
        if (openBtn) {
          const yId = openBtn.dataset.yearOpen;
          openBtn.disabled = true;
          const res = await sync.switchYear(yId);
          refreshStatus();
          if (res?.ok) {
            toast('Année chargée depuis le cloud.');
            await renderYears();
          } else {
            openBtn.disabled = false;
            showError(res?.error || 'Impossible de charger cette année.');
          }
          return;
        }
        const delBtn = e.target.closest('[data-year-del]');
        if (delBtn) {
          const yId = delBtn.dataset.yearDel;
          const ok = await confirmDialog('Supprimer définitivement cette année scolaire du cloud ? (La copie actuelle reste intacte.)', {
            title: 'Supprimer une année cloud',
            ok: 'Supprimer',
            danger: true,
          });
          if (!ok) return;
          try {
            await client.deleteNotebook(yId);
            toast('Année supprimée du cloud.');
            await renderYears();
          } catch (err) {
            showError(err?.message || 'Suppression impossible.');
          }
        }
      });

      syncBtn.addEventListener('click', async () => {
        showError('');
        syncBtn.disabled = true;
        const st = sync.getState();
        if (st.state === 'conflict' && st.conflict) {
          closeAfterAction = async () => { await openSyncChoiceDialog(cloudCtx, st.conflict); };
          dlg.close();
          return;
        }
        const res = st.state === 'idle' || st.state === 'expired' || st.state === 'error'
          ? await sync.reconcile()
          : await sync.flush();
        refreshStatus();
        if (res?.error) showError(res.error);
        else if (!res?.conflict) await renderYears();
      });

      conflictBtn.addEventListener('click', () => {
        const c = sync.getState().conflict;
        if (!c) return;
        closeAfterAction = async () => { await openSyncChoiceDialog(cloudCtx, c); };
        dlg.close();
      });

      dlg.querySelector('[data-acc-pw]')?.addEventListener('click', async () => {
        await openChangePasswordDialog(client);
      });

      dlg.querySelector('[data-acc-export]')?.addEventListener('click', async () => {
        await exportJson({ saveAs: true });
      });

      dlg.querySelector('[data-acc-logout]')?.addEventListener('click', async () => {
        const res = await confirmSignOutWithCacheOption();
        if (!res.confirmed) return;
        closeAfterAction = async () => { await onSignedOut({ clearLocal: res.clearLocal }); };
        dlg.close();
      });

      dlg.querySelector('[data-acc-delete]')?.addEventListener('click', async () => {
        const confirmed = await confirmDeleteAccountDialog(cloudCtx);
        if (!confirmed) return;
        try {
          await client.deleteAccount();
          sync.clearMeta();
          closeAfterAction = async () => { await onAccountDeleted(); };
          dlg.close();
        } catch (err) {
          showError(err?.message || 'Suppression du compte impossible.');
        }
      });

      refreshStatus();
      renderYears();
    },
  });

  if (closeAfterAction) await closeAfterAction();
  refreshUi();
}
