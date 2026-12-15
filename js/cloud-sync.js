// Orchestration de la synchronisation cloud offline-first avec détection atomique des conflits.

export const CLOUD_META_KEY = 'maplanif.cloudMeta.v1';

/**
 * Décide de l'action de réconciliation au démarrage / à la connexion.
 * Ne jette jamais de données locales ni distantes sans demander à l'utilisateur.
 */
export function classifySyncState({ localHasData, meta, remoteMeta, userId, yearId }) {
  const hasRemote = Boolean(remoteMeta && (remoteMeta.revision || 0) >= 1);
  const sameContext = Boolean(
    meta
    && meta.userId === userId
    && meta.yearId === yearId
    && (meta.revision || 0) > 0,
  );

  if (!hasRemote) {
    return localHasData ? 'push_initial' : 'idle_empty';
  }
  if (!localHasData) {
    return 'pull_remote';
  }
  if (sameContext) {
    if (!meta.dirty) {
      return remoteMeta.revision > meta.revision ? 'pull_remote' : 'in_sync';
    }
    return remoteMeta.revision === meta.revision ? 'push_local' : 'need_choice';
  }
  return 'need_choice';
}

function readMeta(storage) {
  try {
    const raw = storage?.getItem?.(CLOUD_META_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function writeMeta(storage, meta) {
  try {
    if (!meta) storage?.removeItem?.(CLOUD_META_KEY);
    else storage?.setItem?.(CLOUD_META_KEY, JSON.stringify(meta));
  } catch {
    /* ignore */
  }
}

function byteLength(str) {
  if (typeof TextEncoder !== 'undefined') return new TextEncoder().encode(str).length;
  return str.length * 2;
}

export function createCloudSync({
  client,
  store,
  cat,
  storage = typeof localStorage !== 'undefined' ? localStorage : null,
  hasUserData,
  normalizeDoc,
  debounceMs = 3500,
  checkCooldownMs = 30000,
  now = () => Date.now(),
  onStatusChange = () => {},
  onRemoteApply = () => {},
  onConflict = () => {},
  onNotice = () => {},
}) {
  let meta = readMeta(storage);
  let debounceTimer = null;
  let applyingRemote = false;
  let inFlightFlush = null;
  let lastCheckAt = 0;
  let status = {
    state: client.isAuthenticated() ? 'idle' : 'signed_out',
    lastSyncedAt: meta?.lastSyncedAt || null,
    message: '',
    conflict: null,
  };

  const setStatus = (patch) => {
    status = { ...status, ...patch };
    onStatusChange(status);
  };

  const persistMeta = (next) => {
    meta = next;
    writeMeta(storage, next);
  };

  const clearTimer = () => {
    if (debounceTimer) {
      clearTimeout(debounceTimer);
      debounceTimer = null;
    }
  };

  function safeNormalize(rawDoc) {
    const res = normalizeDoc(rawDoc, cat);
    if (!res?.doc || (res.errors && res.errors.length)) return null;
    return res.doc;
  }

  function buildConflict(yearId, localDoc, remoteRow, reason) {
    const remoteDoc = safeNormalize(remoteRow?.doc);
    return {
      yearId,
      localDoc,
      remoteRow,
      remoteDoc: remoteDoc || remoteRow?.doc || null,
      reason,
    };
  }

  async function applyRemoteRow(remoteRow) {
    const normalized = safeNormalize(remoteRow?.doc);
    if (!normalized) {
      setStatus({ state: 'error', message: 'Le carnet reçu depuis le cloud est incompatible avec cette version.' });
      return false;
    }
    const user = client.getUser();
    applyingRemote = true;
    try {
      onRemoteApply(normalized, remoteRow);
    } finally {
      applyingRemote = false;
    }
    persistMeta({
      userId: user?.id || meta?.userId || '',
      yearId: remoteRow.year_id || normalized.year.id,
      revision: remoteRow.revision,
      lastSyncedAt: remoteRow.updated_at || new Date(now()).toISOString(),
      dirty: false,
    });
    setStatus({
      state: 'synced',
      lastSyncedAt: meta.lastSyncedAt,
      message: '',
      conflict: null,
    });
    return true;
  }

  function scheduleFlush() {
    clearTimer();
    if (!client.isAuthenticated() || store.isDemo() || status.state === 'conflict') return;
    debounceTimer = setTimeout(() => {
      debounceTimer = null;
      flush();
    }, debounceMs);
  }

  function onLocalChange() {
    if (applyingRemote || store.isDemo() || !client.isAuthenticated()) return;
    const doc = store.get();
    const user = client.getUser();
    if (!user?.id) return;

    const sameYear = meta && meta.userId === user.id && meta.yearId === doc.year.id;
    persistMeta({
      userId: user.id,
      yearId: doc.year.id,
      revision: sameYear ? (meta.revision || 0) : 0,
      lastSyncedAt: meta?.lastSyncedAt || null,
      dirty: true,
    });

    if (status.state !== 'conflict') {
      setStatus({ state: 'pending', message: '' });
      scheduleFlush();
    }
  }

  async function flush({ force = false, keepalive = false } = {}) {
    clearTimer();
    if (!client.isAuthenticated() || store.isDemo()) return { ok: false, skipped: true };
    if (status.state === 'conflict' && !force) return { ok: false, conflict: true };
    if (inFlightFlush) {
      await inFlightFlush;
      if (!force) return { ok: true, coalesced: true };
    }

    const doc = store.get();
    const user = client.getUser();
    if (!user?.id) return { ok: false, skipped: true };

    const expectedRevision = meta && meta.userId === user.id && meta.yearId === doc.year.id
      ? (meta.revision || 0)
      : 0;

    if (keepalive) {
      const approxBody = JSON.stringify({
        p_year_id: doc.year.id,
        p_year_label: doc.year.libelle || '',
        p_doc: doc,
        p_expected_revision: expectedRevision,
        p_force: Boolean(force),
      });
      if (byteLength(approxBody) >= 60000) {
        // Trop volumineux pour keepalive (limite navigateur 64 Ko) : reste dirty en localStorage pour la prochaine ouverture.
        return { ok: false, deferred: true };
      }
    }

    if (!keepalive) setStatus({ state: 'syncing', message: '' });

    const run = (async () => {
      try {
        const res = await client.saveNotebook({
          yearId: doc.year.id,
          yearLabel: doc.year.libelle || '',
          doc,
          expectedRevision,
          force,
          keepalive,
        });

        if (res?.conflict) {
          const conflict = buildConflict(doc.year.id, doc, {
            year_id: doc.year.id,
            year_label: res.doc?.year?.libelle || doc.year.libelle || '',
            revision: res.revision,
            updated_at: res.updated_at,
            doc: res.doc,
          }, 'revision');
          setStatus({ state: 'conflict', message: 'Modification concurrente détectée.', conflict });
          onConflict(conflict);
          return { ok: false, conflict: true };
        }

        const ts = res?.updated_at || new Date(now()).toISOString();
        persistMeta({
          userId: user.id,
          yearId: doc.year.id,
          revision: res?.revision ?? expectedRevision + 1,
          lastSyncedAt: ts,
          dirty: false,
        });
        setStatus({ state: 'synced', lastSyncedAt: ts, message: '', conflict: null });
        return { ok: true, revision: meta.revision };
      } catch (err) {
        if (err?.authExpired) {
          setStatus({ state: 'expired', message: err.message });
          return { ok: false, error: err.message };
        }
        const msg = err?.message || 'Synchronisation impossible.';
        const isOffline = msg.toLowerCase().includes('connexion au serveur impossible');
        setStatus({ state: isOffline ? 'offline' : 'error', message: msg });
        return { ok: false, error: msg };
      } finally {
        inFlightFlush = null;
      }
    })();

    inFlightFlush = run;
    return run;
  }

  async function reconcile() {
    clearTimer();
    if (!client.isAuthenticated()) {
      setStatus({ state: 'signed_out', message: '', conflict: null });
      return { action: 'signed_out' };
    }
    if (store.isDemo()) {
      setStatus({ state: 'paused', message: 'Mode démo : synchro suspendue.' });
      return { action: 'demo' };
    }

    const user = client.getUser();
    const doc = store.get();
    const localHasData = hasUserData(doc);
    setStatus({ state: 'syncing', message: '', conflict: null });

    try {
      const rows = await client.listNotebooks();
      let targetMeta = rows.find((r) => r.year_id === doc.year.id) || null;
      if (!targetMeta && !localHasData && rows.length > 0) {
        targetMeta = rows[0];
      }

      const yearId = targetMeta?.year_id || doc.year.id;
      const action = classifySyncState({
        localHasData,
        meta,
        remoteMeta: targetMeta,
        userId: user.id,
        yearId,
      });

      if (action === 'idle_empty') {
        persistMeta({ userId: user.id, yearId: doc.year.id, revision: 0, lastSyncedAt: null, dirty: false });
        setStatus({ state: 'idle', lastSyncedAt: null, message: '', conflict: null });
        return { action };
      }

      if (action === 'in_sync') {
        persistMeta({
          userId: user.id,
          yearId: targetMeta.year_id,
          revision: targetMeta.revision,
          lastSyncedAt: targetMeta.updated_at,
          dirty: false,
        });
        setStatus({ state: 'synced', lastSyncedAt: targetMeta.updated_at, message: '', conflict: null });
        return { action };
      }

      if (action === 'pull_remote') {
        const remoteRow = await client.fetchNotebook(targetMeta.year_id);
        if (remoteRow?.doc) {
          await applyRemoteRow(remoteRow);
        } else {
          setStatus({ state: 'idle', message: '' });
        }
        return { action };
      }

      if (action === 'push_initial' || action === 'push_local') {
        if (action === 'push_initial') {
          persistMeta({ userId: user.id, yearId: doc.year.id, revision: 0, lastSyncedAt: null, dirty: true });
        }
        await flush({ force: false });
        return { action };
      }

      // action === 'need_choice'
      const remoteRow = await client.fetchNotebook(targetMeta.year_id);
      const conflict = buildConflict(targetMeta.year_id, doc, remoteRow, 'both');
      setStatus({ state: 'conflict', message: 'Choisissez la version à conserver.', conflict });
      onConflict(conflict);
      return { action, conflict };
    } catch (err) {
      if (err?.authExpired) {
        setStatus({ state: 'expired', message: err.message });
      } else {
        const msg = err?.message || 'Synchronisation impossible.';
        const isOffline = msg.toLowerCase().includes('connexion au serveur impossible');
        setStatus({ state: isOffline ? 'offline' : 'error', message: msg });
      }
      return { action: 'error', error: err?.message };
    }
  }

  async function resolveConflict(choice) {
    const conflict = status.conflict;
    if (!conflict) return { ok: false };
    const preserved = choice === 'remote'
      ? conflict.localDoc
      : conflict.remoteRow?.doc || conflict.remoteDoc;
    const preservedLabel = choice === 'remote'
      ? 'copie locale avant synchronisation'
      : 'copie cloud avant synchronisation';
    const archive = await archiveConflictCopy(preserved, preservedLabel, conflict.yearId);
    if (!archive.ok) {
      setStatus({
        state: 'conflict',
        message: archive.error,
        conflict,
      });
      return archive;
    }
    if (choice === 'remote') {
      const ok = await applyRemoteRow(conflict.remoteRow);
      return { ok };
    }
    if (choice === 'local') {
      setStatus({ state: 'syncing', conflict: null, message: '' });
      return flush({ force: true });
    }
    return { ok: false };
  }

  async function checkRemoteUpdates({ force = false } = {}) {
    if (!client.isAuthenticated() || store.isDemo() || meta?.dirty || status.state === 'conflict' || inFlightFlush) {
      return { checked: false };
    }
    const t = now();
    if (!force && t - lastCheckAt < checkCooldownMs) return { checked: false };
    lastCheckAt = t;

    const doc = store.get();
    const user = client.getUser();
    try {
      const remoteMeta = await client.fetchNotebookMeta(doc.year.id);
      if (!remoteMeta) return { checked: true, updated: false };
      const localRev = meta && meta.userId === user.id && meta.yearId === doc.year.id ? (meta.revision || 0) : 0;
      if (remoteMeta.revision > localRev && !meta?.dirty) {
        const remoteRow = await client.fetchNotebook(doc.year.id);
        if (remoteRow?.doc) {
          const applied = await applyRemoteRow(remoteRow);
          if (applied) onNotice('Planification mise à jour depuis le cloud.');
          return { checked: true, updated: applied };
        }
      }
      return { checked: true, updated: false };
    } catch {
      return { checked: false };
    }
  }

  async function archiveConflictCopy(sourceDoc, sourceLabel, yearId) {
    if (!sourceDoc?.year) return { ok: false, error: 'La copie à préserver est introuvable.' };
    const snapshot = JSON.parse(JSON.stringify(sourceDoc));
    const stem = String(snapshot.year.id || yearId || 'carnet').slice(0, 36);
    const archiveId = `${stem}-archive-${Number(now()).toString(36)}`;
    snapshot.year.id = archiveId;
    const archiveLabel = `${snapshot.year.libelle || yearId || 'Carnet'} — ${sourceLabel}`;
    try {
      const result = await client.saveNotebook({
        yearId: archiveId,
        yearLabel: archiveLabel,
        doc: snapshot,
        expectedRevision: 0,
      });
      if (!result || result.ok === false || result.conflict) {
        return {
          ok: false,
          error: 'La version à préserver n’a pas pu être archivée dans le cloud. Aucune donnée n’a été remplacée.',
        };
      }
      onNotice(`Copie de sécurité conservée : « ${archiveLabel} ».`);
      return { ok: true, yearId: archiveId };
    } catch (err) {
      return {
        ok: false,
        error: `${err?.message || 'Archivage impossible.'} Aucune donnée n’a été remplacée.`,
      };
    }
  }

  async function switchYear(yearId) {
    if (!client.isAuthenticated() || store.isDemo()) return { ok: false };
    if (meta?.dirty) {
      const saved = await flush();
      if (!saved.ok) return saved;
    }
    setStatus({ state: 'syncing', message: '' });
    try {
      const remoteRow = await client.fetchNotebook(yearId);
      if (!remoteRow?.doc) {
        setStatus({ state: 'error', message: 'Année introuvable dans le cloud.' });
        return { ok: false, error: 'Année introuvable dans le cloud.' };
      }
      const ok = await applyRemoteRow(remoteRow);
      return { ok };
    } catch (err) {
      setStatus({ state: 'error', message: err?.message || 'Chargement impossible.' });
      return { ok: false, error: err?.message };
    }
  }

  function clearMeta() {
    clearTimer();
    persistMeta(null);
    setStatus({
      state: client.isAuthenticated() ? 'idle' : 'signed_out',
      lastSyncedAt: null,
      message: '',
      conflict: null,
    });
  }

  function syncMetaFromStorage() {
    meta = readMeta(storage);
    setStatus({
      state: client.isAuthenticated() ? (meta?.dirty ? 'pending' : 'synced') : 'signed_out',
      lastSyncedAt: meta?.lastSyncedAt || null,
      conflict: null,
    });
  }

  return {
    getState: () => status,
    getMeta: () => meta,
    isApplyingRemote: () => applyingRemote,
    onLocalChange,
    reconcile,
    flush,
    resolveConflict,
    checkRemoteUpdates,
    switchYear,
    clearMeta,
    syncMetaFromStorage,
  };
}
