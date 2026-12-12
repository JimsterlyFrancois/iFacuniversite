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


## Décision appliquée — dossier documentaire visible sur Android

La nouvelle implémentation Android conserve les octets chiffrés dans le volume documentaire public via MediaStore, sous :

`Documents/iFac Universite/`

- Les téléchargements de cours sont enregistrés dans `DOCUMENTS/IMPORTS/`.
- Les documents de bibliothèque sont enregistrés dans `DOCUMENTS/SHARED/`.
- Le contenu reste chiffré au format `.doc.3wpng4`; le fichier visible dans le gestionnaire de fichiers n'est pas un PDF/Word lisible directement.
- La clé reste dans Secure Storage et l'index reste dans les données privées iFac.
- Lorsqu'un ancien fichier privé est ouvert sur Android, iFac crée d'abord sa copie chiffrée publique, la relit et vérifie son authentification avant de supprimer l'ancienne copie locale.
- Le plugin Android est injecté après `cap add android` par `scripts/install-android-public-documents-plugin.mjs`. Les workflows debug et release l'enregistrent avant `cap sync android`.
- Cette implémentation cible Android 10 (API 29) et versions ultérieures. Les versions antérieures sont refusées explicitement plutôt que de prétendre utiliser le stockage public sans permission.
- iOS n'est pas modifié : son chemin de stockage existant reste inchangé.

### Limites et contrôles restant à effectuer

Les dossiers actuellement alimentés sont `DOCUMENTS/IMPORTS` et `DOCUMENTS/SHARED`. Le classement automatique par université, faculté, programme et cours nécessitera de transmettre les identifiants académiques aux appels de téléchargement ; aucune donnée académique ne doit être devinée à partir du nom du fichier.

Le chiffrement protège le contenu contre la lecture directe par une autre application, mais un utilisateur ou une application peut toujours copier le fichier chiffré visible. La suppression ou le déplacement manuel par l'utilisateur dans le gestionnaire de fichiers peut rendre l'entrée locale indisponible.

La compilation Android, l'installation sur appareil physique, la visibilité réelle du dossier dans plusieurs gestionnaires de fichiers, la lecture hors connexion, la migration d'anciens fichiers et la suppression ciblée doivent réussir avant toute publication. Aucun déploiement de production ni changement de données Neon n'est inclus dans cette PR.


## Contrôles supplémentaires — finalisation de la branche Android

- Les téléchargements répétés d'un même document réutilisent la même entrée d'index logique. Une nouvelle copie chiffrée est enregistrée, l'index privé est validé, puis l'ancienne URI publique est supprimée ; un échec d'écriture de l'index déclenche le nettoyage de la nouvelle copie.
- La migration vérifie désormais l'authentification AES-GCM et compare l'intégralité des octets déchiffrés avant de basculer l'index. La source locale n'est nettoyée qu'après validation de la nouvelle entrée.
- Les lectures et suppressions natives vérifient que l'URI MediaStore appartient bien à `Documents/iFac Universite/`.
- Les listes de documents de classe et les espaces responsables exposent les identifiants académiques. Lorsqu'université, faculté, programme et cours sont tous présents, le téléchargement est rangé dans l'arborescence correspondante. Si une donnée manque, le document reste dans `DOCUMENTS/IMPORTS/` plutôt que d'inventer un classement.
- Les chemins Android pour les futures pièces jointes et les enregistrements/transcriptions audio sont définis dans le gestionnaire de stockage. Ils ne sont pas encore raccordés à des écrans d'envoi ou d'enregistrement : ces flux ne sont pas présents dans les composants actuellement concernés.
- Les notes privées continuent d'être conservées dans Secure Storage, séparées des documents partagés.

## Limites restantes avant déclaration de livraison

1. Les fichiers sont encore lus, chiffrés, déchiffrés et encodés intégralement en mémoire. Cette version ne garantit pas une consommation mémoire bornée pour les gros fichiers ; le stockage par blocs natif demeure une évolution distincte.
2. Le dossier public contient des fichiers chiffrés mais copiables par le système ou une autre application. Le chiffrement protège leur contenu ; il n'interdit pas leur transfert.
3. Le fonctionnement doit être vérifié sur un appareil Android physique : téléchargement répété, ouverture hors ligne, redémarrage, effacement du cache, migration, fichier déplacé/supprimé manuellement, espace disque insuffisant et gros document.
4. Les pièces jointes de messagerie et l'enregistrement audio ne peuvent être déclarés livrés tant que leurs flux applicatifs ne sont pas implémentés et testés.
5. Les contrôles CI doivent être terminés sur le dernier commit de cette branche. La compilation ne remplace pas les tests physiques.

Aucune modification iOS, donnée de production, publication, note privée ou historique n'est incluse dans cette étape.
