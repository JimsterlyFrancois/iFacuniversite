# iFac Offline First — comportement et limites

## Données consultables hors connexion

- Chaque réponse JSON obtenue avec succès par une requête API GET est conservée dans IndexedDB.
- La clé de cache comprend l’URL de la ressource et une empreinte du jeton de session. Les données d’un compte ne sont donc pas réutilisées sous un autre jeton.
- Sur Android, le contenu du cache API est chiffré avec AES-GCM. La clé dédiée est conservée dans Secure Storage ; elle est distincte de la clé du coffre documentaire.
- Si le téléphone est hors ligne, une réponse précédemment enregistrée est renvoyée immédiatement.
- En cas de coupure réseau ou d’erreur serveur temporaire, le dernier résultat disponible peut être présenté.
- Les réponses 401 et 403 ne sont jamais remplacées par des données privées mises en cache.
- Les opérations d’écriture ne sont pas simulées ni envoyées automatiquement hors connexion. Elles nécessitent le réseau ; les contenus déjà reçus restent consultables.

## Synchronisation en ligne

- Neon Realtime signale les changements distants et déclenche l’actualisation des écrans actifs.
- Au retour au premier plan et au retour du réseau, iFac recrée la connexion temps réel pour éviter de conserver un WebSocket mobile devenu inactif.
- La reconnexion utilise un délai progressif plafonné, afin de ne pas saturer une connexion faible.
- Après reconnexion, les écrans relisent les données autorisées depuis l’API ; le cache local reste le repli en cas d’échec réseau.
- Les formulaires en cours d’édition ne sont pas interrompus par une actualisation en arrière-plan.

## Documents

- Les métadonnées des documents déjà chargées restent disponibles via le cache API.
- Le contenu d’un document n’est disponible hors connexion qu’après téléchargement explicite dans iFac.
- Le téléchargement conserve le contenu chiffré sous l’extension .3wpng4 dans Documents/iFac Universite/.
- À l’ouverture, iFac déchiffre le document depuis son index sécurisé. Un document non téléchargé n’est pas présenté comme disponible hors connexion.
- Au premier démarrage de cette version, Android crée un fichier d’information visible dans le dossier racine afin que Documents/iFac Universite/ apparaisse même avant le premier téléchargement.

## Mises à jour de l’application

- Les mises à jour OTA sont désactivées et le mécanisme Live Update est retiré.
- Toute nouvelle version de l’application doit être distribuée sous forme d’un APK signé et installée explicitement.
- Les mises à jour de données et de messages continuent par l’API et Neon Realtime ; elles ne nécessitent pas une mise à jour de l’APK.

## Limites et essais

- Les messages créés sur un autre appareil pendant une période hors connexion apparaissent après le retour du réseau et la synchronisation réussie.
- Les opérations d’écriture hors connexion ne sont pas encore mises en file d’attente ; l’utilisateur doit les renvoyer après le retour du réseau.
- La suppression des données de l’application par Android, la désinstallation, l’effacement du stockage WebView ou une réinitialisation de l’appareil peut supprimer les caches locaux.
- Les pièces jointes de conversation ne sont pas encore automatiquement téléchargées avec le texte de la conversation ; elles nécessitent leur propre téléchargement avant consultation hors connexion.
- Les essais sur appareil Android physique restent obligatoires : premier lancement, dossier visible, conversation après fermeture/réouverture, mode avion, document téléchargé, document non téléchargé et retour du réseau.

Aucun changement de base de données, aucune migration Neon, aucune fusion et aucun déploiement de production ne font partie de cette branche.
