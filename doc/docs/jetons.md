---
id: jetons
title: "Jetons pour l'API"
sidebar_position: 10
---

# Jetons pour l'API

Un **jeton personnel** permet à un script (tableur, domotique, sauvegarde…) de lire ou de modifier les données de votre espace avec l'[API](./api), sans votre mot de passe.

## Créer un jeton

Avec l'application (Paramètres), ou avec l'API depuis une session :

```sh
curl -X POST http://127.0.0.1:3000/api/v1/auth/tokens \
  -H "Authorization: Bearer $SESSION" -H 'content-type: application/json' \
  -d '{"name":"Script de suivi","scope":"read","expiresAt":"2027-12-31T23:59:59Z"}'
```

- `name` : pour le reconnaître dans la liste.
- `scope` : `read` (lecture seule) ou `write` (lecture et écriture des données de l'espace).
- `expiresAt` : facultatif ; après cette date, le jeton ne sert plus.

La réponse contient `token` (`kal_…`). **Il n'est montré qu'une seule fois** : Kalende n'en garde que l'empreinte et ne peut pas le retrouver. Copiez-le dans le script, comme un mot de passe. 20 jetons au plus par compte.

## L'utiliser

```sh
curl -H "Authorization: Bearer kal_…" http://127.0.0.1:3000/api/v1/commitments
```

Le jeton agit au nom de votre compte, sur votre espace seulement.

| Jeton | Permis | Refusé |
|---|---|---|
| `read` | toutes les lectures (`GET`) | toute écriture : 403 `token_read_only` |
| `write` | lectures et écritures des abonnements, revenus, listes, espace | — |
| les deux | `GET /auth/me` | gérer le compte, le mot de passe, les jetons, se déconnecter, ajouter ou modifier des membres : 403 `token_forbidden` |

## Le révoquer

Dans l'application, ou `DELETE /api/v1/auth/tokens/{id}` depuis une session : le jeton cesse aussitôt. `GET /api/v1/auth/tokens` liste vos jetons (nom, droits, création, expiration, dernière utilisation), jamais leur valeur.

Tous les jetons d'un compte sont aussi supprimés quand son mot de passe change (dans l'app, par « Mot de passe oublié » ou par mot de passe provisoire), quand il est désactivé (par un admin de l'espace ou par l'exploitant avec `user disable`), et par `sessions revoke` (voir [Commandes serveur](./commandes)). Réactiver le compte ne les rend pas : il faut en créer de nouveaux. Sur la démo, la création de jetons est refusée.
