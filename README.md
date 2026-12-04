# Ma planif

Application web autonome de planification scolaire (Québec), en HTML/CSS/JS vanilla.
Aucune installation, aucun serveur applicatif, **aucune donnée d’élève**.

## Utiliser

- **En ligne** : publier le dossier sur GitHub Pages (Settings → Pages → branche `main`, dossier racine).
- **En local** : servir le dossier en HTTP (le catalogue `pda.json` est chargé par `fetch`), par exemple :
  `npx serve .` puis ouvrir l’adresse affichée. Ouvrir `index.html` directement (`file://`) ne fonctionne pas.

Premier lancement : une **page d’accueil** (carnet de notes) précède l’application — bouton **Ouvrir mon carnet** ou touche Entrée ; la case « Ne plus afficher » la masque (clic sur « Ma planif » pour y revenir). Ensuite : **Essayer la démo** (rien n’est enregistré) ou **Paramètres** (année, profil, horaire).

## Données

- Tout est enregistré dans le `localStorage` du navigateur (clé `maplanif.v1`).
- Menu → **Exporter (.json)** pour sauvegarder ; un rappel s’affiche après 7 jours sans sauvegarde.
- Menu → **Importer (.json)** pour restaurer (Ctrl+Z annule l’import).
- Menu → **Nouvelle année** : exporte, puis garde la structure (horaire, groupes, couleurs, blocs, tags) et vide les séances et le suivi.

## Raccourcis

Entrée = valider · Échap = fermer · Ctrl+Z = annuler · `/` ou Ctrl+K = recherche.

## Structure

- `index.html`, `css/app.css` (écran), `css/landing.css` (page d’accueil), `css/print.css` (impression), `base.css` (base visuelle).
- `js/` : domaine pur (`calendar`, `catalog`, `storage`, `moves`, `coverage`, `store`, `search`, `print`, `demo`), `js/ui/` (accueil, modales, panneau, paramètres), `js/views/` (annuelle, mensuelle, hebdo, quotidienne).
- `pda.json` : catalogue pédagogique PFEQ (profils, matières dont l’éducation physique, compétences, notions). Chaque notion porte une `categorie` (ex. « Lecture — stratégies », « Géométrie ») qui regroupe l’affichage dans la vue annuelle et le sélecteur de notions ; dans la vue annuelle, compétences et catégories se replient et chaque notion ouvre sa fiche (repères, séances liées).

## Tests

```
node --test tests/
```
