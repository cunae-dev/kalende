---
id: mails
title: "Mails (SMTP)"
sidebar_position: 5
---

# Mails (SMTP)

En `standalone`, les mails sont facultatifs : sans eux, l'admin ajoute chaque membre avec un mot de passe provisoire, affiché une seule fois, que la personne remplace à sa première connexion. En `multi`, ils sont nécessaires en pratique (voir [Modes](./modes#multi)).

## Ce que les mails permettent

- inviter un membre par un lien (valable 72 heures) ;

- le mot de passe oublié (lien ou code à saisir dans l'app, valables 30 minutes) ;

- confirmer une adresse, puis se connecter avec elle en `standalone` ;

- l'inscription publique en `multi` (code à 6 chiffres et lien).

Les mails partent dans la langue du compte (français ou anglais). Une même adresse reçoit au plus 3 mails par heure.

## Régler

N'importe quel fournisseur convient. Dans `.env` :

```sh
SMTP_HOST=smtp.exemple.org
SMTP_PORT=587
SMTP_SECURE=starttls
SMTP_USER=identifiant
SMTP_PASSWORD=mot-de-passe-du-fournisseur
SMTP_FROM=Kalende <kalende@exemple.org>
KALENDE_PUBLIC_URL=https://kalende.exemple.org
KALENDE_SECRET=   # openssl rand -hex 32
```

`SMTP_SECURE=tls` sert aux fournisseurs qui demandent TLS dès la connexion (port 465). `KALENDE_PUBLIC_URL` est l'adresse à laquelle les membres ouvrent Kalende : les liens des mails y mènent. Puis :

```sh
docker compose up -d --wait
```

Si un réglage manque, Kalende refuse de démarrer et dit lequel. Un échec d'envoi est écrit au journal, sans adresse ni contenu.

Pour que les mails n'arrivent pas en indésirables, l'expéditeur doit être autorisé par votre fournisseur : enregistrements SPF et DKIM de votre domaine, selon ses instructions.
