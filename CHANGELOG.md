# Journal des changements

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
