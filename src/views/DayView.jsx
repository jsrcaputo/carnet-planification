import React, { useEffect, useMemo, useState } from 'react';
import {
  CalendarDays,
  Check,
  ChevronLeft,
  ChevronRight,
  FileText,
  Lock,
  MoreHorizontal,
  Plus,
  Printer,
} from 'lucide-react';
import { usePlanif } from '@/context/PlanifContext';
import { entryOf } from '../../js/catalog.js';
import {
  addDays,
  exceptionOn,
  formatDate,
  isSchoolDay,
  lessonCells,
  lessonIndex,
  lessonsOn,
  mondayOf,
  periodById,
  schoolDays,
  templateCellForDate,
  templateRecurrenceBadge,
  todayISO,
} from '../../js/calendar.js';
import { markDayDone, createFollowUpLesson, isBlankLesson } from '../../js/moves.js';
import { EVAL_TAG } from '../../js/storage.js';
import {
  projectSubstitution,
  substitutionHtml,
  substitutionText,
  printHtml,
} from '../../js/print.js';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Switch } from '@/components/ui/switch';
import { Card } from '@/components/ui/card';

export default function DayView() {
  const {
    cat, doc, date, setDate, activeGroupId, commit, showToast,
    openLessonEditor, setToolsSheet,
  } = usePlanif();
  const [summaryOpen, setSummaryOpen] = useState(() => (
    typeof window === 'undefined' || !window.matchMedia('(max-width: 767px)').matches
  ));
  const [dayNote, setDayNote] = useState(doc.dayNotes?.[date] || '');
  const schoolDay = isSchoolDay(doc, date);
  const exception = exceptionOn(doc, date);
  const weekMemo = doc.weekMemos?.[mondayOf(date)] || '';
  const { byCell } = useMemo(() => lessonIndex(doc), [doc]);
  const periods = doc.timetable.periods || [];
  const lessonsToday = schoolDay
    ? lessonsOn(doc, date).filter((lesson) => !activeGroupId || !lesson.groupId || lesson.groupId === activeGroupId)
    : [];
  const activeLessons = lessonsToday.filter((lesson) => lesson.statut !== 'annulee');
  const includedCount = activeLessons.filter((lesson) => lesson.includeSubstitution).length;
  const evaluationCount = activeLessons.filter((lesson) => lesson.includeSubstitution && lesson.tagIds.includes(EVAL_TAG)).length;
  const today = todayISO();
  const nextSchoolDay = !schoolDay ? schoolDays(doc, addDays(date, 1))[0] || '' : '';

  useEffect(() => {
    setDayNote(doc.dayNotes?.[date] || '');
  }, [date]);

  const saveDayNote = () => {
    const value = dayNote.trim();
    if (value === (doc.dayNotes?.[date] || '')) return;
    commit((draft) => {
      draft.dayNotes ||= {};
      if (value) draft.dayNotes[date] = value;
      else delete draft.dayNotes[date];
    }, { undoLabel: 'note du jour' });
  };

  const printSubstitution = () => {
    printHtml('sub', substitutionHtml(projectSubstitution(doc, cat, date, { groupId: activeGroupId })));
  };

  const copySubstitution = async () => {
    const text = substitutionText(projectSubstitution(doc, cat, date, { groupId: activeGroupId }));
    try {
      await navigator.clipboard.writeText(text);
      showToast('Feuille de suppléance copiée, prête à coller dans un courriel.');
    } catch {
      showToast('Copie impossible dans ce navigateur.');
    }
  };

  const toggleDone = (lesson) => {
    commit((draft) => {
      const target = draft.lessons.find((item) => item.id === lesson.id);
      if (!target) return { ok: false, error: 'Séance introuvable.' };
      target.statut = target.statut === 'faite' ? 'planifiee' : 'faite';
      return { ok: true };
    }, { undoLabel: 'statut séance' });
  };

  const followUp = (lesson) => {
    const result = commit(
      (draft) => createFollowUpLesson(draft, lesson.id, { markDone: true }),
      { undoLabel: 'suite de séance' },
    );
    if (result?.ok) {
      showToast(`Séance marquée faite; suite planifiée le ${formatDate(result.cell.date, { weekday: 'short', day: 'numeric', month: 'short' })}.`);
    }
  };

  const toggleSubstitution = (lessonId, checked) => {
    commit((draft) => {
      const target = draft.lessons.find((item) => item.id === lessonId);
      if (!target) return { ok: false, error: 'Séance introuvable.' };
      target.includeSubstitution = checked;
      return { ok: true };
    }, { undoLabel: 'inclusion suppléance' });
  };

  const toggleMaterial = (key, checked) => {
    commit((draft) => {
      draft.prepDone ||= [];
      if (checked && !draft.prepDone.includes(key)) draft.prepDone.push(key);
      else if (!checked) draft.prepDone = draft.prepDone.filter((item) => item !== key);
    }, { undoLabel: 'matériel préparé' });
  };

  let periodNumber = 0;
  const rows = periods.map((period) => {
    if (period.type !== 'periode') {
      return (
        <div key={period.id} className="grid grid-cols-[62px_minmax(0,1fr)] items-center gap-2 rounded-md border border-border bg-muted/50 px-3 py-1.5 text-xs text-muted-foreground">
          <span className="num">{period.debut}–{period.fin}</span>
          <span className="text-center font-medium">{period.type === 'diner' ? 'Dîner' : 'Récréation'}</span>
        </div>
      );
    }
    periodNumber += 1;
    const lesson = byCell.get(`${date}|${period.id}`);
    if (lesson && lesson.slotId !== period.id) return null;
    const head = (
      <div className="w-[62px] shrink-0 text-xs text-muted-foreground">
        <strong className="block text-sm text-foreground">P{periodNumber}</strong>
        <span className="num">{period.debut}–{period.fin}</span>
      </div>
    );

    if (lesson) {
      const subject = entryOf(cat, doc, lesson.catalogId);
      const blank = isBlankLesson(lesson);
      const coveredPeriod = periodById(doc, lessonCells(doc, lesson).at(-1));
      const prepDone = new Set(doc.prepDone || []);
      return (
        <div
          key={period.id}
          className={`grid grid-cols-[62px_minmax(0,1fr)] gap-2 rounded-xl border border-border bg-card p-3 shadow-xs ${
            lesson.statut === 'annulee' ? 'opacity-65' : ''
          }`}
          style={{ '--c': subject?.couleur || '#64748b' }}
        >
          <div className="flex items-start">{lesson.span === 2 ? (
            <div className="w-[62px] shrink-0 text-xs text-muted-foreground">
              <strong className="block text-sm text-foreground">P{periodNumber}–{periodNumber + 1}</strong>
              <span className="num">{period.debut}–{coveredPeriod?.fin || period.fin}</span>
            </div>
          ) : head}</div>
          <div className="min-w-0">
            <button
              type="button"
              onClick={() => openLessonEditor(lesson.id, date, period.id)}
              className={`w-full min-w-0 rounded-lg text-left ${blank ? 'lesson-card-blank p-3' : 'lesson-card-surface p-3'}`}
            >
              <span className="flex min-w-0 items-center gap-1.5 text-xs font-bold uppercase subject-ink">
                {!blank && <span className="size-2 shrink-0 rounded-full bg-current" />}
                <span className="truncate">{subject?.nom || 'Période libre'}</span>
                {lesson.locked && <Lock className="size-3.5 shrink-0" />}
                {lesson.statut === 'annulee' && <Badge variant="outline" className="ml-auto rounded-md text-[10px]">Annulée</Badge>}
              </span>
              <span className="mt-1 block text-sm font-semibold">
                {blank ? <span className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground"><Plus className="size-3.5 text-primary" />À planifier…</span> : lesson.titre || 'Séance sans titre'}
              </span>
              {lesson.notes && !blank && <span className="mt-1 block whitespace-pre-line text-xs text-muted-foreground">{lesson.notes}</span>}
            </button>

            {lesson.materiel.length > 0 && !blank && (
              <div className="mt-2 space-y-1">
                {lesson.materiel.map((item, index) => {
                  const key = `${lesson.id}|${item}`;
                  const id = `day-material-${lesson.id}-${index}`;
                  return (
                    <label key={id} htmlFor={id} className="flex items-center gap-2 text-xs text-muted-foreground">
                      <input
                        id={id}
                        name={`dayMaterial_${lesson.id}_${index}`}
                        type="checkbox"
                        checked={prepDone.has(key)}
                        onChange={(event) => toggleMaterial(key, event.target.checked)}
                        className="size-3.5 accent-primary"
                      />
                      <span className={prepDone.has(key) ? 'line-through' : ''}>{item}</span>
                    </label>
                  );
                })}
              </div>
            )}

            {!blank && (
              <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className={`h-8 gap-1.5 ${
                    lesson.statut === 'faite'
                      ? 'bg-emerald-50 text-emerald-700 border-emerald-300 hover:bg-emerald-100 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800'
                      : 'bg-card'
                  }`}
                  aria-pressed={lesson.statut === 'faite'}
                  onClick={() => toggleDone(lesson)}
                >
                  <Check className="size-3.5" />
                  {lesson.statut === 'faite' ? 'Faite' : 'Marquer faite'}
                </Button>
                <div className="flex items-center gap-2">
                  <label htmlFor={`day-sub-${lesson.id}`} className="text-xs font-medium text-muted-foreground">Suppléance</label>
                  <Switch
                    id={`day-sub-${lesson.id}`}
                    name={`daySubstitution_${lesson.id}`}
                    checked={Boolean(lesson.includeSubstitution)}
                    onCheckedChange={(checked) => toggleSubstitution(lesson.id, checked)}
                    aria-label={`Inclure ${lesson.titre || subject?.nom || 'la séance'} en suppléance`}
                  />
                </div>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button type="button" variant="ghost" size="icon" className="size-8" aria-label="Actions de la séance">
                      <MoreHorizontal className="size-4" />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    <DropdownMenuItem disabled={lesson.statut === 'annulee'} onSelect={() => followUp(lesson)}>
                      Suite…
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      disabled={lesson.locked}
                      onSelect={() => openLessonEditor(lesson.id, date, period.id, { action: 'report' })}
                    >Reporter</DropdownMenuItem>
                    <DropdownMenuItem onSelect={() => openLessonEditor(lesson.id, date, period.id)}>
                      Modifier
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>
            )}
          </div>
        </div>
      );
    }

    const template = templateCellForDate(doc, date, period.id);
    if (template?.locked) {
      const subject = entryOf(cat, doc, template.catalogId);
      const recurrence = templateRecurrenceBadge(doc, template, date);
      return (
        <div key={period.id} className="grid grid-cols-[62px_minmax(0,1fr)] items-center gap-2">
          {head}
          <div className="lesson-fixed-surface flex min-w-0 items-center gap-2 rounded-lg px-3 py-2 text-sm">
            <Lock className="size-4 shrink-0 subject-ink" />
            <span className="truncate font-semibold">{subject?.nom || 'Bloc verrouillé'}</span>
            {template.note && <span className="truncate text-xs text-muted-foreground">{template.note}</span>}
            {recurrence && <span className="shrink-0 text-xs text-muted-foreground">{recurrence}</span>}
          </div>
        </div>
      );
    }

    return (
      <div key={period.id} className="grid grid-cols-[62px_minmax(0,1fr)] items-center gap-2">
        {head}
        <button
          type="button"
          onClick={() => openLessonEditor(null, date, period.id)}
          className="lesson-card-blank flex min-h-14 min-w-0 items-center gap-2 rounded-lg px-3 py-2 text-left text-sm text-muted-foreground"
        >
          <Plus className="size-4 shrink-0 text-primary" />
          <span className="truncate">À planifier…{template?.catalogId ? ` ${entryOf(cat, doc, template.catalogId)?.nom || ''}` : ''}</span>
        </button>
      </div>
    );
  });

  return (
    <div className="space-y-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 flex-wrap items-center gap-1.5">
          <div className="inline-flex items-center gap-1">
            <Button type="button" variant="outline" size="icon" className="size-8 bg-card" aria-label="Jour précédent" onClick={() => setDate(addDays(date, -1))}>
              <ChevronLeft className="size-4" />
            </Button>
            <Button type="button" variant="outline" size="sm" className="h-8 bg-card" onClick={() => setDate(today)}>Aujourd’hui</Button>
            <Button type="button" variant="outline" size="icon" className="size-8 bg-card" aria-label="Jour suivant" onClick={() => setDate(addDays(date, 1))}>
              <ChevronRight className="size-4" />
            </Button>
          </div>
          <h1 className="ml-1 text-base font-extrabold capitalize tracking-tight sm:text-lg">
            {formatDate(date, { weekday: 'long', day: 'numeric', month: 'long' })}
          </h1>
          {date === today && (
            <Badge variant="secondary" className="rounded-md bg-accent text-accent-foreground border border-primary/20 font-bold">
              Aujourd’hui
            </Badge>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <Button type="button" className="h-8" disabled={!schoolDay} onClick={printSubstitution}>
            <Printer className="size-4" />
            <span className="hidden sm:inline">Imprimer suppléance</span>
            <span className="sm:hidden">Imprimer</span>
          </Button>
          <Button type="button" variant="outline" className="h-8" disabled={!schoolDay} onClick={() => void copySubstitution()}>
            <FileText className="size-4" />
            <span className="hidden sm:inline">Copier courriel</span>
            <span className="sm:hidden">Courriel</span>
          </Button>
        </div>
      </div>

      <Collapsible open={summaryOpen} onOpenChange={setSummaryOpen} className="rounded-lg border border-border bg-card shadow-xs">
        <div className="flex min-w-0 items-center gap-2 p-2.5">
          <CollapsibleTrigger asChild>
            <Button type="button" variant="ghost" className="h-auto min-w-0 flex-1 justify-start gap-2 px-1.5 py-1.5 text-left">
              <CalendarDays className="size-4 shrink-0 text-primary" />
              <span className="min-w-0 flex-1 truncate text-sm font-semibold">
                Suppléance {includedCount}/{activeLessons.length}
                {!doc.substitutionBlock?.trim() && <span className="ml-1.5 text-xs font-normal text-amber-700 dark:text-amber-300">· bloc fixe à compléter</span>}
              </span>
              <span className="text-xs text-muted-foreground">{summaryOpen ? 'Masquer' : 'Détails'}</span>
            </Button>
          </CollapsibleTrigger>
        </div>
        <CollapsibleContent className="space-y-3 border-t border-border p-3">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="text-muted-foreground">
              {evaluationCount} évaluation{evaluationCount !== 1 ? 's' : ''} incluse{evaluationCount !== 1 ? 's' : ''}
              {doc.substitutionBlock?.trim() ? ' · Bloc fixe prêt' : ' · Bloc fixe vide'}
            </span>
            <Button type="button" variant="link" size="sm" className="h-auto p-0" onClick={() => setToolsSheet({ open: true, tab: 'memo' })}>
              <FileText className="size-3.5" /> Mémo semaine
            </Button>
          </div>
          {weekMemo ? (
            <p className="rounded-md bg-muted/50 px-3 py-2 text-sm whitespace-pre-wrap">
              <strong className="mr-1 text-xs">Mémo semaine :</strong>{weekMemo}
            </p>
          ) : (
            <p className="text-xs text-muted-foreground">Aucun mémo pour cette semaine.</p>
          )}
          <div className="space-y-1.5">
            <label htmlFor="day-note" className="text-xs font-semibold">Note du jour</label>
            <input
              id="day-note"
              name="dayNote"
              type="text"
              value={dayNote}
              onChange={(event) => setDayNote(event.target.value)}
              onBlur={saveDayNote}
              placeholder="Sortie, photo scolaire, surveillance…"
              className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50"
            />
          </div>
        </CollapsibleContent>
      </Collapsible>

      {!schoolDay && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-muted/60 p-3 text-sm">
          <span>{exception ? `${exception.type === 'conge' ? 'Congé' : 'Journée pédagogique'}${exception.titre ? ` · ${exception.titre}` : ''}` : 'Aucune classe prévue pour cette journée.'}</span>
          {nextSchoolDay && <Button type="button" variant="outline" size="sm" onClick={() => setDate(nextSchoolDay)}>Prochain jour</Button>}
        </div>
      )}

      <Card className="gap-2.5 p-2.5 shadow-xs">
        {schoolDay ? rows : <p className="p-3 text-center text-sm text-muted-foreground">Les périodes de la journée sont masquées pour cette date non scolaire.</p>}
      </Card>

      {activeLessons.some((lesson) => lesson.statut === 'planifiee' && !isBlankLesson(lesson)) && (
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => {
            const result = commit((draft) => markDayDone(draft, date, activeGroupId), { undoLabel: 'journée marquée faite' });
            if (result?.count) showToast(`${result.count} séance(s) marquée(s) faite(s).`);
          }}
        >
          <Check className="size-4" /> Marquer la journée faite
        </Button>
      )}
    </div>
  );
}
