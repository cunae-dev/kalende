-- Schéma initial (docs/api/modele-de-donnees.md).
-- Montants en bigint (centimes), dates de facturation en date, horodatages en timestamptz (UTC).

CREATE TABLE household (
  id integer PRIMARY KEY CHECK (id = 1),
  name text NOT NULL,
  currency char(3) NOT NULL,
  timezone text NOT NULL,
  monthly_limit_cents bigint CHECK (monthly_limit_cents >= 0)
);

-- « user » est un mot réservé de PostgreSQL : la table s'appelle app_user.
CREATE TABLE app_user (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  username text NOT NULL,
  display_name text NOT NULL,
  password_hash text NOT NULL,
  role text NOT NULL CHECK (role IN ('admin', 'user')),
  disabled_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX app_user_username_key ON app_user (lower(username));

CREATE TABLE session (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES app_user (id),
  token_hash text NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  last_used_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX session_user_id_idx ON session (user_id);

CREATE TABLE category (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL UNIQUE
);

CREATE TABLE payment_method (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL UNIQUE
);

CREATE TABLE income_type (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL UNIQUE
);

CREATE TABLE recurring_entry (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  direction text NOT NULL CHECK (direction IN ('expense', 'income')),
  name text NOT NULL,
  currency char(3) NOT NULL,
  category_id uuid REFERENCES category (id) ON DELETE RESTRICT,
  payment_method_id uuid REFERENCES payment_method (id) ON DELETE RESTRICT,
  income_type_id uuid REFERENCES income_type (id) ON DELETE RESTRICT,
  user_id uuid REFERENCES app_user (id),
  beneficiary_name text,
  end_date date,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (
    (direction = 'income'
      AND income_type_id IS NOT NULL
      AND category_id IS NULL AND payment_method_id IS NULL
      AND (user_id IS NULL) <> (beneficiary_name IS NULL))
    OR (direction = 'expense'
      AND income_type_id IS NULL AND user_id IS NULL AND beneficiary_name IS NULL)
  )
);

CREATE TABLE revision (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  entry_id uuid NOT NULL REFERENCES recurring_entry (id) ON DELETE CASCADE,
  effective_from date NOT NULL,
  amount_cents bigint NOT NULL CHECK (amount_cents >= 0),
  cycle_unit text CHECK (cycle_unit IN ('week', 'month', 'year')),
  cycle_interval integer CHECK (cycle_interval >= 1),
  anchor_date date,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (entry_id, effective_from),
  CHECK (
    (cycle_unit IS NULL AND cycle_interval IS NULL AND anchor_date IS NULL)
    OR (cycle_unit IS NOT NULL AND cycle_interval IS NOT NULL AND anchor_date IS NOT NULL
        AND anchor_date >= effective_from)
  )
);
