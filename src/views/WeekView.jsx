import React, { useMemo, useState } from 'react';
import {
  Calendar,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Lock,
  MoreHorizontal,
  Plus,
  LayoutGrid,
  Copy,
  Printer,
} from 'lucide-react';
import { usePlanif } from '@/context/PlanifContext';
import { entryOf } from '../../js/catalog.js';
import {
  mondayOf,
  weekDates,
  addDays,
  formatDate,
  isSchoolDay,
  exceptionOn,
  templateCellForDate,
  lessonIndex,
  lessonCells,
  termWeekInfo,
  todayISO,
} from '../../js/calendar.js';
import { applyTemplate, duplicateWeek, isBlankLesson } from '../../js/moves.js';
import { EVAL_TAG } from '../../js/storage.js';
import { printHtml, projectWeek, weekHtml } from '../../js/print.js';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Card } from '@/components/ui/card';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';

export default function WeekView() {
  const {
    cat, doc, date, setDate, setView, activeGroupId, commit, showToast,
    openLessonEditor, openSubstitution,
  } = usePlanif();
  const monday = mondayOf(date);
  const days = useMemo(() => weekDates(monday), [monday]);
  const today = todayISO();
  const [mobileDay, setMobileDay] = useState(() => (days.includes(date) ? date : days[0]));
  const [actionDialog, setActionDialog] = useState('');
  const [targetDate, setTargetDate] = useState(addDays(monday, 7));

  const activeMobileDay = days.includes(mobileDay) ? mobileDay : days[0];
  const rows = doc?.timetable?.periods || [];
  const { byCell } = useMemo(() => lessonIndex(doc), [doc]);
  const termInfo = useMemo(() => termWeekInfo(doc, monday), [doc, monday]);

  const toggleLessonDone = (lessonId, e) => {
    e.stopPropagation();
    commit((d) => {
      const target = d.lessons.find((l) => l.id === lessonId);
      if (target) target.statut = target.statut === 'faite' ? 'planifiee' : 'faite';
    }, { undoLabel: 'statut séance' });
  };

  const fillWeek = () => {
    const result = commit((draft) => applyTemplate(draft, monday, addDays(monday, 4)), {
      undoLabel: 'semaine remplie (horaire-type)',
    });
    if (result?.ok) {
      showToast(result.created
        ? `${result.created} séance(s) créée(s).`
        : "Rien à créer pour cette semaine : définissez l’horaire-type ou les cases sont déjà remplies.");
      setActionDialog('');
    }
  };

  const copyWeek = () => {
    const destinationMonday = mondayOf(targetDate);
    const result = commit((draft) => duplicateWeek(draft, monday, destinationMonday), {
      undoLabel: 'duplication de semaine',
    });
    if (result?.ok) {
      showToast(`${result.created} séance(s) copiée(s)${result.skipped ? `, ${result.skipped} ignorée(s) (case occupée ou bloquée)` : ''}.`);
      setActionDialog('');
    }
  };

  const printCurrentWeek = () => {
    const title = `Semaine du ${formatDate(monday, { day: 'numeric', month: 'long', year: 'numeric' })}`;
    printHtml(
      'week',
      weekHtml(
        doc,
        cat,
        projectWeek(doc, cat, monday, activeGroupId),
        title,
        doc.weekMemos?.[monday] || '',
        { groupId: activeGroupId },
      ),
    );
  };

  let periodNum = 0;

  return (
    <div className="space-y-3.5">
      {/* Barre contextuelle de vue */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center gap-1">
            <Button
              variant="outline"
              size="icon"
              className="size-8 bg-card"
              aria-label="Semaine précédente"
              onClick={() => setDate(addDays(monday, -7))}
            >
              <ChevronLeft className="size-4" />
            </Button>
            <Button
              variant="outline"
              size="sm"
              className="h-8 bg-card text-xs font-semibold"
              onClick={() => setDate(today)}
            >
              Aujourd’hui
            </Button>
            <Button
              variant="outline"
              size="icon"
              className="size-8 bg-card"
              aria-label="Semaine suivante"
              onClick={() => setDate(addDays(monday, 7))}
            >
              <ChevronRight className="size-4" />
            </Button>
          </div>

          <h1 className="text-base sm:text-lg font-extrabold tracking-tight text-foreground inline-flex items-center gap-1.5">
            <span>Semaine du {formatDate(monday, { day: 'numeric', month: 'long' })}</span>
            <Calendar className="size-4 text-primary/75" aria-hidden="true" />
          </h1>

          {termInfo && (
            <Badge variant="outline" className="rounded-md bg-card text-muted-foreground font-semibold text-xs num">
              Étape {termInfo.termIndex} — Sem. {termInfo.week}/{termInfo.total}
            </Badge>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-end gap-2">
          <Button
            variant="outline"
            size="sm"
            className="h-8 bg-card gap-1.5 text-xs font-semibold"
            onClick={() => openSubstitution(monday, addDays(monday, 4))}
          >
            <Printer className="size-3.5 text-muted-foreground" />
            Suppléance
          </Button>
          <Button
            variant="outline"
            size="sm"
            className="h-8 bg-card gap-1.5 text-xs font-semibold"
            onClick={() => setActionDialog('fill')}
          >
            <LayoutGrid className="size-3.5 text-primary" />
            Remplir semaine
          </Button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="outline" size="sm" className="h-8 bg-card gap-1 text-xs font-semibold">
                Plus d’actions
                <ChevronDown className="size-3.5 text-muted-foreground" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onSelect={() => {
                setTargetDate(addDays(monday, 7));
                setActionDialog('duplicate');
              }}>
                <Copy className="size-4 mr-2" />
                Dupliquer la semaine
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={printCurrentWeek}>
                <Printer className="size-4 mr-2" />
                Imprimer
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>

      {/* MOBILE (390px) : ToggleGroup 5 colonnes égales — ZÉRO troncature, ZÉRO scroll horizontal */}
      <div className="md:hidden space-y-3">
        <ToggleGroup
          type="single"
          value={activeMobileDay}
          onValueChange={(v) => v && setMobileDay(v)}
          className="grid grid-cols-5 w-full gap-1 bg-card p-1 rounded-xl border border-border shadow-xs"
        >
          {days.map((d) => {
            const isToday = d === today;
            return (
              <ToggleGroupItem
                key={d}
                value={d}
                className="flex flex-col h-auto py-1.5 px-1 rounded-lg text-xs font-semibold data-[state=on]:bg-primary data-[state=on]:text-primary-foreground"
              >
                <span className="capitalize text-[11px] opacity-85">
                  {formatDate(d, { weekday: 'short' }).replace('.', '')}
                </span>
                <span className={`num text-xs font-bold ${isToday ? 'underline underline-offset-2' : ''}`}>
                  {formatDate(d, { day: 'numeric' })}
                </span>
              </ToggleGroupItem>
            );
          })}
        </ToggleGroup>

        <div className="space-y-2.5">
          {rows.map((p) => {
            if (p.type !== 'periode') {
              return (
                <div
                  key={p.id}
                  className="rounded-lg border border-border bg-muted/70 px-3 py-1.5 text-xs font-semibold text-muted-foreground text-center num"
                >
                  {p.type === 'diner' ? 'Dîner' : 'Récréation'} · {p.debut}–{p.fin}
                </div>
              );
            }
            const lesson = byCell.get(`${activeMobileDay}|${p.id}`);
            const tpl = templateCellForDate(doc, activeMobileDay, p.id);
            const entry = lesson?.catalogId
              ? entryOf(cat, doc, lesson.catalogId)
              : tpl?.catalogId
                ? entryOf(cat, doc, tpl.catalogId)
                : null;

            if (!lesson && tpl?.locked) {
              return (
                <div
                  key={p.id}
                  style={{ '--c': entry?.couleur || '#64748b' }}
                  className="lesson-fixed-surface rounded-xl p-3 flex items-center gap-3"
                >
                  <div className="w-14 shrink-0 text-xs text-muted-foreground num">
                    <div className="font-bold text-foreground">{p.id.toUpperCase()}</div>
                    <div>{p.debut}</div>
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-1.5 font-semibold text-sm text-foreground">
                      <Lock className="size-3.5 subject-ink shrink-0" />
                      <span className="truncate">{entry?.nom || 'Bloc verrouillé'}</span>
                    </div>
                    {tpl.note && <p className="text-xs text-muted-foreground mt-0.5">{tpl.note}</p>}
                  </div>
                </div>
              );
            }

            const blank = !lesson || isBlankLesson(lesson);
            const done = lesson?.statut === 'faite';
            const lessonTags = (lesson?.tagIds || [])
              .map((id) => doc.tagDefs.find((t) => t.id === id))
              .filter(Boolean);
            const linkedSubjects = (lesson?.linkedCatalogIds || [])
              .map((id) => entryOf(cat, doc, id))
              .filter(Boolean);

            return (
              <div
                key={p.id}
                style={{ '--c': entry?.couleur || '#4338ca' }}
                onClick={() => openLessonEditor(lesson?.id, activeMobileDay, p.id)}
                className={`${
                  blank ? 'lesson-card-blank' : `lesson-card-surface ${done ? 'is-done' : ''}`
                } rounded-xl p-3 flex items-start gap-3 cursor-pointer transition-shadow hover:shadow-sm`}
              >
                <div className="w-14 shrink-0 text-xs text-muted-foreground num pt-0.5">
                  <div className="font-bold text-foreground">{p.id.toUpperCase()}</div>
                  <div>{p.debut}</div>
                  <div>{p.fin}</div>
                </div>
                <div className="flex-1 min-w-0 space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-bold uppercase tracking-wide subject-ink truncate">
                      {entry?.nom || 'Période libre'}
                    </span>
                    {!blank && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className={`size-6 shrink-0 ${done ? 'text-emerald-600' : 'text-muted-foreground'}`}
                        aria-label={done ? 'Marquer planifiée' : 'Marquer faite'}
                        onClick={(e) => toggleLessonDone(lesson.id, e)}
                      >
                        <Check className="size-3.5" />
                      </Button>
                    )}
                  </div>
                  {blank ? (
                    <p className="text-xs font-medium text-muted-foreground inline-flex items-center gap-1.5">
                      <Plus className="size-3.5 text-primary" />
                      À planifier…
                    </p>
                  ) : (
                    <>
                      <p className={`text-sm font-semibold leading-snug ${done ? 'line-through text-muted-foreground' : 'text-foreground'}`}>
                        {lesson.titre}
                      </p>
                      {lesson.notes && (
                        <p className="text-xs text-muted-foreground line-clamp-2">{lesson.notes}</p>
                      )}
                      {(lessonTags.length > 0 || linkedSubjects.length > 0) && (
                        <div className="flex flex-wrap gap-1 pt-0.5">
                          {linkedSubjects.map((ls) => (
                            <Badge
                              key={ls.id}
                              variant="secondary"
                              style={{ '--c': ls.couleur }}
                              className="rounded-[5px] bg-card/90 border border-border text-[10.5px] font-semibold subject-ink px-1.5 py-0"
                            >
                              + {ls.nom}
                            </Badge>
                          ))}
                          {lessonTags.map((tag) => {
                            const isEval = tag.id === EVAL_TAG;
                            return (
                              <Badge
                                key={tag.id}
                                variant="secondary"
                                className={`rounded-[5px] text-[10.5px] font-semibold px-1.5 py-0 gap-1 ${
                                  isEval
                                    ? 'bg-red-50 text-red-700 border border-red-200 dark:bg-red-950/50 dark:text-red-300 dark:border-red-900'
                                    : 'bg-card/85 text-foreground/80 border border-border'
                                }`}
                              >
                                <span
                                  className="size-1.5 rounded-full shrink-0"
                                  style={{ background: isEval ? '#b42318' : tag.couleur }}
                                />
                                {tag.label}
                              </Badge>
                            );
                          })}
                        </div>
                      )}
                    </>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* DESKTOP (>= 768px) : Grille hebdomadaire institutionnelle */}
      <Card className="hidden md:block p-2.5 overflow-x-auto shadow-xs">
        <div className="grid grid-cols-[60px_repeat(5,minmax(140px,1fr))] gap-1.5 min-w-[760px]">
          <div />
          {days.map((d) => {
            const isToday = d === today;
            return (
              <div
                key={d}
                className={`flex items-center justify-center gap-1 px-2 py-1.5 rounded-t-lg border-b ${
                  isToday
                    ? 'bg-accent/50 border-t-2 border-t-primary border-b-primary/25'
                    : 'border-b-border'
                }`}
              >
                <button
                  type="button"
                  onClick={() => {
                    setDate(d);
                    setView('day');
                  }}
                  className={`rounded-full px-2.5 py-0.5 text-xs font-semibold capitalize transition-colors cursor-pointer ${
                    isToday
                      ? 'bg-primary text-primary-foreground shadow-xs'
                      : 'text-foreground hover:bg-secondary'
                  }`}
                >
                  {formatDate(d, { weekday: 'short' })}{' '}
                  <strong className="font-bold">{formatDate(d, { day: 'numeric', month: 'short' })}</strong>
                </button>
              </div>
            );
          })}

          {rows.map((p) => {
            if (p.type !== 'periode') {
              return (
                <React.Fragment key={p.id}>
                  <div className="flex items-center justify-center text-[11px] text-muted-foreground num">
                    {p.debut}
                  </div>
                  <div className="col-span-5 rounded-md border border-border bg-background px-2 py-1 text-center text-xs font-semibold text-muted-foreground num">
                    {p.type === 'diner' ? 'Dîner' : 'Récréation'} · {p.debut}–{p.fin}
                  </div>
                </React.Fragment>
              );
            }
            periodNum += 1;
            const pLabel = `P${periodNum}`;
            return (
              <React.Fragment key={p.id}>
                <div className="flex flex-col items-center justify-center text-[11px] text-muted-foreground num leading-tight">
                  <strong className="text-xs font-bold text-foreground">{pLabel}</strong>
                  <span>{p.debut}</span>
                  <span>{p.fin}</span>
                </div>

                {days.map((d) => {
                  if (!isSchoolDay(doc, d)) {
                    const ex = exceptionOn(doc, d);
                    return (
                      <div
                        key={`${d}-${p.id}`}
                        className="rounded-lg border border-border bg-muted/70 p-2 flex items-center justify-center text-xs font-medium text-muted-foreground text-center"
                      >
                        {ex?.titre || 'Congé'}
                      </div>
                    );
                  }

                  const lesson = byCell.get(`${d}|${p.id}`);
                  const tpl = templateCellForDate(doc, d, p.id);
                  const entry = lesson?.catalogId
                    ? entryOf(cat, doc, lesson.catalogId)
                    : tpl?.catalogId
                      ? entryOf(cat, doc, tpl.catalogId)
                      : null;

                  if (!lesson && tpl?.locked) {
                    return (
                      <div
                        key={`${d}-${p.id}`}
                        style={{ '--c': entry?.couleur || '#64748b' }}
                        className="lesson-fixed-surface min-h-[96px] rounded-lg p-2.5 flex flex-col items-center justify-center text-center gap-1"
                        title="Bloc fixe verrouillé de l’horaire"
                      >
                        <Lock className="size-3.5 subject-ink" />
                        <span className="text-xs font-semibold text-foreground leading-tight">
                          {entry?.nom || 'Verrouillé'}
                        </span>
                        {tpl.note && (
                          <span className="text-[11px] text-muted-foreground leading-tight">{tpl.note}</span>
                        )}
                      </div>
                    );
                  }

                  const blank = !lesson || isBlankLesson(lesson);
                  const done = lesson?.statut === 'faite';
                  const otherGroup = activeGroupId && lesson?.groupId && lesson.groupId !== activeGroupId;
                  const span = lesson ? lessonCells(doc, lesson).length : 1;
                  const lessonTags = (lesson?.tagIds || [])
                    .map((id) => doc.tagDefs.find((t) => t.id === id))
                    .filter(Boolean);
                  const linkedSubjects = (lesson?.linkedCatalogIds || [])
                    .map((id) => entryOf(cat, doc, id))
                    .filter(Boolean);

                  return (
                    <div
                      key={`${d}-${p.id}`}
                      style={{
                        '--c': entry?.couleur || '#4338ca',
                        gridRow: span > 1 ? `span ${span}` : undefined,
                      }}
                      onClick={() => openLessonEditor(lesson?.id, d, p.id)}
                      className={`${
                        blank ? 'lesson-card-blank' : `lesson-card-surface ${done ? 'is-done' : ''}`
                      } ${otherGroup ? 'opacity-65 saturate-50' : ''} group min-h-[96px] rounded-lg p-2 flex flex-col gap-1 cursor-pointer transition-all hover:shadow-sm`}
                    >
                      {/* En-tête de carte avec actions IN-FLOW (zéro chevauchement sur la matière) */}
                      <div className="flex items-center gap-1 min-w-0">
                        <span className="text-[11px] font-bold uppercase tracking-wide subject-ink truncate flex-1">
                          {entry?.nom || 'Période'}
                        </span>
                        {!blank && (
                          <div className="inline-flex items-center gap-0.5 shrink-0 opacity-45 group-hover:opacity-100 focus-within:opacity-100 transition-opacity">
                            <button
                              type="button"
                              aria-label={done ? 'Marquer planifiée' : 'Marquer faite'}
                              onClick={(e) => toggleLessonDone(lesson.id, e)}
                              className={`size-5 rounded inline-flex items-center justify-center hover:bg-card cursor-pointer ${
                                done ? 'text-emerald-600' : 'text-muted-foreground'
                              }`}
                            >
                              <Check className="size-3.5" />
                            </button>
                            <button
                              type="button"
                              aria-label="Actions de la séance"
                              onClick={(e) => {
                                e.stopPropagation();
                                showToast('Menu contextuel de séance (étape 3).');
                              }}
                              className="size-5 rounded inline-flex items-center justify-center text-muted-foreground hover:bg-card cursor-pointer"
                            >
                              <MoreHorizontal className="size-3.5" />
                            </button>
                          </div>
                        )}
                      </div>

                      {blank ? (
                        <div className="flex-1 flex items-center text-xs font-medium text-muted-foreground gap-1.5">
                          <span className="size-4 rounded-full border border-input bg-card inline-flex items-center justify-center text-primary">
                            <Plus className="size-3" />
                          </span>
                          <span>À planifier…</span>
                        </div>
                      ) : (
                        <>
                          <p
                            className={`text-[13px] font-semibold leading-snug ${
                              done ? 'line-through text-muted-foreground' : 'text-foreground'
                            }`}
                          >
                            {lesson.titre}
                          </p>
                          {lesson.notes && (
                            <p className="text-xs text-muted-foreground line-clamp-2 leading-snug">
                              {lesson.notes}
                            </p>
                          )}
                          {(lessonTags.length > 0 || linkedSubjects.length > 0) && (
                            <div className="flex flex-wrap gap-1 mt-auto pt-1">
                              {linkedSubjects.map((ls) => (
                                <Badge
                                  key={ls.id}
                                  variant="secondary"
                                  style={{ '--c': ls.couleur }}
                                  className="rounded-[5px] bg-card/90 border border-border text-[10.5px] font-semibold subject-ink px-1.5 py-0"
                                >
                                  + {ls.nom}
                                </Badge>
                              ))}
                              {lessonTags.map((tag) => {
                                const isEval = tag.id === EVAL_TAG;
                                return (
                                  <Badge
                                    key={tag.id}
                                    variant="secondary"
                                    className={`rounded-[5px] text-[10.5px] font-semibold px-1.5 py-0 gap-1 ${
                                      isEval
                                        ? 'bg-red-50 text-red-700 border border-red-200 dark:bg-red-950/50 dark:text-red-300 dark:border-red-900'
                                        : 'bg-card/85 text-foreground/80 border border-border'
                                    }`}
                                  >
                                    <span
                                      className="size-1.5 rounded-full shrink-0"
                                      style={{ background: isEval ? '#b42318' : tag.couleur }}
                                    />
                                    {tag.label}
                                  </Badge>
                                );
                              })}
                            </div>
                          )}
                        </>
                      )}
                    </div>
                  );
                })}
              </React.Fragment>
            );
          })}
        </div>
      </Card>

      <Dialog open={actionDialog === 'fill'} onOpenChange={(open) => !open && setActionDialog('')}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Remplir cette semaine</DialogTitle>
            <DialogDescription>
              Les séances de l’horaire-type seront ajoutées aux cases libres de la semaine du{' '}
              {formatDate(monday, { day: 'numeric', month: 'long' })}. Aucune séance existante ne sera remplacée.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setActionDialog('')}>Annuler</Button>
            <Button type="button" onClick={fillWeek}>Remplir la semaine</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={actionDialog === 'duplicate'} onOpenChange={(open) => !open && setActionDialog('')}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Dupliquer la semaine</DialogTitle>
            <DialogDescription>
              Copier les séances de la semaine du {formatDate(monday, { day: 'numeric', month: 'long' })} vers la semaine choisie.
              Les cases occupées, verrouillées ou non scolaires seront ignorées.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <label htmlFor="week-duplicate-target" className="text-sm font-medium">Lundi cible</label>
            <input
              id="week-duplicate-target"
              name="weekDuplicateTarget"
              type="date"
              value={targetDate}
              min={doc.year.debut}
              max={doc.year.fin}
              onChange={(event) => setTargetDate(event.target.value)}
              className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50"
            />
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setActionDialog('')}>Annuler</Button>
            <Button type="button" onClick={copyWeek} disabled={!targetDate}>Dupliquer</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
