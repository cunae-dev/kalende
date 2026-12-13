# Modèle de données et contrat d'API

> **État du modèle dans la version 0.8.1.**
> Les choix marqués « proposé » ne sont pas validés.
> Contrat : [`openapi.yaml`](openapi.yaml).

## Périmètre validé (#1, #2)

- API Fastify (TypeScript), web SvelteKit statique, **PostgreSQL**.
- Abonnements et charges récurrentes, sans achats ponctuels ni pause (date de fin seulement).
- **0.4 (#71, avec #58)** : un même code et une même image pour le **service** app.kalende.fr (gratuit, plusieurs foyers) et l'installation **chez soi** (un foyer), choisis par `KALENDE_MODE`. Un compte appartient à un seul foyer ; tout est visible par tous les membres du foyer, rien par les autres. Une devise par foyer.
- **0.5 (#85)** : modes renommés `standalone` (un foyer, défaut) et `multi` (plusieurs foyers), tous deux auto-hébergeables ; anciens noms acceptés.
- Multi : inscription publique (`KALENDE_SIGNUP=open`). Standalone : le premier lancement crée l'admin et le foyer (#59). L'admin ajoute les membres.
- Connexion : **adresse mail seule** en multi, sans aucun pseudo ; **pseudo** en standalone, et adresse mail aussi quand SMTP est configuré (#60).
- Un revenu est rattaché à un utilisateur **ou à un prénom sans compte**.
- Alerte quand les prélèvements prévus d'un mois dépassent la limite du foyer (#26).
- Jamais de synchronisation bancaire, pas d'enveloppes de budget.

## Conventions

- Montants : entiers en unité mineure (`amount_cents`), jamais de flottant.
- Devise : code ISO 4217 à 2 décimales. Tout autre code est refusé (422, `unsupported_currency`). Le foyer a une devise d'affichage ; chaque abonnement ou revenu peut avoir la sienne (#82, voir « Devises et conversion »).
- Dates de facturation : dates civiles `YYYY-MM-DD`, sans heure ni fuseau.
- Horodatages techniques (`created_at`, etc.) : UTC.
- « Aujourd'hui » (prochaine échéance, statut) : calculé dans le fuseau du foyer (`household.timezone`, nom IANA).
- Identifiants : `uuid`.
- Erreurs 422 : chaque élément de `errors` porte `field`, un `code` stable à traduire côté client (#83), `message` (français d'appoint, sans garantie de forme) et parfois `params` (`limit`, `format`, `unit`), jamais une valeur envoyée.
- PostgreSQL : montants en `bigint`, dates de facturation en `date`, horodatages en `timestamptz`. Le pilote ne doit pas convertir `date` en instant (le jour pourrait changer avec le fuseau).

## Schéma

```mermaid
erDiagram
    user ||--o{ session : ouvre
    user |o--o{ recurring_entry : "bénéficie (revenu, facultatif)"
    category |o--o{ recurring_entry : classe
    payment_method |o--o{ recurring_entry : paie
    income_type |o--o{ recurring_entry : type
    recurring_entry ||--|{ revision : historise
```

| Table | Colonnes | Contraintes |
|---|---|---|
| `household` | `id` (uuid), `name`, `currency`, `timezone`, `monthly_limit_cents`, `pro_enabled`, `created_at` | une ligne en standalone, plusieurs en multi ; limite facultative, `>= 0` ; `pro_enabled` = option pro/perso (#105), faux par défaut |
| `user` (`app_user`) | `id`, `household_id`, `username`, `email`, `email_verified_at`, `pending_email`, `signup_pending`, `display_name`, `password_hash`, `must_change_password`, `role`, `disabled_at`, `created_at` | `username` : en standalone seulement, unique sur `lower(username)`, vide en multi ; `email` facultatif en base, unique sur `lower(email)` **sur toute l'instance** ; `pending_email` = adresse pas encore confirmée (changement ou invitation), sans unicité ; `signup_pending` = inscription publique pas encore validée ; `password_hash` vide pour un invité qui n'a pas encore choisi son mot de passe ; `role` = `admin` ou `user` ; supprimé seulement sur sa demande (#112), sinon désactivé (sauf inscription jamais validée) ; au moins un admin actif **avec mot de passe** par foyer |
| `instance` | `mode`, `recorded_at`, `demo` | une ligne au plus ; `mode` = `standalone` ou `multi` (0.4 : `selfhost` ou `service`, renommés par la migration 012), noté au premier démarrage |
| `session` | `id`, `user_id`, `token_hash`, `created_at`, `expires_at`, `last_used_at` | `token_hash` unique ; le foyer de la session est celui du compte |
| `email_token` | `id`, `user_id`, `purpose`, `email`, `token_hash`, `code_hash`, `attempts`, `expires_at`, `used_at`, `created_at` | `purpose` = `verify_email`, `reset_password` ou `invite` ; `email` = adresse à laquelle le lien a été envoyé : lui seul est alors prouvé ; empreintes seules ; `token_hash` unique ; un jeton valide au plus par compte et par usage |
| `mail_log` | `id`, `email_hash`, `purpose`, `created_at` | sert à limiter les envois par adresse ; empreinte de l'adresse seulement ; purgé après 24 h |
| `category`, `payment_method`, `income_type` | `id`, `household_id`, `name` | `name` unique **dans le foyer** ; suppression refusée si utilisé (`ON DELETE RESTRICT`) |
| `recurring_entry` | `id`, `household_id`, `direction`, `name`, `currency`, `category_id`, `payment_method_id`, `income_type_id`, `user_id`, `beneficiary_name`, `end_date`, `notes`, `professional`, `created_at`, `updated_at` | `direction` = `expense` ou `income` ; `income` : `income_type_id` obligatoire et **exactement un** de `user_id` ou `beneficiary_name` ; `expense` : les trois vides ; `professional` = marqué pro (#105), faux par défaut ; `currency` = devise de l'entrée, celle du foyer par défaut (#82) ; catégorie, moyen de paiement, type de revenu et compte rattaché du **même foyer** (clés étrangères composites `(household_id, id)`) |
| `revision` | `id`, `entry_id`, `effective_from`, `amount_cents`, `cycle_unit`, `cycle_interval`, `anchor_date`, `created_at` | unique (`entry_id`, `effective_from`) ; `amount_cents >= 0` ; `cycle_unit`, `cycle_interval` et `anchor_date` tous remplis ou tous vides ; `cycle_unit` = `week`, `month` ou `year` ; `cycle_interval >= 1` |

**Un seul objet métier** : l'engagement récurrent (`recurring_entry`). Un abonnement ou une charge est un `expense`, un revenu un `income`. Même calcul d'échéances pour les deux ; l'API les expose sur `/commitments` et `/incomes`.

## Périmètre pro / perso (#105)

- `household.pro_enabled` (faux par défaut) : l'admin l'active par `PATCH /household { proEnabled }`. Désactivée, rien n'est demandé et les totaux ne changent pas.
- `recurring_entry.professional` (faux par défaut) : marqueur commun aux abonnements et aux revenus, accepté par `POST` et `PATCH` des deux routes, rendu dans les listes et dans chaque échéance. Désactiver l'option **ne perd pas** les marqueurs.
- La limite mensuelle ne porte que sur les **dépenses perso** quand l'option est active ; `overLimit` suit cette règle. Sans option, elle porte sur toutes les dépenses.
- `/stats/monthly` et `/stats/annual` ajoutent `byScope` (`personal`, `professional`, chacun avec `expenseCents` et `incomeCents`) **seulement quand l'option est active** ; `expenseCents` et `incomeCents` restent les totaux complets. Le détail par catégorie reste sur l'ensemble.
- Export CSV : colonne `Périmètre` / `Scope`, valeur `Pro` ou `Perso` (`Professional` / `Personal` en anglais), **seulement quand l'option est active**.

Le prénom sans compte est un simple texte sur le revenu : pas de compte, pas de connexion. Rattacher ensuite le revenu à un compte efface le prénom.

Mots de passe et jetons : seules des empreintes sont stockées, aucun secret lisible en base.

**Non stockés, calculés** : échéances, prochaine échéance, périodicité en vigueur, statut (`ended` si `end_date` est passée, sinon `active`), totaux, dépassement de limite.

## Révisions (historique daté)

Prix, périodicité et date de facturation vivent dans `revision`, pas dans l'engagement.

Une révision porte toujours un **montant**. Elle porte une **périodicité** (`cycle_unit`, `cycle_interval`, `anchor_date`) seulement si elle la change : sinon ces trois champs sont vides et la précédente reste en vigueur. Rien n'est recopié, donc corriger une date de facturation vaut aussi pour les changements de prix qui suivent.

- Montant d'une échéance : celui de la dernière révision avec `effective_from <= date`.
- Une périodicité s'applique de la révision qui la porte (incluse) à la prochaine révision qui en porte une (exclue).
- La première révision porte obligatoirement une périodicité, avec `effective_from = anchor_date`. Elle ne peut pas être supprimée.
- Changer le **prix** : nouvelle révision avec le montant seul.
- Changer la **périodicité ou le jour** : nouvelle révision avec montant et périodicité, `anchor_date >= effective_from`. Aucune échéance entre `effective_from` et `anchor_date`.
- Corriger une erreur de saisie : remplacer la révision concernée, action explicite. C'est le seul cas où le passé change.

Refus (422, sauf mention) :

| Cas | Code |
|---|---|
| Nouvelle révision avec `effectiveFrom` antérieure à la première | `before_first_revision` |
| Périodicité avec `anchorDate < effectiveFrom` | `anchor_before_effective` |
| Première révision sans périodicité | `schedule_required` |
| Première révision avec `effectiveFrom` différente de `anchorDate`, ou qui passerait après la deuxième | `invalid_first_revision` |
| Deux révisions à la même date (409) | `duplicate_effective_date` |
| Suppression de la première révision (409) | `first_revision` |

| Test attendu | Résultat |
|---|---|
| Ancre saisie au 15/01 au lieu du 05/01, prix changé au 01/03, puis première révision corrigée au 05/01 | 05/01 et 05/02 à l'ancien prix ; 05/03 au nouveau |
| Changement de prix sur une ancre au 31 | les fins de mois restent identiques |
| Suppression d'une révision qui changeait la périodicité | la périodicité précédente reprend, y compris après les prix suivants |

## Règles de périodicité (côté API uniquement)

1. Échéance n = `anchor_date` + n × `cycle_interval` × `cycle_unit`, n ≥ 0.
2. Toujours calculée **depuis l'ancre**, jamais depuis l'échéance précédente.
3. Si le jour n'existe pas dans le mois visé, prendre le dernier jour du mois.
4. Hebdomadaire : ancre + n × 7 × intervalle jours.
5. Aucune échéance après `end_date` (`end_date` incluse).

| Ancre | Cycle | Échéances | Test attendu |
|---|---|---|---|
| 2027-01-15 | 1 mois | 15/01, 15/02, 15/03 | mensuel |
| 2027-01-31 | 1 mois | 31/01, 28/02, 31/03, 30/04 | fin de mois |
| 2028-01-31 | 1 mois | 31/01, 29/02, 31/03 | février bissextile |
| 2028-02-29 | 1 an | 29/02/2028, 28/02/2029 … 29/02/2032 | annuel |
| 2027-11-30 | 3 mois | 30/11/2027, 29/02/2028, 30/05/2028 | trimestriel |
| 2027-03-27 | 1 semaine | 27/03, 03/04 | changement d'heure sans effet |

Fuseau, à tester aussi : à `2027-01-31T23:30:00Z`, un foyer `Europe/Paris` est le 01/02.

## Coûts, estimation annuelle et limite mensuelle

- Total d'un mois ou d'une année = somme des échéances de la période, au montant de la révision applicable.
- Estimation annuelle = même somme sur l'année civile, échéances futures comprises, avec sa date de calcul (`computedOn`). Pas de lissage : un abonnement annuel compte dans son mois de prélèvement.
- `GET /stats/annual?year=AAAA` (#15) : totaux de l'année, `byCategory` (dépenses par catégorie, `null` = sans catégorie), `byMonth` (12 mois, mêmes montants que `/stats/monthly`), `previousYear` (évolution d'une année sur l'autre), et les mêmes indicateurs de conversion que le mois.

Limite du foyer (#26) :

- Un seul montant mensuel, comparé au total des **dépenses prévues** du mois (échéances passées et à venir). Les revenus n'entrent pas dans le calcul.
- Réglée par l'admin, facultative ; `overLimit` vaut vrai si le total est **strictement** supérieur.
- La limite actuelle s'applique à tous les mois affichés : elle n'a pas d'historique.
- Signalement : chaque mois de `/stats/monthly` donne `limitCents` et `overLimit`. Sans limite : `null` et `false`.

| Test attendu (limite 100,00) | `overLimit` |
|---|---|
| sans limite | faux |
| total 99,99 | faux |
| total 100,00 | faux |
| total 100,01 | vrai |

## Devises et conversion (#82, décidé le 29/11)

Remplace « un foyer, une devise » (#2) : le foyer garde **sa** devise (affichage, totaux, limite) ; chaque abonnement ou revenu a la sienne (`recurring_entry.currency`, défaut : celle du foyer).

- **Taux** : table `exchange_rate` (`quote`, `rate_e8`, `rate_date`, `fetched_at`), un seul taux par devise, le dernier connu, base EUR : 1 EUR = `rate_e8` / 10⁸. Aucune donnée d'un foyer.
- **Source** : `KALENDE_RATES_URL`, par défaut Frankfurter v2 (`https://api.frankfurter.dev/v2/rates?base=EUR` : taux de référence, sans clé, hébergeable). Appel par le serveur seul, au démarrage puis toutes les 12 h, adresse fixe, sans redirection, 10 s et 2 Mo au plus. `off` : aucun appel, seule la devise du foyer. Un échec garde les taux connus.
- **Devises acceptées** : ISO 4217 à 2 décimales (cryptomonnaies et devises sans centimes ignorées), avec un taux connu pour elle **et** pour la devise du foyer. Sinon 422 `no_exchange_rate` (champ `currency`). `GET /currencies` les liste.
- **Montants** : toujours en centimes entiers dans la devise de l'entrée. Conversion seulement à la lecture, en entiers : `cents × taux(cible) / taux(source)`, arrondi au centime le plus proche (demi vers le haut).
- **Lectures** : abonnements et revenus dans leur devise ; `/occurrences` ajoute `householdAmountCents` ; `/stats/monthly` donne les totaux dans la devise du foyer, avec `approximate` (au moins une conversion), `expenseApproximate` et `incomeApproximate` (« ≈ » sur ce total seulement, #88), `rateDate` (plus ancien taux utilisé) et `missingRates` (échéance sans taux, hors totaux).
- **Limite du foyer** : dans la devise du foyer, comparée au total converti.
- **Taux** : le dernier connu, pas celui du jour de l'échéance (pas d'historique).
- Changer la devise du foyer reste refusé dès qu'une entrée existe (`currency_locked`), comme avant.
## Langue du compte (#83, lot 3)

- `app_user.locale` : `fr` ou `en`, `NULL` si jamais choisie (français). Donnée à l'inscription ou au premier lancement (`locale`, facultatif), modifiable par `PATCH /auth/me` sans mot de passe, rendue dans `User.locale`.
- Un membre ajouté par un admin (invitation ou mot de passe provisoire) reçoit la langue de cet admin.
- **Mails** : dans la langue du destinataire. Modèles dans `api/mails/` (français) et `api/mails/<langue>/` ; un fichier absent dans une langue est pris en français. « Compte existant » part dans la langue du compte qui tient l'adresse. La durée de validité (`expiresIn`) est écrite dans la langue du mail.
- **Listes préremplies** : un nouveau foyer reçoit ses catégories et ses types de revenu dans la langue de son premier compte (`DEFAULTS` dans `defaults.ts`) ; **aucun moyen de paiement** n'est prérempli (#104), le foyer ajoute les siens au premier login. Les foyers existants ne changent pas.
- Ajouter une langue : `LOCALES` (`locale.ts`), la contrainte de `app_user.locale`, `api/mails/<langue>/` et `DEFAULTS`.
- Restent en français : journaux du serveur et commandes serveur (`cli`).
## Bibliothèque d'icônes (#81, décidé le 29/11)

Source : dashboard-icons (Apache-2.0). Ni SVG ni appel depuis le navigateur.

- **Liste figée dans l'image** : `api/assets/icon-library.json`, noms et alias seulement (ni auteurs ni adresses), épinglée sur un commit. Régénérée à la main par `node api/scripts/icon-library.ts <commit>`. Notice : `api/assets/NOTICE`.
- `GET /icon-library?q=` : recherche dans cette liste, sur le serveur ; la saisie ne part vers aucun tiers. 24 résultats au plus.
- `GET /icon-library/{name}/preview` (#93) : aperçu de l'icône `<KALENDE_ICON_LIBRARY><name>.png`, pour un nom de la liste figée seulement (404 sinon, jamais une adresse) ; sans redirection, 10 s, `KALENDE_ICON_MAX_BYTES` au plus, PNG ou WebP. Route publique (aucune donnée de foyer) : le web l'affiche dans une `<img>`. Cache serveur de 24 h, 256 images et 8 Mio au plus, appels simultanés regroupés ; le navigateur garde l'image un jour et revalide par `ETag`.
- `PUT /commitments/{id}/icon/library` `{ name }` : nom contrôlé contre la liste (422 `unknown_icon` sinon), abonnement du foyer (404 avant tout téléchargement), puis téléchargement de `<KALENDE_ICON_LIBRARY><name>.png` : sans redirection, 10 s, `KALENDE_ICON_MAX_BYTES` au plus pendant la lecture (413). Contenu contrôlé par `detectIconType` : PNG ou WebP, sinon 502 `icon_library_unavailable`. Enregistrée comme une icône envoyée : même table, même lecture, même suppression. 30 choix par minute et par client.
- `KALENDE_ICON_LIBRARY` : vide = `raw.githubusercontent.com/homarr-labs/dashboard-icons/<commit>/png/` ; une adresse de miroir au même format, finie par `/` ; `off` = désactivée (les trois routes répondent 409 `icon_library_disabled`). `GET /meta` donne `iconLibrary`.
- Marques : noms et logos restent à leurs titulaires (voir la notice).

## Mode démo (#65)

`KALENDE_DEMO=on` (défaut `off`) fait d'une instance une démo publique (demo.kalende.fr). Pensé pour une base **à elle**.

- **Comptes publics**, un par langue (#88), même mot de passe `demo-kalende` : pseudo `demo` (adresse `demo@demo.kalende.fr`), admin de « Démo Kalende » en français ; pseudo `demo-en` (adresse `demo-en@demo.kalende.fr`), admin de « Kalende demo » en anglais, mêmes données traduites. `GET /meta` donne `demo.accounts.fr` et `demo.accounts.en` ; `demo.identifier` reste le compte français. `GET /meta` rend `demo: { identifier, password }` (pseudo en standalone, adresse en multi), `null` hors démo.
- **Données d'exemple fictives**, par foyer : 11 abonnements (dont un changement de prix, un arrêté et un en USD si le taux est connu) et 4 revenus, datés autour du jour de la remise à zéro ; limite de 4 500,00 €.
- **Remise à zéro** : `node api/dist/cli.js demo-reset` (avec `KALENDE_DEMO=on`) efface **tous** les foyers, comptes et sessions de la base, puis recrée l'exemple. Le minuteur est côté serveur (côté hébergement). Au premier démarrage sur une base vide, l'exemple est créé seul.
- **Bloqué (403 `demo_mode`)** : changement et oubli du mot de passe, renvoi ou confirmation d'adresse, `PATCH /auth/me` autre que `locale`, ajout, modification et mot de passe provisoire des membres, nom du foyer, envoi d'une icône (`PUT /commitments/{id}/icon`). Jamais de mail, même avec SMTP réglé ; inscription fermée (`KALENDE_SIGNUP=open` refusé). Le reste (saisie, suppression, limite, langue, bibliothèque d'icônes) est libre et effacé à la remise à zéro.
- **Garde-fous** : la base est marquée démo (`instance.demo`, migration 011). `KALENDE_DEMO=on` est refusé au démarrage, et `demo-reset` aussi, sur une base qui a des comptes sans cette marque ; une base marquée refuse de démarrer sans `KALENDE_DEMO=on`. Tous les refus tombent avant la moindre écriture.

## Protections de l'application (#75, 0.6)

Valeurs proposées, dans `api/src/limits.ts` et `api/src/login-limit.ts` :

| Protection | Valeur | Réponse |
|---|---|---|
| Échecs de connexion par compte (pseudo et adresse comptent ensemble ; identifiant inconnu compté de même, par empreinte) | 10 en 15 minutes, puis blocage jusqu'à la fin de la fenêtre ; un succès remet à zéro | 429 `too_many_attempts`, `Retry-After` |
| Essais par adresse IP sur connexion, inscription, validation, invitation, mot de passe | 10 par minute (inchangé), comptés dès l'arrivée de la requête | 429 `rate_limited` |
| Débit des autres routes de `/api/v1` | 300 requêtes par minute et par compte connecté (par adresse IP sans session) | 429 `rate_limited` |
| Abonnements et revenus d'un foyer | 1 000 ensemble | 409 `limit_reached`, champ `entries` |
| Entrées d'une liste (catégories, moyens de paiement, types de revenu) | 200 par liste | 409, champ du type de liste |
| Révisions d'un abonnement ou d'un revenu | 500 | 409, champ `revisions` |
| Comptes d'un foyer (invités compris) | 50 | 409, champ `members` |
| Icônes d'un foyer | 50 Mio au total (l'icône remplacée ne compte pas) | 409, champ `icon` |

`errors[0].params.limit` donne la valeur. La table `login_failure` (migration 013) ne garde ni identifiant en clair ni adresse IP ; elle est purgée chaque heure (lignes de plus d'un jour).

**Empreintes** : scrypt N = 2^15, r = 8, **p = 3** (OWASP, même mémoire qu'avant : 32 Mio). Une empreinte d'avant (p = 1) reste valable et est recalculée à la connexion suivante.

**Validation d'inscription** : `POST /auth/verify` (lien ou code) d'une inscription en attente exige `password`, le mot de passe choisi à l'inscription. Sans lui : 422 `password_required` ; faux : 422 `invalid_password`, compté comme un échec de connexion du compte. Dans les deux cas, le lien ou le code reste valable. Un tiers qui réinscrit l'adresse avec son propre mot de passe ne peut donc plus faire valider le compte par la personne qui reçoit le mail. La confirmation d'une nouvelle adresse d'un compte existant ne change pas (pas de mot de passe).

## Export CSV (#100, 0.6)

`GET /export/entries.csv` : abonnements et revenus du foyer de la session, une ligne par entrée (montant en vigueur, périodicité, prochaine échéance, état, listes, bénéficiaire, notes). UTF-8 avec BOM et CRLF ; en-têtes dans la langue du compte. Par défaut `;` et virgule décimale ; `?separator=comma` : `,` et point. Protection contre l'injection de formules : une cellule commençant par `= + - @`, une tabulation ou un retour chariot est précédée d'une apostrophe. Export seul : l'import viendra plus tard (#25).

## Jetons personnels (#67, 0.6)

Table `api_token` (migration 014) : `id`, `user_id`, `name`, `token_hash` (SHA-256), `scope` (`read` ou `write`), `created_at`, `expires_at` (facultatif), `last_used_at` (noté au plus toutes les 5 minutes).

- Valeur `kal_` + 43 caractères, rendue **une seule fois** à la création (`POST /auth/tokens`) ; seule l'empreinte est gardée. 20 jetons au plus par compte (409 `limit_reached`, champ `tokens`).
- `Authorization: Bearer kal_…` : même compte, même foyer qu'une session. `read` : `GET` et `HEAD` seulement (403 `token_read_only`). Jamais, quel que soit le droit : `/auth/*` sauf `GET /auth/me`, écritures de `/users` (403 `token_forbidden`). Les jetons se gèrent donc avec une session seulement.
- Révocation : `DELETE /auth/tokens/{id}` (le sien seulement, sinon 404). Tous les jetons d'un compte tombent avec ses sessions : changement ou réinitialisation du mot de passe, mot de passe provisoire, compte désactivé.
- Expirés : 401 ; supprimés par le nettoyage un jour après. Compte désactivé ou mot de passe provisoire à changer : 401 ou 403 comme une session.
- Démo : création refusée (403 `demo_mode`).

## Multi-foyer et isolation (#31)

- `household_id` sur `app_user`, `category`, `payment_method`, `income_type`, `recurring_entry` ; une révision et une session héritent du foyer par leur engagement ou leur compte.
- **Le foyer vient toujours de la session**, jamais d'un paramètre : aucune route ne prend de `householdId`.
- Chaque lecture et chaque écriture filtre par ce foyer. Un identifiant d'un autre foyer répond **comme un identifiant inconnu** : 404 dans le chemin (`/commitments/{id}`, `/users/{id}`, `/entries/{id}/revisions/…`, `/references/{kind}/{id}`), 422 sur le champ dans le corps (`categoryId`, `paymentMethodId`, `incomeTypeId`, `userId`). Aucune réponse ne distingue « absent » de « d'un autre foyer ».
- En base, des clés étrangères composites `(household_id, id)` empêchent aussi un rattachement entre foyers, même en cas d'oubli dans le code.
- Totaux, échéances, listes : seulement le foyer de la session.
- Noms uniques (catégories, etc.) : par foyer. Deux foyers peuvent avoir « Streaming ».

Test attendu (#31) : deux foyers ; pour **chaque route**, le foyer B ne lit, ne modifie ni ne supprime rien du foyer A (404 ou 422), et les listes et totaux de B ignorent A.

## Modes : `KALENDE_MODE` (#71, renommés en 0.5 par #85)

`KALENDE_MODE=standalone` (**défaut**, un foyer) ou `multi` (plusieurs foyers ; app.kalende.fr). Les deux s'hébergent soi-même. Toute autre valeur est refusée au démarrage.

**Anciens noms (0.4)** : `selfhost` (= `standalone`) et `service` (= `multi`) restent acceptés, avec un avertissement au journal du serveur et des commandes. La migration `012_modes.sql` renomme le mode noté en base ; avant elle, une base 0.4 est lue sous les nouveaux noms. `GET /meta` rend `standalone` ou `multi` (le web lit aussi les anciens noms d'un serveur 0.4). Le code d'erreur `service_mode` devient `multi_mode`. Une image 0.4 ne redémarre pas sur une base passée en 0.5 : revenir en arrière demande la sauvegarde d'avant.

| | `multi` (app.kalende.fr) | `standalone` |
|---|---|---|
| Identifiant de connexion | adresse mail | pseudo ; adresse aussi si SMTP |
| Pseudo | jamais demandé ni affiché | obligatoire |
| `KALENDE_SIGNUP=open` | possible, SMTP exigé | **refusé au démarrage** |
| Premier lancement avec code | non | si aucun compte n'existe |
| Mot de passe provisoire | non | oui |
| Ajouter un membre | invitation par mail | mot de passe provisoire, ou invitation si SMTP |
| SMTP | facultatif pour se connecter ; exigé pour l'inscription, l'invitation et le mot de passe oublié | facultatif |

**Mise à jour depuis la 0.3** : une base déjà passée par la 0.3, avec au moins un compte, **refuse de démarrer sans `KALENDE_MODE`** tant qu'aucun mode n'y est noté. app.kalende.fr ne change ainsi pas de mode en silence. Une base neuve, ou venue de la 0.2, prend `standalone`.

**Mode noté en base** : au premier démarrage 0.4, le mode retenu est enregistré (table `instance`). Ensuite :

| `KALENDE_MODE` | Effet |
|---|---|
| absente ou vide | le mode noté s'applique |
| égale au mode noté | démarrage normal |
| différente | **refus de démarrer avant toute écriture**, avec un message qui donne le mode noté |

- **Le mode d'une base ne change pas**, sous l'ancien comme le nouveau nom. Une base neuve démarrée avec le mauvais mode, encore sans compte, se recrée.
- `KALENDE_SIGNUP=open` est jugé sur le mode retenu, lui aussi avant toute écriture.
- Les commandes serveur suivent la même règle.

## Premier lancement, standalone (#59)

`setupRequired` vaut vrai **en `standalone` tant qu'aucun compte n'existe**.

`POST /setup` : `code`, `username`, `password`, `displayName`, `householdName`, `currency`, `timezone`, `email` facultatif. Crée en une transaction le foyer, ses catégories et types de revenu usuels (#50 ; liste dans `api/src/defaults.ts`) et le compte **admin**, puis ouvre sa session (201). Aucun moyen de paiement n'est prérempli (#104). Aucun SMTP nécessaire.

**Adresse saisie au premier lancement** : SMTP configuré, le lien de confirmation (`confirm-email`, 30 min) part aussitôt ; sans SMTP, elle reste non confirmée. Dans les deux cas, la réponse donne `emailVerified: false` : la connexion par cette adresse attend la confirmation. Même règle pour un membre créé avec un mot de passe provisoire (#72).

| Cas | Réponse |
|---|---|
| mode `multi`, ou un compte existe déjà | 409 `setup_unavailable`, quel que soit le code |
| code faux | 403 `invalid_setup_code` |
| deux demandes en même temps | verrou en base : une seule réussit |
| plus de 10 essais par minute et par client | 429 |

**Code d'installation** : il prouve que la personne a la main sur le serveur.

- Le serveur en génère un à chaque démarrage tant que `setupRequired` est vrai et l'écrit dans son journal (16 caractères aléatoires, 80 bits, en 4 groupes ; tirets, espaces et casse ignorés à la saisie). Il reste en mémoire : rien en base.
- `KALENDE_SETUP_CODE` (facultative, 16 caractères au moins, sinon refus au démarrage) le remplace ; rien n'est alors écrit au journal.
- Dès qu'un compte existe, aucun code n'est généré et la variable est ignorée.

## Inscription publique et validation (service, #31, #32)

Comme en 0.3. `POST /auth/signup` (adresse, mot de passe, nom affiché, nom du foyer, devise, fuseau, **aucun pseudo**) crée le foyer et le compte **admin**, en attente (`signup_pending`). **202 identique** dans tous les cas. Fermée, ou en `standalone` : 403 `signup_closed`.

| Situation de l'adresse | Effet |
|---|---|
| inconnue | foyer et compte créés ; mail de validation |
| inscription **en attente** (`signup_pending`) | remplacée ; nouveau mail |
| tout autre compte, adresse vérifiée ou non | rien n'est créé ni modifié ; mail « un compte existe déjà » |

**Correction** : en 0.3, « en attente » voulait dire « adresse non vérifiée avec un mot de passe ». En 0.4, des comptes ordinaires sont dans ce cas : seul `signup_pending` compte.

- Mail de validation : lien et code à 6 chiffres, 30 min, usage unique, 5 essais de code ; seules les empreintes sont stockées (code haché avec `KALENDE_SECRET`).
- `POST /auth/verify` (jeton, ou adresse et code) : pour une inscription en attente, **201 avec une session**.
- `POST /auth/verify/resend` : 202 identique ; mail seulement si une inscription est en attente.
- Connexion avant validation : mot de passe faux → 401 ; juste → 403 `email_not_verified`.
- Inscriptions jamais validées supprimées après **7 jours**, avec leur foyer vide.

## Connexion, pseudo et adresse mail (#60)

**Connexion** : `POST /auth/login` avec `identifier` et `password`. L'ancien champ `email` n'est plus accepté.

| `identifier` | `multi` | `standalone` sans SMTP | `standalone` avec SMTP |
|---|---|---|---|
| adresse **vérifiée** | accepté, avec ou sans SMTP | refusé | accepté |
| adresse non vérifiée | refusé | refusé | refusé |
| pseudo (sans `@`) | refusé | accepté | accepté |

- Inscription en attente avec le bon mot de passe : 403 `email_not_verified`. Tout autre refus : même 401 `invalid_credentials`, même durée.
- Limite de 10 essais par minute et par adresse IP. Après 10 échecs en 15 minutes pour un compte, la connexion est aussi bloquée jusqu’à la fin de cette fenêtre (#75). Le délai figure dans `Retry-After`.

**Pseudo** (`standalone`) : `^[A-Za-z0-9._-]{3,50}$` (règle de la 0.2), unique sur l'instance sans tenir compte de la casse. En multi, `username` vaut `null` dans les réponses et toute demande de pseudo répond 403 `multi_mode`.

**Adresse mail** : unique sur l'instance. « Vérifiée » quand la personne a prouvé qu'elle la reçoit, ou quand l'admin du serveur l'attribue avec `set-email`.

**Mon compte** : `PATCH /auth/me` (`username`, `displayName`, `email`). `currentPassword` obligatoire si le pseudo ou l'adresse change ; limite par client. Pseudo pris : 409 `username_taken`.

- **Avec SMTP**, une nouvelle adresse reste en attente (`pending_email`) : l'ancienne sert tant que le lien envoyé à la nouvelle n'est pas suivi. Réponse identique même si la nouvelle appartient à un autre compte (elle reçoit alors « un compte existe déjà »).
- **`standalone` sans SMTP**, l'adresse est enregistrée telle quelle, non vérifiée (409 `email_taken`).
- **`multi` sans SMTP**, l'adresse ne peut pas changer (409 `mail_disabled`) : sans confirmation possible, la personne perdrait son identifiant.
- `email: null` la retire ; en multi, refusé (409 `email_required`).
- `POST /auth/email/verification` (connecté) envoie le lien, à l'adresse en attente ou pas encore vérifiée. `POST /auth/verify` avec ce jeton répond **204, sans ouvrir de session**.
- Un lien ne prouve que l'adresse à laquelle il a été envoyé : changée entre-temps, il est refusé.

## Mot de passe perdu (#34, #60)

| Situation | Chemin |
|---|---|
| SMTP configuré | la personne demande un lien : `POST /auth/password/forgot` |
| en standalone, sans SMTP ou sans adresse | un admin génère un mot de passe provisoire : `POST /users/{id}/temporary-password` |
| en standalone, l'admin lui-même, sans autre admin ni mail | commande serveur `reset-password` |

- `POST /auth/password/forgot` : `identifier` (adresse ; en standalone aussi pseudo). 202 identique dans tous les cas ; le lien ne part que vers l'adresse **vérifiée** d'un compte actif, ou celle d'une inscription en attente. Sans SMTP : 409 `mail_disabled`.
- Lien valable **30 min**, usage unique ; un nouveau lien invalide l'ancien.
- `POST /auth/password/reset` : nouveau mot de passe et jeton du lien, ou identifiant de connexion et code à six chiffres, → 204, toutes les sessions révoquées, pas de session ouverte. Le code et le lien du même mail partagent une validité de 30 minutes et un usage unique. Cinq codes erronés bloquent le code. Le lien reste utilisable jusqu’à son expiration. Preuve inconnue, expirée ou utilisée : même 422 `invalid_token`.

**Mot de passe provisoire** (`standalone` seulement ; sinon 403 `multi_mode`)

- Généré par le serveur (16 caractères aléatoires), rendu **une seule fois**, jamais stocké en clair ni journalisé.
- `mustChangePassword` devient vrai : la session ne permet que `GET /auth/me`, `PUT /auth/password` et `POST /auth/logout` ; le reste répond 403 `password_change_required`. Le nouveau mot de passe doit différer.
- Le générer révoque les sessions et les liens en attente. Pas d'expiration.

## Membres du foyer (#60)

`POST /users` (admin), selon `access` :

| `access` | Champs | Où | Réponse |
|---|---|---|---|
| `invitation` | `email`, `displayName`, `role` | SMTP configuré (sinon 409 `mail_disabled`) | **202 identique** |
| `temporary_password` | `username`, `displayName`, `role`, `email` facultatif | `standalone` (sinon 403 `multi_mode`) | **201** avec `user` et `temporaryPassword` ; 409 `username_taken` ou `email_taken` |

- **Adresse saisie par l'admin** (#72), au premier lancement ou avec un mot de passe provisoire : elle reste non confirmée (`emailVerified: false`) ; SMTP configuré, le lien de confirmation (`confirm-email`, 30 min) part aussitôt. Sans SMTP, aucun mail. Le mot de passe provisoire n'est jamais envoyé par mail. Lien expiré : la personne en redemande un depuis son compte.

- Invitation : **un compte invité apparaît dans le foyer** (sans mot de passe, adresse en `pending_email` ; en standalone, pseudo aléatoire `membre-…`). Seul le mail diffère : adresse libre → « choisis ton mot de passe » (72 h) ; adresse déjà prise, même dans un autre foyer → « un compte existe déjà », et cet invité ne pourra pas être activé (l'admin le désactive). La liste des membres ne dit donc pas si une adresse a un compte. Une adresse déjà tenue par un membre **du même foyer** qui a un mot de passe ne crée rien.
- Accepter (`POST /auth/password/reset` avec le jeton) : `pending_email` devient `email`, vérifiée. Adresse prise entre-temps : 422 `invalid_token`.
- Inviter à nouveau la même adresse dans le même foyer renvoie l'invitation, sans second compte.
- `PATCH /users/{id}` (admin) : `displayName`, `role`, `disabled`, et `username` en `standalone`. L'adresse ne se change que par la personne ou sur le serveur.
- `GET /household` donne à l'admin `memberAccess` (les valeurs d'`access` possibles ici), pour que le web n'affiche que celles-là. En service sans SMTP, la liste est vide.
- La liste (admin) donne `username`, `email`, `pendingEmail`, `emailVerified`, `passwordSet`, `mustChangePassword`. Un non-admin ne voit que `id` et `displayName`.
- Au moins un admin actif **qui a un mot de passe** par foyer (409 `last_admin`) : un invité ne compte pas.

## Icône personnalisée d'un abonnement (#52, validé le 29/11)

- **Stockage en base**, table `commitment_icon` (`entry_id` clé et clé étrangère vers l'abonnement, `ON DELETE CASCADE` ; `household_id` ; `content_type` ; `data` en `bytea` ; `byte_size` ; `sha256` ; `updated_at`). Une icône au plus par abonnement.
  - Pour : rien à monter ni à sauvegarder en plus (la sauvegarde chiffrée de la base la couvre déjà), isolation par foyer et suppression avec l'abonnement garanties par la base, une seule image Docker sans volume.
  - Contre : la base grossit, au plus de `KALENDE_ICON_MAX_BYTES` par abonnement (1 Mo par défaut). Pour quelques centaines d'abonnements, quelques centaines de Mo au pire ; en pratique une icône pèse quelques Ko.
  - Autre choix possible : fichiers sur un volume Docker. Plus léger pour la base, mais un volume de plus à sauvegarder et restaurer avec elle, et une isolation à faire dans le code seulement.
- **Envoi** : `PUT /commitments/{id}/icon`, corps = le fichier brut avec son `Content-Type`. Aucune dépendance (pas de multipart) et pas le surcoût de 33 % du base64.
- **Formats acceptés** : PNG, JPEG, WebP, AVIF, **vérifiés sur le contenu** (signature des premiers octets) :
  - PNG : `89 50 4E 47 0D 0A 1A 0A` ;
  - JPEG : `FF D8 FF` ;
  - WebP : `RIFF` … `WEBP` (octets 0–3 et 8–11) ;
  - AVIF : boîte `ftyp` (octets 4–7) dont la marque principale ou une marque compatible est `avif` ou `avis`.
  Le type déclaré doit correspondre au contenu. SVG refusé (type `image/svg+xml` : 415 ; contenu SVG sous un autre type : 422).
- **Taille** : `KALENDE_ICON_MAX_BYTES`, **1 048 576 octets (1 Mo) par défaut**, réglable de 1 à 10 485 760, autre valeur refusée au démarrage. Au-delà : 413 `icon_too_large`, sans lire le reste.
- **Pas de redimensionnement ni de lecture des dimensions** : cela demanderait une bibliothèque d'images. Le web affiche l'icône à taille fixe.
- **Lecture** : `GET /commitments/{id}/icon` avec le type enregistré, `X-Content-Type-Options: nosniff`, `Content-Security-Policy: default-src 'none'; sandbox`, `Cache-Control: private, no-cache` (l'adresse ne change pas quand l'icône change : le navigateur revalide à chaque fois), `ETag` = `iconVersion` (304 si inchangé). Jeton Bearer obligatoire comme partout : le web la charge par `fetch` et l'affiche en URL `blob:` (la CSP du web doit permettre `img-src blob:`).
- **Droits** : tout membre du foyer envoie, remplace ou retire l'icône, comme il modifie l'abonnement. Abonnement d'un autre foyer, inconnu, ou sans icône : 404.
- **`Commitment.iconVersion`** : empreinte de l'icône (ou `null`), pour que le web sache quand la recharger.
- Revenus : pas d'icône en 0.3.1.

## Mails et SMTP (#32, #60)

- Variables inchangées : `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE` (`tls` ou `starttls`), `SMTP_USER`, `SMTP_PASSWORD`, `SMTP_FROM`. Avec `SMTP_HOST`, `KALENDE_PUBLIC_URL` et `KALENDE_SECRET` sont obligatoires. Aucun code propre à un fournisseur : le service passera par des comptes OVH, en standalone on prend celui qu'on veut.
- Sans `SMTP_HOST`, tout fonctionne sauf les mails ; `/meta` donne `mailEnabled: false`.
- Mails : validation d'inscription, compte existant, invitation, mot de passe oublié, et `confirm-email` (lien seul).
- Envoi hors de la requête ; **3 mails par adresse et par heure** ; journaux sans adresse, jeton ni code.
- **Nettoyage** (correction) : il supprimait les admins seuls, non vérifiés, de plus de 7 jours, avec leur foyer. Il ne supprime plus que les inscriptions `signup_pending` de plus de 7 jours dont le foyer n'a ni autre compte ni engagement. Il tourne avec ou sans SMTP.

## Commandes serveur (#60)

`node api/dist/cli.js <commande>`, lancées par la personne qui héberge. Aucune ne lit les données financières. `<compte>` = pseudo ou adresse.

| Commande | Rôle | Mode |
|---|---|---|
| `list-users` | pseudo, nom affiché, adresse, rôle, état, foyer | les deux |
| `household create <nom> <adresse \| ->` | nouveau foyer et son admin en attente, lien d'invitation à usage unique de 7 jours, sans mail | `multi` |
| `invitation renew <adresse \| ->` | nouveau lien pour une invitation en attente ; l'ancien est annulé | `multi` |
| `reset-password <compte>` | mot de passe provisoire affiché une fois, sessions révoquées | `standalone` |
| `enable-user <compte>` | réactive un compte désactivé | les deux |
| `set-role <compte> <admin\|user>` | change le rôle (sans retirer le dernier admin) | les deux |
| `set-email <compte> <adresse \| ->` | attribue une adresse, considérée vérifiée | les deux |

## Mise à jour d'une instance 0.2 ou 0.3

**Copie de la base obligatoire avant la mise à jour.** **Définir `KALENDE_MODE`** avant le premier démarrage de la 0.4 sur une base 0.3 ; il est alors noté en base. Revenir en arrière = restaurer la copie avec l'ancienne image.

La migration tourne au démarrage, une fois, dans une transaction. **Elle ne supprime ni ne désactive rien.**

1. Ajout de `app_user.pending_email`, `signup_pending`, `must_change_password` et de `email_token.email`.
2. `signup_pending` = vrai pour les inscriptions 0.3 jamais validées (adresse non vérifiée, mot de passe défini, admin seul de son foyer, aucun engagement ni revenu). Elles gardent le comportement de la 0.3.
3. Table `instance` (migration à part) : le mode du premier démarrage y est noté.
4. Pseudos, mots de passe, rôles, sessions, adresses, vérifications, foyers et données : inchangés.

**En `standalone`, comptes sans pseudo** (créés en 0.3) : un pseudo leur est attribué au démarrage, du plus ancien au plus récent :

- base : le nom affiché, sinon la partie de l'adresse avant `@` ;
- accents retirés, minuscules, tout autre caractère que `a-z 0-9 . _ -` remplacé par `-`, `.`, `_` et `-` retirés aux deux bouts, 40 caractères au plus ;
- moins de 3 caractères : `membre` ; déjà pris : suffixe `-2`, `-3`, etc.

En `multi`, aucun pseudo n'est créé ; les anciens restent en base sans être affichés.

**app.kalende.fr** (`KALENDE_MODE=multi`) : le compte existant se connecte comme avant, avec son adresse et son mot de passe, **même sans SMTP**.

**Chez soi sans SMTP**, l'adresse ne permet plus de se connecter : la personne qui héberge lit les pseudos avec `list-users`.

Plusieurs foyers déjà en base et `standalone` : tous gardés et isolés ; aucun nouveau ne peut être créé.

## Compatibilité de l'app mobile (#44)

L'app embarque son propre web : sa version et celle du serveur peuvent différer.

- `GET /meta` reste public : `name: "kalende"`, `version`, `signupOpen`, et en plus `mode`, `setupRequired`, `mailEnabled`. `mode` dit quel champ demander : adresse (`multi`) ou pseudo (`standalone`). Une app 0.4 qui ne voit pas `mode` affiche « Mets à jour ton serveur Kalende (0.4 au moins) ».
- `setupRequired: true` : l'app demande de terminer l'installation depuis un navigateur.
- `https://app.kalende.fr` reste l'adresse proposée ; on peut saisir celle de son installation.
- La connexion n'accepte plus l'ancien champ `email`. Aucune app n'est publiée ; un build d'essai est à reconstruire.
- `CORS_ORIGINS` reste désactivé par défaut ; l'exemple d'installation donne la ligne `https://localhost,capacitor://localhost`.

## Comptes et droits

| Action | Admin | Utilisateur |
|---|---|---|
| Lire engagements, revenus, calendrier, totaux, limite | ✓ | ✓ |
| Créer et modifier engagements et revenus (y compris ceux d'un autre) | ✓ | ✓ |
| Ajouter ou corriger une révision | ✓ | ✓ |
| Gérer catégories, moyens de paiement, types de revenu | ✓ | ✓ |
| Supprimer un engagement ou un revenu, avec son historique | ✓ | — |
| Supprimer une révision | ✓ | — |
| Ajouter des membres, gérer les comptes du foyer (mot de passe provisoire compris, en standalone), réglages du foyer et limite mensuelle | ✓ | — |
| Purger les données financières du foyer (#112) | ✓ | — |
| Supprimer son propre compte (#112), avec son mot de passe | ✓ | ✓ |
| Changer son nom affiché, son adresse, son mot de passe (en standalone, son pseudo) | ✓ | ✓ |

Arrêter un abonnement se fait avec `end_date` : l'historique et les totaux passés restent.

**Purge (#112)** : `POST /household/purge` `{ confirm: "<nom du foyer>", password }`, admin seulement, supprime abonnements, revenus, révisions, icônes, catégories, moyens de paiement et types de revenu du foyer. Le foyer, ses réglages, ses comptes, ses sessions et ses jetons restent. Le mot de passe de l'admin est exigé. Un jeton d'API ne peut pas purger.

**Suppression de son compte (#112)** : `DELETE /auth/me` `{ password, deleteHousehold? }`. Les revenus dont le compte est le bénéficiaire sont supprimés avec lui ; les autres données du foyer restent. Le dernier membre emporte le foyer. Un admin qui n'est pas le dernier membre ne peut partir que s'il reste un autre admin actif avec mot de passe, ou en cochant `deleteHousehold` (supprime le foyer et tous ses comptes). Un jeton d'API ne peut pas supprimer un compte.

- Connexion par jeton opaque (`Authorization: Bearer`), identique web et mobile, révocable.
- Premier administrateur d'un foyer : l'inscrit (`POST /auth/signup`), ou en standalone le premier lancement (`POST /setup`).
- Désactiver un compte ou changer son mot de passe révoque ses sessions.
- Tentatives de connexion limitées. Aucune donnée personnelle dans les journaux (ni adresse mail).

## Connexion : précisions

- Identifiant : selon le mode (voir « Connexion, pseudo et adresse mail »), sans tenir compte de la casse ni des espaces autour.
- Jeton `Bearer` sur web et mobile, avec une CSP stricte côté web.
- En-têtes sur toute réponse : `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, `X-Frame-Options: DENY` et `Content-Security-Policy: frame-ancestors 'none'` (la CSP du web, en `<meta>`, ne peut pas interdire l'affichage dans un cadre). Réponses de `/api` : `Cache-Control: no-store`, sauf l'icône (`private, no-cache`).
- Fichiers du web : `/_app/immutable/` (nom à empreinte) en `Cache-Control: public, max-age=31536000, immutable` ; le reste (`index.html`, `/_app/version.json`, routes du web) en `no-cache`, revalidé à chaque visite (#76).
- Sessions expirées supprimées par le nettoyage horaire ; `last_used_at` noté au plus toutes les 5 minutes.
- Erreur interne (500) : seuls son type, son code, son message et sa pile vont au journal, jamais `detail`, `where` ni `parameters` de PostgreSQL, qui peuvent contenir des valeurs saisies.
- `401` est réservé à la session (absente, expirée, révoquée) et au refus de `/auth/login`. Un mot de passe actuel faux sur `PUT /auth/password` ou `PATCH /auth/me` répond 422 sur `currentPassword`, sans déconnecter.

## Tests attendus (0.4, sur une vraie base)

- **Service** : connexion par adresse avec et sans SMTP, pseudo refusé ; inscription, validation, invitation, mot de passe oublié ; aucune route publique ne distingue un compte existant ; isolation à deux foyers (#31).
- **Chez soi** : premier lancement sans SMTP ; code faux, second essai et essais simultanés refusés ; mot de passe provisoire, changement obligatoire ; `KALENDE_SIGNUP=open` refusé.
- Une inscription publique ne modifie aucun compte hors attente. Le nettoyage ne supprime que les inscriptions en attente.
- Mise à jour depuis une base 0.2 et une base 0.3 : refus sans `KALENDE_MODE`, compte existant qui se connecte toujours par son adresse, pseudos et collisions, plusieurs foyers, aucune ligne supprimée.
- Mode noté : base neuve, variable retirée après la mise à jour, variable inversée (rien d'écrit).
- Adresse au premier lancement ou d'un membre avec mot de passe provisoire : lien parti avec SMTP, aucun mail sans.

## Reste ouvert

1. Export et import CSV (#25) : non décidé, absents de ce contrat.
2. Suppression d'un compte et purge des données : livrées en 0.8 (#112), avec les règles ci-dessus.
