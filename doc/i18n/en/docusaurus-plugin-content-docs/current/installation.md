---
id: installation
title: "Installation"
sidebar_position: 2
---

# Installation

This guide creates an empty installation in `standalone` mode (one space), reachable on the machine itself. Run the commands in a terminal, on the machine that hosts Kalende.

## 1. Get the sources and the image {#image}

The Kalende source code is published on [GitHub](https://github.com/cunae-dev/kalende), and its image on `ghcr.io/cunae-dev/kalende`. Put the Kalende 1.1.0 sources in a `src` folder, inside a dedicated `kalende` folder. Keep that name: Docker Compose names the database and the network after the folder (`kalende_db-data`, `kalende_default`), and the rest of this guide refers to them.

```sh
mkdir -p ~/kalende && cd ~/kalende
git clone --depth 1 --branch v1.1.0 https://github.com/cunae-dev/kalende src
docker pull ghcr.io/cunae-dev/kalende:1.1.0
```

To build the image yourself instead, from the sources: `docker build -t kalende:1.1.0 src` (a few minutes), then set `KALENDE_IMAGE=kalende:1.1.0` in `.env`. Either way, keep the version number in the image name: at the next update, the old one will still be available to roll back.

## 2. Prepare the settings

```sh
cp src/deploy/selfhost/compose.yaml compose.yaml
cp src/deploy/selfhost/.env.example .env
chmod 600 .env
```

Both files are also here: [compose.yaml](pathname:///fichiers/compose.yaml) and [env.example](pathname:///fichiers/env.example) (to rename as `.env`).

In `.env`, set at least `POSTGRES_PASSWORD`, using letters and digits only. For example:

```sh
sed -i "s/^POSTGRES_PASSWORD=.*/POSTGRES_PASSWORD=$(openssl rand -hex 16)/" .env
```

`KALENDE_IMAGE=ghcr.io/cunae-dev/kalende:1.1.0` and `KALENDE_MODE=standalone` are already there. The other variables are described in [Variables](./configuration).

## 3. Start

```sh
docker compose up -d --wait
```

The command returns once the application responds, usually in less than a minute. The first time, Docker also downloads the PostgreSQL image: allow a few more minutes. Check:

```sh
curl http://127.0.0.1:3000/api/health
# {"status":"ok"}
```

## 4. Read the setup code

```sh
docker compose logs kalende | grep "installation :"
```

The code, four groups of four characters, proves that you control the server. It changes at every start as long as no account exists; you can set it in advance with `KALENDE_SETUP_CODE`.

## 5. Create the first account

Open `http://127.0.0.1:3000` in a browser, on the machine itself. The screen uses the browser's language if Kalende knows it, otherwise English. Enter the code, then your username, your password (at least 12 characters), the space's name, its currency and its time zone. You are the space's admin. The email address is optional; if mail is set up, a confirmation link is sent to it right away.

The space starts with its categories and income types, but **without any payment method**: add the ones you use (card, direct debit, transfer…) from the subscription form or from Settings. A debit on a specific card is simply given a name, for example “BNP Visa perso”; no card number is asked for or stored.

After that, nobody can sign up on their own: the admin adds members in Settings, with a temporary password shown only once, or by invitation if mail is set up.

## 6. Access from other devices {#acces}

Kalende only listens on the machine (`127.0.0.1:3000`). To open it elsewhere, put in front of it a proxy that provides HTTPS and forwards to `127.0.0.1:3000`. Do not publish port 3000 in plain text: passwords would travel unencrypted.

Then set the proxy's network in `TRUST_PROXY`, otherwise all devices share the same limit on login attempts. With a proxy on the same machine, it is the project's Docker network:

```sh
docker network inspect kalende_default --format '{{(index .IPAM.Config 0).Subnet}}'
```

Put the result in `.env` (`TRUST_PROXY=…`), then run `docker compose up -d --wait`. For the mobile app, add `CORS_ORIGINS=https://localhost,capacitor://localhost`.

## What next

- [Schedule a backup](./sauvegarde), and try restoring it.

- [Set up mail](./mails) if you want invitations and password recovery.

- For several spaces, read [Modes](./modes) first.
