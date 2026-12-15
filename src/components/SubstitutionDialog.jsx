import React, { useEffect, useMemo, useState } from 'react';
import { CalendarRange, Copy, Printer } from 'lucide-react';
import { usePlanif } from '@/context/PlanifContext';
import { schoolDays } from '../../js/calendar.js';
import {
  multiSubstitutionHtml,
  projectSubstitution,
  printHtml,
  substitutionText,
} from '../../js/print.js';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { ScrollArea } from '@/components/ui/scroll-area';

export default function SubstitutionDialog() {
  const {
    cat,
    doc,
    activeGroupId,
    substitutionState,
    closeSubstitution,
    showToast,
  } = usePlanif();
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');

  useEffect(() => {
    if (!substitutionState.open) return;
    setStartDate(substitutionState.startDate);
    setEndDate(substitutionState.endDate);
  }, [substitutionState]);

  const days = useMemo(() => {
    if (!doc || !startDate || !endDate || endDate < startDate) return [];
    return schoolDays(doc, startDate, endDate);
  }, [doc, startDate, endDate]);
  const previewHtml = useMemo(() => (
    cat && doc && days.length
      ? multiSubstitutionHtml(doc, cat, startDate, endDate, {
        groupId: activeGroupId,
        includeAll: true,
      })
      : ''
  ), [cat, doc, days.length, startDate, endDate, activeGroupId]);

  const copyEmail = async () => {
    if (!days.length) return;
    const text = days
      .map((day) => substitutionText(projectSubstitution(doc, cat, day, {
        groupId: activeGroupId,
        includeAll: true,
      })))
      .join('\n\n────────────────────────\n\n');
    try {
      await navigator.clipboard.writeText(text);
      showToast(`Suppléance copiée pour ${days.length} jour${days.length > 1 ? 's' : ''}.`);
    } catch {
      showToast('Copie impossible dans ce navigateur.');
    }
  };

  const print = () => {
    if (!previewHtml) return;
    printHtml('sub', previewHtml);
  };

  return (
    <Dialog open={substitutionState.open} onOpenChange={(open) => !open && closeSubstitution()}>
      <DialogContent className="max-h-[94dvh] gap-0 overflow-hidden p-0 sm:max-w-4xl">
        <DialogHeader className="border-b border-border px-5 py-4">
          <div className="flex items-center gap-2">
            <CalendarRange className="size-5 text-primary" aria-hidden="true" />
            <DialogTitle>Préparer une suppléance</DialogTitle>
          </div>
          <DialogDescription>
            Sélectionnez les dates d’absence. Toutes les périodes actives sont incluses, avec les blocs fixes et la planification.
          </DialogDescription>
        </DialogHeader>

        <div className="grid gap-3 border-b border-border bg-muted/25 px-5 py-3 sm:grid-cols-2">
          <div className="space-y-1.5">
            <label htmlFor="substitution-start" className="text-xs font-semibold">Première date</label>
            <Input
              id="substitution-start"
              name="substitutionStartDate"
              type="date"
              min={doc?.year.debut}
              max={endDate || doc?.year.fin}
              value={startDate}
              onChange={(event) => setStartDate(event.target.value)}
            />
          </div>
          <div className="space-y-1.5">
            <label htmlFor="substitution-end" className="text-xs font-semibold">Dernière date</label>
            <Input
              id="substitution-end"
              name="substitutionEndDate"
              type="date"
              min={startDate || doc?.year.debut}
              max={doc?.year.fin}
              value={endDate}
              onChange={(event) => setEndDate(event.target.value)}
            />
          </div>
        </div>

        <ScrollArea className="h-[min(56dvh,650px)] bg-muted/40">
          <div className="p-4 sm:p-6">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
              <span className="font-semibold text-foreground">Aperçu avant impression</span>
              <span>{days.length ? `${days.length} journée${days.length > 1 ? 's' : ''} scolaire${days.length > 1 ? 's' : ''}` : 'Aucune journée scolaire dans cette plage'}</span>
            </div>
            {previewHtml ? (
              <div
                className="substitution-screen-preview"
                dangerouslySetInnerHTML={{ __html: previewHtml }}
              />
            ) : (
              <div className="rounded-lg border border-dashed border-input bg-card px-6 py-12 text-center text-sm text-muted-foreground">
                Choisissez une plage valide contenant au moins une journée scolaire.
              </div>
            )}
          </div>
        </ScrollArea>

        <DialogFooter className="flex-row justify-end gap-2 border-t border-border bg-card px-5 py-3">
          <Button type="button" variant="outline" disabled={!days.length} onClick={() => void copyEmail()}>
            <Copy className="size-4" /> Copier le courriel
          </Button>
          <Button type="button" disabled={!previewHtml} onClick={print}>
            <Printer className="size-4" /> Imprimer ({days.length})
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
