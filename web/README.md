# Web Kalende

Application SvelteKit statique rendue dans le navigateur. La page d’accueil ouvre la configuration initiale ou la connexion, puis affiche les abonnements et le résumé du mois.

Depuis la racine du dépôt, lance `npm ci`, puis `npm run dev:api` et `npm run dev:web` dans deux terminaux. Ouvre [localhost:5173](http://localhost:5173). Le serveur Vite relaie `/api` à Fastify sur le port 3000. `curl http://localhost:5173/api/health` permet de vérifier le relais.

Les appels HTTP passent par `src/lib/api.ts`. Par exemple, `requestApi('/health')` demande `/api/health` sur la même origine que le web. La fonction renvoie la réponse Fetch pour que l’appelant puisse lire son statut et son corps. Les règles métier restent dans l’API.

Les commandes à la racine couvrent aussi le web. `npm run lint` vérifie les fichiers Svelte et les types, `npm test` couvre l’envoi d’une requête au client commun et `npm run build` écrit les fichiers statiques dans `web/build`. Fastify sert ce dossier et utilise `index.html` comme page de repli pour les accès directs aux routes du web.

Sur une instance vide, le premier écran demande le jeton `KALENDE_SETUP_TOKEN` fourni par la personne qui déploie le serveur. Le jeton de session Bearer reste dans le stockage de l’onglet pour permettre un rechargement. La déconnexion le révoque côté serveur et une session expirée ramène à la connexion.

La version 0.1 permet de saisir un abonnement, de modifier son nom ou sa date de fin et de programmer un changement de prix ou de périodicité. L’historique est consultable depuis la liste des abonnements. Le total du mois et le dépassement de limite viennent de l’API. Seul l’administrateur a accès au formulaire de limite.

## Build de l'app mobile

`npm run build:mobile --workspace=web` écrit dans `web/build` la variante embarquée par l'app Capacitor (`mobile/`). Le réglage `KALENDE_TARGET=mobile` change trois choses, et seulement dans ce build :

- les appels d'API partent vers le serveur choisi dans l'app (`kalende.server` dans `localStorage`) au lieu de la même origine ;
- au premier lancement, l'écran « Adresse du serveur » propose `https://app.kalende.fr` et vérifie l'adresse saisie avec `GET /api/v1/meta` ; on en change depuis Paramètres → Appli ;
- la CSP autorise `connect-src 'self' https:` (HTTPS obligatoire, Android refuse le HTTP en clair).

Le build web (`npm run build`), servi par Fastify, garde `connect-src 'self'` et ne contient aucun de ces écrans : `__KALENDE_MOBILE__` retire la logique et l'import `#mobile-server` vaut un composant vide.

Pour qu'une instance auto-hébergée accepte l'app, l'admin renseigne `CORS_ORIGINS=https://localhost,capacitor://localhost` côté API. Sans cette variable, l'app affiche « Impossible de joindre ce serveur ». La session reste dans `sessionStorage` : il faut se reconnecter à chaque ouverture de l'app tant qu'un stockage persistant n'est pas décidé.
