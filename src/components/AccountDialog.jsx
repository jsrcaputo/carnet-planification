import React, { useEffect, useState } from 'react';
import { CloudDownload, KeyRound, LogOut, RefreshCw, ShieldCheck, Trash2 } from 'lucide-react';
import { usePlanif } from '@/context/PlanifContext';
import { formatDate } from '../../js/calendar.js';
import { isSchoolEmail } from '../../js/cloud.js';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';

function shortDate(value) {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return `${formatDate(value.slice(0, 10), { day: 'numeric', month: 'short' })} · ${date.toLocaleTimeString('fr-CA', { hour: '2-digit', minute: '2-digit' })}`;
}

function GoogleMark() {
  return (
    <svg viewBox="0 0 18 18" className="size-4 shrink-0" aria-hidden="true">
      <path fill="#4285F4" d="M17.64 9.2c0-.64-.06-1.25-.16-1.84H9v3.48h4.84a4.14 4.14 0 0 1-1.8 2.72v2.26h2.91c1.7-1.56 2.69-3.87 2.69-6.62Z" />
      <path fill="#34A853" d="M9 18c2.43 0 4.47-.8 5.95-2.18l-2.91-2.26c-.8.54-1.84.86-3.04.86-2.34 0-4.33-1.58-5.04-3.71H.96v2.33A9 9 0 0 0 9 18Z" />
      <path fill="#FBBC05" d="M3.96 10.71A5.4 5.4 0 0 1 3.68 9c0-.59.1-1.16.28-1.71V4.96H.96A9 9 0 0 0 0 9c0 1.45.35 2.82.96 4.04l3-2.33Z" />
      <path fill="#EA4335" d="M9 3.58c1.32 0 2.5.45 3.44 1.35l2.58-2.58A8.65 8.65 0 0 0 9 0 9 9 0 0 0 .96 4.96l3 2.33C4.67 5.16 6.66 3.58 9 3.58Z" />
    </svg>
  );
}

export default function AccountDialog() {
  const {
    accountState, closeAccount, doc, cloudClient: client, cloudSync: sync,
    cloudUser, cloudStatus, cloudLoading, cloudConfigured, isDemo,
    finishCloudSignIn, signOutCloud, exportJson, showToast,
  } = usePlanif();
  const [authMode, setAuthMode] = useState('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [password2, setPassword2] = useState('');
  const [years, setYears] = useState([]);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [clearLocal, setClearLocal] = useState(false);
  const [signOutOpen, setSignOutOpen] = useState(false);
  const [deleteAccountOpen, setDeleteAccountOpen] = useState(false);
  const [deleteYear, setDeleteYear] = useState(null);
  const [deleteWord, setDeleteWord] = useState('');
  const [passwordOpen, setPasswordOpen] = useState(false);
  const [newPassword, setNewPassword] = useState('');
  const [newPassword2, setNewPassword2] = useState('');
  const [schoolAddress, setSchoolAddress] = useState(false);

  useEffect(() => {
    if (!accountState.open) return;
    setAuthMode(accountState.mode === 'signup' ? 'signup' : accountState.mode === 'forgot' ? 'forgot' : accountState.mode === 'recovery' ? 'recovery' : 'login');
    setError('');
    setNotice('');
  }, [accountState.open, accountState.mode]);

  const refreshYears = async () => {
    if (!client?.isAuthenticated()) {
      setYears([]);
      return;
    }
    try {
      setYears(await client.listNotebooks());
      setError('');
    } catch (err) {
      setError(err?.message || 'Liste des années cloud indisponible.');
    }
  };

  useEffect(() => {
    if (accountState.open && cloudUser) void refreshYears();
  }, [accountState.open, cloudUser, client]);

  const finishAuth = async () => {
    setBusy(true);
    setError('');
    try {
      const result = await finishCloudSignIn();
      if (!result?.ok) setError(result?.error || 'Synchronisation initiale impossible.');
    } catch (err) {
      setError(err?.message || 'Synchronisation initiale impossible.');
    } finally {
      setBusy(false);
    }
  };

  const submitAuth = async (event) => {
    event.preventDefault();
    if (!client) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      if (authMode === 'forgot') {
        await client.resetPassword(email);
        setNotice(`Si un compte existe pour ${email}, un lien de réinitialisation a été envoyé.`);
        return;
      }
      if (authMode === 'recovery') {
        if (password.length < 8) throw new Error('Le mot de passe doit contenir au moins 8 caractères.');
        if (password !== password2) throw new Error('Les mots de passe ne correspondent pas.');
        await client.updatePassword(password);
        setPassword('');
        setPassword2('');
        await finishAuth();
        return;
      }
      if (password.length < 8) throw new Error('Le mot de passe doit contenir au moins 8 caractères.');
      if (authMode === 'signup') {
        if (password !== password2) throw new Error('Les mots de passe ne correspondent pas.');
        const result = await client.signUp(email, password);
        if (!result.ok) throw new Error(result.error || 'Création du compte impossible.');
        if (result.needsConfirmation) {
          setNotice(`Un courriel de confirmation a été envoyé à ${result.email || email}.`);
          return;
        }
      } else {
        await client.signInWithPassword(email, password);
      }
      await finishAuth();
    } catch (err) {
      setError(err?.message || 'Connexion impossible.');
    } finally {
      setBusy(false);
    }
  };

  const startGoogle = async () => {
    if (!client) return;
    setBusy(true);
    setError('');
    try {
      await client.startGoogleOAuth();
    } catch (err) {
      setError(err?.message || 'Connexion Google impossible.');
      setBusy(false);
    }
  };

  const syncNow = async () => {
    if (!sync) return;
    setBusy(true);
    setError('');
    try {
      const state = sync.getState();
      const result = ['idle', 'expired', 'error', 'offline'].includes(state.state)
        ? await sync.reconcile()
        : await sync.flush();
      if (result?.error) setError(result.error);
      if (!result?.conflict) await refreshYears();
    } catch (err) {
      setError(err?.message || 'Synchronisation impossible.');
    } finally {
      setBusy(false);
    }
  };

  const chooseConflict = async (choice) => {
    if (!sync) return;
    setBusy(true);
    setError('');
    try {
      const result = await sync.resolveConflict(choice);
      if (!result?.ok) setError(result?.error || 'Impossible de résoudre ce conflit pour le moment.');
      else {
        showToast(choice === 'remote' ? 'Version du cloud chargée.' : 'Version de cet appareil enregistrée dans le cloud.');
        await refreshYears();
      }
    } catch (err) {
      setError(err?.message || 'Impossible de résoudre le conflit.');
    } finally {
      setBusy(false);
    }
  };

  const openYear = async (yearId) => {
    if (!sync) return;
    setBusy(true);
    setError('');
    const result = await sync.switchYear(yearId);
    if (result?.ok) {
      showToast('Année chargée depuis le cloud.');
      await refreshYears();
    } else {
      setError(result?.error || 'Impossible de charger cette année.');
    }
    setBusy(false);
  };

  const removeYear = async () => {
    if (!deleteYear || !client) return;
    setBusy(true);
    setError('');
    try {
      await client.deleteNotebook(deleteYear.year_id);
      showToast('Année supprimée du cloud.');
      setDeleteYear(null);
      await refreshYears();
    } catch (err) {
      setError(err?.message || 'Suppression de l’année impossible.');
    } finally {
      setBusy(false);
    }
  };

  const removeAccount = async () => {
    if (deleteWord.trim().toUpperCase() !== 'SUPPRIMER') {
      setError('Tapez exactement SUPPRIMER pour confirmer.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      await client.deleteAccount();
      sync?.clearMeta();
      showToast('Compte cloud et données supprimés.');
      setDeleteAccountOpen(false);
      closeAccount();
    } catch (err) {
      setError(err?.message || 'Suppression du compte impossible.');
    } finally {
      setBusy(false);
    }
  };

  const savePassword = async (event) => {
    event.preventDefault();
    if (newPassword.length < 8) {
      setError('Le mot de passe doit contenir au moins 8 caractères.');
      return;
    }
    if (newPassword !== newPassword2) {
      setError('Les mots de passe ne correspondent pas.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      await client.updatePassword(newPassword);
      setPasswordOpen(false);
      setNewPassword('');
      setNewPassword2('');
      showToast('Mot de passe mis à jour.');
    } catch (err) {
      setError(err?.message || 'Mise à jour impossible.');
    } finally {
      setBusy(false);
    }
  };

  const statusLabels = {
    signed_out: 'Non connecté',
    idle: 'Prêt à synchroniser',
    syncing: 'Synchronisation…',
    pending: 'En attente',
    synced: 'Synchronisé',
    offline: 'Hors ligne · enregistré ici',
    conflict: 'Conflit à résoudre',
    expired: 'Session expirée',
    error: cloudStatus.message || 'Erreur de synchronisation',
    paused: 'Synchro en pause (démo)',
  };
  const statusInfo = {
    label: !cloudConfigured
      ? 'Synchro à configurer'
      : isDemo
        ? 'Synchro en pause (démo)'
        : statusLabels[cloudStatus.state] || 'État de synchronisation inconnu',
    tone: ['conflict', 'expired', 'error'].includes(cloudStatus.state)
      ? 'danger'
      : ['offline', 'pending', 'syncing'].includes(cloudStatus.state)
        ? 'warn'
        : 'ok',
  };
  const currentYearId = doc?.year?.id;

  return (
    <>
      <Dialog open={accountState.open} onOpenChange={(open) => !open && closeAccount()}>
        <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>
              {cloudUser ? 'Mon compte et synchronisation' : authMode === 'recovery' ? 'Nouveau mot de passe' : 'Synchroniser ma planification'}
            </DialogTitle>
            <DialogDescription>
              {cloudUser ? `Connecté comme ${cloudUser.email || 'compte Ma planif'}` : 'Votre carnet reste aussi enregistré localement sur cet appareil.'}
            </DialogDescription>
          </DialogHeader>

          {!cloudConfigured ? (
            <div className="space-y-3 rounded-lg border border-border bg-muted/40 p-4 text-sm">
              <p>La synchronisation cloud n’est pas configurée pour cette installation.</p>
              <p className="text-muted-foreground">Configurez Supabase et les URL de redirection selon la documentation du dépôt.</p>
            </div>
          ) : !cloudUser || authMode === 'recovery' ? (
            <div className="space-y-4">
              {authMode !== 'recovery' && (
                <Button type="button" variant="outline" className="w-full" disabled={busy || cloudLoading} onClick={() => void startGoogle()}>
                  <GoogleMark /> Se connecter avec Google
                </Button>
              )}
              {authMode !== 'recovery' && (
                <div className="flex items-center gap-3 text-xs text-muted-foreground">
                  <span className="h-px flex-1 bg-border" /> ou par courriel <span className="h-px flex-1 bg-border" />
                </div>
              )}
              <form onSubmit={submitAuth} className="space-y-3">
                {authMode !== 'recovery' && (
                  <Tabs value={authMode === 'signup' ? 'signup' : 'login'} onValueChange={(value) => {
                    setAuthMode(value);
                    setError('');
                    setNotice('');
                  }}>
                    <TabsList className="grid w-full grid-cols-2">
                      <TabsTrigger value="login">Se connecter</TabsTrigger>
                      <TabsTrigger value="signup">Créer un compte</TabsTrigger>
                    </TabsList>
                  </Tabs>
                )}
                {authMode === 'recovery' && (
                  <p className="text-sm text-muted-foreground">Choisissez un nouveau mot de passe pour votre compte.</p>
                )}
                {authMode !== 'recovery' && authMode !== 'forgot' && (
                  <div className="space-y-1.5">
                    <label htmlFor="account-email" className="text-sm font-medium">Courriel</label>
                    <Input
                      id="account-email"
                      name="accountEmail"
                      type="email"
                      autoComplete="email"
                      required
                      value={email}
                      onChange={(event) => {
                        setEmail(event.target.value);
                        setSchoolAddress(isSchoolEmail(event.target.value));
                      }}
                      placeholder="prenom.nom@exemple.ca"
                    />
                    {schoolAddress && <p className="text-xs text-amber-700 dark:text-amber-300">Un courriel personnel facilite l’accès si vous changez d’école ou de CSS.</p>}
                  </div>
                )}
                {authMode === 'forgot' && (
                  <div className="space-y-1.5">
                    <label htmlFor="account-recovery-email" className="text-sm font-medium">Courriel de votre compte</label>
                    <Input id="account-recovery-email" name="accountRecoveryEmail" type="email" autoComplete="email" required value={email} onChange={(event) => setEmail(event.target.value)} />
                  </div>
                )}
                {authMode !== 'forgot' && (
                  <>
                    <div className="space-y-1.5">
                      <label htmlFor="account-password" className="text-sm font-medium">{authMode === 'recovery' ? 'Nouveau mot de passe' : 'Mot de passe'}</label>
                      <Input
                        id="account-password"
                        name="accountPassword"
                        type="password"
                        autoComplete={authMode === 'signup' || authMode === 'recovery' ? 'new-password' : 'current-password'}
                        minLength={8}
                        required
                        value={password}
                        onChange={(event) => setPassword(event.target.value)}
                      />
                    </div>
                    {(authMode === 'signup' || authMode === 'recovery') && (
                      <div className="space-y-1.5">
                        <label htmlFor="account-password-confirm" className="text-sm font-medium">Confirmer le mot de passe</label>
                        <Input
                          id="account-password-confirm"
                          name="accountPasswordConfirm"
                          type="password"
                          autoComplete="new-password"
                          minLength={8}
                          required
                          value={password2}
                          onChange={(event) => setPassword2(event.target.value)}
                        />
                      </div>
                    )}
                  </>
                )}
                {authMode === 'login' && (
                  <Button type="button" variant="link" className="h-auto p-0 text-sm" onClick={() => { setAuthMode('forgot'); setNotice(''); }}>
                    Mot de passe oublié ?
                  </Button>
                )}
                {authMode === 'forgot' && (
                  <Button type="button" variant="link" className="h-auto p-0 text-sm" onClick={() => { setAuthMode('login'); setNotice(''); }}>
                    Retour à la connexion
                  </Button>
                )}
                <Button type="submit" className="w-full" disabled={busy || cloudLoading}>
                  {busy ? 'Veuillez patienter…' : authMode === 'signup' ? 'Créer mon compte' : authMode === 'forgot' ? 'Envoyer le lien' : authMode === 'recovery' ? 'Enregistrer le mot de passe' : 'Se connecter'}
                </Button>
              </form>
              <p className="flex items-start gap-2 text-xs text-muted-foreground">
                <ShieldCheck className="mt-0.5 size-4 shrink-0 text-primary" />
                Données hébergées au Canada · Aucun dossier d’élève · Suppression du compte possible en tout temps.
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              <Card className="gap-0 py-0 shadow-xs">
                <CardHeader className="border-b border-border px-4 py-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <CardTitle className="text-sm font-bold">{cloudUser.email || 'Compte connecté'}</CardTitle>
                    <Badge variant={statusInfo.tone === 'danger' ? 'destructive' : statusInfo.tone === 'ok' ? 'secondary' : 'outline'} className="rounded-md">
                      {statusInfo.label}
                    </Badge>
                  </div>
                </CardHeader>
                <CardContent className="flex flex-wrap gap-2 px-4 py-3">
                  <Button type="button" size="sm" disabled={busy || isDemo} onClick={() => void syncNow()}>
                    <RefreshCw className="size-4" /> Synchroniser
                  </Button>
                  <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => void exportJson({ saveAs: true })}>
                    <CloudDownload className="size-4" /> Exporter (.json)
                  </Button>
                  {client?.getProvider() !== 'google' && (
                    <Button type="button" variant="outline" size="sm" onClick={() => { setError(''); setPasswordOpen(true); }}>
                      <KeyRound className="size-4" /> Mot de passe
                    </Button>
                  )}
                  <Button type="button" variant="outline" size="sm" onClick={() => setSignOutOpen(true)}>
                    <LogOut className="size-4" /> Se déconnecter
                  </Button>
                </CardContent>
              </Card>

              {cloudStatus.state === 'conflict' && cloudStatus.conflict && (
                <Card className="gap-0 border-amber-500/40 py-0 shadow-xs">
                  <CardHeader className="px-4 py-3">
                    <CardTitle className="text-sm font-bold">Deux versions de votre planification</CardTitle>
                    <p className="text-xs text-muted-foreground">
                      Choisissez la version à ouvrir. La version non retenue sera d’abord archivée dans votre compte cloud; si cette sauvegarde échoue, rien ne sera remplacé.
                    </p>
                  </CardHeader>
                  <CardContent className="grid gap-2 border-t border-border px-4 py-3 sm:grid-cols-2">
                    <div className="rounded-md bg-muted/50 p-3 text-sm">
                      <p className="text-xs text-muted-foreground">Cet appareil</p>
                      <p className="font-semibold">{cloudStatus.conflict.localDoc?.year?.libelle}</p>
                      <p className="text-xs text-muted-foreground">{cloudStatus.conflict.localDoc?.lessons?.length || 0} séance(s)</p>
                      <Button type="button" variant="outline" size="sm" className="mt-2 w-full" disabled={busy} onClick={() => void chooseConflict('local')}>Garder cette version</Button>
                    </div>
                    <div className="rounded-md bg-muted/50 p-3 text-sm">
                      <p className="text-xs text-muted-foreground">Compte cloud</p>
                      <p className="font-semibold">{cloudStatus.conflict.remoteDoc?.year?.libelle}</p>
                      <p className="text-xs text-muted-foreground">{cloudStatus.conflict.remoteDoc?.lessons?.length || 0} séance(s)</p>
                      <Button type="button" size="sm" className="mt-2 w-full" disabled={busy} onClick={() => void chooseConflict('remote')}>Utiliser le cloud</Button>
                    </div>
                  </CardContent>
                </Card>
              )}

              <Card className="gap-0 py-0 shadow-xs">
                <CardHeader className="flex-row items-center justify-between border-b border-border px-4 py-3">
                  <CardTitle className="text-sm font-bold">Mes années dans le cloud</CardTitle>
                  <span className="text-xs text-muted-foreground">{years.length} / 15</span>
                </CardHeader>
                <CardContent className="space-y-2 px-4 py-3">
                  {years.length === 0 ? (
                    <p className="text-sm text-muted-foreground">Aucune année enregistrée pour l’instant.</p>
                  ) : years.map((year) => {
                    const active = year.year_id === currentYearId;
                    return (
                      <div key={year.year_id} className="flex min-w-0 items-center justify-between gap-2 rounded-md border border-border p-2.5">
                        <div className="min-w-0">
                          <p className="truncate text-sm font-semibold">{year.year_label || year.year_id}{active && <span className="ml-2 text-xs text-primary">Ouverte</span>}</p>
                          <p className="text-xs text-muted-foreground">Rév. {year.revision || 1}{shortDate(year.updated_at) ? ` · ${shortDate(year.updated_at)}` : ''}</p>
                        </div>
                        <div className="flex shrink-0 gap-1">
                          {!active && <Button type="button" size="sm" variant="outline" disabled={busy || isDemo} onClick={() => void openYear(year.year_id)}>Ouvrir</Button>}
                          {!active && <Button type="button" size="icon" variant="ghost" className="size-8 text-destructive" aria-label={`Supprimer ${year.year_label || year.year_id}`} onClick={() => { setError(''); setDeleteYear(year); }}><Trash2 className="size-4" /></Button>}
                        </div>
                      </div>
                    );
                  })}
                </CardContent>
              </Card>

              <p className="text-xs text-muted-foreground">
                {cloudStatus.lastSyncedAt ? `Dernière synchronisation : ${shortDate(cloudStatus.lastSyncedAt)} · ` : ''}
                Les données demeurent disponibles localement et ne contiennent aucun dossier d’élève.
              </p>
              <Button type="button" variant="ghost" size="sm" className="text-destructive" onClick={() => { setError(''); setDeleteAccountOpen(true); }}>
                <Trash2 className="size-4" /> Supprimer mon compte et mes données cloud…
              </Button>
            </div>
          )}

          {notice && <p role="status" className="rounded-md border border-primary/20 bg-accent/50 p-3 text-sm">{notice}</p>}
          {error && <p role="alert" className="rounded-md border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">{error}</p>}
          {cloudLoading && !cloudUser && <p className="text-xs text-muted-foreground">Initialisation de la connexion…</p>}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={closeAccount}>Fermer</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={signOutOpen} onOpenChange={setSignOutOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Se déconnecter</DialogTitle>
            <DialogDescription>Vous pourrez continuer en mode local ou vous reconnecter plus tard.</DialogDescription>
          </DialogHeader>
          <div className="flex items-start gap-2">
            <Checkbox id="account-clear-local" name="accountClearLocal" checked={clearLocal} onCheckedChange={(checked) => setClearLocal(checked === true)} />
            <label htmlFor="account-clear-local" className="text-sm leading-snug">Vider aussi le cache de ce navigateur (recommandé sur un ordinateur partagé).</label>
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setSignOutOpen(false)}>Annuler</Button>
            <Button type="button" onClick={async () => {
              setBusy(true);
              setError('');
              try {
                await signOutCloud({ clearLocal });
                setSignOutOpen(false);
                closeAccount();
              } catch (err) {
                setError(err?.message || 'Déconnexion impossible.');
              } finally {
                setBusy(false);
              }
            }} disabled={busy}>Se déconnecter</Button>
          </DialogFooter>
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        </DialogContent>
      </Dialog>

      <Dialog open={Boolean(deleteYear)} onOpenChange={(open) => !open && setDeleteYear(null)}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>Supprimer cette année cloud ?</DialogTitle>
            <DialogDescription>La copie actuellement ouverte sur cet appareil restera intacte.</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setDeleteYear(null)}>Annuler</Button>
            <Button type="button" variant="destructive" disabled={busy} onClick={() => void removeYear()}>Supprimer</Button>
          </DialogFooter>
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        </DialogContent>
      </Dialog>

      <Dialog open={deleteAccountOpen} onOpenChange={setDeleteAccountOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Supprimer mon compte cloud</DialogTitle>
            <DialogDescription>Action définitive : votre compte et toutes les années cloud seront supprimés. La copie locale reste intacte.</DialogDescription>
          </DialogHeader>
          <div className="space-y-1.5">
            <label htmlFor="account-delete-confirm" className="text-sm font-medium">Tapez SUPPRIMER pour confirmer</label>
            <Input id="account-delete-confirm" name="accountDeleteConfirm" value={deleteWord} onChange={(event) => setDeleteWord(event.target.value)} autoComplete="off" />
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setDeleteAccountOpen(false)}>Annuler</Button>
            <Button type="button" variant="destructive" disabled={busy} onClick={() => void removeAccount()}>Supprimer définitivement</Button>
          </DialogFooter>
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        </DialogContent>
      </Dialog>

      <Dialog open={passwordOpen} onOpenChange={setPasswordOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader><DialogTitle>Changer mon mot de passe</DialogTitle></DialogHeader>
          <form onSubmit={savePassword} className="space-y-3">
            <div className="space-y-1.5">
              <label htmlFor="account-new-password" className="text-sm font-medium">Nouveau mot de passe</label>
              <Input id="account-new-password" name="accountNewPassword" type="password" autoComplete="new-password" minLength={8} required value={newPassword} onChange={(event) => setNewPassword(event.target.value)} />
            </div>
            <div className="space-y-1.5">
              <label htmlFor="account-new-password-confirm" className="text-sm font-medium">Confirmer le mot de passe</label>
              <Input id="account-new-password-confirm" name="accountNewPasswordConfirm" type="password" autoComplete="new-password" minLength={8} required value={newPassword2} onChange={(event) => setNewPassword2(event.target.value)} />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setPasswordOpen(false)}>Annuler</Button>
              <Button type="submit" disabled={busy}>Mettre à jour</Button>
            </DialogFooter>
          </form>
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        </DialogContent>
      </Dialog>
    </>
  );
}
