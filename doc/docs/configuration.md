---
id: configuration
title: "Variables"
sidebar_position: 4
---

# Variables

Les réglages se font dans le fichier `.env`, à côté de `compose.yaml`, puis `docker compose up -d --wait` pour les appliquer. Ce fichier contient des secrets : `chmod 600 .env`, et jamais dans un dépôt.

Toute valeur invalide arrête le démarrage avec un message clair, lisible par `docker compose logs kalende`.

| Variable | Défaut | Rôle |
|---|---|---|
| `DATABASE_URL` | obligatoire (posée par compose.yaml) | Adresse PostgreSQL. Sans elle, Kalende refuse de démarrer. |
| `POSTGRES_PASSWORD` | obligatoire (.env) | Mot de passe de la base, lettres et chiffres seulement : il est repris tel quel dans `DATABASE_URL`. |
| `KALENDE_IMAGE` | obligatoire (.env) | Image à lancer, avec son numéro de version (`ghcr.io/cunae-dev/kalende:1.0.0`). |
| `KALENDE_MODE` | `standalone` | `standalone` ou `multi`, voir [Modes](./modes). Anciens noms acceptés : `selfhost`, `service`. Obligatoire au premier démarrage d'une base venue de la 0.3. |
| `KALENDE_SETUP_CODE` | généré et écrit au journal | `standalone`, base vide : code du premier lancement, 16 caractères au moins. Ignoré dès qu'un compte existe. |
| `KALENDE_SIGNUP` | `closed` | `multi` seulement : `open` ouvre l'inscription publique (demande les mails). `open` en `standalone` est refusé au démarrage. |
| `SMTP_HOST, SMTP_PORT, SMTP_SECURE, SMTP_USER, SMTP_PASSWORD, SMTP_FROM` | vides : aucun mail | Serveur d'envoi des mails, voir [Mails](./mails). |
| `KALENDE_PUBLIC_URL` | obligatoire avec `SMTP_HOST` | Adresse publique du web, sans barre finale (ex. `https://kalende.exemple.org`) : base des liens des mails. |
| `KALENDE_SECRET` | obligatoire avec `SMTP_HOST` | 32 caractères au moins (`openssl rand -hex 32`). Protège les codes à 6 chiffres. À garder : la changer invalide les codes en cours. |
| `TRUST_PROXY` | vide : désactivée | Adresses ou réseaux (CIDR) des proxys de confiance, séparés par des virgules. Voir [Accès depuis d'autres appareils](./installation#acces). `true` et un nombre de sauts sont refusés. |
| `CORS_ORIGINS` | vide : désactivé | Origines autorisées à appeler l'API depuis une autre adresse. Pour l'app mobile : `https://localhost,capacitor://localhost`. `*` est refusé. |
| `KALENDE_RATES_URL` | service public Frankfurter | Taux de change pour les montants dans une autre devise que celle de l'espace. Le serveur les télécharge au démarrage puis toutes les 12 heures, sans envoyer aucune donnée. Une adresse au même format (Frankfurter hébergé soi-même), ou `off` : aucun appel, seule la devise de l'espace est acceptée. |
| `KALENDE_ICON_LIBRARY` | dashboard-icons, sur GitHub | Bibliothèque d'icônes d'abonnement. La recherche se fait sur le serveur ; seule l'icône choisie est téléchargée. Une adresse de miroir (finie par `/`), ou `off` : désactivée. |
| `KALENDE_ICON_MAX_BYTES` | `1048576` (1 Mo) | Taille maximale d'une icône, 10 485 760 au plus. |
| `KALENDE_DEMO` | `off` | `on` : instance de démonstration publique, sur une base à elle. Compte public, données fictives, remise à zéro par `demo-reset`. Refusé sur une base qui a déjà des comptes. |
| `LOG_LEVEL` | `info` | Niveau du journal : `fatal`, `error`, `warn`, `info`, `debug`, `trace`. `debug` ajoute le code et les champs de chaque refus, sans aucune valeur saisie. Pour une erreur signalée, cherchez son identifiant (affiché par l'application, en-tête `X-Request-Id`) : `docker compose logs kalende \| grep <identifiant>`. |
| `HOST, PORT, WEB_DIR` | réglés dans l'image | Adresse et port d'écoute, dossier du web. Rien à changer avec l'image. |

## Appels sortants

Kalende n'appelle aucun service extérieur depuis le navigateur. Le serveur, lui, appelle seulement : le service de taux de change (deux fois par jour, sans aucune donnée des espaces), la bibliothèque d'icônes (seulement l'icône choisie par un membre) et le serveur SMTP. Les deux premiers se coupent avec `off`.
