# Ma planif

Application web autonome de planification scolaire (Québec), avec une interface React/Vite et un moteur métier JavaScript partagé avec l’ancienne interface.
Aucune installation, aucun serveur applicatif, **aucune donnée d’élève**.

## Utiliser

- **En ligne** : le workflow GitHub Actions publie automatiquement `refonte-shadcn` sur GitHub Pages. Dans Settings → Pages, sélectionnez **GitHub Actions** comme source.
- **En local** : `npm ci`, puis `npm run dev` et ouvrez l’adresse affichée (par défaut `http://localhost:3000`). Le catalogue `pda.json` est chargé par `fetch`; ouvrir `index.html` directement (`file://`) ne fonctionne pas.

Premier lancement : après la **page d’accueil**, un parcours propose de configurer le profil et les groupes, le calendrier puis l’horaire. Il reste possible de fermer ce parcours et de revenir aux **Paramètres** plus tard. Une planification existante ou la démo ne déclenche pas ce parcours. La case « Ouvrir directement ma planification la prochaine fois » masque l’accueil ; cliquer sur « Ma planif » pour y revenir.

- **Ma classe** : choisissez les matières enseignées pour chaque groupe dans les paramètres. Les matières déjà utilisées dans ses séances restent visibles dans son suivi.
- **Calendrier → Année** : 3 étapes par défaut. Passer à 4 divise la dernière étape en deux (dates modifiables), sans reprendre les pondérations du bulletin. Pour revenir à 3, videz d’abord la planification de l’étape 4.
- **Planificateur annuel** : choisissez une étape dans le tiroir pour y placer une notion à la fois. Une notion peut être placée dans plusieurs étapes pour le réinvestissement.
- **Recherche et suivi PDA** : recherchez par mots-clés, puis affichez les autres résultats au besoin. Une notion ouverte dans le suivi est mise en évidence ; sa fiche permet de choisir une date et une période pour la planifier ou la réinvestir.
- **Tableau de bord** : filtrez par matière et recherchez une notion. La pastille `0×`, `1×`, `2×`… compte les séances **faites** de l’année pour le groupe et le niveau actifs. À `1×`, le planificateur propose **Réinvestir** sans masquer ni barrer la notion.
- **Acquis** : indiquez manuellement ce statut dans le tableau de bord ou la fiche d’une notion, sans lier l’acquisition au nombre de séances. Le choix concerne un groupe et un niveau, jamais un élève. Le statut revient à zéro dans un nouveau carnet annuel.

Le thème est clair par défaut. Le thème sombre est activé dans le menu et conservé avec les préférences du carnet.

La démo conserve un horaire 2026-2027 avec des congés et journées pédagogiques fictifs. Les journées de tempête conditionnelles ne sont pas bloquées ; les demi-journées d’accueil des 27 et 28 août ne sont pas représentées comme congés complets. Ces dates ne sont pas ajoutées aux carnets personnels.

## Données

- Tout est enregistré dans le `localStorage` du navigateur (clé `maplanif.v1`).
- Menu → **Enregistrer (.json)** pour sauvegarder ; un rappel s’affiche après 7 jours sans sauvegarde.
- Menu → **Ouvrir un fichier (.json)** pour restaurer (Ctrl+Z annule l’import).
- Le sélecteur **Groupe** est commun aux vues et mémorisé dans ce navigateur. En semaine et au jour, les autres groupes restent visibles en atténué ; au mois, ils sont masqués. Les séances sans groupe restent incluses. La démo ne modifie pas cette préférence.
- Sur petit écran, la semaine s’affiche jour par jour et le mois en agenda ; les grilles restent disponibles sur grand écran.
- Le bouton **Suppléance** des vues quotidienne, hebdomadaire et mensuelle permet de choisir une plage de dates, de prévisualiser les feuilles, de copier le courriel ou d’imprimer. Chaque séance active est incluse avec les blocs fixes.
- Menu → **Nouvelle année** : exporte, puis garde la structure (horaire, groupes, couleurs, blocs, tags) et vide les séances et le suivi.
- **Synchronisation cloud (optionnelle)** : connexion par Google personnel ou courriel/mot de passe via Supabase (mode hors-ligne conservé, aucune donnée d’élève). Le retour OAuth cible toujours le site publié; avant de résoudre un conflit, la version non retenue est archivée dans le compte et, si cette copie échoue, rien n’est remplacé. Voir [`supabase/README.md`](./supabase/README.md) pour activer la configuration.

## Raccourcis

Entrée = valider · Échap = fermer · Ctrl+Z = annuler · `/` ou Ctrl+K = recherche.

## Structure

- `src/` : interface React et composants shadcn/ui; `src/index.css` définit le thème clair/sombre et `css/print.css` les styles d’impression.
- `index.html`, `css/app.css` et `css/landing.css` : interface legacy.
- `js/` : domaine pur (`calendar`, `catalog`, `storage`, `moves`, `coverage`, `store`, `search`, `print`, `demo`), `js/ui/` (accueil, modales, panneau, paramètres), `js/views/` (annuelle, mensuelle, hebdo, quotidienne).
- `pda.json` : catalogue pédagogique PFEQ (profils, matières, compétences, notions). Chaque notion porte une `categorie` (ex. « Lecture — stratégies », « Géométrie ») qui regroupe l’affichage dans la vue annuelle et le sélecteur de notions ; dans la vue annuelle, compétences et catégories se replient et chaque notion ouvre sa fiche (repères, séances liées).
- Les fiches de notions et « Sources pédagogiques » donnent accès aux références. Un repère propre à l’entrée identifie la section vérifiée ; à défaut, les liens portent sur la matière et ne certifient pas l’entrée. Les exemples préscolaires éclairent l’observation sans créer d’attentes annuelles. Le profil d’accueil vise l’ILSS primaire : l’année scolaire ne détermine pas un palier.

## Tests

```
npm test
npm run build
```
