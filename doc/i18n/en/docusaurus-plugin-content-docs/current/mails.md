---
id: mails
title: "Mail (SMTP)"
sidebar_position: 5
---

# Mail (SMTP)

In `standalone`, mail is optional: without it, the admin adds each member with a temporary password, shown only once, which the person replaces at their first login. In `multi`, it is needed in practice (see [Modes](./modes#multi)).

## What mail enables

- inviting a member with a link (valid for 72 hours);

- forgotten password (link or code to enter in the app, valid for 30 minutes);

- confirming an email address, then logging in with it in `standalone`;

- public sign-up in `multi` (6-digit code and link).

Mails are sent in the account's language (French or English). A given address receives at most 3 mails per hour.

## Setting up

Any provider works. In `.env`:

```sh
SMTP_HOST=smtp.exemple.org
SMTP_PORT=587
SMTP_SECURE=starttls
SMTP_USER=identifiant
SMTP_PASSWORD=mot-de-passe-du-fournisseur
SMTP_FROM=Kalende <kalende@exemple.org>
KALENDE_PUBLIC_URL=https://kalende.exemple.org
KALENDE_SECRET=   # openssl rand -hex 32
```

`SMTP_SECURE=tls` is for providers that require TLS from the start of the connection (port 465). `KALENDE_PUBLIC_URL` is the address at which members open Kalende: the links in mails lead there. Then:

```sh
docker compose up -d --wait
```

If a setting is missing, Kalende refuses to start and says which one. A sending failure is written to the log, without address or content.

So that mails do not land in spam, the sender must be authorized by your provider: SPF and DKIM records for your domain, following its instructions.
