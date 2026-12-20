# Feuille de route

Généré depuis `src/site/roadmap.mjs` (ne pas modifier à la main). Version en ligne : page « Feuille de route » du site. Les éléments livrés sont retirés de cette liste et décrits dans `CHANGELOG.md` ; les références (ID-06, QOL-03…) ne changent jamais.

Priorité : P1 = Prochain lot, P2 = Ensuite, P3 = Si utile. Effort : S = moins d'une journée, M = quelques jours, L = une semaine ou plus.

## Voir la structure : arborescence et contexte

Savoir sur quel membre, quel parent et quelle branche on agit.

- [ ] **NAV-05 · Lecture des propriétés des membres** (P2, M, OneStream / admin, dépend de : Règle OS_MetadataSync)  
  Étendre le mode Extract : devise des entités, type de compte, IC, texte 1 à 8. Permet de contrôler les ajouts contre l'existant.

## Nouvelles fonctionnalités métier

Étendre ce que l'outil sait faire, toujours avec liste, contrôle, dry run, application et journal.

- [ ] **FN-04 · Consolidation planifiée côté serveur** (P2, S, OneStream / admin, dépend de : Administrateur OneStream)  
  Alternative sans poste allumé : planifier la séquence OS_ConsoAuto dans le Task Scheduler de OneStream ; l'outil ne sert plus qu'à lire les rapports et alerter.
- [ ] **FN-05 · Alerte par e-mail ou Teams en fin de consolidation** (P3, M, Fonctionnalité, dépend de : Administrateur OneStream)  
  Depuis la règle OS_ConsoAuto (envoi par le serveur OneStream), pour être prévenu sans l'outil ouvert.
- [ ] **FN-06 · Activer la création de membres** (P1, M, OneStream / admin, dépend de : Administrateur OneStream)  
  Valider CreateMember en environnement de test, puis activer l'application réelle pour les entités, comptes et membres.
- [ ] **FN-08 · Descriptions par langue** (P2, M, Fonctionnalité, dépend de : Règle OS_MetadataSync)  
  Renommer les descriptions fr-FR, en-US… en plus de la description par défaut.
- [ ] **FN-09 · Déplacer un membre (changer de parent)** (P2, M, Fonctionnalité, dépend de : Règle OS_MetadataSync)  
  Avec contrôle de cycle et aperçu de l'arbre avant / après.
- [ ] **FN-10 · Modifier des propriétés** (P2, L, Fonctionnalité, dépend de : Règle OS_MetadataSync)  
  Devise d'entité, type de compte, caractère IC, textes. Même circuit que le renommage, avec retour arrière.
- [ ] **FN-14 · Contrôle du périmètre détenu à 100 %** (P2, M, Fonctionnalité, dépend de : Règle OS_MetadataSync)  
  Lister les entités et leurs pourcentages, signaler tout écart avec 100 % et toute méthode autre que l'intégration globale.
- [ ] **FN-16 · Désactivation / suppression de membres** (P3, L, Fonctionnalité, dépend de : Administrateur OneStream)  
  À discuter : risque élevé (données attachées). Au minimum, un contrôle « membre utilisé » avant toute suppression.

## Tests et qualité

Prouver que chaque version fonctionne avant de la publier.

- [ ] **TST-03 · Recette de la règle en environnement de test** (P1, M, Test, dépend de : Administrateur OneStream)  
  Compiler la règle, dérouler une checklist Ping / Extract / DryRun / Apply / conflit / droits, et consigner les résultats.

## Sécurité

Renforcer ce qui existe déjà : aucune clé dans GitHub, clé en mémoire, application refusée par défaut.

- [ ] **SEC-05 · Droits d'application par groupe OneStream** (P2, S, OneStream / admin, dépend de : Règle OS_MetadataSync)  
  Remplacer la liste de noms de la règle par un groupe de sécurité OneStream.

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
- [ ] **AUTO-10 · Alerte Teams ou webhook** (P3, M, Sécurité, dépend de : Sécurité informatique)  
  Notification de fin de consolidation dans un canal. À étudier avec la sécurité : l'adresse du webhook est un secret à ne jamais publier.

## Prérequis des éléments restants, du plus simple au plus complexe

Niveaux : 1 = Vérification ou paramétrage, quelques heures avec l'administrateur ; 2 = Petite modification côté OneStream, quelques jours ; 3 = Développement dans la règle OneStream, avec recette en test ; 4 = Fonction à concevoir avec le métier ou la sécurité informatique ; 5 = Chantier de bout en bout, plusieurs acteurs.

1. **OPS-01 · Confirmer la version d'API et l'appel SQL** (niveau 1) : Un environnement de test OneStream, une clé d'accès (PAT) et l'administrateur disponible une demi-heure. Essayer les versions d'API 7.2.0 puis 5.2.0 et confirmer la requête SQL de lecture. À faire en tout premier : tout le reste en dépend.
2. **TST-03 · Recette de la règle en environnement de test** (niveau 1) : OPS-01 terminé. Droits d'administration de l'application pour créer la table `XFC_MetadataSyncLog`, la règle `OS_MetadataSync` et la séquence ; compilation de la règle (ajustements de signature BRApi possibles), puis la checklist Ping / Extract / DryRun / Apply / conflit / droits du README administrateur.
3. **FN-04 · Consolidation planifiée côté serveur** (niveau 1) : TST-03 terminé pour `OS_ConsoAuto` (règle, séquence en trois étapes, `CONSO_USERS` renseigné avec le compte qui exécute la tâche). Ensuite l'administrateur crée les tâches dans le Task Scheduler en suivant la page Automatisation (essai « une seule fois » d'abord).
4. **AUTO-06 · E-mail de synthèse en fin de consolidation** (niveau 2) : Messagerie configurée sur le serveur OneStream (SMTP / notifications de tâche), liste de diffusion, FN-04 en place. Choisir entre notifications natives de tâche (aucun code) et envoi depuis la règle (petit code, un destinataire à gérer).
5. **SEC-05 · Droits d'application par groupe OneStream** (niveau 2) : Un groupe de sécurité OneStream dédié (par exemple « Outil métadonnées – appliquer »), créé et alimenté par l'administrateur ; modification de la règle pour tester l'appartenance au groupe à la place de `APPLY_USERS` (appel BRApi à confirmer sur votre version) ; recette en test.
6. **OPS-03 · Archivage de la table de journal** (niveau 2) : Durée de conservation décidée (audit, conformité), droits de maintenance sur la base Application, et un administrateur qui planifie la purge ou l'archivage ; index sur la table de journal.
7. **FN-06 · Activer la création de membres** (niveau 3) : TST-03 terminé. Valider `CreateMember` en test (constructeurs Member / Relationship selon la version), compléter l'application des propriétés (devise, type de compte, IC, pourcentages) puis décision de gouvernance pour passer `ENABLE_CREATE` à True ; sauvegarde des métadonnées avant le premier essai en production.
8. **NAV-05 · Lecture des propriétés des membres** (niveau 3) : TST-03 terminé. Étendre `Extract` pour lire les propriétés (devise, type de compte, IC, textes 1 à 8) avec les API de la version, et prévoir où les écrire dans la table de journal (colonnes ou JSON : modification du script SQL par l'administrateur).
9. **OPS-02 · Tableau de bord du journal dans OneStream** (niveau 3) : TST-03 terminé. Un administrateur OneStream sachant créer un tableau de bord (adaptateur de données SQL sur la table de journal, filtres par utilisateur, date, processus) et le droit de le publier aux bons groupes.
10. **OPS-04 · Paquet d'installation** (niveau 3) : Règle et séquences stabilisées (TST-03 terminé, au moins FN-06 ou NAV-05 décidés). Export de l'application depuis un environnement de développement (extraction XML des règles, séquences, tables), versionné, puis essai d'import dans un environnement vierge ; droits d'administration de l'application.
11. **FN-08 · Descriptions par langue** (niveau 3) : NAV-05 (le même chantier de lecture étendue). Liste des cultures activées dans OneStream, API des descriptions par langue de votre version, colonne de langue dans la table de journal ; recette en test avec des membres traduits.
12. **FN-14 · Contrôle du périmètre détenu à 100 %** (niveau 3) : NAV-05 pour lire les relations d'entité (pourcentages de détention et de consolidation, méthode). Règle métier à valider avec la DAF : seuil, méthodes admises, entités exclues. Données de test représentatives du périmètre.
13. **FN-09 · Déplacer un membre (changer de parent)** (niveau 3) : TST-03 terminé. Écriture d'une relation (déplacement) dans la règle, contrôle de cycle, test en développement sur une copie (effet sur les données et règles de calcul liées au parent), droit de modifier les hiérarchies, décision sur les hiérarchies alternatives (NAV-06 est livré).
14. **FN-10 · Modifier des propriétés** (niveau 4) : NAV-05 et FN-06 (écriture de propriétés). Les propriétés varient selon le scénario et la période : décider lesquelles et pour quels scénarios, avec la DAF. Retour arrière à concevoir (valeurs variables), recette approfondie en test.
15. **AUTO-03 · Lecture quotidienne du référentiel et alerte de dérive** (niveau 4) : TST-03 et FN-04 terminés. Un lieu de stockage des relevés nocturnes (table dédiée côté OneStream ou fichiers serveur), une séquence planifiée de lecture, la règle de comparaison (côté OneStream ou à la réouverture de l'outil) et un destinataire du rapport. NAV-05 améliore la détection.
16. **AUTO-10 · Alerte Teams ou webhook** (niveau 4) : Accord de la sécurité informatique : le serveur OneStream peut-il appeler une adresse externe (Teams, webhook) ? Ouverture du flux sortant, canal dédié, stockage de l'adresse du webhook comme un secret dans OneStream (jamais dans GitHub ni dans la règle en clair), propriétaire désigné.
17. **FN-05 · Alerte par e-mail ou Teams en fin de consolidation** (niveau 4) : Recoupe AUTO-06 (e-mail) et AUTO-10 (Teams) : à fusionner avec eux. Mêmes prérequis (messagerie ou webhook validés par la sécurité) ; envoi depuis la règle `OS_ConsoAuto`.
18. **FN-16 · Désactivation / suppression de membres** (niveau 4) : Décision de gouvernance d'abord (désactiver plutôt que supprimer ?), validation par la DAF et l'audit. Contrôle « membre utilisé » à concevoir (données, relations, règles, journaux), droits d'administration forts, sauvegarde et essai sur une copie. Risque élevé : à aborder en dernier parmi les fonctions de modification.
19. **AUTO-04 · Contrôles de clôture planifiés** (niveau 5) : Liste des contrôles de clôture arrêtée avec la DAF (périmètre à 100 %, écarts intercompagnie, taux chargés), seuils et caractère bloquant ou non. FN-14 pour le périmètre, accès en lecture aux données intercompagnie et aux taux, séquences planifiées (FN-04), notification (AUTO-06).
20. **AUTO-05 · Chaîne de clôture en une séquence** (niveau 5) : Tout le reste en place : FN-04, AUTO-04, AUTO-06, appel de l'étape de certification et de chargement des taux dans la séquence, règle d'arrêt au premier écart bloquant. Gouvernance de la clôture (qui valide, qui reprend après un arrêt), droits de plusieurs profils, répétition sur une clôture blanche complète.
