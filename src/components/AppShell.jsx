import React, { useState } from 'react';
import {
  BarChart3,
  Calendar,
  CalendarDays,
  CheckSquare,
  ChevronDown,
  Clock,
  Cloud,
  FileText,
  FileUp,
  LayoutGrid,
  Lightbulb,
  Menu,
  Moon,
  Save,
  Search,
  Settings,
  Sun,
  Undo2,
  Users,
} from 'lucide-react';
import { usePlanif } from '@/context/PlanifContext';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Separator } from '@/components/ui/separator';
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import CommandSearch from '@/components/CommandSearch';
import ToolsSheet from '@/components/ToolsSheet';
import SettingsDialog from '@/components/SettingsDialog';
import LessonDialog from '@/components/LessonDialog';
import SubstitutionDialog from '@/components/SubstitutionDialog';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';

const NAV_ITEMS = [
  { id: 'dashboard', label: 'Tableau de bord', mobileLabel: 'Tableau', icon: BarChart3 },
  { id: 'year', label: 'Annuelle', mobileLabel: 'Annuelle', icon: LayoutGrid },
  { id: 'month', label: 'Mensuelle', mobileLabel: 'Mois', icon: Calendar },
  { id: 'week', label: 'Hebdo', mobileLabel: 'Hebdo', icon: CalendarDays },
  { id: 'day', label: 'Quotidienne', mobileLabel: 'Jour', icon: Clock },
];

export default function AppShell({ children }) {
  const {
    doc,
    isDemo,
    exitDemo,
    setShowLanding,
    view,
    setView,
    activeGroupId,
    changeActiveGroup,
    theme,
    toggleTheme,
    canUndo,
    undo,
    toastMsg,
    setSearchOpen,
    toolsSheet,
    setToolsSheet,
    openSettings,
    pendingRemindersCount,
    openAccount,
    cloudUser,
    cloudStatus,
    cloudConfigured,
    exportJson,
    openJsonBackup,
    replaceImportedDoc,
    hasUserData,
  } = usePlanif();

  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [pendingImport, setPendingImport] = useState(null);

  const groups = doc?.groups || [];
  const currentGroup = groups.find((g) => g.id === activeGroupId) || groups[0];
  const yearLabel = doc?.year?.libelle || '2026-2027';

  const openTools = (tab) => setToolsSheet({ open: true, tab });
  const pickJsonBackup = async () => {
    const backup = await openJsonBackup();
    if (backup) setPendingImport(backup);
  };

  const confirmImport = async (saveCurrentFirst = false) => {
    if (!pendingImport) return;
    if (saveCurrentFirst && !(await exportJson({ saveAs: true }))) return;
    if (replaceImportedDoc(pendingImport.doc, pendingImport.handle)) setPendingImport(null);
  };

  const renderSidebarNav = (onSelect) => (
    <div className="flex flex-col h-full">
      <div className="px-3.5 pt-4 pb-3">
        <button
          type="button"
          onClick={() => {
            setShowLanding(true);
            onSelect?.();
          }}
          className="text-left group inline-flex flex-col gap-1 rounded-lg px-2 py-1 -mx-2 hover:bg-card transition-colors cursor-pointer"
          title="Revenir à la page d’accueil"
        >
          <span className="text-lg font-extrabold tracking-tight text-foreground group-hover:text-primary transition-colors">
            Ma planif
          </span>
          <Badge
            variant="secondary"
            className="w-fit rounded-md bg-accent text-accent-foreground border border-primary/20 text-[11px] font-bold num px-2 py-0.5"
          >
            {yearLabel}
          </Badge>
        </button>
      </div>

      <div className="px-3 flex-1 overflow-y-auto">
        <p className="px-2.5 pt-1 pb-2 text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
          Planification
        </p>
        <nav className="flex flex-col gap-1" aria-label="Vues principales">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = view === item.id;
            return (
              <button
                key={item.id}
                type="button"
                data-view={item.id}
                aria-current={active ? 'page' : undefined}
                onClick={() => {
                  setView(item.id);
                  onSelect?.();
                }}
                className={`relative flex items-center gap-2.5 w-full rounded-lg px-3 py-2 text-sm font-semibold transition-all cursor-pointer text-left ${
                  active
                    ? 'bg-card text-accent-foreground border border-border shadow-xs'
                    : 'text-sidebar-foreground border border-transparent hover:bg-card/70 hover:text-foreground'
                }`}
              >
                {active && (
                  <span
                    aria-hidden="true"
                    className="absolute left-0 top-1.5 bottom-1.5 w-[3px] rounded-r-full bg-primary"
                  />
                )}
                <Icon className={`size-4 shrink-0 ${active ? 'text-primary' : 'text-muted-foreground'}`} />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>
      </div>

      <div className="mt-auto p-3 border-t border-sidebar-border space-y-1">
        <button
          type="button"
          onClick={() => {
            openAccount(cloudUser ? 'account' : 'login');
            onSelect?.();
          }}
          className="flex items-center gap-2.5 w-full rounded-lg px-2.5 py-2 text-xs font-semibold text-sidebar-foreground hover:bg-card hover:text-foreground transition-colors cursor-pointer"
        >
          <Cloud className="size-4 text-muted-foreground" />
          <span className="truncate">
            {cloudUser?.email || (cloudConfigured
              ? cloudStatus.state === 'conflict' ? 'Conflit de synchro' : 'Se connecter (synchro)'
              : 'Synchro à configurer')}
          </span>
        </button>
        <button
          type="button"
          onClick={() => {
            void exportJson();
            onSelect?.();
          }}
          className="flex items-center gap-2.5 w-full rounded-lg px-2.5 py-2 text-xs font-semibold text-sidebar-foreground hover:bg-card hover:text-foreground transition-colors cursor-pointer"
        >
          <Save className="size-4 text-muted-foreground" />
          <span>Enregistrer (.json)</span>
        </button>
        <button
          type="button"
          onClick={() => {
            void pickJsonBackup();
            onSelect?.();
          }}
          className="flex items-center gap-2.5 w-full rounded-lg px-2.5 py-2 text-xs font-semibold text-sidebar-foreground hover:bg-card hover:text-foreground transition-colors cursor-pointer"
        >
          <FileUp className="size-4 text-muted-foreground" />
          <span>Ouvrir un fichier (.json)</span>
        </button>
        <button
          type="button"
          id="btnSidebarSettings"
          onClick={() => {
            openSettings('profil');
            onSelect?.();
          }}
          className="flex items-center gap-2.5 w-full rounded-lg px-2.5 py-2 text-xs font-semibold text-sidebar-foreground hover:bg-card hover:text-foreground transition-colors cursor-pointer"
        >
          <Settings className="size-4 text-muted-foreground" />
          <span>Paramètres</span>
        </button>
        <button
          type="button"
          onClick={toggleTheme}
          className="flex items-center gap-2.5 w-full rounded-lg px-2.5 py-2 text-xs font-semibold text-sidebar-foreground hover:bg-card hover:text-foreground transition-colors cursor-pointer"
        >
          {theme === 'dark' ? (
            <Sun className="size-4 text-muted-foreground" />
          ) : (
            <Moon className="size-4 text-muted-foreground" />
          )}
          <span>{theme === 'dark' ? 'Thème clair' : 'Thème sombre'}</span>
        </button>

        <div className="mt-2 rounded-md bg-secondary/70 px-2.5 py-2 text-[11px] leading-snug text-muted-foreground">
          {isDemo ? 'Mode démo · rien n’est enregistré' : 'Données enregistrées sur cet appareil'}
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-dvh flex bg-background text-foreground">
      {/* Sidebar Desktop fixe (216px) */}
      <aside className="hidden lg:flex lg:flex-col lg:w-[216px] lg:fixed lg:inset-y-0 lg:left-0 z-30 bg-sidebar border-r border-sidebar-border no-print">
        {renderSidebarNav()}
      </aside>

      {/* Tiroir de navigation Mobile (Sheet gauche) */}
      <Sheet open={mobileMenuOpen} onOpenChange={setMobileMenuOpen}>
        <SheetContent side="left" className="w-[272px] p-0 bg-sidebar">
          <SheetHeader className="sr-only">
            <SheetTitle>Navigation Ma planif</SheetTitle>
          </SheetHeader>
          {renderSidebarNav(() => setMobileMenuOpen(false))}
        </SheetContent>
      </Sheet>

      {/* Colonne principale (décalée de 216px sur desktop) */}
      <div className="flex-1 flex flex-col min-w-0 lg:pl-[216px]">
        {/* Topbar unique : 56px propre sur Desktop ET 1 seule ligne compacte 56px sur Mobile */}
        <header className="sticky top-0 z-20 h-14 bg-card/95 backdrop-blur border-b border-border px-3 sm:px-5 flex items-center gap-2 sm:gap-3 no-print">
          {/* Mobile menu trigger */}
          <Button
            variant="ghost"
            size="icon"
            className="lg:hidden shrink-0"
            aria-label="Ouvrir le menu"
            onClick={() => setMobileMenuOpen(true)}
          >
            <Menu className="size-5" />
          </Button>

          {/* Marque mobile compacte */}
          <span className="lg:hidden font-extrabold text-base tracking-tight whitespace-nowrap text-foreground">
            Ma planif
          </span>

          {/* Recherche globale Desktop (déclenche Command) */}
          <button
            type="button"
            onClick={() => setSearchOpen(true)}
            className="hidden sm:flex items-center gap-2.5 h-9 w-full max-w-[340px] rounded-lg border border-border bg-background px-3 text-sm text-muted-foreground hover:border-input hover:text-foreground transition-colors cursor-pointer"
          >
            <Search className="size-4 shrink-0" />
            <span className="flex-1 text-left truncate">Rechercher…</span>
            <kbd className="rounded border border-border bg-card px-1.5 py-0.5 text-[11px] font-semibold text-muted-foreground">
              /
            </kbd>
          </button>

          {/* Sélecteur de groupe explicite (Desktop) */}
          {currentGroup && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="outline"
                  size="sm"
                  className="hidden md:inline-flex gap-1.5 rounded-full bg-muted/60 border-border text-foreground shadow-none max-w-[230px]"
                >
                  <Users className="size-3.5 text-muted-foreground shrink-0" />
                  <span className="truncate">{currentGroup.nom}</span>
                  <ChevronDown className="size-3.5 text-muted-foreground shrink-0" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start">
                <DropdownMenuLabel>Groupe actif</DropdownMenuLabel>
                <DropdownMenuSeparator />
                {groups.length > 1 && (
                  <DropdownMenuItem onSelect={() => changeActiveGroup('')}>
                    Tous les groupes
                  </DropdownMenuItem>
                )}
                {groups.map((g) => (
                  <DropdownMenuItem key={g.id} onSelect={() => changeActiveGroup(g.id)}>
                    {g.nom}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          )}

          {/* Actions droites */}
          <div className="ml-auto flex items-center gap-1.5">
            {/* Recherche mobile */}
            <Button
              variant="ghost"
              size="icon"
              className="sm:hidden"
              aria-label="Rechercher"
              onClick={() => setSearchOpen(true)}
            >
              <Search className="size-4" />
            </Button>

            {/* Bouton Outils mobile (remplace le rail flottant qui chevauchait tout!) */}
            <Button
              variant="outline"
              size="sm"
              className="lg:hidden gap-1.5 bg-card h-8 px-2.5"
              onClick={() => openTools('memo')}
              aria-label="Ouvrir les outils (Mémo, Rappels, Idées)"
            >
              <FileText className="size-3.5 text-primary" />
              <span className="text-xs font-semibold">Outils</span>
              {pendingRemindersCount > 0 && (
                <Badge variant="secondary" className="rounded-md px-1.5 py-0 text-[10px] bg-accent text-accent-foreground">
                  {pendingRemindersCount}
                </Badge>
              )}
            </Button>

            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  variant="outline"
                  size="icon"
                  className="size-8 bg-card shadow-none"
                  disabled={!canUndo}
                  onClick={undo}
                  aria-label="Annuler la dernière action"
                >
                  <Undo2 className="size-4" />
                </Button>
              </TooltipTrigger>
              <TooltipContent>Annuler (Ctrl+Z)</TooltipContent>
            </Tooltip>

            <Separator orientation="vertical" className="hidden sm:block h-5 mx-0.5" />

            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="outline" size="sm" className="hidden sm:inline-flex gap-1.5 bg-card shadow-none h-8">
                  <span>Menu</span>
                  <ChevronDown className="size-3.5 text-muted-foreground" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-52">
                <DropdownMenuItem onSelect={() => openSettings('profil')}>
                  <Settings className="size-4 mr-2" />
                  Paramètres
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={() => openAccount(cloudUser ? 'account' : 'login')}>
                  <Cloud className="size-4 mr-2" />
                  {cloudUser ? 'Mon compte cloud' : 'Se connecter (synchro)'}
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={() => void exportJson()}>
                  <Save className="size-4 mr-2" />
                  Enregistrer (.json)
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={() => void pickJsonBackup()}>
                  <FileUp className="size-4 mr-2" />
                  Ouvrir un fichier (.json)
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem onSelect={toggleTheme}>
                  {theme === 'dark' ? <Sun className="size-4 mr-2" /> : <Moon className="size-4 mr-2" />}
                  {theme === 'dark' ? 'Thème clair' : 'Thème sombre'}
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem onSelect={() => setShowLanding(true)}>
                  Revenir à l’accueil
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </header>

        {/* Bannière démo calme — pleine largeur sans jamais être recouverte sur mobile */}
        {isDemo && (
          <div className="px-3 sm:px-5 pt-3 no-print">
            <div className="max-w-[1640px] mx-auto flex flex-wrap items-center justify-between gap-2 rounded-lg border border-primary/20 bg-accent/70 px-3.5 py-2 text-xs sm:text-sm text-foreground">
              <span>
                <strong>Démo {yearLabel}</strong> : données fictives avec horaire modèle. Rien n’est enregistré.
              </span>
              <Button
                variant="outline"
                size="sm"
                className="h-7 bg-card text-accent-foreground border-primary/25 hover:bg-accent font-semibold"
                onClick={exitDemo}
              >
                Quitter la démo
              </Button>
            </div>
          </div>
        )}

        {/* Zone contenu + rail d'outils desktop (68px uniquement sur lg+, zéro colonne morte en mobile!) */}
        <div className="flex-1 w-full max-w-[1680px] mx-auto px-3 sm:px-5 pt-3.5 pb-20 lg:pb-8 flex items-start gap-4">
          <main className="flex-1 min-w-0">{children}</main>

          {/* Rail d'outils droit Desktop uniquement (68px avec micro-libellés, zéro pulse) */}
          <aside
            aria-label="Panneau Outils"
            className="hidden lg:flex flex-col items-center gap-1.5 sticky top-[72px] w-[68px] shrink-0 rounded-xl border border-border bg-card p-1.5 shadow-xs no-print"
          >
            {[
              { tab: 'memo', label: 'Mémo', icon: FileText },
              { tab: 'prep', label: 'Rappels', icon: CheckSquare, count: pendingRemindersCount },
              { tab: 'ideas', label: 'Idées', icon: Lightbulb, count: doc?.ideas?.length || 0 },
            ].map((tool) => {
              const Icon = tool.icon;
              const active = toolsSheet.open && toolsSheet.tab === tool.tab;
              return (
                <button
                  key={tool.tab}
                  type="button"
                  onClick={() => openTools(tool.tab)}
                  className={`relative w-full rounded-lg py-2 px-1 flex flex-col items-center gap-1 transition-colors cursor-pointer ${
                    active
                      ? 'bg-accent text-accent-foreground'
                      : 'text-muted-foreground hover:bg-accent/70 hover:text-accent-foreground'
                  }`}
                >
                  <Icon className="size-4" />
                  <span className="text-[11px] font-semibold leading-none">{tool.label}</span>
                  {tool.count > 0 && tool.tab === 'prep' && (
                    <span className="absolute top-1 right-1.5 min-w-4 h-4 px-1 rounded-full bg-primary text-primary-foreground text-[10px] font-bold inline-flex items-center justify-center">
                      {tool.count}
                    </span>
                  )}
                </button>
              );
            })}
          </aside>
        </div>
      </div>

      {/* Barre de navigation inférieure Mobile (5 onglets accessibles au pouce, zéro scroll horizontal) */}
      <nav
        aria-label="Navigation mobile"
        className="lg:hidden fixed bottom-0 inset-x-0 z-30 bg-card/95 backdrop-blur border-t border-border px-1 py-1 grid grid-cols-5 gap-0.5 no-print"
      >
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = view === item.id;
          return (
            <button
              key={item.id}
              type="button"
              data-mobile-view={item.id}
              aria-current={active ? 'page' : undefined}
              onClick={() => setView(item.id)}
              className={`flex flex-col items-center justify-center gap-0.5 py-1.5 rounded-lg text-[11px] font-semibold transition-colors cursor-pointer ${
                active ? 'bg-accent text-primary' : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              <Icon className="size-4" />
              <span className="truncate max-w-full">{item.mobileLabel}</span>
            </button>
          );
        })}
      </nav>

      {/* Modales & tiroirs transverses */}
      <CommandSearch />
      <ToolsSheet />
      <SettingsDialog />
      <LessonDialog />
      <SubstitutionDialog />

      <Dialog open={Boolean(pendingImport)} onOpenChange={(open) => !open && setPendingImport(null)}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Ouvrir une sauvegarde</DialogTitle>
            <DialogDescription>
              {hasUserData
                ? `Remplacer les données actuelles par la sauvegarde « ${pendingImport?.doc.year.libelle} » ?`
                : `Ouvrir la sauvegarde « ${pendingImport?.doc.year.libelle} » ?`}
            </DialogDescription>
          </DialogHeader>
          {pendingImport && (
            <div className="space-y-3 text-sm">
              <div className="grid gap-2 rounded-lg border border-border bg-muted/40 p-3 sm:grid-cols-2">
                <div>
                  <p className="text-xs text-muted-foreground">Données actuelles · {doc.year.libelle}</p>
                  <p className="font-semibold">{doc.lessons.length} séance(s) · {doc.ideas.length} idée(s)</p>
                </div>
                <div>
                  <p className="text-xs text-muted-foreground">Fichier · {pendingImport.doc.year.libelle}</p>
                  <p className="font-semibold">{pendingImport.doc.lessons.length} séance(s) · {pendingImport.doc.ideas.length} idée(s)</p>
                </div>
              </div>
              {pendingImport.warnings.length > 0 && (
                <ul className="list-disc space-y-1 pl-5 text-xs text-muted-foreground">
                  {pendingImport.warnings.map((warning, index) => <li key={`${index}-${warning}`}>{warning}</li>)}
                </ul>
              )}
              <p className="text-xs text-muted-foreground">
                Ctrl+Z permet d’annuler l’import après ouverture.
                {pendingImport.handle && ' Enregistrer (.json) mettra à jour le fichier ouvert.'}
              </p>
            </div>
          )}
          <DialogFooter className="sm:flex-wrap">
            {hasUserData && (
              <Button type="button" variant="outline" onClick={() => void confirmImport(true)}>
                Enregistrer l’actuel puis ouvrir
              </Button>
            )}
            <Button type="button" variant="outline" onClick={() => setPendingImport(null)}>Annuler</Button>
            <Button type="button" onClick={() => void confirmImport(false)}>Ouvrir</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Toast sobre institutionnel */}
      {toastMsg && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-16 lg:bottom-5 left-1/2 -translate-x-1/2 z-50 rounded-lg border border-border border-l-4 border-l-primary bg-card px-4 py-2.5 text-sm font-medium text-foreground shadow-lg max-w-[92vw]"
        >
          {toastMsg}
        </div>
      )}
    </div>
  );
}
