import React, { useEffect, useMemo, useState } from 'react';
import { BarChart3, ChevronDown, ChevronRight, Search } from 'lucide-react';
import { usePlanif } from '@/context/PlanifContext';
import { entryOf, niveauName, trackedSubjects } from '../../js/catalog.js';
import {
  notionMasteryInScope,
  notionVisitCounts,
  scopeNotions,
  setNotionMastery,
} from '../../js/coverage.js';
import { normalizeText } from '../../js/util.js';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Progress } from '@/components/ui/progress';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Toggle } from '@/components/ui/toggle';

export default function DashboardView() {
  const { cat, doc, activeGroupId, commit } = usePlanif();
  const [query, setQuery] = useState('');
  const [niveauId, setNiveauId] = useState('');
  const [openSubjects, setOpenSubjects] = useState(() => new Set());

  const group = doc.groups.find((item) => item.id === activeGroupId);
  const levels = group?.niveauIds?.length ? group.niveauIds : doc.profile.niveauIds;
  const selectedLevel = levels.includes(niveauId) ? niveauId : levels[0] || '';

  useEffect(() => {
    if (!levels.includes(niveauId)) setNiveauId(levels[0] || '');
  }, [levels, niveauId]);

  const subjects = useMemo(
    () => trackedSubjects(cat, doc, '', activeGroupId),
    [cat, doc, activeGroupId],
  );
  const notions = useMemo(
    () => scopeNotions(subjects, selectedLevel),
    [subjects, selectedLevel],
  );
  const scope = { groupId: activeGroupId, niveauId: selectedLevel };
  const visits = useMemo(() => notionVisitCounts(doc, scope), [doc, activeGroupId, selectedLevel]);
  const mastery = useMemo(
    () => notionMasteryInScope(doc, scope),
    [doc, activeGroupId, selectedLevel],
  );
  const viewedCount = notions.filter((notion) => (visits.get(notion.id) || 0) > 0).length;
  const acquiredCount = notions.filter((notion) => (mastery.counts.get(notion.id) || 0) > 0).length;
  const filteredNotions = useMemo(() => {
    const terms = normalizeText(query).split(/\s+/).filter(Boolean);
    return notions.filter((notion) => terms.every((term) => notion._searchNorm.includes(term)));
  }, [notions, query]);
  const groupedNotions = useMemo(() => {
    const grouped = new Map();
    filteredNotions.forEach((notion) => {
      if (!grouped.has(notion.matiereId)) grouped.set(notion.matiereId, []);
      grouped.get(notion.matiereId).push(notion);
    });
    return [...grouped.entries()];
  }, [filteredNotions]);
  const masteryGroupId = activeGroupId || mastery.groupId;
  const canEditMastery = Boolean(masteryGroupId && selectedLevel);

  const toggleAcquired = (notionId, value) => {
    if (!canEditMastery) return;
    commit((draft) => {
      setNotionMastery(draft, {
        groupId: masteryGroupId,
        niveauId: selectedLevel,
        notionId,
      }, value);
    }, { undoLabel: 'acquis PDA' });
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <BarChart3 className="size-5 text-primary" aria-hidden="true" />
          <h1 className="text-xl font-extrabold tracking-tight">Tableau de bord</h1>
          <Badge variant="outline" className="rounded-md">{doc.year.libelle}</Badge>
        </div>
        <p className="text-sm text-muted-foreground">
          {group?.nom || 'Tous les groupes'}{selectedLevel ? ` · ${niveauName(cat, selectedLevel)}` : ''}
        </p>
      </div>

      <Card className="gap-0 py-0 shadow-xs">
        <CardHeader className="border-b border-border px-4 py-3">
          <CardTitle className="text-base sm:text-lg font-bold">Progression</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3 px-4 py-3">
          <div className="flex flex-wrap gap-x-5 gap-y-1 text-sm">
            <span><strong className="num">{viewedCount}</strong> vues</span>
            <span><strong className="num">{acquiredCount}</strong> acquises</span>
            <span className="text-muted-foreground"><strong className="num">{notions.length}</strong> notions suivies</span>
          </div>
          <Progress value={notions.length ? (viewedCount / notions.length) * 100 : 0} aria-label="Progression des notions vues" />
          <p className="text-xs text-muted-foreground">
            La progression reflète les notions abordées dans les séances faites; « Acquis » demeure un choix manuel.
          </p>
        </CardContent>
      </Card>

      <Card className="gap-0 py-0 shadow-xs">
        <CardHeader className="border-b border-border px-4 py-3">
          <CardTitle className="text-sm font-bold">Notions du programme</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-3 px-4 py-3">
          <div className="relative">
            <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
            <Input
              id="dashboard-search"
              name="dashboardSearch"
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Rechercher une notion…"
              className="pl-9"
            />
          </div>
          {levels.length > 1 && (
            <Select name="dashboardLevel" value={selectedLevel || '__all'} onValueChange={(value) => setNiveauId(value === '__all' ? '' : value)}>
              <SelectTrigger id="dashboard-level" className="w-full" aria-label="Filtrer par niveau">
                <SelectValue placeholder="Tous les niveaux" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="__all">Tous les niveaux</SelectItem>
                {levels.map((id) => <SelectItem key={id} value={id}>{niveauName(cat, id)}</SelectItem>)}
              </SelectContent>
            </Select>
          )}
        </CardContent>
      </Card>

      <Card className="gap-0 overflow-hidden py-0 shadow-xs">
        {groupedNotions.length > 0 ? (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Notion</TableHead>
                <TableHead className="w-14 sm:w-20 text-center">Vues</TableHead>
                <TableHead className="w-20 sm:w-24 text-center">Acquis</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {groupedNotions.map(([id, items]) => {
                const subject = entryOf(cat, doc, id);
                const isOpen = Boolean(query.trim()) || openSubjects.has(id);
                return (
                  <React.Fragment key={id}>
                    <TableRow className="bg-muted/50 hover:bg-muted/50">
                      <TableCell colSpan={3} className="p-0">
                        <button
                          type="button"
                          className="flex w-full items-center gap-2 px-3 py-2 text-left font-semibold hover:bg-muted"
                          aria-expanded={isOpen}
                          onClick={() => setOpenSubjects((current) => {
                            const next = new Set(current);
                            if (next.has(id)) next.delete(id);
                            else next.add(id);
                            return next;
                          })}
                        >
                          {isOpen
                            ? <ChevronDown className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                            : <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />}
                          <span className="inline-block size-2 shrink-0 rounded-full" style={{ backgroundColor: subject.couleur }} />
                          <span>{subject.nom}</span>
                          <span className="ml-auto text-xs font-normal text-muted-foreground num">{items.length}</span>
                        </button>
                      </TableCell>
                    </TableRow>
                    {isOpen && items.map((notion) => {
                      const count = visits.get(notion.id) || 0;
                      const acquired = (mastery.counts.get(notion.id) || 0) > 0;
                      return (
                        <TableRow key={notion.id}>
                          <TableCell className="whitespace-normal text-xs sm:text-sm leading-snug">{notion.titre}</TableCell>
                          <TableCell className="text-center w-14 sm:w-20">
                            {count > 0
                              ? (
                                <Badge
                                  variant="secondary"
                                  className="rounded-md bg-accent text-accent-foreground border border-primary/20 px-1.5 py-0 text-xs font-bold num"
                                >
                                  {count}×
                                </Badge>
                              )
                              : <span className="text-xs text-muted-foreground/70 num">0×</span>}
                          </TableCell>
                          <TableCell className="text-center w-20 sm:w-24">
                            <Toggle
                              variant="outline"
                              size="sm"
                              pressed={acquired}
                              disabled={!canEditMastery}
                              onPressedChange={(value) => toggleAcquired(notion.id, value)}
                              aria-label={`${acquired ? 'Retirer Acquis' : 'Marquer Acquis'} : ${notion.titre}`}
                              className="h-7 px-2.5 text-xs bg-card data-[state=on]:bg-emerald-50 data-[state=on]:text-emerald-700 data-[state=on]:border-emerald-300 dark:data-[state=on]:bg-emerald-950/50 dark:data-[state=on]:text-emerald-300 dark:data-[state=on]:border-emerald-800"
                            >
                              Acquis
                            </Toggle>
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </React.Fragment>
                );
              })}
            </TableBody>
          </Table>
        ) : (
          <p className="p-6 text-center text-sm text-muted-foreground">
            {notions.length ? 'Aucune notion ne correspond à ces filtres.' : 'Aucune notion suivie pour ce groupe et ce niveau.'}
          </p>
        )}
      </Card>
      {!canEditMastery && mastery.total > 1 && (
        <p className="text-xs text-muted-foreground">Choisissez un groupe dans la barre supérieure pour modifier les acquis.</p>
      )}
    </div>
  );
}
