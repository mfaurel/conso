# Conso · OneStream : changements de métadonnées tracés

Ce dépôt sert à préparer, contrôler, appliquer et journaliser des changements de métadonnées OneStream.
Le premier cas couvert est le **renommage des descriptions UD7**. L'ajout d'entités et de comptes est déjà contrôlé et vérifiable en dry run.

| Élément | Où |
|---|---|
| Site (outil UD7, journal, automatisations, sécurité) | `docs/`, publié par GitHub Pages |
| Outil en ligne de commande | `osctl/` (`python -m osctl …`) |
| Fichiers de changement | `data/ud7/renames.csv`, `data/entities/add_entities.csv`, `data/accounts/add_accounts.csv` |
| Snapshots des dimensions | `data/snapshots/*.csv`, rafraîchis chaque semaine par le workflow |
| Règle OneStream + table de journal | `onestream/` (voir `onestream/README.md`) |
| Workflows | `.github/workflows/` |
| Journaux | artefacts des runs, et `logs/` si `COMMIT_LOGS=true` |

> ⚠️ Le dépôt est **public** : ne pas y mettre de données réelles avant de l'avoir passé en privé. Les fichiers `data/` actuels sont des exemples fictifs.

## Circuit

1. **Contrôle hors ligne** : `python -m osctl plan --type ud7_rename`. Le plan liste, ligne par ligne, l'avant, l'après et le statut, et porte une empreinte SHA-256.
2. **Dry run OneStream** : la règle `GH_MetadataSync` lit les valeurs réelles et répond `would_update`, `unchanged`, `conflict` ou `not_found`. Rien n'est sauvegardé.
3. **Application** : seulement après approbation (environnement `onestream-prod`) et uniquement pour le plan validé au dry run. Chaque écriture est relue.
4. **Journal** : un JSONL par run (`logs/runs/AAAA-MM/<run>_<mode>.jsonl`) et un index `logs/index.json`. OneStream garde de son côté la table `XFC_GH_MetadataLog`.

## En local

```powershell
pip install -r requirements.txt
copy .env.example .env    # URL OneStream, application, jeton : jamais commité
python -m pytest -q
python -m osctl plan --type ud7_rename
python -m osctl run --mode dry-run --simulate --reason "test"   # sans OneStream
python -m osctl run --mode dry-run --reason "TICKET-1"           # dry run réel
python -m osctl run --mode apply   --reason "TICKET-1"
python -m osctl extract --dimension UD7
python -m osctl patch-xml --xml extract.xml --out a_charger.xml  # voie manuelle sans API
```

## Mise en route

Voir `docs/architecture.html` (secrets, environnements, réseau) et `onestream/README.md` (règle, séquence, utilisateur technique).
Les endpoints et l'`api-version` suivent le *REST API Implementation Guide* de OneStream : vérifiez-les pour votre release.
