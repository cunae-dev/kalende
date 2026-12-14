---
id: auto-hebergement
title: "Auto-hébergement"
sidebar_label: "Vue d'ensemble"
sidebar_position: 2
---

# Auto-hébergement

Cette section s'adresse à la personne qui installe Kalende sur son propre serveur et s'en occupe ensuite. Pour utiliser l'application, voyez les [premiers pas](./premiers-pas).

:::note

**Code source et image.** Le code de Kalende 1.1.0 est publié sur [GitHub](https://github.com/cunae-dev/kalende), sous licence AGPL-3.0, et son image sur `ghcr.io/cunae-dev/kalende` ([voir l'installation](./installation#image)). Une instance modifiée et proposée en ligne doit publier ses sources.

:::

## Ce qu'il faut

- Une machine Linux avec Docker et Docker Compose.

- Environ 1 Go de mémoire libre pour l'application et sa base PostgreSQL.

- Facultatif : un serveur d'envoi de mails (SMTP), chez n'importe quel fournisseur.

- Facultatif : un proxy HTTPS (Caddy, Traefik, nginx…) pour y accéder depuis d'autres appareils.

## Par où commencer

1. [Installer](./installation) : une installation vide en dix minutes, avec le premier compte.

2. [Choisir le mode](./modes) : un espace (`standalone`, par défaut) ou plusieurs (`multi`).

3. [Sauvegarder](./sauvegarde) et essayer une restauration.

4. [Mettre à jour](./mise-a-jour), notamment depuis la 0.4.

Les [variables](./configuration), les [mails](./mails), les [commandes serveur](./commandes) et l'[API](./api) ont chacun leur page.

## Fichiers d'exemple

- [compose.yaml](pathname:///fichiers/compose.yaml) : l'application et sa base.

- [env.example](pathname:///fichiers/env.example) : les réglages, à copier en `.env`.

- [openapi.yaml](pathname:///openapi.yaml) : le contrat complet de l'API.
