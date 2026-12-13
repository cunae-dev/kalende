-- 0.6 (#75) : échecs de connexion récents par compte (ou par empreinte d'identifiant inconnu).
-- Ni identifiant en clair ni adresse IP. Purgé par le nettoyage horaire.
CREATE TABLE login_failure (
  key text PRIMARY KEY,
  failures integer NOT NULL,
  first_at timestamptz NOT NULL
);
