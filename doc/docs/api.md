---
id: api
title: "API"
sidebar_position: 9
---

# API

Le web et l'app mobile utilisent la même API HTTP, en JSON. Son contrat complet est dans [openapi.yaml](pathname:///openapi.yaml) (OpenAPI 3.1), à ouvrir dans n'importe quel lecteur OpenAPI.

## Principes

- **Adresse** : `/api/v1` sur l'adresse de l'instance (ex. `http://127.0.0.1:3000/api/v1`). `GET /api/health` dit si le serveur répond ; `GET /api/ready` dit si le serveur **et la base** répondent (503 sinon), pour la supervision.

- **Connexion** : `POST /api/v1/auth/login` avec `identifier` (pseudo ou adresse) et `password` renvoie un jeton, à joindre ensuite dans l'en-tête `Authorization: Bearer <jeton>`. Une session dure 30 jours ; `POST /auth/logout` la ferme.

- **Espace** : chaque requête porte sur l'espace du compte connecté, jamais un autre.
- **Scripts** : un [jeton personnel](./jetons) (`kal_…`) remplace la connexion, en lecture seule ou en lecture-écriture, révocable à tout moment.

- **Montants** : toujours en centimes entiers (`amountCents`). Dates civiles `AAAA-MM-JJ`.

- **Erreurs** : format `application/problem+json`, avec un `code` stable (ex. `invalid_credentials`) et, pour une saisie refusée (422), une liste `errors` de champs avec leur propre `code`.
- **Identifiant de requête** : chaque réponse porte `X-Request-Id`, repris dans `requestId` des erreurs. Donnez-le pour signaler un problème.

- **Limites** : 10 essais par minute et par client sur les routes de connexion et d'inscription.

## Exemple

```sh
curl http://127.0.0.1:3000/api/v1/meta
TOKEN=$(curl -s -X POST http://127.0.0.1:3000/api/v1/auth/login \
  -H 'content-type: application/json' \
  -d '{"identifier":"pseudo","password":"votre mot de passe"}' | sed 's/.*"token":"\([^"]*\)".*/\1/')
curl -H "Authorization: Bearer $TOKEN" http://127.0.0.1:3000/api/v1/commitments
```

## Routes

| Sujet | Routes |
|---|---|
| Instance | `GET /meta` (public : version, mode, inscription, mails, démo) |
| Premier lancement | `POST /setup` (`standalone`, base vide, avec le code) |
| Inscription (`multi`) | `POST /auth/signup`, `POST /auth/verify`, `POST /auth/verify/resend` |
| Session et compte | `POST /auth/login`, `POST /auth/logout`, `GET` et `PATCH /auth/me`, `DELETE /auth/me` (supprimer son compte), `PUT /auth/password`, `POST /auth/email/verification`, `POST /auth/password/forgot`, `POST /auth/password/reset` |
| Membres (admin) | `GET` et `POST /users`, `PATCH /users/{id}`, `POST /users/{id}/temporary-password` |
| Espace | `GET` et `PATCH /household` (nom, devise, fuseau, limite du mois), `POST /household/purge` (admin : vider les données financières) |
| Listes | `/references/{kind}` : catégories, moyens de paiement, types de revenu |
| Abonnements | `/commitments`, `/commitments/{id}`, icône : `/commitments/{id}/icon`, bibliothèque : `GET /icon-library`, aperçu : `GET /icon-library/{name}/preview`, `PUT /commitments/{id}/icon/library` |
| Revenus | `/incomes`, `/incomes/{id}` |
| Changements de prix | `/entries/{id}/revisions`, `/entries/{id}/revisions/{revisionId}` |
| Calendrier et totaux | `GET /occurrences` (731 jours au plus), `GET /stats/monthly` (60 mois au plus), `GET /stats/annual`, `GET /currencies` |
| Export | `GET /export/entries.csv` : abonnements et revenus de l'espace en CSV (`?separator=comma` pour le format anglo-saxon), avec la colonne Périmètre (Pro/Perso) |

`GET /stats/annual?year=AAAA` (depuis la 0.6) : totaux de l'année, par catégorie et par mois, et ceux de l'année précédente.

Depuis la 0.9, ajoutez `&scope=personal` ou `&scope=professional` pour filtrer les totaux, les catégories, les douze mois, l’année précédente et les indicateurs de change. Sans `scope`, le bilan couvre tout l'espace. Avec un filtre, les montants du périmètre exclu valent zéro dans `byScope`. Si l’option pro/perso de l'espace est désactivée, une requête filtrée renvoie HTTP 422 (`validation_failed`, champ `scope`, code `scope_disabled`).

`GET /icon-library/{name}/preview` (depuis la 0.7) : l'image d'une icône de la bibliothèque, avec un nom rendu par `GET /icon-library` seulement. Route publique, sans jeton : le web peut la mettre directement dans le `src` d'une `<img>`. Un nom inconnu répond 404 ; l'image est gardée en cache par le serveur et par le navigateur.

`POST /household/purge` (admin) vide les données financières de l'espace : abonnements, revenus, révisions, icônes, catégories, moyens de paiement et types de revenu. L'espace, ses réglages et ses comptes restent. Le corps doit porter `confirm` avec le nom exact de l'espace et `password` avec le mot de passe de l'admin.

`DELETE /auth/me` supprime son propre compte avec son mot de passe. Les revenus dont le compte est le bénéficiaire partent avec lui ; le dernier membre emporte l'espace. Un admin qui n'est pas le dernier membre doit laisser un autre admin actif, ou demander `deleteHousehold` pour supprimer aussi l'espace. Ni la purge ni la suppression de compte ne sont accessibles avec un jeton d'API.

Option **pro/perso** (#105) : `PATCH /household { proEnabled: true }` (admin) active le marqueur `professional` sur les abonnements et les revenus. La limite mensuelle ne porte alors que sur le perso, et `/stats/monthly` comme `/stats/annual` ajoutent `byScope` avec les totaux perso et pro. Désactiver l'option conserve les marqueurs. L'export CSV n'ajoute la colonne Périmètre que si l'option est active.

Pour réinitialiser un mot de passe, envoyez à `POST /auth/password/reset` le nouveau mot de passe avec le jeton du lien, ou avec l’identifiant de connexion et le code à six chiffres du mail. Le lien et le code expirent au bout de 30 minutes et sont invalidés ensemble dès le premier usage réussi. Après cinq codes erronés, seul le lien reste utilisable.

## Notifications par webhook {#webhook}

Un administrateur connecté peut configurer un webhook par espace. Les jetons d’API et le mode démo sont refusés (`403`).

| Route | Effet |
|---|---|
| `GET /notifications/webhook` | Configuration ou `null`. `hasSecret` indique si une signature est configurée. |
| `PUT /notifications/webhook` | Enregistre `url`, `active`, `events: { dueSoon, limitExceeded }` et éventuellement `secret`. Omettez `secret` pour le conserver, envoyez `null` pour le retirer. |
| `DELETE /notifications/webhook` | Retire le webhook (`204`). |
| `POST /notifications/webhook/test` | Envoie `test`, même si le webhook est inactif. Renvoie `{ ok, status, durationMs }` sans le corps du récepteur. `status` vaut `null` sans réponse HTTP exploitable. Trois essais par minute glissante par espace (`429` ensuite). |

Utilisez une URL HTTPS sur le port 443, sans identifiants ni fragment, de 2 048 caractères au plus. Kalende vérifie la destination avant l’enregistrement et avant chaque envoi. Le délai réseau est de cinq secondes, redirections comprises dans les échecs. Si vous hébergez un espace en mode `standalone`, `KALENDE_WEBHOOK_ALLOW_PRIVATE=on` autorise les adresses de réseau local RFC 1918 et IPv6 ULA. Le certificat HTTPS doit être valide. Le mode `multi` refuse toujours ces adresses.

Le récepteur reçoit un POST JSON avec `event`, `version`, `household: { name }`, `month` (AAAA-MM), `due` et `sentAt` (UTC). Chaque échéance contient `name`, `date`, `amountCents` et `currency` dans la devise de l'espace. Les montants sans taux de change sont exclus. `dueSoon` regroupe à 09:00 heure de l'espace les dépenses d’aujourd’hui jusqu’à J+3 inclus. `limitExceeded` est émis une seule fois par mois lorsque la prévision des dépenses dépasse strictement la limite. Il ajoute `totals: { expenseCents, limitCents }`. Si l’option pro/perso est active, la limite s’applique aux dépenses personnelles.

Le secret est chiffré en base et absent des réponses de l’API. Pour le configurer, fixez `KALENDE_SECRET` (au moins 32 caractères) sur le serveur, même sans SMTP. Si vous changez cette clé, ressaisissez le secret du webhook. Vérifiez `X-Kalende-Signature: t=<timestamp>,v1=<signature>` en calculant le HMAC-SHA256 hexadécimal de `t + "." + corps HTTP brut` avec le secret partagé. `t` est un timestamp Unix en secondes. Les en-têtes `X-Kalende-Event` et `User-Agent: Kalende/<version>` accompagnent chaque appel.

Un code 2xx confirme la livraison. En cas d’échec, un événement planifié est retenté après 5 puis 30 minutes à partir du premier essai, puis abandonné. Dédupliquez les tentatives avec `Idempotency-Key`, identique pour un événement, si votre récepteur exécute une action. Le test manuel ne fait qu’une tentative.
