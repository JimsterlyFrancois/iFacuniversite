# Audit des routes, des rôles et des boucles — consolidation iFac

## Périmètre et méthode

Audit statique de la branche de consolidation iFac, sans accès en écriture à la base de production et sans modification de `main`. Les routes déclarées dans `server/index.js` et les routeurs Express spécialisés ont été inventoriées, puis comparées aux appels relevés dans les interfaces principales. Les contrôles d'accès et les boucles de synchronisation ont été examinés dans les fichiers concernés.

Cet audit ne remplace pas des tests HTTP avec des comptes réels ni une analyse dynamique en production.

## Résultats des routes

- 143 déclarations de routes Express examinées dans le serveur principal et les routeurs spécialisés.
- Aucun doublon strict de couple méthode + chemin n'a été trouvé.
- Aucun doublon strict n'a été trouvé entre les routeurs spécialisés montés sous le préfixe commun `/api/v1`.
- Les chemins des interfaces étudiant, professeur, responsable de programme, responsable de faculté, responsable d'université et administration générale correspondent aux familles de routes serveur présentes.
- Les appels qui incluent directement `/api/v1` sont utilisés pour les téléchargements ou images ; `apiBase.js` évite de leur ajouter une seconde fois le préfixe.
- Les chemins dynamiques (identifiants, statuts, suffixes) doivent encore être exercés avec des sessions réelles et des données de test.

Aucune route n'a été supprimée : aucune route inutilisée n'a pu être déclarée obsolète avec suffisamment de certitude. Plusieurs routes `/admin/*` et `/general-admin/*` se ressemblent fonctionnellement, mais servent des interfaces et des responsabilités distinctes ; les supprimer pourrait casser des fonctions existantes.

## Rôles multiples et autorisations

- Le serveur expose les affectations actives dans `workspaces` et conserve le rôle de base du compte séparément.
- L'interface construit une liste des rôles autorisés, déduplique les répétitions du même rôle et permet de changer d'espace lorsqu'un compte possède plusieurs rôles distincts.
- Les affectations de même rôle sur plusieurs universités/programmes restent gérées côté serveur par leurs périmètres. L'interface université permet de choisir l'affectation universitaire ; les espaces faculté et programme affichent les périmètres actifs et agrègent leurs données autorisées.
- Les protections serveur vérifient les affectations actives et leurs périmètres. Le sélecteur d'espace ne donne aucun droit.
- Le rôle de base `student` ou `delegate` est distinct des affectations administratives/professorales. Les contrôles existants ne doivent pas être remplacés par une simple comparaison du rôle affiché côté client.
- Un test supplémentaire vérifie qu'un compte multi-rôles conserve tous ses espaces distincts et ne reçoit pas de doublons.

## Boucles et synchronisation

Aucune boucle infinie évidente n'a été trouvée dans les routeurs examinés.

Boucles repérées et conservées car elles sont bornées ou nécessaires :
- demandes de cours professeur : maximum 20 éléments ;
- tentatives API : maximum 2 pour les lectures GET/HEAD ; aucune répétition automatique des écritures ;
- synchronisation des notes privées : traitement séquentiel d'une copie de la file locale ; la création utilise un `clientId` idempotent ;
- téléversement Tus des images : progression de l'offset par blocs de 6 Mio jusqu'à la taille du fichier ;
- actualisation : minuterie périodique de cinq minutes, suspendue sur les connexions 2G/économiseur de données et annulée à la fermeture du composant ;
- reconnexion temps réel : minuterie annulable à la fermeture de la session, avec backoff exponentiel borné de 1 à 30 secondes ; une nouvelle instance cliente est créée après une erreur terminale Neon. Les événements de retour au premier plan ne forcent pas une reconnexion si le canal est déjà sain.

Ces boucles ne doivent pas être supprimées. Elles assurent la reprise réseau, l'envoi par blocs ou la synchronisation hors connexion. La reconnexion temps réel à intervalle fixe est conservée pour l'instant et inscrite dans les actions en attente.

## Répétitions de logique à traiter ultérieurement

La validation des affectations actives est exprimée dans plusieurs requêtes SQL : assemblage du profil public, authentification de session et contrôles propres à chaque routeur. Elles ne sont pas des doublons interchangeables : elles produisent des données différentes et appliquent des périmètres différents. Une centralisation exigerait des tests de non-régression sur les six rôles et les comptes multi-universités ; aucune suppression automatique n'a été faite.

## Actions réalisées

- Ajout d'un test de non-régression pour les comptes possédant plusieurs rôles distincts et plusieurs affectations du même rôle.
- Aucun endpoint supprimé.
- Aucun fichier métier supprimé.
- Aucune migration ni modification de données.
- Aucun changement des notes privées, publications, documents, clés, APK ou OTA distribués.
- Aucune modification de la branche `main`.

## Actions encore en attente

1. Tests HTTP d'intégration avec des comptes dédiés : étudiant, délégué, professeur, responsable de programme, responsable de faculté, responsable d'université et administrateur général.
2. Vérifier les réponses 401/403 et l'étanchéité des périmètres entre universités, facultés, programmes et cours.
3. Vérifier en environnement de test les routes de publication, téléchargement Range, notifications et synchronisation des notes.
4. Exécuter les tests et builds GitHub sur le nouveau commit qui ajoute les tests multi-rôles et la politique de reconnexion temps réel.
5. Ne fusionner la PR qu'après ces validations et approbation explicite.

## Conclusion

Aucun doublon de route strict ni aucune boucle infinie évidente n'a été identifié dans le périmètre examiné. Aucune suppression métier n'était suffisamment sûre. Le nettoyage a donc privilégié la conservation des accès, la couverture de test multi-rôles et l'identification précise des validations qui nécessitent un environnement d'intégration.
