import React, { useEffect, useMemo, useState } from 'react';
import { CalendarClock, Check, ChevronDown, Trash2 } from 'lucide-react';
import { usePlanif } from '@/context/PlanifContext';
import { competencesFor, entryOf, selectableEntries } from '../../js/catalog.js';
import { formatDate } from '../../js/calendar.js';
import { moveLesson, nextFreeCell, placementError } from '../../js/moves.js';
import { EVAL_TAG } from '../../js/storage.js';
import { normalizeText } from '../../js/util.js';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '@/components/ui/collapsible';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';

function formFromLesson(lesson) {
  return {
    catalogId: lesson.catalogId || '',
    linkedCatalogIds: [...(lesson.linkedCatalogIds || [])],
    groupId: lesson.groupId || '',
    titre: lesson.titre || '',
    statut: lesson.statut || 'planifiee',
    notes: lesson.notes || '',
    privateNotes: lesson.privateNotes || '',
    materiel: (lesson.materiel || []).join('\n'),
    liens: (lesson.liens || []).join('\n'),
    includeSubstitution: lesson.includeSubstitution !== false,
    tagIds: [...(lesson.tagIds || [])],
    notionIds: [...(lesson.notionIds || [])],
    competenceIds: [...(lesson.competenceIds || [])],
    coverageAction: lesson.coverageAction === 'reinvesti' ? 'reinvesti' : 'vu',
    pdaFilter: '',
  };
}

export default function LessonDialog() {
  const {
    cat, doc, lessonEditor, closeLessonEditor, commit, showToast,
  } = usePlanif();
  const [form, setForm] = useState(null);
  const [pdaOpen, setPdaOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const [reportDate, setReportDate] = useState('');
  const [reportSlot, setReportSlot] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    if (!lessonEditor) {
      setForm(null);
      return;
    }
    setForm(formFromLesson(lessonEditor.lesson));
    setPdaOpen(false);
    setDeleteOpen(false);
    setReportOpen(lessonEditor.action === 'report');
    const suggested = nextFreeCell(doc, lessonEditor.lesson, lessonEditor.lesson.date, lessonEditor.lesson.slotId, {
      preferSameSubject: true,
    });
    const target = suggested || lessonEditor.lesson;
    setReportDate(target.date);
    setReportSlot(target.slotId);
    setError('');
  }, [lessonEditor, doc]);

  const entryGroups = useMemo(
    () => (cat && doc ? selectableEntries(cat, doc) : []),
    [cat, doc],
  );
  const profileSubjects = entryGroups.find((group) => group.label === 'Matières du profil')?.items || [];
  const lesson = lessonEditor?.lesson;
  const periods = (doc?.timetable?.periods || []).filter((period) => period.type === 'periode');

  const notions = useMemo(() => {
    if (!cat || !doc || !form) return [];
    const levelIds = form.groupId
      ? doc.groups.find((group) => group.id === form.groupId)?.niveauIds || []
      : doc.profile.niveauIds;
    const subjectIds = [form.catalogId, ...form.linkedCatalogIds]
      .filter((id) => cat.subjectById.has(id));
    const query = normalizeText(form.pdaFilter);
    return subjectIds.flatMap((subjectId) => competencesFor(cat, subjectId, levelIds)
      .flatMap((competence) => competence.notions.map((notion) => ({
        ...notion,
        competenceName: competence.nom,
        subjectName: entryOf(cat, doc, subjectId)?.nom || '',
      }))))
      .filter((notion) => !query || normalizeText(`${notion.titre} ${notion.categorie} ${notion.competenceName} ${notion.subjectName}`).includes(query));
  }, [cat, doc, form]);

  if (!lessonEditor || !lesson || !form || !cat || !doc) return null;

  const update = (key, value) => {
    setForm((current) => ({ ...current, [key]: value }));
    setError('');
  };

  const toggleArray = (key, value) => {
    setForm((current) => ({
      ...current,
      [key]: current[key].includes(value)
        ? current[key].filter((item) => item !== value)
        : [...current[key], value],
    }));
    setError('');
  };

  const save = () => {
    const next = {
      ...lesson,
      titre: form.titre.trim(),
      catalogId: form.catalogId,
      linkedCatalogIds: form.linkedCatalogIds.filter((id) => id !== form.catalogId),
      groupId: form.groupId,
      statut: form.statut,
      coverageAction: form.coverageAction,
      notes: form.notes,
      privateNotes: form.privateNotes,
      materiel: form.materiel.split(/\r?\n/).map((value) => value.trim()).filter(Boolean),
      liens: form.liens.split(/\r?\n/).map((value) => value.trim()).filter(Boolean),
      includeSubstitution: form.includeSubstitution,
      tagIds: form.tagIds,
      notionIds: form.notionIds,
      competenceIds: form.competenceIds,
    };
    const result = commit((draft) => {
      const placementIssue = placementError(
        draft,
        next,
        next.date,
        next.slotId,
        lessonEditor.isNew ? new Set() : new Set([lesson.id]),
      );
      if (placementIssue) return { ok: false, error: placementIssue };
      if (lessonEditor.isNew) draft.lessons.push(next);
      else {
        const index = draft.lessons.findIndex((item) => item.id === lesson.id);
        if (index < 0) return { ok: false, error: 'Séance introuvable.' };
        draft.lessons[index] = next;
      }
      return { ok: true };
    }, { undoLabel: lessonEditor.isNew ? 'création de séance' : 'modification de séance' });
    if (!result?.ok) {
      setError(result?.error || 'Enregistrement impossible.');
      return;
    }
    showToast(lessonEditor.isNew ? 'Séance ajoutée.' : 'Séance enregistrée.');
    closeLessonEditor();
  };

  const deleteLesson = () => {
    const result = commit((draft) => {
      draft.lessons = draft.lessons.filter((item) => item.id !== lesson.id);
      return { ok: true };
    }, { undoLabel: 'suppression de séance' });
    if (!result?.ok) return;
    showToast('Séance supprimée. Vous pouvez annuler cette action.');
    setDeleteOpen(false);
    closeLessonEditor();
  };

  const openReport = () => {
    const suggestion = nextFreeCell(doc, lesson, lesson.date, lesson.slotId, { preferSameSubject: true });
    const target = suggestion || { date: lesson.date, slotId: lesson.slotId };
    setReportDate(target.date);
    setReportSlot(target.slotId);
    setReportOpen(true);
  };

  const reportLesson = () => {
    const result = commit(
      (draft) => moveLesson(draft, lesson.id, reportDate, reportSlot),
      { undoLabel: 'report de séance' },
    );
    if (!result?.ok) {
      setError(result?.error || 'Impossible de reporter cette séance.');
      return;
    }
    showToast('Séance reportée.');
    setReportOpen(false);
    closeLessonEditor();
  };

  const subject = entryGroups.flatMap((group) => group.items).find((item) => item.id === form.catalogId);
  const linkedOptions = entryGroups.flatMap((group) => group.items)
    .filter((item) => item.id !== form.catalogId && !form.linkedCatalogIds.includes(item.id));
  return (
    <>
      <Dialog open={Boolean(lessonEditor)} onOpenChange={(open) => !open && closeLessonEditor()}>
        <DialogContent className="flex max-h-[92dvh] flex-col gap-0 overflow-hidden p-0 sm:max-w-3xl">
          <DialogHeader className="shrink-0 border-b border-border bg-card px-5 py-3.5 text-left">
            <DialogTitle>{lessonEditor.isNew ? 'Planifier la séance' : 'Modifier la séance'}</DialogTitle>
            <DialogDescription>
              {formatDate(lesson.date, { weekday: 'long', day: 'numeric', month: 'long' })} · {lesson.slotId.toUpperCase()}
              {subject ? ` · ${subject.nom}` : ''}
            </DialogDescription>
          </DialogHeader>

          <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4">
            {profileSubjects.length > 0 && (
              <div className="space-y-2">
                <p className="text-sm font-medium">Accès rapide aux matières du profil</p>
                <div className="flex flex-wrap gap-1.5">
                  {profileSubjects.map((item) => (
                    <Button
                      key={item.id}
                      type="button"
                      size="sm"
                      variant={form.catalogId === item.id ? 'secondary' : 'outline'}
                      className={`h-7 rounded-full px-3 text-xs ${
                        form.catalogId === item.id
                          ? 'bg-accent text-accent-foreground border border-primary/45 font-semibold'
                          : 'bg-card'
                      }`}
                      onClick={() => update('catalogId', item.id)}
                    >
                      {item.nom}
                    </Button>
                  ))}
                </div>
              </div>
            )}

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <label htmlFor="lesson-subject" className="text-sm font-medium">Matière ou bloc</label>
                <Select
                  name="lessonSubject"
                  value={form.catalogId || '__none'}
                  onValueChange={(value) => update('catalogId', value === '__none' ? '' : value)}
                >
                  <SelectTrigger id="lesson-subject" className="w-full">
                    <SelectValue placeholder="Choisir une matière ou un bloc" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="__none">Période libre</SelectItem>
                    {entryGroups.map((group) => (
                      <SelectGroup key={group.label}>
                        <SelectLabel>{group.label}</SelectLabel>
                        {group.items.map((item) => (
                          <SelectItem key={item.id} value={item.id}>{item.nom}</SelectItem>
                        ))}
                      </SelectGroup>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <label htmlFor="lesson-linked-subject" className="text-sm font-medium">+ Matière liée</label>
                <Select
                  name="lessonLinkedSubject"
                  value="__add"
                  onValueChange={(value) => {
                    if (value !== '__add' && !form.linkedCatalogIds.includes(value)) {
                      update('linkedCatalogIds', [...form.linkedCatalogIds, value]);
                    }
                  }}
                >
                  <SelectTrigger id="lesson-linked-subject" className="w-full">
                    <SelectValue placeholder="+ Matière liée" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="__add">Choisir une matière liée</SelectItem>
                    {linkedOptions.map((item) => <SelectItem key={item.id} value={item.id}>{item.nom}</SelectItem>)}
                  </SelectContent>
                </Select>
                {form.linkedCatalogIds.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {form.linkedCatalogIds.map((id) => {
                      const linked = entryGroups.flatMap((group) => group.items).find((item) => item.id === id);
                      return (
                        <span key={id} className="inline-flex items-center gap-1">
                          <Badge className="rounded-md font-medium">{linked?.nom || id}</Badge>
                          <button
                            type="button"
                            aria-label={`Retirer ${linked?.nom || 'la matière liée'}`}
                            className="inline-flex size-6 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-destructive"
                            onClick={() => update('linkedCatalogIds', form.linkedCatalogIds.filter((item) => item !== id))}
                          >×</button>
                        </span>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>

            {doc.groups.length > 1 && (
              <div className="space-y-1.5">
                <label htmlFor="lesson-group" className="text-sm font-medium">Groupe</label>
                <Select name="lessonGroup" value={form.groupId || '__all'} onValueChange={(value) => update('groupId', value === '__all' ? '' : value)}>
                  <SelectTrigger id="lesson-group" className="w-full sm:max-w-xs">
                    <SelectValue placeholder="Tous les groupes" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="__all">Tous les groupes</SelectItem>
                    {doc.groups.map((group) => <SelectItem key={group.id} value={group.id}>{group.nom}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
            )}

            <div className="space-y-2">
              <label htmlFor="lesson-title" className="text-sm font-medium">Titre de la séance</label>
              <Input
                id="lesson-title"
                name="lessonTitle"
                value={form.titre}
                onChange={(event) => update('titre', event.target.value)}
                placeholder="Ex. : Lecture partagée, Atelier fractions…"
              />
            </div>

            <div className="space-y-2">
              <span className="text-sm font-medium">Statut</span>
              <ToggleGroup
                type="single"
                value={form.statut}
                onValueChange={(value) => value && update('statut', value)}
                className="grid w-full grid-cols-3 gap-1 rounded-lg border border-border bg-muted/40 p-1"
                aria-label="Statut de la séance"
              >
                {[
                  ['planifiee', 'Planifiée'],
                  ['faite', 'Faite'],
                  ['annulee', 'Annulée'],
                ].map(([value, label]) => (
                  <ToggleGroupItem
                    key={value}
                    value={value}
                    className="h-8 rounded-md text-xs font-semibold data-[state=on]:bg-card data-[state=on]:text-accent-foreground data-[state=on]:shadow-xs dark:data-[state=on]:bg-accent"
                  >
                    {label}
                  </ToggleGroupItem>
                ))}
              </ToggleGroup>
            </div>

            <div className="grid gap-4 md:grid-cols-2">
              <div className="space-y-2">
                <label htmlFor="lesson-notes" className="text-sm font-medium">Déroulement et consignes</label>
                <Textarea
                  id="lesson-notes"
                  name="lessonNotes"
                  rows={5}
                  value={form.notes}
                  onChange={(event) => update('notes', event.target.value)}
                  placeholder="Consignes, modelage, pratique guidée…"
                />
              </div>
              <div className="space-y-3">
                <div className="space-y-2">
                  <label htmlFor="lesson-material" className="text-sm font-medium">Matériel à préparer</label>
                  <Textarea
                    id="lesson-material"
                    name="lessonMaterial"
                    rows={3}
                    value={form.materiel}
                    onChange={(event) => update('materiel', event.target.value)}
                    placeholder="Un article par ligne"
                  />
                </div>
                <div className="space-y-2">
                  <label htmlFor="lesson-links" className="text-sm font-medium">Liens utiles</label>
                  <Textarea
                    id="lesson-links"
                    name="lessonLinks"
                    rows={2}
                    value={form.liens}
                    onChange={(event) => update('liens', event.target.value)}
                    placeholder="Une adresse URL par ligne"
                  />
                </div>
              </div>
            </div>

            <div className="rounded-md border-l-2 border-amber-500 bg-amber-50/60 p-3 dark:bg-amber-950/20">
              <label htmlFor="lesson-private-notes" className="mb-1.5 block text-sm font-medium">Note privée</label>
              <Textarea
                id="lesson-private-notes"
                name="lessonPrivateNotes"
                rows={2}
                value={form.privateNotes}
                onChange={(event) => update('privateNotes', event.target.value)}
                placeholder="Visible uniquement par vous; jamais imprimée."
              />
            </div>

            <div className="flex items-start gap-2">
              <Checkbox
                id="lesson-substitution"
                name="lessonIncludeSubstitution"
                checked={form.includeSubstitution}
                onCheckedChange={(checked) => update('includeSubstitution', checked === true)}
              />
              <label htmlFor="lesson-substitution" className="text-sm leading-tight">
                Inclure cette séance à la feuille de suppléance
              </label>
            </div>

            <div className="space-y-2">
              <p className="text-sm font-medium">Étiquettes</p>
              <div className="flex flex-wrap gap-x-4 gap-y-2">
                {doc.tagDefs.map((tag) => (
                  <label key={tag.id} htmlFor={`lesson-tag-${tag.id}`} className="inline-flex items-center gap-2 text-sm">
                    <Checkbox
                      id={`lesson-tag-${tag.id}`}
                      name={`lessonTag_${tag.id}`}
                      checked={form.tagIds.includes(tag.id)}
                      onCheckedChange={() => toggleArray('tagIds', tag.id)}
                    />
                    <span className={tag.id === EVAL_TAG ? 'text-rose-700 dark:text-rose-300' : ''}>{tag.label}</span>
                  </label>
                ))}
              </div>
            </div>

            <Collapsible open={pdaOpen} onOpenChange={setPdaOpen} className="rounded-lg border border-border">
              <div className="flex items-center justify-between gap-2 p-3">
                <div className="min-w-0">
                  <p className="text-sm font-semibold">Programme PDA</p>
                  <p className="text-xs text-muted-foreground">{form.notionIds.length} notion(s) sélectionnée(s)</p>
                </div>
                <CollapsibleTrigger asChild>
                  <Button type="button" variant="outline" size="sm" className="shrink-0 gap-1.5">
                    {pdaOpen ? 'Masquer' : 'Choisir'}
                    <ChevronDown className={`size-4 transition-transform ${pdaOpen ? 'rotate-180' : ''}`} />
                  </Button>
                </CollapsibleTrigger>
              </div>
              <CollapsibleContent className="space-y-3 border-t border-border p-3">
                <Input
                  id="lesson-pda-filter"
                  name="lessonPdaFilter"
                  value={form.pdaFilter}
                  onChange={(event) => update('pdaFilter', event.target.value)}
                  placeholder="Filtrer les notions…"
                  aria-label="Filtrer les notions du PDA"
                />
                <div className="max-h-64 space-y-1 overflow-y-auto">
                  {notions.map((notion) => (
                    <label key={notion.id} htmlFor={`lesson-notion-${notion.id}`} className="flex items-start gap-2 rounded-md p-2 text-sm hover:bg-muted/60">
                      <Checkbox
                        id={`lesson-notion-${notion.id}`}
                        name={`lessonNotion_${notion.id}`}
                        checked={form.notionIds.includes(notion.id)}
                        onCheckedChange={() => {
                          toggleArray('notionIds', notion.id);
                          if (!form.competenceIds.includes(notion.competenceId)) {
                            update('competenceIds', [...form.competenceIds, notion.competenceId]);
                          }
                        }}
                      />
                      <span className="min-w-0">
                        <span className="block leading-snug">{notion.titre}</span>
                        <span className="block text-xs text-muted-foreground">{notion.subjectName} · {notion.competenceName}</span>
                      </span>
                    </label>
                  ))}
                  {notions.length === 0 && (
                    <p className="py-4 text-center text-sm text-muted-foreground">
                      {form.catalogId ? 'Aucune notion ne correspond au filtre.' : 'Choisissez une matière pour afficher la PDA.'}
                    </p>
                  )}
                </div>
                {form.notionIds.length > 0 && (
                  <div className="flex flex-wrap items-center gap-2 border-t border-border pt-3">
                    <span className="text-xs font-medium text-muted-foreground">Notions marquées comme :</span>
                    <ToggleGroup
                      type="single"
                      value={form.coverageAction}
                      onValueChange={(value) => value && update('coverageAction', value)}
                      className="flex gap-1"
                      aria-label="Marquage des notions"
                    >
                      <ToggleGroupItem value="vu" className="h-7 rounded-md px-2.5 text-xs data-[state=on]:bg-primary data-[state=on]:text-primary-foreground">Vu</ToggleGroupItem>
                      <ToggleGroupItem value="reinvesti" className="h-7 rounded-md px-2.5 text-xs data-[state=on]:bg-primary data-[state=on]:text-primary-foreground">Réinvesti</ToggleGroupItem>
                    </ToggleGroup>
                  </div>
                )}
              </CollapsibleContent>
            </Collapsible>
            {error && <p role="alert" className="text-sm font-medium text-destructive">{error}</p>}
          </div>

          <DialogFooter className="shrink-0 flex-col-reverse gap-2 border-t border-border bg-card px-5 py-3 sm:flex-row sm:justify-between">
            <div className="flex flex-wrap gap-2">
              {!lessonEditor.isNew && (
                <Button type="button" variant="ghost" className="text-destructive hover:text-destructive" onClick={() => setDeleteOpen(true)}>
                  <Trash2 className="size-4" />
                  Supprimer
                </Button>
              )}
              {!lessonEditor.isNew && !lesson.locked && (
                <Button type="button" variant="outline" onClick={openReport}>
                  <CalendarClock className="size-4" />
                  Reporter
                </Button>
              )}
            </div>
            <div className="flex gap-2 sm:ml-auto">
              <Button type="button" variant="outline" onClick={closeLessonEditor}>Annuler</Button>
              <Button type="button" onClick={save}><Check className="size-4" />Enregistrer</Button>
            </div>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={deleteOpen} onOpenChange={setDeleteOpen}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>Supprimer cette séance ?</DialogTitle>
            <DialogDescription>Cette action peut être annulée avec Annuler.</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setDeleteOpen(false)}>Garder la séance</Button>
            <Button type="button" variant="destructive" onClick={deleteLesson}>Supprimer</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={reportOpen} onOpenChange={setReportOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Reporter la séance</DialogTitle>
            <DialogDescription>Choisissez une nouvelle date et une période libre.</DialogDescription>
          </DialogHeader>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <label htmlFor="lesson-report-date" className="text-sm font-medium">Date</label>
              <Input
                id="lesson-report-date"
                name="lessonReportDate"
                type="date"
                min={doc.year.debut}
                max={doc.year.fin}
                value={reportDate}
                onChange={(event) => setReportDate(event.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <label htmlFor="lesson-report-slot" className="text-sm font-medium">Période</label>
              <select
                id="lesson-report-slot"
                name="lessonReportSlot"
                value={reportSlot}
                onChange={(event) => setReportSlot(event.target.value)}
                className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm shadow-xs"
              >
                {periods.map((period) => <option key={period.id} value={period.id}>{period.id.toUpperCase()} · {period.debut}–{period.fin}</option>)}
              </select>
            </div>
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setReportOpen(false)}>Annuler</Button>
            <Button type="button" onClick={reportLesson} disabled={!reportDate || !reportSlot}>Reporter</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
