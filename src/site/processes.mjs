// Une fiche par processus : genere docs/processus/<id>.html (node build/build.mjs).
// status : "dispo" | "partiel" | "faisable" | "idee"
export const STATUS = {
  dispo: ["ok", "Disponible dans l'outil"],
  partiel: ["warn", "Dry run disponible, application à activer"],
  faisable: ["info", "Faisable : à construire"],
  idee: ["info", "Piste"],
};

export const PROCESSES = [
  {
    id: "renommage-descriptions",
    title: "Renommage des descriptions (UD7 ou autre dimension)",
    status: "dispo",
    demo: "rename",
    summary: "Mettre à jour en masse les libellés de membres existants, avec un contrôle complet et un retour arrière documenté.",
    who: "Consolidateur, administrateur fonctionnel",
    when: "À la demande : harmonisation des libellés, nouvelle nomenclature, traduction",
    inputs: ["Liste des membres et de leurs nouvelles descriptions (Excel / CSV : member ; new_description ; comment)"],
    steps: [
      "Lire la liste actuelle des membres de la dimension depuis OneStream",
      "Choisir la dimension (UD7 principale, UD1, Flow, Entity, Account… selon le profil)",
      "Sélectionner les membres dans la liste (recherche, sélection multiple) : aucun code à taper ; ou coller / importer le modèle",
      "Contrôle automatique : membre inconnu, doublon, espaces parasites, caractères invisibles, longueur, description déjà utilisée",
      "Dry run : OneStream relit chaque valeur actuelle et confirme ce qu'il ferait",
      "Application après confirmation, puis relecture de chaque description écrite",
      "Journal CSV / JSONL : valeur avant, valeur après, résultat, auteur, motif",
    ],
    controls: ["Membre existant dans la dimension ciblée", "Pas de doublon", "Valeur actuelle inchangée depuis la lecture (sinon « conflit »)", "Relecture après écriture"],
    api: ["DataManagement/ExecuteSequence (Extract, DryRun, Apply)", "DataProvider/GetAdoDataSetForSqlCommand (lecture du journal)"],
    objects: ["Règle OS_MetadataSync", "Séquence OS_MetadataSync", "Table XFC_MetadataSyncLog"],
    limits: ["Description par défaut uniquement (pas encore les descriptions par langue)", "Retour arrière : préparé en un clic depuis le journal, puis rejoué avec dry run et application"],
    diagram: `sequenceDiagram
  autonumber
  actor U as Utilisateur
  participant O as Outil (page locale)
  participant R as Relais local
  participant OS as OneStream (API + règle)
  U->>O: Lire la liste actuelle
  O->>R: ExecuteSequence Mode=Extract
  R->>OS: appel API (clé de l'utilisateur)
  OS-->>O: membres + descriptions (table de journal)
  U->>O: saisit / colle les renommages
  O-->>U: contrôles + avant / après
  U->>O: Dry run (motif)
  O->>OS: ExecuteSequence Mode=DryRun
  OS-->>O: would_update / unchanged / conflict / not_found
  U->>O: Appliquer (confirmation)
  O->>OS: ExecuteSequence Mode=Apply (mêmes lignes)
  OS->>OS: sauvegarde + relecture
  OS-->>O: updated / conflict / error par ligne
  O->>R: écrit journaux/AAAA-MM/<run>.csv`,
  },
  {
    id: "ajout-entites",
    title: "Ajout d'entités (filiales détenues à 100 %)",
    status: "partiel",
    demo: "add_entity",
    summary: "Créer de nouvelles entités sous la bonne holding, avec leur devise et leurs paramètres de consolidation, en signalant tout ce qui sort du périmètre détenu à 100 %.",
    who: "Consolidateur, administrateur",
    when: "Création ou acquisition de filiale",
    inputs: ["name ; description ; parent ; currency ; ownership_pct ; consolidation_pct ; method ; is_ic ; comment"],
    steps: [
      "Lire la liste actuelle des entités",
      "Saisir les nouvelles entités (un parent peut être créé plus haut dans la liste)",
      "Contrôles : code libre et valide, parent connu, devise ISO, % entre 0 et 100, avertissement si différent de 100, méthode connue",
      "Dry run : OneStream vérifie que le code est libre et que le parent existe",
      "Application (après activation par l'administrateur), puis relecture",
    ],
    controls: ["Code inexistant", "Parent existant ou créé avant", "% détention = % consolidation = 100, sinon avertissement", "Méthode = FullConsolidation par défaut"],
    api: ["DataManagement/ExecuteSequence", "DataProvider/GetAdoDataSetForSqlCommand"],
    objects: ["Règle OS_MetadataSync (CreateMember à valider)", "Propriétés de relation : % consolidation, % détention, méthode"],
    limits: ["Application réelle désactivée tant que CreateMember n'est pas validée en test", "Profils Workflow et sécurité de la nouvelle entité : à ajouter (étape suivante)"],
    diagram: `sequenceDiagram
  autonumber
  actor U as Consolidateur
  participant O as Outil
  participant OS as OneStream
  U->>O: nouvelles entités (parent, devise, 100 %, méthode)
  O-->>U: contrôles (code libre, parent connu, % = 100 ?)
  U->>O: Dry run
  O->>OS: DryRun : code libre ? parent existe ?
  OS-->>O: would_create / exists
  U->>O: Appliquer
  O->>OS: Apply : membre + relation + propriétés
  OS-->>O: created
  Note over U,OS: étape suivante : profil Workflow + sécurité`,
  },
  {
    id: "ajout-comptes",
    title: "Ajout de comptes",
    status: "partiel",
    demo: "add_account",
    summary: "Créer de nouveaux comptes de consolidation sous le bon parent, avec leur type et leur caractère intercompagnie.",
    who: "Consolidateur, administrateur",
    when: "Nouveau plan de comptes, nouvelle analyse, nouveau flux IC",
    inputs: ["name ; description ; parent ; account_type ; is_ic ; comment"],
    steps: ["Lire la liste actuelle des comptes", "Saisir les comptes", "Contrôles : code, parent, type de compte, IC", "Dry run", "Application (après activation)"],
    controls: ["Code inexistant", "Parent existant", "Type parmi Asset, Liability, Revenue, Expense, Flow…", "IC renseigné"],
    api: ["DataManagement/ExecuteSequence", "DataProvider/GetAdoDataSetForSqlCommand"],
    objects: ["Règle OS_MetadataSync (CreateMember à valider)"],
    limits: ["Le mapping des comptes source (règles de transformation) fait l'objet d'une fiche à part"],
    diagram: `sequenceDiagram
  autonumber
  actor U as Consolidateur
  participant O as Outil
  participant OS as OneStream
  U->>O: nouveaux comptes (parent, type, IC)
  O-->>U: contrôles
  U->>O: Dry run
  O->>OS: DryRun
  OS-->>O: would_create / exists
  U->>O: Appliquer
  O->>OS: Apply
  OS-->>O: created + journal`,
  },
  {
    id: "ajout-membres",
    title: "Ajout de membres (Flow, UD1 à UD8)",
    status: "partiel",
    demo: "add_member",
    summary: "Créer de nouveaux membres dans les autres dimensions (flux, activités, axes analytiques), sous un parent choisi dans la liste.",
    who: "Consolidateur, administrateur fonctionnel",
    when: "Nouvelle activité, nouveau flux de variation, nouvel axe d'analyse",
    inputs: ["name ; description ; parent ; comment"],
    steps: ["Choisir la dimension", "Lire la liste actuelle", "Saisir les codes ; choisir le parent dans la liste (ou un membre créé plus haut)", "Dry run", "Application (après activation)"],
    controls: ["Code inexistant et sans doublon", "Parent existant ou créé plus haut dans le même lot", "Description renseignée"],
    api: ["DataManagement/ExecuteSequence", "DataProvider/GetAdoDataSetForSqlCommand"],
    objects: ["Règle OS_MetadataSync (CreateMember à valider)"],
    limits: ["Propriétés avancées du membre (texte, contraintes) à compléter dans OneStream"],
    diagram: `sequenceDiagram
  autonumber
  actor U as Consolidateur
  participant O as Outil
  participant OS as OneStream
  U->>O: choisit la dimension (ex. UD1)
  O->>OS: Extract
  OS-->>O: membres existants
  U->>O: nouveaux codes, parent pris dans la liste
  O-->>U: contrôles
  U->>O: Dry run
  O->>OS: DryRun
  OS-->>O: would_create / exists
  U->>O: Appliquer
  O->>OS: Apply
  OS-->>O: created + journal`,
  },
  {
    id: "liste-et-comparaison",
    title: "Extraction des listes de membres et comparaison",
    status: "dispo",
    demo: "rename",
    summary: "À la connexion, lire tout le paramétrage (cubes, dimensions par cube, scénarios) et tous les membres ; les consulter dans l'onglet Référentiel, les télécharger en CSV et les comparer à un export précédent ou à un autre environnement.",
    who: "Consolidateur, contrôle interne",
    when: "À chaque connexion (automatique), et à chaque clôture pour l'audit",
    inputs: ["Aucune : tout est lu dans OneStream"],
    steps: ["« Se connecter et tout récupérer » : identité, paramétrage, membres", "Onglet Référentiel : correspondance cube / type de dimension, arborescences", "« Télécharger tous les membres » : CSV daté", "« Comparer » à un CSV précédent ou à un autre profil : ajoutés, supprimés, descriptions et parents modifiés"],
    controls: ["Lecture seule", "Rien n'est saisi en dur : une dimension ajoutée dans OneStream apparaît à la connexion suivante"],
    api: ["DataProvider/GetAdoDataSetForSqlCommand (paramétrage)", "DataManagement/ExecuteSequence (Extract)"],
    objects: ["Règle OS_MetadataSync", "Requêtes de lecture du paramétrage (modifiables)"],
    limits: ["Requêtes SQL du paramétrage à valider sur votre version de OneStream"],
    diagram: `sequenceDiagram
  autonumber
  actor U as Utilisateur
  participant O as Outil
  participant OS as OneStream
  U->>O: Se connecter et tout récupérer
  O->>OS: Ping (qui suis-je ?)
  OS-->>O: utilisateur, application, droits
  O->>OS: SQL : dimensions, cubes, scénarios
  OS-->>O: UD1 = Fonctions, UD2 = Produits…
  loop chaque dimension
    O->>OS: ExecuteSequence Mode=Extract
    OS-->>O: nom, description, parent
  end
  U->>O: Comparer à l'export du mois dernier
  O-->>U: ajoutés, supprimés, modifiés (CSV)`,
  },
  {
    id: "controle-perimetre-100",
    title: "Contrôle du périmètre détenu à 100 %",
    status: "faisable",
    summary: "Vérifier pour chaque entité que % de détention = % de consolidation = 100, que la méthode est l'intégration globale et que la devise est celle attendue. Lister toutes les exceptions.",
    who: "Consolidateur senior",
    when: "Avant chaque clôture, et après tout ajout d'entité",
    inputs: ["Aucune (lecture seule) ; éventuellement une liste d'exceptions connues"],
    steps: ["Lecture des propriétés de relation des entités (par période et par scénario)", "Comparaison avec la règle attendue (100 / 100 / FullConsolidation)", "Liste des écarts, exportable"],
    controls: ["Lecture seule : aucun risque"],
    api: ["ExecuteSequence (mode Extract enrichi des propriétés de relation)", "ou GetAdoDataSetForAdapter sur un Data Adapter dédié"],
    objects: ["Extension de la règle OS_MetadataSync, ou Data Adapter"],
    limits: ["Les propriétés varient par scénario et par période : préciser lesquels contrôler"],
    diagram: `sequenceDiagram
  autonumber
  actor U as Consolidateur
  participant O as Outil
  participant OS as OneStream
  U->>O: Contrôler le périmètre (scénario, période)
  O->>OS: lecture des relations Entité / Parent
  OS-->>O: % détention, % conso, méthode, devise
  O-->>U: entités hors règle 100 % (à justifier)`,
  },
  {
    id: "mapping-comptes",
    title: "Mapping des comptes source (règles de transformation)",
    status: "faisable",
    summary: "Ajouter en masse les correspondances compte local → compte groupe et détecter les comptes source chargés mais non mappés.",
    who: "Consolidateur, administrateur",
    when: "Nouveau compte local, nouvelle filiale, intégration d'un ERP",
    inputs: ["source ; cible ; groupe de règles ; commentaire"],
    steps: ["Contrôles : cible existante, source mappée une seule fois", "Dry run des règles", "Application", "Liste des comptes source non mappés après chargement"],
    controls: ["Compte groupe existant", "Pas de double mapping"],
    api: ["ExecuteSequence + règle dédiée (Transformation Rules)", "GetAdoDataSetForAdapter (non mappés)"],
    objects: ["Nouvelle règle de transformation", "Data Adapter des non-mappés"],
    limits: ["À concevoir avec l'administrateur selon l'organisation des groupes de règles"],
    diagram: `sequenceDiagram
  autonumber
  actor U as Consolidateur
  participant O as Outil
  participant OS as OneStream
  U->>O: mapping.csv (source → groupe)
  O-->>U: contrôles (cible existe, pas de doublon)
  O->>OS: DryRun règles de transformation
  OS-->>O: à créer / déjà existantes / en conflit
  O->>OS: Apply
  O->>OS: comptes source non mappés ?
  OS-->>O: liste (vide attendue)`,
  },
  {
    id: "consolidation-planifiee",
    title: "Consolidation planifiée",
    status: "dispo",
    demo: "conso",
    summary: "Lancer la consolidation à la demande ou à heures fixes (7 h, 13 h, 18 h, 22 h…), savoir qu'elle est partie puis terminée, lire les contrôles et être prévenu dans le navigateur.",
    who: "Consolidateur senior",
    when: "Pendant la clôture, plusieurs fois par jour",
    inputs: ["Cube, entité, scénario, période (M-1 par défaut)", "Créneaux et jours", "Contrôles : member script, valeur attendue, tolérance"],
    steps: ["Réglages et créneaux dans l'onglet Consolidation", "Confirmation récapitulative", "À l'heure prévue : revérification de la clé, lancement de la séquence", "Notification « lancée » dès que OneStream a reçu la demande", "Lecture du rapport de contrôle, notification « terminée » ou « terminée avec écarts »", "Historique, CSV et fichiers dans journaux\\conso"],
    controls: ["Un seul onglet lance un créneau", "Créneau manqué signalé, jamais rattrapé en silence", "Droit de lancer réservé à CONSO_USERS"],
    api: ["DataManagement/ExecuteSequence (OS_ConsoAuto)", "DataProvider/GetAdoDataSetForSqlCommand (suivi)"],
    objects: ["Règle OS_ConsoAuto", "Séquence OS_ConsoAuto en trois étapes"],
    limits: ["Page et relais ouverts, poste allumé ; sinon planifier dans OneStream (voir la page Automatisation)", "Variables de substitution de l'étape Calculate à vérifier"],
    diagram: `sequenceDiagram
  autonumber
  participant P as Planificateur (page)
  participant O as Outil
  participant OS as OneStream
  P->>O: 13:00, créneau dû
  O->>OS: Ping (clé toujours valide ?)
  O->>OS: ExecuteSequence OS_ConsoAuto
  OS->>OS: Step=Start : ligne « started »
  O->>OS: suivi du journal
  O-->>P: notification « consolidation lancée »
  OS->>OS: Consolidate
  OS->>OS: Step=Report : contrôles
  O->>OS: suivi du journal
  OS-->>O: rapport (2 conformes, 0 écart)
  O-->>P: notification « terminée » + historique`,
  },
  {
    id: "orchestration-cloture",
    title: "Orchestration de la clôture",
    status: "faisable",
    summary: "D'un seul bouton : vérifier que toutes les entités sont certifiées et que les taux sont chargés, puis lancer la consolidation (onglet Consolidation) et enchaîner les contrôles.",
    who: "Consolidateur senior",
    when: "Chaque clôture",
    inputs: ["Scénario, période"],
    steps: ["Statuts Workflow par entité", "Présence des taux de change de la période", "Lancement de la séquence de consolidation (asynchrone)", "Contrôles post-consolidation", "Rapport de clôture"],
    controls: ["Ne consolide pas si une entité n'est pas certifiée (sauf dérogation)"],
    api: ["DataManagement/ExecuteSequence (variante asynchrone pour les traitements longs)", "GetAdoDataSetForAdapter"],
    objects: ["Séquence de consolidation existante", "Data Adapters de statut et de contrôle"],
    limits: ["Une consolidation longue peut dépasser le délai d'attente : prévoir le mode asynchrone"],
    diagram: `sequenceDiagram
  autonumber
  actor U as Consolidateur
  participant O as Outil
  participant OS as OneStream
  U->>O: Clôturer (scénario, période)
  O->>OS: statuts Workflow par entité
  OS-->>O: 18/20 certifiées
  alt entités manquantes
    O-->>U: liste des entités à relancer
  else complet
    O->>OS: taux de change présents ?
    O->>OS: ExecuteSequence « Consolidate »
    OS-->>O: terminé
    O->>OS: contrôles post-consolidation
    O-->>U: rapport de clôture + journal
  end`,
  },
  {
    id: "reconciliation-interco",
    title: "Réconciliation intercompagnie",
    status: "faisable",
    summary: "Afficher la matrice des écarts IC par paire d'entités et par compte, et suivre leur évolution d'un jour à l'autre pendant la clôture.",
    who: "Consolidateur, comptables des filiales",
    when: "Quotidien pendant la clôture",
    inputs: ["Scénario, période, seuil de matérialité"],
    steps: ["Lecture du rapport de rapprochement IC", "Filtre au-delà du seuil", "Comparaison avec la veille", "Export pour relance des filiales"],
    controls: ["Lecture seule"],
    api: ["DataProvider/GetAdoDataSetForAdapter (Data Adapter IC)"],
    objects: ["Data Adapter de rapprochement IC"],
    limits: ["Dépend de la façon dont l'IC est modélisé dans l'application"],
    diagram: `sequenceDiagram
  autonumber
  actor U as Consolidateur
  participant O as Outil
  participant OS as OneStream
  U->>O: Rapprocher (période, seuil)
  O->>OS: Data Adapter IC
  OS-->>O: paires, comptes, montants, écarts
  O-->>U: écarts > seuil, évolution vs veille, export`,
  },
  {
    id: "controles-post-conso",
    title: "Contrôles post-consolidation (spécial 100 %)",
    status: "faisable",
    summary: "Batterie de contrôles automatiques : bilan équilibré, ouverture + flux = clôture, titres éliminés contre capitaux propres, intérêts minoritaires nuls, dividendes intragroupe éliminés, écart de conversion expliqué.",
    who: "Consolidateur senior, commissaires aux comptes",
    when: "Après chaque consolidation",
    inputs: ["Scénario, période"],
    steps: ["Lecture des soldes consolidés clés", "Application des règles de contrôle", "Rapport OK / KO avec montants", "Archivage dans le journal"],
    controls: ["Avec 100 % de détention : intérêts minoritaires = 0 sur toutes les entités", "Titres de participation = 0 après élimination"],
    api: ["GetAdoDataSetForAdapter (Cube View / Data Adapter)"],
    objects: ["Data Adapter de contrôles"],
    limits: ["La liste des contrôles est à valider avec le consolidateur"],
    diagram: `sequenceDiagram
  autonumber
  actor U as Consolidateur
  participant O as Outil
  participant OS as OneStream
  U->>O: Contrôler (période)
  O->>OS: soldes consolidés (Data Adapter)
  OS-->>O: bilan, flux, minoritaires, titres, dividendes
  O-->>U: tableau OK / KO + écarts chiffrés
  O->>O: journal du contrôle`,
  },
  {
    id: "chargement-donnees",
    title: "Chargement des balances et lancement des imports",
    status: "faisable",
    summary: "Déclencher les étapes d'import Data Management (balances, liasses) depuis l'outil et récupérer leur résultat.",
    who: "Consolidateur, filiales",
    when: "Clôture",
    inputs: ["Fichiers déjà déposés dans OneStream, ou ERP connecté"],
    steps: ["Choix de l'étape ou de la séquence d'import", "Lancement", "Lecture du résultat (lignes chargées, rejets)"],
    controls: ["Rejets et comptes non mappés remontés"],
    api: ["DataManagement/ExecuteStep ou ExecuteSequence", "GetAdoDataSetForAdapter"],
    objects: ["Étapes DM d'import existantes"],
    limits: ["Le dépôt de fichiers dans OneStream n'est pas couvert par les endpoints listés ici"],
    diagram: `sequenceDiagram
  autonumber
  actor U as Consolidateur
  participant O as Outil
  participant OS as OneStream
  U->>O: Lancer l'import (entité, période)
  O->>OS: ExecuteStep « Import_TB »
  OS-->>O: succès / échec
  O->>OS: résultat (lignes, rejets)
  O-->>U: synthèse + journal`,
  },
  {
    id: "taux-de-change",
    title: "Chargement et contrôle des taux de change",
    status: "idee",
    summary: "Charger les cours de clôture et moyens de la période, et vérifier qu'ils sont complets avant la conversion.",
    who: "Consolidateur",
    when: "Chaque clôture",
    inputs: ["Fichier de cours (devise ; type ; période ; taux)"],
    steps: ["Contrôle du fichier (devises connues, taux > 0, variation inhabituelle)", "Dry run", "Chargement", "Contrôle de complétude"],
    controls: ["Variation > x % par rapport au mois précédent : avertissement"],
    api: ["ExecuteSequence + règle dédiée"],
    objects: ["Règle de chargement des taux"],
    limits: ["Souvent déjà automatisé par un flux de cours : à vérifier"],
    diagram: `sequenceDiagram
  autonumber
  actor U as Consolidateur
  participant O as Outil
  participant OS as OneStream
  U->>O: fichier de cours
  O-->>U: contrôles (devises, variations)
  O->>OS: DryRun puis Apply
  OS-->>O: taux chargés + complétude`,
  },
  {
    id: "export-reporting",
    title: "Export des résultats vers Excel / Power BI",
    status: "idee",
    summary: "Récupérer les résultats consolidés pour le reporting. Pour Power BI, Microsoft propose déjà un connecteur OneStream.",
    who: "Contrôle de gestion, direction financière",
    when: "Après clôture",
    inputs: ["Cube View ou Data Adapter publié"],
    steps: ["Lecture du jeu de données", "Export CSV / Excel daté"],
    controls: ["Lecture seule"],
    api: ["GetAdoDataSetForAdapter", "Connecteur Power Query OneStream (Power BI / Fabric)"],
    objects: ["Data Adapter de reporting"],
    limits: ["Pour Power BI, préférer le connecteur officiel"],
    diagram: `sequenceDiagram
  autonumber
  actor U as Utilisateur
  participant O as Outil ou Power BI
  participant OS as OneStream
  U->>O: Exporter (période)
  O->>OS: Data Adapter de reporting
  OS-->>O: résultats consolidés
  O-->>U: fichier daté`,
  },
];
