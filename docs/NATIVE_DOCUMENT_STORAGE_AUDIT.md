# Audit du stockage documentaire natif iFac

## Résultat de l'audit

Le stockage actuel est privé au conteneur de l'application, mais il ne réalise pas encore un véritable accès par blocs avec mémoire bornée.

### Chemin actuel constaté

- Les fichiers sont écrits sous `Directory.Data` avec Capacitor Filesystem.
- La clé du coffre documentaire est conservée dans SecureStorage ; elle n'est pas écrite dans le fichier documentaire.
- `cacheNativeDocument()` lit tout le Blob avec `arrayBuffer()`, chiffre le document complet et convertit le résultat complet en Base64 avant l'écriture.
- `readStoredFile()` appelle `Filesystem.readFile()`, reçoit le fichier complet en Base64 et le reconstruit intégralement en mémoire.
- `getCachedNativeDocument()` déchiffre le document complet puis crée un Blob complet pour le lecteur.
- Le format v2 ajoute des blocs AES-GCM authentifiés, mais ses fonctions actuelles reçoivent et renvoient encore des tableaux d'octets complets.

Ces opérations peuvent créer plusieurs copies temporaires du même document. Elles ne satisfont donc pas le critère de mémoire bornée pour les gros PDF.

## Décision de sécurité

Ne pas brancher le format v2 dans `nativeStorage.js` par simple remplacement de `encryptDocument()` par `encryptDocumentChunked()`. Cette modification ne supprimerait pas les lectures complètes en mémoire et pourrait augmenter les pics de mémoire.

Ne pas convertir automatiquement les fichiers v1 existants. Ne pas modifier la clé actuelle, l'index, les notes privées, les publications ou les fichiers déjà téléchargés dans cette étape.

## Architecture nécessaire avant le raccordement

1. Ajouter un plugin Capacitor natif Android/iOS exposant des opérations de lecture et d'écriture par plages sur des fichiers du conteneur privé.
2. Implémenter le même format binaire v2 dans les deux plateformes, avec authentification AES-GCM indépendante de chaque bloc et contrôle strict des offsets.
3. Écrire les nouvelles copies dans un fichier temporaire privé ; vérifier chaque bloc et les métadonnées ; remplacer atomiquement le fichier final seulement après validation.
4. Garder le lecteur v1 en lecture tant que la migration n'est pas terminée et testée.
5. Faire lire au lecteur uniquement les blocs nécessaires aux pages demandées, avec une petite fenêtre de préchargement et une limite explicite de mémoire.
6. Ajouter des tests de reprise après interruption, de corruption, de clé indisponible, de fichier tronqué, de suppression ciblée et de compatibilité Android/iOS.

## Capacitor et CI

Les workflows actuels génèrent les projets natifs avec `npx cap add android` et `npx cap add ios`, puis exécutent `cap sync`. Aucun plugin natif personnalisé de lecture/écriture par plages n'est actuellement enregistré dans les dépendances du projet. Le build iOS validé par CI est non signé : il confirme la compilation, pas l'installation sur un iPhone physique.

## Portée des garanties

Le dossier `Directory.Data` est privé au bac à sable de l'application. L'absence de bouton de partage dans l'interface ne suffit toutefois pas à prouver une interdiction absolue de copie par tout outil du système. Toute garantie supplémentaire contre l'export doit être implémentée et testée séparément sur Android et iOS.

## Statut

Audit statique uniquement. Aucun fichier utilisateur ni donnée de production n'a été modifié. Le raccordement natif v2 reste une étape distincte et ne doit pas être annoncé comme livré avant tests sur appareils réels.
