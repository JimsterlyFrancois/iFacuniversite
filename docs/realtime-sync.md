[object Object]

## Résilience du canal temps réel

Le client renouvelle le jeton de requête scellée avant son expiration. Si l'API est temporairement inaccessible, il réessaie le renouvellement après une courte attente sans fermer immédiatement une connexion encore saine. Si Neon signale une erreur terminale ou si le renouvellement est rejeté, l'application ferme l'ancienne connexion et crée un nouveau client avant de se réabonner. Les tentatives de reconnexion utilisent un backoff exponentiel borné entre 1 et 30 secondes et attendent le retour du réseau lorsque l'appareil est hors ligne.

Le retour au premier plan ne provoque pas de reconnexion si le canal est déjà actif. Les tests unitaires couvrent les délais de renouvellement et les limites du backoff. Ces changements n'envoient aucun contenu de message dans le canal de signalisation : les données restent chargées par les routes API authentifiées.
