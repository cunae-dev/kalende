-- 0.3.0 : plusieurs foyers par instance, connexion par adresse mail (#30, #31).
-- Les données existantes (un seul foyer, id = 1) sont rattachées à ce foyer, qui reçoit un uuid.

-- Foyer : identifiant uuid, plusieurs lignes.
ALTER TABLE household ADD COLUMN uid uuid NOT NULL DEFAULT gen_random_uuid();
ALTER TABLE household ADD COLUMN created_at timestamptz NOT NULL DEFAULT now();
CREATE TEMP TABLE legacy_household ON COMMIT DROP AS SELECT uid FROM household WHERE id = 1;
ALTER TABLE household DROP CONSTRAINT household_pkey;
ALTER TABLE household DROP CONSTRAINT household_id_check;
ALTER TABLE household DROP COLUMN id;
ALTER TABLE household RENAME COLUMN uid TO id;
ALTER TABLE household ADD PRIMARY KEY (id);

-- Rattache une table au foyer existant, puis rend la colonne obligatoire.
CREATE FUNCTION pg_temp.attach(target regclass) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  EXECUTE format('ALTER TABLE %s ADD COLUMN household_id uuid REFERENCES household (id) ON DELETE CASCADE', target);
  EXECUTE format('UPDATE %s SET household_id = (SELECT uid FROM legacy_household)', target);
  EXECUTE format('ALTER TABLE %s ALTER COLUMN household_id SET NOT NULL', target);
  EXECUTE format('ALTER TABLE %s ADD UNIQUE (household_id, id)', target);
END $$;

SELECT pg_temp.attach('app_user');
SELECT pg_temp.attach('category');
SELECT pg_temp.attach('payment_method');
SELECT pg_temp.attach('income_type');
SELECT pg_temp.attach('recurring_entry');
DROP FUNCTION pg_temp.attach(regclass);

-- Comptes : l'adresse mail devient l'identifiant (unique sur l'instance) ; nom d'utilisateur
-- conservé pour la commande set-email, supprimé en 0.4. Un membre invité n'a pas encore de mot de passe.
ALTER TABLE app_user ADD COLUMN email text;
ALTER TABLE app_user ADD COLUMN email_verified_at timestamptz;
ALTER TABLE app_user ALTER COLUMN username DROP NOT NULL;
ALTER TABLE app_user ALTER COLUMN password_hash DROP NOT NULL;
CREATE UNIQUE INDEX app_user_email_key ON app_user (lower(email));

-- Noms uniques par foyer.
ALTER TABLE category DROP CONSTRAINT category_name_key;
ALTER TABLE payment_method DROP CONSTRAINT payment_method_name_key;
ALTER TABLE income_type DROP CONSTRAINT income_type_name_key;
ALTER TABLE category ADD UNIQUE (household_id, name);
ALTER TABLE payment_method ADD UNIQUE (household_id, name);
ALTER TABLE income_type ADD UNIQUE (household_id, name);

-- Références d'un engagement : du même foyer, garanti par la base (clés composites).
ALTER TABLE recurring_entry DROP CONSTRAINT recurring_entry_category_id_fkey;
ALTER TABLE recurring_entry DROP CONSTRAINT recurring_entry_payment_method_id_fkey;
ALTER TABLE recurring_entry DROP CONSTRAINT recurring_entry_income_type_id_fkey;
ALTER TABLE recurring_entry DROP CONSTRAINT recurring_entry_user_id_fkey;
ALTER TABLE recurring_entry ADD CONSTRAINT recurring_entry_category_fkey
  FOREIGN KEY (household_id, category_id) REFERENCES category (household_id, id) ON DELETE RESTRICT;
ALTER TABLE recurring_entry ADD CONSTRAINT recurring_entry_payment_method_fkey
  FOREIGN KEY (household_id, payment_method_id) REFERENCES payment_method (household_id, id) ON DELETE RESTRICT;
ALTER TABLE recurring_entry ADD CONSTRAINT recurring_entry_income_type_fkey
  FOREIGN KEY (household_id, income_type_id) REFERENCES income_type (household_id, id) ON DELETE RESTRICT;
ALTER TABLE recurring_entry ADD CONSTRAINT recurring_entry_user_fkey
  FOREIGN KEY (household_id, user_id) REFERENCES app_user (household_id, id);

CREATE INDEX recurring_entry_household_idx ON recurring_entry (household_id);
CREATE INDEX app_user_household_idx ON app_user (household_id);
