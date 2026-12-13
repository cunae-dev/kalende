---
id: modes
title: "Modes : standalone et multi"
sidebar_position: 3
---

# Modes : `standalone` et `multi`

Le même code et la même image servent deux modes, choisis par `KALENDE_MODE`. Les deux s'hébergent soi-même.

|  | `standalone` (défaut) | `multi` |
|---|---|---|
| Espaces | un | plusieurs, isolés les uns des autres |
| Connexion | pseudo ; adresse mail aussi si les mails sont réglés | adresse mail |
| Premier compte | premier lancement, protégé par un code | commande `household create`, ou inscription publique si ouverte |
| Ajouter un membre | mot de passe provisoire, ou invitation si mails | invitation par mail |
| Mot de passe perdu | mail, mot de passe provisoire ou commande serveur | mail |
| Mails | facultatifs | nécessaires en pratique (voir plus bas) |

## Le mode ne change pas

Le mode est noté dans la base à son premier démarrage. Ensuite, si `KALENDE_MODE` est absente, le mode noté s'applique ; si elle est différente, Kalende refuse de démarrer, sans rien modifier, avec un message qui donne le mode noté. Une base neuve démarrée avec le mauvais mode, encore sans compte, se recrée : `docker compose down -v` efface la base, puis on redémarre.

## Anciens noms

Jusqu'à la 0.4, les modes s'appelaient `selfhost` (aujourd'hui `standalone`) et `service` (aujourd'hui `multi`). Ils restent acceptés, avec un avertissement au journal. Voir [la mise à jour depuis la 0.4](./mise-a-jour#depuis-04).

## Héberger soi-même en `multi` : premier compte et espaces sans mails {#multi}

Le mode `multi` peut créer ses espaces sans ouvrir l'inscription et sans mails :

1. **Premier compte et nouveaux espaces** : `household create <nom> <adresse>` crée l'espace, son admin en attente, et affiche un lien d'invitation à **usage unique, valable 7 jours**. Réglez `KALENDE_PUBLIC_URL` (adresse du web) pour que le lien soit complet. Aucun mail n'est envoyé : transmettez le lien par un canal sûr, il permet de choisir le mot de passe. `invitation renew <adresse>` en émet un autre si le premier est perdu.

2. **Membres d'un espace** : l'admin les ajoute dans Paramètres. En `multi`, l'invitation passe par un mail ; le mot de passe provisoire y est refusé. Sans mails, un espace peut donc avoir son admin (créé par la CLI) mais pas d'autres membres.

3. **Mails** : la connexion par adresse marche sans mails, mais l'inscription publique, l'invitation d'un membre et le mot de passe oublié passent par un mail. Sans mails, gardez l'inscription fermée et créez chaque espace par la CLI.
