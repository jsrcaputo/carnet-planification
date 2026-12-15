import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CLOUD_CONFIG, isCloudConfigured } from '../js/cloud-config.js';
import {
  AUTH_STORAGE_KEY, PKCE_STORAGE_KEY, isSchoolEmail, translateAuthError, generatePkcePair, generateNoncePair, createCloudClient,
} from '../js/cloud.js';
import { CLOUD_META_KEY, classifySyncState, createCloudSync } from '../js/cloud-sync.js';
import { buildCatalog } from '../js/catalog.js';
import { defaultDoc, normalizeDoc, normalizeLesson } from '../js/storage.js';
import { createStore } from '../js/store.js';

const pda = JSON.parse(readFileSync(new URL('../pda.json', import.meta.url), 'utf8'));
const cat = buildCatalog(pda);

const memStorage = () => {
  const m = new Map();
  return {
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => m.set(k, String(v)),
    removeItem: (k) => m.delete(k),
    m,
  };
};

const jsonRes = (data, status = 200) => ({
  ok: status >= 200 && status < 300,
  status,
  async text() { return data == null ? '' : JSON.stringify(data); },
});

const CFG = {
  url: 'https://demo-proj.supabase.co',
  anonKey: 'anon-pub-key',
  oauthRedirectUrl: 'https://planif.carnetdenotes.ca',
};

test('cloud-config validates empty and filled configurations', () => {
  assert.equal(isCloudConfigured({ url: '', anonKey: '' }), false);
  assert.equal(isCloudConfigured(CFG), true);
  assert.equal(isCloudConfigured(CLOUD_CONFIG), true);
  assert.ok(CLOUD_CONFIG.googleClientId.endsWith('.apps.googleusercontent.com'));
  assert.equal(isCloudConfigured({ url: 'https://x.supabase.co', anonKey: '   ' }), false);
});

test('isSchoolEmail detects Quebec school & CSS domains without false positives', () => {
  for (const addr of [
    'marie.tremblay@moncss.ggl',
    'prof@ecole.ggl.ca',
    'jean@cssdm.gouv.qc.ca',
    'lucie@cspi.qc.ca',
    'marc@cssmv.qc.ca',
    'anne@edu.csdgs.qc.ca',
    'paul@ecole-primaire.ca',
  ]) {
    assert.equal(isSchoolEmail(addr), true, addr);
  }
  for (const addr of [
    '',
    'marie.tremblay@gmail.com',
    'prof@outlook.com',
    'jean@icloud.com',
    'lucie@videotron.ca',
    'marc@sympatico.ca',
  ]) {
    assert.equal(isSchoolEmail(addr), false, addr);
  }
});

test('translateAuthError maps common Supabase & network errors to French', () => {
  assert.match(translateAuthError('Invalid login credentials'), /incorrect/i);
  assert.match(translateAuthError('Email not confirmed'), /Confirmez/i);
  assert.match(translateAuthError('User already registered'), /existe déjà/i);
  assert.match(translateAuthError('Password should be at least 6 characters'), /8 caractères/i);
  assert.match(translateAuthError('Email rate limit exceeded'), /Trop de tentatives/i);
  assert.match(translateAuthError('Failed to fetch'), /Connexion au serveur impossible/i);
});

test('generatePkcePair produces valid S256 verifier and challenge', async () => {
  const { verifier, challenge, method } = await generatePkcePair(globalThis.crypto);
  assert.equal(method, 's256');
  assert.match(verifier, /^[A-Za-z0-9_-]{40,}$/);
  assert.match(challenge, /^[A-Za-z0-9_-]{43}$/);
  assert.notEqual(verifier, challenge);
});

test('generateNoncePair produces raw nonce and matching lowercase SHA-256 hex digest', async () => {
  const { rawNonce, hashedNonce } = await generateNoncePair(globalThis.crypto);
  assert.match(rawNonce, /^[A-Za-z0-9_-]{40,}$/);
  assert.match(hashedNonce, /^[a-f0-9]{64}$/);
  const digest = await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(rawNonce));
  const expectedHex = Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
  assert.equal(hashedNonce, expectedHex);
});

test('createCloudClient signs in directly via Google id_token + nonce', async () => {
  const storage = memStorage();
  let seenBody = null;
  let seenUrl = '';
  const client = createCloudClient({ ...CFG, googleClientId: '123-abc.apps.googleusercontent.com' }, {
    storage,
    now: () => 1_700_000_000_000,
    fetchFn: async (url, opts) => {
      seenUrl = url;
      seenBody = JSON.parse(opts.body);
      return jsonRes({
        access_token: 'tok-gis',
        refresh_token: 'ref-gis',
        expires_in: 3600,
        user: { id: 'u-gis', email: 'gis@gmail.com', app_metadata: { provider: 'google' } },
      });
    },
  });

  assert.equal(client.getGoogleClientId(), '123-abc.apps.googleusercontent.com');
  const res = await client.signInWithGoogleIdToken('eyJ.fake.jwt', 'raw-nonce-xyz');
  assert.equal(res.ok, true);
  assert.equal(seenUrl, 'https://demo-proj.supabase.co/auth/v1/token?grant_type=id_token');
  assert.deepEqual(seenBody, { provider: 'google', id_token: 'eyJ.fake.jwt', nonce: 'raw-nonce-xyz' });
  assert.equal(client.isAuthenticated(), true);
  assert.equal(client.getProvider(), 'google');
  assert.equal(client.getUser().email, 'gis@gmail.com');
});

test('createCloudClient handles signUp, signIn, Google PKCE OAuth and callback exchange', async () => {
  const storage = memStorage();
  const calls = [];
  let assignedUrl = '';
  let replacedUrl = '';
  const fakeLoc = {
    origin: 'https://planif.carnetdenotes.ca',
    pathname: '/',
    search: '',
    hash: '',
    assign(u) { assignedUrl = u; },
  };
  const fakeHist = { replaceState(_s, _t, u) { replacedUrl = u; } };

  const client = createCloudClient(CFG, {
    storage,
    location: fakeLoc,
    history: fakeHist,
    now: () => 1_700_000_000_000,
    fetchFn: async (url, opts) => {
      calls.push({ url, opts });
      if (url.includes('/auth/v1/signup')) {
        const payload = JSON.parse(opts.body);
        if (payload.email === 'dup@gmail.com') {
          return jsonRes({ user: { id: 'u2', email: 'dup@gmail.com', identities: [] } });
        }
        return jsonRes({ user: { id: 'u1', email: payload.email, identities: [{ id: 'id1' }] } });
      }
      if (url.endsWith('/auth/v1/token?grant_type=password')) {
        return jsonRes({
          access_token: 'tok-pw',
          refresh_token: 'ref-pw',
          expires_in: 3600,
          user: { id: 'u1', email: 'prof@gmail.com', app_metadata: { provider: 'email' } },
        });
      }
      if (url.endsWith('/auth/v1/token?grant_type=pkce')) {
        return jsonRes({
          access_token: 'tok-google',
          refresh_token: 'ref-google',
          expires_in: 3600,
          user: { id: 'u-g', email: 'prof.google@gmail.com', app_metadata: { provider: 'google' } },
        });
      }
      return jsonRes({}, 404);
    },
  });

  const s1 = await client.signUp('prof@gmail.com', 'motdepasse123');
  assert.equal(s1.ok, true);
  assert.equal(s1.needsConfirmation, true);

  const sDup = await client.signUp('dup@gmail.com', 'motdepasse123');
  assert.equal(sDup.ok, false);
  assert.match(sDup.error, /existe déjà/i);

  await client.signInWithPassword('prof@gmail.com', 'motdepasse123');
  assert.equal(client.isAuthenticated(), true);
  assert.equal(client.getUser().email, 'prof@gmail.com');
  assert.ok(storage.getItem(AUTH_STORAGE_KEY));

  const oauth = await client.startGoogleOAuth();
  assert.equal(oauth.url, assignedUrl);
  assert.match(assignedUrl, /provider=google/);
  assert.match(assignedUrl, /prompt=select_account/);
  assert.match(assignedUrl, /code_challenge_method=s256/);
  assert.equal(new URL(assignedUrl).searchParams.get('redirect_to'), CFG.oauthRedirectUrl);
  const pkceSaved = JSON.parse(storage.getItem(PKCE_STORAGE_KEY));
  assert.ok(pkceSaved.verifier);

  // Simulate returning from Google OAuth with ?code=abc
  fakeLoc.search = '?code=abc-123';
  const initRes = await client.init();
  assert.equal(initRes.event, 'signed_in');
  assert.equal(client.getUser().id, 'u-g');
  assert.equal(client.getProvider(), 'google');
  assert.equal(storage.getItem(PKCE_STORAGE_KEY), null);
  assert.equal(replacedUrl, 'https://planif.carnetdenotes.ca/');
});

test('createCloudClient handles recovery hash callback, deduplicated refresh, offline resilience and deleteAccount', async () => {
  const storage = memStorage();
  let refreshCount = 0;
  let nowMs = 1_700_000_000_000;
  const fakeLoc = {
    origin: 'https://planif.carnetdenotes.ca',
    pathname: '/',
    search: '',
    hash: '#access_token=rec-tok&refresh_token=rec-ref&expires_in=10&type=recovery',
  };
  let scrubbed = false;
  const fakeHist = { replaceState() { scrubbed = true; } };
  let failNetwork = false;

  const client = createCloudClient(CFG, {
    storage,
    location: fakeLoc,
    history: fakeHist,
    now: () => nowMs,
    fetchFn: async (url, opts) => {
      if (failNetwork) throw new TypeError('Failed to fetch');
      if (url.endsWith('/auth/v1/user') && opts.method === 'GET') {
        return jsonRes({ id: 'u1', email: 'prof@gmail.com', app_metadata: { provider: 'email' } });
      }
      if (url.endsWith('/auth/v1/token?grant_type=refresh_token')) {
        refreshCount += 1;
        return jsonRes({
          access_token: `tok-${refreshCount}`,
          refresh_token: `ref-${refreshCount}`,
          expires_in: 3600,
          user: { id: 'u1', email: 'prof@gmail.com', app_metadata: { provider: 'email' } },
        });
      }
      if (url.includes('/rest/v1/notebooks')) {
        assert.equal(opts.headers.Authorization, 'Bearer tok-1');
        return jsonRes([{ year_id: 'annee_2026', year_label: '2026-2027', revision: 2, updated_at: '2026-09-01T12:00:00Z' }]);
      }
      if (url.endsWith('/rest/v1/rpc/delete_my_account')) {
        return jsonRes('', 204);
      }
      if (url.endsWith('/auth/v1/logout')) {
        return jsonRes('', 204);
      }
      return jsonRes({});
    },
  });

  const res = await client.init();
  assert.equal(res.event, 'recovery');
  assert.equal(scrubbed, true);

  // Near expiry (< 60s): two parallel requests must share a single refresh call
  const [r1, r2] = await Promise.all([client.listNotebooks(), client.listNotebooks()]);
  assert.equal(refreshCount, 1);
  assert.equal(r1.length, 1);
  assert.equal(r2.length, 1);

  // Offline during signOut still clears local session
  failNetwork = true;
  await client.signOut();
  assert.equal(client.isAuthenticated(), false);
  assert.equal(storage.getItem(AUTH_STORAGE_KEY), null);

  // Sign back in and test deleteAccount
  failNetwork = false;
  fakeLoc.hash = '#access_token=t2&refresh_token=r2&expires_in=3600';
  await client.init();
  assert.equal(client.isAuthenticated(), true);
  await client.deleteAccount();
  assert.equal(client.isAuthenticated(), false);
  assert.equal(storage.getItem(AUTH_STORAGE_KEY), null);
});

test('classifySyncState covers every reconciliation scenario safely', () => {
  assert.equal(classifySyncState({ localHasData: false, meta: null, remoteMeta: null, userId: 'u1', yearId: 'y1' }), 'idle_empty');
  assert.equal(classifySyncState({ localHasData: true, meta: null, remoteMeta: null, userId: 'u1', yearId: 'y1' }), 'push_initial');
  assert.equal(classifySyncState({ localHasData: false, meta: null, remoteMeta: { revision: 3 }, userId: 'u1', yearId: 'y1' }), 'pull_remote');
  assert.equal(classifySyncState({ localHasData: true, meta: null, remoteMeta: { revision: 3 }, userId: 'u1', yearId: 'y1' }), 'need_choice');
  assert.equal(classifySyncState({
    localHasData: true,
    meta: { userId: 'u1', yearId: 'y1', revision: 3, dirty: false },
    remoteMeta: { revision: 3 },
    userId: 'u1',
    yearId: 'y1',
  }), 'in_sync');
  assert.equal(classifySyncState({
    localHasData: true,
    meta: { userId: 'u1', yearId: 'y1', revision: 2, dirty: false },
    remoteMeta: { revision: 4 },
    userId: 'u1',
    yearId: 'y1',
  }), 'pull_remote');
  assert.equal(classifySyncState({
    localHasData: true,
    meta: { userId: 'u1', yearId: 'y1', revision: 4, dirty: true },
    remoteMeta: { revision: 4 },
    userId: 'u1',
    yearId: 'y1',
  }), 'push_local');
  assert.equal(classifySyncState({
    localHasData: true,
    meta: { userId: 'u1', yearId: 'y1', revision: 3, dirty: true },
    remoteMeta: { revision: 5 },
    userId: 'u1',
    yearId: 'y1',
  }), 'need_choice');
});

test('createCloudSync pulls most recent year when local is empty, handles conflicts, demo isolation and keepalive guard', async () => {
  const storage = memStorage();
  const localDoc = defaultDoc(cat, '2026-09-01');
  const store = createStore(localDoc, storage);
  const remoteDoc = defaultDoc(cat, '2025-09-01');
  remoteDoc.year.id = 'annee_cloned_abc';
  remoteDoc.year.libelle = '2025-2026';
  remoteDoc.lessons.push(normalizeLesson({ id: 'l1', date: '2025-09-02', slotId: 'p1', titre: 'Accueil' }));

  let serverRevision = 4;
  let serverDoc = structuredClone(remoteDoc);
  let lastSaveArgs = null;
  const archivedNotebooks = [];
  let archiveFailure = false;
  let conflictSeen = null;
  let remoteAppliedCount = 0;

  const fakeClient = {
    isAuthenticated: () => true,
    getUser: () => ({ id: 'u1', email: 'prof@gmail.com' }),
    async listNotebooks() {
      return [{ year_id: serverDoc.year.id, year_label: serverDoc.year.libelle, revision: serverRevision, updated_at: '2026-09-01T10:00:00Z' }];
    },
    async fetchNotebookMeta(yId) {
      return yId === serverDoc.year.id
        ? { year_id: serverDoc.year.id, year_label: serverDoc.year.libelle, revision: serverRevision, updated_at: '2026-09-01T10:00:00Z' }
        : null;
    },
    async fetchNotebook(yId) {
      return yId === serverDoc.year.id
        ? { year_id: serverDoc.year.id, year_label: serverDoc.year.libelle, revision: serverRevision, updated_at: '2026-09-01T10:00:00Z', doc: structuredClone(serverDoc) }
        : null;
    },
    async saveNotebook(args) {
      lastSaveArgs = args;
      if (args.yearId.includes('-archive-')) {
        if (archiveFailure) throw new Error('Limite de 15 années scolaires atteinte pour ce compte.');
        archivedNotebooks.push(structuredClone(args));
        return { ok: true, revision: 1, updated_at: '2026-09-01T10:05:30Z' };
      }
      if (!args.force && args.expectedRevision !== serverRevision) {
        return { ok: false, conflict: true, revision: serverRevision, updated_at: '2026-09-01T10:05:00Z', doc: structuredClone(serverDoc) };
      }
      serverRevision += 1;
      serverDoc = structuredClone(args.doc);
      return { ok: true, revision: serverRevision, updated_at: '2026-09-01T10:06:00Z' };
    },
  };

  let nowMs = 1_000_000;
  const sync = createCloudSync({
    client: fakeClient,
    store,
    cat,
    storage,
    hasUserData: (d) => d.lessons.length > 0,
    normalizeDoc,
    debounceMs: 60_000,
    checkCooldownMs: 30_000,
    now: () => nowMs,
    onRemoteApply(doc) {
      remoteAppliedCount += 1;
      store.replace(doc);
    },
    onConflict(c) { conflictSeen = c; },
  });

  // 1. Empty local pulls cloned remote year seamlessly
  const r1 = await sync.reconcile();
  assert.equal(r1.action, 'pull_remote');
  assert.equal(remoteAppliedCount, 1);
  assert.equal(store.get().year.id, 'annee_cloned_abc');
  assert.equal(store.get().lessons.length, 1);
  assert.equal(sync.getState().state, 'synced');

  // 2. Demo mode never marks dirty or sends saves
  store.enterDemo(defaultDoc(cat, '2026-09-01'));
  sync.onLocalChange();
  assert.equal(JSON.parse(storage.getItem(CLOUD_META_KEY)).dirty, false);
  store.exitDemo();

  // 3. Concurrent server revision change triggers conflict instead of silent overwrite
  serverRevision = 9;
  store.update((d) => { d.lessons.push(normalizeLesson({ id: 'l2', date: '2025-09-03', slotId: 'p1', titre: 'Local edit' })); });
  sync.onLocalChange();
  const flushConflict = await sync.flush();
  assert.equal(flushConflict.conflict, true);
  assert.equal(sync.getState().state, 'conflict');
  assert.ok(conflictSeen);

  // 4. Resolving conflict with 'local' forces save and advances revision
  const resForce = await sync.resolveConflict('local');
  assert.equal(resForce.ok, true);
  assert.equal(archivedNotebooks.length, 1);
  assert.equal(archivedNotebooks[0].doc.year.id, archivedNotebooks[0].yearId);
  assert.equal(archivedNotebooks[0].doc.lessons[0].titre, 'Accueil');
  assert.equal(lastSaveArgs.force, true);
  assert.equal(serverRevision, 10);
  assert.equal(sync.getState().state, 'synced');

  // 4b. If the backup fails, neither side is overwritten.
  serverRevision += 1;
  store.update((d) => { d.lessons.push(normalizeLesson({ id: 'l3', date: '2025-09-04', slotId: 'p1', titre: 'Édition protégée' })); });
  sync.onLocalChange();
  const secondConflict = await sync.flush();
  assert.equal(secondConflict.conflict, true);
  const revisionBeforeBlockedChoice = serverRevision;
  const cloudBeforeBlockedChoice = structuredClone(serverDoc);
  archiveFailure = true;
  const blocked = await sync.resolveConflict('local');
  assert.equal(blocked.ok, false);
  assert.match(blocked.error, /aucune donnée n’a été remplacée/i);
  assert.equal(serverRevision, revisionBeforeBlockedChoice);
  assert.deepEqual(serverDoc, cloudBeforeBlockedChoice);
  assert.equal(sync.getState().state, 'conflict');
  archiveFailure = false;
  assert.equal((await sync.resolveConflict('local')).ok, true);

  // 5. Large doc skips keepalive on pagehide (> 60KB) and stays dirty
  store.update((d) => { d.substitutionBlock = 'x'.repeat(65000); });
  sync.onLocalChange();
  const deferred = await sync.flush({ keepalive: true });
  assert.equal(deferred.deferred, true);
  assert.equal(JSON.parse(storage.getItem(CLOUD_META_KEY)).dirty, true);

  // Regular non-keepalive flush succeeds
  const normalFlush = await sync.flush();
  assert.equal(normalFlush.ok, true);
  assert.equal(lastSaveArgs.keepalive, false);

  // 6. checkRemoteUpdates pulls newer revision when clean and cooldown elapsed
  serverRevision += 1;
  serverDoc = structuredClone(store.get());
  serverDoc.substitutionBlock = 'updated-elsewhere';
  nowMs += 31_000;
  const chk = await sync.checkRemoteUpdates();
  assert.equal(chk.updated, true);
  assert.equal(store.get().substitutionBlock, 'updated-elsewhere');
});
