---
id: sauvegarde
title: "Sauvegarde et restauration"
sidebar_position: 6
---

# Sauvegarde et restauration

Toutes les données, icônes comprises, sont dans PostgreSQL. Gardez aussi une copie de `.env`, à part et protégée : sans `KALENDE_SECRET`, les codes en cours ne sont plus valables, et sans `POSTGRES_PASSWORD` la base ne s'ouvre plus.

## Sauvegarder

Application en marche, depuis le dossier `kalende` :

```sh
docker compose exec -T db pg_dump -U kalende -Fc kalende > kalende-$(date +%F).dump
```

Programmez-la chaque jour (minuteur systemd ou cron), et copiez le fichier hors de la machine.

## Restaurer {#restaurer}

**La base actuelle est effacée.** Vérifiez d'abord que la copie existe et n'est pas vide (`ls -l kalende-*.dump`).

Sur une machine neuve, préparez d'abord un dossier `kalende` avec `compose.yaml`, `.env`, la sauvegarde, et l'image de `KALENDE_IMAGE` (`docker image ls kalende`).

```sh
docker compose up -d --wait db
docker compose stop kalende
docker compose exec db dropdb -U kalende kalende
docker compose exec db createdb -U kalende kalende
docker compose exec -T db pg_restore -U kalende -d kalende < kalende-AAAA-MM-JJ.dump
docker compose up -d --wait
```

La dernière commande doit rester `up` : elle crée le conteneur s'il manque, et le recrée avec l'image de `KALENDE_IMAGE` si vous l'avez changée.

Une sauvegarde jamais restaurée n'est pas vérifiée : essayez-la sur une autre machine.
