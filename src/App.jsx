import React from 'react';
import { ArrowRight, CheckCircle2 } from 'lucide-react';
import { TooltipProvider } from '@/components/ui/tooltip';
import { PlanifProvider, usePlanif } from '@/context/PlanifContext';
import Landing from '@/components/Landing';
import AppShell from '@/components/AppShell';
import WeekView from '@/views/WeekView';
import AnnualView from '@/views/AnnualView';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';

const UPCOMING_VIEWS = {
  dashboard: {
    title: 'Tableau de bord',
    phase: 'Étape 3',
    desc: 'Bandeau de synthèse PDA + tableau structuré (@shadcn/table) des notions vues et acquises.',
  },
  year: {
    title: 'Planification annuelle (Planificateur & Suivi PDA)',
    phase: 'Étape 2',
    desc: 'Tableau 3 étapes avec Collapsible Bulletin (zéro warning <summary>), filtre Select mobile et matrice Suivi PDA unifiée.',
  },
  month: {
    title: 'Vue mensuelle',
    phase: 'Étape 3',
    desc: 'Grille calendrier apaisée (desktop) et agenda pleine largeur sans colonne morte (mobile).',
  },
  day: {
    title: 'Vue quotidienne',
    phase: 'Étape 3',
    desc: 'En-tête compact Collapsible (P1 visible immédiatement sur mobile) et actions de période simplifiées.',
  },
};

function ViewRouter() {
  const { view, setView, doc } = usePlanif();
  if (view === 'week') return <WeekView />;
  if (view === 'year') return <AnnualView />;

  const info = UPCOMING_VIEWS[view] || UPCOMING_VIEWS.year;
  return (
    <Card className="max-w-2xl shadow-xs">
      <CardHeader>
        <div className="flex items-center gap-2 mb-1">
          <Badge variant="secondary" className="rounded-md bg-accent text-accent-foreground border border-primary/20">
            {info.phase} de la refonte shadcn/ui
          </Badge>
          <Badge variant="outline" className="rounded-md num">
            {doc?.lessons?.length || 0} séances chargées
          </Badge>
        </div>
        <CardTitle className="text-xl font-extrabold">{info.title}</CardTitle>
        <CardDescription className="text-sm leading-relaxed">{info.desc}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="rounded-lg border border-border bg-muted/60 p-3.5 text-sm text-muted-foreground flex items-start gap-2.5">
          <CheckCircle2 className="size-4 text-primary shrink-0 mt-0.5" />
          <span>
            Le socle Vite + React + Tailwind + 21 composants <code className="text-foreground font-semibold">shadcn/ui</code> et l’enveloppe Desktop/Mobile sont actifs et connectés à votre moteur métier existant (<code className="text-foreground">js/*.js</code>).
          </span>
        </div>
        <Button onClick={() => setView('week')} className="gap-1.5">
          Voir la vue Hebdomadaire active
          <ArrowRight className="size-4" />
        </Button>
      </CardContent>
    </Card>
  );
}

function PlanifRoot() {
  const { doc, showLanding, bootError } = usePlanif();

  if (!doc && !bootError) {
    return (
      <div className="min-h-dvh flex items-center justify-center bg-background text-sm text-muted-foreground">
        Chargement du catalogue pédagogique…
      </div>
    );
  }

  if (showLanding) return <Landing />;

  return (
    <AppShell>
      <ViewRouter />
    </AppShell>
  );
}

export default function App() {
  return (
    <TooltipProvider delayDuration={200}>
      <PlanifProvider>
        <PlanifRoot />
      </PlanifProvider>
    </TooltipProvider>
  );
}
