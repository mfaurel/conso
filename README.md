# Outil OneStream : métadonnées

Une page web **locale** pour préparer, contrôler, vérifier (dry run), appliquer et journaliser des modifications de métadonnées OneStream :
renommage de descriptions et ajout de membres (entités, comptes, flux, UD1 à UD8) sur toutes les dimensions de l'application, en lots multi-dimensions si besoin.
Elle lit aussi le référentiel (comparaison entre environnements ou avec un fichier Excel) et pilote des consolidations planifiées.

- **Site de présentation et démonstration** : https://mfaurel.github.io/conso/
- **Télécharger l'outil** : [`docs/telechargement/OneStream-Outil.zip`](docs/telechargement/OneStream-Outil.zip), puis lire `LISEZ-MOI.txt`.

GitHub sert uniquement à héberger le site et le fichier à télécharger. **Aucune clé, aucune configuration et aucune donnée OneStream** ne passe par GitHub.
Tout s'exécute sur le poste de l'utilisateur. La clé d'accès est saisie dans la page et n'est jamais écrite sur disque.

## Contenu du dépôt

| Dossier | Rôle |
|---|---|
| `src/tool/` | Sources de l'outil : `core.js` (logique, testée), `app.js` (socle et formulaires), `referentiel.js`, `conso.js`, `multi.js` (onglets), `tool.html`, `style.css` |
| `outil/` | Ce que reçoit l'utilisateur : page unique générée, relais local PowerShell, lanceurs, scripts facultatifs (`Diagnostic-Poste`, `Demarrage-Automatique`, `archiver-journaux`), LISEZ-MOI, modèles CSV |
| `onestream/` | Pour l'administrateur OneStream : règles `OS_MetadataSync` (version 3) et `OS_ConsoAuto`, table `XFC_MetadataSyncLog`, procédure |
| `src/site/` | `processes.mjs` (fiches `docs/processus/*.html`) et `roadmap.mjs` (feuille de route : source unique, références stables) |
| `docs/` | Site de présentation (GitHub Pages) : démonstration, guide, sécurité, automatisation, zip et somme SHA-256 à télécharger, `assets/vendor` (Mermaid local, voir son LISEZ-MOI) |
| `build/build.mjs` | Assemble la page unique, les fiches, la feuille de route et le zip |
| `tests/` | `core.test.mjs` (logique, volumes), `static.test.mjs` (syntaxe, liens, zip, ressources externes), `ui/scenario.mjs` (navigateur, accessibilité), `relais/relais.tests.ps1` (relais et scripts, Windows) |
| `.github/workflows/` | Site (`pages`), relais sous Windows (`relais`), Chrome et Edge (`navigateurs`), versions publiées (`release`, sur tag `vX.Y.Z`) |

## Où trouver quoi

- **Ce qui existe** : [`CHANGELOG.md`](CHANGELOG.md), version par version (la version courante est dans `VERSION`).
- **Ce qui reste à faire** : [`FEUILLE-DE-ROUTE.md`](FEUILLE-DE-ROUTE.md), avec les prérequis de chaque élément. Un élément livré en est retiré et décrit dans le changelog ; ses références (ID-06, QOL-03…) ne sont jamais réutilisées.
- **Installer côté OneStream** : [`onestream/README.md`](onestream/README.md) (aussi dans le zip, dossier `pour-administrateur`).

## Développement

```powershell
node --test tests/core.test.mjs tests/static.test.mjs   # logique, volumes, analyse statique
node tests/ui/scenario.mjs "C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe"   # scénario navigateur
powershell -NoProfile -ExecutionPolicy Bypass -File tests/relais/relais.tests.ps1   # relais local (Windows)
node build/build.mjs              # régénère outil/, docs/outil.html, docs/processus/, le zip
```

Après toute modification de `src/`, `outil/` ou `onestream/`, relancer le build et committer les fichiers générés.
La CI vérifie qu'ils sont à jour.
