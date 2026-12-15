import React, { useMemo, useState } from 'react';
import { AlertTriangle, BookOpen, Check, Trash2 } from 'lucide-react';
import {
  competencesFor,
  entryOf,
  isBulletinEvaluable,
  isPrescolaire,
  progressionBadges,
  STATUT_LABELS,
} from '../../../js/catalog.js';
import { formatDate } from '../../../js/calendar.js';
import {
  lessonsForNotion,
  setNotionMastery,
  TERM_PERIODS,
  termSummary,
} from '../../../js/coverage.js';
import { uid } from '../../../js/util.js';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Checkbox } from '@/components/ui/checkbox';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Progress } from '@/components/ui/progress';

const THEME_SWATCHES = ['#4338ca', '#2563eb', '#0284c7', '#059669', '#d97706', '#7c3aed', '#db2777', '#475569'];

export function ThemeEditorDialog({ open, onOpenChange, doc, termIndex, theme, niveauId, groupId, onSave, onDelete }) {
  const isNew = !theme;
  const [titre, setTitre] = useState(theme?.titre || '');
  const [termId, setTermId] = useState(theme?.termId || doc.year.terms[termIndex]?.id || 'e1');
  const [periode, setPeriode] = useState(theme?.periode || '');
  const [note, setNote] = useState(theme?.note || '');
  const [couleur, setCouleur] = useState(theme?.couleur || THEME_SWATCHES[termIndex % THEME_SWATCHES.length]);
  const [error, setError] = useState('');

  React.useEffect(() => {
    if (open) {
      setTitre(theme?.titre || '');
      setTermId(theme?.termId || doc.year.terms[termIndex]?.id || 'e1');
      setPeriode(theme?.periode || '');
      setNote(theme?.note || '');
      setCouleur(theme?.couleur || THEME_SWATCHES[termIndex % THEME_SWATCHES.length]);
      setError('');
    }
  }, [open, theme, termIndex, doc.year.terms]);

  const handleSubmit = (e) => {
    e.preventDefault();
    if (!titre.trim()) {
      setError('Donnez un titre à votre thème ou projet.');
      return;
    }
    onSave({
      id: theme?.id || uid('thm'),
      termId,
      groupId: groupId || '',
      niveauId: niveauId || '',
      titre: titre.trim(),
      periode: periode === '__none__' ? '' : periode,
      note: note.trim(),
      couleur,
      notionIds: theme?.notionIds || [],
    });
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[540px]">
        <DialogHeader>
          <DialogTitle>{isNew ? `Nouveau thème / projet — Étape ${termIndex + 1}` : 'Modifier le thème / projet'}</DialogTitle>
          <DialogDescription>
            Regroupez vos SAÉ, albums ou projets d’étape (facultatif, fonctionne avec ou sans notions PDA liées).
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-1.5">
            <label htmlFor="theme-titre" className="text-xs font-semibold text-foreground">
              Titre du thème, projet ou SAÉ
            </label>
            <Input
              id="theme-titre"
              name="themeTitre"
              value={titre}
              onChange={(e) => { setTitre(e.target.value); setError(''); }}
              placeholder="Ex. : Iroquoiens vers 1500, Projet météo, Récits d’aventure…"
              autoFocus
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <label htmlFor="theme-term" className="text-xs font-semibold text-foreground">
                Étape
              </label>
              <Select value={termId} onValueChange={setTermId}>
                <SelectTrigger id="theme-term" name="themeTerm">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {doc.year.terms.map((t, i) => (
                    <SelectItem key={t.id} value={t.id}>
                      Étape {i + 1}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="theme-periode" className="text-xs font-semibold text-foreground">
                Période souple <span className="font-normal text-muted-foreground">(facultatif)</span>
              </label>
              <Select value={periode || '__none__'} onValueChange={setPeriode}>
                <SelectTrigger id="theme-periode" name="themePeriode">
                  <SelectValue placeholder="Aucune" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="__none__">— Aucune —</SelectItem>
                  {TERM_PERIODS.map((p) => (
                    <SelectItem key={p} value={p}>{p}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="theme-note" className="text-xs font-semibold text-foreground">
              Repère court <span className="font-normal text-muted-foreground">(album, SAÉ, sortie…)</span>
            </label>
            <Input
              id="theme-note"
              name="themeNote"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Ex. : Cercle de lecture · Sortie au parc · Exposition"
            />
          </div>

          <div className="space-y-1.5">
            <span className="text-xs font-semibold text-foreground block">Couleur d’accent</span>
            <div className="flex flex-wrap gap-2">
              {THEME_SWATCHES.map((c) => (
                <button
                  key={c}
                  type="button"
                  aria-label={`Couleur ${c}`}
                  aria-pressed={couleur === c}
                  onClick={() => setCouleur(c)}
                  style={{ background: c }}
                  className={`size-6 rounded-full transition-transform cursor-pointer ${
                    couleur === c ? 'ring-2 ring-offset-2 ring-foreground scale-110' : 'opacity-85 hover:opacity-100'
                  }`}
                />
              ))}
            </div>
          </div>

          {error && <p className="text-xs font-semibold text-destructive">{error}</p>}

          <DialogFooter className="gap-2 sm:justify-between">
            {!isNew ? (
              <Button
                type="button"
                variant="ghost"
                className="text-destructive hover:text-destructive hover:bg-destructive/10 mr-auto"
                onClick={() => {
                  onDelete(theme.id);
                  onOpenChange(false);
                }}
              >
                <Trash2 className="size-4 mr-1.5" />
                Supprimer
              </Button>
            ) : (
              <span />
            )}
            <div className="flex items-center gap-2">
              <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
                Annuler
              </Button>
              <Button type="submit">
                <Check className="size-4 mr-1.5" />
                {isNew ? 'Ajouter le thème' : 'Enregistrer'}
              </Button>
            </div>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function BulletinPickerDialog({ open, onOpenChange, cat, doc, subjects, termIndex, niveauId, selectedIds, onSave }) {
  const [draft, setDraft] = useState(() => new Set(selectedIds));
  const presco = isPrescolaire(cat, doc);

  React.useEffect(() => {
    if (open) setDraft(new Set(selectedIds));
  }, [open, selectedIds]);

  const toggle = (cid) => {
    setDraft((prev) => {
      const next = new Set(prev);
      if (next.has(cid)) next.delete(cid);
      else next.add(cid);
      return next;
    });
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[560px]">
        <DialogHeader>
          <DialogTitle>
            {presco ? `Domaines au portrait — Étape ${termIndex + 1}` : `Compétences au bulletin — Étape ${termIndex + 1}`}
          </DialogTitle>
          <DialogDescription>
            Cochez les compétences prévues au {presco ? 'portrait' : 'bulletin'} pour cette étape afin de repérer celles qui n’ont pas encore d’évaluation planifiée.
          </DialogDescription>
        </DialogHeader>

        <ScrollArea className="max-h-[55vh] pr-3">
          <div className="space-y-4">
            {subjects.map((s) => {
              const comps = competencesFor(cat, s.id, niveauId ? [niveauId] : []).filter((c) => isBulletinEvaluable(cat, c, niveauId));
              if (!comps.length) return null;
              const entry = entryOf(cat, doc, s.id);
              return (
                <div key={s.id} className="space-y-2">
                  <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-muted-foreground border-b border-border pb-1">
                    <span className="size-2 rounded-full shrink-0" style={{ background: entry?.couleur || '#4338ca' }} />
                    <span>{s.nom}</span>
                  </div>
                  <div className="space-y-1.5">
                    {comps.map((c) => {
                      const checked = draft.has(c.id);
                      const fieldId = `bul-${termIndex}-${c.id}`;
                      return (
                        <label
                          key={c.id}
                          htmlFor={fieldId}
                          className={`flex items-center gap-2.5 rounded-lg border px-3 py-2 text-sm cursor-pointer transition-colors ${
                            checked ? 'bg-accent/60 border-primary/35 font-medium' : 'bg-card border-border hover:bg-muted/60'
                          }`}
                        >
                          <Checkbox
                            id={fieldId}
                            name={fieldId}
                            checked={checked}
                            onCheckedChange={() => toggle(c.id)}
                          />
                          <span className="flex-1 text-foreground">{c.nom}</span>
                        </label>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        </ScrollArea>

        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            Annuler
          </Button>
          <Button
            type="button"
            onClick={() => {
              onSave([...draft]);
              onOpenChange(false);
            }}
          >
            <Check className="size-4 mr-1.5" />
            Enregistrer ({draft.size})
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function TermBilanDialog({ open, onOpenChange, cat, doc, subjects, termIndex, data, scope }) {
  const term = doc.year.terms[termIndex];
  const summary = useMemo(() => {
    if (!term || !data) return null;
    return termSummary(doc, cat, subjects, term, {
      ...scope,
      statuses: data.perTerm[termIndex],
      evalMap: data.evalTerm[termIndex],
    });
  }, [term, doc, cat, subjects, scope, data, termIndex]);

  if (!term || !summary) return null;
  const totalNotions = Object.values(summary.notions).reduce((a, b) => a + b, 0) || 1;
  const coveredPct = Math.round(((summary.notions.vu + summary.notions.reinvesti) / totalNotions) * 100);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[520px]">
        <DialogHeader>
          <DialogTitle>Mini-bilan — Étape {termIndex + 1}</DialogTitle>
          <DialogDescription className="num">
            {formatDate(term.debut, { day: 'numeric', month: 'long' })} → {formatDate(term.fin, { day: 'numeric', month: 'long' })}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="rounded-xl border border-border bg-muted/40 p-4 space-y-2.5">
            <div className="flex items-center justify-between text-sm">
              <span className="font-semibold text-foreground">Couverture des notions</span>
              <span className="font-bold num text-primary">{coveredPct} % vues</span>
            </div>
            <Progress value={coveredPct} className="h-2" />
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1 text-xs num">
              <div className="rounded-md bg-card border border-border px-2.5 py-1.5">
                <div className="text-muted-foreground">À voir</div>
                <div className="font-bold text-foreground text-sm">{summary.notions.a_voir}</div>
              </div>
              <div className="rounded-md bg-card border border-border px-2.5 py-1.5">
                <div className="text-muted-foreground">Planifiées</div>
                <div className="font-bold text-blue-600 text-sm">{summary.notions.planifie}</div>
              </div>
              <div className="rounded-md bg-card border border-border px-2.5 py-1.5">
                <div className="text-muted-foreground">Vues</div>
                <div className="font-bold text-emerald-600 text-sm">{summary.notions.vu}</div>
              </div>
              <div className="rounded-md bg-card border border-border px-2.5 py-1.5">
                <div className="text-muted-foreground">Réinvesties</div>
                <div className="font-bold text-violet-600 text-sm">{summary.notions.reinvesti}</div>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-2.5 text-center">
            <div className="rounded-lg border border-border bg-card p-3">
              <div className="text-xs text-muted-foreground">Séances faites</div>
              <div className="text-lg font-extrabold num mt-0.5">
                {summary.lessons.faite} / {summary.lessons.faite + summary.lessons.planifiee}
              </div>
            </div>
            <div className="rounded-lg border border-border bg-card p-3">
              <div className="text-xs text-muted-foreground">Évaluations</div>
              <div className="text-lg font-extrabold num mt-0.5">
                {summary.evalDone} · {summary.evalPlanned} prév.
              </div>
            </div>
            <div className="rounded-lg border border-border bg-card p-3">
              <div className="text-xs text-muted-foreground">Annulées</div>
              <div className="text-lg font-extrabold num mt-0.5">{summary.lessons.annulee}</div>
            </div>
          </div>

          {summary.missingEvalTargets > 0 && (
            <div className="flex items-center gap-2 rounded-lg border border-amber-300 bg-amber-50 dark:bg-amber-950/40 dark:border-amber-800 px-3 py-2 text-xs font-semibold text-amber-800 dark:text-amber-200">
              <AlertTriangle className="size-4 shrink-0" />
              <span>
                {summary.missingEvalTargets} compétence{summary.missingEvalTargets > 1 ? 's' : ''} au bulletin sans évaluation planifiée ou faite dans cette étape.
              </span>
            </div>
          )}
        </div>

        <DialogFooter>
          <Button type="button" onClick={() => onOpenChange(false)}>
            Fermer
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function NotionDetailDialog({ open, onOpenChange, cat, doc, notionId, niveauId, groupId, data, onCommit }) {
  const notion = notionId ? cat.notionById.get(notionId) : null;
  const entry = notion ? entryOf(cat, doc, notion.matiereId) : null;
  const linkedLessons = useMemo(() => {
    if (!notion) return [];
    return lessonsForNotion(doc, notion.id, { groupId, niveauId });
  }, [doc, notion, groupId, niveauId]);

  if (!notion) return null;

  const visits = data?.visits?.get(notion.id) || 0;
  const masteryGroupId = data?.mastery?.groupId || '';
  const isAcquired = masteryGroupId ? (data.mastery.counts.get(notion.id) || 0) > 0 : false;
  const badges = progressionBadges(cat, notion, niveauId ? [niveauId] : []);
  const portee = notion.portee?.[niveauId]
    || Object.values(notion.portee || {}).find(Boolean)
    || '';

  const toggleAcquired = () => {
    if (!masteryGroupId || !niveauId) return;
    onCommit((d) => {
      setNotionMastery(d, { groupId: masteryGroupId, niveauId, notionId: notion.id }, !isAcquired);
    }, { undoLabel: isAcquired ? 'retrait acquis' : 'notion marquée acquise' });
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[540px]">
        <DialogHeader>
          <div className="flex items-center gap-2 mb-1">
            <span className="size-2.5 rounded-full shrink-0" style={{ background: entry?.couleur || '#4338ca' }} />
            <span className="text-xs font-bold uppercase tracking-wider text-muted-foreground">{entry?.nom}</span>
          </div>
          <DialogTitle className="text-base leading-snug">{notion.titre}</DialogTitle>
          {portee && <DialogDescription>{portee}</DialogDescription>}
        </DialogHeader>

        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-muted/40 p-3">
            <div className="flex items-center gap-2 text-xs">
              <Badge variant="outline" className="rounded-md bg-card num font-bold">
                {visits}× séance{visits > 1 ? 's' : ''} faite{visits > 1 ? 's' : ''}
              </Badge>
              {badges.map((b) => (
                <Badge key={b.key} variant="secondary" className="rounded-md text-xs">
                  {b.symbole} {b.label}
                </Badge>
              ))}
            </div>
            {masteryGroupId && niveauId && (
              <Button
                type="button"
                size="sm"
                variant={isAcquired ? 'default' : 'outline'}
                onClick={toggleAcquired}
                className="h-7 text-xs gap-1.5"
              >
                <Check className="size-3.5" />
                {isAcquired ? 'Acquis' : 'Marquer acquis'}
              </Button>
            )}
          </div>

          <div className="space-y-2">
            <h4 className="text-xs font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
              <BookOpen className="size-3.5" />
              Séances liées ({linkedLessons.length})
            </h4>
            {linkedLessons.length === 0 ? (
              <p className="text-sm text-muted-foreground rounded-lg border border-dashed border-input p-3 text-center">
                Aucune séance de l’horaire ne couvre encore cette notion.
              </p>
            ) : (
              <ul className="space-y-1.5 max-h-48 overflow-y-auto">
                {linkedLessons.map((l) => (
                  <li
                    key={l.id}
                    className="flex items-center justify-between gap-2 rounded-lg border border-border bg-card px-3 py-2 text-sm"
                  >
                    <span className="truncate font-medium">{l.titre || entry?.nom}</span>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="text-xs text-muted-foreground num">
                        {formatDate(l.date, { day: 'numeric', month: 'short' })}
                      </span>
                      <Badge variant="outline" className="rounded-md text-[11px]">
                        {STATUT_LABELS[l.statut === 'faite' ? l.coverageAction : 'planifie'] || l.statut}
                      </Badge>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>

        <DialogFooter>
          <Button type="button" onClick={() => onOpenChange(false)}>
            Fermer
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
