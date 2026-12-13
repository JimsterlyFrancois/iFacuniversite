# iFac Offline First — comportement et limites

## Données consultables hors connexion

- Chaque réponse JSON obtenue avec succès par une requête API GET est conservée dans IndexedDB.
- La clé de cache comprend l’URL de la ressource et une empreinte du jeton de session. Les données d’un compte ne sont donc pas réutilisées sous un autre jeton.
- Sur Android, le contenu du cache API est chiffré avec AES-GCM. La clé dédiée est conservée dans Secure Storage ; elle est distincte de la clé du coffre documentaire.
- Si le téléphone est hors ligne, une réponse précédemment enregistrée est renvoyée immédiatement.
- En cas de coupure réseau ou d’erreur serveur temporaire, le dernier résultat disponible peut être présenté.
- Les réponses 401 et 403 ne sont jamais remplacées par des données privées mises en cache.
- Les opérations d’écriture (envoyer un message, modifier une note distante, marquer une notification comme lue, etc.) ne sont ni simulées ni mises en file automatiquement hors connexion. Elles nécessitent le réseau ; les contenus déjà reçus restent consultables.

## Documents

- Les métadonnées des documents déjà chargées restent disponibles via le cache API.
- Le contenu d’un document n’est disponible hors connexion qu’après téléchargement explicite dans iFac.
- Le téléchargement conserve le contenu chiffré sous l’extension .3wpng4 dans Documents/iFac Universite/.
- À l’ouverture, iFac déchiffre le document depuis son index sécurisé. Un document non téléchargé n’est pas présenté comme disponible hors connexion.
- Au premier démarrage de cette version, Android crée un fichier d’information visible dans le dossier racine afin que Documents/iFac Universite/ apparaisse même avant le premier téléchargement.

## Amorçage et limites

- Pour préparer le mode hors connexion après installation de cette version, ouvrir une fois l’application avec Internet et visiter les sections à conserver, notamment Messagerie et Notifications. Seules les données déjà reçues par l’application peuvent être consultées hors connexion.
- Les messages créés sur un autre appareil après la dernière synchronisation ne peuvent pas apparaître sans connexion.
- La suppression des données de l’application par Android, la désinstallation, l’effacement du stockage WebView ou une réinitialisation de l’appareil peut supprimer les caches locaux.
- Les pièces jointes de conversation ne sont pas encore automatiquement téléchargées avec le texte de la conversation ; elles nécessitent leur propre téléchargement avant consultation hors connexion.
- Les essais sur appareil Android physique restent obligatoires : premier lancement, dossier visible, conversation après fermeture/réouverture, mode avion, document téléchargé, document non téléchargé et retour du réseau.

Aucun changement de base de données, aucune migration Neon, aucune fusion, aucun déploiement de production et aucune OTA ne font partie de cette branche.
