<div align="center">

# Kalende

**Suivez vos abonnements et vos dépenses récurrentes, seul ou à plusieurs. Auto-hébergeable, libre, et jamais relié à votre banque.**

[![Version](https://img.shields.io/github/v/tag/cunae-dev/kalende?sort=semver&label=version)](https://github.com/cunae-dev/kalende/tags)
[![Licence : AGPL-3.0-only](https://img.shields.io/badge/licence-AGPL--3.0--only-blue.svg)](LICENSE)
[![Image Docker](https://img.shields.io/badge/image-ghcr.io%2Fcunae--dev%2Fkalende-2496ED?logo=docker&logoColor=white)](#installer-chez-soi)
[![Plateformes](https://img.shields.io/badge/plateformes-Web%20%7C%20Android%20%7C%20Auto--h%C3%A9berg%C3%A9-1d4ed8)](#deux-façons-de-lutiliser)
[![Synchro bancaire](https://img.shields.io/badge/synchro%20bancaire-jamais-2ea44f)](#ce-que-fait-kalende)
[![Quality Gate](https://img.shields.io/badge/quality%20gate-vert-2ea44f?logo=sonarqube&logoColor=white)](#qualité-du-code)
[![Tests automatisés](https://img.shields.io/badge/tests-760%2B%20verts-2ea44f)](#qualité-du-code)
[![TypeScript strict](https://img.shields.io/badge/TypeScript-strict-3178C6?logo=typescript&logoColor=white)](#qualité-du-code)

[![Node.js 26](https://img.shields.io/badge/Node.js-26-5FA04E?logo=nodedotjs&logoColor=white)](#stack-technique)
[![TypeScript 6](https://img.shields.io/badge/TypeScript-6-3178C6?logo=typescript&logoColor=white)](#stack-technique)
[![Fastify 5](https://img.shields.io/badge/Fastify-5-000000?logo=fastify&logoColor=white)](#stack-technique)
[![Svelte 5](https://img.shields.io/badge/Svelte-5-FF3E00?logo=svelte&logoColor=white)](#stack-technique)
[![PostgreSQL 18](https://img.shields.io/badge/PostgreSQL-18-4169E1?logo=postgresql&logoColor=white)](#stack-technique)
[![Expo](https://img.shields.io/badge/React%20Native-Expo-000020?logo=expo&logoColor=white)](#stack-technique)

[English](README.md) · [Site](https://kalende.fr) · [Démo](https://demo.kalende.fr) · [Documentation](https://doc.kalende.fr) · [Téléchargements](https://github.com/cunae-dev/kalende/releases) · [Feuille de route](https://kalende.fr/roadmap)

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/month-fr-dark.png">
  <img src="docs/screenshots/month-fr-light.png" alt="Vue du mois de Kalende avec des données d'exemple : dépenses face à la limite du mois, revenus prévus, reste après charges et liste des prochaines échéances" width="100%">
</picture>

</div>

Kalende n'est pas une application de budget. Vous saisissez une fois vos abonnements et vos revenus récurrents ; Kalende calcule chaque échéance, le mois, l'année et le reste après charges.

**Jamais de synchronisation bancaire.** Rien n'est lu dans votre banque, et aucune donnée n'est laissée chez un prestataire. Utilisez le service gratuit [app.kalende.fr](https://app.kalende.fr), ou installez le même code sur votre serveur.

## Ce que fait Kalende

- **Abonnements et revenus récurrents** : toutes les N semaines, mois ou années, changements de prix et de montant datés, date de fin, plus de 200 logos de services.
- **Le mois en un coup d'œil** : carte récapitulative, jauge de la limite, calendrier des échéances, reste après charges, flèches de mois.
- **Bilan annuel** : totaux, mois par mois, répartition par catégorie, comparaison avec l'année précédente.
- **Plusieurs devises** : chaque entrée dans sa devise, totaux convertis au taux de la Banque centrale européenne, avec la mention « ≈ » et la date du taux.
- **Espace partagé** : plusieurs comptes, rôles admin et membre, invitations, mot de passe oublié.
- **Dépenses pro et perso** : option par espace, badge « Pro », totaux séparés, limite sur le perso.
- **Vos données** : export CSV, suppression du compte et purge de l'espace.
- **API** : jetons personnels en lecture seule ou en lecture-écriture.
- **Au quotidien** : onze langues (français, anglais, allemand, espagnol, italien, néerlandais, portugais, polonais, suédois, tchèque, danois), thème clair, sombre ou système, trois couleurs d'accent, application web installable, application Android avec rappels locaux, mode démo.

## Deux façons de l'utiliser

Le même code et la même image servent les deux modes, choisis par `KALENDE_MODE`.

| | `standalone` (défaut) | `multi` |
|---|---|---|
| Espaces | un | plusieurs |
| Connexion | pseudo, ou adresse mail une fois les mails réglés | adresse mail |
| Premier compte | code d'installation affiché dans les journaux | inscription publique (`KALENDE_SIGNUP=open`) |
| Mails | facultatifs | nécessaires aux invitations et au mot de passe oublié |

[app.kalende.fr](https://app.kalende.fr) tourne en `multi`. Une base garde le mode de son premier démarrage.

## Installer chez soi

Prérequis : Docker avec Compose. PostgreSQL est fourni par l'exemple ; aucun compte chez un prestataire, aucun fournisseur de mail imposé.

```sh
mkdir kalende && cd kalende
# copier deploy/selfhost/compose.yaml, et deploy/selfhost/.env.example en .env
# renseigner POSTGRES_PASSWORD et KALENDE_IMAGE, puis : chmod 600 .env
docker compose up -d --wait
docker compose logs kalende | grep "installation :"
```

Ouvrez `http://127.0.0.1:3000`, saisissez le code d'installation, puis créez votre compte admin. HTTPS, accès depuis d'autres appareils, mails, sauvegardes et mises à jour : tout est dans la [documentation d'installation](https://doc.kalende.fr/installation).

Images publiées : `ghcr.io/cunae-dev/kalende:<version>` (par exemple `ghcr.io/cunae-dev/kalende:1.1.0`, sans préfixe `v`) et `ghcr.io/cunae-dev/kalende:latest`. Pour la construire vous-même depuis les sources : `docker build -t kalende .`, puis `KALENDE_IMAGE=kalende` dans `.env`.

## Android

L'APK Android signé est disponible sur les [Releases GitHub](https://github.com/cunae-dev/kalende/releases/latest). L'application se connecte à [app.kalende.fr](https://app.kalende.fr), à la [démo](https://demo.kalende.fr) ou à votre serveur auto-hébergé, et programme les rappels d'échéance localement sur le téléphone.

F-Droid, Google Play et iOS viendront ensuite.

## Stack technique

| Couche | Technologie |
|---|---|
| API | [Fastify 5](https://fastify.dev), TypeScript (strict), Node.js 26 |
| Base de données | [PostgreSQL 18](https://www.postgresql.org) |
| Web | [SvelteKit](https://svelte.dev/docs/kit) avec Svelte 5, construit en fichiers statiques et servi par l'API |
| Mobile | [React Native](https://reactnative.dev) avec [Expo](https://expo.dev), Android d'abord |
| Documentation | [Docusaurus](https://docusaurus.io), en français et en anglais |
| Livraison | une image Docker pour l'API et le web, un conteneur PostgreSQL à côté |

## Développer

Prérequis : Node.js 26, npm et Docker.

```sh
npm ci
cp .env.example .env          # POSTGRES_PASSWORD, DATABASE_URL
docker compose up -d db
npm run dev:api               # API sur 127.0.0.1:3000
npm run dev:web               # interface sur localhost:5173, relaie /api
```

- `npm run lint` : ESLint et vérification des types.
- `npm test` : tests. Ceux de l'API demandent une base **dédiée**, car ils effacent son contenu : `DATABASE_URL=postgres://kalende:…@127.0.0.1:5432/kalende_test npm test`.
- `npm run build` : API dans `api/dist`, web dans `web/build`.
- `mobile/` : application React Native (Expo) ; `npm ci`, `npm run typecheck`, `node --test`.

Le dépôt est un espace de travail npm : `api/`, `web/`, `mobile/` et la racine. La documentation a son propre `package.json` dans `doc/`.

## Qualité du code

Chaque modification passe par une merge request, une relecture et un pipeline de CI automatisé avant d'arriver sur `main`.

| Contrôle | Périmètre |
|---|---|
| **Typage strict & lint** | TypeScript en mode `strict`, `svelte-check` et ESLint sur `api/`, `web/` et `mobile/` |
| **Tests automatisés** | Plus de 760 tests unitaires et d'intégration (API, web, mobile), avec une couverture lignes supérieure à 98 % sur l'API/web et d'environ 90 % sur le mobile |
| **Tests de bout en bout & image** | Tests navigateur (*smoke tests*) sur l'application construite et vérification de démarrage de l'image Docker |
| **Analyse statique** | *Quality Gate* SonarQube bloquant sur `main` (bugs, maintenabilité, points sensibles de sécurité, duplications) |
| **Sécurité & dépendances** | `npm audit --audit-level=high` (aucune faille élevée ou critique), inventaire SBOM et contrôle de secrets `gitleaks` avant chaque publication |

## Comment ce projet est construit

Kalende est un projet piloté avec l'IA, pas une application « vibe-codée ». Il est conçu et dirigé par son mainteneur, et développé par des agents IA sous sa direction. Rien n'arrive sur `main` sans merge request, relecture du code, tests automatiques et pipeline de CI.

Ce dépôt reçoit un commit par version publiée. Les pull requests ne peuvent pas être fusionnées ici telles quelles : pour signaler un bug ou proposer un changement, écrivez à contact@kalende.fr.

## Sécurité

Signalez une faille en privé à contact@kalende.fr, pas dans un ticket public. N'envoyez jamais de secret dans un message ou une capture : seulement le nom de la variable.

## Licence

Logiciel libre sous [GNU AGPL v3.0 seulement](LICENSE). Si vous modifiez Kalende et que d'autres l'utilisent par le réseau, vous devez leur proposer le code source de votre version (article 13).

Les composants tiers gardent leur licence : voir [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
