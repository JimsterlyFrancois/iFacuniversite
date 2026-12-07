# iFac — architecture de production pour les documents PDF

## Statut

Dossier de conception et première implémentation isolée. Le format v2 AES-GCM par blocs et ses tests unitaires ont été ajoutés dans `client/src/documentFormat.js` et `client/src/documentFormat.test.js`. Le format v1 reste pris en charge. Le nouveau format n'est pas encore branché au stockage natif : aucun document existant n'a été converti et aucune migration automatique n'est activée. Les APK/OTA distribués et `main` restent inchangés. Les tests unitaires et les builds web, Android, Windows et iOS non signé doivent rester verts dans la PR de consolidation. Le build iOS non signé valide la compilation, pas l’installation sur un appareil physique.

## État technique constaté

- Les objets de cours sont stockés dans un bucket privé et servis par une route authentifiée.
- La route `GET /class-documents/:id/download` sait répondre aux requêtes HTTP Range avec `206 Partial Content`.
- Le lecteur PDF.js distant désactive le streaming spéculatif et l'auto-fetch et demande des plages de 128 Kio.
- Les aperçus PDF demandent des plages de 64 Kio.
- Le cache natif utilise `Directory.Data`, un index dans SecureStorage et AES-GCM.
- Le format local actuel `IFAC3WPG` chiffre le document complet en une seule opération. La lecture locale reconstitue donc le document entier en mémoire.
- Le lecteur affiche une page à la fois ; ce n'est pas encore une virtualisation de toutes les pages visibles.
- Aucun pipeline de compression PDF serveur n'a été confirmé dans le code audité.
- La configuration Capacitor déclare iOS, mais le dossier natif iOS n'a pas été trouvé dans l'arborescence auditée.

## Architecture cible

### 1. Stockage et sécurité

- Garder les documents dans le conteneur privé de l'application iOS/Android (Application Support ou Documents selon la politique de sauvegarde).
- Désactiver l'exposition aux partages de fichiers et exclure les caches reconstruisibles des sauvegardes lorsque la politique produit le permet.
- Conserver les clés maîtresses dans Keychain (iOS) et Android Keystore via le plugin natif ; ne jamais écrire de clé en clair dans le système de fichiers.
- Format v2 ajouté : AES-GCM par blocs indépendants, nonce aléatoire par bloc, index et métadonnées authentifiés comme AAD, taille configurable bornée de 16 Kio à 1 Mio (256 Kio par défaut). `decryptDocumentChunk` permet de déchiffrer un bloc indépendamment ; `decryptDocument` conserve une API de lecture complète compatible v1/v2. Cette première API reçoit encore le fichier complet en mémoire : le streaming disque/réseau de bout en bout reste à réaliser.
- Lire les anciens fichiers v1 sans les réécrire automatiquement. Migrer uniquement après vérification de la clé, écriture atomique de la version v2 et vérification du fichier final.
- Ne jamais supprimer l'original v1 avant vérification complète de la copie v2.

### 2. Réseau et lecture par plages

- Conserver les contrôles d'autorisation par utilisateur et par périmètre académique avant chaque téléchargement.
- Répondre aux requêtes Range avec 206, Content-Range, Content-Length, Accept-Ranges et une politique de cache privée.
- Ne jamais répondre par un PDF complet si le stockage amont ne prend pas en charge les plages.
- Fixer une taille de bloc mesurée (point de départ : 256 Kio), limiter le nombre de requêtes simultanées et annuler les plages devenues inutiles.
- Tester les réponses 200, 206, 416, les interruptions réseau et les reprises.

### 3. Rendu iOS natif

- Ajouter un lecteur Swift utilisant PDFKit dans le conteneur natif iOS.
- Activer le rendu progressif et conserver en mémoire uniquement les pages visibles et un petit voisinage configurable.
- Décharger les pages hors fenêtre, annuler les rendus obsolètes et éviter de conserver des bitmaps pleine résolution.
- Utiliser le rendu matériel/Core Animation du système lorsque disponible ; ne pas prétendre qu'un rendu PDF est intégralement exécuté sur GPU.
- Garder un fallback PDF.js pour le web et les plateformes qui ne disposent pas du pont natif.

### 4. Compression backend

- Ajouter un worker asynchrone isolé pour optimiser les PDF avant distribution.
- Préserver systématiquement l'original ; enregistrer l'optimisé comme dérivé avec taille, empreinte SHA-256, version du moteur et résultat de validation.
- Ne jamais rasteriser par défaut les textes, formulaires ou documents accessibles.
- Appliquer des profils conservateurs : recompression des images, suppression des objets inutiles et optimisation des flux, sans réduction destructive de la résolution.
- Valider que le PDF dérivé s'ouvre, conserve le nombre de pages et respecte un seuil de qualité ; en cas d'échec, distribuer l'original.
- Ne pas lancer un binaire système non installé ou non épinglé. Le moteur de compression doit être explicitement provisionné dans l'image backend.

### 5. Cache et mémoire

- Télécharger et déchiffrer les blocs à la demande.
- Mettre en cache les blocs chiffrés sur disque privé ; ne conserver en RAM que les blocs nécessaires au rendu courant.
- Purger les buffers temporaires dès que possible et ne pas journaliser les clés, tokens ou contenus documentaires.
- Prévoir quotas, éviction LRU, reprise après fermeture et gestion des fichiers partiellement écrits.

## Ordre d'implémentation

1. Tests de caractérisation du format v1, des routes Range et du cache hors ligne.
2. Format v2 chiffré par blocs, avec lecture v1 et migration atomique testée.
3. Lecteur natif iOS PDFKit et pont Capacitor, sans retirer le lecteur web.
4. Worker de compression PDF avec original immuable et fallback.
5. Fenêtre de pages visibles, gestion de mémoire et tests sur appareils peu puissants.
6. Tests de non-régression Android, iOS, web, offline, OTA et conservation des notes/documents.

## Critères de validation avant fusion

- Les documents v1 déjà téléchargés restent lisibles.
- Une clé absente ou corrompue ne provoque jamais la suppression des fichiers.
- Un téléchargement interrompu reprend sans recommencer tout le document.
- Un utilisateur non autorisé ne peut obtenir aucune plage du fichier.
- Le lecteur ne charge pas l'intégralité du PDF distant pour afficher les premières pages.
- La mémoire reste bornée sur un PDF volumineux ; les pages hors fenêtre sont libérées.
- L'original reste disponible si la compression échoue ou dégrade le document.
- Les notes privées, l'index des documents, les publications et l'historique restent intacts.
- Les builds Android et iOS passent, puis les scénarios OTA sont vérifiés séparément.

## Garde-fous de livraison

Ne pas fusionner automatiquement. Ne pas modifier les secrets, les buckets, les données Neon, les publications, les comptes utilisateurs, les versions APK déjà distribuées ni les clés de chiffrement existantes dans le cadre de cette évolution.
