---
id: commandes
title: "Commandes serveur"
sidebar_position: 8
---

# Commandes serveur

Pour la personne qui héberge, depuis le dossier `kalende`. Aucune commande ne lit les abonnements ni les montants. `<compte>` est un pseudo ou une adresse.

```sh
docker compose exec kalende node api/dist/cli.js list-users
```

| Commande | Rôle |
|---|---|
| `stats` | espaces, comptes par état (actifs, adresse validée, inscriptions en attente, invités, désactivés), sessions ouvertes, mails des dernières 24 h par sorte |
| `list-users` | pseudo, nom, adresse, rôle, état et espace de chaque compte |
| `household create <nom> <adresse \| ->` | en `multi` : nouvel espace et son admin en attente, sans inscription ni mail ; affiche un lien d'invitation à usage unique de 7 jours |
| `invitation renew <adresse \| ->` | en `multi` : nouveau lien pour une invitation en attente ; l'ancien cesse de marcher |
| `user show <compte>` | état d'un compte : rôle, état, adresse validée ou non, date de création, dernière session, espace et nombre de membres, sans son contenu ni son adresse |
| `user disable <compte>` | désactive le compte, ferme ses sessions et supprime ses jetons personnels (réactiver ne les rend pas) ; possible aussi pour le dernier admin d'un espace (abus) |
| `user enable <compte>` | réactive un compte désactivé (comme `enable-user`) |
| `user resend <compte>` | renvoie le mail utile : validation d'inscription, confirmation d'adresse, sinon mot de passe oublié ; mails réglés seulement, 3 par heure et par adresse au plus |
| `sessions revoke <compte>` | ferme toutes ses sessions (déconnexion de tous ses appareils) et supprime ses jetons personnels |
| `reset-password <compte>` | mot de passe provisoire, affiché une fois ; ferme les sessions et supprime les jetons du compte (`standalone` seulement) |
| `enable-user <compte>` | réactive un compte désactivé |
| `set-role <compte> <admin \| user>` | change le rôle, sans jamais retirer à l'espace son dernier admin |
| `set-email <compte> <adresse \| ->` | attribue une adresse, considérée confirmée |
| `purge` | nettoyage immédiat (sessions et jetons expirés, inscriptions jamais validées depuis 7 jours), avec le nombre de lignes par catégorie |
| `demo-reset` | démo seulement (`KALENDE_DEMO=on`) : efface tout et recrée les données d'exemple |

- **`-` à la place de `<compte>` ou de l'adresse** : la valeur est lue sur l'entrée standard et n'apparaît pas dans l'historique du shell : lancez `docker compose exec -T kalende node api/dist/cli.js user show -`, tapez l'adresse, puis Entrée et Ctrl+D.
- **`household create` et `invitation renew`** : `KALENDE_PUBLIC_URL` doit donner l'adresse du web (ex. `https://app.kalende.fr`) pour composer le lien. Le lien vaut 7 jours et ne sert qu'une fois ; il permet de choisir le mot de passe du compte admin. Aucun mail n'est envoyé, à transmettre par un canal sûr. L'espace est créé en EUR et `Europe/Paris` ; l'admin peut changer la devise et le fuseau par l'API (`PATCH /household`) avant le premier engagement (la devise se fige ensuite) ; l'application web ne le propose pas.
- **Code de sortie** : 0 si tout va bien, 1 en cas d'erreur (compte inconnu, mails non réglés…), 2 pour une commande mal écrite.
- **Journal** : chaque écriture ajoute une ligne JSON sur la sortie d'erreur (`source: "cli"`, action, identifiant interne du compte), sans adresse ni nom.
- Aucune commande ne lit les abonnements, les montants ni les revenus d'un espace.


Admin de l'espace qui a perdu son mot de passe, sans mails ni autre admin : `reset-password`, puis transmettez le mot de passe provisoire.
