---
id: configuration
title: "Variables"
sidebar_position: 4
---

# Variables

Settings go in the `.env` file, next to `compose.yaml`; then run `docker compose up -d --wait` to apply them. This file contains secrets: `chmod 600 .env`, and never put it in a repository.

Any invalid value stops the start with a clear message, readable with `docker compose logs kalende`.

| Variable | Default | Purpose |
|---|---|---|
| `DATABASE_URL` | required (set by compose.yaml) | PostgreSQL address. Without it, Kalende refuses to start. |
| `POSTGRES_PASSWORD` | required (.env) | Database password, letters and digits only: it is reused as is in `DATABASE_URL`. |
| `KALENDE_IMAGE` | required (.env) | Image to run, with its version number (`ghcr.io/cunae-dev/kalende:1.0.0`). |
| `KALENDE_MODE` | `standalone` | `standalone` or `multi`, see [Modes](./modes). Old names accepted: `selfhost`, `service`. Required at the first start of a database coming from 0.3. |
| `KALENDE_SETUP_CODE` | generated and written to the log | `standalone`, empty database: code for the first launch, at least 16 characters. Ignored once an account exists. |
| `KALENDE_SIGNUP` | `closed` | `multi` only: `open` opens public sign-up (requires mail). `open` in `standalone` is refused at start. |
| `SMTP_HOST, SMTP_PORT, SMTP_SECURE, SMTP_USER, SMTP_PASSWORD, SMTP_FROM` | empty: no mail | Mail-sending server, see [Mail](./mails). |
| `KALENDE_PUBLIC_URL` | required with `SMTP_HOST` | Public web address, without a trailing slash (e.g. `https://kalende.exemple.org`): base of the links in mails. |
| `KALENDE_SECRET` | required with `SMTP_HOST` | At least 32 characters (`openssl rand -hex 32`). Protects the 6-digit codes. Keep it: changing it invalidates pending codes. |
| `TRUST_PROXY` | empty: disabled | Addresses or networks (CIDR) of trusted proxies, separated by commas. See [Access from other devices](./installation#acces). `true` and a hop count are refused. |
| `CORS_ORIGINS` | empty: disabled | Origins allowed to call the API from another address. For the mobile app: `https://localhost,capacitor://localhost`. `*` is refused. |
| `KALENDE_RATES_URL` | public Frankfurter service | Exchange rates for amounts in a currency other than the space's. The server downloads them at start and then every 12 hours, without sending any data. An address in the same format (self-hosted Frankfurter), or `off`: no call, only the space's currency is accepted. |
| `KALENDE_ICON_LIBRARY` | dashboard-icons, on GitHub | Subscription icon library. The search runs on the server; only the chosen icon is downloaded. A mirror address (ending with `/`), or `off`: disabled. |
| `KALENDE_ICON_MAX_BYTES` | `1048576` (1 MB) | Maximum size of an icon, 10,485,760 at most. |
| `KALENDE_DEMO` | `off` | `on`: public demo instance, on a database of its own. Public account, fictitious data, reset by `demo-reset`. Refused on a database that already has accounts. |
| `LOG_LEVEL` | `info` | Log level: `fatal`, `error`, `warn`, `info`, `debug`, `trace`. `debug` adds the code and fields of each refusal, without any entered value. For a reported error, look for its identifier (shown by the application, `X-Request-Id` header): `docker compose logs kalende \| grep <identifiant>`. |
| `HOST, PORT, WEB_DIR` | set in the image | Listening address and port, web folder. Nothing to change with the image. |

## Outgoing calls

Kalende calls no outside service from the browser. The server itself only calls: the exchange-rate service (twice a day, without any space data), the icon library (only the icon chosen by a member) and the SMTP server. The first two are turned off with `off`.
