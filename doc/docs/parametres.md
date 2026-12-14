---
id: parametres
title: "Paramètres"
sidebar_position: 7
---

# Paramètres

Les paramètres sont rangés en quatre rubriques.

## Apparence {#apparence}

- **Langue** : français, anglais, allemand, espagnol, italien, néerlandais, portugais, polonais, suédois, tchèque ou danois. Elle est gardée sur l'appareil et sur votre compte : les mails de Kalende partent dans cette langue.
- **Couleur** : bleu roi, indigo ou océan.
- **Affichage** : clair, sombre, ou **Système** pour suivre le réglage de l'appareil.

Couleur et affichage sont gardés sur l'appareil. Les boutons de langue et de thème, en haut de l'écran, font la même chose.

## Compte {#compte}

- **Modifier mon compte** : nom affiché, adresse mail, et pseudo sur un serveur personnel. Une nouvelle adresse se confirme par un lien reçu par mail, valable 30 minutes ; l'ancienne sert jusque-là.
- **Changer mon mot de passe** : vous devrez ensuite vous reconnecter.
- **Jetons d'API** : pour qu'un script utilise Kalende sans votre mot de passe. Voir [Jetons pour l'API](./jetons).

## Notifications {#notifications}

Un administrateur peut faire envoyer à son outil d'automatisation un message signé (**webhook**) :

- **Échéance proche** : un résumé par jour à 09:00 quand une dépense arrive dans les 3 prochains jours ;
- **Limite mensuelle dépassée** : un envoi par mois, dès que les dépenses prévues dépassent la limite.

**Envoyer un test** vérifie l'adresse. Le format des messages est décrit dans [l'API](./api#webhook).

## Administration {#administration}

Pour les administrateurs :

- **Séparer les dépenses pro et perso** : chaque abonnement et revenu peut alors être marqué « Pro ». La limite mensuelle ne porte plus que sur le perso.
- **Membres de l'espace** : **Ajouter un membre**, par invitation par mail, ou par mot de passe provisoire sur un serveur personnel ; changer son rôle (administrateur ou membre), désactiver son compte, ou, sur un serveur personnel, lui générer un nouveau mot de passe provisoire. L'espace garde toujours au moins un administrateur actif.

Pour tous :

- **Exporter mes données** : un fichier CSV des abonnements et revenus, avec des points-virgules (tableurs français, allemand, espagnol, etc.) ou des virgules (tableur anglais).
- **Vider les données de l'espace** (administrateur) : supprime abonnements, revenus, historique, catégories et moyens de paiement, mais garde l'espace et ses comptes. Il faut taper le nom de l'espace. C'est définitif : exportez d'abord.
- **Supprimer mon compte** : avec votre mot de passe. Un administrateur peut supprimer aussi l'espace entier ; le dernier membre l'emporte avec lui.

## Rôles {#roles}

| | Membre | Administrateur |
|---|---|---|
| Voir et ajouter abonnements et revenus | ✓ | ✓ |
| Modifier, changer un prix | ✓ | ✓ |
| Supprimer un abonnement ou un revenu | — | ✓ |
| Régler les notifications, l'option pro et perso | — | ✓ |
| Gérer les membres, vider l'espace | — | ✓ |
