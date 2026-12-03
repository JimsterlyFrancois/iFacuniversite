# Synchronisation en direct iFac Université

## Fonctionnement

Neon Realtime surveille un état d'invalidation léger dans PostgreSQL. Les tables applicatives ne sont jamais envoyées directement au navigateur par ce canal : chaque client reçoit uniquement les noms de tables et leurs compteurs de version. Après un changement validé, le client déclenche les mêmes requêtes API authentifiées qu'auparavant pour recharger les données de son propre espace.

Les écritures et les contrôles d'accès restent dans l'API Express et le système de session iFac existants. Les requêtes de synchronisation sont scellées côté serveur après vérification de la session. Le secret Neon Realtime n'est jamais exposé au navigateur.

## Tables surveillées

Les déclencheurs enregistrent les changements dans les tables suivantes : annonces, cours, documents, facultés, retours, membres de groupes, groupes, messages, options, notes privées, affectations des professeurs, invitations, affectations de rôles, niveaux, matières, universités et utilisateurs.

Les tables de sessions et de jetons de confirmation ne sont pas surveillées afin d'éviter des événements de synchronisation à chaque vérification de session ou de lien e-mail.

## Déploiement

1. Appliquer `server/db/migrations/20261203_realtime_sync.sql` à la branche Neon de production après validation sur une branche de travail.
2. Configurer dans Vercel Production :
   - `NEON_REALTIME_SECRET` (secret serveur)
   - `NEON_REALTIME_URL` (URL de service)
   - `VITE_NEON_REALTIME_URL` (URL publique du client)
3. Déployer le serveur et le client.
4. Vérifier la route authentifiée `POST /api/v1/sync/live` et l'actualisation des espaces sur deux sessions distinctes.

## Compatibilité et réseau faible

Android, iOS, Chromebook, Windows et le web utilisent le même canal de synchronisation lorsque le réseau est disponible. La synchronisation n'efface pas les caches locaux et ne remplace pas les mécanismes hors connexion. Si un champ ou un formulaire est en cours d'édition, le rechargement des données est différé jusqu'à la fin de l'édition afin de ne pas interrompre la saisie.

Les événements ne contiennent aucune donnée personnelle ou contenu de document. Si Realtime est temporairement indisponible, l'application conserve son fonctionnement habituel et reprend la synchronisation au retour du réseau ou à la reprise de l'application.
