---
id: installation
title: "Installation"
sidebar_position: 2
---

# Installation

Ce guide crée une installation vide en mode `standalone` (un espace), accessible sur la machine elle-même. Les commandes sont à lancer dans un terminal, sur la machine qui héberge Kalende.

## 1. Récupérer les sources et l'image {#image}

Le code source de Kalende est publié sur [GitHub](https://github.com/cunae-dev/kalende), et son image sur `ghcr.io/cunae-dev/kalende`. Placez les sources de Kalende 1.1.0 dans un dossier `src`, à l'intérieur d'un dossier `kalende` dédié. Gardez ce nom : Docker Compose nomme la base et le réseau d'après le dossier (`kalende_db-data`, `kalende_default`), et la suite du guide les cite.

```sh
mkdir -p ~/kalende && cd ~/kalende
git clone --depth 1 --branch v1.1.0 https://github.com/cunae-dev/kalende src
docker pull ghcr.io/cunae-dev/kalende:1.1.0
```

Pour construire l'image vous-même à la place, depuis les sources : `docker build -t kalende:1.1.0 src` (quelques minutes), puis mettez `KALENDE_IMAGE=kalende:1.1.0` dans `.env`. Dans les deux cas, gardez le numéro de version dans le nom de l'image : à la prochaine mise à jour, l'ancienne restera disponible pour revenir en arrière.

## 2. Préparer les réglages

```sh
cp src/deploy/selfhost/compose.yaml compose.yaml
cp src/deploy/selfhost/.env.example .env
chmod 600 .env
```

Ces deux fichiers sont aussi ici : [compose.yaml](pathname:///fichiers/compose.yaml) et [env.example](pathname:///fichiers/env.example) (à renommer en `.env`).

Dans `.env`, renseignez au moins `POSTGRES_PASSWORD`, en lettres et chiffres seulement. Par exemple :

```sh
sed -i "s/^POSTGRES_PASSWORD=.*/POSTGRES_PASSWORD=$(openssl rand -hex 16)/" .env
```

`KALENDE_IMAGE=ghcr.io/cunae-dev/kalende:1.1.0` et `KALENDE_MODE=standalone` y sont déjà. Les autres variables sont décrites dans [Variables](./configuration).

## 3. Démarrer

```sh
docker compose up -d --wait
```

La commande rend la main quand l'application répond, en moins d'une minute en général. La première fois, Docker télécharge aussi l'image de PostgreSQL : comptez quelques minutes de plus. Vérifiez :

```sh
curl http://127.0.0.1:3000/api/health
# {"status":"ok"}
```

## 4. Lire le code d'installation

```sh
docker compose logs kalende | grep "installation :"
```

Le code, en quatre groupes de quatre caractères, prouve que vous avez la main sur le serveur. Il change à chaque démarrage tant qu'aucun compte n'existe ; vous pouvez le fixer d'avance avec `KALENDE_SETUP_CODE`.

## 5. Créer le premier compte

Ouvrez `http://127.0.0.1:3000` dans un navigateur, sur la machine elle-même. L'écran est dans la langue du navigateur si Kalende la connaît, sinon en anglais. Saisissez le code, puis votre pseudo, votre mot de passe (12 caractères au moins), le nom de l'espace, sa devise et son fuseau horaire. Vous êtes l'admin de l'espace. L'adresse mail est facultative ; si les mails sont réglés, un lien de confirmation y part aussitôt.

L'espace démarre avec ses catégories et ses types de revenu, mais **sans moyen de paiement** : ajoutez ceux que vous utilisez (carte, prélèvement, virement…) depuis le formulaire d'abonnement ou les Paramètres. Un prélèvement sur une carte précise se nomme simplement, par exemple « BNP Visa perso » ; aucun numéro de carte n'est demandé ni stocké.

Ensuite, personne ne peut s'inscrire seul : l'admin ajoute les membres dans Paramètres, avec un mot de passe provisoire affiché une seule fois, ou par invitation si les mails sont réglés.

## 6. Accès depuis d'autres appareils {#acces}

Kalende n'écoute que sur la machine (`127.0.0.1:3000`). Pour l'ouvrir ailleurs, placez devant un proxy qui fournit HTTPS et renvoie vers `127.0.0.1:3000`. Ne publiez pas le port 3000 en clair : les mots de passe passeraient sans chiffrement.

Indiquez ensuite le réseau du proxy dans `TRUST_PROXY`, sinon tous les appareils partagent la même limite d'essais de connexion. Avec un proxy sur la même machine, c'est le réseau Docker du projet :

```sh
docker network inspect kalende_default --format '{{(index .IPAM.Config 0).Subnet}}'
```

Mettez le résultat dans `.env` (`TRUST_PROXY=…`), puis `docker compose up -d --wait`. Pour l'app mobile, ajoutez `CORS_ORIGINS=https://localhost,capacitor://localhost`.

## Et ensuite

- [Programmez une sauvegarde](./sauvegarde), et essayez de la restaurer.

- [Réglez les mails](./mails) si vous voulez les invitations et le mot de passe oublié.

- Pour plusieurs espaces, lisez d'abord [Modes](./modes).
