---
id: abonnements
title: "Abonnements"
sidebar_position: 3
---

# Abonnements

Les abonnements sont toutes les dépenses qui reviennent : streaming, téléphone, assurance, loyer, crédit… Ils s'affichent sur l'**Accueil**, sous la carte du mois, triés par nom.

## Ajouter un abonnement {#ajouter}

**Ajouter un abonnement** ouvre le formulaire :

| Champ | Rôle |
|---|---|
| **Nom** | le service ou la dépense. Kalende reconnaît plus de 200 services connus et propose leur logo et une catégorie ; **Ignorer** refuse la suggestion. |
| **Icône** (facultative) | une image PNG, JPEG, WebP ou AVIF, ou une icône cherchée dans une bibliothèque libre. |
| **Prix** et **Devise** | le montant de chaque échéance, dans la devise de l'abonnement (celle de l'espace par défaut). |
| **Fréquence** | chaque semaine, chaque mois, chaque année, ou **Autre** : tous les N semaines, mois ou ans. |
| **Premier prélèvement** | la date de la première échéance : les suivantes en découlent. |
| **Catégorie** et **Moyen de paiement** | à choisir dans la liste, avec une recherche, ou à créer sur place avec **Nouvelle…** / **Nouveau…**. |
| **Date de fin** (facultative) | la dernière échéance, pour un engagement qui s'arrête. |
| **Abonnement professionnel** | visible seulement si la séparation pro et perso est activée (voir [Paramètres](./parametres#administration)). |

L'abonnement compte aussitôt dans le total du mois et apparaît dans le calendrier.

## Les actions d'un abonnement {#actions}

Le menu de chaque ligne propose :

- **Modifier** : corriger la fiche de l'abonnement (nom, icône, catégorie, moyen de paiement, date de fin…) ;
- **Changer le prix ou la périodicité** : à partir d'une **date du changement**. Les échéances d'avant gardent l'ancien prix ;
- **Détails et prix** : le moyen de paiement, le rythme, la date de fin et l'historique des prix. Un ancien prix s'y corrige ;
- **Supprimer** : réservé aux administrateurs. L'historique des prix est effacé aussi.

Les boutons **Afficher en liste** et **Afficher en grille** changent la présentation.

## Abonnements terminés {#termines}

Quand la date de fin est passée, l'abonnement quitte la liste principale pour la section **Terminés**, avec son dernier prix. Il reste compté dans le bilan des mois où il a été payé.

## Plusieurs devises {#devises}

Un abonnement dans une autre devise que celle de l'espace est converti pour les totaux, au taux de la Banque centrale européenne. Ces montants portent « ≈ », avec la date du taux. Un montant sans taux connu n'est pas compté, et Kalende le signale.
