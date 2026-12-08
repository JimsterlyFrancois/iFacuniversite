# Mises à jour OTA iFac Université

## Principe

iFac utilise `@capawesome/capacitor-live-update` pour distribuer les mises à jour compatibles de l'interface Android et iOS, sans réinstaller l'application native. Les bundles sont générés lors du build Vercel de production et servis depuis le domaine public iFac.

Au lancement, chaque application native confirme immédiatement le bon démarrage du bundle courant. Les vérifications réseau et le téléchargement du bundle ZIP signé sont différés jusqu'à 90 secondes d'inactivité. Ils sont encore différés sur un réseau 2G/slow-2G ou lorsque l'économie de données est activée. Un retour au premier plan ou du réseau reprogramme la vérification après un court délai et une nouvelle période d'inactivité. Le bundle téléchargé est programmé pour le prochain lancement complet : aucune page n'est rechargée au milieu d'une session. Cette règle évite que le transfert OTA concurrence les requêtes API et la synchronisation temps réel, particulièrement sur les connexions faibles.

- Android conserve son manifeste historique `/ota/latest.json` et son identifiant de compatibilité existant.
- iOS utilise `/ota/ios-latest.json` et un identifiant de compatibilité distinct.
- Les deux manifestes pointent vers le même bundle signé, dont le SHA-256 et la signature RSA sont vérifiés au téléchargement.

## Chromebook et Windows

- **Chromebook (PWA) :** Chrome vérifie le service worker à l'ouverture, au retour au premier plan et au rétablissement du réseau. Les nouveaux fichiers web sont téléchargés en arrière-plan et utilisés lors de la prochaine ouverture/actualisation de l'application.
- **Windows (Electron) :** l'application ouvre le service iFac hébergé. Les mises à jour du site sont donc disponibles au prochain démarrage ou rechargement de l'application. Une modification du conteneur Electron lui-même nécessite une nouvelle version installateur.
- Ces mécanismes mettent à jour la couche web. Ils ne mettent pas à jour le code natif ou le conteneur de bureau.

## Première installation OTA

Un APK ou une application iOS déjà installé ne peut recevoir l'OTA qu'après avoir été construit avec le plugin natif Live Update et la configuration de clé publique. Une mise à jour native initiale est donc nécessaire pour les installations antérieures qui ne contiennent pas ce plugin. Après cette première mise à jour, les modifications compatibles de l'interface (HTML, CSS, JavaScript et ressources web) peuvent être distribuées sans réinstallation.

## Sécurité et retour arrière

- Le SHA-256 du ZIP est vérifié au téléchargement.
- La signature RSA du bundle est validée par la clé publique intégrée à `capacitor.config.json`.
- La clé privée reste dans la variable Vercel sensible `OTA_SIGNING_PRIVATE_KEY`, cible Production uniquement. Elle n'est jamais stockée dans Git.
- Le manifeste est servi sans cache et les ZIP sont versionnés par commit.
- Un bundle qui ne confirme pas son démarrage dans le délai de sécurité revient au bundle natif de référence.

## Limites

OTA ne peut pas ajouter ou mettre à jour des plugins Capacitor, modifier le code Android/iOS natif, les permissions, les manifestes natifs ou la configuration de signature. Ces changements exigent toujours une nouvelle version native.

La constante de compatibilité doit être modifiée lorsqu'un changement natif rend les anciens bundles incompatibles. Les identifiants Android et iOS sont volontairement séparés pour empêcher qu'un bundle destiné à une plateforme soit envoyé à l'autre.

## Publication

Le build Vercel de production exécute `scripts/build-ota-release.mjs` après Vite. Les déploiements Preview ne publient jamais de manifeste OTA. Les applications Android et iOS vérifient les mises à jour au lancement et à la reprise, avec temporisation et nouvelles tentatives en cas de réseau indisponible.
