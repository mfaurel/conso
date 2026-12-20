# Journal des changements

Les éléments de la feuille de route (`FEUILLE-DE-ROUTE.md`) sont retirés dès qu'ils sont livrés : ils sont décrits ici, version par version.

## 0.9.0 – 20/12/2026

- **QOL-02 Annuler / rétablir** la dernière saisie du tableau (Ctrl+Z, Ctrl+Y, boutons ↶ ↷) : ajouts, suppressions, remplacements, imports, tris. Les frappes successives dans une cellule comptent pour une seule annulation.
- **QOL-04 Coller un bloc Excel** directement dans une cellule : le bloc remplit les colonnes et les lignes à partir de la cellule sélectionnée, en ajoutant des lignes si besoin.
- **QOL-05 Tri des colonnes** par clic sur l'en-tête (annulable).
- **QOL-09 Aide contextuelle** : un « ? » à côté des champs de connexion, avec explication et exemple.
- **FN-15 Motifs prédéfinis** et numéro de ticket, qui composent le motif inscrit au journal.
- **ID-07 Expiration des jetons OAuth** : pour un JWT, date d'expiration lue localement, affichée dans « Où suis-je ? » et dans le badge quand il reste moins de 15 minutes ; l'exécution est refusée si le jeton est expiré. Les PAT (opaques) ne sont pas concernés.
- **SEC-02 Politique de contenu (CSP)** dans l'outil : aucun script ni ressource externe, appels réseau limités au relais et à https.
- **SEC-06 Journal des appels du relais** : `journaux\relais-AAAA-MM-JJ.log` (heure, serveur, chemin, statut, durée), sans clé ni contenu.
- **TST-02 Tests du relais** (`tests/relais/relais.tests.ps1`, exécutés sur Windows en CI) : clé de session, origine, cibles refusées (http, locales, hors `/api/`, hors liste, faux sous-domaine), noms de journaux malveillants, encodage UTF-8, en-tête unique, trace des appels.
- **TST-05 Tests d'encodage et de format** : UTF-8 avec ou sans BOM, ANSI Windows-1252, séparateurs `;` `,` tabulation, fins de ligne, guillemets et retours à la ligne dans une valeur, aller-retour.

## 0.8.0 – 20/12/2026

- **ID-06 Revérification automatique** : ping silencieux avant chaque dry run ou application, et toutes les 10 minutes quand la page est ouverte. Une clé refusée passe le badge au rouge (« clé expirée, recollez-la »).
- **ID-09 Filigrane PRODUCTION** en fond de page quand le profil est marqué production.
- **EX-08 Détail technique** dépliable dans la fenêtre de confirmation : adresse, séquence, paramètres, nombre de paquets, taille (jamais la clé).
- **EX-10 Lecture sans fenêtre** : le bouton rappelle la cible (« Lire UD1_Fonctions sur Test »), la lecture ne modifie rien.
- **NAV-03 Chemin complet du membre** : dans le sélecteur (ligne du bas et survol) et dans le tableau (info-bulle et fil des parents).
- **QOL-03 Glisser-déposer** d'un CSV sur « Vos lignes » ou sur « Liste actuelle ».
- **QOL-07 Indicateur « brouillon enregistré »** avec l'heure et le nombre de lignes.
- **QOL-08 Raccourcis clavier** : Alt+N, Alt+L, Alt+M, Alt+D, Alt+I, Alt+1 à 9, et `?` pour la liste (aussi dans l'onglet Aide).
- **DOC-05 Glossaire** étendu dans l'onglet Aide (membre, parent, UD, cube, séquence, règle, PAT, relais, empreinte).
- **DOC-06 Export et import de tous les profils** en un fichier, sans aucune clé.
- **SEC-04 Empreinte SHA-256 du zip** publiée à côté du zip (`OneStream-Outil.zip.sha256`), avec la commande de vérification dans le guide.

## 0.7.0 – 20/12/2026

- Page « Automatisation » du site : comparaison des solutions, planification des consolidations dans le Task Scheduler de OneStream pas à pas, message prêt à transmettre à l'administrateur, essai et dépannage.
- `OS_ConsoAuto` accepte les lancements du planificateur : identifiant `sched-…` généré, période relative `M` / `M-1`, contrôles définis dans la règle (`SCHED_CHECKS`).
- Onglet Consolidation : section « Lancées par OneStream » (liste, rapport, notification des nouveaux rapports, relecture toutes les 5 minutes).
- Feuille de route : nouvel axe « Automatisations ».

## 0.6.0 – 20/12/2026

**Connexion et identité**
- Bouton unique « Se connecter et tout récupérer » : clé, identité OneStream, paramétrage, membres.
- Lecture automatique des dimensions, cubes, correspondance cube / UD et scénarios : plus aucune dimension saisie en dur (saisie manuelle conservée en secours).
- Badge en haut à droite (utilisateur, nom, application, ancienneté de la vérification) et panneau « Où suis-je ? ».
- Alertes d'incohérence d'identité ; application bloquée si la clé appartient à une autre application ; droit d'appliquer affiché.
- Changer de profil ou de mode efface la clé et l'identité.

**Exécution**
- Fenêtre de confirmation récapitulative avant dry run et application : cible, aperçu avant → après, lignes exclues, réversibilité, empreinte.
- Case « J'ai relu » obligatoire avant d'appliquer.
- Compte rendu d'audit après chaque exécution (copier, imprimer), rouvrable depuis le journal.
- Vérification automatique après application : « 0 écart » ou liste des écarts.

**Nouveaux onglets**
- Référentiel : paramétrage et membres en lecture, arborescences, CSV, comparaison avec un export ou un autre profil.
- Consolidation : lancement à la demande ou planifié (créneaux, jours, jours fériés), suivi, rapport de contrôles, notifications du navigateur, historique et fichiers `journaux\conso`.

**Confort**
- Fil d'Ariane, arborescence des dimensions, sélecteur dans l'ordre de l'arbre, filtre et recherche dans le tableau, avertissement avant de quitter.

**OneStream** (règles à compiler en test)
- `OS_MetadataSync` : Ping enrichi de l'identité (version de règle 2).
- `OS_ConsoAuto` : nouvelle règle pour la consolidation encadrée.

**Relais et qualité**
- Relais limité aux serveurs de `serveurs-autorises.txt`, requêtes traitées en parallèle (suivi pendant une longue consolidation), point `/__info`.
- Numéro de version dans l'outil.
- Scénario navigateur complet versionné (`tests/ui/scenario.mjs`) et exécuté dans la CI.
