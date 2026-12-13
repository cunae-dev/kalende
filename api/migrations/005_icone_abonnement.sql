-- 0.3.1 : icône personnalisée d'un abonnement (#52), une au plus par abonnement.
-- La clé composite interdit de rattacher l'icône à un autre foyer que celui de l'abonnement.
CREATE TABLE commitment_icon (
  entry_id uuid PRIMARY KEY,
  household_id uuid NOT NULL,
  content_type text NOT NULL CHECK (content_type IN ('image/png', 'image/jpeg', 'image/webp', 'image/avif')),
  data bytea NOT NULL,
  byte_size integer NOT NULL CHECK (byte_size > 0 AND byte_size = octet_length(data)),
  sha256 text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT commitment_icon_entry_fkey FOREIGN KEY (household_id, entry_id)
    REFERENCES recurring_entry (household_id, id) ON DELETE CASCADE
);
