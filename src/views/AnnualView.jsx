import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  BarChart3,
  Check,
  ChevronDown,
  ClipboardCheck,
  Edit3,
  LayoutGrid,
  ListChecks,
  Plus,
  Printer,
  Star,
  Target,
  X,
} from 'lucide-react';
import { usePlanif } from '@/context/PlanifContext';
import {
  bulletinCompetenceId,
  competenceWeightLabel,
  competencesFor,
  entryOf,
  groupByCategory,
  hasEpreuveMEQ,
  isBulletinEvaluable,
  isPrescolaire,
  niveauName,
  progressionBadges,
  shortNiveau,
  STATUT_LABELS,
  trackedSubjects,
} from '../../js/catalog.js';
import { formatDate, termOf, termWeekInfo, todayISO } from '../../js/calendar.js';
import {
  evaluations,
  notionMasteryInScope,
  notionStatuses,
  notionTermIndices,
  notionVisitCounts,
  scopeNotions,
  statusOf,
  targetEvalSet,
  targetNotionSet,
  targetsFor,
  termCapacity,
  termSummary,
  themesFor,
} from '../../js/coverage.js';
import { uid } from '../../js/util.js';
import { printHtml } from '../../js/print.js';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Card } from '@/components/ui/card';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Progress } from '@/components/ui/progress';
import { Toggle } from '@/components/ui/toggle';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import PlannerPickerSheet from '@/components/annual/PlannerPickerSheet';
import {
  BulletinPickerDialog,
  NotionDetailDialog,
  TermBilanDialog,
  ThemeEditorDialog,
} from '@/components/annual/AnnualDialogs';

const STATUS_DOT = {
  a_voir: 'bg-slate-400',
  planifie: 'bg-blue-600',
  vu: 'bg-emerald-600',
  reinvesti: 'bg-violet-600',
};
const STATUS_GLYPHS = { a_voir: '○', planifie: '◐', vu: '✓', reinvesti: '✓' };
const COV_ORDER = ['reinvesti', 'vu', 'planifie', 'a_voir'];
const COV_COLORS = {
  reinvesti: 'bg-violet-600',
  vu: 'bg-emerald-600',
  planifie: 'bg-blue-500',
  a_voir: 'bg-slate-300 dark:bg-slate-600',
};

function shortCompLabel(nom) {
  return nom.length > 26 ? `${nom.slice(0, 25)}…` : nom;
}

export default function AnnualView() {
  const { cat, doc, activeGroupId, commit, showToast } = usePlanif();
  const [subMode, setSubMode] = useState('planner'); // 'planner' | 'suivi'
  const [selectedSubject, setSelectedSubject] = useState('');
  const [prioOnly, setPrioOnly] = useState(false);
  const [suiviFilter, setSuiviFilter] = useState('all'); // all | essentiel | objectifs | a_voir
  const [mobileTerm, setMobileTerm] = useState(0);
  const [collapsedKeys, setCollapsedKeys] = useState(() => new Set());
  const [openBulletins, setOpenBulletins] = useState(() => new Set());
  const [openThemes, setOpenThemes] = useState(() => new Set());

  // Dialogs & Sheets state
  const [pickerOpen, setPickerOpen] = useState(false);
  const [pickerTerm, setPickerTerm] = useState(0);
  const [themeDlg, setThemeDlg] = useState({ open: false, termIndex: 0, theme: null });
  const [bulletinDlg, setBulletinDlg] = useState({ open: false, termIndex: 0 });
  const [bilanDlg, setBilanDlg] = useState({ open: false, termIndex: 0 });
  const [notionDlgId, setNotionDlgId] = useState('');

  const classNiveaux = useMemo(() => {
    if (!doc) return [];
    const g = activeGroupId ? doc.groups.find((x) => x.id === activeGroupId) : doc.groups[0];
    return g?.niveauIds?.length ? g.niveauIds : doc.profile.niveauIds || [];
  }, [doc, activeGroupId]);

  const [selectedNiveau, setSelectedNiveau] = useState('');
  const niveauId = classNiveaux.includes(selectedNiveau) ? selectedNiveau : (classNiveaux[0] || '');
  const presco = isPrescolaire(cat, doc);
  const activeTermId = termOf(doc, todayISO())?.id || '';

  const scope = useMemo(
    () => ({ groupId: activeGroupId || '', niveauId }),
    [activeGroupId, niveauId],
  );

  // Derived coverage data directly from js/coverage.js (single source of truth)
  const data = useMemo(() => {
    const subjects = trackedSubjects(cat, doc, '', activeGroupId || '');
    const perTerm = doc.year.terms.map((t) =>
      notionStatuses(doc, { ...scope, from: t.debut, to: t.fin, termId: t.id }),
    );
    const evalTerm = doc.year.terms.map((t) =>
      evaluations(doc, cat, { ...scope, from: t.debut, to: t.fin, termId: t.id }),
    );
    const year = notionStatuses(doc, { ...scope, from: doc.year.debut, to: doc.year.fin });
    const targetSets = doc.year.terms.map((t) => targetNotionSet(doc, { ...scope, termId: t.id }));
    const evalTargetSets = doc.year.terms.map((t) => targetEvalSet(doc, { ...scope, termId: t.id }, cat));
    const allTargets = new Set(targetSets.flatMap((s) => [...s]));
    const visits = notionVisitCounts(doc, scope);
    const mastery = notionMasteryInScope(doc, scope);
    return { subjects, scope, perTerm, evalTerm, year, targetSets, evalTargetSets, allTargets, visits, mastery };
  }, [cat, doc, activeGroupId, scope]);

  const allScopeNotions = useMemo(
    () => scopeNotions(data.subjects, niveauId),
    [data.subjects, niveauId],
  );

  const subjectCounts = useMemo(() => {
    const map = new Map();
    for (const s of data.subjects) {
      const list = scopeNotions([s], niveauId);
      const placed = list.filter((n) => data.allTargets.has(n.id)).length;
      map.set(s.id, { placed, total: list.length });
    }
    return map;
  }, [data.subjects, data.allTargets, niveauId]);

  const totalPlaced = useMemo(
    () => allScopeNotions.filter((n) => data.allTargets.has(n.id)).length,
    [allScopeNotions, data.allTargets],
  );
  const placedPct = allScopeNotions.length ? Math.round((totalPlaced / allScopeNotions.length) * 100) : 0;

  // Store mutation helpers (strictly matching legacy annual-planner.js / annual.js)
  const ensureTargetDraft = (d, termId) => {
    let t = d.annualTargets.find(
      (x) => x.termId === termId && x.groupId === (scope.groupId || '') && x.niveauId === (scope.niveauId || ''),
    );
    if (!t) {
      t = { id: uid('obj'), termId, groupId: scope.groupId || '', niveauId: scope.niveauId || '', notionIds: [], evalCompetenceIds: [] };
      d.annualTargets.push(t);
    }
    return t;
  };

  const setNotionInTerm = (termIndex, notionId, present) => {
    commit((d) => {
      const term = d.year.terms[termIndex];
      if (!term) return;
      const sc = { termId: term.id, groupId: scope.groupId || '', niveauId: scope.niveauId || '' };
      if (present) {
        if (targetsFor(d, sc).some((t) => t.notionIds.includes(notionId))) return;
        const t = ensureTargetDraft(d, term.id);
        t.notionIds = [...t.notionIds, notionId];
      } else {
        for (const t of targetsFor(d, sc)) {
          t.notionIds = t.notionIds.filter((x) => x !== notionId);
        }
        for (const th of d.annualThemes || []) {
          if (th.termId === term.id && th.notionIds.includes(notionId)) {
            th.notionIds = th.notionIds.filter((x) => x !== notionId);
          }
        }
      }
    }, { undoLabel: present ? `ajout Étape ${termIndex + 1}` : `retrait Étape ${termIndex + 1}` });
  };

  const moveOrCopyNotion = (notionId, fromIdx, toIdx, { copy = false } = {}) => {
    commit((d) => {
      const fromTerm = d.year.terms[fromIdx];
      const toTerm = d.year.terms[toIdx];
      if (!toTerm) return;
      const toSc = { termId: toTerm.id, groupId: scope.groupId || '', niveauId: scope.niveauId || '' };
      if (!targetsFor(d, toSc).some((t) => t.notionIds.includes(notionId))) {
        const t = ensureTargetDraft(d, toTerm.id);
        t.notionIds = [...t.notionIds, notionId];
      }
      if (!copy && fromTerm && fromIdx !== toIdx) {
        const fromSc = { termId: fromTerm.id, groupId: scope.groupId || '', niveauId: scope.niveauId || '' };
        for (const t of targetsFor(d, fromSc)) {
          t.notionIds = t.notionIds.filter((x) => x !== notionId);
        }
      }
    }, {
      undoLabel: copy ? `réinvestissement Étape ${toIdx + 1}` : `report Étape ${toIdx + 1}`,
      success: copy ? `Notion ajoutée à l’Étape ${toIdx + 1} (spirale).` : `Notion déplacée à l’Étape ${toIdx + 1}.`,
    });
  };

  const saveTheme = (themeObj) => {
    commit((d) => {
      d.annualThemes = d.annualThemes || [];
      const idx = d.annualThemes.findIndex((x) => x.id === themeObj.id);
      if (idx >= 0) d.annualThemes[idx] = themeObj;
      else d.annualThemes.push(themeObj);
    }, { undoLabel: 'thème annuel', success: 'Thème enregistré.' });
  };

  const deleteTheme = (themeId) => {
    commit((d) => {
      d.annualThemes = (d.annualThemes || []).filter((x) => x.id !== themeId);
    }, { undoLabel: 'suppression thème', success: 'Thème supprimé.' });
  };

  const shiftTheme = (themeId, toIdx) => {
    commit((d) => {
      const th = (d.annualThemes || []).find((x) => x.id === themeId);
      const toTerm = d.year.terms[toIdx];
      if (!th || !toTerm || th.termId === toTerm.id) return;
      th.termId = toTerm.id;
    }, { undoLabel: `report thème Étape ${toIdx + 1}`, success: `Thème déplacé à l’Étape ${toIdx + 1}.` });
  };

  const saveBulletinCompetences = (termIndex, compIds) => {
    commit((d) => {
      const term = d.year.terms[termIndex];
      if (!term) return;
      const sc = { termId: term.id, groupId: scope.groupId || '', niveauId: scope.niveauId || '' };
      for (const t of targetsFor(d, sc)) t.evalCompetenceIds = [];
      const t = ensureTargetDraft(d, term.id);
      t.evalCompetenceIds = [...compIds];
    }, { undoLabel: `compétences bulletin Étape ${termIndex + 1}`, success: 'Compétences au bulletin enregistrées.' });
  };

  const toggleEvalComp = (termIndex, compId) => {
    const cid = bulletinCompetenceId(cat, compId);
    const cur = new Set(data.evalTargetSets[termIndex]);
    if (cur.has(cid)) cur.delete(cid);
    else cur.add(cid);
    saveBulletinCompetences(termIndex, [...cur]);
  };

  const toggleCollapse = (key) => {
    setCollapsedKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const allCompIds = useMemo(
    () => data.subjects.flatMap((s) => competencesFor(cat, s.id, niveauId ? [niveauId] : []).map((c) => c.id)),
    [cat, data.subjects, niveauId],
  );
  const allCollapsed = allCompIds.length > 0 && allCompIds.every((id) => collapsedKeys.has(id));

  const toggleAllCollapsed = () => {
    setCollapsedKeys(allCollapsed ? new Set() : new Set(allCompIds));
  };

  const renderSpiralLabel = (notionId) => {
    const idxs = notionTermIndices(doc, notionId, scope);
    return idxs.length > 1 ? idxs.map((x) => `É${x + 1}`).join('·') : '';
  };

  const renderTermColumn = (term, i) => {
    const isCurrent = term.id === activeTermId;
    const weight = !presco && doc.year.terms.length === 3 ? cat.ponderationEtapes?.[term.id] : null;
    const cap = termCapacity(doc, term, niveauId);
    const hasMeq = cap.milestones.includes('Épreuves MEQ');
    const hasNext = i < doc.year.terms.length - 1;

    const evalIds = [...data.evalTargetSets[i]];
    const missingCount = evalIds.filter((cid) => {
      const ev = data.evalTerm[i].get(cid) || { done: 0, planned: 0 };
      return ev.done + ev.planned === 0;
    }).length;

    const termThemes = themesFor(doc, { termId: term.id, ...scope }).filter((th) => {
      if (!selectedSubject) return true;
      return th.notionIds.length === 0 || th.notionIds.some((nid) => cat.notionById.get(nid)?.matiereId === selectedSubject);
    });

    const termScopedNotions = allScopeNotions.filter((n) => {
      if (!data.targetSets[i].has(n.id)) return false;
      if (selectedSubject && n.matiereId !== selectedSubject) return false;
      return true;
    });

    const pinnedIds = new Set();
    const resolvedThemes = termThemes.map((th) => {
      const thNotions = th.notionIds
        .map((nid) => cat.notionById.get(nid))
        .filter((n) => n && (!niveauId || n.niveaux.includes(niveauId)));
      thNotions.forEach((n) => pinnedIds.add(n.id));
      const shown = thNotions.filter((n) => {
        if (selectedSubject && n.matiereId !== selectedSubject) return false;
        if (prioOnly && !n.essentiel) return false;
        return true;
      });
      const dots = [...new Set(shown.map((n) => entryOf(cat, doc, n.matiereId)?.couleur || '#64748b'))].slice(0, 4);
      return { th, shown, dots };
    });

    const looseNotions = termScopedNotions.filter((n) => !pinnedIds.has(n.id) && (!prioOnly || n.essentiel));
    const looseBySubject = new Map();
    for (const n of looseNotions) {
      if (!looseBySubject.has(n.matiereId)) looseBySubject.set(n.matiereId, []);
      looseBySubject.get(n.matiereId).push(n);
    }

    const bulOpen = openBulletins.has(term.id);

    return (
      <Card
        key={term.id}
        className={`py-0 gap-0 flex flex-col overflow-hidden shadow-xs ${
          isCurrent ? 'border-t-[3px] border-t-primary border-primary/30 shadow-sm' : ''
        }`}
      >
        {/* En-tête d'étape — 2 lignes propres, Bilan en vrai bouton secondaire */}
        <div className={`px-3.5 py-3 border-b border-border space-y-1.5 ${isCurrent ? 'bg-accent/35' : 'bg-card'}`}>
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 flex-wrap min-w-0">
              <h2 className="text-[15px] font-extrabold tracking-tight text-foreground">Étape {i + 1}</h2>
              {weight && (
                <Badge variant="outline" className="rounded-md bg-muted text-muted-foreground text-[11px] font-bold num px-1.5 py-0">
                  {weight} %
                </Badge>
              )}
              {isCurrent && (
                <Badge variant="secondary" className="rounded-md bg-accent text-accent-foreground border border-primary/25 text-[11px] font-bold px-1.5 py-0">
                  En cours
                </Badge>
              )}
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-7 px-2.5 text-xs font-semibold bg-card gap-1.5 shrink-0"
              onClick={() => setBilanDlg({ open: true, termIndex: i })}
            >
              <BarChart3 className="size-3.5 text-primary" />
              Bilan
            </Button>
          </div>

          <div className="flex items-center justify-between gap-2 flex-wrap text-xs text-muted-foreground num">
            <span>
              {formatDate(term.debut, { day: 'numeric', month: 'short' })} → {formatDate(term.fin, { day: 'numeric', month: 'short' })} ·{' '}
              <strong className="text-foreground font-semibold">{cap.days} j.</strong>
            </span>
            <div className="flex items-center gap-1.5">
              {hasMeq && (
                <Badge variant="secondary" className="rounded-md bg-accent text-accent-foreground text-[10px] font-bold px-1.5 py-0">
                  Épreuves MEQ
                </Badge>
              )}
              <Badge variant="outline" className="rounded-md bg-muted text-foreground/80 text-[11px] font-bold num px-1.5 py-0">
                {termScopedNotions.length} {presco ? 'axe' : 'notion'}{termScopedNotions.length > 1 ? 's' : ''}
              </Badge>
            </div>
          </div>
        </div>

        {/* Bandeau Bulletin via @shadcn/collapsible — ZÉRO bouton imbriqué dans <summary> */}
        <Collapsible
          open={bulOpen}
          onOpenChange={(o) => {
            setOpenBulletins((prev) => {
              const next = new Set(prev);
              if (o) next.add(term.id);
              else next.delete(term.id);
              return next;
            });
          }}
          className="border-b border-border bg-muted/50 px-3.5 py-2"
        >
          <div className="flex items-center justify-between gap-2">
            <CollapsibleTrigger asChild>
              <button
                type="button"
                className="flex items-center gap-1.5 text-xs text-foreground/85 hover:text-primary transition-colors cursor-pointer min-w-0 text-left"
              >
                <ClipboardCheck className="size-3.5 text-primary shrink-0" />
                <span className="truncate">
                  {presco ? 'Portrait' : 'Bulletin'} · <strong className="num">{evalIds.length}</strong>{' '}
                  {presco ? `domaine${evalIds.length > 1 ? 's' : ''}` : `compétence${evalIds.length > 1 ? 's' : ''}`}
                </span>
                {missingCount > 0 && (
                  <Badge variant="outline" className="rounded-md bg-amber-50 text-amber-800 border-amber-300 dark:bg-amber-950/50 dark:text-amber-200 dark:border-amber-800 text-[10.5px] font-bold num px-1.5 py-0">
                    {missingCount} à 0
                  </Badge>
                )}
                <ChevronDown className={`size-3.5 text-muted-foreground transition-transform shrink-0 ${bulOpen ? 'rotate-180' : ''}`} />
              </button>
            </CollapsibleTrigger>

            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-6 rounded-full px-2.5 text-[11px] font-semibold bg-card shrink-0"
              onClick={() => setBulletinDlg({ open: true, termIndex: i })}
            >
              Modifier
            </Button>
          </div>

          <CollapsibleContent className="pt-2">
            {evalIds.length === 0 ? (
              <p className="text-xs text-muted-foreground italic">Aucune compétence sélectionnée pour cette étape.</p>
            ) : (
              <div className="flex flex-wrap gap-1.5">
                {evalIds.map((cid) => {
                  const comp = cat.competenceById.get(cid);
                  if (!comp) return null;
                  const entry = entryOf(cat, doc, comp.matiereId);
                  const ev = data.evalTerm[i].get(cid) || { done: 0, planned: 0 };
                  const missing = ev.done + ev.planned === 0;
                  return (
                    <Badge
                      key={cid}
                      variant="outline"
                      className={`rounded-md text-[11px] gap-1.5 px-2 py-0.5 font-medium ${
                        missing
                          ? 'bg-amber-50 border-amber-300 text-amber-900 dark:bg-amber-950/40 dark:border-amber-800 dark:text-amber-200'
                          : 'bg-card border-border text-foreground'
                      }`}
                    >
                      <span className="size-1.5 rounded-full shrink-0" style={{ background: entry?.couleur || '#4338ca' }} />
                      <span>{shortCompLabel(comp.nom)}</span>
                      {missing && <strong className="num text-amber-700 dark:text-amber-300">0</strong>}
                    </Badge>
                  );
                })}
              </div>
            )}
          </CollapsibleContent>
        </Collapsible>

        {/* Corps de la colonne : Thèmes & projets + Autres notions */}
        <div className="p-3.5 space-y-4 flex-1">
          {/* Thèmes & projets */}
          <section className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                Thèmes &amp; projets
              </h3>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-6 rounded-full px-2.5 text-[11px] font-semibold bg-card gap-1"
                onClick={() => setThemeDlg({ open: true, termIndex: i, theme: null })}
              >
                <Plus className="size-3" />
                Thème
              </Button>
            </div>

            {resolvedThemes.length === 0 ? (
              <p className="text-xs text-muted-foreground italic">Aucun thème pour l’instant.</p>
            ) : (
              <div className="space-y-2">
                {resolvedThemes.map(({ th, shown, dots }) => {
                  const thOpen = openThemes.has(th.id);
                  return (
                    <article
                      key={th.id}
                      style={{ borderLeftColor: th.couleur || '#4338ca' }}
                      className="rounded-lg border border-border border-l-[3.5px] bg-card p-2.5 shadow-2xs space-y-1.5"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0 flex flex-wrap items-baseline gap-1.5">
                          {th.periode && (
                            <Badge variant="outline" className="rounded-[5px] bg-muted text-foreground/80 text-[10.5px] font-bold px-1.5 py-0">
                              {th.periode}
                            </Badge>
                          )}
                          <strong className="text-[13.5px] font-bold text-foreground leading-snug">{th.titre}</strong>
                        </div>
                        <div className="inline-flex items-center gap-1 shrink-0">
                          {hasNext && (
                            <Button
                              type="button"
                              variant="outline"
                              size="icon"
                              className="size-6 bg-muted/60 border-border text-muted-foreground hover:text-primary"
                              title={`Reporter à l’Étape ${i + 2}`}
                              aria-label={`Reporter ${th.titre} à l’Étape ${i + 2}`}
                              onClick={() => shiftTheme(th.id, i + 1)}
                            >
                              <ArrowRight className="size-3" />
                            </Button>
                          )}
                          <Button
                            type="button"
                            variant="outline"
                            size="icon"
                            className="size-6 bg-muted/60 border-border text-muted-foreground hover:text-primary"
                            title="Modifier le thème"
                            aria-label={`Modifier ${th.titre}`}
                            onClick={() => setThemeDlg({ open: true, termIndex: i, theme: th })}
                          >
                            <Edit3 className="size-3" />
                          </Button>
                        </div>
                      </div>

                      {th.note && (
                        <p className="text-xs text-muted-foreground line-clamp-2 leading-snug">{th.note}</p>
                      )}

                      {shown.length > 0 && (
                        <Collapsible
                          open={thOpen}
                          onOpenChange={(o) => {
                            setOpenThemes((prev) => {
                              const next = new Set(prev);
                              if (o) next.add(th.id);
                              else next.delete(th.id);
                              return next;
                            });
                          }}
                        >
                          <CollapsibleTrigger asChild>
                            <button
                              type="button"
                              className="inline-flex items-center gap-1.5 rounded-full border border-border bg-muted/70 px-2 py-0.5 text-[11px] font-semibold text-foreground/80 hover:bg-accent hover:text-accent-foreground transition-colors cursor-pointer"
                            >
                              <span className="inline-flex items-center gap-0.5" aria-hidden="true">
                                {dots.map((c, di) => (
                                  <span key={di} className="size-1.5 rounded-full" style={{ background: c }} />
                                ))}
                              </span>
                              <span>
                                {shown.length} {presco ? (shown.length > 1 ? 'axes liés' : 'axe lié') : (shown.length > 1 ? 'notions liées' : 'notion liée')}
                              </span>
                              <ChevronDown className={`size-3 transition-transform ${thOpen ? 'rotate-180' : ''}`} />
                            </button>
                          </CollapsibleTrigger>
                          <CollapsibleContent className="pt-2 mt-1.5 border-t border-border/70">
                            <ul className="space-y-1">
                              {shown.map((n) => {
                                const ne = entryOf(cat, doc, n.matiereId);
                                return (
                                  <li key={n.id} className="flex items-start gap-1.5 text-xs">
                                    <span className="size-1.5 rounded-full mt-1.5 shrink-0" style={{ background: ne?.couleur || '#64748b' }} />
                                    <button
                                      type="button"
                                      onClick={() => setNotionDlgId(n.id)}
                                      className="text-left text-foreground hover:text-primary hover:underline cursor-pointer leading-snug"
                                    >
                                      {n.titre}
                                    </button>
                                  </li>
                                );
                              })}
                            </ul>
                          </CollapsibleContent>
                        </Collapsible>
                      )}
                    </article>
                  );
                })}
              </div>
            )}
          </section>

          {/* Autres notions groupées par matière */}
          <section className="space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                {pinnedIds.size > 0 ? (presco ? 'Autres axes' : 'Autres notions') : (presco ? 'Axes par domaine' : 'Notions par matière')}
              </h3>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-6 rounded-full px-2.5 text-[11px] font-semibold bg-card gap-1"
                onClick={() => {
                  setPickerTerm(i);
                  setPickerOpen(true);
                }}
              >
                <Plus className="size-3" />
                {presco ? 'Axe' : 'Notion'}
              </Button>
            </div>

            {looseBySubject.size === 0 ? (
              <p className="text-xs text-muted-foreground italic">
                {pinnedIds.size > 0 ? 'Toutes les notions ciblées sont dans vos thèmes.' : 'Aucune notion placée dans cette étape.'}
              </p>
            ) : (
              <div className="space-y-3">
                {[...looseBySubject.entries()].map(([sid, list]) => {
                  const e = entryOf(cat, doc, sid);
                  return (
                    <div key={sid} className="space-y-1">
                      <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-foreground/80 border-b border-border/80 pb-1">
                        <span className="size-2 rounded-full shrink-0" style={{ background: e?.couleur || '#64748b' }} />
                        <span className="truncate">{e?.nom || sid}</span>
                        <span className="ml-auto text-muted-foreground num">{list.length}</span>
                      </div>
                      <ul className="space-y-0.5">
                        {list.map((n) => {
                          const st = statusOf(data.perTerm[i], n.id);
                          const visits = data.visits.get(n.id) || 0;
                          const spiral = renderSpiralLabel(n.id);
                          const canReinvest = hasNext && visits > 0 && !data.targetSets[i + 1]?.has(n.id);
                          return (
                            <li
                              key={n.id}
                              className="group flex items-start gap-2 rounded-lg px-1.5 py-1.5 hover:bg-muted/70 transition-colors"
                            >
                              <span
                                aria-hidden="true"
                                title={STATUT_LABELS[st]}
                                className={`text-xs font-extrabold leading-5 w-3.5 text-center shrink-0 ${
                                  st === 'vu' || st === 'reinvesti'
                                    ? 'text-emerald-600'
                                    : st === 'planifie'
                                      ? 'text-blue-600'
                                      : 'text-muted-foreground/60'
                                }`}
                              >
                                {STATUS_GLYPHS[st]}
                              </span>

                              <div className="flex-1 min-w-0 space-y-1">
                                <button
                                  type="button"
                                  onClick={() => setNotionDlgId(n.id)}
                                  className="block text-left text-[13px] leading-snug text-foreground hover:text-primary cursor-pointer"
                                >
                                  {n.titre}
                                  {spiral && (
                                    <span className="ml-1.5 text-[11px] font-semibold text-muted-foreground num">
                                      {spiral}
                                    </span>
                                  )}
                                </button>

                                <div className="flex items-center gap-1.5 flex-wrap">
                                  {visits > 0 ? (
                                    <Badge
                                      variant="secondary"
                                      className="rounded-md bg-accent text-accent-foreground text-[11px] font-bold num px-1.5 py-0"
                                    >
                                      {visits}×
                                    </Badge>
                                  ) : (
                                    <span className="text-[11px] text-muted-foreground/70 num">0×</span>
                                  )}

                                  {canReinvest && (
                                    <Button
                                      type="button"
                                      variant="outline"
                                      size="sm"
                                      className="h-5 rounded-full px-2 text-[11px] font-semibold bg-card hover:bg-accent hover:text-accent-foreground hover:border-primary/40"
                                      onClick={() => moveOrCopyNotion(n.id, i, i + 1, { copy: true })}
                                    >
                                      Réinvestir
                                    </Button>
                                  )}
                                </div>
                              </div>

                              <div className="inline-flex items-center gap-0.5 shrink-0 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity">
                                {hasNext && (
                                  <Button
                                    type="button"
                                    variant="ghost"
                                    size="icon"
                                    className="size-6 text-muted-foreground hover:text-primary"
                                    title={`Reporter à l’Étape ${i + 2}`}
                                    aria-label={`Reporter à l’Étape ${i + 2}`}
                                    onClick={() => moveOrCopyNotion(n.id, i, i + 1)}
                                  >
                                    <ArrowRight className="size-3.5" />
                                  </Button>
                                )}
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="icon"
                                  className="size-6 text-muted-foreground hover:text-destructive"
                                  title={`Retirer de l’Étape ${i + 1}`}
                                  aria-label={`Retirer de l’Étape ${i + 1}`}
                                  onClick={() => setNotionInTerm(i, n.id, false)}
                                >
                                  <X className="size-3.5" />
                                </Button>
                              </div>
                            </li>
                          );
                        })}
                      </ul>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      </Card>
    );
  };

  // Suivi PDA filter predicate
  const passSuiviNotion = (n) => {
    const ySt = statusOf(data.year, n.id);
    if (suiviFilter === 'a_voir') return ySt === 'a_voir';
    if (suiviFilter === 'essentiel') return Boolean(n.essentiel) && ySt === 'a_voir';
    if (suiviFilter === 'objectifs') return data.allTargets.has(n.id);
    return true;
  };

  const printPlan = () => {
    const content = document.querySelector('[data-print-content="annual"]');
    if (!content) {
      showToast('Impossible de préparer le plan annuel pour l’impression.');
      return;
    }
    printHtml('annual', `<section class="print-annual">${content.innerHTML}</section>`);
  };

  return (
    <div className="space-y-4" data-print-content="annual">
      {/* En-tête de vue unifié */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-2.5">
          <h1 className="text-lg sm:text-xl font-extrabold tracking-tight text-foreground">
            Année {doc.year.libelle}
          </h1>

          {classNiveaux.length > 1 ? (
            <Select value={niveauId} onValueChange={setSelectedNiveau}>
              <SelectTrigger id="annual-level-select" name="annualLevel" className="h-8 w-auto min-w-[110px] bg-card text-xs font-semibold">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {classNiveaux.map((nv) => (
                  <SelectItem key={nv} value={nv}>
                    {niveauName(cat, nv) || shortNiveau(nv)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          ) : niveauId ? (
            <Badge variant="secondary" className="rounded-md bg-accent text-accent-foreground border border-primary/20 font-bold text-xs">
              {niveauName(cat, niveauId) || shortNiveau(niveauId)}
            </Badge>
          ) : null}

          <Tabs value={subMode} onValueChange={setSubMode}>
            <TabsList className="h-8">
              <TabsTrigger value="planner" className="gap-1.5 text-xs font-semibold">
                <LayoutGrid className="size-3.5" />
                Planificateur
              </TabsTrigger>
              <TabsTrigger value="suivi" className="gap-1.5 text-xs font-semibold">
                <ListChecks className="size-3.5" />
                Suivi PDA
              </TabsTrigger>
            </TabsList>
          </Tabs>
        </div>

        <Button
          type="button"
          variant="outline"
          size="sm"
          className="h-8 bg-card gap-1.5 text-xs font-semibold"
          onClick={printPlan}
        >
          <Printer className="size-3.5 text-muted-foreground" />
          Imprimer le plan
        </Button>
      </div>

      {/* ==================== ONGLET 1 : PLANIFICATEUR ==================== */}
      {subMode === 'planner' && (
        <div className="space-y-4">
          {/* Barre de contexte : Desktop (pilules + progress + CTA) / Mobile (Select 1 ligne = ZÉRO mur de 830px!) */}
          <Card className="p-3 sm:p-3.5 gap-0 shadow-xs space-y-2.5">
            {/* Filtre Matières Desktop */}
            <div className="hidden md:flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                aria-pressed={selectedSubject === ''}
                onClick={() => setSelectedSubject('')}
                className={`h-7 rounded-full px-3 text-xs font-semibold border transition-colors cursor-pointer ${
                  selectedSubject === ''
                    ? 'bg-accent text-accent-foreground border-primary/45'
                    : 'bg-card text-foreground border-border hover:border-input'
                }`}
              >
                Toutes
              </button>
              {data.subjects.map((s) => {
                const c = subjectCounts.get(s.id) || { placed: 0, total: 0 };
                const active = selectedSubject === s.id;
                const entry = entryOf(cat, doc, s.id);
                return (
                  <button
                    key={s.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setSelectedSubject(active ? '' : s.id)}
                    className={`inline-flex items-center gap-1.5 h-7 rounded-full px-2.5 text-xs font-medium border transition-colors cursor-pointer ${
                      active
                        ? 'bg-accent text-accent-foreground border-primary/45 font-semibold'
                        : 'bg-card text-foreground border-border hover:border-input'
                    }`}
                  >
                    <span className="size-2 rounded-full shrink-0" style={{ background: entry?.couleur || '#4338ca' }} />
                    <span>{s.nom}</span>
                    <span className="text-[11px] text-muted-foreground num">
                      {c.placed}/{c.total}
                    </span>
                  </button>
                );
              })}
            </div>

            {/* Filtre Matières Mobile (1 ligne compacte!) */}
            <div className="md:hidden">
              <Select
                value={selectedSubject || '__all__'}
                onValueChange={(v) => setSelectedSubject(v === '__all__' ? '' : v)}
              >
                <SelectTrigger id="annual-mobile-subject" name="annualMobileSubject" className="h-9 bg-card text-xs font-semibold">
                  <SelectValue placeholder="Toutes les matières" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="__all__">
                    Toutes les matières ({totalPlaced}/{allScopeNotions.length})
                  </SelectItem>
                  {data.subjects.map((s) => {
                    const c = subjectCounts.get(s.id) || { placed: 0, total: 0 };
                    return (
                      <SelectItem key={s.id} value={s.id}>
                        {s.nom} ({c.placed}/{c.total})
                      </SelectItem>
                    );
                  })}
                </SelectContent>
              </Select>
            </div>

            {/* Ligne de synthèse + CTA primaire plein indigo */}
            <div className="flex flex-wrap items-center justify-between gap-2.5 pt-2 border-t border-border">
              <div className="flex items-center gap-3 flex-wrap">
                <span className="text-xs sm:text-sm text-muted-foreground num">
                  <strong className="text-foreground font-bold">{totalPlaced}</strong> / {allScopeNotions.length}{' '}
                  {presco ? 'axes placés' : 'notions placées'}
                </span>
                <Progress value={placedPct} className="h-1.5 w-24 sm:w-28" />
              </div>

              <div className="flex items-center gap-2">
                {!presco && (
                  <Toggle
                    pressed={prioOnly}
                    onPressedChange={setPrioOnly}
                    variant="outline"
                    size="sm"
                    className="h-8 rounded-full px-3 text-xs font-semibold bg-card data-[state=on]:bg-accent data-[state=on]:text-accent-foreground data-[state=on]:border-primary/40 gap-1.5"
                  >
                    <Star className="size-3.5" />
                    Prioritaires
                  </Toggle>
                )}
                <Button
                  type="button"
                  size="sm"
                  className="h-8 gap-1.5 text-xs font-semibold shadow-xs"
                  onClick={() => {
                    setPickerTerm(mobileTerm);
                    setPickerOpen(true);
                  }}
                >
                  <Plus className="size-3.5" />
                  {presco ? 'Placer des axes' : 'Placer des notions'}
                </Button>
              </div>
            </div>
          </Card>

          {/* Mobile : sélecteur d'étape 1 colonne à la fois */}
          <div className="lg:hidden space-y-3">
            <Tabs value={String(mobileTerm)} onValueChange={(v) => setMobileTerm(Number(v))}>
              <TabsList className="grid w-full" style={{ gridTemplateColumns: `repeat(${doc.year.terms.length}, minmax(0, 1fr))` }}>
                {doc.year.terms.map((t, i) => (
                  <TabsTrigger key={t.id} value={String(i)} className="text-xs font-semibold num">
                    Étape {i + 1} ({data.targetSets[i]?.size || 0})
                  </TabsTrigger>
                ))}
              </TabsList>
            </Tabs>
            {doc.year.terms[mobileTerm] && renderTermColumn(doc.year.terms[mobileTerm], mobileTerm)}
          </div>

          {/* Desktop : grille 3 (ou 4) colonnes côte à côte */}
          <div
            className="hidden lg:grid gap-4 items-start"
            style={{ gridTemplateColumns: `repeat(${doc.year.terms.length}, minmax(0, 1fr))` }}
          >
            {doc.year.terms.map((term, i) => renderTermColumn(term, i))}
          </div>
        </div>
      )}

      {/* ==================== ONGLET 2 : SUIVI PDA ==================== */}
      {subMode === 'suivi' && (
        <div className="space-y-4">
          {/* Barre de filtres Suivi PDA */}
          <div className="flex flex-wrap items-center gap-2.5">
            <ToggleGroup
              type="single"
              value={suiviFilter}
              onValueChange={(v) => v && setSuiviFilter(v)}
              className="bg-card p-1 rounded-lg border border-border shadow-2xs"
            >
              {[
                ['all', 'Toutes'],
                ['essentiel', 'À prioriser'],
                ['objectifs', 'Objectifs'],
                ['a_voir', 'À voir'],
              ].map(([val, label]) => (
                <ToggleGroupItem
                  key={val}
                  value={val}
                  size="sm"
                  className="h-7 px-2.5 text-xs font-semibold data-[state=on]:bg-accent data-[state=on]:text-accent-foreground"
                >
                  {label}
                </ToggleGroupItem>
              ))}
            </ToggleGroup>

            <Select
              value={selectedSubject || '__all__'}
              onValueChange={(v) => setSelectedSubject(v === '__all__' ? '' : v)}
            >
              <SelectTrigger id="suivi-subject-select" name="suiviSubject" className="h-9 w-[220px] bg-card text-xs font-semibold">
                <SelectValue placeholder="Matière : Toutes" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="__all__">Toutes les matières</SelectItem>
                {data.subjects.map((s) => (
                  <SelectItem key={s.id} value={s.id}>{s.nom}</SelectItem>
                ))}
              </SelectContent>
            </Select>

            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-9 bg-card text-xs font-semibold"
              onClick={toggleAllCollapsed}
            >
              {allCollapsed ? 'Déplier tout' : 'Replier tout'}
            </Button>
          </div>

          {/* Cartes de synthèse d'étapes (sans faux hover lift, grille KPI 3 colonnes alignées) */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
            {doc.year.terms.map((t, i) => {
              const s = termSummary(doc, cat, data.subjects, t, {
                ...scope,
                statuses: data.perTerm[i],
                evalMap: data.evalTerm[i],
              });
              const info = t.debut ? termWeekInfo(doc, t.debut) : null;
              const isCurrent = t.id === activeTermId;
              const weight = !presco && doc.year.terms.length === 3 ? cat.ponderationEtapes?.[t.id] : null;
              const tot = COV_ORDER.reduce((acc, k) => acc + s.notions[k], 0) || 1;

              return (
                <Card
                  key={t.id}
                  className={`p-4 flex flex-col gap-3 shadow-xs ${
                    isCurrent ? 'border-primary/40 ring-1 ring-primary/15' : ''
                  }`}
                >
                  <div>
                    <div className="flex items-center gap-2">
                      <h2 className="text-base font-extrabold text-foreground">Étape {i + 1}</h2>
                      {weight && (
                        <Badge variant="outline" className="rounded-md bg-muted text-muted-foreground text-[11px] font-bold num px-1.5 py-0">
                          {weight} %
                        </Badge>
                      )}
                      {isCurrent && (
                        <Badge variant="secondary" className="rounded-md bg-accent text-accent-foreground border border-primary/20 text-[11px] font-bold px-1.5 py-0">
                          En cours
                        </Badge>
                      )}
                    </div>
                    <p className="text-xs text-muted-foreground num mt-0.5">
                      {formatDate(t.debut, { day: 'numeric', month: 'short' })} → {formatDate(t.fin, { day: 'numeric', month: 'short' })}
                      {info ? ` · ${info.total} sem.` : ''}
                    </p>
                  </div>

                  <div className="space-y-1.5">
                    <p className="text-xs text-muted-foreground">
                      {s.basedOnTargets ? `Progression sur ${s.targetCount} objectifs d’étape` : 'Toutes les notions du niveau'}
                    </p>
                    <div className="flex h-2 rounded-full overflow-hidden bg-muted border border-border">
                      {COV_ORDER.map((k) => (
                        <span key={k} className={COV_COLORS[k]} style={{ width: `${(s.notions[k] / tot) * 100}%` }} />
                      ))}
                    </div>
                    <div className="flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-muted-foreground num">
                      {COV_ORDER.map((k) => (
                        <span key={k} className="inline-flex items-center gap-1">
                          <span className={`size-2 rounded-full ${COV_COLORS[k]}`} />
                          {STATUT_LABELS[k]} {s.notions[k]}
                        </span>
                      ))}
                    </div>
                  </div>

                  {/* Grille KPI 3 colonnes égales */}
                  <dl className="grid grid-cols-3 gap-2 pt-2 border-t border-border text-xs num">
                    <div>
                      <dt className="text-muted-foreground text-[11px]">Séances faites</dt>
                      <dd className="font-bold text-foreground mt-0.5">
                        {s.lessons.faite} / {s.lessons.faite + s.lessons.planifiee}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-muted-foreground text-[11px]">Évaluations</dt>
                      <dd className="font-bold text-foreground mt-0.5">
                        {s.evalDone} · {s.evalPlanned} prév.
                      </dd>
                    </div>
                    <div>
                      <dt className="text-muted-foreground text-[11px]">Annulées</dt>
                      <dd className="font-bold text-foreground mt-0.5">{s.lessons.annulee}</dd>
                    </div>
                  </dl>

                  <div className="mt-auto space-y-2 pt-1">
                    {s.missingEvalTargets > 0 && (
                      <button
                        type="button"
                        onClick={() => setBilanDlg({ open: true, termIndex: i })}
                        className="w-full flex items-center gap-1.5 rounded-md border border-amber-300 bg-amber-50 dark:bg-amber-950/40 dark:border-amber-800 px-2.5 py-1.5 text-xs font-semibold text-amber-800 dark:text-amber-200 hover:border-amber-400 cursor-pointer text-left"
                      >
                        <AlertTriangle className="size-3.5 shrink-0" />
                        <span className="truncate">
                          {s.missingEvalTargets} compétence{s.missingEvalTargets > 1 ? 's' : ''} au bulletin sans évaluation
                        </span>
                      </button>
                    )}
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="w-full h-8 bg-card gap-1.5 text-xs font-semibold"
                      onClick={() => setBilanDlg({ open: true, termIndex: i })}
                    >
                      <BarChart3 className="size-3.5 text-primary" />
                      Mini-bilan d’étape
                    </Button>
                  </div>
                </Card>
              );
            })}
          </div>

          {/* Mobile : choix d'étape pour éviter un tableau trop large */}
          <div className="md:hidden">
            <Tabs value={String(mobileTerm)} onValueChange={(v) => setMobileTerm(Number(v))}>
              <TabsList className="grid w-full" style={{ gridTemplateColumns: `repeat(${doc.year.terms.length}, minmax(0, 1fr))` }}>
                {doc.year.terms.map((t, i) => (
                  <TabsTrigger key={t.id} value={String(i)} className="text-xs font-semibold">
                    Étape {i + 1}
                  </TabsTrigger>
                ))}
              </TabsList>
            </Tabs>
          </div>

          {/* Matrices par matière (Spec sheet) */}
          <div className="space-y-5">
            {data.subjects
              .filter((s) => !selectedSubject || s.id === selectedSubject)
              .map((s) => {
                const comps = competencesFor(cat, s.id, niveauId ? [niveauId] : [])
                  .map((c) => ({ ...c, notions: c.notions.filter(passSuiviNotion) }))
                  .filter((c) => c.notions.length || suiviFilter === 'all');
                if (!comps.length) return null;
                const entry = entryOf(cat, doc, s.id);

                return (
                  <section key={s.id} className="space-y-2">
                    <h3 className="flex items-center gap-2 text-base font-extrabold text-foreground">
                      <span className="w-1.5 h-5 rounded-full" style={{ background: entry?.couleur || '#4338ca' }} />
                      {s.nom}
                    </h3>

                    <Card className="py-0 gap-0 overflow-hidden shadow-xs">
                      <Table>
                        <TableHeader>
                          <TableRow className="bg-muted/60 hover:bg-muted/60">
                            <TableHead className="text-xs font-bold">Compétence / notion</TableHead>
                            <TableHead className="hidden sm:table-cell w-[64px] text-center text-xs font-bold">Repère</TableHead>
                            {doc.year.terms.map((t, i) => (
                              <TableHead
                                key={t.id}
                                className={`w-[128px] text-xs font-bold ${i === mobileTerm ? '' : 'hidden md:table-cell'}`}
                              >
                                Étape {i + 1}
                              </TableHead>
                            ))}
                            <TableHead className="w-[116px] text-xs font-bold">Année</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {comps.map((c) => {
                            const closed = collapsedKeys.has(c.id);
                            const evaluable = isBulletinEvaluable(cat, c, niveauId);
                            const weightTag = !presco ? competenceWeightLabel(cat, c, niveauId) : '';
                            const meqTag = !presco && hasEpreuveMEQ(c, niveauId);
                            const totalDone = data.evalTerm.reduce((sum, m) => sum + (m.get(c.id)?.done || 0), 0);
                            const groups = groupByCategory(c.notions);

                            return (
                              <React.Fragment key={c.id}>
                                <TableRow className="bg-muted/45 hover:bg-muted/65">
                                  <TableCell colSpan={2} className="font-bold text-foreground py-2.5">
                                    <button
                                      type="button"
                                      onClick={() => toggleCollapse(c.id)}
                                      className="inline-flex items-center gap-2 text-left cursor-pointer hover:text-primary"
                                    >
                                      <ChevronDown className={`size-3.5 text-muted-foreground transition-transform shrink-0 ${closed ? '-rotate-90' : ''}`} />
                                      <span>{c.nom}</span>
                                      <span className="text-xs font-semibold text-muted-foreground num">{c.notions.length}</span>
                                      {weightTag && (
                                        <Badge variant="outline" className="rounded-md bg-card text-[10.5px] font-semibold px-1.5 py-0">
                                          {weightTag}
                                        </Badge>
                                      )}
                                      {meqTag && (
                                        <Badge variant="secondary" className="rounded-md bg-accent text-accent-foreground text-[10.5px] font-bold px-1.5 py-0">
                                          Épreuve MEQ
                                        </Badge>
                                      )}
                                    </button>
                                  </TableCell>

                                  {evaluable ? (
                                    <>
                                      {doc.year.terms.map((t, i) => {
                                        const ev = data.evalTerm[i].get(c.id) || { done: 0, planned: 0 };
                                        const targeted = data.evalTargetSets[i].has(c.id);
                                        const missing = targeted && ev.done + ev.planned === 0;
                                        return (
                                          <TableCell
                                            key={t.id}
                                            className={`py-2 ${i === mobileTerm ? '' : 'hidden md:table-cell'}`}
                                          >
                                            <div className="flex flex-col items-start gap-1">
                                              <Button
                                                type="button"
                                                size="sm"
                                                variant={targeted ? 'secondary' : 'outline'}
                                                aria-pressed={targeted}
                                                onClick={() => toggleEvalComp(i, c.id)}
                                                className={`h-6 px-2 text-[11px] font-semibold gap-1 ${
                                                  targeted ? 'bg-accent text-accent-foreground border border-primary/40' : 'bg-card'
                                                }`}
                                              >
                                                <ClipboardCheck className="size-3" />
                                                Bulletin
                                              </Button>
                                              <span className={`text-[11px] num ${missing ? 'text-amber-700 dark:text-amber-300 font-semibold' : 'text-muted-foreground'}`}>
                                                {missing ? '0 éval.' : `${ev.done} faite${ev.done > 1 ? 's' : ''}${ev.planned ? ` · ${ev.planned} prév.` : ''}`}
                                              </span>
                                            </div>
                                          </TableCell>
                                        );
                                      })}
                                      <TableCell className="text-xs font-bold num text-foreground">
                                        {totalDone} éval.
                                      </TableCell>
                                    </>
                                  ) : (
                                    <>
                                      <TableCell colSpan={doc.year.terms.length} className="text-xs text-muted-foreground font-normal">
                                        {c.rattachBulletinId
                                          ? `Volet connaissances — évalué via « ${cat.competenceById.get(c.rattachBulletinId)?.nom || 'Écrire'} »`
                                          : 'Exploration — non noté au bulletin'}
                                      </TableCell>
                                      <TableCell className="text-xs text-muted-foreground">—</TableCell>
                                    </>
                                  )}
                                </TableRow>

                                {!closed &&
                                  groups.map((g, gi) => (
                                    <React.Fragment key={`${c.id}-g-${gi}`}>
                                      {groups.length > 1 && g.categorie && (
                                        <TableRow className="bg-muted/20 hover:bg-muted/20">
                                          <TableCell colSpan={doc.year.terms.length + 3} className="py-1.5 pl-7 text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                                            {g.categorie} <span className="num ml-1">({g.notions.length})</span>
                                          </TableCell>
                                        </TableRow>
                                      )}
                                      {g.notions.map((n) => {
                                        const badges = progressionBadges(cat, n, niveauId ? [niveauId] : []);
                                        const yearSt = statusOf(data.year, n.id);
                                        const visits = data.visits.get(n.id) || 0;
                                        return (
                                          <TableRow key={n.id} className="hover:bg-accent/25">
                                            <TableCell className="py-2 text-xs sm:text-[13px]">
                                              <button
                                                type="button"
                                                onClick={() => setNotionDlgId(n.id)}
                                                className="text-left text-foreground hover:text-primary hover:underline cursor-pointer leading-snug"
                                              >
                                                {n.titre}
                                                {n.essentiel && !presco && (
                                                  <span className="inline-block size-1.5 rounded-full bg-amber-500 ml-1.5 align-middle" title="Apprentissage à prioriser" />
                                                )}
                                              </button>
                                            </TableCell>
                                            <TableCell className="hidden sm:table-cell text-center text-xs font-bold text-primary">
                                              {badges.map((b) => b.symbole).join(' ') || '—'}
                                            </TableCell>
                                            {doc.year.terms.map((t, ti) => {
                                              const st = statusOf(data.perTerm[ti], n.id);
                                              const targeted = data.targetSets[ti].has(n.id);
                                              return (
                                                <TableCell
                                                  key={t.id}
                                                  className={`py-1.5 ${ti === mobileTerm ? '' : 'hidden md:table-cell'}`}
                                                >
                                                  {/* Grammaire unifiée : 1 seul style cohérent (bordure 1px neutre vs rempli accent si ciblé) */}
                                                  <button
                                                    type="button"
                                                    aria-pressed={targeted}
                                                    onClick={() => setNotionInTerm(ti, n.id, !targeted)}
                                                    title={targeted ? 'Objectif ciblé — cliquer pour retirer' : 'Cliquer pour cibler dans cette étape'}
                                                    className={`inline-flex items-center gap-1.5 h-7 rounded-full px-2.5 text-xs font-semibold border transition-colors cursor-pointer ${
                                                      targeted
                                                        ? 'bg-accent border-primary/45 text-accent-foreground'
                                                        : 'bg-card border-border text-muted-foreground hover:border-primary/45 hover:text-foreground'
                                                    }`}
                                                  >
                                                    <Target className={`size-3 shrink-0 ${targeted ? 'text-primary' : 'opacity-45'}`} />
                                                    <span className={`size-1.5 rounded-full shrink-0 ${STATUS_DOT[st]}`} />
                                                    <span>{STATUT_LABELS[st]}</span>
                                                  </button>
                                                </TableCell>
                                              );
                                            })}
                                            <TableCell className="py-1.5">
                                              <button
                                                type="button"
                                                onClick={() => setNotionDlgId(n.id)}
                                                className="inline-flex items-center gap-1.5 rounded-md border border-border bg-card px-2 py-0.5 text-xs font-semibold hover:border-primary/45 cursor-pointer"
                                              >
                                                <span className={`size-1.5 rounded-full ${STATUS_DOT[yearSt]}`} />
                                                <span>{STATUT_LABELS[yearSt]}</span>
                                                {visits > 0 && <span className="text-primary num ml-0.5">{visits}×</span>}
                                              </button>
                                            </TableCell>
                                          </TableRow>
                                        );
                                      })}
                                    </React.Fragment>
                                  ))}
                              </React.Fragment>
                            );
                          })}
                        </TableBody>
                      </Table>
                    </Card>
                  </section>
                );
              })}
          </div>
        </div>
      )}

      {/* Tiroir Sheet « Placer des notions » */}
      <PlannerPickerSheet
        open={pickerOpen}
        onOpenChange={setPickerOpen}
        cat={cat}
        doc={doc}
        data={data}
        allNotions={allScopeNotions}
        selectedSubjectId={selectedSubject}
        onClearSubject={() => setSelectedSubject('')}
        targetTerm={pickerTerm}
        onTargetTermChange={setPickerTerm}
        onToggleNotion={setNotionInTerm}
      />

      {/* Modales auxiliaires */}
      <ThemeEditorDialog
        open={themeDlg.open}
        onOpenChange={(o) => setThemeDlg((s) => ({ ...s, open: o }))}
        doc={doc}
        termIndex={themeDlg.termIndex}
        theme={themeDlg.theme}
        niveauId={niveauId}
        groupId={scope.groupId}
        onSave={saveTheme}
        onDelete={deleteTheme}
      />

      <BulletinPickerDialog
        open={bulletinDlg.open}
        onOpenChange={(o) => setBulletinDlg((s) => ({ ...s, open: o }))}
        cat={cat}
        doc={doc}
        subjects={data.subjects}
        termIndex={bulletinDlg.termIndex}
        niveauId={niveauId}
        selectedIds={[...(data.evalTargetSets[bulletinDlg.termIndex] || [])]}
        onSave={(ids) => saveBulletinCompetences(bulletinDlg.termIndex, ids)}
      />

      <TermBilanDialog
        open={bilanDlg.open}
        onOpenChange={(o) => setBilanDlg((s) => ({ ...s, open: o }))}
        cat={cat}
        doc={doc}
        subjects={data.subjects}
        termIndex={bilanDlg.termIndex}
        data={data}
        scope={scope}
      />

      <NotionDetailDialog
        open={Boolean(notionDlgId)}
        onOpenChange={(o) => !o && setNotionDlgId('')}
        cat={cat}
        doc={doc}
        notionId={notionDlgId}
        niveauId={niveauId}
        groupId={scope.groupId}
        data={data}
        onCommit={commit}
      />
    </div>
  );
}
