---
id: mise-a-jour
title: "Mise à jour"
sidebar_position: 7
---

# Mise à jour

## Toute mise à jour

1. [Sauvegardez](./sauvegarde) la base, et gardez une copie de `compose.yaml` et de `.env`.

2. Récupérez la nouvelle image avec son numéro de version : `docker pull ghcr.io/cunae-dev/kalende:1.0.0`. Ou construisez-la depuis les nouvelles sources : `docker build -t kalende:1.0.0 src`. Gardez l'ancienne image.

3. Mettez son nom dans `.env` (`KALENDE_IMAGE=ghcr.io/cunae-dev/kalende:1.0.0`), puis `docker compose up -d --wait`.

4. Vérifiez : `curl http://127.0.0.1:3000/api/health`, puis connectez-vous.

La nouvelle version met la base à jour à son démarrage, sans rien supprimer.

## Depuis la 0.4 {#depuis-04}

- **Rien à changer pour démarrer.** `KALENDE_MODE=selfhost` ou `service` reste accepté, avec un avertissement au journal ; le mode noté en base est renommé (`standalone`, `multi`). Remplacez la valeur quand vous voulez.

- Si vous reprenez le nouveau `compose.yaml`, il lit `KALENDE_MODE` dans `.env` : ajoutez-y la valeur de votre installation (`KALENDE_MODE=standalone` si c'était `selfhost`). Restez dans le même dossier : Compose nomme la base d'après lui.

- Nouveautés qui appellent l'extérieur depuis le serveur : taux de change et bibliothèque d'icônes. Coupez-les avec `KALENDE_RATES_URL=off` et `KALENDE_ICON_LIBRARY=off` si votre machine n'a pas accès à Internet.

- Les comptes existants n'ont pas encore de langue : l'écran suit celle de l'appareil, et leurs mails restent en français jusqu'à ce qu'ils en choisissent une dans Paramètres.

## Revenir en arrière {#retour}

Depuis la 0.5, chaque version modifie la base à son démarrage (migrations, toujours additives) : **une image d’avant refuse de redémarrer sur une base passée après elle** — une 0.6 sur une base en 0.7, une 0.5 sur une base en 0.6. Pour revenir :

1. Remettez l'ancienne image dans `.env` (`KALENDE_IMAGE=kalende:0.4.1`, par exemple), et l'ancien `compose.yaml` si vous l'aviez changé.

2. [Restaurez](./sauvegarde#restaurer) la sauvegarde faite avant la mise à jour. Ce qui a été saisi depuis est perdu.

## Depuis la 0.3 ou plus ancien

`KALENDE_MODE` est obligatoire au premier démarrage d'une base venue de la 0.3 : sans elle, Kalende refuse de démarrer et ne modifie rien. Une installation à un espace met `standalone` ; les comptes créés en 0.3 reçoivent un pseudo tiré de leur nom affiché, que [list-users](./commandes) affiche.

## Changer de version majeure de PostgreSQL

Une version majeure ne relit pas les fichiers de la précédente : on passe par une sauvegarde. Exemple de la 18 à la 19 :

1. Sauvegardez, puis `docker compose down` (sans `-v`). Gardez une copie de `compose.yaml`.

2. Dans `compose.yaml`, changez l'image `postgres:18-alpine` en `postgres:19-alpine` **et** le nom du volume aux deux endroits où il apparaît (`db-data` devient `db-data-19`) : l'ancien volume reste intact.

3. Démarrez la base neuve et restaurez, sans `dropdb` ni `createdb` :

   ```sh
   docker compose up -d --wait db
   docker compose exec -T db pg_restore -U kalende -d kalende < kalende-AAAA-MM-JJ.dump
   docker compose up -d --wait
   ```

4. Pour revenir en arrière, remettez la copie de `compose.yaml`. Une fois tout vérifié, supprimez l'ancien volume : `docker volume rm kalende_db-data`.
