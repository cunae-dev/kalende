---
id: sauvegarde
title: "Backup and restore"
sidebar_position: 6
---

# Backup and restore

All data, icons included, is in PostgreSQL. Also keep a copy of `.env`, separate and protected: without `KALENDE_SECRET`, pending codes are no longer valid, and without `POSTGRES_PASSWORD` the database no longer opens.

## Back up

With the application running, from the `kalende` folder:

```sh
docker compose exec -T db pg_dump -U kalende -Fc kalende > kalende-$(date +%F).dump
```

Schedule it every day (systemd timer or cron), and copy the file off the machine.

## Restore {#restaurer}

**The current database is erased.** First check that the copy exists and is not empty (`ls -l kalende-*.dump`).

On a new machine, first prepare a `kalende` folder with `compose.yaml`, `.env`, the backup, and the `KALENDE_IMAGE` image (`docker image ls kalende`).

```sh
docker compose up -d --wait db
docker compose stop kalende
docker compose exec db dropdb -U kalende kalende
docker compose exec db createdb -U kalende kalende
docker compose exec -T db pg_restore -U kalende -d kalende < kalende-AAAA-MM-JJ.dump
docker compose up -d --wait
```

The last command must stay `up`: it creates the container if it is missing, and recreates it with the `KALENDE_IMAGE` image if you changed it.

A backup that has never been restored is not verified: try it on another machine.
