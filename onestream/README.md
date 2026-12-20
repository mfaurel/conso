# Mise en place côté OneStream

À faire **d'abord sur une application de développement ou de test**, puis en production.

## 1. Table de journal

Exécuter `sql/XFC_GH_MetadataLog.sql` sur la base **Application**, via un Data Adapter SQL ou un BR utilitaire.
GitHub relit cette table pour construire ses journaux, et elle reste dans OneStream comme piste d'audit.

## 2. Règle métier

1. *Application > Tools > Business Rules > Extensibility Rules* : créer `GH_MetadataSync`.
2. Coller le contenu de `business_rules/GH_MetadataSync.vb`, compiler et corriger les éventuels écarts de signature BRApi propres à votre version.
3. Laisser `ENABLE_CREATE = False` : seuls le renommage et le dry run des créations sont actifs.

## 3. Étape et séquence Data Management

| Objet | Valeur |
|---|---|
| Étape | `GH_MetadataSync_Step`, type *Execute Business Rule*, règle `GH_MetadataSync` |
| Séquence | `GH_MetadataSync`, qui contient uniquement l'étape ci-dessus |
| Groupe d'accès | Un groupe dédié, par exemple `GRP_GitHub_Automation` |

Les variables envoyées par l'API (`RunId`, `Mode`, `Payload`…) arrivent dans `args.NameValuePairs`.

## 4. Utilisateurs techniques et jetons

Deux utilisateurs **dédiés**, jamais des comptes nominatifs. Les modifications leur sont attribuées dans l'audit OneStream, et GitHub garde de son côté le nom de la personne qui a déclenché le run.

| Utilisateur | Environnement GitHub | Droits |
|---|---|---|
| `svc_github_conso_read` | `onestream-dryrun` | Exécuter la séquence et écrire dans la table de journal. **Aucun droit de modification des métadonnées.** |
| `svc_github_conso_write` | `onestream-prod` (avec approbation) | Les mêmes droits, plus la modification des métadonnées des dimensions concernées |

- La règle refuse le mode `Apply` pour tout utilisateur absent de `APPLY_USERS`. Un jeton de dry run divulgué ne permet donc pas d'écrire.
- Aucun des deux n'a de droit de saisie de données.
- Générer pour chacun un **Personal Access Token** (OneStream IdentityServer), avec une durée limitée (90 jours conseillés) et une rotation notée au calendrier.
- Ranger chaque jeton **uniquement** dans les secrets de son environnement GitHub (voir `docs/architecture.html`).

## 5. Test

```powershell
# poste local, avec .env rempli sur l'application de DEV
python -m osctl extract --dimension UD7
python -m osctl plan --type ud7_rename
python -m osctl run --mode dry-run --reason "premier test"
```

Contrôler le contenu de `XFC_GH_MetadataLog` et le journal d'erreurs OneStream (message `GH_MetadataSync run=...`).

## 6. Créations d'entités et de comptes

Le dry run des créations fonctionne déjà : il vérifie que le membre n'existe pas encore et que son parent existe.
L'application réelle (`CreateMember`) doit être compilée et testée en développement avant de passer `ENABLE_CREATE = True`.
Il faudra aussi compléter les propriétés suivantes :

- **Entité** : devise, IC. Sur la relation au parent : % de consolidation, % de détention, méthode.
- **Compte** : type de compte, IC.

En attendant, la voie la plus sûre pour ces ajouts reste le chargement XML, préparé et contrôlé ici.
