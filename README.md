# Ma planif

Application web autonome de planification scolaire (Québec), en HTML/CSS/JS vanilla.
Aucune installation, aucun serveur applicatif, **aucune donnée d’élève**.

## Utiliser

- **En ligne** : publier le dossier sur GitHub Pages (Settings → Pages → branche `main`, dossier racine).
- **En local** : servir le dossier en HTTP (le catalogue `pda.json` est chargé par `fetch`), par exemple :
  `npx serve .` puis ouvrir l’adresse affichée. Ouvrir `index.html` directement (`file://`) ne fonctionne pas.

Premier lancement : la **page d’accueil** permet d’ouvrir sa planification, d’importer une sauvegarde ou d’essayer la démo (rien n’est enregistré). La case « Ouvrir directement mon carnet la prochaine fois » masque l’accueil ; cliquer sur « Ma planif » pour y revenir. Les **Paramètres** permettent de configurer l’année, le profil et l’horaire.

## Données

- Tout est enregistré dans le `localStorage` du navigateur (clé `maplanif.v1`).
- Menu → **Exporter (.json)** pour sauvegarder ; un rappel s’affiche après 7 jours sans sauvegarde.
- Menu → **Importer (.json)** pour restaurer (Ctrl+Z annule l’import).
- Le sélecteur **Groupe** est commun aux vues et mémorisé dans ce navigateur. En semaine et au jour, les autres groupes restent visibles en atténué ; au mois, ils sont masqués. Les séances sans groupe restent incluses. La démo ne modifie pas cette préférence.
- Sur petit écran, la semaine s’affiche jour par jour et le mois en agenda ; les grilles restent disponibles sur grand écran.
- Menu → **Nouvelle année** : exporte, puis garde la structure (horaire, groupes, couleurs, blocs, tags) et vide les séances et le suivi.

## Raccourcis

Entrée = valider · Échap = fermer · Ctrl+Z = annuler · `/` ou Ctrl+K = recherche.

## Structure

- `index.html`, `css/app.css` (écran), `css/landing.css` (page d’accueil), `css/print.css` (impression), `base.css` (base visuelle).
- `js/` : domaine pur (`calendar`, `catalog`, `storage`, `moves`, `coverage`, `store`, `search`, `print`, `demo`), `js/ui/` (accueil, modales, panneau, paramètres), `js/views/` (annuelle, mensuelle, hebdo, quotidienne).
- `pda.json` : catalogue pédagogique PFEQ (profils, matières dont l’éducation physique, compétences, notions). Chaque notion porte une `categorie` (ex. « Lecture — stratégies », « Géométrie ») qui regroupe l’affichage dans la vue annuelle et le sélecteur de notions ; dans la vue annuelle, compétences et catégories se replient et chaque notion ouvre sa fiche (repères, séances liées).
- Les familles de documents pédagogiques déclarées sont indiquées dans `pda.json` et dans « À propos et sources pédagogiques ». Les documents originaux et leurs liens précis ne sont pas inclus ; leur correspondance avec le catalogue reste à vérifier.

## Tests

```
node --test tests/
```
