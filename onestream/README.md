# Pour l'administrateur OneStream : installation unique

L'Outil OneStream est une page web locale. Il passe uniquement par l'API REST de OneStream, qui ne sait pas modifier directement les métadonnées.
Ce dossier contient donc ce qu'il faut installer **une fois** dans l'application, d'abord en **test** :

| Fichier | Rôle |
|---|---|
| `sql/XFC_MetadataSyncLog.sql` | Table de journal : l'outil y relit le résultat de chaque ligne |
| `business_rules/OS_MetadataSync.vb` | Règle d'extensibilité qui lit, vérifie et modifie les membres, et dit qui est connecté (Ping) |
| `business_rules/OS_ConsoAuto.vb` | Règle d'extensibilité qui encadre une consolidation lancée par l'outil (facultatif) |

## 1. Table de journal

Exécuter `sql/XFC_MetadataSyncLog.sql` sur la base **Application**, via un Data Adapter SQL ou une règle utilitaire.

## 2. Règle métier

1. *Application › Tools › Business Rules › Extensibility Rules* : créer `OS_MetadataSync`.
2. Coller le contenu de `business_rules/OS_MetadataSync.vb`, compiler et ajuster les éventuels écarts de signature BRApi propres à votre version (le code a été écrit pour les versions 8.x / 9.x et n'a pas encore été compilé).
3. La **version de la règle** (`RULE_VERSION`) est lue par l'outil : **3** depuis l'écriture d'une ligne par parent dans `Extract` (hiérarchies alternatives, NAV-06). Avec une règle en version 2, tout fonctionne ; un membre à parents multiples n'y apparaît que sous son premier parent.
4. Le mode `Ping` écrit l'identité de l'utilisateur (identifiant, nom complet, application, droit d'appliquer, version de la règle ; volontairement ni e-mail ni groupes, la table étant lisible par tous les utilisateurs de l'outil) : l'outil l'affiche en haut à droite et refuse d'appliquer si l'application ne correspond pas au profil. Les appels `BRApi.Security.Admin.GetUser` et `si.AppToken.AppName` sont protégés par des `Try` : s'ils diffèrent dans votre version, seule l'information correspondante manque.
5. Options en tête de règle :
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
- version d'API acceptée (7.2.0, sinon 5.2.0).

Les dimensions **ne se saisissent plus** : l'outil les lit à la connexion (voir ci-dessous).

## 6. Lecture automatique du paramétrage

À chaque connexion, l'outil lit par l'appel SQL de l'API (base *Application*, lecture seule) :

| Requête | Sert à |
|---|---|
| `dims` | toutes les dimensions : type (`DimTypeId`), nom, description, nombre de membres |
| `cubes` | les cubes |
| `cubeDims` | la dimension affectée à chaque type (UD1, UD2…) dans chaque cube |
| `scenarios` | les membres de la dimension Scénario |

**À valider en test** : les noms de tables et de colonnes (`Dim`, `Member`, `Cube`, `CubeDim`, `DimTypeId`) et la numérotation des types supposée par l'outil (0 Entity, 3 Scenario, 6 Account, 7 Flow, 10 à 17 pour UD1 à UD8 ; la requête `dims` peut renvoyer une autre numérotation si besoin). Si une requête ne convient pas, la corriger dans *Connexion › Paramètres avancés › Requêtes de lecture du paramétrage*, puis exporter la configuration pour les utilisateurs. En dernier recours, l'outil garde une saisie manuelle des dimensions.

## 7. Consolidation automatique (facultatif)

L'onglet *Consolidation* lance une séquence Data Management à la demande ou à des créneaux (par exemple 7 h, 13 h, 18 h, 22 h), puis lit le rapport de contrôle dans la table de journal.

1. Créer l'Extensibility Rule `OS_ConsoAuto` avec `business_rules/OS_ConsoAuto.vb` et compiler.
2. Renseigner `CONSO_USERS` (vide par défaut : **personne ne peut lancer**). Le contrôle porte sur les deux étapes de la règle. Réserver aussi la séquence à un groupe de sécurité dédié.
3. Créer la séquence `OS_ConsoAuto`, avec trois étapes dans cet ordre :

| Étape | Type | Paramètres |
|---|---|---|
| `OS_ConsoAuto_Start` | Execute Business Rule, règle `OS_ConsoAuto` | `Step=Start` |
| `OS_ConsoAuto_Calc` | Calculate (Consolidate) | cube, entité, scénario, période |
| `OS_ConsoAuto_Report` | Execute Business Rule, règle `OS_ConsoAuto` | `Step=Report` |

L'outil envoie `RunId`, `Mode=Conso`, `Cube`, `Entity`, `Scenario`, `Time`, `CalcType` et la liste des contrôles. **Point à vérifier** : si l'étape *Calculate* de votre version n'accepte pas ces variables de substitution, fixer le point de vue dans l'étape (une séquence par périmètre) et garder les mêmes valeurs dans l'outil.

Les contrôles du rapport sont des fins de member script lues après consolidation (ex. `A#EcartBilan:C#Local:V#YTD:F#Top:O#Top:I#Top`), comparées à une valeur attendue avec une tolérance. La règle n'accepte que les dimensions `A`, `C`, `V`, `F`, `O`, `I` et `U1` à `U8` : le cube, l'entité, le scénario et la période restent ceux de la consolidation, et les noms de membres envoyés sont vérifiés (pas de `:` ni de `#`).

Les requêtes de lecture du paramétrage, modifiables et importables avec une configuration, sont filtrées par l'outil : une seule instruction `SELECT`, sans `;`, commentaire ni mot-clé de modification.

La planification de l'outil tourne dans le navigateur : la page et le relais doivent rester ouverts, poste allumé. Pour une planification indépendante de tout poste (recommandé), planifier la séquence dans le *Task Scheduler* de OneStream : une tâche par créneau, avec `Cube`, `Entity`, `Scenario`, `Time` et `CalcType` (le guide pas à pas est sur la page *Automatisation* du site). Particularités de ce mode :

- l'outil n'envoie alors ni `RunId` ni liste de contrôles : l'étape `Start` génère un identifiant unique `sched-AAAAMMJJ-HHMMSS-xxxxxxxx` (un identifiant `sched-` fourni par un appelant est refusé), l'étape `Report` retrouve le dernier lancement planifié sans rapport du même utilisateur, cube, entité, scénario et période ;
- les contrôles sont ceux de `SCHED_CHECKS` en tête de règle (à renseigner : vide par défaut, le rapport ne contient alors que la ligne de synthèse) ;
- `Time` accepte `M-1` (mois précédent) et `M` (mois en cours), résolus à chaque lancement : rien à modifier chaque mois ;
- le compte qui exécute la tâche doit figurer dans `CONSO_USERS` ;
- l'outil liste ces exécutions (onglet *Consolidation*, section *Lancées par OneStream*) et notifie les nouveaux rapports.

**Synchrone ou non** : selon la version, `ExecuteSequence` attend la fin de la séquence ou rend la main tout de suite. L'outil fonctionne dans les deux cas : il suit l'avancement dans la table de journal (lignes `ConsoStart` puis `ConsoReport`).

## 8. Vérification

Dans l'outil, le bouton **Se connecter et tout récupérer** vérifie dans l'ordre :

1. la clé est acceptée et la table de journal existe ;
2. la séquence s'exécute et la règle répond (mode `Ping`), avec l'identité de l'utilisateur ;
3. le paramétrage se lit (dimensions, cubes, scénarios) ;
4. les membres de chaque dimension se lisent.

Côté OneStream, chaque exécution laisse aussi une ligne dans le journal d'erreurs (`OS_MetadataSync run=...`).

## Purge

La table conserve tout. Les extractions de listes (`Mode = 'Extract'`) peuvent être purgées après 30 jours (requête en commentaire dans le script SQL).
