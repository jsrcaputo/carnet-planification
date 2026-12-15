import React, { useMemo, useState } from 'react';
import { Check, Plus, Search, X } from 'lucide-react';
import { entryOf, groupByCategory, isPrescolaire } from '../../../js/catalog.js';
import { normalizeText } from '../../../js/util.js';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { ScrollArea } from '@/components/ui/scroll-area';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';

export default function PlannerPickerSheet({
  open,
  onOpenChange,
  cat,
  doc,
  data,
  allNotions,
  selectedSubjectId,
  onClearSubject,
  targetTerm,
  onTargetTermChange,
  onToggleNotion,
  niveauId,
}) {
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState('unplaced');
  const presco = isPrescolaire(cat, doc);

  const scoped = useMemo(
    () => (selectedSubjectId ? allNotions.filter((n) => n.matiereId === selectedSubjectId) : allNotions),
    [allNotions, selectedSubjectId],
  );

  const counts = useMemo(() => ({
    unplaced: scoped.filter((n) => !data.allTargets.has(n.id)).length,
    prio: scoped.filter((n) => n.essentiel && !data.allTargets.has(n.id)).length,
    all: scoped.length,
  }), [scoped, data.allTargets]);

  const groupedBySubject = useMemo(() => {
    const terms = normalizeText(query).split(/\s+/).filter(Boolean);
    const filtered = scoped.filter((n) => {
      if (filter === 'unplaced' && data.allTargets.has(n.id)) return false;
      if (filter === 'prio' && (!n.essentiel || data.allTargets.has(n.id))) return false;
      if (terms.length) {
        const hay = n._searchNorm || normalizeText(`${n.titre} ${n.categorie || ''} ${n.portee || ''}`);
        return terms.every((w) => hay.includes(w));
      }
      return true;
    });

    const map = new Map();
    for (const n of filtered) {
      if (!map.has(n.matiereId)) map.set(n.matiereId, []);
      map.get(n.matiereId).push(n);
    }
    return [...map.entries()].map(([sid, list]) => ({
      sid,
      entry: entryOf(cat, doc, sid),
      categories: groupByCategory(list),
      total: list.length,
    }));
  }, [scoped, filter, query, data.allTargets, cat, doc]);

  const selEntry = selectedSubjectId ? entryOf(cat, doc, selectedSubjectId) : null;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex h-[min(90dvh,820px)] w-[min(94vw,760px)] max-w-none flex-col gap-0 overflow-hidden p-0 sm:max-w-3xl">
        <DialogHeader className="px-5 pt-5 pb-3 border-b border-border space-y-1.5">
          <div className="flex items-center justify-between gap-2 pr-6">
            <DialogTitle className="text-base font-bold">
              Placer des notions
            </DialogTitle>
            {selEntry && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-6 rounded-full text-xs gap-1.5 px-2.5"
                onClick={onClearSubject}
              >
                <span className="size-2 rounded-full" style={{ background: selEntry.couleur }} />
                <span className="max-w-[120px] truncate">{selEntry.nom}</span>
                <X className="size-3" />
              </Button>
            )}
          </div>
          <DialogDescription className="text-xs">
            Choisissez l’étape cible puis cliquez sur + pour placer chaque notion dans votre plan annuel.
          </DialogDescription>
        </DialogHeader>

        <div className="px-5 pt-3 pb-2 space-y-2.5 border-b border-border bg-muted/30">
          <div className="space-y-1">
            <span className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
              Étape cible
            </span>
            <Tabs value={String(targetTerm)} onValueChange={(v) => onTargetTermChange(Number(v))}>
              <TabsList className="grid w-full" style={{ gridTemplateColumns: `repeat(${doc.year.terms.length}, minmax(0, 1fr))` }}>
                {doc.year.terms.map((t, ti) => (
                  <TabsTrigger key={t.id} value={String(ti)} className="text-xs font-semibold">
                    Étape {ti + 1}
                  </TabsTrigger>
                ))}
              </TabsList>
            </Tabs>
          </div>

          <div className="relative">
            <Search className="size-4 text-muted-foreground absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <Input
              id="annual-picker-search"
              name="annualPickerSearch"
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Filtrer notions, catégories…"
              className="pl-8 h-8 text-xs bg-card"
            />
          </div>

          <ToggleGroup
            type="single"
            value={filter}
            onValueChange={(v) => v && setFilter(v)}
            className="justify-start gap-1.5"
          >
            <ToggleGroupItem
              value="unplaced"
              size="sm"
              className="h-7 rounded-full px-2.5 text-xs border border-border bg-card data-[state=on]:bg-accent data-[state=on]:text-accent-foreground data-[state=on]:border-primary/40"
            >
              Non placées ({counts.unplaced})
            </ToggleGroupItem>
            {!presco && (
              <ToggleGroupItem
                value="prio"
                size="sm"
                className="h-7 rounded-full px-2.5 text-xs border border-border bg-card data-[state=on]:bg-accent data-[state=on]:text-accent-foreground data-[state=on]:border-primary/40"
              >
                Essentielles ({counts.prio})
              </ToggleGroupItem>
            )}
            <ToggleGroupItem
              value="all"
              size="sm"
              className="h-7 rounded-full px-2.5 text-xs border border-border bg-card data-[state=on]:bg-accent data-[state=on]:text-accent-foreground data-[state=on]:border-primary/40"
            >
              Toutes ({counts.all})
            </ToggleGroupItem>
          </ToggleGroup>
        </div>

        <ScrollArea className="min-h-0 flex-1 px-5 py-3">
          {groupedBySubject.length === 0 ? (
            <p className="text-sm text-muted-foreground text-center py-8">
              Aucune notion à afficher pour ce filtre.
            </p>
          ) : (
            <div className="space-y-4">
              {groupedBySubject.map(({ sid, entry, categories, total }) => (
                <section key={sid} className="space-y-2">
                  <div className="sticky top-0 z-10 flex items-center gap-2 bg-card/95 backdrop-blur py-1 border-b border-border text-xs font-bold uppercase tracking-wider text-foreground">
                    <span className="size-2 rounded-full shrink-0" style={{ background: entry?.couleur || '#4338ca' }} />
                    <span className="truncate">{entry?.nom || sid}</span>
                    <Badge variant="outline" className="ml-auto rounded-md text-[10px] num px-1.5 py-0">
                      {total}
                    </Badge>
                  </div>

                  {categories.map((g, gi) => (
                    <div key={`${sid}-${gi}`} className="space-y-1">
                      {g.categorie && (
                        <p className="text-[11px] font-semibold text-muted-foreground pt-1">{g.categorie}</p>
                      )}
                      <ul className="divide-y divide-border/70">
                        {g.notions.map((n) => {
                          const inTarget = data.targetSets[targetTerm]?.has(n.id);
                          const portee = n.portee?.[niveauId]
                            || Object.values(n.portee || {}).find(Boolean)
                            || '';
                          return (
                            <li key={n.id} className="py-2 flex items-start justify-between gap-2.5">
                              <div className="min-w-0">
                                <p className="text-xs font-medium text-foreground leading-snug">
                                  {n.titre}
                                  {n.essentiel && !presco && (
                                    <span
                                      className="inline-block size-1.5 rounded-full bg-amber-500 ml-1.5 align-middle"
                                      title="Apprentissage à prioriser"
                                    />
                                  )}
                                </p>
                                {portee && (
                                  <p className="text-[11px] text-muted-foreground line-clamp-2 mt-0.5">{portee}</p>
                                )}
                              </div>
                              <Button
                                type="button"
                                size="sm"
                                variant={inTarget ? 'secondary' : 'outline'}
                                onClick={() => onToggleNotion(targetTerm, n.id, !inTarget)}
                                className={`h-7 px-2 text-xs font-bold shrink-0 ${
                                  inTarget
                                    ? 'bg-accent text-accent-foreground border border-primary/40'
                                    : 'bg-card'
                                }`}
                              >
                                {inTarget ? (
                                  <>
                                    <Check className="size-3 mr-1" />
                                    É{targetTerm + 1}
                                  </>
                                ) : (
                                  <>
                                    <Plus className="size-3 mr-1" />
                                    É{targetTerm + 1}
                                  </>
                                )}
                              </Button>
                            </li>
                          );
                        })}
                      </ul>
                    </div>
                  ))}
                </section>
              ))}
            </div>
          )}
        </ScrollArea>
      </DialogContent>
    </Dialog>
  );
}
