# Feuille de route

Généré depuis `src/site/roadmap.mjs` (ne pas modifier à la main). Version en ligne : page « Feuille de route » du site.

Priorité : P1 = Prochain lot, P2 = Ensuite, P3 = Si utile. Effort : S = moins d'une journée, M = quelques jours, L = une semaine ou plus.

## Savoir qui est connecté, et où

Avant toute action, l'utilisateur doit voir en un coup d'œil sous quel compte OneStream il travaille, sur quelle application et quel environnement, et que la clé ou le cookie fourni correspond bien à lui.

- [x] **ID-01 · Badge de connexion en haut à droite** (livré v0.6.0) (P1, M, Fonctionnalité, demandé)  
  Affiche en permanence : utilisateur OneStream (identifiant), nom et prénom, application, environnement (TEST / PRODUCTION) et heure de la dernière vérification. Gris = non vérifié, vert = vérifié, orange = vérification ancienne, rouge = clé refusée.
- [x] **ID-02 · Récupérer l'identité complète de l'utilisateur** (livré v0.6.0) (P1, M, OneStream / admin, demandé, dépend de : Règle OS_MetadataSync)  
  Étendre le mode Ping de la règle : identifiant (si.UserName), nom complet, nom de l'application, droit d'appliquer, version de la règle. E-mail et groupes ne sont pas écrits : la table de journal est lisible par tous les utilisateurs. Les appels exacts de l'API des règles sont à confirmer à la compilation.
- [x] **ID-03 · Panneau « Où suis-je ? » en un clic sur le badge** (livré v0.6.0) (P1, S, Fonctionnalité, demandé)  
  Adresse du serveur, application, profil, type de clé, version d'API, séquence, table de journal, dimension et filtre en cours, nombre de membres lus et date de lecture, relais actif ou non, utilisateur Windows du poste.
- [x] **ID-04 · Alerte d'incohérence d'identité** (livré v0.6.0) (P1, S, Sécurité, demandé)  
  Avertir si l'utilisateur OneStream renvoyé ne correspond pas au nom saisi pour le journal ou à l'utilisateur Windows, ou si l'application renvoyée diffère de celle du profil (clé d'un autre environnement).
- [x] **ID-05 · Afficher les droits effectifs** (livré v0.6.0) (P1, S, Fonctionnalité, dépend de : Règle OS_MetadataSync)  
  Lire / dry run / appliquer : le Ping indique si l'utilisateur figure dans la liste autorisée à appliquer. Le bouton Appliquer est expliqué (« vous n'êtes pas autorisé à appliquer, voir l'administrateur ») au lieu d'échouer à l'exécution.
- [ ] **ID-06 · Revérification automatique** (P2, S, Confort d'usage)  
  Ping silencieux avant chaque dry run ou application, et toutes les 10 minutes quand la page est ouverte. Un 401 fait passer le badge au rouge avec le message « clé expirée, recollez-la ».
- [ ] **ID-07 · Expiration des jetons OAuth** (P3, S, Confort d'usage)  
  Pour un jeton OAuth au format JWT, lire sa date d'expiration localement et afficher un compte à rebours. Les PAT OneStream sont opaques : rien à décoder, seule la revérification fait foi.
- [x] **ID-08 · Changement de profil = déconnexion explicite** (livré v0.6.0) (P1, S, Sécurité)  
  Passer d'un profil à l'autre efface la clé en mémoire et les listes chargées, pour ne jamais envoyer à la production une clé ou une liste de test.
- [ ] **ID-09 · Filigrane PRODUCTION** (P3, S, Confort d'usage)  
  En plus du bandeau rouge, un filigrane discret en fond de page quand le profil est marqué production.

## Exécuter en sachant exactement ce qui va se passer

Chaque bouton qui appelle OneStream passe par une fenêtre de confirmation qui récapitule la cible, l'action et le résultat prévu. Après l'exécution, un compte rendu d'audit s'affiche.

- [x] **EX-01 · Fenêtre de confirmation récapitulative** (livré v0.6.0) (P1, M, Fonctionnalité, demandé)  
  Pour le dry run et l'application : environnement, utilisateur OneStream, application, processus, dimension (nom, type, filtre), nombre de lignes par statut, aperçu avant → après des premières lignes, motif, empreinte du lot. Boutons « Annuler » et « Exécuter ».
- [x] **EX-02 · Résultat prévu dans la confirmation d'application** (livré v0.6.0) (P1, S, Fonctionnalité, demandé)  
  La fenêtre d'application reprend le résultat du dry run : « 42 descriptions seront modifiées, 3 lignes inchangées ignorées, 0 erreur ».
- [x] **EX-03 · Ce qui ne sera pas fait** (livré v0.6.0) (P1, S, Fonctionnalité)  
  Lister dans la confirmation les lignes exclues (inchangées, en erreur) pour éviter les surprises.
- [x] **EX-04 · Réversibilité annoncée** (livré v0.6.0) (P1, S, Fonctionnalité)  
  La confirmation précise si l'action se défait depuis l'outil (renommage : retour arrière en un clic) ou non (création de membre : suppression manuelle dans OneStream).
- [x] **EX-05 · Case « J'ai relu » avant application** (livré v0.6.0) (P2, S, Sécurité)  
  Case à cocher obligatoire avant toute application, en plus de la saisie du nom de l'environnement en production.
- [x] **EX-06 · Compte rendu d'audit après exécution** (livré v0.6.0) (P1, M, Fonctionnalité, demandé)  
  Fenêtre de fin : identifiant du lot, durée, utilisateur OneStream, résultats par statut, anomalies en tête, emplacement des fichiers de journal, boutons « Copier le résumé » (pour un ticket ou un e-mail) et « Imprimer / PDF ».
- [x] **EX-07 · Vérification automatique après application** (livré v0.6.0) (P1, S, Fonctionnalité)  
  L'outil relit déjà la liste. Ajouter la comparaison attendu / obtenu et afficher « 0 écart » ou la liste des écarts.
- [ ] **EX-08 · Détail technique dépliable** (P2, S, Fonctionnalité)  
  Pour la transparence : adresse appelée, séquence, paramètres envoyés (jamais la clé), nombre de paquets et taille des données.
- [ ] **EX-09 · Barre de progression et arrêt propre** (P2, M, Confort d'usage)  
  Pourcentage par paquet et bouton « Arrêter après le paquet en cours » pour les gros lots. Le journal indique où l'exécution s'est arrêtée.
- [ ] **EX-10 · Confirmation légère pour les lectures** (P2, S, Confort d'usage)  
  La lecture ne modifie rien : pas de fenêtre, mais un rappel de la cible dans le bouton (« Lire UD7_Principal sur TEST »).

## Voir la structure : arborescence et contexte

Savoir sur quel membre, quel parent et quelle branche on agit.

- [x] **NAV-01 · Fil d'Ariane sur chaque formulaire** (livré v0.6.0) (P1, S, Confort d'usage, demandé)  
  Environnement › Application › Dimension › Processus, toujours visible au-dessus du tableau.
- [x] **NAV-02 · Vue en arbre de la dimension** (livré v0.6.0) (P1, M, Fonctionnalité, demandé)  
  Afficher la liste lue sous forme d'arbre dépliable (parents / enfants), avec recherche. Le choix d'un membre ou d'un parent peut se faire dans l'arbre.
- [ ] **NAV-03 · Chemin complet du membre** (P2, S, Confort d'usage)  
  Dans le sélecteur et le tableau : Root › Groupe › Sous-groupe › membre, pour lever les ambiguïtés entre membres de libellé proche.
- [ ] **NAV-04 · Fiche membre au survol** (P2, S, Confort d'usage)  
  Description, parent, nombre d'enfants, propriétés principales (devise, type de compte, IC) lorsqu'elles sont lues.
- [ ] **NAV-05 · Lecture des propriétés des membres** (P2, M, OneStream / admin, dépend de : Règle OS_MetadataSync)  
  Étendre le mode Extract : devise des entités, type de compte, IC, texte 1 à 8. Permet de contrôler les ajouts contre l'existant.
- [ ] **NAV-06 · Parents multiples** (P3, M, Fonctionnalité, dépend de : Règle OS_MetadataSync)  
  Gérer les membres présents sous plusieurs parents (hiérarchies alternatives) dans l'arbre et les contrôles.

## Nouvelles fonctionnalités métier

Étendre ce que l'outil sait faire, toujours avec liste, contrôle, dry run, application et journal.

- [x] **FN-01 · Lecture automatique du paramétrage à la connexion** (livré v0.6.0) (P1, M, Fonctionnalité, demandé)  
  Dimensions, cubes, correspondance cube / type de dimension (UD1 = Fonctions…) et scénarios lus dans OneStream à chaque connexion : rien n'est saisi en dur, une dimension ajoutée dans OneStream apparaît dans l'outil. Requêtes modifiables dans les paramètres avancés.
- [x] **FN-02 · Onglet Référentiel** (livré v0.6.0) (P1, M, Fonctionnalité, demandé)  
  Tout le paramétrage et tous les membres en lecture, arborescences, téléchargement CSV, comparaison avec un export précédent ou avec un autre profil (TEST / PRODUCTION).
- [x] **FN-03 · Consolidation planifiée** (livré v0.6.0) (P1, L, Fonctionnalité, demandé, dépend de : Administrateur OneStream)  
  Lancement à la demande ou à des créneaux (7 h, 13 h, 18 h, 22 h…), suivi lancement / réception / fin, contrôles lus après consolidation, notifications du navigateur, historique et fichiers de journal. Séquence OS_ConsoAuto à créer par l'administrateur.
- [ ] **FN-04 · Consolidation planifiée côté serveur** (P2, S, OneStream / admin, dépend de : Administrateur OneStream)  
  Alternative sans poste allumé : planifier la séquence OS_ConsoAuto dans le Task Scheduler de OneStream ; l'outil ne sert plus qu'à lire les rapports et alerter.
- [ ] **FN-05 · Alerte par e-mail ou Teams en fin de consolidation** (P3, M, Fonctionnalité, dépend de : Administrateur OneStream)  
  Depuis la règle OS_ConsoAuto (envoi par le serveur OneStream), pour être prévenu sans l'outil ouvert.
- [ ] **FN-06 · Activer la création de membres** (P1, M, OneStream / admin, dépend de : Administrateur OneStream)  
  Valider CreateMember en environnement de test, puis activer l'application réelle pour les entités, comptes et membres.
- [ ] **FN-07 · Lot multi-dimensions** (P2, M, Fonctionnalité)  
  Un seul fichier avec une colonne « dimension » : l'outil le découpe en lots, un par dimension, avec un dry run et une confirmation communs.
- [ ] **FN-08 · Descriptions par langue** (P2, M, Fonctionnalité, dépend de : Règle OS_MetadataSync)  
  Renommer les descriptions fr-FR, en-US… en plus de la description par défaut.
- [ ] **FN-09 · Déplacer un membre (changer de parent)** (P2, M, Fonctionnalité, dépend de : Règle OS_MetadataSync)  
  Avec contrôle de cycle et aperçu de l'arbre avant / après.
- [ ] **FN-10 · Modifier des propriétés** (P2, L, Fonctionnalité, dépend de : Règle OS_MetadataSync)  
  Devise d'entité, type de compte, caractère IC, textes. Même circuit que le renommage, avec retour arrière.
- [ ] **FN-11 · Comparer deux environnements** (P2, M, Fonctionnalité)  
  Lire la même dimension sur TEST et PRODUCTION et afficher les écarts (membres manquants, descriptions, parents). Génère au choix les lignes pour aligner l'un sur l'autre.
- [ ] **FN-12 · Comparer à un référentiel Excel** (P2, S, Fonctionnalité)  
  Importer le référentiel de la DAF et produire automatiquement les lignes de renommage ou d'ajout nécessaires.
- [ ] **FN-13 · Promouvoir un lot de TEST vers PRODUCTION** (P2, S, Fonctionnalité)  
  Rejouer un journal appliqué en test sur la production, avec un nouveau dry run obligatoire.
- [ ] **FN-14 · Contrôle du périmètre détenu à 100 %** (P2, M, Fonctionnalité, dépend de : Règle OS_MetadataSync)  
  Lister les entités et leurs pourcentages, signaler tout écart avec 100 % et toute méthode autre que l'intégration globale.
- [ ] **FN-15 · Motifs prédéfinis** (P3, S, Confort d'usage)  
  Liste de motifs fréquents (clôture mensuelle, demande DAF, correction) et numéro de ticket.
- [ ] **FN-16 · Désactivation / suppression de membres** (P3, L, Fonctionnalité, dépend de : Administrateur OneStream)  
  À discuter : risque élevé (données attachées). Au minimum, un contrôle « membre utilisé » avant toute suppression.

## Confort d'usage

Rendre la saisie plus rapide et moins sujette aux erreurs.

- [x] **QOL-01 · Filtrer le tableau** (livré v0.6.0) (P1, S, Confort d'usage)  
  Afficher seulement les erreurs, les avertissements ou les lignes à traiter ; recherche dans le tableau.
- [ ] **QOL-02 · Annuler la dernière saisie** (P2, M, Confort d'usage)  
  Ctrl+Z sur le tableau (ajouts, suppressions, remplacements en masse).
- [ ] **QOL-03 · Glisser-déposer un CSV** (P2, S, Confort d'usage)  
  Déposer un fichier sur le tableau ou sur la zone « liste actuelle ».
- [ ] **QOL-04 · Coller dans une cellule** (P2, M, Confort d'usage)  
  Ctrl+V d'un bloc Excel directement dans le tableau, à partir de la cellule sélectionnée.
- [ ] **QOL-05 · Tri des colonnes** (P3, S, Confort d'usage)  
  Cliquer sur un en-tête pour trier.
- [x] **QOL-06 · Avertir avant de quitter** (livré v0.6.0) (P1, S, Confort d'usage)  
  Prévenir si une exécution est en cours ou si un dry run n'a pas été appliqué.
- [ ] **QOL-07 · Indicateur « brouillon enregistré »** (P3, S, Confort d'usage)  
  Le brouillon est déjà sauvegardé automatiquement : l'afficher, avec l'heure.
- [ ] **QOL-08 · Raccourcis clavier** (P3, S, Confort d'usage)  
  Ajouter une ligne, ouvrir le sélecteur, lancer le dry run. Liste des raccourcis dans l'aide.
- [ ] **QOL-09 · Aide contextuelle** (P2, S, Confort d'usage)  
  Un « ? » à côté de chaque champ de connexion, avec l'explication et un exemple.
- [ ] **QOL-10 · Listes très longues** (P2, M, Confort d'usage)  
  Sélecteur rapide au-delà de 300 membres (affichage progressif) et stockage de listes au-delà de la limite du navigateur.

## Tests et qualité

Prouver que chaque version fonctionne avant de la publier.

- [x] **TST-01 · Scénario navigateur dans le dépôt et la CI** (livré v0.6.0) (P1, M, Test)  
  Le scénario complet de démonstration (lecture, sélecteur, dry run, application, retour arrière, changement de dimension) tourne aujourd'hui sur poste. Le versionner et l'exécuter dans GitHub Actions à chaque modification.
- [ ] **TST-02 · Tests du relais PowerShell** (P1, M, Test)  
  Tests Pester : clé de session, refus des cibles locales et http, écriture de journaux, nom de fichier malveillant, encodage.
- [ ] **TST-03 · Recette de la règle en environnement de test** (P1, M, Test, dépend de : Administrateur OneStream)  
  Compiler la règle, dérouler une checklist Ping / Extract / DryRun / Apply / conflit / droits, et consigner les résultats.
- [ ] **TST-04 · Tests de volume** (P2, S, Test)  
  5 000 et 20 000 membres : lecture, sélecteur, contrôle, découpage en paquets, durée.
- [ ] **TST-05 · Tests d'encodage et de format** (P2, S, Test)  
  Accents, fichiers Excel en ANSI ou UTF-8, BOM, séparateur virgule ou point-virgule, guillemets.
- [ ] **TST-06 · Navigateurs** (P2, S, Test)  
  Edge, Chrome, Firefox ; ouverture directe et via le relais.
- [ ] **TST-07 · Accessibilité** (P2, M, Test)  
  Navigation complète au clavier, lecteurs d'écran, contrastes de la charte.
- [ ] **TST-08 · Poste verrouillé** (P1, S, Test, dépend de : Support informatique)  
  Tester sur un poste d'entreprise : stratégie d'exécution PowerShell, proxy, antivirus.
- [ ] **TST-09 · Analyse statique** (P3, S, Test)  
  ESLint pour le JavaScript, PSScriptAnalyzer pour le relais, vérification des liens du site.

## Sécurité

Renforcer ce qui existe déjà : aucune clé dans GitHub, clé en mémoire, application refusée par défaut.

- [x] **SEC-01 · Relais limité aux serveurs autorisés** (livré v0.6.0) (P1, S, Sécurité)  
  Le relais n'accepte que les adresses listées dans serveurs-autorises.txt (par défaut *.onestreamcloud.com), plus aucune autre cible https.
- [ ] **SEC-02 · Politique de contenu (CSP) dans l'outil** (P2, S, Sécurité)  
  Interdire tout appel réseau autre que le relais ou le serveur du profil.
- [ ] **SEC-03 · Bibliothèque de diagrammes intégrée au site** (P2, S, Sécurité)  
  Ne plus charger la bibliothèque de diagrammes depuis un CDN, ou la charger avec contrôle d'intégrité.
- [ ] **SEC-04 · Empreinte du zip publiée** (P2, S, Sécurité)  
  Publier l'empreinte SHA-256 du zip pour vérifier qu'il n'a pas été modifié.
- [ ] **SEC-05 · Droits d'application par groupe OneStream** (P2, S, OneStream / admin, dépend de : Règle OS_MetadataSync)  
  Remplacer la liste de noms de la règle par un groupe de sécurité OneStream.
- [ ] **SEC-06 · Journal des appels du relais** (P3, S, Sécurité)  
  Tracer chaque appel (heure, cible, statut, durée), sans la clé.

## OneStream et administration

Ce que l'administrateur installe et maintient.

- [ ] **OPS-01 · Confirmer la version d'API et l'appel SQL** (P1, S, OneStream / admin, dépend de : Administrateur OneStream)  
  Valider api-version et le point d'accès de lecture SQL sur la version OneStream de l'entreprise.
- [ ] **OPS-02 · Tableau de bord du journal dans OneStream** (P2, M, OneStream / admin, dépend de : Administrateur OneStream)  
  Un tableau de bord qui affiche la table de journal (qui, quand, quoi), filtrable.
- [ ] **OPS-03 · Archivage de la table de journal** (P3, S, OneStream / admin, dépend de : Administrateur OneStream)  
  Purge ou archivage au-delà d'une durée de conservation, et index pour les lectures.
- [ ] **OPS-04 · Paquet d'installation** (P2, M, OneStream / admin, dépend de : Administrateur OneStream)  
  Export OneStream (règle, séquence, table) prêt à importer, plutôt qu'une installation manuelle.

## Automatisations

Faire tourner les tâches répétitives sans y penser. Principe retenu : le lancement se fait de préférence côté OneStream (Task Scheduler), l'outil suit, compare et prévient ; aucune clé n'est jamais déposée dans un service en ligne.

- [x] **AUTO-01 · Guide du Task Scheduler pour les consolidations** (livré v0.7.0) (P1, S, Documentation, demandé)  
  Page « Automatisation » du site : comparaison des solutions, message à transmettre à l'administrateur, création des quatre tâches pas à pas, essai, pannes courantes.
- [x] **AUTO-02 · Consolidations lancées par OneStream : règle et suivi** (livré v0.7.0) (P1, M, Fonctionnalité, demandé, dépend de : Administrateur OneStream)  
  La règle accepte les lancements du planificateur (identifiant généré, période relative M-1, contrôles définis côté serveur). L'outil liste ces exécutions, affiche leur rapport et notifie les nouveaux.
- [ ] **AUTO-03 · Lecture quotidienne du référentiel et alerte de dérive** (P2, M, Fonctionnalité, dépend de : Administrateur OneStream)  
  Tâche planifiée qui relit chaque nuit les dimensions et compare à la veille : membre ajouté, supprimé ou renommé hors de l'outil, avec rapport au matin.
- [ ] **AUTO-04 · Contrôles de clôture planifiés** (P2, L, Fonctionnalité, dépend de : Administrateur OneStream)  
  Périmètre à 100 %, écarts intercompagnie, taux de change chargés : exécutés avant chaque consolidation du jour, avec blocage ou avertissement.
- [ ] **AUTO-05 · Chaîne de clôture en une séquence** (P2, L, OneStream / admin, dépend de : Administrateur OneStream)  
  Entités certifiées, taux, consolidation, contrôles, rapport : une seule séquence planifiée, qui s'arrête proprement au premier écart bloquant.
- [ ] **AUTO-06 · E-mail de synthèse en fin de consolidation** (P2, S, OneStream / admin, dépend de : Administrateur OneStream)  
  Envoi depuis OneStream (notifications de tâche ou règle) : statut, contrôles en écart, lien vers l'outil. Utile quand personne n'a l'outil ouvert.
- [ ] **AUTO-07 · Relais démarré avec la session Windows** (P2, S, Mise à jour)  
  Raccourci ou tâche Windows qui lance le relais à l'ouverture de session, pour qu'un poste dédié soit prêt pour la planification de l'outil sans manipulation.
- [ ] **AUTO-08 · Poste dédié à la surveillance** (P3, M, Confort d'usage)  
  Mode d'affichage plein écran avec statut des consolidations du jour, pour un écran de suivi pendant la clôture.
- [ ] **AUTO-09 · Archivage automatique des journaux** (P3, S, Mise à jour)  
  Copie planifiée du dossier journaux vers un partage réseau (tâche Windows), avec purge des fichiers anciens.
- [ ] **AUTO-10 · Alerte Teams ou webhook** (P3, M, Sécurité, dépend de : Sécurité informatique)  
  Notification de fin de consolidation dans un canal. À étudier avec la sécurité : l'adresse du webhook est un secret à ne jamais publier.

## Documentation et mises à jour

Garder l'utilisateur non technique autonome.

- [x] **DOC-01 · Numéro de version dans l'outil** (livré v0.6.0) (P1, S, Mise à jour)  
  Version et date affichées dans l'outil, journal des changements sur le site.
- [ ] **DOC-02 · Versions publiées** (P2, S, Mise à jour)  
  Une version GitHub par livraison, avec le zip attaché et la liste des nouveautés.
- [ ] **DOC-03 · Démonstration animée** (P2, S, Documentation)  
  Courte animation du circuit complet sur l'accueil.
- [ ] **DOC-04 · Guide imprimable** (P3, S, Documentation)  
  Version PDF du guide utilisateur.
- [ ] **DOC-05 · Glossaire** (P2, S, Documentation)  
  Dry run, membre, parent, UD, séquence, PAT… expliqués simplement.
- [ ] **DOC-06 · Export et import de tous les profils** (P2, S, Mise à jour)  
  Un seul fichier pour transmettre la configuration à un collègue (sans clé).
