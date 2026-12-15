import React, { useEffect, useMemo, useState } from 'react';
import {
  Calendar,
  Check,
  ChevronDown,
  Clock,
  Copy,
  Flag,
  Lock,
  Palette,
  Plus,
  Printer,
  RotateCcw,
  Sparkles,
  Tag,
  Trash2,
  Unlock,
  Users,
} from 'lucide-react';
import { usePlanif } from '@/context/PlanifContext';
import {
  entryOf,
  groupSubjectIds,
  roleOf,
  selectableEntries,
  shortNiveau,
} from '../../js/catalog.js';
import {
  addDays,
  DAY_NAMES,
  formatDate,
  formatHours,
  holidayRanges,
  isValidISO,
  periodMinutes,
  quebecHolidays,
  schoolDayCount,
  weekday,
} from '../../js/calendar.js';
import {
  MAX_PERIODS,
  normalizeDoc,
  setYearTermCount,
  substitutionTemplateFor,
  YEAR_TERM_COUNTS,
} from '../../js/storage.js';
import { suggestedTemplate } from '../../js/moves.js';
import { uid } from '../../js/util.js';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Checkbox } from '@/components/ui/checkbox';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';

const NAV_TABS = [
  { id: 'profil', label: 'Ma classe', icon: Users, desc: 'Profil d’enseignement, niveaux, matières actives et périodes avec spécialistes.' },
  { id: 'calendrier', label: 'Calendrier', icon: Calendar, desc: 'Dates de l’année scolaire, découpage des étapes, journées pédagogiques et congés.' },
  { id: 'horaire', label: 'Horaire', icon: Clock, desc: 'Modèle hebdomadaire utilisé pour préremplir vos semaines et calculer vos heures.' },
  { id: 'perso', label: 'Personnalisation', icon: Palette, desc: 'Couleurs par matière, blocs personnalisés et étiquettes pédagogiques.' },
  { id: 'supp', label: 'Suppléance', icon: Printer, desc: 'Informations fixes imprimées en tête de chaque feuille de suppléance.' },
];

const SPECIALIST_PRESETS = [
  { nom: 'Éducation physique', couleur: '#ea580c' },
  { nom: 'Anglais', couleur: '#0ea5e9' },
  { nom: 'Musique', couleur: '#9333ea' },
  { nom: 'Arts plastiques', couleur: '#db2777' },
  { nom: 'Bibliothèque', couleur: '#0d9488' },
];

function computeHours(cat, w) {
  const totals = new Map();
  let plannedMins = 0;
  let fixedMins = 0;
  for (const p of w.timetable.periods) {
    if (p.type !== 'periode') continue;
    const mins = periodMinutes(p);
    if (!mins) continue;
    for (let j = 1; j <= 5; j++) {
      const t = w.timetable.template[`${j}-${p.id}`];
      if (!t?.catalogId) continue;
      const eff = t.freq === 'biweekly' || t.freq === 'biweekly_a' || t.freq === 'biweekly_b' ? mins / 2 : mins;
      if (t.locked) {
        fixedMins += eff;
      } else {
        plannedMins += eff;
        totals.set(t.catalogId, (totals.get(t.catalogId) || 0) + eff);
      }
    }
  }
  const items = [...totals.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([id, m]) => ({ id, mins: m, entry: entryOf(cat, w, id) }));
  return { plannedMins, fixedMins, totalAll: plannedMins + fixedMins, items };
}

function hasRangeDays(exceptions, from, to) {
  let d = from;
  while (d <= to) {
    if (weekday(d) <= 5 && !exceptions.some((x) => x.date === d)) return false;
    d = addDays(d, 1);
  }
  return true;
}

export default function SettingsDialog() {
  const { cat, doc, settingsState, closeSettings, commit } = usePlanif();
  const [tab, setTab] = useState('profil');
  const [draft, setDraft] = useState(null);
  const [yearOpen, setYearOpen] = useState(false);
  const [mobileDay, setMobileDay] = useState(1);
  const [mobileHoursOpen, setMobileHoursOpen] = useState(false);
  const [exDraft, setExDraft] = useState({ from: '', to: '', type: 'pedago', titre: '', isRange: false });
  const [error, setError] = useState('');

  useEffect(() => {
    if (settingsState.open && doc) {
      setDraft(structuredClone(doc));
      setTab(NAV_TABS.some((t) => t.id === settingsState.tab) ? settingsState.tab : 'profil');
      setError('');
      setYearOpen(false);
    }
  }, [settingsState.open, settingsState.tab, doc]);

  const mutate = (fn) => {
    setError('');
    setDraft((prev) => {
      if (!prev) return prev;
      const next = structuredClone(prev);
      fn(next);
      return next;
    });
  };

  const hours = useMemo(() => (draft && cat ? computeHours(cat, draft) : null), [draft, cat]);
  const selectGroups = useMemo(
    () => (draft && cat ? selectableEntries(cat, draft) : []),
    [draft, cat],
  );
  const candidateSubjIds = useMemo(
    () => (draft && cat ? selectableEntries(cat, draft, { onlySubjects: true }).flatMap((g) => g.items.map((i) => i.id)) : []),
    [draft, cat],
  );

  if (!draft || !cat) return null;

  const role = roleOf(cat, draft);
  const singleGroup = draft.groups.length === 1 && !role?.multiGroupes;
  const activeTabInfo = NAV_TABS.find((t) => t.id === tab) || NAV_TABS[0];

  const handleSave = () => {
    if (!draft.year.debut || !draft.year.fin || draft.year.debut >= draft.year.fin) {
      setError('Les dates de début et de fin de l’année scolaire sont invalides.');
      setTab('calendrier');
      setYearOpen(true);
      return;
    }
    const normalized = normalizeDoc(draft, cat);
    commit((d) => {
      Object.assign(d, normalized);
    }, { undoLabel: 'paramètres', success: 'Paramètres enregistrés.' });
    closeSettings();
  };

  // Helpers for Calendrier presets
  const hols = quebecHolidays(draft.year.debut, draft.year.fin);
  const hasQc = hols.length > 0 && hols.every((h) => draft.calendarExceptions.some((x) => x.date === h.date));
  const { fetes, relache } = holidayRanges(draft.year.debut, draft.year.fin);
  const hasFetes = Boolean(fetes && hasRangeDays(draft.calendarExceptions, fetes.from, fetes.to));
  const hasRelache = Boolean(relache && hasRangeDays(draft.calendarExceptions, relache.from, relache.to));

  const addExceptionRange = (w, from, to, type, titre) => {
    let d = from;
    while (d <= to) {
      if (weekday(d) <= 5 && !w.calendarExceptions.some((x) => x.date === d)) {
        w.calendarExceptions.push({ date: d, type, titre });
      }
      d = addDays(d, 1);
    }
  };

  const handleQuickAddException = () => {
    if (!isValidISO(exDraft.from)) {
      setError('Choisissez une date valide.');
      return;
    }
    const end = exDraft.isRange && isValidISO(exDraft.to) && exDraft.to >= exDraft.from ? exDraft.to : exDraft.from;
    mutate((w) => {
      addExceptionRange(w, exDraft.from, end, exDraft.type, exDraft.titre.trim() || (exDraft.type === 'conge' ? 'Congé' : 'Journée pédagogique'));
    });
    setExDraft({ from: '', to: '', type: exDraft.type, titre: '', isRange: exDraft.isRange });
  };

  // Timetable helpers
  const periodCount = draft.timetable.periods.filter((p) => p.type === 'periode').length;
  const emptyTplCount = draft.timetable.periods
    .filter((p) => p.type === 'periode')
    .reduce(
      (acc, p) => acc + [1, 2, 3, 4, 5].filter((j) => !draft.timetable.template[`${j}-${p.id}`]?.catalogId && !draft.timetable.template[`${j}-${p.id}`]?.locked).length,
      0,
    );

  const toggleFreqSimple = (key) => {
    mutate((w) => {
      const cell = w.timetable.template[key] || { catalogId: '', locked: false, groupId: '' };
      cell.freq = cell.freq === 'biweekly' ? undefined : 'biweekly';
      if (cell.freq === 'biweekly' && !cell.anchorDate) cell.anchorDate = w.year.debut;
      w.timetable.template[key] = cell;
    });
  };

  return (
    <Dialog open={settingsState.open} onOpenChange={(o) => !o && closeSettings()}>
      <DialogContent className="w-[100vw] h-[100dvh] max-w-none sm:w-[95vw] sm:max-w-[1120px] sm:h-[min(760px,92dvh)] rounded-none sm:rounded-2xl p-0 gap-0 flex flex-col overflow-hidden">
        {/* En-tête de modale */}
        <DialogHeader className="px-5 py-3.5 border-b border-border bg-card shrink-0 text-left">
          <DialogTitle className="text-base sm:text-lg font-extrabold tracking-tight">Paramètres</DialogTitle>
          <DialogDescription className="sr-only">
            Configuration de la classe, du calendrier, de l’horaire, des couleurs et de la suppléance.
          </DialogDescription>
        </DialogHeader>

        {/* Corps principal : Rail gauche (desktop) / Onglets horizontaux (mobile) + Canvas droit calme */}
        <div className="flex-1 min-h-0 flex flex-col md:grid md:grid-cols-[216px_minmax(0,1fr)] overflow-hidden">
          {/* Navigation des onglets */}
          <nav
            role="tablist"
            aria-label="Sections des paramètres"
            className="flex md:flex-col gap-1 bg-sidebar border-b md:border-b-0 md:border-r border-border px-3 py-2 md:p-3 overflow-x-auto md:overflow-y-auto shrink-0"
          >
            {NAV_TABS.map((item) => {
              const Icon = item.icon;
              const active = tab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setTab(item.id)}
                  className={`relative flex items-center gap-2 rounded-lg px-3 py-2 text-xs sm:text-sm font-semibold whitespace-nowrap transition-all cursor-pointer text-left shrink-0 ${
                    active
                      ? 'bg-card text-accent-foreground border border-border shadow-xs'
                      : 'text-sidebar-foreground border border-transparent hover:bg-card/70 hover:text-foreground'
                  }`}
                >
                  {active && (
                    <span
                      aria-hidden="true"
                      className="hidden md:block absolute left-0 top-1.5 bottom-1.5 w-[3px] rounded-r-full bg-primary"
                    />
                  )}
                  <Icon className={`size-4 shrink-0 ${active ? 'text-primary' : 'text-muted-foreground'}`} />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>

          {/* Canvas droit calme (#f4f6fa) avec sections en Card blanches */}
          <div className="flex-1 min-w-0 overflow-y-auto bg-background p-4 sm:p-5 space-y-4">
            {/* En-tête d'onglet concis */}
            <div className="space-y-0.5">
              <h3 className="text-base font-extrabold text-foreground">{activeTabInfo.label}</h3>
              <p className="text-xs text-muted-foreground">{activeTabInfo.desc}</p>
            </div>

            {/* =================== ONGLET 1 : MA CLASSE =================== */}
            {tab === 'profil' && (
              <div className="space-y-4">
                <Card className="p-4 sm:p-5 gap-4 shadow-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h4 className="text-sm font-bold text-foreground inline-flex items-center gap-2">
                      <Users className="size-4 text-primary" />
                      Profil et classe
                    </h4>
                    {singleGroup && (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="h-7 text-xs gap-1 bg-card"
                        onClick={() =>
                          mutate((w) => {
                            w.groups.push({
                              id: uid('grp'),
                              nom: `Groupe ${w.groups.length + 1}`,
                              niveauIds: [...w.profile.niveauIds],
                              subjectIds: groupSubjectIds(cat, w, w.groups[0]),
                              subjectIdsConfigured: true,
                            });
                          })
                        }
                      >
                        <Plus className="size-3.5" />
                        Ajouter un autre groupe
                      </Button>
                    )}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-[1.3fr_1fr] gap-3">
                    <div className="space-y-1.5">
                      <label htmlFor="st-profile-role" className="text-xs font-semibold text-foreground">
                        Profil
                      </label>
                      <select
                        id="st-profile-role"
                        name="profileRole"
                        value={draft.profile.roleId}
                        onChange={(e) =>
                          mutate((w) => {
                            w.profile.roleId = e.target.value;
                          })
                        }
                        className="flex h-9 w-full rounded-md border border-input bg-card px-3 text-sm text-foreground shadow-2xs focus:outline-none focus:ring-2 focus:ring-ring"
                      >
                        {cat.roles.map((r) => (
                          <option key={r.id} value={r.id}>{r.nom}</option>
                        ))}
                      </select>
                    </div>

                    {singleGroup && (
                      <div className="space-y-1.5">
                        <label htmlFor="st-group-0-nom" className="text-xs font-semibold text-foreground">
                          Classe / local
                        </label>
                        <Input
                          id="st-group-0-nom"
                          name="group0Nom"
                          value={draft.groups[0].nom}
                          onChange={(e) =>
                            mutate((w) => {
                              w.groups[0].nom = e.target.value;
                            })
                          }
                          placeholder="Ex. : 3e année — local 301"
                          className="bg-card"
                        />
                      </div>
                    )}
                  </div>

                  <div className="space-y-2">
                    <span className="text-xs font-semibold text-foreground block">Niveau(x) enseigné(s)</span>
                    <div className="flex flex-wrap gap-1.5">
                      {(role?.niveauxDisponibles || []).map((nv) => {
                        const on = draft.profile.niveauIds.includes(nv);
                        const label = cat.niveaux.find((n) => n.id === nv)?.nom || nv;
                        return (
                          <button
                            key={nv}
                            type="button"
                            aria-pressed={on}
                            onClick={() =>
                              mutate((w) => {
                                const has = w.profile.niveauIds.includes(nv);
                                if (has && w.profile.niveauIds.length > 1) {
                                  w.profile.niveauIds = w.profile.niveauIds.filter((x) => x !== nv);
                                } else if (!has) {
                                  w.profile.niveauIds = [...w.profile.niveauIds, nv];
                                }
                                if (w.groups.length === 1) w.groups[0].niveauIds = [...w.profile.niveauIds];
                              })
                            }
                            className={`inline-flex items-center gap-1.5 h-8 rounded-full px-3 text-xs font-semibold border transition-colors cursor-pointer ${
                              on
                                ? 'bg-accent text-accent-foreground border-primary/45'
                                : 'bg-card text-foreground border-border hover:border-input'
                            }`}
                          >
                            <span>{label}</span>
                            {on && <Check className="size-3 text-primary" />}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {singleGroup && (
                    <div className="space-y-2">
                      <span className="text-xs font-semibold text-foreground block">
                        {role?.modeSuivi === 'prescolaire' ? 'Domaines de développement' : 'Matières enseignées'}
                      </span>
                      <div className="flex flex-wrap gap-1.5">
                        {candidateSubjIds.map((id) => {
                          const e = entryOf(cat, draft, id);
                          const selected = groupSubjectIds(cat, draft, draft.groups[0]).includes(id);
                          return (
                            <button
                              key={id}
                              type="button"
                              aria-pressed={selected}
                              onClick={() =>
                                mutate((w) => {
                                  const cur = groupSubjectIds(cat, w, w.groups[0]);
                                  const next = cur.includes(id)
                                    ? cur.length > 1 ? cur.filter((x) => x !== id) : cur
                                    : [...cur, id];
                                  w.groups[0].subjectIds = next;
                                  w.groups[0].subjectIdsConfigured = true;
                                })
                              }
                              style={selected ? { background: `color-mix(in srgb, ${e.couleur} 11%, var(--card))`, borderColor: `color-mix(in srgb, ${e.couleur} 50%, var(--border))` } : undefined}
                              className={`inline-flex items-center gap-1.5 h-8 rounded-full px-3 text-xs border transition-colors cursor-pointer ${
                                selected
                                  ? 'font-semibold text-foreground'
                                  : 'bg-muted/70 border-border text-muted-foreground hover:text-foreground'
                              }`}
                            >
                              <span
                                className={`size-2 rounded-full shrink-0 ${selected ? '' : 'opacity-45'}`}
                                style={{ background: e.couleur }}
                              />
                              <span>{e.nom}</span>
                              {selected && <Check className="size-3 opacity-80" />}
                            </button>
                          );
                        })}
                      </div>
                      <p className="text-xs text-muted-foreground">
                        Ajoutez ou retirez les matières enseignées dans ce groupe.
                      </p>
                    </div>
                  )}
                </Card>

                {/* Multi-groupes (si > 1 groupe) */}
                {!singleGroup && (
                  <Card className="p-4 sm:p-5 gap-3 shadow-xs">
                    <div className="flex items-center justify-between gap-2">
                      <h4 className="text-sm font-bold text-foreground inline-flex items-center gap-2">
                        <Users className="size-4 text-primary" />
                        Groupes ({draft.groups.length})
                      </h4>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="h-7 text-xs gap-1 bg-card"
                        onClick={() =>
                          mutate((w) => {
                            w.groups.push({
                              id: uid('grp'),
                              nom: `Groupe ${w.groups.length + 1}`,
                              niveauIds: [...w.profile.niveauIds],
                              subjectIds: [...candidateSubjIds],
                              subjectIdsConfigured: true,
                            });
                          })
                        }
                      >
                        <Plus className="size-3.5" />
                        Ajouter un groupe
                      </Button>
                    </div>

                    <div className="space-y-3">
                      {draft.groups.map((g, gi) => (
                        <div key={g.id} className="rounded-lg border border-border bg-muted/35 p-3 space-y-2.5">
                          <div className="flex items-center gap-2">
                            <Input
                              id={`st-grp-nom-${gi}`}
                              name={`grpNom${gi}`}
                              aria-label={`Nom du groupe ${gi + 1}`}
                              value={g.nom}
                              onChange={(e) => mutate((w) => { w.groups[gi].nom = e.target.value; })}
                              className="bg-card h-8 text-sm"
                            />
                            {draft.groups.length > 1 && (
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon"
                                className="size-8 text-muted-foreground hover:text-destructive shrink-0"
                                aria-label="Supprimer le groupe"
                                onClick={() => mutate((w) => { w.groups.splice(gi, 1); })}
                              >
                                <Trash2 className="size-4" />
                              </Button>
                            )}
                          </div>
                          <div className="flex flex-wrap gap-1">
                            {(draft.profile.niveauIds.length ? draft.profile.niveauIds : role?.niveauxDisponibles || []).map((nv) => {
                              const on = g.niveauIds.includes(nv);
                              return (
                                <button
                                  key={nv}
                                  type="button"
                                  aria-pressed={on}
                                  onClick={() =>
                                    mutate((w) => {
                                      const cur = w.groups[gi].niveauIds;
                                      w.groups[gi].niveauIds = cur.includes(nv) ? cur.filter((x) => x !== nv) : [...cur, nv];
                                    })
                                  }
                                  className={`h-6 rounded-full px-2.5 text-[11px] font-semibold border cursor-pointer ${
                                    on ? 'bg-accent text-accent-foreground border-primary/40' : 'bg-card border-border text-muted-foreground'
                                  }`}
                                >
                                  {shortNiveau(nv)}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      ))}
                    </div>
                  </Card>
                )}

                {/* Périodes avec spécialistes (raccourcis en bordure pointillée distincts des matières) */}
                <Card className="p-4 sm:p-5 gap-3.5 shadow-xs">
                  <h4 className="text-sm font-bold text-foreground inline-flex items-center gap-2">
                    <Lock className="size-4 text-primary" />
                    Périodes avec spécialistes
                  </h4>
                  <p className="text-xs text-muted-foreground">
                    Ajoutez les périodes où un autre enseignant prend votre classe (Éduc. phys., Anglais, Musique…), puis placez-les dans l’onglet <strong>Horaire</strong>.
                  </p>

                  <div className="flex flex-wrap gap-1.5">
                    {SPECIALIST_PRESETS.filter(
                      (p) => !draft.customBlocks.some((b) => b.nom.trim().toLowerCase() === p.nom.toLowerCase()),
                    ).map((p) => (
                      <button
                        key={p.nom}
                        type="button"
                        onClick={() =>
                          mutate((w) => {
                            w.customBlocks.push({ id: uid('blk'), nom: p.nom, couleur: p.couleur, specialist: true });
                          })
                        }
                        className="inline-flex items-center gap-1.5 h-8 rounded-full px-3 text-xs font-medium border border-dashed border-input bg-muted/50 text-foreground/85 hover:border-solid hover:border-primary/50 hover:bg-card transition-colors cursor-pointer"
                      >
                        <span className="size-2 rounded-full" style={{ background: p.couleur }} />
                        <span>+ {p.nom}</span>
                      </button>
                    ))}
                  </div>

                  {draft.customBlocks.filter((b) => b.specialist).length > 0 && (
                    <ul className="space-y-2">
                      {draft.customBlocks.map((b, bi) =>
                        b.specialist ? (
                          <li key={b.id || bi} className="flex items-center gap-2">
                            <input
                              id={`st-spec-col-${bi}`}
                              name={`specCol${bi}`}
                              type="color"
                              value={b.couleur}
                              aria-label="Couleur du spécialiste"
                              onChange={(e) => mutate((w) => { w.customBlocks[bi].couleur = e.target.value; })}
                              className="size-8 rounded-md border border-input bg-card p-0.5 cursor-pointer shrink-0"
                            />
                            <Input
                              id={`st-spec-nom-${bi}`}
                              name={`specNom${bi}`}
                              value={b.nom}
                              aria-label="Nom du spécialiste"
                              onChange={(e) => mutate((w) => { w.customBlocks[bi].nom = e.target.value; })}
                              className="bg-card h-8"
                            />
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon"
                              className="size-8 text-muted-foreground hover:text-destructive shrink-0"
                              aria-label="Supprimer le spécialiste"
                              onClick={() => mutate((w) => { w.customBlocks.splice(bi, 1); })}
                            >
                              <Trash2 className="size-4" />
                            </Button>
                          </li>
                        ) : null,
                      )}
                    </ul>
                  )}

                  <div>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="h-8 text-xs gap-1.5 bg-card"
                      onClick={() =>
                        mutate((w) => {
                          w.customBlocks.push({ id: uid('blk'), nom: '', couleur: '#0284c7', specialist: true });
                        })
                      }
                    >
                      <Plus className="size-3.5" />
                      Ajouter un spécialiste
                    </Button>
                  </div>
                </Card>
              </div>
            )}

            {/* =================== ONGLET 2 : CALENDRIER =================== */}
            {tab === 'calendrier' && (
              <div className="space-y-4">
                <Card className="p-0 gap-0 overflow-hidden shadow-xs">
                  <Collapsible open={yearOpen} onOpenChange={setYearOpen}>
                    <div className="px-4 py-3 flex items-center justify-between gap-2 bg-card">
                      <div className="flex items-center gap-2 flex-wrap text-sm">
                        <Calendar className="size-4 text-primary shrink-0" />
                        <strong className="font-bold">Année {draft.year.libelle}</strong>
                        <span className="text-xs text-muted-foreground num">
                          {formatDate(draft.year.debut, { day: 'numeric', month: 'short' })} → {formatDate(draft.year.fin, { day: 'numeric', month: 'short' })} · {draft.year.terms.length} étapes
                        </span>
                      </div>
                      <CollapsibleTrigger asChild>
                        <Button type="button" variant="outline" size="sm" className="h-7 rounded-full text-xs gap-1 bg-card">
                          Modifier
                          <ChevronDown className={`size-3.5 transition-transform ${yearOpen ? 'rotate-180' : ''}`} />
                        </Button>
                      </CollapsibleTrigger>
                    </div>

                    <CollapsibleContent className="border-t border-border bg-muted/30 p-4 space-y-3">
                      <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                        <div className="space-y-1">
                          <label htmlFor="st-yr-lbl" className="text-xs font-semibold">Libellé</label>
                          <Input
                            id="st-yr-lbl"
                            name="yearLibelle"
                            value={draft.year.libelle}
                            onChange={(e) => mutate((w) => { w.year.libelle = e.target.value; })}
                            className="bg-card h-8"
                          />
                        </div>
                        <div className="space-y-1">
                          <label htmlFor="st-yr-deb" className="text-xs font-semibold">Début</label>
                          <Input
                            id="st-yr-deb"
                            name="yearDebut"
                            type="date"
                            value={draft.year.debut}
                            onChange={(e) => mutate((w) => { w.year.debut = e.target.value; })}
                            className="bg-card h-8 num"
                          />
                        </div>
                        <div className="space-y-1">
                          <label htmlFor="st-yr-fin" className="text-xs font-semibold">Fin</label>
                          <Input
                            id="st-yr-fin"
                            name="yearFin"
                            type="date"
                            value={draft.year.fin}
                            onChange={(e) => mutate((w) => { w.year.fin = e.target.value; })}
                            className="bg-card h-8 num"
                          />
                        </div>
                        <div className="space-y-1">
                          <label htmlFor="st-yr-terms" className="text-xs font-semibold">Étapes</label>
                          <select
                            id="st-yr-terms"
                            name="yearTermCount"
                            value={draft.year.terms.length}
                            onChange={(e) => mutate((w) => { setYearTermCount(w, Number(e.target.value)); })}
                            className="flex h-8 w-full rounded-md border border-input bg-card px-2.5 text-sm"
                          >
                            {YEAR_TERM_COUNTS.map((c) => (
                              <option key={c} value={c}>{c} étapes</option>
                            ))}
                          </select>
                        </div>
                      </div>

                      <div className="space-y-2 pt-1">
                        {draft.year.terms.map((t, ti) => (
                          <div key={t.id} className="grid grid-cols-[64px_1fr_auto_1fr] items-center gap-2 text-xs">
                            <strong className="font-bold">Étape {ti + 1}</strong>
                            <Input
                              id={`st-term-${ti}-deb`}
                              name={`term${ti}Debut`}
                              type="date"
                              value={t.debut}
                              aria-label={`Début Étape ${ti + 1}`}
                              onChange={(e) => mutate((w) => { w.year.terms[ti].debut = e.target.value; })}
                              className="bg-card h-8 num"
                            />
                            <span className="text-muted-foreground">→</span>
                            <Input
                              id={`st-term-${ti}-fin`}
                              name={`term${ti}Fin`}
                              type="date"
                              value={t.fin}
                              aria-label={`Fin Étape ${ti + 1}`}
                              onChange={(e) => mutate((w) => { w.year.terms[ti].fin = e.target.value; })}
                              className="bg-card h-8 num"
                            />
                          </div>
                        ))}
                      </div>
                    </CollapsibleContent>
                  </Collapsible>
                </Card>

                <Card className="p-4 sm:p-5 gap-3.5 shadow-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h4 className="text-sm font-bold text-foreground inline-flex items-center gap-2">
                      <Flag className="size-4 text-primary" />
                      Pédagos et congés ({draft.calendarExceptions.length})
                    </h4>
                    <Badge variant="outline" className="rounded-md bg-muted text-foreground/85 text-xs font-bold num">
                      {schoolDayCount(draft)} j. de classe · repère 180 j.
                    </Badge>
                  </div>

                  <div className="flex flex-wrap gap-2">
                    <Button
                      type="button"
                      variant={hasQc ? 'secondary' : 'outline'}
                      size="sm"
                      className={`h-8 text-xs gap-1.5 ${hasQc ? 'bg-accent text-accent-foreground border border-primary/35' : 'bg-card'}`}
                      onClick={() =>
                        mutate((w) => {
                          for (const h of hols) {
                            if (!w.calendarExceptions.some((x) => x.date === h.date)) {
                              w.calendarExceptions.push({ date: h.date, type: 'conge', titre: h.titre });
                            }
                          }
                        })
                      }
                    >
                      {hasQc ? <Check className="size-3.5" /> : <Plus className="size-3.5" />}
                      Fériés du Québec
                    </Button>
                    {fetes && (
                      <Button
                        type="button"
                        variant={hasFetes ? 'secondary' : 'outline'}
                        size="sm"
                        className={`h-8 text-xs gap-1.5 ${hasFetes ? 'bg-accent text-accent-foreground border border-primary/35' : 'bg-card'}`}
                        onClick={() => mutate((w) => addExceptionRange(w, fetes.from, fetes.to, 'conge', fetes.titre))}
                      >
                        {hasFetes ? <Check className="size-3.5" /> : <Plus className="size-3.5" />}
                        Congé des Fêtes
                      </Button>
                    )}
                    {relache && (
                      <Button
                        type="button"
                        variant={hasRelache ? 'secondary' : 'outline'}
                        size="sm"
                        className={`h-8 text-xs gap-1.5 ${hasRelache ? 'bg-accent text-accent-foreground border border-primary/35' : 'bg-card'}`}
                        onClick={() => mutate((w) => addExceptionRange(w, relache.from, relache.to, 'conge', relache.titre))}
                      >
                        {hasRelache ? <Check className="size-3.5" /> : <Plus className="size-3.5" />}
                        Semaine de relâche
                      </Button>
                    )}
                  </div>

                  {/* Barre d'ajout regroupée logiquement */}
                  <div className="rounded-lg border border-border bg-muted/40 p-3 flex flex-wrap items-center gap-2">
                    <Input
                      id="st-ex-from"
                      name="exFrom"
                      type="date"
                      value={exDraft.from}
                      min={draft.year.debut}
                      max={draft.year.fin}
                      aria-label="Date de début"
                      onChange={(e) => setExDraft((d) => ({ ...d, from: e.target.value }))}
                      className="w-[144px] h-8 bg-card text-xs num"
                    />
                    {exDraft.isRange && (
                      <Input
                        id="st-ex-to"
                        name="exTo"
                        type="date"
                        value={exDraft.to}
                        min={draft.year.debut}
                        max={draft.year.fin}
                        aria-label="Date de fin"
                        onChange={(e) => setExDraft((d) => ({ ...d, to: e.target.value }))}
                        className="w-[144px] h-8 bg-card text-xs num"
                      />
                    )}
                    <label htmlFor="st-ex-range" className="inline-flex items-center gap-1.5 h-8 rounded-full border border-border bg-card px-2.5 text-xs font-semibold cursor-pointer">
                      <Checkbox
                        id="st-ex-range"
                        name="exIsRange"
                        checked={exDraft.isRange}
                        onCheckedChange={(v) => setExDraft((d) => ({ ...d, isRange: Boolean(v) }))}
                      />
                      Plage
                    </label>
                    <select
                      id="st-ex-type"
                      name="exType"
                      value={exDraft.type}
                      aria-label="Type de journée"
                      onChange={(e) => setExDraft((d) => ({ ...d, type: e.target.value }))}
                      className="h-8 rounded-md border border-input bg-card px-2 text-xs font-medium"
                    >
                      <option value="pedago">Pédagogique</option>
                      <option value="conge">Congé</option>
                    </select>
                    <Input
                      id="st-ex-title"
                      name="exTitle"
                      value={exDraft.titre}
                      aria-label="Titre de la journée"
                      placeholder="Titre (facultatif)…"
                      onChange={(e) => setExDraft((d) => ({ ...d, titre: e.target.value }))}
                      className="flex-1 min-w-[140px] h-8 bg-card text-xs"
                    />
                    <Button type="button" size="sm" className="h-8 text-xs gap-1" onClick={handleQuickAddException}>
                      <Plus className="size-3.5" />
                      Ajouter
                    </Button>
                  </div>

                  {/* Liste légère avec filets horizontaux */}
                  <div className="max-h-60 overflow-y-auto rounded-lg border border-border bg-card divide-y divide-border/70">
                    {[...draft.calendarExceptions]
                      .map((e, i) => ({ e, i }))
                      .sort((a, b) => a.e.date.localeCompare(b.e.date))
                      .map(({ e, i }) => (
                        <div key={`${e.date}-${i}`} className="flex flex-wrap sm:flex-nowrap items-center gap-2 p-2">
                          <Input
                            id={`st-ex-date-${i}`}
                            name={`exDate${i}`}
                            type="date"
                            value={e.date}
                            aria-label={`Date exception ${i + 1}`}
                            onChange={(ev) => mutate((w) => { w.calendarExceptions[i].date = ev.target.value; })}
                            className="w-[140px] h-8 text-xs num border-transparent hover:border-input focus:border-ring bg-transparent"
                          />
                          <select
                            id={`st-ex-kind-${i}`}
                            name={`exKind${i}`}
                            value={e.type}
                            aria-label={`Type exception ${i + 1}`}
                            onChange={(ev) => mutate((w) => { w.calendarExceptions[i].type = ev.target.value; })}
                            className="h-8 rounded-md border border-transparent hover:border-input bg-transparent px-2 text-xs font-medium"
                          >
                            <option value="pedago">Pédagogique</option>
                            <option value="conge">Congé</option>
                          </select>
                          <Input
                            id={`st-ex-lbl-${i}`}
                            name={`exLbl${i}`}
                            value={e.titre}
                            aria-label={`Titre exception ${i + 1}`}
                            onChange={(ev) => mutate((w) => { w.calendarExceptions[i].titre = ev.target.value; })}
                            className="flex-1 min-w-[120px] h-8 text-xs border-transparent hover:border-input focus:border-ring bg-transparent"
                          />
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            className="size-7 text-muted-foreground hover:text-destructive shrink-0"
                            aria-label="Retirer cette date"
                            onClick={() => mutate((w) => { w.calendarExceptions.splice(i, 1); })}
                          >
                            <Trash2 className="size-3.5" />
                          </Button>
                        </div>
                      ))}
                  </div>
                </Card>
              </div>
            )}

            {/* =================== ONGLET 3 : HORAIRE =================== */}
            {tab === 'horaire' && (
              <div className="space-y-4">
                <Card className="p-4 sm:p-5 gap-3.5 shadow-xs">
                  <div className="flex flex-wrap items-start justify-between gap-2.5">
                    <div>
                      <h4 className="text-sm font-bold text-foreground inline-flex items-center gap-2">
                        <Clock className="size-4 text-primary" />
                        Horaire-type et périodes <span className="text-xs font-semibold text-muted-foreground num">({periodCount}/{MAX_PERIODS})</span>
                      </h4>
                      <p className="text-xs text-muted-foreground mt-0.5">
                        Complète les cases vides selon vos matières enseignées sans toucher aux périodes déjà placées ni aux spécialistes verrouillés.
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="h-8 text-xs gap-1.5 bg-card"
                        disabled={emptyTplCount === 0}
                        onClick={() =>
                          mutate((w) => {
                            const sug = suggestedTemplate(cat, w);
                            Object.assign(w.timetable.template, sug);
                          })
                        }
                      >
                        <Sparkles className="size-3.5 text-primary" />
                        Compléter automatiquement
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="h-8 text-xs gap-1.5 bg-card"
                        onClick={() =>
                          mutate((w) => {
                            for (const p of w.timetable.periods) {
                              if (p.type !== 'periode') continue;
                              const mon = w.timetable.template[`1-${p.id}`];
                              if (!mon) continue;
                              for (let j = 2; j <= 5; j++) {
                                const cur = w.timetable.template[`${j}-${p.id}`];
                                if (!cur?.locked) w.timetable.template[`${j}-${p.id}`] = { ...mon, locked: false };
                              }
                            }
                          })
                        }
                      >
                        <Copy className="size-3.5" />
                        Lundi → mar–ven
                      </Button>
                    </div>
                  </div>

                  {/* Résumé d'heures : statique 6px (pliable en mobile pour libérer la vue) */}
                  {hours && hours.totalAll > 0 && (
                    <div className="rounded-lg border border-border bg-muted/50 px-3 py-2.5">
                      <div className="hidden md:flex flex-wrap items-center gap-1.5 text-xs num">
                        <strong className="text-foreground mr-1">
                          {formatHours(hours.plannedMins)} planifiées
                          {hours.fixedMins ? ` + ${formatHours(hours.fixedMins)} fixes = ${formatHours(hours.totalAll)}/sem.` : '/sem.'}
                        </strong>
                        {hours.items.map(({ id, mins, entry }) => (
                          <Badge key={id} variant="outline" className="rounded-md bg-card text-[11px] font-semibold gap-1.5 px-2 py-0.5">
                            <span className="size-1.5 rounded-full" style={{ background: entry?.couleur || '#4338ca' }} />
                            {entry?.nom} · {formatHours(mins)}
                          </Badge>
                        ))}
                      </div>

                      <Collapsible open={mobileHoursOpen} onOpenChange={setMobileHoursOpen} className="md:hidden">
                        <CollapsibleTrigger asChild>
                          <button type="button" className="w-full flex items-center justify-between text-xs font-bold num text-foreground cursor-pointer">
                            <span>
                              {formatHours(hours.plannedMins)} planifiées + {formatHours(hours.fixedMins)} fixes ({formatHours(hours.totalAll)}/sem.)
                            </span>
                            <ChevronDown className={`size-4 text-muted-foreground transition-transform ${mobileHoursOpen ? 'rotate-180' : ''}`} />
                          </button>
                        </CollapsibleTrigger>
                        <CollapsibleContent className="pt-2 flex flex-wrap gap-1.5">
                          {hours.items.map(({ id, mins, entry }) => (
                            <Badge key={id} variant="outline" className="rounded-md bg-card text-[11px] font-semibold gap-1.5 px-2 py-0.5 num">
                              <span className="size-1.5 rounded-full" style={{ background: entry?.couleur || '#4338ca' }} />
                              {entry?.nom} · {formatHours(mins)}
                            </Badge>
                          ))}
                        </CollapsibleContent>
                      </Collapsible>
                    </div>
                  )}

                  {/* MOBILE (< md) : Sélecteur 1 jour à la fois (Lun..Ven) — ZÉRO troncature horizontale */}
                  <div className="md:hidden space-y-3">
                    <Tabs value={String(mobileDay)} onValueChange={(v) => setMobileDay(Number(v))}>
                      <TabsList className="grid grid-cols-5 w-full">
                        {DAY_NAMES.map((d, idx) => (
                          <TabsTrigger key={d} value={String(idx + 1)} className="text-xs font-semibold">
                            {d.slice(0, 3)}
                          </TabsTrigger>
                        ))}
                      </TabsList>
                    </Tabs>

                    <div className="space-y-2">
                      {(() => {
                        let pIdx = 0;
                        return draft.timetable.periods.map((p, pi) => {
                          const isPeriod = p.type === 'periode';
                          const lbl = isPeriod ? `P${++pIdx}` : p.type === 'diner' ? 'Dîner' : 'Récré';
                          const k = `${mobileDay}-${p.id}`;
                          const cell = draft.timetable.template[k] || {};
                          const e = cell.catalogId ? entryOf(cat, draft, cell.catalogId) : null;
                          return (
                            <div
                              key={p.id}
                              style={e ? { borderLeftColor: e.couleur } : undefined}
                              className={`rounded-lg border border-border p-2.5 space-y-2 ${
                                isPeriod ? 'bg-card border-l-[3.5px]' : 'bg-muted/60'
                              }`}
                            >
                              <div className="flex items-center justify-between gap-2">
                                <strong className="text-xs font-bold">{lbl}</strong>
                                <div className="flex items-center gap-1.5">
                                  <input
                                    id={`st-m-tdeb-${pi}`}
                                    name={`mTdeb${pi}`}
                                    type="time"
                                    value={p.debut}
                                    aria-label={`${lbl} début`}
                                    onChange={(ev) => mutate((w) => { w.timetable.periods[pi].debut = ev.target.value; })}
                                    className="h-7 rounded border border-input bg-muted/40 px-1.5 text-xs num"
                                  />
                                  <span className="text-xs text-muted-foreground">–</span>
                                  <input
                                    id={`st-m-tfin-${pi}`}
                                    name={`mTfin${pi}`}
                                    type="time"
                                    value={p.fin}
                                    aria-label={`${lbl} fin`}
                                    onChange={(ev) => mutate((w) => { w.timetable.periods[pi].fin = ev.target.value; })}
                                    className="h-7 rounded border border-input bg-muted/40 px-1.5 text-xs num"
                                  />
                                </div>
                              </div>

                              {isPeriod && (
                                <div className="flex items-center gap-2">
                                  <select
                                    id={`st-m-cell-${k}`}
                                    name={`mCell${k}`}
                                    value={cell.catalogId || ''}
                                    aria-label={`${DAY_NAMES[mobileDay - 1]} ${lbl}`}
                                    onChange={(ev) =>
                                      mutate((w) => {
                                        w.timetable.template[k] = { ...(w.timetable.template[k] || {}), catalogId: ev.target.value };
                                      })
                                    }
                                    className="flex-1 h-8 rounded-md border border-input bg-card px-2 text-xs font-semibold"
                                  >
                                    <option value="">— Vide —</option>
                                    {selectGroups.map((g) => (
                                      <optgroup key={g.label} label={g.label}>
                                        {g.items.map((item) => (
                                          <option key={item.id} value={item.id}>{item.nom}</option>
                                        ))}
                                      </optgroup>
                                    ))}
                                  </select>
                                  <Button
                                    type="button"
                                    variant={cell.locked ? 'secondary' : 'outline'}
                                    size="icon"
                                    className={`size-8 shrink-0 ${cell.locked ? 'bg-accent text-primary border border-primary/40' : 'bg-card'}`}
                                    aria-label="Verrouiller cette période"
                                    onClick={() =>
                                      mutate((w) => {
                                        const c = w.timetable.template[k] || { catalogId: '', locked: false };
                                        c.locked = !c.locked;
                                        w.timetable.template[k] = c;
                                      })
                                    }
                                  >
                                    {cell.locked ? <Lock className="size-3.5" /> : <Unlock className="size-3.5" />}
                                  </Button>
                                  {cell.catalogId && (
                                    <Button
                                      type="button"
                                      variant={cell.freq === 'biweekly' ? 'secondary' : 'outline'}
                                      size="sm"
                                      className="h-8 px-2 text-[11px] font-bold shrink-0"
                                      onClick={() => toggleFreqSimple(k)}
                                    >
                                      {cell.freq === 'biweekly' ? '1/2' : 'Sem.'}
                                    </Button>
                                  )}
                                </div>
                              )}
                            </div>
                          );
                        });
                      })()}
                    </div>
                  </div>

                  {/* DESKTOP (>= md) : Grille Spec Sheet, colonne 116px, selects bordés, outils visibles au repos */}
                  <div className="hidden md:block overflow-x-auto rounded-lg border border-border">
                    <Table className="table-fixed min-w-[760px]">
                      <TableHeader>
                        <TableRow className="bg-muted/60 hover:bg-muted/60">
                          <TableHead className="w-[46px] text-center text-[11px] uppercase font-bold">Ligne</TableHead>
                          <TableHead className="w-[116px] text-center text-[11px] uppercase font-bold">Horaire</TableHead>
                          {DAY_NAMES.map((d) => (
                            <TableHead key={d} className="text-center text-[11px] uppercase font-bold">{d}</TableHead>
                          ))}
                          <TableHead className="w-[36px]" />
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {(() => {
                          let pIdx = 0;
                          return draft.timetable.periods.map((p, pi) => {
                            const isPeriod = p.type === 'periode';
                            const lbl = isPeriod ? `P${++pIdx}` : p.type === 'diner' ? 'Dîner' : 'Récré';
                            return (
                              <TableRow key={p.id} className={isPeriod ? 'hover:bg-transparent' : 'bg-muted/50 hover:bg-muted/50'}>
                                <TableCell className="text-center font-bold text-xs p-1.5">{lbl}</TableCell>
                                <TableCell className="p-1.5">
                                  <div className="grid gap-1">
                                    <input
                                      id={`st-tdeb-${pi}`}
                                      name={`tdeb${pi}`}
                                      type="time"
                                      value={p.debut}
                                      aria-label={`${lbl} début`}
                                      onChange={(ev) => mutate((w) => { w.timetable.periods[pi].debut = ev.target.value; })}
                                      className="h-6 w-full rounded border border-border bg-muted/40 px-1.5 text-[11px] num"
                                    />
                                    <input
                                      id={`st-tfin-${pi}`}
                                      name={`tfin${pi}`}
                                      type="time"
                                      value={p.fin}
                                      aria-label={`${lbl} fin`}
                                      onChange={(ev) => mutate((w) => { w.timetable.periods[pi].fin = ev.target.value; })}
                                      className="h-6 w-full rounded border border-border bg-muted/40 px-1.5 text-[11px] num"
                                    />
                                  </div>
                                </TableCell>

                                {isPeriod ? (
                                  [1, 2, 3, 4, 5].map((j) => {
                                    const k = `${j}-${p.id}`;
                                    const cell = draft.timetable.template[k] || {};
                                    const e = cell.catalogId ? entryOf(cat, draft, cell.catalogId) : null;
                                    return (
                                      <TableCell
                                        key={k}
                                        style={e ? { background: `color-mix(in srgb, ${e.couleur} 6%, var(--card))`, boxShadow: `inset 3px 0 0 ${e.couleur}` } : undefined}
                                        className="p-1.5 align-top border-l border-border"
                                      >
                                        <div className="grid gap-1.5">
                                          <select
                                            id={`st-cell-${k}`}
                                            name={`cell${k}`}
                                            value={cell.catalogId || ''}
                                            aria-label={`${DAY_NAMES[j - 1]} ${lbl}`}
                                            onChange={(ev) =>
                                              mutate((w) => {
                                                w.timetable.template[k] = { ...(w.timetable.template[k] || {}), catalogId: ev.target.value };
                                              })
                                            }
                                            className="h-7 w-full rounded-md border border-border bg-card px-1.5 text-xs font-semibold text-foreground shadow-2xs"
                                          >
                                            <option value="">—</option>
                                            {selectGroups.map((g) => (
                                              <optgroup key={g.label} label={g.label}>
                                                {g.items.map((item) => (
                                                  <option key={item.id} value={item.id}>{item.nom}</option>
                                                ))}
                                              </optgroup>
                                            ))}
                                          </select>

                                          {/* Outils calmement visibles au repos (zéro survol aveugle) */}
                                          <div className="flex items-center justify-between gap-1">
                                            <button
                                              type="button"
                                              aria-pressed={Boolean(cell.locked)}
                                              aria-label={cell.locked ? 'Déverrouiller' : 'Verrouiller'}
                                              title={cell.locked ? 'Bloc fixe verrouillé' : 'Verrouiller comme bloc fixe'}
                                              onClick={() =>
                                                mutate((w) => {
                                                  const c = w.timetable.template[k] || { catalogId: '', locked: false };
                                                  c.locked = !c.locked;
                                                  w.timetable.template[k] = c;
                                                })
                                              }
                                              className={`size-6 rounded-md border inline-flex items-center justify-center transition-colors cursor-pointer ${
                                                cell.locked
                                                  ? 'bg-accent border-primary/45 text-primary'
                                                  : 'bg-card border-border text-muted-foreground hover:border-primary/45 hover:text-primary'
                                              }`}
                                            >
                                              {cell.locked ? <Lock className="size-3" /> : <Unlock className="size-3" />}
                                            </button>

                                            {cell.catalogId && (
                                              <button
                                                type="button"
                                                title="Basculer Chaque semaine / 1 sem. sur 2"
                                                onClick={() => toggleFreqSimple(k)}
                                                className={`h-6 rounded-full px-2 text-[10.5px] font-bold border transition-colors cursor-pointer ${
                                                  cell.freq === 'biweekly'
                                                    ? 'bg-accent border-primary/45 text-accent-foreground'
                                                    : 'bg-card border-border text-muted-foreground hover:border-primary/45 hover:text-foreground'
                                                }`}
                                              >
                                                {cell.freq === 'biweekly' ? '1/2 sem.' : 'Sem.'}
                                              </button>
                                            )}
                                          </div>

                                          {cell.locked && (
                                            <Input
                                              id={`st-note-${k}`}
                                              name={`note${k}`}
                                              value={cell.note || ''}
                                              placeholder="Note fixe…"
                                              aria-label={`Note fixe ${DAY_NAMES[j - 1]} ${lbl}`}
                                              onChange={(ev) =>
                                                mutate((w) => {
                                                  w.timetable.template[k] = { ...(w.timetable.template[k] || {}), note: ev.target.value };
                                                })
                                              }
                                              className="h-6 px-1.5 text-[11px] bg-card"
                                            />
                                          )}
                                        </div>
                                      </TableCell>
                                    );
                                  })
                                ) : (
                                  <TableCell colSpan={5} className="text-center text-xs text-muted-foreground p-2">
                                    Pause (toujours bloquée à la planification)
                                  </TableCell>
                                )}

                                <TableCell className="p-1 text-center">
                                  <Button
                                    type="button"
                                    variant="ghost"
                                    size="icon"
                                    className="size-7 text-muted-foreground hover:text-destructive"
                                    aria-label={`Supprimer ${lbl}`}
                                    onClick={() => mutate((w) => { w.timetable.periods.splice(pi, 1); })}
                                  >
                                    <Trash2 className="size-3.5" />
                                  </Button>
                                </TableCell>
                              </TableRow>
                            );
                          });
                        })()}
                      </TableBody>
                    </Table>
                  </div>

                  <div className="flex flex-wrap gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="h-8 text-xs gap-1 bg-card"
                      disabled={periodCount >= MAX_PERIODS}
                      onClick={() =>
                        mutate((w) => {
                          w.timetable.periods.push({ id: uid('p'), type: 'periode', debut: '14:00', fin: '15:00' });
                        })
                      }
                    >
                      <Plus className="size-3.5" />
                      Période
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="h-8 text-xs gap-1 bg-card"
                      onClick={() =>
                        mutate((w) => {
                          w.timetable.periods.push({ id: uid('rec'), type: 'recreation', debut: '10:00', fin: '10:20' });
                        })
                      }
                    >
                      <Plus className="size-3.5" />
                      Récréation
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="h-8 text-xs gap-1 bg-card"
                      onClick={() =>
                        mutate((w) => {
                          w.timetable.periods.push({ id: uid('din'), type: 'diner', debut: '11:30', fin: '12:45' });
                        })
                      }
                    >
                      <Plus className="size-3.5" />
                      Dîner
                    </Button>
                  </div>
                </Card>
              </div>
            )}

            {/* =================== ONGLET 4 : PERSONNALISATION =================== */}
            {tab === 'perso' && (
              <div className="space-y-4">
                <Card className="p-4 sm:p-5 gap-3.5 shadow-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h4 className="text-sm font-bold text-foreground inline-flex items-center gap-2">
                      <Palette className="size-4 text-primary" />
                      Couleurs par matière et bloc
                    </h4>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="h-7 text-xs gap-1.5 bg-card"
                      onClick={() => mutate((w) => { w.colors = {}; })}
                    >
                      <RotateCcw className="size-3.5" />
                      Couleurs d’origine
                    </Button>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                    {[...candidateSubjIds, ...cat.blocks.filter((b) => !b.separateur).map((b) => b.id)].map((id) => {
                      const e = entryOf(cat, draft, id);
                      return (
                        <label
                          key={id}
                          htmlFor={`st-col-${id}`}
                          className="flex items-center gap-2.5 rounded-lg border border-border bg-card px-2.5 py-2 text-xs font-medium cursor-pointer hover:border-input"
                        >
                          <input
                            id={`st-col-${id}`}
                            name={`col_${id}`}
                            type="color"
                            value={e.couleur}
                            onChange={(ev) => mutate((w) => { w.colors[id] = ev.target.value; })}
                            className="size-6 rounded-full border border-input p-0 cursor-pointer shrink-0"
                          />
                          <span className="truncate">{e.nom}</span>
                        </label>
                      );
                    })}
                  </div>
                </Card>

                <Card className="p-4 sm:p-5 gap-3 shadow-xs">
                  <div className="flex items-center justify-between gap-2">
                    <h4 className="text-sm font-bold text-foreground inline-flex items-center gap-2">
                      <Tag className="size-4 text-primary" />
                      Étiquettes (Tags)
                    </h4>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="h-7 text-xs gap-1 bg-card"
                      onClick={() =>
                        mutate((w) => {
                          w.tagDefs.push({ id: uid('tag'), label: '', couleur: '#4338ca' });
                        })
                      }
                    >
                      <Plus className="size-3.5" />
                      Ajouter
                    </Button>
                  </div>

                  <ul className="space-y-2">
                    {draft.tagDefs.map((t, ti) => (
                      <li key={t.id} className="flex items-center gap-2">
                        <input
                          id={`st-tag-col-${ti}`}
                          name={`tagCol${ti}`}
                          type="color"
                          value={t.couleur}
                          aria-label="Couleur de l’étiquette"
                          onChange={(ev) => mutate((w) => { w.tagDefs[ti].couleur = ev.target.value; })}
                          className="size-7 rounded-md border border-input p-0.5 cursor-pointer shrink-0"
                        />
                        <Input
                          id={`st-tag-lbl-${ti}`}
                          name={`tagLbl${ti}`}
                          value={t.label}
                          aria-label="Libellé de l’étiquette"
                          onChange={(ev) => mutate((w) => { w.tagDefs[ti].label = ev.target.value; })}
                          className="bg-card h-8 text-xs"
                        />
                        {t.id === 'evaluation' ? (
                          <Badge variant="outline" className="rounded-md text-[11px] shrink-0">bulletin</Badge>
                        ) : (
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            className="size-8 text-muted-foreground hover:text-destructive shrink-0"
                            aria-label="Supprimer l’étiquette"
                            onClick={() => mutate((w) => { w.tagDefs.splice(ti, 1); })}
                          >
                            <Trash2 className="size-3.5" />
                          </Button>
                        )}
                      </li>
                    ))}
                  </ul>
                </Card>
              </div>
            )}

            {/* =================== ONGLET 5 : SUPPLÉANCE =================== */}
            {tab === 'supp' && (
              <Card className="p-4 sm:p-5 gap-3.5 shadow-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h4 className="text-sm font-bold text-foreground inline-flex items-center gap-2">
                    <Printer className="size-4 text-primary" />
                    Bloc fixe de suppléance
                  </h4>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-8 text-xs gap-1.5 bg-card"
                    onClick={() =>
                      mutate((w) => {
                        w.substitutionBlock = substitutionTemplateFor(cat, w);
                      })
                    }
                  >
                    Insérer un modèle
                  </Button>
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="st-sub-block" className="text-xs font-semibold text-foreground">
                    Texte imprimé en tête de chaque feuille de suppléance
                  </label>
                  <Textarea
                    id="st-sub-block"
                    name="substitutionBlock"
                    rows={10}
                    value={draft.substitutionBlock}
                    onChange={(e) => mutate((w) => { w.substitutionBlock = e.target.value; })}
                    placeholder="Local, routines, départs / SDG, gestion de classe, plan B…"
                    className="bg-card text-sm"
                  />
                </div>
                <p className="text-xs text-muted-foreground">
                  Rappel : aucun nom d’élève. Les notes privées des séances ne sont jamais imprimées ni copiées.
                </p>
              </Card>
            )}

            {error && (
              <div className="rounded-lg border border-destructive/40 bg-destructive/10 px-3.5 py-2 text-xs font-semibold text-destructive">
                {error}
              </div>
            )}
          </div>
        </div>

        {/* Footer propre : note à gauche (au-dessus sur mobile), [Annuler] [✓ Enregistrer] en 50/50 sur mobile */}
        <footer className="px-4 sm:px-5 py-3 border-t border-border bg-card shrink-0 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <span className="text-xs text-muted-foreground text-center sm:text-left">
            Tous les onglets s’enregistrent ensemble.
          </span>
          <div className="grid grid-cols-2 sm:flex items-center gap-2">
            <Button type="button" variant="outline" className="bg-card" onClick={closeSettings}>
              Annuler
            </Button>
            <Button type="button" className="gap-1.5 shadow-xs" onClick={handleSave}>
              <Check className="size-4" />
              Enregistrer
            </Button>
          </div>
        </footer>
      </DialogContent>
    </Dialog>
  );
}
