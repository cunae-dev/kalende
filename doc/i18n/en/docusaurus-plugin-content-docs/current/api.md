---
id: api
title: "API"
sidebar_position: 9
---

# API

The web app and the mobile app use the same HTTP API, in JSON. Its full contract is in [openapi.yaml](pathname:///openapi.yaml) (OpenAPI 3.1), to open in any OpenAPI viewer.

## Principles

- **Address**: `/api/v1` on the instance's address (e.g. `http://127.0.0.1:3000/api/v1`). `GET /api/health` says whether the server responds; `GET /api/ready` says whether the server **and the database** respond (503 otherwise), for monitoring.

- **Login**: `POST /api/v1/auth/login` with `identifier` (username or email address) and `password` returns a token, to send afterwards in the `Authorization: Bearer <jeton>` header. A session lasts 30 days; `POST /auth/logout` closes it.

- **Space**: each request applies to the logged-in account's space, never another one.
- **Scripts**: a [personal token](./jetons) (`kal_…`) replaces the login, read-only or read-write, revocable at any time.

- **Amounts**: always in whole cents (`amountCents`). Calendar dates `AAAA-MM-JJ`.

- **Errors**: `application/problem+json` format, with a stable `code` (e.g. `invalid_credentials`) and, for a refused input (422), an `errors` list of fields with their own `code`.
- **Request identifier**: each response carries `X-Request-Id`, repeated in the `requestId` of errors. Give it when reporting a problem.

- **Limits**: 10 attempts per minute and per client on the login and sign-up routes.

## Example

```sh
curl http://127.0.0.1:3000/api/v1/meta
TOKEN=$(curl -s -X POST http://127.0.0.1:3000/api/v1/auth/login \
  -H 'content-type: application/json' \
  -d '{"identifier":"pseudo","password":"ton mot de passe"}' | sed 's/.*"token":"\([^"]*\)".*/\1/')
curl -H "Authorization: Bearer $TOKEN" http://127.0.0.1:3000/api/v1/commitments
```

## Routes

| Topic | Routes |
|---|---|
| Instance | `GET /meta` (public: version, mode, sign-up, mail, demo) |
| First launch | `POST /setup` (`standalone`, empty database, with the code) |
| Sign-up (`multi`) | `POST /auth/signup`, `POST /auth/verify`, `POST /auth/verify/resend` |
| Session and account | `POST /auth/login`, `POST /auth/logout`, `GET` and `PATCH /auth/me`, `DELETE /auth/me` (delete your account), `PUT /auth/password`, `POST /auth/email/verification`, `POST /auth/password/forgot`, `POST /auth/password/reset` |
| Members (admin) | `GET` and `POST /users`, `PATCH /users/{id}`, `POST /users/{id}/temporary-password` |
| Space | `GET` and `PATCH /household` (name, currency, time zone, monthly limit), `POST /household/purge` (admin: empty the financial data) |
| Lists | `/references/{kind}`: categories, payment methods, income types |
| Subscriptions | `/commitments`, `/commitments/{id}`, icon: `/commitments/{id}/icon`, library: `GET /icon-library`, preview: `GET /icon-library/{name}/preview`, `PUT /commitments/{id}/icon/library` |
| Income | `/incomes`, `/incomes/{id}` |
| Price changes | `/entries/{id}/revisions`, `/entries/{id}/revisions/{revisionId}` |
| Calendar and totals | `GET /occurrences` (731 days at most), `GET /stats/monthly` (60 months at most), `GET /stats/annual`, `GET /currencies` |
| Export | `GET /export/entries.csv`: the space's subscriptions and income as CSV (`?separator=comma` for the English-speaking format), with the Périmètre (Pro/Perso) column |

`GET /stats/annual?year=AAAA` (since 0.6): totals for the year, by category and by month, and those of the previous year.

Since 0.9, add `&scope=personal` or `&scope=professional` to filter totals, categories, all twelve months, the previous year, and exchange-rate indicators. Omit `scope` to include the whole space. When filtering, amounts for the excluded scope are zero in `byScope`. If the space’s pro/personal option is disabled, a filtered request returns HTTP 422 (`validation_failed`, field `scope`, code `scope_disabled`).

`GET /icon-library/{name}/preview` (since 0.7): the image of an icon from the library, with a name returned by `GET /icon-library` only. Public route, without a token: the web app can put it directly in the `src` of an `<img>`. An unknown name returns 404; the image is cached by the server and by the browser.

`POST /household/purge` (admin) empties the space's financial data: subscriptions, income, revisions, icons, categories, payment methods and income types. The space, its settings and its accounts remain. The body must carry `confirm` with the exact name of the space and `password` with the admin's password.

`DELETE /auth/me` deletes your own account with your password. Income for which the account is the beneficiary goes with it; the last member takes the space with them. An admin who is not the last member must leave another active admin, or ask for `deleteHousehold` to delete the space as well. Neither the purge nor account deletion is available with an API token.

**Pro/perso** option (#105): `PATCH /household { proEnabled: true }` (admin) enables the `professional` marker on subscriptions and income. The monthly limit then applies only to personal items, and both `/stats/monthly` and `/stats/annual` add `byScope` with the personal and pro totals. Disabling the option keeps the markers. The CSV export adds the Périmètre column only if the option is enabled.

To reset a password, send the new password to `POST /auth/password/reset` with the link token, or with the sign-in identifier and the six-digit code from the email. The link and code expire after 30 minutes and are invalidated together after the first successful use. After five incorrect code attempts, the link is still usable.

## Webhook notifications {#webhook}

A signed-in administrator can configure one webhook per space. API tokens and demo mode are rejected (`403`).

| Route | Effect |
|---|---|
| `GET /notifications/webhook` | Returns the configuration, or `null`. `hasSecret` indicates whether signing is configured. |
| `PUT /notifications/webhook` | Saves `url`, `active`, `events: { dueSoon, limitExceeded }` and optionally `secret`. Omit `secret` to keep it, or send `null` to clear it. |
| `DELETE /notifications/webhook` | Removes the webhook (`204`). |
| `POST /notifications/webhook/test` | Sends `test`, even when inactive. Returns `{ ok, status, durationMs }` without the receiver’s body. `status` is `null` when no usable HTTP response was received. Three tests per rolling minute per space (`429` thereafter). |

Use an HTTPS URL on port 443, with no credentials or fragment and at most 2,048 characters. Kalende checks the destination before saving and before each send. The network deadline is five seconds. Redirects count as failures. For a self-hosted space in `standalone` mode, `KALENDE_WEBHOOK_ALLOW_PRIVATE=on` allows RFC 1918 and IPv6 ULA addresses on your local network. A valid HTTPS certificate is required. `multi` mode always rejects these addresses.

The receiver gets a JSON POST with `event`, `version`, `household: { name }`, `month` (YYYY-MM), `due`, and `sentAt` (UTC). Each due item contains `name`, `date`, `amountCents`, and the space’s `currency`. Amounts with no available exchange rate are skipped. At 09:00 in the space’s time zone, `dueSoon` groups expenses due from today through three days ahead. `limitExceeded` is sent once a month when forecast expenses exceed the limit. It includes `totals: { expenseCents, limitCents }`. With professional/personal mode enabled, the limit applies to personal expenses.

The secret is encrypted at rest and omitted from API responses. To configure one, set `KALENDE_SECRET` (at least 32 characters) on the server, even without SMTP. If that key changes, enter the webhook secret again. To verify `X-Kalende-Signature: t=<timestamp>,v1=<signature>`, compute the hex HMAC-SHA256 of `t + "." + raw HTTP body` with the shared secret. `t` is a Unix timestamp in seconds. Every request carries `X-Kalende-Event` and `User-Agent: Kalende/<version>`.

A 2xx status confirms delivery. After a failure, scheduled events retry at 5 and 30 minutes from the first attempt, then stop. Receivers that perform an action can deduplicate attempts using `Idempotency-Key`, which is stable for an event. A manual test makes one attempt.
