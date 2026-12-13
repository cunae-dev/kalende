-- Taux de change (#82) : dernier taux connu de chaque devise, base EUR. Mis à jour par le serveur
-- depuis KALENDE_RATES_URL ; aucune donnée d'un foyer. Taux entier : 1 EUR = rate_e8 / 10^8 quote.
CREATE TABLE exchange_rate (
  quote char(3) PRIMARY KEY,
  rate_e8 bigint NOT NULL CHECK (rate_e8 > 0),
  rate_date date NOT NULL,
  fetched_at timestamptz NOT NULL DEFAULT now()
);
