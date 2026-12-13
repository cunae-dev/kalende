# Feuille de route de l'app mobile

Règle : **le web d'abord**. Une fonctionnalité arrive dans l'app une fois livrée sur le web, avec le même
fonctionnement et le même code commun (`web/src/lib`). Le web ne reçoit plus de nouveautés après la 0.8 ;
l'app rattrape ensuite jusqu'à la 0.9.

## Fait (0.3.0, MR !113)

- Thème du web (couleurs, trois accents, clair/sombre/système, Manrope), menu en bas.
- Connexion avec choix du serveur, démo préremplie, mot de passe provisoire.
- Accueil : carte du mois avec jauge, flèches ‹ › et « Ce mois-ci » (#109), reste après charges, limite.
- Abonnements : liste ou grille, menu « ⋯ » par ligne (modifier, changer le prix, historique, supprimer),
  ajout, correction et suppression d'un ancien prix.
- Accueil d'un nouveau foyer (#104) : moyens de paiement en noms libres, jamais de numéro.
- Revenus, Calendrier, Bilan, Paramètres (langue, thème, couleur, serveur, nom, mot de passe).
- Android : APK d'essai. iOS : configuration prête, projet natif généré ; aucun build encore (voir plus bas).

## Fait (0.4.0)

- Paramètres en quatre rubriques comme le web (#106) : Apparence, Compte, Notifications, Administration.
- Données et compte (#112) : vider les données du foyer (admin), supprimer son compte ou le foyer.
- Catégorie et moyen de paiement en liste déroulante avec recherche et création (#92, #104).

## Fait (0.5.0, avec la 0.8 du web)

- Dépenses pro et perso (#105) : option dans Administration, case « Pro » dans les formulaires, badge et
  liseré prune, jauge sur le perso, dépenses pro « hors limite », répartition dans le Bilan.
- Jetons d'API (#113) dans Compte : créer, voir une seule fois (sélectionnable), révoquer.
- Purge confirmée par le nom du foyer et le mot de passe (#115) ; suppression alignée sur le contrat serveur.

## Fait (0.5.1)

- Secret d’un jeton d’API sélectionnable par appui long sur Android (`Txt selectable`).
- Garde de chargement/erreur sur la suppression de compte et l’onglet Administration.
- En-têtes de semaine du sélecteur de date mis à jour selon la langue active.
- Réinitialisation du filtre Revenus si le bénéficiaire filtré n’a plus d’entrée, tri selon la langue.
- Socle de tests unitaires (`node --test`).

## Fait (0.5.2 – 0.5.4)

- Fiabilisation des chargements, de l'annulation des requêtes concurrentes, de la connexion et de l'accessibilité des écrans (0.5.2, 0.5.3, #118).
- Choix du serveur (#96) : `app.kalende.fr` par défaut ou case « Utiliser un serveur auto-hébergé », confiance aux certificats installés sur l'appareil sous Android (sauf `*.kalende.fr`, sans dépendance tierce ni désactivation de TLS), identifiant iOS `fr.kalende.app`.

## Fait (0.7.1 — autonomie mobile 0.9.1)

- Détection automatique des icônes de fournisseurs (`ProviderMark`, `detectProvider`, logos SVG) et suggestion de catégorie sur l'accueil et le formulaire d'abonnement, plus recherche dans la bibliothèque d'icônes du serveur (`iconLibrary`).
- Création de compte (`signup` + validation par code à 6 chiffres) et premier démarrage auto-hébergé (`Setup.tsx`) directement sur Android/iOS sans passer par le web.
- Accueil d'un nouveau foyer enrichi avec chargement des données par défaut (types de revenus et catégories), rouvrable à tout moment depuis `Paramètres › Administration`.

## Fait (0.7.0 — rappels locaux natifs Android & iOS)

- Notifications locales d'échéance sur Android et iOS (`expo-notifications`, permission `POST_NOTIFICATIONS` sous Android 13+, canal dédié, résumé quotidien à 09:00, délai 1 / 3 / 7 jours, bouton de test local et synchronisation automatique à chaque mise à jour du foyer).

## Fait (0.6.0 — préparation 0.9)

- Parité web 0.9 : filtre Tout / Perso / Pro sur l'accueil et le bilan (#131), onglet Paramètres › Notifications par webhook (#133), cartes Paramètres teintées, bouton `?` vers la documentation (`doc.kalende.fr`), visite guidée après l'accueil d'un nouveau foyer, hauteur des boutons alignée.
- Préparation build Android : APK + AAB (`bundleRelease`) et plugin local de signature par variables d'environnement hors dépôt (`plugins/with-release-signing.mjs`).
- Préparation build iOS : profils `eas.json`, scripts `prebuild:android` et `prebuild:ios` pour tout vérifier localement avant de consommer le quota de builds EAS gratuits.

## Reste à suivre du web

| Sujet | Ticket | Côté mobile |
| --- | --- | --- |
| Mot de passe oublié | #108 | Lien sur l'écran de connexion (fait en 0.5.2) |

## 0.9 — app Android complète

- Icônes d'abonnement : envoi d'une photo et bibliothèque d'icônes.
- Export CSV par le partage du système.
- Comptes du foyer (admin), changement d'adresse et de pseudo.
- Lecture hors ligne du dernier état connu.
- Validation sur vrai téléphone Android et iPhone/simulateur du serveur auto-hébergé et certificat utilisateur (#96).
- Passage de `android.package` à `fr.kalende.app` (fait).
- Vraie clé de signature (hors dépôt), Play en test interne, puis build EAS iOS final.

Ce qui demande un accord avant de commencer : chaque nouveau module natif (photo, partage, notifications), la
permission de notifications, le compte Play et la clé de signature.

## Après la 0.9 — iOS

- Code : déjà prêt (configuration iOS, polices, clavier). Le projet natif se génère sans erreur.
- Essai sans Mac ni iPhone : build simulateur sur les serveurs d'Expo (`eas build --profile simulator`),
  puis test dans le navigateur avec Appetize. Il faut un compte Expo.
- Publication : compte Apple Developer (99 $/an), et une décision de licence avant : l'AGPL-3.0 et les
  conditions de l'App Store ne sont pas compatibles en l'état.
