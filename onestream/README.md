# Pour l'administrateur OneStream : installation unique

L'Outil OneStream est une page web locale. Il passe uniquement par l'API REST de OneStream, qui ne sait pas modifier directement les métadonnées.
Ce dossier contient donc ce qu'il faut installer **une fois** dans l'application, d'abord en **test** :

| Fichier | Rôle |
|---|---|
| `sql/XFC_MetadataSyncLog.sql` | Table de journal : l'outil y relit le résultat de chaque ligne |
| `business_rules/OS_MetadataSync.vb` | Règle d'extensibilité qui lit, vérifie et modifie les membres |

## 1. Table de journal

Exécuter `sql/XFC_MetadataSyncLog.sql` sur la base **Application**, via un Data Adapter SQL ou une règle utilitaire.

## 2. Règle métier

1. *Application › Tools › Business Rules › Extensibility Rules* : créer `OS_MetadataSync`.
2. Coller le contenu de `business_rules/OS_MetadataSync.vb`, compiler et ajuster les éventuels écarts de signature BRApi propres à votre version (le code a été écrit pour les versions 8.x / 9.x et n'a pas encore été compilé).
3. Options en tête de règle :
   - `ENABLE_CREATE = False` : l'ajout d'entités et de comptes reste en **dry run seulement**. Passer à `True` après validation de `CreateMember` en test, et après avoir complété les propriétés (devise, IC, type de compte, % et méthode de consolidation).
   - `APPLY_USERS` : liste des utilisateurs autorisés à **appliquer**. Elle est **vide par défaut, donc personne ne peut appliquer** : la règle refuse plutôt qu'elle n'autorise. Les autres utilisateurs peuvent tester, lire et faire des dry runs. Renseigner les noms exacts des utilisateurs OneStream (ex. `{"jdupont", "mmartin"}`).

## 3. Étape et séquence Data Management

| Objet | Valeur |
|---|---|
| Étape | `OS_MetadataSync_Step`, type *Execute Business Rule*, règle `OS_MetadataSync` |
| Séquence | `OS_MetadataSync`, qui contient uniquement l'étape ci-dessus |
| Groupe d'accès | Un groupe dédié, par exemple `GRP_Outil_Metadonnees` |

Les variables envoyées par l'outil (`RunId`, `Mode`, `Payload`…) arrivent dans `args.NameValuePairs`.

## 4. Accès des utilisateurs

- Chaque utilisateur se sert de **sa propre** clé, un Personal Access Token généré dans OneStream IdentityServer, avec une durée limitée. Ses actions lui sont ainsi attribuées dans l'audit OneStream et dans la table de journal (`UserName`).
- Droits nécessaires : accès à l'application, membre du groupe de la séquence, droit de modifier les métadonnées des dimensions concernées. Pour une personne qui ne fait que des dry runs, aucun droit de modification n'est nécessaire.
- L'API REST doit être activée sur l'environnement (cas standard en OneStream Cloud).

## 5. Valeurs à communiquer aux utilisateurs

Elles se saisissent dans l'outil, onglet *Connexion › Paramètres avancés*, ou via un fichier de configuration à importer (bouton *Exporter la configuration* depuis un poste déjà réglé) :

- adresse OneStream, nom de l'application ;
- version d'API acceptée (7.2.0, sinon 5.2.0) ;
- noms des dimensions UD7, Entités et Comptes, et leur filtre de membres (ex. `U7#Root.Descendants`).

## 6. Vérification

Dans l'outil, le bouton **Tester la connexion** vérifie trois choses dans l'ordre :

1. la clé est acceptée et la table de journal existe ;
2. la séquence s'exécute ;
3. la règle répond (mode `Ping`).

Côté OneStream, chaque exécution laisse aussi une ligne dans le journal d'erreurs (`OS_MetadataSync run=...`).

## Purge

La table conserve tout. Les extractions de listes (`Mode = 'Extract'`) peuvent être purgées après 30 jours (requête en commentaire dans le script SQL).
