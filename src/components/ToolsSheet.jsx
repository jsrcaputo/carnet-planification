import React, { useMemo, useState } from 'react';
import { CheckSquare, FileText, Lightbulb, Plus, Trash2 } from 'lucide-react';
import { usePlanif } from '@/context/PlanifContext';
import { mondayOf, addDays, formatDate } from '../../js/calendar.js';
import { entryOf } from '../../js/catalog.js';
import { uid } from '../../js/util.js';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Textarea } from '@/components/ui/textarea';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Badge } from '@/components/ui/badge';
import { ScrollArea } from '@/components/ui/scroll-area';

export default function ToolsSheet() {
  const { cat, doc, date, toolsSheet, setToolsSheet, commit } = usePlanif();
  const [newReminder, setNewReminder] = useState('');
  const [newIdea, setNewIdea] = useState('');

  const monday = mondayOf(date);
  const weekLabel = `${formatDate(monday, { day: 'numeric', month: 'short' })} – ${formatDate(addDays(monday, 4), { day: 'numeric', month: 'short' })}`;
  const memoValue = doc?.weekMemos?.[monday] || '';

  const reminders = useMemo(() => {
    if (!doc) return [];
    return Object.entries(doc.prepCustom || {}).flatMap(([week, items]) =>
      week <= monday
        ? items.filter((item) => week === monday || !item.done).map((item) => ({ ...item, week }))
        : [],
    );
  }, [doc, monday]);

  const handleMemoChange = (val) => {
    commit((d) => {
      d.weekMemos = d.weekMemos || {};
      if (val.trim()) d.weekMemos[monday] = val;
      else delete d.weekMemos[monday];
    }, { undoLabel: 'mémo de semaine' });
  };

  const handleAddReminder = (e) => {
    e.preventDefault();
    const text = newReminder.trim();
    if (!text) return;
    commit((d) => {
      d.prepCustom = d.prepCustom || {};
      d.prepCustom[monday] = d.prepCustom[monday] || [];
      d.prepCustom[monday].push({ id: uid('pr'), text, done: false });
    }, { undoLabel: 'ajout d’un rappel' });
    setNewReminder('');
  };

  const handleToggleReminder = (item) => {
    commit((d) => {
      const list = d.prepCustom?.[item.week];
      const found = list?.find((x) => x.id === item.id);
      if (found) found.done = !found.done;
    }, { undoLabel: 'modification d’un rappel' });
  };

  const handleDeleteReminder = (item) => {
    commit((d) => {
      if (!d.prepCustom?.[item.week]) return;
      d.prepCustom[item.week] = d.prepCustom[item.week].filter((x) => x.id !== item.id);
    }, { undoLabel: 'suppression d’un rappel' });
  };

  const handleAddIdea = (e) => {
    e.preventDefault();
    const titre = newIdea.trim();
    if (!titre) return;
    commit((d) => {
      d.ideas.unshift({ id: uid('idee'), titre, catalogId: '', notes: '' });
    }, { undoLabel: 'ajout d’idée' });
    setNewIdea('');
  };

  const handleDeleteIdea = (id) => {
    commit((d) => {
      d.ideas = d.ideas.filter((x) => x.id !== id);
    }, { undoLabel: 'suppression d’idée' });
  };

  return (
    <Sheet open={toolsSheet.open} onOpenChange={(open) => setToolsSheet((s) => ({ ...s, open }))}>
      <SheetContent side="right" className="w-[92vw] sm:w-[400px] flex flex-col p-0">
        <SheetHeader className="px-5 pt-5 pb-3 border-b border-border">
          <SheetTitle className="text-base font-bold">Outils de planification</SheetTitle>
          <SheetDescription className="text-xs">
            Mémo de semaine, rappels et bac à idées liés à votre horaire.
          </SheetDescription>
        </SheetHeader>

        <Tabs
          value={toolsSheet.tab}
          onValueChange={(tab) => setToolsSheet((s) => ({ ...s, tab }))}
          className="flex-1 flex flex-col min-h-0"
        >
          <div className="px-5 pt-3">
            <TabsList className="grid grid-cols-3 w-full">
              <TabsTrigger value="memo" className="gap-1.5 text-xs">
                <FileText className="size-3.5" />
                Mémo
              </TabsTrigger>
              <TabsTrigger value="prep" className="gap-1.5 text-xs">
                <CheckSquare className="size-3.5" />
                Rappels
              </TabsTrigger>
              <TabsTrigger value="ideas" className="gap-1.5 text-xs">
                <Lightbulb className="size-3.5" />
                Idées
              </TabsTrigger>
            </TabsList>
          </div>

          <ScrollArea className="flex-1 px-5 py-4">
            <TabsContent value="memo" className="mt-0 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <label htmlFor="tool-week-memo" className="text-sm font-semibold text-foreground">
                  Mémo de la semaine
                </label>
                <Badge variant="outline" className="rounded-md text-xs num font-medium">
                  {weekLabel}
                </Badge>
              </div>
              <Textarea
                id="tool-week-memo"
                name="weekMemo"
                rows={6}
                value={memoValue}
                onChange={(e) => handleMemoChange(e.target.value)}
                placeholder="Devoirs, mots de dictée, étude, agenda, sorties, rappels…"
                className="resize-y bg-card"
              />
              <p className="text-xs text-muted-foreground">
                Enregistrement automatique pour la semaine sélectionnée.
              </p>
            </TabsContent>

            <TabsContent value="prep" className="mt-0 space-y-4">
              <form onSubmit={handleAddReminder} className="flex gap-2">
                <Input
                  id="tool-new-reminder"
                  name="newReminder"
                  aria-label="Ajouter un rappel"
                  placeholder="Ajouter un rappel…"
                  value={newReminder}
                  onChange={(e) => setNewReminder(e.target.value)}
                  className="bg-card"
                />
                <Button type="submit" size="icon" aria-label="Ajouter le rappel" className="shrink-0">
                  <Plus className="size-4" />
                </Button>
              </form>

              {reminders.length === 0 ? (
                <p className="text-sm text-muted-foreground rounded-lg border border-dashed border-input p-4 text-center">
                  Aucun rappel pour cette semaine.
                </p>
              ) : (
                <ul className="space-y-2">
                  {reminders.map((item) => (
                    <li
                      key={item.id}
                      className="flex items-start gap-2.5 rounded-lg border border-border bg-card p-2.5"
                    >
                      <Checkbox
                        id={`rem-${item.id}`}
                        name={`rem-${item.id}`}
                        checked={Boolean(item.done)}
                        onCheckedChange={() => handleToggleReminder(item)}
                        className="mt-0.5"
                      />
                      <label
                        htmlFor={`rem-${item.id}`}
                        className={`flex-1 text-sm leading-snug cursor-pointer ${
                          item.done ? 'line-through text-muted-foreground' : 'text-foreground'
                        }`}
                      >
                        {item.text}
                      </label>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="size-7 text-muted-foreground hover:text-destructive shrink-0"
                        aria-label={`Supprimer ${item.text}`}
                        onClick={() => handleDeleteReminder(item)}
                      >
                        <Trash2 className="size-3.5" />
                      </Button>
                    </li>
                  ))}
                </ul>
              )}
            </TabsContent>

            <TabsContent value="ideas" className="mt-0 space-y-4">
              <form onSubmit={handleAddIdea} className="flex gap-2">
                <Input
                  id="tool-new-idea"
                  name="newIdea"
                  aria-label="Nouvelle idée"
                  placeholder="Noter une idée d’activité…"
                  value={newIdea}
                  onChange={(e) => setNewIdea(e.target.value)}
                  className="bg-card"
                />
                <Button type="submit" size="sm" className="shrink-0">
                  Ajouter
                </Button>
              </form>

              {(!doc?.ideas || doc.ideas.length === 0) ? (
                <p className="text-sm text-muted-foreground rounded-lg border border-dashed border-input p-4 text-center">
                  Notez vos idées ici pour les planifier plus tard.
                </p>
              ) : (
                <ul className="space-y-2">
                  {doc.ideas.map((idea) => {
                    const entry = idea.catalogId && cat ? entryOf(cat, doc, idea.catalogId) : null;
                    return (
                      <li
                        key={idea.id}
                        style={{ '--c': entry?.couleur || '#64748b' }}
                        className="lesson-card-surface rounded-lg p-2.5 flex items-start justify-between gap-2"
                      >
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-foreground leading-snug">{idea.titre}</p>
                          {entry && (
                            <p className="text-xs font-semibold subject-ink mt-0.5">{entry.nom}</p>
                          )}
                          {idea.notes && (
                            <p className="text-xs text-muted-foreground mt-1">{idea.notes}</p>
                          )}
                        </div>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          className="size-7 text-muted-foreground hover:text-destructive shrink-0"
                          aria-label={`Supprimer ${idea.titre}`}
                          onClick={() => handleDeleteIdea(idea.id)}
                        >
                          <Trash2 className="size-3.5" />
                        </Button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </TabsContent>
          </ScrollArea>
        </Tabs>
      </SheetContent>
    </Sheet>
  );
}
