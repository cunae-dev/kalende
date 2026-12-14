---
id: mise-a-jour
title: "Updating"
sidebar_position: 7
---

# Updating

## Any update

1. [Back up](./sauvegarde) the database, and keep a copy of `compose.yaml` and `.env`.

2. Get the new image with its version number: `docker pull ghcr.io/cunae-dev/kalende:1.1.0`. Or build it from the new sources: `docker build -t kalende:1.1.0 src`. Keep the old image.

3. Put its name in `.env` (`KALENDE_IMAGE=ghcr.io/cunae-dev/kalende:1.1.0`), then run `docker compose up -d --wait`.

4. Check: `curl http://127.0.0.1:3000/api/health`, then log in.

The new version updates the database when it starts, without deleting anything.

## From 0.4 {#depuis-04}

- **Nothing to change to start.** `KALENDE_MODE=selfhost` or `service` is still accepted, with a warning in the log; the mode recorded in the database is renamed (`standalone`, `multi`). Replace the value whenever you like.

- If you take the new `compose.yaml`, it reads `KALENDE_MODE` from `.env`: add your installation's value there (`KALENDE_MODE=standalone` if it was `selfhost`). Stay in the same folder: Compose names the database after it.

- New features that call outside from the server: exchange rates and the icon library. Turn them off with `KALENDE_RATES_URL=off` and `KALENDE_ICON_LIBRARY=off` if your machine has no Internet access.

- Existing accounts do not have a language yet: the screen follows the device's, and their mails stay in French until they choose one in Settings.

## Rolling back {#retour}

Since 0.5, each version changes the database when it starts (migrations, always additive): **an older image refuses to restart on a database that has moved past it**, such as a 0.6 on a 0.7 database, or a 0.5 on a 0.6 database. To roll back:

1. Put the old image back in `.env` (`KALENDE_IMAGE=kalende:0.4.1`, for example), and the old `compose.yaml` if you had changed it.

2. [Restore](./sauvegarde#restaurer) the backup made before the update. Anything entered since then is lost.

## From 0.3 or older

`KALENDE_MODE` is required at the first start of a database coming from 0.3: without it, Kalende refuses to start and changes nothing. A one-space installation sets `standalone`; accounts created in 0.3 get a username taken from their display name, which [list-users](./commandes) shows.

## Changing PostgreSQL major version

A major version does not read the files of the previous one: you go through a backup. Example from 18 to 19:

1. Back up, then `docker compose down` (without `-v`). Keep a copy of `compose.yaml`.

2. In `compose.yaml`, change the image `postgres:18-alpine` to `postgres:19-alpine` **and** the volume name in both places where it appears (`db-data` becomes `db-data-19`): the old volume stays intact.

3. Start the new database and restore, without `dropdb` or `createdb`:

   ```sh
   docker compose up -d --wait db
   docker compose exec -T db pg_restore -U kalende -d kalende < kalende-AAAA-MM-JJ.dump
   docker compose up -d --wait
   ```

4. To roll back, put the copy of `compose.yaml` back. Once everything is checked, delete the old volume: `docker volume rm kalende_db-data`.
