---
id: auto-hebergement
title: "Self-hosting"
sidebar_label: "Overview"
sidebar_position: 2
---

# Self-hosting

This section is for the person who installs Kalende on their own server and looks after it. To use the application, see [Getting started](./premiers-pas).

:::note

**Source code and image.** The Kalende 1.1.0 code is published on [GitHub](https://github.com/cunae-dev/kalende), under the AGPL-3.0 license, and its image on `ghcr.io/cunae-dev/kalende` ([see the installation](./installation#image)). A modified instance offered online must publish its sources.

:::

## What you need

- A Linux machine with Docker and Docker Compose.

- About 1 GB of free memory for the application and its PostgreSQL database.

- Optional: a mail-sending server (SMTP), with any provider.

- Optional: an HTTPS proxy (Caddy, Traefik, nginx…) to reach it from other devices.

## Where to start

1. [Install](./installation): an empty installation in ten minutes, with the first account.

2. [Choose the mode](./modes): one space (`standalone`, the default) or several (`multi`).

3. [Back up](./sauvegarde) and try a restore.

4. [Update](./mise-a-jour), including from 0.4.

The [variables](./configuration), [mail](./mails), [server commands](./commandes) and the [API](./api) each have their own page.

## Example files

- [compose.yaml](pathname:///fichiers/compose.yaml): the application and its database.

- [env.example](pathname:///fichiers/env.example): the settings, to copy as `.env`.

- [openapi.yaml](pathname:///openapi.yaml): the full API contract.
