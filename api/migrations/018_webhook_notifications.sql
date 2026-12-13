CREATE TABLE notification_webhook (
  household_id uuid PRIMARY KEY REFERENCES household(id) ON DELETE CASCADE,
  revision uuid NOT NULL DEFAULT gen_random_uuid(),
  url text NOT NULL CHECK (char_length(url) BETWEEN 1 AND 2048),
  secret_ciphertext bytea,
  active boolean NOT NULL,
  due_soon boolean NOT NULL,
  limit_exceeded boolean NOT NULL,
  last_status jsonb,
  last_scan_hour timestamp,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE notification_sent (
  household_id uuid NOT NULL REFERENCES household(id) ON DELETE CASCADE,
  event text NOT NULL CHECK (event IN ('dueSoon', 'limitExceeded')),
  period date NOT NULL,
  id uuid NOT NULL UNIQUE DEFAULT gen_random_uuid(),
  webhook_revision uuid NOT NULL,
  payload jsonb,
  attempts smallint NOT NULL DEFAULT 0 CHECK (attempts BETWEEN 0 AND 3),
  first_attempt_at timestamptz,
  next_at timestamptz,
  ok boolean,
  PRIMARY KEY (household_id, event, period)
);

CREATE INDEX notification_sent_pending_idx ON notification_sent (next_at) WHERE next_at IS NOT NULL;

CREATE TABLE notification_webhook_test_limit (
  household_id uuid PRIMARY KEY REFERENCES household(id) ON DELETE CASCADE,
  requests timestamptz[] NOT NULL CHECK (cardinality(requests) <= 3)
);
