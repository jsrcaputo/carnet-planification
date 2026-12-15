import React, { useMemo, useState } from 'react';
import { Calendar, Lightbulb, BookOpen } from 'lucide-react';
import { usePlanif } from '@/context/PlanifContext';
import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from '@/components/ui/command';

export default function CommandSearch() {
  const { searchOpen, setSearchOpen, searchItems, setDate, setView, setToolsSheet } = usePlanif();
  const [query, setQuery] = useState('');

  const results = useMemo(() => {
    if (!query.trim()) return { lessons: [], ideas: [], notions: [] };
    const flat = searchItems(query);
    return {
      lessons: flat.filter((r) => r.kind === 'lesson').slice(0, 6),
      ideas: flat.filter((r) => r.kind === 'idea').slice(0, 5),
      notions: flat.filter((r) => r.kind === 'notion').slice(0, 6),
    };
  }, [query, searchItems]);

  const hasAny = results.lessons.length || results.ideas.length || results.notions.length;

  return (
    <CommandDialog open={searchOpen} onOpenChange={setSearchOpen}>
      <CommandInput
        id="global-command-search"
        name="globalCommandSearch"
        placeholder="Rechercher une séance, une notion PDA ou une idée…"
        value={query}
        onValueChange={setQuery}
      />
      <CommandList>
        {!query.trim() ? (
          <div className="py-8 text-center text-sm text-muted-foreground">
            Tapez un mot-clé (ex. <span className="font-semibold text-foreground">fractions</span>,{' '}
            <span className="font-semibold text-foreground">iroquoiens</span>,{' '}
            <span className="font-semibold text-foreground">lecture</span>)…
          </div>
        ) : !hasAny ? (
          <CommandEmpty>Aucun résultat pour « {query} ».</CommandEmpty>
        ) : (
          <>
            {results.lessons.length > 0 && (
              <CommandGroup heading="Séances planifiées">
                {results.lessons.map((item, idx) => (
                  <CommandItem
                    key={`l-${idx}-${item.id || item.date}`}
                    value={`${item.title} ${item.sub || ''}`}
                    onSelect={() => {
                      if (item.date) setDate(item.date);
                      setView('week');
                      setSearchOpen(false);
                    }}
                  >
                    <Calendar className="size-4 text-primary shrink-0" />
                    <div className="flex flex-col min-w-0">
                      <span className="truncate font-medium">{item.title}</span>
                      {item.sub && <span className="text-xs text-muted-foreground truncate">{item.sub}</span>}
                    </div>
                  </CommandItem>
                ))}
              </CommandGroup>
            )}
            {results.notions.length > 0 && (
              <CommandGroup heading="Notions du programme (PDA)">
                {results.notions.map((item, idx) => (
                  <CommandItem
                    key={`n-${idx}-${item.id}`}
                    value={`${item.title} ${item.sub || ''}`}
                    onSelect={() => {
                      setView('year');
                      setSearchOpen(false);
                    }}
                  >
                    <BookOpen className="size-4 text-primary shrink-0" />
                    <div className="flex flex-col min-w-0">
                      <span className="truncate font-medium">{item.title}</span>
                      {item.sub && <span className="text-xs text-muted-foreground truncate">{item.sub}</span>}
                    </div>
                  </CommandItem>
                ))}
              </CommandGroup>
            )}
            {results.ideas.length > 0 && (
              <CommandGroup heading="Bac à idées">
                {results.ideas.map((item, idx) => (
                  <CommandItem
                    key={`i-${idx}-${item.id}`}
                    value={item.title}
                    onSelect={() => {
                      setSearchOpen(false);
                      setToolsSheet({ open: true, tab: 'ideas' });
                    }}
                  >
                    <Lightbulb className="size-4 text-primary shrink-0" />
                    <span className="truncate font-medium">{item.title}</span>
                  </CommandItem>
                ))}
              </CommandGroup>
            )}
          </>
        )}
      </CommandList>
    </CommandDialog>
  );
}
