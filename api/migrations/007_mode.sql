-- 0.4.0 : mode de l'instance (#59), noté au premier démarrage ; une ligne au plus.
CREATE TABLE instance (
  only_row boolean PRIMARY KEY DEFAULT true CHECK (only_row),
  mode text NOT NULL CHECK (mode IN ('service', 'selfhost')),
  recorded_at timestamptz NOT NULL DEFAULT now()
);
