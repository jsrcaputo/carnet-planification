import React from 'react';
import { TooltipProvider } from '@/components/ui/tooltip';
import { PlanifProvider, usePlanif } from '@/context/PlanifContext';
import Landing from '@/components/Landing';
import AppShell from '@/components/AppShell';
import WeekView from '@/views/WeekView';
import AnnualView from '@/views/AnnualView';
import DashboardView from '@/views/DashboardView';
import MonthView from '@/views/MonthView';
import DayView from '@/views/DayView';
import AccountDialog from '@/components/AccountDialog';

function ViewRouter() {
  const { view } = usePlanif();
  if (view === 'dashboard') return <DashboardView />;
  if (view === 'week') return <WeekView />;
  if (view === 'year') return <AnnualView />;
  if (view === 'month') return <MonthView />;
  if (view === 'day') return <DayView />;
  return <DashboardView />;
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

  return (
    <>
      {showLanding ? <Landing /> : (
        <AppShell>
          <ViewRouter />
        </AppShell>
      )}
      <AccountDialog />
    </>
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
