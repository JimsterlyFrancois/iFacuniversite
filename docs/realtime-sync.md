# Synchronisation temps réel

Le client utilise Neon Realtime comme canal léger de signalisation. Les événements indiquent qu'une donnée a changé ; le contenu est ensuite relu par les routes API authentifiées. Le contenu des messages et des notes privées n'est pas envoyé dans le canal de signalisation.

Le client renouvelle le jeton de requête scellée avant son expiration. Si l'API est temporairement inaccessible, il réessaie le renouvellement sans fermer immédiatement une connexion encore saine. Si Neon signale une erreur terminale ou si le renouvellement est rejeté, l'application ferme l'ancienne connexion et crée un nouveau client avant de se réabonner. Les tentatives de reconnexion utilisent un backoff exponentiel borné entre 1 et 30 secondes et attendent le retour du réseau lorsque l'appareil est hors ligne.

## Reprise après suspension ou fermeture du téléphone

Les systèmes mobiles peuvent suspendre ou fermer une connexion TCP/WebSocket lorsque l'application passe en arrière-plan ou que le téléphone est éteint. Une connexion qui semble encore ouverte ne garantit donc pas que tous les événements ont été reçus.

À chaque retour au premier plan et au retour du réseau, le client émet un événement local de réconciliation. Les espaces actifs relisent alors leurs données via les API authentifiées. Lorsqu'une nouvelle souscription Neon passe à l'état `live`, une réconciliation est également déclenchée pour récupérer les changements intervenus pendant l'absence. Le canal est recréé si son état est terminal (`error`, `stale` ou `closed`).

## Séparation des annonces et des documents

Les annonces de classe et leurs images appartiennent à l'espace « Annonces ». La bibliothèque d'accueil reste réservée aux documents pédagogiques. Les chargements asynchrones sont identifiés par une séquence : une réponse tardive provenant de l'espace Annonces ne peut plus remplacer les documents affichés dans l'accueil après un changement de section. Les URL locales des images devenues obsolètes sont libérées.

Cette reprise ne garantit pas une connexion réseau active pendant que le système d'exploitation a fermé l'application. Elle garantit la réconciliation des données lorsque l'application revient au premier plan et retrouve le réseau.
