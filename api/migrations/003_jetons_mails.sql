-- 0.3.0 : jetons à usage unique (validation, mot de passe oublié, invitation) et limite d'envoi (#32, #34).
-- Seules des empreintes sont stockées : SHA-256 du jeton du lien, HMAC du code à 6 chiffres.

CREATE TABLE email_token (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES app_user (id) ON DELETE CASCADE,
  purpose text NOT NULL CHECK (purpose IN ('verify_email', 'reset_password', 'invite')),
  token_hash text NOT NULL UNIQUE,
  code_hash text,
  attempts integer NOT NULL DEFAULT 0,
  expires_at timestamptz NOT NULL,
  used_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX email_token_user_idx ON email_token (user_id, purpose);

-- Envois par adresse (empreinte HMAC de l'adresse, jamais l'adresse), purgés après 24 h.
CREATE TABLE mail_log (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email_hash text NOT NULL,
  purpose text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX mail_log_email_idx ON mail_log (email_hash, created_at);
