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
      { id: "ID-07", t: "Expiration des jetons OAuth", d: "Pour un jeton OAuth au format JWT, lire sa date d'expiration localement et afficher un compte à rebours. Les PAT OneStream sont opaques : rien à décoder, seule la revérification fait foi.", type: "qol", prio: "P3", effort: "S" },
    ],
  },
  {
    id: "EX",
    title: "Exécuter en sachant exactement ce qui va se passer",
    intro: "Chaque bouton qui appelle OneStream passe par une fenêtre de confirmation qui récapitule la cible, l'action et le résultat prévu. Après l'exécution, un compte rendu d'audit s'affiche.",
    items: [
      { id: "EX-09", t: "Barre de progression et arrêt propre", d: "Pourcentage par paquet et bouton « Arrêter après le paquet en cours » pour les gros lots. Le journal indique où l'exécution s'est arrêtée.", type: "qol", prio: "P2", effort: "M" },
    ],
  },
  {
    id: "NAV",
    title: "Voir la structure : arborescence et contexte",
    intro: "Savoir sur quel membre, quel parent et quelle branche on agit.",
    items: [
      { id: "NAV-04", t: "Fiche membre au survol", d: "Description, parent, nombre d'enfants, propriétés principales (devise, type de compte, IC) lorsqu'elles sont lues.", type: "qol", prio: "P2", effort: "S" },
      { id: "NAV-05", t: "Lecture des propriétés des membres", d: "Étendre le mode Extract : devise des entités, type de compte, IC, texte 1 à 8. Permet de contrôler les ajouts contre l'existant.", type: "admin", prio: "P2", effort: "M", dep: "Règle OS_MetadataSync" },
      { id: "NAV-06", t: "Parents multiples", d: "Gérer les membres présents sous plusieurs parents (hiérarchies alternatives) dans l'arbre et les contrôles.", type: "feat", prio: "P3", effort: "M", dep: "Règle OS_MetadataSync" },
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
      { id: "FN-07", t: "Lot multi-dimensions", d: "Un seul fichier avec une colonne « dimension » : l'outil le découpe en lots, un par dimension, avec un dry run et une confirmation communs.", type: "feat", prio: "P2", effort: "M" },
      { id: "FN-08", t: "Descriptions par langue", d: "Renommer les descriptions fr-FR, en-US… en plus de la description par défaut.", type: "feat", prio: "P2", effort: "M", dep: "Règle OS_MetadataSync" },
      { id: "FN-09", t: "Déplacer un membre (changer de parent)", d: "Avec contrôle de cycle et aperçu de l'arbre avant / après.", type: "feat", prio: "P2", effort: "M", dep: "Règle OS_MetadataSync" },
      { id: "FN-10", t: "Modifier des propriétés", d: "Devise d'entité, type de compte, caractère IC, textes. Même circuit que le renommage, avec retour arrière.", type: "feat", prio: "P2", effort: "L", dep: "Règle OS_MetadataSync" },
      { id: "FN-11", t: "Comparer deux environnements", d: "Lire la même dimension sur TEST et PRODUCTION et afficher les écarts (membres manquants, descriptions, parents). Génère au choix les lignes pour aligner l'un sur l'autre.", type: "feat", prio: "P2", effort: "M" },
      { id: "FN-12", t: "Comparer à un référentiel Excel", d: "Importer le référentiel de la DAF et produire automatiquement les lignes de renommage ou d'ajout nécessaires.", type: "feat", prio: "P2", effort: "S" },
      { id: "FN-13", t: "Promouvoir un lot de TEST vers PRODUCTION", d: "Rejouer un journal appliqué en test sur la production, avec un nouveau dry run obligatoire.", type: "feat", prio: "P2", effort: "S" },
      { id: "FN-14", t: "Contrôle du périmètre détenu à 100 %", d: "Lister les entités et leurs pourcentages, signaler tout écart avec 100 % et toute méthode autre que l'intégration globale.", type: "feat", prio: "P2", effort: "M", dep: "Règle OS_MetadataSync" },
      { id: "FN-15", t: "Motifs prédéfinis", d: "Liste de motifs fréquents (clôture mensuelle, demande DAF, correction) et numéro de ticket.", type: "qol", prio: "P3", effort: "S" },
      { id: "FN-16", t: "Désactivation / suppression de membres", d: "À discuter : risque élevé (données attachées). Au minimum, un contrôle « membre utilisé » avant toute suppression.", type: "feat", prio: "P3", effort: "L", dep: "Administrateur OneStream" },
    ],
  },
  {
    id: "QOL",
    title: "Confort d'usage",
    intro: "Rendre la saisie plus rapide et moins sujette aux erreurs.",
    items: [
      { id: "QOL-02", t: "Annuler la dernière saisie", d: "Ctrl+Z sur le tableau (ajouts, suppressions, remplacements en masse).", type: "qol", prio: "P2", effort: "M" },
      { id: "QOL-04", t: "Coller dans une cellule", d: "Ctrl+V d'un bloc Excel directement dans le tableau, à partir de la cellule sélectionnée.", type: "qol", prio: "P2", effort: "M" },
      { id: "QOL-05", t: "Tri des colonnes", d: "Cliquer sur un en-tête pour trier.", type: "qol", prio: "P3", effort: "S" },
      { id: "QOL-09", t: "Aide contextuelle", d: "Un « ? » à côté de chaque champ de connexion, avec l'explication et un exemple.", type: "qol", prio: "P2", effort: "S" },
      { id: "QOL-10", t: "Listes très longues", d: "Sélecteur rapide au-delà de 300 membres (affichage progressif) et stockage de listes au-delà de la limite du navigateur.", type: "qol", prio: "P2", effort: "M" },
    ],
  },
  {
    id: "TST",
    title: "Tests et qualité",
    intro: "Prouver que chaque version fonctionne avant de la publier.",
    items: [
      { id: "TST-02", t: "Tests du relais PowerShell", d: "Tests Pester : clé de session, refus des cibles locales et http, écriture de journaux, nom de fichier malveillant, encodage.", type: "test", prio: "P1", effort: "M" },
      { id: "TST-03", t: "Recette de la règle en environnement de test", d: "Compiler la règle, dérouler une checklist Ping / Extract / DryRun / Apply / conflit / droits, et consigner les résultats.", type: "test", prio: "P1", effort: "M", dep: "Administrateur OneStream" },
      { id: "TST-04", t: "Tests de volume", d: "5 000 et 20 000 membres : lecture, sélecteur, contrôle, découpage en paquets, durée.", type: "test", prio: "P2", effort: "S" },
      { id: "TST-05", t: "Tests d'encodage et de format", d: "Accents, fichiers Excel en ANSI ou UTF-8, BOM, séparateur virgule ou point-virgule, guillemets.", type: "test", prio: "P2", effort: "S" },
      { id: "TST-06", t: "Navigateurs", d: "Edge, Chrome, Firefox ; ouverture directe et via le relais.", type: "test", prio: "P2", effort: "S" },
      { id: "TST-07", t: "Accessibilité", d: "Navigation complète au clavier, lecteurs d'écran, contrastes de la charte.", type: "test", prio: "P2", effort: "M" },
      { id: "TST-08", t: "Poste verrouillé", d: "Tester sur un poste d'entreprise : stratégie d'exécution PowerShell, proxy, antivirus.", type: "test", prio: "P1", effort: "S", dep: "Support informatique" },
      { id: "TST-09", t: "Analyse statique", d: "ESLint pour le JavaScript, PSScriptAnalyzer pour le relais, vérification des liens du site.", type: "test", prio: "P3", effort: "S" },
    ],
  },
  {
    id: "SEC",
    title: "Sécurité",
    intro: "Renforcer ce qui existe déjà : aucune clé dans GitHub, clé en mémoire, application refusée par défaut.",
    items: [
      { id: "SEC-02", t: "Politique de contenu (CSP) dans l'outil", d: "Interdire tout appel réseau autre que le relais ou le serveur du profil.", type: "secu", prio: "P2", effort: "S" },
      { id: "SEC-03", t: "Bibliothèque de diagrammes intégrée au site", d: "Ne plus charger la bibliothèque de diagrammes depuis un CDN, ou la charger avec contrôle d'intégrité.", type: "secu", prio: "P2", effort: "S" },
      { id: "SEC-05", t: "Droits d'application par groupe OneStream", d: "Remplacer la liste de noms de la règle par un groupe de sécurité OneStream.", type: "admin", prio: "P2", effort: "S", dep: "Règle OS_MetadataSync" },
      { id: "SEC-06", t: "Journal des appels du relais", d: "Tracer chaque appel (heure, cible, statut, durée), sans la clé.", type: "secu", prio: "P3", effort: "S" },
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
      { id: "AUTO-07", t: "Relais démarré avec la session Windows", d: "Raccourci ou tâche Windows qui lance le relais à l'ouverture de session, pour qu'un poste dédié soit prêt pour la planification de l'outil sans manipulation.", type: "maint", prio: "P2", effort: "S" },
      { id: "AUTO-08", t: "Poste dédié à la surveillance", d: "Mode d'affichage plein écran avec statut des consolidations du jour, pour un écran de suivi pendant la clôture.", type: "qol", prio: "P3", effort: "M" },
      { id: "AUTO-09", t: "Archivage automatique des journaux", d: "Copie planifiée du dossier journaux vers un partage réseau (tâche Windows), avec purge des fichiers anciens.", type: "maint", prio: "P3", effort: "S" },
      { id: "AUTO-10", t: "Alerte Teams ou webhook", d: "Notification de fin de consolidation dans un canal. À étudier avec la sécurité : l'adresse du webhook est un secret à ne jamais publier.", type: "secu", prio: "P3", effort: "M", dep: "Sécurité informatique" },
    ],
  },
  {
    id: "DOC",
    title: "Documentation et mises à jour",
    intro: "Garder l'utilisateur non technique autonome.",
    items: [
      { id: "DOC-02", t: "Versions publiées", d: "Une version GitHub par livraison, avec le zip attaché et la liste des nouveautés.", type: "maint", prio: "P2", effort: "S" },
      { id: "DOC-03", t: "Démonstration animée", d: "Courte animation du circuit complet sur l'accueil.", type: "doc", prio: "P2", effort: "S" },
      { id: "DOC-04", t: "Guide imprimable", d: "Version PDF du guide utilisateur.", type: "doc", prio: "P3", effort: "S" },
    ],
  },
];
