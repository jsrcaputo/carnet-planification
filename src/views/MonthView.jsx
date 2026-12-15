import React, { useMemo } from 'react';
import { CalendarDays, ChevronLeft, ChevronRight, Printer } from 'lucide-react';
import { usePlanif } from '@/context/PlanifContext';
import { entryOf } from '../../js/catalog.js';
import {
  addDays,
  addMonths,
  exceptionOn,
  formatDate,
  inYear,
  lessonIndex,
  monthGridStart,
  parseISO,
  todayISO,
} from '../../js/calendar.js';
import { EVAL_TAG } from '../../js/storage.js';
import { isBlankLesson } from '../../js/moves.js';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';

const WEEKDAYS = ['Lun', 'Mar', 'Mer', 'Jeu', 'Ven'];

export default function MonthView() {
  const {
    cat, doc, date, setDate, setView, activeGroupId, openLessonEditor,
    openSubstitution,
  } = usePlanif();
  const monthStart = `${date.slice(0, 7)}-01`;
  const monthNumber = parseISO(monthStart).getUTCMonth();
  const lastDay = addDays(addMonths(monthStart, 1), -1);
  const today = todayISO();
  const { byDate } = useMemo(() => lessonIndex(doc), [doc]);
  const weeks = [];
  for (let week = monthGridStart(monthStart); week <= lastDay; week = addDays(week, 7)) weeks.push(week);
  const termMarks = new Map();
  doc.year.terms.forEach((term, index) => {
    if (term.debut) termMarks.set(term.debut, `Début de l’étape ${index + 1}`);
    if (term.fin) termMarks.set(term.fin, `Fin de l’étape ${index + 1}`);
  });
  const dates = weeks.flatMap((week) => Array.from({ length: 5 }, (_, index) => addDays(week, index)))
    .filter((day) => parseISO(day).getUTCMonth() === monthNumber);

  const dayLessons = (day) => (byDate.get(day) || [])
    .filter((lesson) => !activeGroupId || !lesson.groupId || lesson.groupId === activeGroupId);
  const openDay = (day) => {
    setDate(day);
    setView('day');
  };
  const renderLessonButton = (lesson) => {
    const subject = entryOf(cat, doc, lesson.catalogId);
    const blank = isBlankLesson(lesson);
    return (
      <button
        key={lesson.id}
        type="button"
        onClick={() => openLessonEditor(lesson.id, lesson.date, lesson.slotId)}
        title={`${subject?.nom || 'Période'} · ${lesson.titre || 'À planifier…'}`}
        className={`flex w-full min-w-0 items-center gap-1.5 overflow-hidden rounded-[4px] border-l-[3px] bg-muted/45 px-1.5 py-0.5 text-left text-xs transition-colors hover:bg-accent/70 cursor-pointer ${
          lesson.statut === 'annulee' ? 'text-muted-foreground line-through' : 'text-foreground'
        } ${lesson.statut === 'faite' ? 'opacity-70' : ''}`}
        style={{ borderLeftColor: subject?.couleur || '#94a3b8' }}
      >
        <span className="max-w-[52%] shrink-0 truncate font-semibold text-muted-foreground">{subject?.nom || 'Libre'}</span>
        <span className="min-w-0 flex-1 truncate">{blank ? 'À planifier…' : lesson.titre || 'Séance sans titre'}</span>
      </button>
    );
  };

  const renderDayContents = (day, desktop = false) => {
    const exception = exceptionOn(doc, day);
    const lessons = dayLessons(day);
    const evaluations = lessons.filter((lesson) => lesson.tagIds.includes(EVAL_TAG) && lesson.statut !== 'annulee').length;
    const otherCount = Math.max(0, lessons.length - 4);
    return (
      <>
        {exception && (
          <div className={`my-1 rounded-md bg-muted px-2 py-1 text-xs text-muted-foreground ${desktop ? 'line-clamp-2' : ''}`}>
            {exception.type === 'conge' ? 'Congé' : 'Pédagogique'}{exception.titre ? ` · ${exception.titre}` : ''}
          </div>
        )}
        {termMarks.has(day) && (
          <Badge variant="outline" className="my-1 w-fit rounded-md text-[10px]">{termMarks.get(day)}</Badge>
        )}
        {evaluations > 0 && (
          <Badge variant="secondary" className="my-1 w-fit rounded-md bg-accent text-accent-foreground text-[10px]">
            {evaluations} évaluation{evaluations > 1 ? 's' : ''}
          </Badge>
        )}
        <div className="min-w-0 space-y-0.5">
          {lessons.slice(0, 4).map(renderLessonButton)}
          {otherCount > 0 && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-7 w-full justify-start px-2 text-xs font-medium text-primary"
              onClick={() => openDay(day)}
            >
              Voir {otherCount} autre{otherCount > 1 ? 's' : ''} séance{otherCount > 1 ? 's' : ''}
            </Button>
          )}
        </div>
      </>
    );
  };

  return (
    <div className="space-y-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <div className="inline-flex items-center gap-1">
            <Button
              type="button"
              variant="outline"
              size="icon"
              className="size-8 bg-card"
              aria-label="Mois précédent"
              onClick={() => setDate(addMonths(monthStart, -1))}
            ><ChevronLeft className="size-4" /></Button>
            <Button type="button" variant="outline" size="sm" className="h-8 bg-card" onClick={() => setDate(today)}>
              Aujourd’hui
            </Button>
            <Button
              type="button"
              variant="outline"
              size="icon"
              className="size-8 bg-card"
              aria-label="Mois suivant"
              onClick={() => setDate(addMonths(monthStart, 1))}
            ><ChevronRight className="size-4" /></Button>
          </div>
          <h1 className="flex items-center gap-1.5 text-lg font-extrabold capitalize tracking-tight">
            {formatDate(monthStart, { month: 'long', year: 'numeric' })}
            <CalendarDays className="size-4 text-primary" aria-hidden="true" />
          </h1>
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="h-8 bg-card gap-1.5"
          onClick={() => openSubstitution(date)}
        >
          <Printer className="size-3.5" />
          Suppléance
        </Button>
      </div>

      <div className="space-y-2 md:hidden" aria-label="Agenda du mois">
        {dates.map((day) => {
          const exception = exceptionOn(doc, day);
          const classes = exception
            ? 'border-border bg-muted/50'
            : 'border-border bg-card';
          return (
            <Card key={day} className={`gap-1.5 overflow-hidden p-2.5 shadow-xs ${classes}`}>
              <div className="flex min-w-0 items-center justify-between gap-2">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => openDay(day)}
                  className={`h-8 min-w-0 justify-start px-2 font-semibold capitalize ${day === today ? 'text-primary' : ''}`}
                >
                  {day === today && <span className="mr-1.5 size-2 shrink-0 rounded-full bg-primary" aria-hidden="true" />}
                  <span className="truncate">{formatDate(day, { weekday: 'long', day: 'numeric', month: 'long' })}</span>
                </Button>
                {!inYear(doc, day) && <span className="shrink-0 text-[10px] text-muted-foreground">hors année</span>}
              </div>
              {renderDayContents(day)}
            </Card>
          );
        })}
      </div>

      <Card className="hidden gap-0 overflow-hidden p-0 shadow-xs md:block">
        <div className="grid grid-cols-5 border-b border-border bg-muted/60">
          {WEEKDAYS.map((weekday) => (
            <div key={weekday} className="px-2 py-2 text-center text-xs font-bold text-muted-foreground">{weekday}</div>
          ))}
        </div>
        <div className="grid grid-cols-5">
          {weeks.flatMap((week) => Array.from({ length: 5 }, (_, index) => addDays(week, index))).map((day) => {
            const isCurrentMonth = parseISO(day).getUTCMonth() === monthNumber;
            const exception = exceptionOn(doc, day);
            return (
              <div
                key={day}
                className={`min-h-36 min-w-0 border-b border-r border-border p-2 ${
                  exception ? 'bg-muted/50' : 'bg-card'
                } ${!isCurrentMonth ? 'opacity-40' : ''}`}
              >
                <div className="mb-1 flex min-w-0 items-center justify-between gap-1">
                  <button
                    type="button"
                    onClick={() => openDay(day)}
                    aria-label={`Ouvrir ${formatDate(day, { weekday: 'long', day: 'numeric', month: 'long' })}`}
                    className={`inline-flex size-7 shrink-0 items-center justify-center rounded-full text-xs font-semibold transition-colors ${
                      day === today ? 'bg-primary text-primary-foreground' : 'text-foreground hover:bg-accent'
                    }`}
                  >
                    {parseISO(day).getUTCDate()}
                  </button>
                  {termMarks.has(day) && <span className="truncate text-[10px] text-muted-foreground">{termMarks.get(day)}</span>}
                </div>
                {renderDayContents(day, true)}
              </div>
            );
          })}
        </div>
      </Card>
    </div>
  );
}
