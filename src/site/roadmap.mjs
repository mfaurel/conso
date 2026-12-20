// Feuille de route : source unique de la page docs/feuille-de-route.html et de FEUILLE-DE-ROUTE.md.
// prio  : P1 (prochain lot) | P2 (ensuite) | P3 (si utile)
// effort: S (moins d'une journee) | M (quelques jours) | L (une semaine ou plus)
// dep   : ce dont l'element depend en dehors de l'outil (vide = rien)
// ask   : true si l'element repond directement a une demande exprimee
// id    : reference stable (ne jamais renumeroter : elle est citee dans le CHANGELOG). Un element livre est supprime d ici et decrit dans CHANGELOG.md

export const TYPES = {
  feat: "Fonctionnalité",
  qol: "Confort d'usage",
  test: "Test",
  secu: "Sécurité",
  admin: "OneStream / admin",
  doc: "Documentation",
  maint: "Mise à jour",
};

export const AXES = [
  {
    id: "ID",
    title: "Savoir qui est connecté, et où",
    intro: "Avant toute action, l'utilisateur doit voir en un coup d'œil sous quel compte OneStream il travaille, sur quelle application et quel environnement, et que la clé ou le cookie fourni correspond bien à lui.",
    items: [
    ],
  },
  {
    id: "EX",
    title: "Exécuter en sachant exactement ce qui va se passer",
    intro: "Chaque bouton qui appelle OneStream passe par une fenêtre de confirmation qui récapitule la cible, l'action et le résultat prévu. Après l'exécution, un compte rendu d'audit s'affiche.",
    items: [
    ],
  },
  {
    id: "NAV",
    title: "Voir la structure : arborescence et contexte",
    intro: "Savoir sur quel membre, quel parent et quelle branche on agit.",
    items: [
      { id: "NAV-05", t: "Lecture des propriétés des membres", d: "Étendre le mode Extract : devise des entités, type de compte, IC, texte 1 à 8. Permet de contrôler les ajouts contre l'existant.", type: "admin", prio: "P2", effort: "M", dep: "Règle OS_MetadataSync" },
    ],
  },
  {
    id: "FN",
    title: "Nouvelles fonctionnalités métier",
    intro: "Étendre ce que l'outil sait faire, toujours avec liste, contrôle, dry run, application et journal.",
    items: [
      { id: "FN-04", t: "Consolidation planifiée côté serveur", d: "Alternative sans poste allumé : planifier la séquence OS_ConsoAuto dans le Task Scheduler de OneStream ; l'outil ne sert plus qu'à lire les rapports et alerter.", type: "admin", prio: "P2", effort: "S", dep: "Administrateur OneStream" },
      { id: "FN-05", t: "Alerte par e-mail ou Teams en fin de consolidation", d: "Depuis la règle OS_ConsoAuto (envoi par le serveur OneStream), pour être prévenu sans l'outil ouvert.", type: "feat", prio: "P3", effort: "M", dep: "Administrateur OneStream" },
      { id: "FN-06", t: "Activer la création de membres", d: "Valider CreateMember en environnement de test, puis activer l'application réelle pour les entités, comptes et membres.", type: "admin", prio: "P1", effort: "M", dep: "Administrateur OneStream" },
      { id: "FN-08", t: "Descriptions par langue", d: "Renommer les descriptions fr-FR, en-US… en plus de la description par défaut.", type: "feat", prio: "P2", effort: "M", dep: "Règle OS_MetadataSync" },
      { id: "FN-09", t: "Déplacer un membre (changer de parent)", d: "Avec contrôle de cycle et aperçu de l'arbre avant / après.", type: "feat", prio: "P2", effort: "M", dep: "Règle OS_MetadataSync" },
      { id: "FN-10", t: "Modifier des propriétés", d: "Devise d'entité, type de compte, caractère IC, textes. Même circuit que le renommage, avec retour arrière.", type: "feat", prio: "P2", effort: "L", dep: "Règle OS_MetadataSync" },
      { id: "FN-14", t: "Contrôle du périmètre détenu à 100 %", d: "Lister les entités et leurs pourcentages, signaler tout écart avec 100 % et toute méthode autre que l'intégration globale.", type: "feat", prio: "P2", effort: "M", dep: "Règle OS_MetadataSync" },
      { id: "FN-16", t: "Désactivation / suppression de membres", d: "À discuter : risque élevé (données attachées). Au minimum, un contrôle « membre utilisé » avant toute suppression.", type: "feat", prio: "P3", effort: "L", dep: "Administrateur OneStream" },
    ],
  },
  {
    id: "QOL",
    title: "Confort d'usage",
    intro: "Rendre la saisie plus rapide et moins sujette aux erreurs.",
    items: [
    ],
  },
  {
    id: "TST",
    title: "Tests et qualité",
    intro: "Prouver que chaque version fonctionne avant de la publier.",
    items: [
      { id: "TST-03", t: "Recette de la règle en environnement de test", d: "Compiler la règle, dérouler une checklist Ping / Extract / DryRun / Apply / conflit / droits, et consigner les résultats.", type: "test", prio: "P1", effort: "M", dep: "Administrateur OneStream" },
    ],
  },
  {
    id: "SEC",
    title: "Sécurité",
    intro: "Renforcer ce qui existe déjà : aucune clé dans GitHub, clé en mémoire, application refusée par défaut.",
    items: [
      { id: "SEC-05", t: "Droits d'application par groupe OneStream", d: "Remplacer la liste de noms de la règle par un groupe de sécurité OneStream.", type: "admin", prio: "P2", effort: "S", dep: "Règle OS_MetadataSync" },
    ],
  },
  {
    id: "OPS",
    title: "OneStream et administration",
    intro: "Ce que l'administrateur installe et maintient.",
    items: [
      { id: "OPS-01", t: "Confirmer la version d'API et l'appel SQL", d: "Valider api-version et le point d'accès de lecture SQL sur la version OneStream de l'entreprise.", type: "admin", prio: "P1", effort: "S", dep: "Administrateur OneStream" },
      { id: "OPS-02", t: "Tableau de bord du journal dans OneStream", d: "Un tableau de bord qui affiche la table de journal (qui, quand, quoi), filtrable.", type: "admin", prio: "P2", effort: "M", dep: "Administrateur OneStream" },
      { id: "OPS-03", t: "Archivage de la table de journal", d: "Purge ou archivage au-delà d'une durée de conservation, et index pour les lectures.", type: "admin", prio: "P3", effort: "S", dep: "Administrateur OneStream" },
      { id: "OPS-04", t: "Paquet d'installation", d: "Export OneStream (règle, séquence, table) prêt à importer, plutôt qu'une installation manuelle.", type: "admin", prio: "P2", effort: "M", dep: "Administrateur OneStream" },
    ],
  },
  {
    id: "AUTO",
    title: "Automatisations",
    intro: "Faire tourner les tâches répétitives sans y penser. Principe retenu : le lancement se fait de préférence côté OneStream (Task Scheduler), l'outil suit, compare et prévient ; aucune clé n'est jamais déposée dans un service en ligne.",
    items: [
      { id: "AUTO-03", t: "Lecture quotidienne du référentiel et alerte de dérive", d: "Tâche planifiée qui relit chaque nuit les dimensions et compare à la veille : membre ajouté, supprimé ou renommé hors de l'outil, avec rapport au matin.", type: "feat", prio: "P2", effort: "M", dep: "Administrateur OneStream" },
      { id: "AUTO-04", t: "Contrôles de clôture planifiés", d: "Périmètre à 100 %, écarts intercompagnie, taux de change chargés : exécutés avant chaque consolidation du jour, avec blocage ou avertissement.", type: "feat", prio: "P2", effort: "L", dep: "Administrateur OneStream" },
      { id: "AUTO-05", t: "Chaîne de clôture en une séquence", d: "Entités certifiées, taux, consolidation, contrôles, rapport : une seule séquence planifiée, qui s'arrête proprement au premier écart bloquant.", type: "admin", prio: "P2", effort: "L", dep: "Administrateur OneStream" },
      { id: "AUTO-06", t: "E-mail de synthèse en fin de consolidation", d: "Envoi depuis OneStream (notifications de tâche ou règle) : statut, contrôles en écart, lien vers l'outil. Utile quand personne n'a l'outil ouvert.", type: "admin", prio: "P2", effort: "S", dep: "Administrateur OneStream" },
      { id: "AUTO-10", t: "Alerte Teams ou webhook", d: "Notification de fin de consolidation dans un canal. À étudier avec la sécurité : l'adresse du webhook est un secret à ne jamais publier.", type: "secu", prio: "P3", effort: "M", dep: "Sécurité informatique" },
    ],
  },
  {
    id: "DOC",
    title: "Documentation et mises à jour",
    intro: "Garder l'utilisateur non technique autonome.",
    items: [
    ],
  },
];

// Prerequis des elements restants, du plus simple au plus complexe (ordre = rang). Mettre a jour a chaque lot.
export const NIVEAUX = {
  1: "Vérification ou paramétrage, quelques heures avec l'administrateur",
  2: "Petite modification côté OneStream, quelques jours",
  3: "Développement dans la règle OneStream, avec recette en test",
  4: "Fonction à concevoir avec le métier ou la sécurité informatique",
  5: "Chantier de bout en bout, plusieurs acteurs",
};
export const PREREQ = [
  { id: "OPS-01", n: 1, pre: "Un environnement de test OneStream, une clé d'accès (PAT) et l'administrateur disponible une demi-heure. Essayer les versions d'API 7.2.0 puis 5.2.0 et confirmer la requête SQL de lecture. À faire en tout premier : tout le reste en dépend." },
  { id: "TST-03", n: 1, pre: "OPS-01 terminé. Droits d'administration de l'application pour créer la table `XFC_MetadataSyncLog`, la règle `OS_MetadataSync` et la séquence ; compilation de la règle (ajustements de signature BRApi possibles), puis la checklist Ping / Extract / DryRun / Apply / conflit / droits du README administrateur." },
  { id: "FN-04", n: 1, pre: "TST-03 terminé pour `OS_ConsoAuto` (règle, séquence en trois étapes, `CONSO_USERS` renseigné avec le compte qui exécute la tâche). Ensuite l'administrateur crée les tâches dans le Task Scheduler en suivant la page Automatisation (essai « une seule fois » d'abord)." },
  { id: "AUTO-06", n: 2, pre: "Messagerie configurée sur le serveur OneStream (SMTP / notifications de tâche), liste de diffusion, FN-04 en place. Choisir entre notifications natives de tâche (aucun code) et envoi depuis la règle (petit code, un destinataire à gérer)." },
  { id: "SEC-05", n: 2, pre: "Un groupe de sécurité OneStream dédié (par exemple « Outil métadonnées – appliquer »), créé et alimenté par l'administrateur ; modification de la règle pour tester l'appartenance au groupe à la place de `APPLY_USERS` (appel BRApi à confirmer sur votre version) ; recette en test." },
  { id: "OPS-03", n: 2, pre: "Durée de conservation décidée (audit, conformité), droits de maintenance sur la base Application, et un administrateur qui planifie la purge ou l'archivage ; index sur la table de journal." },
  { id: "FN-06", n: 3, pre: "TST-03 terminé. Valider `CreateMember` en test (constructeurs Member / Relationship selon la version), compléter l'application des propriétés (devise, type de compte, IC, pourcentages) puis décision de gouvernance pour passer `ENABLE_CREATE` à True ; sauvegarde des métadonnées avant le premier essai en production." },
  { id: "NAV-05", n: 3, pre: "TST-03 terminé. Étendre `Extract` pour lire les propriétés (devise, type de compte, IC, textes 1 à 8) avec les API de la version, et prévoir où les écrire dans la table de journal (colonnes ou JSON : modification du script SQL par l'administrateur)." },
  { id: "OPS-02", n: 3, pre: "TST-03 terminé. Un administrateur OneStream sachant créer un tableau de bord (adaptateur de données SQL sur la table de journal, filtres par utilisateur, date, processus) et le droit de le publier aux bons groupes." },
  { id: "OPS-04", n: 3, pre: "Règle et séquences stabilisées (TST-03 terminé, au moins FN-06 ou NAV-05 décidés). Export de l'application depuis un environnement de développement (extraction XML des règles, séquences, tables), versionné, puis essai d'import dans un environnement vierge ; droits d'administration de l'application." },
  { id: "FN-08", n: 3, pre: "NAV-05 (le même chantier de lecture étendue). Liste des cultures activées dans OneStream, API des descriptions par langue de votre version, colonne de langue dans la table de journal ; recette en test avec des membres traduits." },
  { id: "FN-14", n: 3, pre: "NAV-05 pour lire les relations d'entité (pourcentages de détention et de consolidation, méthode). Règle métier à valider avec la DAF : seuil, méthodes admises, entités exclues. Données de test représentatives du périmètre." },
  { id: "FN-09", n: 3, pre: "TST-03 terminé. Écriture d'une relation (déplacement) dans la règle, contrôle de cycle, test en développement sur une copie (effet sur les données et règles de calcul liées au parent), droit de modifier les hiérarchies, décision sur les hiérarchies alternatives (NAV-06 est livré)." },
  { id: "FN-10", n: 4, pre: "NAV-05 et FN-06 (écriture de propriétés). Les propriétés varient selon le scénario et la période : décider lesquelles et pour quels scénarios, avec la DAF. Retour arrière à concevoir (valeurs variables), recette approfondie en test." },
  { id: "AUTO-03", n: 4, pre: "TST-03 et FN-04 terminés. Un lieu de stockage des relevés nocturnes (table dédiée côté OneStream ou fichiers serveur), une séquence planifiée de lecture, la règle de comparaison (côté OneStream ou à la réouverture de l'outil) et un destinataire du rapport. NAV-05 améliore la détection." },
  { id: "AUTO-10", n: 4, pre: "Accord de la sécurité informatique : le serveur OneStream peut-il appeler une adresse externe (Teams, webhook) ? Ouverture du flux sortant, canal dédié, stockage de l'adresse du webhook comme un secret dans OneStream (jamais dans GitHub ni dans la règle en clair), propriétaire désigné." },
  { id: "FN-05", n: 4, pre: "Recoupe AUTO-06 (e-mail) et AUTO-10 (Teams) : à fusionner avec eux. Mêmes prérequis (messagerie ou webhook validés par la sécurité) ; envoi depuis la règle `OS_ConsoAuto`." },
  { id: "FN-16", n: 4, pre: "Décision de gouvernance d'abord (désactiver plutôt que supprimer ?), validation par la DAF et l'audit. Contrôle « membre utilisé » à concevoir (données, relations, règles, journaux), droits d'administration forts, sauvegarde et essai sur une copie. Risque élevé : à aborder en dernier parmi les fonctions de modification." },
  { id: "AUTO-04", n: 5, pre: "Liste des contrôles de clôture arrêtée avec la DAF (périmètre à 100 %, écarts intercompagnie, taux chargés), seuils et caractère bloquant ou non. FN-14 pour le périmètre, accès en lecture aux données intercompagnie et aux taux, séquences planifiées (FN-04), notification (AUTO-06)." },
  { id: "AUTO-05", n: 5, pre: "Tout le reste en place : FN-04, AUTO-04, AUTO-06, appel de l'étape de certification et de chargement des taux dans la séquence, règle d'arrêt au premier écart bloquant. Gouvernance de la clôture (qui valide, qui reprend après un arrêt), droits de plusieurs profils, répétition sur une clôture blanche complète." },
];
