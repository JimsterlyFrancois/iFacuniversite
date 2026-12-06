# iFac — correspondance des espaces et des routes API

## Objectif

Éviter qu'un compte arrive dans le mauvais espace et vérifier que les appels de chaque interface aboutissent à une route serveur existante et protégée.

## Routage des espaces

| Rôle autorisé | Interface ouverte | Famille de routes API |
|---|---|---|
| Administrateur général (`admin`, `admin_general`) | `GeneralAdminShell` | `/general-admin/*` |
| Responsable d’université | `UniversityAdminShell` | `/university-admin/*` |
| Responsable de faculté | `FacultyManagerShell` | `/faculty-manager/*` |
| Responsable de programme | `ProgramManagerShell` | `/program-manager/*` |
| Professeur | `ProfessorShell` | `/professor/*`, `/class-documents`, `/notifications` |
| Étudiant et délégué | `StudentShell` | `/notes`, `/documents`, `/announcements`, `/class-documents`, `/messages`, `/notifications` |

Les appels API utilisent le préfixe commun `/api/v1` via `apiBase.js`. Les routes de téléchargement explicitement préfixées par `/api/v1` sont conservées sans duplication.

## Contrôles ajoutés

- Les rôles de compte sont normalisés et limités aux rôles reconnus.
- Un espace sélectionné n'est accepté que s'il figure dans les espaces autorisés du compte.
- Les alias `admin` et `admin_general` conduisent au même espace d'administration générale lorsqu'une nomination générale est présente.
- Un rôle inconnu ne retombe plus automatiquement sur l'espace étudiant : l'accès est bloqué et un message explicite est affiché.
- Des tests unitaires couvrent la correspondance rôle/espace, les rôles inconnus, les comptes en attente et le changement d'espace autorisé.

## Vérification des chemins API

Les chemins utilisés par les six interfaces ont été comparés aux routes déclarées dans `server/index.js` et les routeurs spécialisés. Les familles d'API correspondantes existent. Les chemins composés dynamiquement (identifiants, suffixes `/status`, `/enable` et `/disable`) doivent être vérifiés avec leur valeur finale ; ils ne sont pas des routes autonomes.

## Autorisations côté serveur

Le choix d'une interface dans le navigateur ne donne aucun droit supplémentaire. Les routeurs serveur conservent leurs contrôles :
- administration générale : contrôle administrateur général ;
- université : nomination active et périmètre universitaire ;
- faculté : nomination active et périmètre facultaire ;
- programme : nomination active et périmètre de programme ;
- professeur : affectations et rôle actif ;
- étudiant/délégué : session authentifiée et périmètre académique pour les documents et groupes.

## Limites de cette vérification

Cette vérification statique ne remplace pas les tests HTTP avec des comptes réels de chaque rôle. Les réponses 401/403, les périmètres multi-universités et les téléchargements doivent encore être testés en environnement d'intégration. Aucun compte, donnée, publication ou historique n'a été modifié.
