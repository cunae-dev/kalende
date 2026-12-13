---
id: jetons
title: "API tokens"
sidebar_position: 10
---

# API tokens

A **personal token** lets a script (spreadsheet, home automation, backup…) read or change your space's data with the [API](./api), without your password.

## Create a token

With the application (Settings), or with the API from a session:

```sh
curl -X POST http://127.0.0.1:3000/api/v1/auth/tokens \
  -H "Authorization: Bearer $SESSION" -H 'content-type: application/json' \
  -d '{"name":"Script de suivi","scope":"read","expiresAt":"2027-12-31T23:59:59Z"}'
```

- `name`: to recognize it in the list.
- `scope`: `read` (read-only) or `write` (reading and writing the space's data).
- `expiresAt`: optional; after this date, the token no longer works.

The response contains `token` (`kal_…`). **It is shown only once**: Kalende only keeps its fingerprint and cannot find it again. Copy it into the script, like a password. 20 tokens at most per account.

## Use it

```sh
curl -H "Authorization: Bearer kal_…" http://127.0.0.1:3000/api/v1/commitments
```

The token acts on behalf of your account, on your space only.

| Token | Allowed | Refused |
|---|---|---|
| `read` | all reads (`GET`) | any write: 403 `token_read_only` |
| `write` | reads and writes of subscriptions, income, lists, space | — |
| both | `GET /auth/me` | managing the account, the password, the tokens, logging out, adding or changing members: 403 `token_forbidden` |

## Revoke it

In the application, or `DELETE /api/v1/auth/tokens/{id}` from a session: the token stops at once. `GET /api/v1/auth/tokens` lists your tokens (name, rights, creation, expiry, last use), never their value.

All of an account's tokens are also deleted when its password changes (in the app, through “Forgot your password?” or with a temporary password), when it is disabled (by a space admin or by the operator with `user disable`), and by `sessions revoke` (see [Server commands](./commandes)). Re-enabling the account does not bring them back: new ones must be created. On the demo, creating tokens is refused.
