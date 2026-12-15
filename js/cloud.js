// Client Supabase léger (zéro dépendance externe) : Auth (Google PKCE + courriel/mot de passe)
// et appels PostgREST / RPC pour la sauvegarde des carnets.

export const AUTH_STORAGE_KEY = 'maplanif.auth.v1';
export const PKCE_STORAGE_KEY = 'maplanif.pkce.v1';

const REFRESH_MARGIN_SEC = 60;

/**
 * Détecte de manière douce les adresses scolaires (CSS, .ggl, .gouv.qc.ca, etc.)
 * afin d'avertir sans bloquer l'utilisateur.
 */
export function isSchoolEmail(email) {
  const s = String(email || '').trim().toLowerCase();
  const at = s.lastIndexOf('@');
  if (at <= 0) return false;
  const domain = s.slice(at + 1);
  if (!domain) return false;
  if (/\.ggl($|\.)/i.test(domain) || /(^|\.)ggl\./i.test(domain)) return true;
  if (/\.gouv\.qc\.ca$/i.test(domain)) return true;
  if (/^(css|cs)[a-z0-9-]*\.qc\.ca$/i.test(domain)) return true;
  if (/\.edu(\.[a-z]{2,})?$/i.test(domain) || /^edu\./i.test(domain)) return true;
  if (/(ecole|scolaire|commission)/i.test(domain)) return true;
  return false;
}

export function translateAuthError(err) {
  const raw = typeof err === 'string'
    ? err
    : err?.error_description || err?.msg || err?.message || err?.error || '';
  const msg = String(raw || '').trim();
  const low = msg.toLowerCase();
  if (!msg) return 'Une erreur est survenue. Veuillez réessayer.';
  if (low.includes('invalid login credentials')) return 'Courriel ou mot de passe incorrect.';
  if (low.includes('email not confirmed')) return 'Confirmez d’abord votre courriel via le lien reçu dans votre boîte de réception.';
  if (low.includes('already registered') || low.includes('already been registered')) {
    return 'Un compte existe déjà avec ce courriel.';
  }
  if (low.includes('password should be at least') || low.includes('weak_password')) {
    return 'Le mot de passe doit contenir au moins 8 caractères.';
  }
  if (low.includes('valid password')) return 'Veuillez entrer un mot de passe valide.';
  if (low.includes('unable to validate email') || low.includes('invalid email') || low.includes('validation_failed')) {
    return 'Adresse courriel invalide.';
  }
  if (low.includes('rate limit') || low.includes('over_email_send_rate_limit') || low.includes('too many requests')) {
    return 'Trop de tentatives ou de courriels envoyés. Réessayez dans quelques minutes.';
  }
  if (low.includes('new password should be different')) {
    return 'Le nouveau mot de passe doit être différent de l’ancien.';
  }
  if (low.includes('refresh token') || low.includes('session missing') || low.includes('jwt expired') || low.includes('invalid_grant')) {
    return 'Session expirée. Veuillez vous reconnecter.';
  }
  if (low.includes('failed to fetch') || low.includes('networkerror') || low.includes('load failed') || low.includes('network request failed')) {
    return 'Connexion au serveur impossible. Vos modifications restent enregistrées localement.';
  }
  if (low.includes('access_denied') || low.includes('user_cancelled')) {
    return 'Connexion Google annulée.';
  }
  return msg;
}

function toBase64Url(bytes) {
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export async function generatePkcePair(cryptoObj = globalThis.crypto) {
  if (!cryptoObj?.getRandomValues || !cryptoObj?.subtle) {
    throw new Error('Web Crypto API indisponible dans ce navigateur.');
  }
  const random = new Uint8Array(32);
  cryptoObj.getRandomValues(random);
  const verifier = toBase64Url(random);
  const encoded = new TextEncoder().encode(verifier);
  const digest = await cryptoObj.subtle.digest('SHA-256', encoded);
  const challenge = toBase64Url(new Uint8Array(digest));
  return { verifier, challenge, method: 's256' };
}

/**
 * Génère un couple nonce brut / condensé SHA-256 hexadécimal (64 car.)
 * pour Google Identity Services + Supabase grant_type=id_token.
 */
export async function generateNoncePair(cryptoObj = globalThis.crypto) {
  if (!cryptoObj?.getRandomValues || !cryptoObj?.subtle) {
    throw new Error('Web Crypto API indisponible dans ce navigateur.');
  }
  const random = new Uint8Array(32);
  cryptoObj.getRandomValues(random);
  const rawNonce = toBase64Url(random);
  const encoded = new TextEncoder().encode(rawNonce);
  const digest = await cryptoObj.subtle.digest('SHA-256', encoded);
  const hashedNonce = Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
  return { rawNonce, hashedNonce };
}

function readJson(storage, key) {
  try {
    const raw = storage?.getItem?.(key);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function writeJson(storage, key, value) {
  try {
    if (value == null) storage?.removeItem?.(key);
    else storage?.setItem?.(key, JSON.stringify(value));
  } catch {
    /* stockage indisponible */
  }
}

function normalizeSession(raw, nowSec) {
  if (!raw || !raw.access_token) return null;
  const expiresAt = typeof raw.expires_at === 'number'
    ? raw.expires_at
    : typeof raw.expires_in === 'number'
      ? nowSec + raw.expires_in
      : nowSec + 3600;
  return {
    access_token: String(raw.access_token),
    refresh_token: raw.refresh_token ? String(raw.refresh_token) : '',
    token_type: raw.token_type || 'bearer',
    expires_at: expiresAt,
    user: raw.user || null,
  };
}

function parseParams(str) {
  const clean = String(str || '').replace(/^[?#]/, '');
  return new URLSearchParams(clean);
}

function cleanUrl(location) {
  if (!location) return '';
  return `${location.origin || ''}${location.pathname || '/'}`;
}

export function createCloudClient(config, deps = {}) {
  const baseUrl = String(config?.url || '').trim().replace(/\/+$/, '');
  const anonKey = String(config?.anonKey || '').trim();
  const googleClientId = String(config?.googleClientId || '').trim();
  const oauthRedirectUrl = String(config?.oauthRedirectUrl || '').trim();
  const configured = Boolean(baseUrl && anonKey);

  const fetchFn = deps.fetchFn || globalThis.fetch?.bind(globalThis);
  const storage = deps.storage ?? (typeof localStorage !== 'undefined' ? localStorage : null);
  const location = deps.location ?? (typeof window !== 'undefined' ? window.location : null);
  const history = deps.history ?? (typeof window !== 'undefined' ? window.history : null);
  const cryptoObj = deps.crypto ?? globalThis.crypto;
  const now = deps.now || (() => Date.now());

  let session = null;
  let refreshPromise = null;
  const listeners = new Set();

  const notify = () => {
    for (const fn of listeners) {
      try { fn(session); } catch { /* ignore */ }
    }
  };

  const setSession = (next, { persist = true } = {}) => {
    session = next;
    if (persist) writeJson(storage, AUTH_STORAGE_KEY, next);
    notify();
  };

  const isExpiredOrSoon = (s, margin = REFRESH_MARGIN_SEC) => {
    if (!s) return true;
    const nowSec = Math.floor(now() / 1000);
    return !s.expires_at || s.expires_at - nowSec <= margin;
  };

  async function requestJson(path, { method = 'GET', body, token, headers = {}, keepalive = false } = {}) {
    if (!configured) throw new Error('Synchronisation cloud non configurée.');
    if (!fetchFn) throw new Error('fetch indisponible.');
    const hdrs = {
      apikey: anonKey,
      ...headers,
    };
    if (token) hdrs.Authorization = `Bearer ${token}`;
    if (body !== undefined && !hdrs['Content-Type']) hdrs['Content-Type'] = 'application/json';
    const res = await fetchFn(`${baseUrl}${path}`, {
      method,
      headers: hdrs,
      body: body !== undefined ? (typeof body === 'string' ? body : JSON.stringify(body)) : undefined,
      keepalive,
    });
    const text = await res.text();
    let data = null;
    if (text) {
      try { data = JSON.parse(text); } catch { data = text; }
    }
    if (!res.ok) {
      const err = new Error(translateAuthError(data || { message: `Erreur HTTP ${res.status}` }));
      err.status = res.status;
      err.raw = data;
      throw err;
    }
    return data;
  }

  async function fetchUserWithToken(accessToken) {
    return requestJson('/auth/v1/user', { method: 'GET', token: accessToken });
  }

  async function refreshSession() {
    if (refreshPromise) return refreshPromise;
    if (!session?.refresh_token) {
      setSession(null);
      return null;
    }
    const tokenToUse = session.refresh_token;
    refreshPromise = (async () => {
      try {
        const data = await requestJson('/auth/v1/token?grant_type=refresh_token', {
          method: 'POST',
          body: { refresh_token: tokenToUse },
        });
        const next = normalizeSession(data, Math.floor(now() / 1000));
        if (!next) {
          setSession(null);
          return null;
        }
        setSession(next);
        return next;
      } catch (err) {
        if (err?.status === 400 || err?.status === 401 || err?.status === 403) {
          setSession(null);
          const expiredErr = new Error('Session expirée. Veuillez vous reconnecter.');
          expiredErr.status = err.status;
          expiredErr.authExpired = true;
          throw expiredErr;
        }
        throw err;
      } finally {
        refreshPromise = null;
      }
    })();
    return refreshPromise;
  }

  async function ensureFreshSession() {
    if (!session) return null;
    if (!isExpiredOrSoon(session)) return session;
    return refreshSession();
  }

  async function authedRequest(path, opts = {}) {
    const active = await ensureFreshSession();
    if (!active?.access_token) {
      const err = new Error('Non connecté.');
      err.authExpired = true;
      throw err;
    }
    try {
      return await requestJson(path, { ...opts, token: active.access_token });
    } catch (err) {
      if (err?.status === 401 && session?.refresh_token) {
        const refreshed = await refreshSession();
        if (refreshed?.access_token) {
          return requestJson(path, { ...opts, token: refreshed.access_token });
        }
      }
      throw err;
    }
  }

  function scrubUrl() {
    if (history?.replaceState && location) {
      try { history.replaceState(null, '', cleanUrl(location)); } catch { /* ignore */ }
    }
  }

  async function init() {
    const stored = normalizeSession(readJson(storage, AUTH_STORAGE_KEY), Math.floor(now() / 1000));
    session = stored;

    if (!configured) {
      return { event: 'unconfigured', session: null };
    }

    const searchParams = parseParams(location?.search);
    const hashParams = parseParams(location?.hash);

    const errMsg = searchParams.get('error_description')
      || searchParams.get('error')
      || hashParams.get('error_description')
      || hashParams.get('error');
    if (errMsg) {
      scrubUrl();
      notify();
      return { event: 'error', error: translateAuthError(errMsg), session };
    }

    const authCode = searchParams.get('code');
    if (authCode) {
      const pkce = readJson(storage, PKCE_STORAGE_KEY);
      writeJson(storage, PKCE_STORAGE_KEY, null);
      scrubUrl();
      if (!pkce?.verifier) {
        notify();
        return { event: 'error', error: 'Code de connexion expiré ou incomplet. Réessayez de vous connecter.', session };
      }
      try {
        const data = await requestJson('/auth/v1/token?grant_type=pkce', {
          method: 'POST',
          body: { auth_code: authCode, code_verifier: pkce.verifier },
        });
        const next = normalizeSession(data, Math.floor(now() / 1000));
        setSession(next);
        return { event: 'signed_in', session: next };
      } catch (err) {
        notify();
        return { event: 'error', error: translateAuthError(err), session };
      }
    }

    const hashAccess = hashParams.get('access_token');
    if (hashAccess) {
      const flowType = hashParams.get('type') || '';
      const rawToken = {
        access_token: hashAccess,
        refresh_token: hashParams.get('refresh_token') || '',
        expires_in: Number(hashParams.get('expires_in')) || 3600,
        token_type: hashParams.get('token_type') || 'bearer',
      };
      scrubUrl();
      try {
        const user = await fetchUserWithToken(rawToken.access_token);
        const next = normalizeSession({ ...rawToken, user }, Math.floor(now() / 1000));
        setSession(next);
        return { event: flowType === 'recovery' ? 'recovery' : 'signed_in', type: flowType, session: next };
      } catch (err) {
        notify();
        return { event: 'error', error: translateAuthError(err), session };
      }
    }

    if (session && isExpiredOrSoon(session)) {
      try {
        await refreshSession();
      } catch (err) {
        if (err?.authExpired) {
          return { event: 'expired', error: err.message, session: null };
        }
        // Hors-ligne : on conserve la session en mémoire pour rester connecté localement.
      }
    }

    notify();
    return { event: session ? 'restored' : 'none', session };
  }

  function syncSessionFromStorage() {
    const stored = normalizeSession(readJson(storage, AUTH_STORAGE_KEY), Math.floor(now() / 1000));
    const prevId = session?.user?.id || '';
    const nextId = stored?.user?.id || '';
    const prevTok = session?.access_token || '';
    const nextTok = stored?.access_token || '';
    session = stored;
    if (prevId !== nextId || prevTok !== nextTok) notify();
    return session;
  }

  async function signUp(email, password, { redirectTo } = {}) {
    const target = redirectTo || oauthRedirectUrl || cleanUrl(location);
    const qs = target ? `?redirect_to=${encodeURIComponent(target)}` : '';
    const data = await requestJson(`/auth/v1/signup${qs}`, {
      method: 'POST',
      body: { email: String(email || '').trim(), password },
    });
    if (data?.access_token) {
      const next = normalizeSession(data, Math.floor(now() / 1000));
      setSession(next);
      return { ok: true, needsConfirmation: false, session: next };
    }
    const identities = data?.user?.identities ?? data?.identities;
    if (Array.isArray(identities) && identities.length === 0) {
      return {
        ok: false,
        error: 'Un compte existe déjà avec ce courriel. Connectez-vous ou utilisez « Mot de passe oublié ? ».',
      };
    }
    return { ok: true, needsConfirmation: true, email: String(email || '').trim() };
  }

  async function signInWithPassword(email, password) {
    const data = await requestJson('/auth/v1/token?grant_type=password', {
      method: 'POST',
      body: { email: String(email || '').trim(), password },
    });
    const next = normalizeSession(data, Math.floor(now() / 1000));
    setSession(next);
    return { ok: true, session: next };
  }

  async function signInWithGoogleIdToken(idToken, rawNonce) {
    const body = {
      provider: 'google',
      id_token: String(idToken || '').trim(),
    };
    if (rawNonce) body.nonce = String(rawNonce);
    const data = await requestJson('/auth/v1/token?grant_type=id_token', {
      method: 'POST',
      body,
    });
    const next = normalizeSession(data, Math.floor(now() / 1000));
    setSession(next);
    return { ok: true, session: next };
  }

  async function startGoogleOAuth({ redirectTo, navigate = true } = {}) {
    if (!configured) throw new Error('Synchronisation cloud non configurée.');
    const target = redirectTo || oauthRedirectUrl || cleanUrl(location);
    const { verifier, challenge, method } = await generatePkcePair(cryptoObj);
    writeJson(storage, PKCE_STORAGE_KEY, { verifier, redirectTo: target, createdAt: now() });
    const params = new URLSearchParams({
      provider: 'google',
      redirect_to: target,
      code_challenge: challenge,
      code_challenge_method: method,
      prompt: 'select_account',
    });
    const url = `${baseUrl}/auth/v1/authorize?${params.toString()}`;
    if (navigate && location) {
      if (typeof location.assign === 'function') location.assign(url);
      else location.href = url;
    }
    return { url };
  }

  async function resetPassword(email, { redirectTo } = {}) {
    const target = redirectTo || oauthRedirectUrl || cleanUrl(location);
    const qs = target ? `?redirect_to=${encodeURIComponent(target)}` : '';
    await requestJson(`/auth/v1/recover${qs}`, {
      method: 'POST',
      body: { email: String(email || '').trim() },
    });
    return { ok: true };
  }

  async function updatePassword(newPassword) {
    const user = await authedRequest('/auth/v1/user', {
      method: 'PUT',
      body: { password: newPassword },
    });
    if (session && user) {
      setSession({ ...session, user });
    }
    return { ok: true, user };
  }

  async function signOut() {
    const tok = session?.access_token;
    if (tok && configured) {
      try {
        await requestJson('/auth/v1/logout', { method: 'POST', token: tok });
      } catch {
        /* best effort si hors-ligne */
      }
    }
    writeJson(storage, PKCE_STORAGE_KEY, null);
    setSession(null);
  }

  async function listNotebooks() {
    const rows = await authedRequest('/rest/v1/notebooks?select=year_id,year_label,revision,updated_at&order=updated_at.desc');
    return Array.isArray(rows) ? rows : [];
  }

  async function fetchNotebookMeta(yearId) {
    const rows = await authedRequest(
      `/rest/v1/notebooks?select=year_id,year_label,revision,updated_at&year_id=eq.${encodeURIComponent(yearId)}&limit=1`,
    );
    return Array.isArray(rows) && rows[0] ? rows[0] : null;
  }

  async function fetchNotebook(yearId) {
    const rows = await authedRequest(
      `/rest/v1/notebooks?select=year_id,year_label,doc,revision,updated_at&year_id=eq.${encodeURIComponent(yearId)}&limit=1`,
    );
    return Array.isArray(rows) && rows[0] ? rows[0] : null;
  }

  async function saveNotebook({ yearId, yearLabel, doc, expectedRevision = 0, force = false, keepalive = false }) {
    const payload = {
      p_year_id: yearId,
      p_year_label: yearLabel || '',
      p_doc: doc,
      p_expected_revision: Number(expectedRevision) || 0,
      p_force: Boolean(force),
    };
    return authedRequest('/rest/v1/rpc/save_notebook', {
      method: 'POST',
      body: payload,
      keepalive,
    });
  }

  async function deleteNotebook(yearId) {
    await authedRequest(`/rest/v1/notebooks?year_id=eq.${encodeURIComponent(yearId)}`, {
      method: 'DELETE',
      headers: { Prefer: 'return=minimal' },
    });
    return { ok: true };
  }

  async function deleteAccount() {
    await authedRequest('/rest/v1/rpc/delete_my_account', {
      method: 'POST',
      body: {},
    });
    writeJson(storage, PKCE_STORAGE_KEY, null);
    setSession(null);
    return { ok: true };
  }

  return {
    isConfigured: () => configured,
    getGoogleClientId: () => googleClientId,
    getSession: () => session,
    getUser: () => session?.user || null,
    isAuthenticated: () => Boolean(session?.access_token && session?.user?.id),
    getProvider: () => session?.user?.app_metadata?.provider || 'email',
    onAuthChange(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    init,
    syncSessionFromStorage,
    ensureFreshSession,
    signUp,
    signInWithPassword,
    signInWithGoogleIdToken,
    startGoogleOAuth,
    resetPassword,
    updatePassword,
    signOut,
    listNotebooks,
    fetchNotebookMeta,
    fetchNotebook,
    saveNotebook,
    deleteNotebook,
    deleteAccount,
  };
}
