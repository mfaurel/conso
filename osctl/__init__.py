"""osctl : outillage GitHub <-> OneStream pour les changements de metadonnees.

Principe : chaque changement part d'un fichier CSV versionne, est controle hors ligne
(validation + plan), puis passe par un dry run cote OneStream avant toute application.
Chaque execution produit un journal JSONL ligne a ligne (avant / apres / statut).
"""

__version__ = "0.1.0"
