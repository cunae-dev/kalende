<div align="center">

# Kalende

**Track your subscriptions and recurring expenses, alone or with others. Self-hostable, open source, and never connected to your bank.**

[![Version](https://img.shields.io/github/v/tag/cunae-dev/kalende?sort=semver&label=version)](https://github.com/cunae-dev/kalende/tags)
[![License: AGPL-3.0-only](https://img.shields.io/badge/license-AGPL--3.0--only-blue.svg)](LICENSE)
[![Docker image](https://img.shields.io/badge/image-ghcr.io%2Fcunae--dev%2Fkalende-2496ED?logo=docker&logoColor=white)](#self-hosting)
[![Platform](https://img.shields.io/badge/platform-Web%20%7C%20Android%20%7C%20Self--hosted-1d4ed8)](#two-ways-to-use-it)
[![No bank sync](https://img.shields.io/badge/bank%20sync-never-2ea44f)](#features)
[![Quality Gate](https://img.shields.io/badge/quality%20gate-passed-2ea44f?logo=sonarqube&logoColor=white)](#code-quality)
[![Automated tests](https://img.shields.io/badge/tests-760%2B%20passing-2ea44f)](#code-quality)
[![TypeScript strict](https://img.shields.io/badge/TypeScript-strict-3178C6?logo=typescript&logoColor=white)](#code-quality)

[![Node.js 26](https://img.shields.io/badge/Node.js-26-5FA04E?logo=nodedotjs&logoColor=white)](#tech-stack)
[![TypeScript 6](https://img.shields.io/badge/TypeScript-6-3178C6?logo=typescript&logoColor=white)](#tech-stack)
[![Fastify 5](https://img.shields.io/badge/Fastify-5-000000?logo=fastify&logoColor=white)](#tech-stack)
[![Svelte 5](https://img.shields.io/badge/Svelte-5-FF3E00?logo=svelte&logoColor=white)](#tech-stack)
[![PostgreSQL 18](https://img.shields.io/badge/PostgreSQL-18-4169E1?logo=postgresql&logoColor=white)](#tech-stack)
[![Expo](https://img.shields.io/badge/React%20Native-Expo-000020?logo=expo&logoColor=white)](#tech-stack)

[Français](README.fr.md) · [Website](https://kalende.fr) · [Live demo](https://demo.kalende.fr) · [Documentation](https://doc.kalende.fr/en/) · [Releases](https://github.com/cunae-dev/kalende/releases) · [Roadmap](https://kalende.fr/roadmap)

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/month-en-dark.png">
  <img src="docs/screenshots/month-en-light.png" alt="Kalende month view with sample data: spending against the monthly limit, expected income, what is left after recurring costs, and the list of upcoming payments" width="100%">
</picture>

</div>

Kalende is not a budgeting app. You enter your subscriptions and recurring income once; Kalende works out every due date, the month, the year and what is left after recurring costs.

**No bank synchronisation, ever.** Nothing is read from your bank and no data is left with a third-party provider. Use the free hosted service at [app.kalende.fr](https://app.kalende.fr), or run the same code on your own server.

## Features

- **Subscriptions and recurring income**: every N weeks, months or years, dated price and amount changes, end date, 200+ service logos.
- **The month at a glance**: summary card, gauge against your limit, calendar of due dates, what is left after recurring costs, month arrows.
- **Yearly review**: totals, month by month, breakdown by category, comparison with the previous year.
- **Several currencies**: each entry in its own currency, totals converted at the European Central Bank rate, with a "≈" mark and the rate date.
- **Shared space**: several accounts, admin and member roles, invitations, password reset.
- **Business and personal spending**: optional per space, "Pro" badge, separate totals, limit on personal spending.
- **Your data**: CSV export, account deletion and purge of the space.
- **API**: personal tokens, read-only or read-write.
- **Every day**: eleven languages (English, French, German, Spanish, Italian, Dutch, Portuguese, Polish, Swedish, Czech, Danish), light, dark or system theme, three accent colours, installable web app, Android app with local reminders, demo mode.

## Two ways to use it

The same code and the same image serve both modes, chosen with `KALENDE_MODE`.

| | `standalone` (default) | `multi` |
|---|---|---|
| Spaces | one | several |
| Sign-in | username, or email address once mail is set up | email address |
| First account | setup code printed in the logs | public sign-up (`KALENDE_SIGNUP=open`) |
| Email | optional | required for invitations and password reset |

[app.kalende.fr](https://app.kalende.fr) runs in `multi` mode. A database keeps the mode it was first started with.

## Self-hosting

You need Docker with Compose. PostgreSQL comes with the example; no third-party account and no imposed mail provider.

```sh
mkdir kalende && cd kalende
# copy deploy/selfhost/compose.yaml, and deploy/selfhost/.env.example as .env
# set POSTGRES_PASSWORD and KALENDE_IMAGE, then: chmod 600 .env
docker compose up -d --wait
docker compose logs kalende | grep "installation :"
```

Open `http://127.0.0.1:3000`, enter the setup code, then create your admin account. HTTPS, access from other devices, email, backups and updates are covered in the [installation guide](https://doc.kalende.fr/en/installation).

Published images: `ghcr.io/cunae-dev/kalende:<version>` (for example `ghcr.io/cunae-dev/kalende:1.1.0`, no `v` prefix) and `ghcr.io/cunae-dev/kalende:latest`. To build it yourself from the sources: `docker build -t kalende .`, then `KALENDE_IMAGE=kalende` in `.env`.

## Android

The signed Android APK is available on [GitHub Releases](https://github.com/cunae-dev/kalende/releases/latest). It connects to [app.kalende.fr](https://app.kalende.fr), the [live demo](https://demo.kalende.fr), or your own self-hosted server, and schedules payment reminders locally on the phone.

F-Droid, Google Play and iOS are planned later.

## Tech stack

| Layer | Technology |
|---|---|
| API | [Fastify 5](https://fastify.dev), TypeScript (strict), Node.js 26 |
| Database | [PostgreSQL 18](https://www.postgresql.org) |
| Web | [SvelteKit](https://svelte.dev/docs/kit) with Svelte 5, built as static files and served by the API |
| Mobile | [React Native](https://reactnative.dev) with [Expo](https://expo.dev), Android first |
| Documentation | [Docusaurus](https://docusaurus.io), in French and English |
| Delivery | one Docker image for the API and the web app, a PostgreSQL container alongside |

## Development

You need Node.js 26, npm and Docker.

```sh
npm ci
cp .env.example .env          # POSTGRES_PASSWORD, DATABASE_URL
docker compose up -d db
npm run dev:api               # API on 127.0.0.1:3000
npm run dev:web               # web app on localhost:5173, proxies /api
```

- `npm run lint`: ESLint and type checks.
- `npm test`: tests. API tests need a **dedicated** database, because they wipe it: `DATABASE_URL=postgres://kalende:…@127.0.0.1:5432/kalende_test npm test`.
- `npm run build`: API in `api/dist`, web app in `web/build`.
- `mobile/`: React Native (Expo) app; `npm ci`, `npm run typecheck`, `node --test`.

The repository is an npm workspace: `api/`, `web/`, `mobile/` and the root. The documentation has its own `package.json` in `doc/`.

## Code quality

Every change goes through a merge request, a code review and an automated CI pipeline before reaching `main`.

| Check | Scope |
|---|---|
| **Static typing & lint** | TypeScript `strict` mode, `svelte-check` and ESLint across `api/`, `web/` and `mobile/` |
| **Automated tests** | 760+ unit and integration tests (API, web, mobile) with line coverage above 98% on API/web and around 90% on mobile |
| **End-to-end & image checks** | Browser smoke tests against the built web app, plus Docker image startup and health checks |
| **Static analysis** | Blocking SonarQube quality gate on `main` (bugs, maintainability, security hotspots, duplication) |
| **Security & supply chain** | `npm audit --audit-level=high` (no high or critical vulnerabilities), SBOM generation and `gitleaks` secret scanning before every release |

## How this project is built

Kalende is an AI-driven project, not a vibe-coded app. It is designed and directed by its maintainer and built by AI agents under that direction. Nothing reaches `main` without a merge request, a code review, automated tests and a CI pipeline.

This repository receives one commit per released version. Pull requests cannot be merged here as they are: to report a bug or suggest a change, write to contact@kalende.fr.

## Security

Report a vulnerability privately to contact@kalende.fr, not in a public issue. Never send a secret in a message or a screenshot: give the variable name only.

## License

Free software under the [GNU AGPL v3.0 only](LICENSE). If you modify Kalende and let other people use it over a network, you must offer them the source code of your version (section 13).

Third-party components keep their own licenses: see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
