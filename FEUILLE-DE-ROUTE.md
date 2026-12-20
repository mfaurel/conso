# Feuille de route

Généré depuis `src/site/roadmap.mjs` (ne pas modifier à la main). Version en ligne : page « Feuille de route » du site. Les éléments livrés sont retirés de cette liste et décrits dans `CHANGELOG.md` ; les références (ID-06, QOL-03…) ne changent jamais.

Priorité : P1 = Prochain lot, P2 = Ensuite, P3 = Si utile. Effort : S = moins d'une journée, M = quelques jours, L = une semaine ou plus.

## Savoir qui est connecté, et où

Avant toute action, l'utilisateur doit voir en un coup d'œil sous quel compte OneStream il travaille, sur quelle application et quel environnement, et que la clé ou le cookie fourni correspond bien à lui.

- [ ] **ID-07 · Expiration des jetons OAuth** (P3, S, Confort d'usage)  
  Pour un jeton OAuth au format JWT, lire sa date d'expiration localement et afficher un compte à rebours. Les PAT OneStream sont opaques : rien à décoder, seule la revérification fait foi.

## Exécuter en sachant exactement ce qui va se passer

Chaque bouton qui appelle OneStream passe par une fenêtre de confirmation qui récapitule la cible, l'action et le résultat prévu. Après l'exécution, un compte rendu d'audit s'affiche.

- [ ] **EX-09 · Barre de progression et arrêt propre** (P2, M, Confort d'usage)  
  Pourcentage par paquet et bouton « Arrêter après le paquet en cours » pour les gros lots. Le journal indique où l'exécution s'est arrêtée.

## Voir la structure : arborescence et contexte

Savoir sur quel membre, quel parent et quelle branche on agit.

- [ ] **NAV-04 · Fiche membre au survol** (P2, S, Confort d'usage)  
  Description, parent, nombre d'enfants, propriétés principales (devise, type de compte, IC) lorsqu'elles sont lues.
- [ ] **NAV-05 · Lecture des propriétés des membres** (P2, M, OneStream / admin, dépend de : Règle OS_MetadataSync)  
  Étendre le mode Extract : devise des entités, type de compte, IC, texte 1 à 8. Permet de contrôler les ajouts contre l'existant.
- [ ] **NAV-06 · Parents multiples** (P3, M, Fonctionnalité, dépend de : Règle OS_MetadataSync)  
  Gérer les membres présents sous plusieurs parents (hiérarchies alternatives) dans l'arbre et les contrôles.

## Nouvelles fonctionnalités métier

Étendre ce que l'outil sait faire, toujours avec liste, contrôle, dry run, application et journal.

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

- [ ] **QOL-02 · Annuler la dernière saisie** (P2, M, Confort d'usage)  
  Ctrl+Z sur le tableau (ajouts, suppressions, remplacements en masse).
- [ ] **QOL-04 · Coller dans une cellule** (P2, M, Confort d'usage)  
  Ctrl+V d'un bloc Excel directement dans le tableau, à partir de la cellule sélectionnée.
- [ ] **QOL-05 · Tri des colonnes** (P3, S, Confort d'usage)  
  Cliquer sur un en-tête pour trier.
- [ ] **QOL-09 · Aide contextuelle** (P2, S, Confort d'usage)  
  Un « ? » à côté de chaque champ de connexion, avec l'explication et un exemple.
- [ ] **QOL-10 · Listes très longues** (P2, M, Confort d'usage)  
  Sélecteur rapide au-delà de 300 membres (affichage progressif) et stockage de listes au-delà de la limite du navigateur.

## Tests et qualité

Prouver que chaque version fonctionne avant de la publier.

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

- [ ] **SEC-02 · Politique de contenu (CSP) dans l'outil** (P2, S, Sécurité)  
  Interdire tout appel réseau autre que le relais ou le serveur du profil.
- [ ] **SEC-03 · Bibliothèque de diagrammes intégrée au site** (P2, S, Sécurité)  
  Ne plus charger la bibliothèque de diagrammes depuis un CDN, ou la charger avec contrôle d'intégrité.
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

- [ ] **DOC-02 · Versions publiées** (P2, S, Mise à jour)  
  Une version GitHub par livraison, avec le zip attaché et la liste des nouveautés.
- [ ] **DOC-03 · Démonstration animée** (P2, S, Documentation)  
  Courte animation du circuit complet sur l'accueil.
- [ ] **DOC-04 · Guide imprimable** (P3, S, Documentation)  
  Version PDF du guide utilisateur.
