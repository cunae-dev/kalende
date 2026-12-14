# Kalende mobile (React Native, Expo) — #103

App Android (iOS plus tard) qui parle à n'importe quel serveur Kalende en HTTPS (`app.kalende.fr` par défaut).

## Principe

- **Code commun avec le web, sans copie** : `src/shared.ts` importe `web/src/lib` (client d'API, textes communs,
  formats, calculs). Metro surveille ce dossier (`metro.config.js`). Une correction d'API ou de texte côté web
  vaut pour l'app.
- **Textes propres au mobile** : Weblate utilise `src/i18n/*.json` avec `fr.json` comme source. Pour ajouter une langue,
  enregistrer son catalogue dans `src/texts.ts`, reprendre les listes de `api/src/defaults.ts` dans
  `src/additional-defaults.ts` et lancer `npm test` avec les changements web et API.
- **Thème du web** : mêmes couleurs (`src/theme.tsx`, reprises d'`app.css`), trois accents, clair/sombre/système,
  police Manrope embarquée (instances statiques 300 à 700 tirées de la police variable du web, OFL).
- **Menu en bas** : Accueil, Revenus, Calendrier, Bilan, Paramètres, comme le web sur téléphone.
- **Stockage** : session dans le stockage sécurisé du système (Keystore) ; réglages (serveur, thème, langue,
  affichage) aussi, exposés au code commun comme `localStorage` (`src/boot.ts`).
- **Projets natifs générés** (`expo prebuild`), jamais commités : `android/` et `ios/` sont ignorés.

## Écrans

| Écran | Contenu |
| --- | --- |
| Connexion | Serveur (vérifié par `/meta`), connexion, démo préremplie, mot de passe provisoire |
| Accueil | Carte du mois (jauge, flèches de mois, reste après charges, limite modifiable par un admin), abonnements en liste ou grille avec menu « ⋯ » : ajout, modification, changement de prix ou de périodicité, historique, suppression ; correction et suppression d'un ancien prix |
| Nouveau foyer | Accueil en trois étapes pour déclarer ses moyens de paiement (admin, hors démo) |
| Revenus | Liste filtrable, ajout, modification, suppression (admin) |
| Calendrier | Totaux du mois, navigation, grille, détail du jour |
| Bilan | Totaux de l'année, barres par mois, dépenses par catégorie |
| Paramètres | Langue, thème, couleur, serveur, nom affiché, mot de passe, déconnexion |

Ce qui reste à venir et dans quel ordre : [ROADMAP.md](ROADMAP.md).

## Serveur auto-hébergé et certificat (#96)

- Par défaut, l'app utilise `https://app.kalende.fr` pour que les comptes restent au même endroit. Cocher « Utiliser un serveur auto-hébergé » permet de saisir l'adresse HTTPS de son serveur.
- Contrairement à l'ancien montage web/Capacitor, l'app React Native envoie ses requêtes directement : le serveur auto-hébergé n'a plus besoin de configurer `CORS_ORIGINS`.
- Pour un certificat auto-signé ou une autorité privée, installe le certificat (ou l'autorité) dans les réglages de sécurité du téléphone (Android : Paramètres → Sécurité → Chiffrement et identifiants → Installer un certificat → Certificat CA ; iOS : installer le profil puis activer la confiance complète dans Réglages → Général → Informations → Réglages des certificats).
- Sur Android, le plugin local [plugins/with-user-ca.mjs](plugins/with-user-ca.mjs) génère `network_security_config.xml` pour accepter les autorités système et utilisateur en HTTPS uniquement (`cleartextTrafficPermitted="false"`), tout en restreignant `*.kalende.fr` aux seules autorités système.

## Construire

```sh
cd mobile
npm ci
npx tsc --noEmit
npm run prebuild:android
cd android && ./gradlew assembleRelease bundleRelease
```

### Signature Android de publication (hors dépôt)

Sans variables d'environnement, l'APK et l'AAB générés utilisent la clé de débogage du modèle Expo. Pour signer avec la vraie clé de publication hors du dépôt (`plugins/with-release-signing.mjs`) :

```sh
export KALENDE_UPLOAD_STORE_FILE=/chemin/hors/depot/kalende-upload.jks
export KALENDE_UPLOAD_STORE_PASSWORD=***
export KALENDE_UPLOAD_KEY_ALIAS=kalende
export KALENDE_UPLOAD_KEY_PASSWORD=***
cd mobile && npm run prebuild:android
cd android && ./gradlew assembleRelease bundleRelease
```

### Préparation iOS (économie des builds EAS gratuits)

Pour éviter de consommer les 15 builds mensuels gratuits d'Expo avant que la version soit figée, valider d'abord sous Linux que la génération native et le `Info.plist` passent sans erreur :

```sh
cd mobile
npm run prebuild:ios                       # génère ios/ sous Linux, sans CocoaPods ni crédit EAS
eas build --profile simulator --platform ios  # à lancer seulement une fois la 0.9 figée
eas build --profile production --platform ios # build App Store / TestFlight final
```

Les polices sont nommées `Manrope-300` à `Manrope-700` à l'intérieur des fichiers : iOS les trouve par ce nom,
Android par le nom du fichier.

L'identifiant Android est `fr.kalende.app`, comme sur iOS. Il est définitif dès le premier envoi sur Google Play : ne plus le changer. Une app installée avec l'ancien identifiant d'essai (`fr.kalende.essai`) est une autre app pour Android : la désinstaller, puis se reconnecter dans la nouvelle et y réautoriser les notifications.

L'APK sans variable `KALENDE_UPLOAD_*` reste signé avec la clé de débogage du modèle Expo : à signer avec une vraie clé hors dépôt avant toute publication.
