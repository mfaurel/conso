# Outil OneStream : métadonnées

Une page web **locale** pour préparer, contrôler, vérifier (dry run), appliquer et journaliser des modifications de métadonnées OneStream :
renommage de descriptions UD7, ajout d'entités, ajout de comptes.

- **Site de présentation et démonstration** : https://mfaurel.github.io/conso/
- **Télécharger l'outil** : [`docs/telechargement/OneStream-Outil.zip`](docs/telechargement/OneStream-Outil.zip), puis lire `LISEZ-MOI.txt`.

GitHub sert uniquement à héberger le site et le fichier à télécharger. **Aucune clé, aucune configuration et aucune donnée OneStream** ne passe par GitHub.
Tout s'exécute sur le poste de l'utilisateur. La clé d'accès est saisie dans la page et n'est jamais écrite sur disque.

L'historique des versions est dans [`CHANGELOG.md`](CHANGELOG.md) ; ce qui reste à faire est dans [`FEUILLE-DE-ROUTE.md`](FEUILLE-DE-ROUTE.md) (les éléments livrés en sont retirés).

## Contenu du dépôt

| Dossier | Rôle |
|---|---|
| `src/tool/` | Sources de l'outil : `core.js` (logique, testée), `app.js` (interface), `tool.html`, `style.css` |
| `outil/` | Ce que reçoit l'utilisateur : page unique générée, relais local PowerShell, lanceur, LISEZ-MOI, modèles CSV |
| `onestream/` | Pour l'administrateur OneStream : règle `OS_MetadataSync`, table `XFC_MetadataSyncLog`, procédure |
| `src/site/processes.mjs` | Description des processus, dont sont générées les fiches `docs/processus/*.html` |
| `docs/` | Site de présentation (GitHub Pages), démonstration, zip à télécharger |
| `build/build.mjs` | Assemble la page unique, les fiches et le zip |
| `tests/` | `core.test.mjs` (logique, volumes), `static.test.mjs` (syntaxe, liens, zip), `ui/scenario.mjs` (navigateur), `relais/relais.tests.ps1` (relais, Windows) |

## Développement

```powershell
node --test tests/core.test.mjs tests/static.test.mjs   # logique, volumes, analyse statique
node tests/ui/scenario.mjs "C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe"   # scénario navigateur
powershell -NoProfile -ExecutionPolicy Bypass -File tests/relais/relais.tests.ps1   # relais local (Windows)
node build/build.mjs              # régénère outil/, docs/outil.html, docs/processus/, le zip
```

Après toute modification de `src/`, `outil/` ou `onestream/`, relancer le build et committer les fichiers générés.
La CI vérifie qu'ils sont à jour.
