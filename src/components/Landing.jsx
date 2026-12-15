import React from 'react';
import { ArrowRight, CalendarDays, Cloud, Info, Sparkles } from 'lucide-react';
import { usePlanif } from '@/context/PlanifContext';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';

const MINI_WEEK = [
  { day: 'L', slots: ['primary', 'accent', 'primary', 'empty'] },
  { day: 'M', slots: ['accent', 'primary', 'empty', 'primary'], active: true },
  { day: 'M', slots: ['primary', 'primary', 'accent', 'empty'] },
  { day: 'J', slots: ['accent', 'empty', 'primary', 'accent'] },
  { day: 'V', slots: ['primary', 'empty', 'accent', 'empty'] },
];

export default function Landing() {
  const { cat, doc, bootError, enterLocal, enterDemo, skipNextTime, toggleSkipNextTime, showToast } = usePlanif();
  const yearLabel = doc?.year?.libelle || '2026-2027';

  return (
    <div className="min-h-dvh flex flex-col bg-background text-foreground">
      {/* Header institutionnel — 1 ligne propre sur Desktop ET Mobile */}
      <header className="w-full max-w-5xl mx-auto px-4 sm:px-6 pt-5 pb-3 flex items-center justify-between gap-3">
        <div className="flex flex-col min-w-0">
          <div className="flex items-center gap-2.5">
            <span className="text-xl sm:text-2xl font-extrabold tracking-tight whitespace-nowrap text-foreground">
              Ma planif
            </span>
            <Badge
              variant="secondary"
              className="rounded-md bg-accent text-accent-foreground border border-primary/20 font-bold text-xs num shrink-0"
            >
              {yearLabel}
            </Badge>
          </div>
          <span className="text-xs text-muted-foreground">Un outil de Carnet de notes</span>
        </div>

        {/* Navigation Desktop */}
        <nav className="hidden sm:flex items-center gap-1" aria-label="Informations">
          <Button variant="ghost" size="sm" onClick={() => showToast('Ma planif — planification scolaire primaire & préscolaire (Québec).')}>
            À propos
          </Button>
          <Button variant="ghost" size="sm" onClick={() => showToast('Basé sur la Progression des apprentissages (PDA) du MEQ.')}>
            Sources pédagogiques
          </Button>
          <Button variant="ghost" size="sm" asChild>
            <a href="confidentialite.html" target="_blank" rel="noopener noreferrer">
              Confidentialité
            </a>
          </Button>
        </nav>

        {/* Navigation Mobile compacte (évite l'empilement qui cassait le logo) */}
        <div className="sm:hidden">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="outline" size="sm" className="gap-1.5 bg-card">
                <Info className="size-4" />
                Infos
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onSelect={() => showToast('Ma planif — planification scolaire primaire & préscolaire (Québec).')}>
                À propos
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => showToast('Basé sur la Progression des apprentissages (PDA) du MEQ.')}>
                Sources pédagogiques
              </DropdownMenuItem>
              <DropdownMenuItem asChild>
                <a href="confidentialite.html" target="_blank" rel="noopener noreferrer">
                  Confidentialité
                </a>
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </header>

      {/* Contenu principal centré */}
      <main className="flex-1 w-full max-w-4xl mx-auto px-4 sm:px-6 py-6 sm:py-12 flex flex-col justify-center gap-7">
        {/* Hero */}
        <section className="grid grid-cols-1 md:grid-cols-[1.25fr_1fr] items-center gap-6 md:gap-10">
          <div className="space-y-3">
            <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight text-foreground leading-[1.12]">
              Planifiez votre année scolaire
            </h1>
            <p className="text-sm sm:text-base text-muted-foreground leading-relaxed max-w-xl">
              Horaire, notions du programme et suivi annuel réunis au même endroit. Prenez le contrôle de votre planif.
            </p>
          </div>

          {/* Mini-semaine décorative (desktop / tablette) */}
          <div
            aria-hidden="true"
            className="hidden md:grid grid-cols-5 gap-2 p-3.5 rounded-2xl bg-card border border-border shadow-sm"
          >
            {MINI_WEEK.map((col, idx) => (
              <div
                key={idx}
                className={`flex flex-col gap-1.5 p-1.5 rounded-lg ${
                  col.active ? 'bg-accent/60 ring-1 ring-primary/25' : ''
                }`}
              >
                <span
                  className={`text-[11px] font-bold text-center ${
                    col.active ? 'text-primary' : 'text-muted-foreground'
                  }`}
                >
                  {col.day}
                </span>
                {col.slots.map((slot, sIdx) => (
                  <span
                    key={sIdx}
                    className={`h-5 rounded-[5px] border ${
                      slot === 'primary'
                        ? 'bg-primary/12 border-primary/30'
                        : slot === 'accent'
                          ? 'bg-sky-500/12 border-sky-500/30'
                          : 'bg-muted/60 border-dashed border-input'
                    }`}
                  />
                ))}
              </div>
            ))}
          </div>
        </section>

        {bootError && (
          <div className="rounded-lg border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm text-destructive">
            {bootError}
          </div>
        )}

        {/* Cartes de mode — hauteurs alignées, pieds alignés, hiérarchie CTA claire */}
        <section className="grid grid-cols-1 md:grid-cols-2 gap-4 sm:gap-5 items-stretch">
          <Card className="flex flex-col border-primary/30 shadow-sm bg-card">
            <CardHeader className="pb-3">
              <div className="flex items-center gap-2.5 mb-2">
                <span className="size-9 rounded-lg bg-accent text-primary inline-flex items-center justify-center border border-primary/15">
                  <Cloud className="size-4" />
                </span>
                <Badge variant="secondary" className="rounded-md bg-accent text-accent-foreground border border-primary/20 font-semibold">
                  Synchronisé
                </Badge>
              </div>
              <CardTitle className="text-lg font-bold">Avec un compte</CardTitle>
              <CardDescription className="text-sm leading-relaxed">
                Envie d’accéder à votre planification où que vous soyez ? Connectez-vous pour synchroniser vos données sur tous vos appareils.
              </CardDescription>
            </CardHeader>
            <CardContent className="flex-1" />
            <CardFooter className="flex flex-wrap items-center gap-2.5 pt-2">
              <Button
                className="shadow-xs"
                onClick={() => {
                  showToast('Dialogue de connexion cloud prévu à l’étape 3 — ouverture en mode local.');
                  enterLocal();
                }}
              >
                Se connecter
              </Button>
              <Button
                variant="ghost"
                size="sm"
                className="text-primary hover:text-primary hover:bg-accent"
                onClick={() => {
                  showToast('Création de compte cloud prévue à l’étape 3 — ouverture en mode local.');
                  enterLocal();
                }}
              >
                Créer un compte par courriel
              </Button>
            </CardFooter>
          </Card>

          <Card className="flex flex-col shadow-sm bg-card">
            <CardHeader className="pb-3">
              <div className="flex items-center gap-2.5 mb-2">
                <span className="size-9 rounded-lg bg-secondary text-muted-foreground inline-flex items-center justify-center border border-border">
                  <CalendarDays className="size-4" />
                </span>
                <Badge variant="outline" className="rounded-md text-muted-foreground font-medium">
                  Sur cet appareil · Hors ligne
                </Badge>
              </div>
              <CardTitle className="text-lg font-bold">Sans compte</CardTitle>
              <CardDescription className="text-sm leading-relaxed">
                Envie de travailler simplement sur cet appareil, même sans Internet ? Vos données restent ici et vous pourrez enregistrer une copie en fichier à tout moment.
              </CardDescription>
            </CardHeader>
            <CardContent className="flex-1" />
            <CardFooter className="pt-2">
              <Button variant="outline" className="bg-card shadow-xs gap-1.5" onClick={enterLocal} disabled={!cat}>
                Commencer sans compte
                <ArrowRight className="size-4" />
              </Button>
            </CardFooter>
          </Card>
        </section>

        {/* Barre utilitaire inférieure */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
          <div className="flex items-center gap-2.5">
            <Checkbox
              id="landing-skip"
              name="landingSkip"
              checked={skipNextTime}
              onCheckedChange={toggleSkipNextTime}
            />
            <label htmlFor="landing-skip" className="text-sm text-muted-foreground cursor-pointer select-none">
              Ouvrir directement ma planification la prochaine fois
            </label>
          </div>

          <Button
            id="btnLandingDemo"
            variant="outline"
            size="sm"
            className="bg-card shadow-xs gap-1.5 self-start sm:self-auto"
            onClick={enterDemo}
            disabled={!cat}
          >
            <Sparkles className="size-3.5 text-primary" />
            Explorer la démonstration
            <ArrowRight className="size-3.5" />
          </Button>
        </div>
      </main>

      <footer className="w-full max-w-5xl mx-auto px-4 sm:px-6 py-4 text-center text-xs text-muted-foreground border-t border-border/60">
        Préscolaire, primaire et accueil · Avec compte synchronisé ou sans compte sur cet appareil · Aucune donnée personnelle d’élève.
      </footer>
    </div>
  );
}
